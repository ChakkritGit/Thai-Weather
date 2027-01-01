//! SymOS accounts (accounts.chakkritton.com): a SymOS device's online account, so a forgotten passcode can be
//! reset (the owner, 2026-11-25).
//!
//! An account is an e-mail address, a name and a proof: a value the device derives from the password (`proof`), kept
//! here as an Argon2id hash. The password itself opens the escrows below, so a device never sends it. Accounts from
//! before that hold a hash of the password (scheme 1): at their next sign-in the device shows that it knows that hash
//! (`mover`) and gives its proof (scheme 2). SymOS 0.1 still sends the password; its proof is then derived here.
//!
//! Signing in gives a session token: 32 random bytes, of which only the SHA-256 is stored, good for 180 days. Each device of an account keeps an escrow here:
//! its home's recovery key, wrapped on the device with a key derived from the account password, so neither this
//! service nor its database ever holds the recovery key itself. Changing the password sends every escrow wrapped
//! again. Nothing here sends e-mail, so addresses are not verified.
//!
//! Postgres (symos-accounts-db: its own container, volume and network) holds accounts, sessions and escrows.
//! Sign-up and sign-in are limited per address and per visitor (Cloudflare's CF-Connecting-IP) in memory.

use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

use argon2::{Algorithm, Argon2, Params, PasswordHasher, PasswordVerifier, Version};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD_NO_PAD, URL_SAFE_NO_PAD},
};
use rand::{TryRng, rngs::SysRng};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tokio::sync::{RwLock, Semaphore};
use tokio_postgres::{Client, NoTls};

const PORT: u16 = 8080;
const SESSION_DAYS: i32 = 180;
/// An escrow is a small wrapped key (base64): anything larger is not one
const ESCROW_MAX: usize = 4096;
/// Argon2 takes ~19 MiB and tens of milliseconds per hash: at most this many at once
const HASHING: usize = 2;

const SCHEMA: &str = "
create table if not exists accounts (
  id bigserial primary key,
  email text not null unique,
  name text not null,
  password text not null,
  created timestamptz not null default now()
);
alter table accounts add column if not exists scheme smallint not null default 1;
create table if not exists sessions (
  token bytea primary key,
  account bigint not null references accounts on delete cascade,
  label text not null default '',
  created timestamptz not null default now(),
  expires timestamptz not null
);
create index if not exists sessions_account on sessions (account);
create table if not exists devices (
  account bigint not null references accounts on delete cascade,
  device text not null,
  name text not null,
  escrow text not null,
  updated timestamptz not null default now(),
  primary key (account, device)
);
";

struct Db {
    config: String,
    client: RwLock<Option<Arc<Client>>>,
}

impl Db {
    /// The connection, made again when it has closed (the database restarted)
    async fn get(&self) -> Result<Arc<Client>, Error> {
        if let Some(c) = self.client.read().await.as_ref().filter(|c| !c.is_closed()) {
            return Ok(c.clone());
        }
        let mut slot = self.client.write().await;
        if let Some(c) = slot.as_ref().filter(|c| !c.is_closed()) {
            return Ok(c.clone());
        }
        let (client, connection) = tokio_postgres::connect(&self.config, NoTls).await.map_err(|e| {
            eprintln!("database: {e}");
            Error::Unavailable
        })?;
        tokio::spawn(async move {
            if let Err(e) = connection.await {
                eprintln!("database connection: {e}");
            }
        });
        let client = Arc::new(client);
        *slot = Some(client.clone());
        Ok(client)
    }
}

/// Attempts per key in a window, kept in memory
#[derive(Default)]
struct Limits(Mutex<HashMap<String, (u32, Instant)>>);

impl Limits {
    /// Counts an attempt; false once `key` has had `most` in the last `window`
    fn allow(&self, key: &str, most: u32, window: Duration) -> bool {
        let now = Instant::now();
        let mut map = self.0.lock().unwrap_or_else(|p| p.into_inner());
        if map.len() > 20_000 {
            map.retain(|_, (_, since)| now.duration_since(*since) < Duration::from_secs(3600));
        }
        let entry = map.entry(key.to_string()).or_insert((0, now));
        if now.duration_since(entry.1) >= window {
            *entry = (0, now);
        }
        entry.0 += 1;
        entry.0 <= most
    }
}

struct App {
    db: Db,
    limits: Limits,
    hashing: Semaphore,
}

type Shared = Arc<App>;

#[derive(Debug, PartialEq)]
enum Error {
    Bad(&'static str),
    Unauthorized,
    WrongPassword,
    Taken,
    /// An account of scheme 1: the salt of its hash, for the device to move it
    Move(String),
    NotFound,
    TooMany,
    Unavailable,
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        if let Error::Move(salt) = self {
            return (StatusCode::CONFLICT, Json(json!({ "error": "move", "salt": salt }))).into_response();
        }
        let (status, code) = match self {
            Error::Bad(why) => (StatusCode::BAD_REQUEST, why),
            Error::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized"),
            Error::WrongPassword => (StatusCode::UNAUTHORIZED, "wrong-email-or-password"),
            Error::Move(_) => (StatusCode::CONFLICT, "move"),
            Error::Taken => (StatusCode::CONFLICT, "email-taken"),
            Error::NotFound => (StatusCode::NOT_FOUND, "not-found"),
            Error::TooMany => (StatusCode::TOO_MANY_REQUESTS, "too-many-attempts"),
            Error::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, "unavailable"),
        };
        (status, Json(json!({ "error": code }))).into_response()
    }
}

impl From<tokio_postgres::Error> for Error {
    fn from(e: tokio_postgres::Error) -> Self {
        eprintln!("database: {e}");
        Error::Unavailable
    }
}

/// An address as stored: trimmed and lower case; None when it cannot be one
fn email(raw: &str) -> Option<String> {
    let e = raw.trim().to_lowercase();
    let (local, domain) = e.split_once('@')?;
    let ok = !local.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && e.len() <= 254
        && !e.chars().any(|c| c.is_whitespace() || c.is_control());
    ok.then_some(e)
}

fn check_password(p: &str) -> Result<(), Error> {
    match p.chars().count() {
        0..8 => Err(Error::Bad("password-too-short")),
        8..=256 => Ok(()),
        _ => Err(Error::Bad("password-too-long")),
    }
}

/// What a device sends for the password, as symos-account derives it (system/symos-account in SymOS: keep both the same).
/// It says nothing of the key that wraps an escrow: that one has another salt.
fn proof(password: &str, email: &str) -> Result<String, Error> {
    let salt = Sha256::digest(format!("symos-account:{email}"));
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|_| Error::Unavailable)?;
    let mut key = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), &salt[..16], &mut key)
        .map_err(|_| Error::Unavailable)?;
    Ok(labelled("symos-account sign in 2", &key))
}

/// Shows that a device can make the stored hash of scheme 1. Labelled, so that a salt which this service might choose
/// never has a device send a bare Argon2 of the password: with the right salt that is an escrow's key.
fn mover(hash: &[u8]) -> String {
    labelled("symos-account move 1", hash)
}

fn labelled(label: &str, key: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::new().chain_update(label).chain_update([0]).chain_update(key).finalize())
}

fn check_proof(p: &str) -> Result<(), Error> {
    let ok = p.len() == 43 && URL_SAFE_NO_PAD.decode(p).is_ok();
    ok.then_some(()).ok_or(Error::Bad("bad-proof"))
}

/// The salt and the hash within a stored `$argon2id$v=19$m=19456,t=2,p=1$SALT$HASH`
fn parts(stored: &str) -> Option<(&str, Vec<u8>)> {
    let mut end = stored.rsplit('$');
    let hash = STANDARD_NO_PAD.decode(end.next()?).ok()?;
    end.next().map(|salt| (salt, hash))
}

/// A person's secret in a request: a proof, or the password from a SymOS that still sends it
#[derive(Deserialize, Default)]
struct Secret {
    password: Option<String>,
    proof: Option<String>,
}

impl Secret {
    /// As a proof, for `email`
    async fn proof(self, app: &App, email: &str) -> Result<String, Error> {
        match (self.proof, self.password) {
            (Some(p), _) => check_proof(&p).map(|()| p),
            (None, Some(password)) => {
                check_password(&password)?;
                let (_turn, email) = (app.hashing.acquire().await.map_err(|_| Error::Unavailable)?, email.to_string());
                tokio::task::spawn_blocking(move || proof(&password, &email)).await.map_err(|_| Error::Unavailable)?
            }
            _ => Err(Error::Bad("no-password")),
        }
    }
}

/// A device's id as SymOS makes it (its machine id): letters, digits and dashes
fn device_id(id: &str) -> Result<&str, Error> {
    let ok = (1..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    ok.then_some(id).ok_or(Error::Bad("bad-device"))
}

fn check_escrow(e: &str) -> Result<(), Error> {
    let ok = (1..=ESCROW_MAX).contains(&e.len()) && e.chars().all(|c| c.is_ascii_alphanumeric() || "+/=-_".contains(c));
    ok.then_some(()).ok_or(Error::Bad("bad-escrow"))
}

fn short(s: &str, most: usize) -> String {
    s.trim().chars().filter(|c| !c.is_control()).take(most).collect()
}

fn visitor(headers: &HeaderMap) -> String {
    ["cf-connecting-ip", "x-real-ip"]
        .iter()
        .find_map(|h| headers.get(*h).and_then(|v| v.to_str().ok()))
        .unwrap_or("unknown")
        .to_string()
}

fn token_hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

async fn hash(app: &App, password: String) -> Result<String, Error> {
    let _turn = app.hashing.acquire().await.map_err(|_| Error::Unavailable)?;
    tokio::task::spawn_blocking(move || {
        Argon2::default().hash_password(password.as_bytes()).map(|h| h.to_string())
    })
    .await
    .map_err(|_| Error::Unavailable)?
    .map_err(|_| Error::Unavailable)
}

/// Checks `password` against `stored`; with no account, against a hash of nothing, so a missing address takes
/// as long to refuse as a wrong password
async fn verify(app: &App, password: String, stored: Option<String>) -> Result<bool, Error> {
    static DUMMY: OnceLock<String> = OnceLock::new();
    let _turn = app.hashing.acquire().await.map_err(|_| Error::Unavailable)?;
    let known = stored.is_some();
    let stored = match stored {
        Some(s) => s,
        None => DUMMY
            .get_or_init(|| {
                Argon2::default().hash_password(b"not an account").map(|h| h.to_string()).unwrap_or_default()
            })
            .clone(),
    };
    let ok = tokio::task::spawn_blocking(move || {
        Argon2::default().verify_password(password.as_bytes(), stored.as_str()).is_ok()
    })
    .await
    .map_err(|_| Error::Unavailable)?;
    Ok(known && ok)
}

/// A new session for `account`: the token to give, its hash stored
async fn new_session(db: &Client, account: i64, label: &str) -> Result<String, Error> {
    let mut raw = [0u8; 32];
    SysRng.try_fill_bytes(&mut raw).map_err(|_| Error::Unavailable)?;
    let token = URL_SAFE_NO_PAD.encode(raw);
    db.execute(
        "insert into sessions (token, account, label, expires) values ($1, $2, $3, now() + make_interval(days => $4))",
        &[&token_hash(&token), &account, &short(label, 100), &SESSION_DAYS],
    )
    .await?;
    Ok(token)
}

/// The account a request's bearer token signs in to, and the token's hash
async fn signed_in(app: &App, headers: &HeaderMap) -> Result<(Arc<Client>, i64, Vec<u8>), Error> {
    let token = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or(Error::Unauthorized)?;
    let hashed = token_hash(token.trim());
    let db = app.db.get().await?;
    let row = db.query_opt("select account from sessions where token = $1 and expires > now()", &[&hashed]).await?;
    let account: i64 = row.ok_or(Error::Unauthorized)?.get(0);
    Ok((db, account, hashed))
}

#[derive(Deserialize)]
struct SignUp {
    email: String,
    name: String,
    #[serde(flatten)]
    secret: Secret,
    #[serde(default)]
    label: String,
}

async fn sign_up(State(app): State<Shared>, headers: HeaderMap, Json(b): Json<SignUp>) -> Result<Response, Error> {
    if !app.limits.allow(&format!("up:{}", visitor(&headers)), 5, Duration::from_secs(3600)) {
        return Err(Error::TooMany);
    }
    let email = email(&b.email).ok_or(Error::Bad("bad-email"))?;
    let name = short(&b.name, 100);
    if name.is_empty() {
        return Err(Error::Bad("bad-name"));
    }
    let proof = b.secret.proof(&app, &email).await?;
    let hashed = hash(&app, proof).await?;
    let db = app.db.get().await?;
    let row = db
        .query_opt(
            "insert into accounts (email, name, password, scheme) values ($1, $2, $3, 2) on conflict (email) do nothing returning id",
            &[&email, &name, &hashed],
        )
        .await?;
    let account: i64 = row.ok_or(Error::Taken)?.get(0);
    let token = new_session(&db, account, &b.label).await?;
    Ok((StatusCode::CREATED, Json(json!({ "token": token, "email": email, "name": name }))).into_response())
}

#[derive(Deserialize)]
struct SignIn {
    email: String,
    #[serde(flatten)]
    secret: Secret,
    /// The answer to `move`, sent with the proof
    #[serde(default)]
    moves: Option<String>,
    #[serde(default)]
    label: String,
}

async fn sign_in(State(app): State<Shared>, headers: HeaderMap, Json(b): Json<SignIn>) -> Result<Json<Value>, Error> {
    let email = email(&b.email).ok_or(Error::WrongPassword)?;
    let fifteen = Duration::from_secs(900);
    if !app.limits.allow(&format!("in:{}", visitor(&headers)), 30, fifteen) || !app.limits.allow(&format!("in:{email}"), 10, fifteen) {
        return Err(Error::TooMany);
    }
    let db = app.db.get().await?;
    let row = db.query_opt("select id, name, password, scheme from accounts where email = $1", &[&email]).await?;
    let stored = row.as_ref().map(|r| r.get::<_, String>(2));
    if row.as_ref().is_some_and(|r| r.get::<_, i16>(3) == 1) {
        let old = stored.unwrap_or_default();
        let (salt, hashed) = parts(&old).ok_or(Error::Unavailable)?;
        let right = match (&b.secret.password, &b.moves) {
            (Some(password), _) => verify(&app, password.clone(), Some(old.clone())).await?,
            (None, Some(moves)) => bool::from(mover(&hashed).as_bytes().ct_eq(moves.as_bytes())),
            (None, None) => return Err(Error::Move(salt.to_string())),
        };
        if !right {
            return Err(Error::WrongPassword);
        }
        // Moved only if it is still as it was read: another device may be first
        let new = hash(&app, b.secret.proof(&app, &email).await?).await?;
        db.execute("update accounts set password = $2, scheme = 2 where email = $1 and password = $3", &[&email, &new, &old]).await?;
    } else {
        // Too short or too long is as wrong as any other
        let proof = b.secret.proof(&app, &email).await.map_err(|e| if matches!(e, Error::Bad(_)) { Error::WrongPassword } else { e })?;
        if !verify(&app, proof, stored).await? {
            return Err(Error::WrongPassword);
        }
    }
    let row = row.ok_or(Error::WrongPassword)?;
    let token = new_session(&db, row.get(0), &b.label).await?;
    Ok(Json(json!({ "token": token, "email": email, "name": row.get::<_, String>(1) })))
}

async fn sign_out(State(app): State<Shared>, headers: HeaderMap) -> Result<StatusCode, Error> {
    let (db, _, hashed) = signed_in(&app, &headers).await?;
    db.execute("delete from sessions where token = $1", &[&hashed]).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn account(State(app): State<Shared>, headers: HeaderMap) -> Result<Json<Value>, Error> {
    let (db, account, _) = signed_in(&app, &headers).await?;
    let me = db.query_one("select email, name from accounts where id = $1", &[&account]).await?;
    let devices: Vec<Value> = db
        .query(
            "select device, name, to_char(updated at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') from devices where account = $1 order by updated desc",
            &[&account],
        )
        .await?
        .iter()
        .map(|r| json!({ "id": r.get::<_, String>(0), "name": r.get::<_, String>(1), "updated": r.get::<_, String>(2) }))
        .collect();
    Ok(Json(json!({ "email": me.get::<_, String>(0), "name": me.get::<_, String>(1), "devices": devices })))
}

/// The stored hash when `secret` is the account's. One that is signed in and still of scheme 1 has a device that sends passwords.
async fn owns(app: &App, db: &Client, account: i64, secret: Secret) -> Result<String, Error> {
    // A stolen session must not be a way to try passwords
    if !app.limits.allow(&format!("own:{account}"), 10, Duration::from_secs(900)) {
        return Err(Error::TooMany);
    }
    let row = db.query_one("select password, scheme, email from accounts where id = $1", &[&account]).await?;
    let given = match (row.get::<_, i16>(1), secret) {
        (1, Secret { password: Some(password), .. }) => password,
        (1, _) => return Err(Error::Bad("sign-in-again")),
        (_, secret) => secret.proof(app, row.get(2)).await?,
    };
    let stored: String = row.get(0);
    if verify(app, given, Some(stored.clone())).await? { Ok(stored) } else { Err(Error::WrongPassword) }
}

/// Deletes the account, its sessions and escrows; the password again, so a stolen token cannot
async fn delete_account(State(app): State<Shared>, headers: HeaderMap, Json(b): Json<Secret>) -> Result<StatusCode, Error> {
    let (db, account, _) = signed_in(&app, &headers).await?;
    owns(&app, &db, account, b).await?;
    db.execute("delete from accounts where id = $1", &[&account]).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct NewPassword {
    #[serde(flatten)]
    secret: Secret,
    new_password: Option<String>,
    new_proof: Option<String>,
    /// Every device's escrow, wrapped again with the new password (the device id to the escrow)
    #[serde(default)]
    escrows: HashMap<String, String>,
}

/// All of a new password in one statement, which Postgres does whole or not at all. Not with `begin`: every request
/// shares one connection, so another's work would be within it, and go with it when it is rolled back.
const NEW_PASSWORD: &str = "
with changed as (
  update accounts set password = $2, scheme = 2 where id = $1 and password = $3 returning id
), wrapped as (
  update devices d set escrow = n.escrow, updated = now()
  from unnest($4::text[], $5::text[]) as n (device, escrow), changed c where d.account = c.id and d.device = n.device
), ended as (
  delete from sessions s using changed c where s.account = c.id and s.token <> $6
)
select count(*) from changed";

/// A new password: the old one again, and every escrow wrapped with the new one. Every other session ends.
async fn change_password(State(app): State<Shared>, headers: HeaderMap, Json(b): Json<NewPassword>) -> Result<StatusCode, Error> {
    let (db, account, hashed) = signed_in(&app, &headers).await?;
    for (id, escrow) in &b.escrows {
        device_id(id)?;
        check_escrow(escrow)?;
    }
    let email: String = db.query_one("select email from accounts where id = $1", &[&account]).await?.get(0);
    let new = Secret { password: b.new_password, proof: b.new_proof }.proof(&app, &email).await?;
    let old = owns(&app, &db, account, b.secret).await?;
    let known: Vec<String> = db.query("select device from devices where account = $1", &[&account]).await?.iter().map(|r| r.get(0)).collect();
    if known.len() != b.escrows.len() || known.iter().any(|d| !b.escrows.contains_key(d)) {
        return Err(Error::Bad("escrows-incomplete"));
    }
    let new_hash = hash(&app, new).await?;
    let (ids, wrapped): (Vec<String>, Vec<String>) = b.escrows.into_iter().unzip();
    let changed = db.query_one(NEW_PASSWORD, &[&account, &new_hash, &old, &ids, &wrapped, &hashed]).await?.get::<_, i64>(0);
    // Changed by another device since it was read
    if changed == 0 {
        return Err(Error::WrongPassword);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Device {
    name: String,
    escrow: String,
}

async fn put_device(State(app): State<Shared>, headers: HeaderMap, Path(id): Path<String>, Json(b): Json<Device>) -> Result<StatusCode, Error> {
    let (db, account, _) = signed_in(&app, &headers).await?;
    let id = device_id(&id)?;
    check_escrow(&b.escrow)?;
    let count: i64 = db.query_one("select count(*) from devices where account = $1", &[&account]).await?.get(0);
    let exists = db.query_opt("select 1 from devices where account = $1 and device = $2", &[&account, &id]).await?.is_some();
    if count >= 20 && !exists {
        return Err(Error::Bad("too-many-devices"));
    }
    db.execute(
        "insert into devices (account, device, name, escrow) values ($1, $2, $3, $4)
         on conflict (account, device) do update set name = excluded.name, escrow = excluded.escrow, updated = now()",
        &[&account, &id, &short(&b.name, 100), &b.escrow],
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn get_device(State(app): State<Shared>, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, Error> {
    let (db, account, _) = signed_in(&app, &headers).await?;
    let id = device_id(&id)?;
    let row = db.query_opt("select name, escrow from devices where account = $1 and device = $2", &[&account, &id]).await?;
    let row = row.ok_or(Error::NotFound)?;
    Ok(Json(json!({ "id": id, "name": row.get::<_, String>(0), "escrow": row.get::<_, String>(1) })))
}

async fn delete_device(State(app): State<Shared>, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, Error> {
    let (db, account, _) = signed_in(&app, &headers).await?;
    let id = device_id(&id)?;
    let n = db.execute("delete from devices where account = $1 and device = $2", &[&account, &id]).await?;
    if n == 0 {
        return Err(Error::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn health(State(app): State<Shared>) -> Result<&'static str, Error> {
    app.db.get().await?.simple_query("select 1").await?;
    Ok("ok")
}

fn router(app: Shared) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v1/accounts", post(sign_up))
        .route("/v1/sessions", post(sign_in).delete(sign_out))
        .route("/v1/account", get(account).delete(delete_account))
        .route("/v1/account/password", put(change_password))
        .route("/v1/devices/{id}", put(put_device).get(get_device).delete(delete_device))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .with_state(app)
}

/// For the image's HEALTHCHECK (a scratch image has no curl): 0 when /health answers 200
fn healthcheck() -> i32 {
    use std::io::{Read, Write};
    let Ok(mut s) = std::net::TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], PORT)), Duration::from_secs(3)) else { return 1 };
    let _ = s.set_read_timeout(Some(Duration::from_secs(4)));
    if s.write_all(b"GET /health HTTP/1.0\r\nHost: localhost\r\n\r\n").is_err() {
        return 1;
    }
    let mut head = [0u8; 12];
    match s.read_exact(&mut head) {
        Ok(()) if head.ends_with(b"200") => 0,
        _ => 1,
    }
}

#[tokio::main]
async fn main() {
    if std::env::args().nth(1).as_deref() == Some("--healthcheck") {
        std::process::exit(healthcheck());
    }
    let Ok(config) = std::env::var("ACCOUNTS_DB") else {
        eprintln!("ACCOUNTS_DB (a Postgres connection string) is not set");
        std::process::exit(2);
    };
    let app = Arc::new(App { db: Db { config, client: RwLock::new(None) }, limits: Limits::default(), hashing: Semaphore::new(HASHING) });
    // The database may still be starting: the schema waits for it.
    loop {
        match app.db.get().await {
            Ok(db) => match db.batch_execute(SCHEMA).await {
                Ok(()) => break,
                Err(e) => eprintln!("schema: {e}"),
            },
            Err(_) => {}
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
    // Expired sessions go once an hour
    let sweeper = app.clone();
    tokio::spawn(async move {
        loop {
            if let Ok(db) = sweeper.db.get().await {
                let _ = db.execute("delete from sessions where expires <= now()", &[]).await;
            }
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
    });
    let listener = match tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], PORT))).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("listen on {PORT}: {e}");
            std::process::exit(1);
        }
    };
    println!("symos-accounts on :{PORT}");
    let stop = async {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM");
        tokio::select! { _ = term.recv() => {}, _ = tokio::signal::ctrl_c() => {} }
    };
    if let Err(e) = axum::serve(listener, router(app)).with_graceful_shutdown(stop).await {
        eprintln!("serve: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_are_trimmed_and_lower_case() {
        assert_eq!(email("  Someone@Example.COM "), Some("someone@example.com".into()));
        for bad in ["", "no-at", "@example.com", "a@nodot", "a@.com", "a b@example.com", "a@example.com."] {
            assert_eq!(email(bad), None, "{bad}");
        }
    }

    #[test]
    fn passwords_devices_and_escrows_are_checked() {
        assert_eq!(check_password("short"), Err(Error::Bad("password-too-short")));
        assert!(check_password("long enough").is_ok());
        assert!(device_id("4c0d2b9e-a1").is_ok());
        assert!(device_id("../etc").is_err());
        assert!(device_id("").is_err());
        assert!(check_escrow("AbC-_+/=").is_ok());
        assert!(check_escrow("not base64!").is_err());
        assert!(check_escrow(&"A".repeat(ESCROW_MAX + 1)).is_err());
    }

    #[test]
    fn attempts_are_limited_per_key_and_window() {
        let limits = Limits::default();
        for _ in 0..3 {
            assert!(limits.allow("in:a", 3, Duration::from_secs(60)));
        }
        assert!(!limits.allow("in:a", 3, Duration::from_secs(60)));
        assert!(limits.allow("in:b", 3, Duration::from_secs(60)));
        // A window that has passed starts again
        assert!(limits.allow("in:a", 3, Duration::ZERO));
    }

    /// Made by argon2 0.5.3, which hashed the first accounts' passwords
    const OLD: &str = "$argon2id$v=19$m=19456,t=2,p=1$BwcHBwcHBwcHBwcHBwcHBw$83A5XRPcMB1ZpLKQ/0l1ZYTreWbv3evNw2tY0Aa71gs";

    #[test]
    fn passwords_hashed_by_the_older_argon2_still_open() {
        let old = OLD;
        let check = |p: &str| Argon2::default().verify_password(p.as_bytes(), old).is_ok();
        assert!(check("รหัสผ่าน long enough"));
        assert!(!check("รหัสผ่าน long enougH"));
        let new = Argon2::default().hash_password(b"long enough").unwrap().to_string();
        assert_eq!(new.rsplitn(3, '$').last(), old.rsplitn(3, '$').last(), "same cost and version");
    }

    /// The same words, address and results stand in SymOS's symos-account: both ends derive alike
    #[test]
    fn a_proof_is_what_symos_derives() {
        assert_eq!(proof("รหัสผ่าน long enough", "someone@example.com").unwrap(), "M2Hh8fHAFrX-2917qO8hWuvf8Kp7AD88YWhLTcYXIDU");
        let (salt, hashed) = parts(OLD).unwrap();
        assert_eq!((salt, mover(&hashed).as_str()), ("BwcHBwcHBwcHBwcHBwcHBw", "RmGr7Qfcgnq1gPTahcjc4oTb3l0gQpyWDPoKrufVGTU"));
        assert!(check_proof("M2Hh8fHAFrX-2917qO8hWuvf8Kp7AD88YWhLTcYXIDU").is_ok());
        assert!(check_proof("long enough").is_err());
    }

    #[test]
    fn only_the_tokens_hash_is_kept() {
        let h = token_hash("abc");
        assert_eq!(h.len(), 32);
        assert_ne!(h, b"abc".to_vec());
    }
}
