# HANDOFF

Updated 2026-10-29 (Bangkok) by Codex, for the next agent. Read this file and
`AGENTS.md` before touching anything. Older notes: `docs/` (DEPLOYMENT, ARCHITECTURE, VERIFICATION, …) and
`deploy/README.md`, `deploy/apps/README.md` — where they disagree with this file, this file is newer.

## 1. Working with the owner

- The owner writes Thai, often short. **Reply in Thai.** Code, commits, comments and docs stay English.
- Work is pre-approved ("ทำได้เลย / อนุมัติ"): fix, test, commit, push and deploy without asking.
  Ask first only for things that are hard to undo or outward-facing: deleting DNS records, certificates,
  cloud projects, changing the VPS plan (ReadyIDC), security settings on Cloudflare, anything that sends
  mail/pushes to real people.
- After a change is verified, remove what it replaced (old services, files, images, caches) — the owner
  asks for this every time ("ลบต้นทางเก่า", "เคลียร์อะไรที่ไม่ได้ใช้").
- New services: **Bun + Elysia**. Next.js apps stay Next.js. The owner explicitly authorized a
  **Rust weather HTTP API** on 2026-10-17; the numerical forecast/verification engine stays Python.
  On 2026-10-18 the owner also authorized migrating the ten standalone Bun services to Rust,
  starting with `dock-metrics`; the five Next/Bun/Elysia web runtimes stay.
  On 2026-10-19 the owner approved option 1 for **Next + Rust**: keep Next on
  Bun for SSR/auth/server actions and replace the Elysia APIs with native Rust.
  This newer explicit direction takes precedence over the Bun/Elysia default.
  **Defer gRPC**, using HTTP/2 when that separate work is resumed.
- Dependency and image versions: **exact pins, at least 14 days old** at the time you add them.
  Security fixes the owner approved earlier are listed in §9 (2026-10-25: Next 16.4.1 and the image-scan fixes;
  2026-11-18: Postgres 17.12, Node 22.23.5/24.22.3, backup libs, Next 16.4.5). The owner has waived the rule for
  each security release so far: when one lands for something we run, say so and offer to apply it right away.
- The owner tests on an **iPhone** (Safari + home-screen PWA). Check phone layouts, safe areas and iOS
  behaviour before calling UI work done; say plainly what you could not test (pages behind a login).
- This repo is **public**. Never commit secrets, the owner's e-mail, `.wrangler/` (its cache holds the
  Cloudflare account name, which is the e-mail), or `.env` files.

## 2. What runs where

| URL | What | Code | Runs on |
|---|---|---|---|
| thai-weather.chakkritton.com | ฟ้าละเอียด — 2.2 km forecast for Thailand (map, provinces, alerts, verification, free API) | this repo: `frontend/` (Next 16 + Bun, native Rust web APIs), `backend/` (Rust HTTP + Python science/`verify/`) | VPS, stack `apps` (services in `deploy/weather.yml`) |
| chakkritton.com, www | Portfolio + blog, studio, Scrolly assistant | github.com/ChakkritGit/WebProfile | VPS, stack `deploy/apps` |
| expenses.chakkritton.com | Spent/Cost (bills, plans, push reminders) | github.com/ChakkritGit/Spent-Cost | VPS (`apps`); **login = Supabase Auth** (only thing left on Supabase) |
| whiteboard.chakkritton.com | Whiteboard (Yjs rooms) | github.com/ChakkritGit/Whiteboard | VPS (`apps`) |
| drive-music.chakkritton.com | Drive Music (Google Drive player, Party Play sync) | github.com/ChakkritGit/Drive-Music-Web | VPS (`apps`) |
| calorieflow.chakkritton.com | CalorieFlow (calories/water/weight, AI coach, chat with friends and groups, Web Push, Apple Health via iOS Shortcut) | github.com/ChakkritGit/CalorieFlowWeb (**private**; `worker/` = AI Worker) | VPS (`apps`), own DB `calorieflow` in apps-db; AI = Cloudflare Worker `calorieflow-ai` |
| kpi.chakkritton.com | KPI Log (a year of tasks, deliveries, projects and documents, four KPIs worked out from them; Excel both ways, tasks from ClickUp, a PDF report; open to everyone, Google or passkey) | github.com/ChakkritGit/KPI-Log (**private**) | VPS (`apps`), own DB `kpi` in apps-db |
| docker.chakkritton.com | **Dock** — owner's server dashboard (containers, metrics, security watch, web stats, backups, chat + web push) | `deploy/dock/`, `deploy/apps/services`, `deploy/apps/rust-services` | VPS |
| status.chakkritton.com | Status page | `deploy/apps/services/src/status/` + `deploy/status-worker/wrangler.toml` | **Cloudflare Worker** `status` (cron */5, KV) — off the VPS on purpose |
| health.chakkritton.com | What the status Worker cannot see from outside (container health + internal services); needs `x-probe-secret` | `deploy/apps/rust-services/runtime` | VPS |
| nginx. / portainer.chakkritton.com | Nginx Proxy Manager / Portainer admin | images | VPS |

Also on Cloudflare: Worker `mr-worldwide` (Scrolly AI, Workers AI), Worker `dock-ai` (Dock chat's model, Workers AI,
route `docker.chakkritton.com/ai/*`, code `deploy/dock-ai-worker/`), Worker `portfolio-visitor-geo` (route
`chakkritton.com/api/weather*`, code `deploy/visitor-geo-worker/`: the reader's approximate place for the portfolio header's
weather, as `x-geo-lat/lon`), DNS (all proxied, SSL Full strict,
Origin CA cert in NPM), **Email Routing** on chakkritton.com (only used by the status Worker to e-mail the
owner when the VPS is unreachable). **Bot Fight Mode and JS detections are OFF** (owner's decision,
2026-10-16): their injected `/cdn-cgi/challenge-platform` script used a deprecated API and cost ~0.5 s of
main thread on every page. Protection left: origin locked to Cloudflare IPs, ufw, fail2ban, per-IP rate
limits in the apps and the API. Note: `cf bot-management update` is a PUT — send every field or the
others reset to defaults.

VPS: ReadyIDC "VPS Game LG2XS+", Ubuntu 24.04, 4 vCPU / 6 GB / 60 GB (upgraded 2026-10-16). SSH alias `vps`
(key-only, root). Postgres 17 (`apps-db`, max_connections=40) behind PostgREST + the `dbgw` gateway serves
Spent-Cost and Portfolio data. It needs no tuning at this size (checked 2026-10-17): both databases are ~8 MB,
the buffer cache hit rate is 99.9 %, shared_buffers 64 MB already holds everything and the container uses
~35 MB of its 384 MB limit. Revisit only if a database grows past a few hundred MB or the hit rate drops.

Thai Weather data sources besides the forecast runs: Air4Thai (PM2.5 now, every 20 min), FMI SILAM
(PM2.5 forecast field, 0.2°, 72 h, every 3 h — `backend/app/extras/pmforecast.py`; adjusted to the latest
Air4Thai readings on every request: inverse distance, fading ~75 km from stations and with lead time, e-folding
36 h — on 2026-10-17 it took Bangkok from ~61 to 21 µg/m³ against stations at 19), MET Norway (days 3–10).
None of them use the Open-Meteo quota. Gusts and visibility are **estimates** derived from the run
(`backend/app/extras/estimates.py`), labelled as such in the UI, API and /developers.

`deploy/apps/rust-services` now runs all ten former standalone Bun services as native Rust:
metrics, health, media, analytics, dbgw, backup, rooms, sync, chat and reminders.
Backup uses a separate pinned tools image. `deploy/apps/services` now holds only the
Cloudflare status Worker and test oracles/JavaScript compatibility fixtures.

**Current Next stack (2026-10-20; Next 16.4.5 since 2026-11-18):** Portfolio, Spent/Cost, Whiteboard, Drive Music,
CalorieFlow and Thai Weather keep **Next on Bun 1.4.5** (since 2026-12-24) for SSR, sessions and server actions.
Their formerly Elysia-owned APIs are native Rust: published Portfolio search/DB health,
Spent/Cost dependency health, Drive token signing, Weather text/RSS; Whiteboard already
uses native Rooms. No Elysia package remains in the new web images. Portfolio Studio
mutations and SSR Prisma reads stay in Next. Builds pin Node 24.24.0 (since 2026-12-24; Node only runs `npm ci` and
`next build`). Both versions stand in `deploy/apps/next.Dockerfile` and `frontend/Dockerfile`.
Thai Weather's numerical HTTP API has run Rust/Axum since Oct 18, with the private
Python numerical worker and separate Python verification container retained. See §9.

## 3. Deploying

- **App repos** (WebProfile, Spent-Cost, Whiteboard, Drive-Music-Web, CalorieFlowWeb, KPI-Log): push to `main` →
  `apps-autodeploy.timer` (every 2 min) pulls, builds and rolls out without downtime (`deploy/rollout.sh`). These repos are
  **private** (the first four since 2026-10-22): each VPS checkout `/opt/apps/repos/<app>` fetches over SSH with its own
  read-only GitHub deploy key (`/root/.ssh/github-deploy/<app>`, title `vps-autodeploy`; set in the checkout's
  `core.sshCommand` with `github-deploy/known_hosts`). A new private app repo needs the same. Native standalone
  services are owned by this repository and are deployed separately. Check: `ssh vps 'journalctl -u apps-autodeploy --since "-15 min" | grep -E "deployed|!!"'`.
- **This repo is NOT auto-deployed.** Branch in use: `claude/vigilant-ride-i3yr1m` (the VPS checkout tracks it).
  - Stacks (since 2026-10-22): **server** = `deploy/docker-compose.yml` (NPM, Portainer, Dock, dock-metrics);
    **apps** = `deploy/apps` (+ Thai Weather's web/api/verify/weather-web-api from `deploy/weather.yml`).
  - weather web: `ssh vps 'cd /opt/thai-weather && umask 022 && flock /run/apps-autodeploy.lock git pull -q && cd deploy/apps && exec 9>/run/apps-autodeploy.lock && flock 9 && docker compose build web && ../rollout.sh web'`
  - weather api: same pull, then `cd deploy/apps && docker compose build api`; assert the old refresher is idle and the latest real
    run is < 6 h old before `up -d --no-deps api`. See `backend/rust-api/README.md`. Only restart
    `verify` when its numerical/verification code changed; a runtime-only API change does not need it.
  - Native app services: pull, then `cd deploy/apps && ./build.sh rust && docker compose up -d --no-deps <svc>`;
    native `backup` is separate: `./build.sh rust && ./build.sh backup`; restart only backup.
  - Postgres: `./build.sh db` (`apps-db:local`, su-exec instead of gosu); run `systemctl start apps-db-backup`
    first, then `docker compose up -d --no-deps db` and `docker restart apps-rest` (PostgREST reconnects slowly).
  - NPM (edge proxy): `cd deploy && docker compose -f docker-compose.yml -f docker-compose.build.yml build
    nginx-proxy-manager`; test a candidate on copies of both volumes with 127.0.0.1 ports before `up -d`. Its
    admin API can still answer 502 after its sites answer (the backend starts later); the swap is ~11 s offline.
  - Rust collector: `deploy/apps/rust-services/README.md`; build `dock-metrics` in `deploy/` with the build
    override (server stack), compare a read-only candidate first, then stop only metrics for its final history save
    before recreating it. Retain `thai-weather_dock-metrics`; no API/verify/web restart is needed.
  - Dock: `deploy/dock/www` is a directory mount (live after `git pull`); its `nginx.conf` is a bind-mounted
    **file** → `docker restart dock` after changing it (validate with a throwaway nginx first).
  - Dock's and symos-updates' image `nginx-slim:local` (`deploy/nginx`): `cd deploy && docker compose -f
    docker-compose.yml -f docker-compose.build.yml build dock`, `nginx -t` both configs with it, then `up -d
    --no-deps dock` and (deploy/apps) `up -d --no-deps symos-updates`.
  - Status Worker: `cd deploy/status-worker && npx -y wrangler@4.144.0 deploy` (wrangler is logged in on the
    owner's Mac). New cron triggers take ~15 min to start firing.
  - Dock chat's model: `cd deploy/dock-ai-worker && bun test && npx -y wrangler@4.144.0 deploy`. A new route or
    secret takes about a minute to reach every edge (meanwhile some requests still reach Dock's nginx, 405, or
    get 401).
- **Use `umask 022` for the locked `git pull`.** Dock serves a bind-mounted
  public directory: tracked static files must be 0644 and directories 0755.
  A pull under `umask 077` creates 0600 replacements and nginx returns 403.
  Apply 077 only to private backup/env creation, never the whole deploy shell.
- One SSH connection per batch of commands: ufw allows **6 SSH connections per 30 s**; beyond that you get
  "Connection refused" for ~30–60 s. Don't poll SSH in tight loops.
- Cloudflare cache: `cf cache invalidate --zone chakkritton.com --body '{"purge_everything":true}' --force`.

## 4. Secrets and access (no values here)

- VPS env files: `/opt/apps/env/*.env` (mode 600) and `/opt/thai-weather/deploy/.env`. Never print them;
  pipe values (e.g. `ssh vps 'grep ^X= …' | wrangler secret put X`).
- Admin passwords: macOS Keychain on the owner's Mac — `security find-internet-password -s <host> -w`
  for nginx.chakkritton.com, portainer.chakkritton.com, docker.chakkritton.com (user `admin` for the last
  two), and the VPS root password (host = the VPS IP, console only). Supabase CLI token: Keychain "Supabase CLI".
- Status Worker secrets: PROBE_SECRET (= `health.env`), HEALTH_TOKEN (= the portfolio assistant Worker's; kept nowhere else,
  so to rotate it set a new value on both), CALORIEFLOW_HEALTH_TOKEN, ALERT_TO.
- Dock chat (`chat.env`): ALERT_SECRET, and since 2026-11-19 LLM_PROVIDER=openai, LLM_BASE_URL
  (`https://docker.chakkritton.com/ai/v1`), LLM_MODEL (one of the Worker's MODELS), LLM_API_KEY = Worker `dock-ai`'s
  AI_SECRET (the value is kept nowhere else; to rotate, generate one, pipe it into `wrangler secret put AI_SECRET`
  and into chat.env, then `docker compose up -d --no-deps chat`). Optional since 2026-11-20: MCP_SERVERS
  (`name=https://…` pairs, comma separated) and MCP_<NAME>_TOKEN (a bearer token for that server) for the chat
  model's MCP tools. Set by the owner on 2026-11-20: `cfdocs=https://docs.mcp.cloudflare.com/mcp` (Cloudflare's
  public docs server, no token, two tools; checked from the Mac and the VPS). To drop it: `sed -i
  "/^MCP_SERVERS=/d"` on chat.env, then recreate chat.
- CalorieFlow (since 2026-10-30 the Rust API holds the secrets): `calorieflow-api.env` (DATABASE_URL, DATA_KEY — see
  below, APP_ORIGIN, AI_URL, AI_SECRET, VAPID_*, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET — a Web OAuth client in project
  `calorieflow-bb756`, set 2026-10-25, TURN_SECRET, TURN_URLS, GIPHY_KEY, FEEDBACK_ADMINS — the owner's user id, who reads the problem reports); the web's `calorieflow.env` keeps only
  API_URL, ORIGIN, AUTH_SECRET (the app-connect cookie), GOOGLE_CLIENT_ID and VAPID_PUBLIC_KEY (both public).
  `CALORIEFLOW_PASSWORD` in `db.env`. Worker `calorieflow-ai` secrets: AI_SECRET (= calorieflow-api.env) and
  HEALTH_TOKEN (= the status Worker's CALORIEFLOW_HEALTH_TOKEN; the value is kept nowhere else — to rotate,
  generate one and pipe it into both).
- KPI Log: `kpi.env` (APP_ORIGIN, APP_SECRET, DATABASE_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (a Web OAuth client in a
  Google project of its own, set 2026-12-24), NEXT_SERVER_ACTIONS_ENCRYPTION_KEY) and `KPI_PASSWORD` in `db.env`. APP_SECRET
  seals the ClickUp tokens: with a new one everybody connects ClickUp again. Optional: `SIGN_UP=closed` stops new accounts,
  CLICKUP_CLIENT_ID and CLICKUP_CLIENT_SECRET show a "connect with ClickUp" button (redirect
  `https://kpi.chakkritton.com/api/clickup/callback`).
- Google Picker API key for Drive Music is commented out in `drive-music.env` (see §7).

## 5. Rules that cost time to rediscover

- **Do not ask for a new DNS name in its first minute.** A public name server that is asked before Cloudflare has the record
  keeps "no such name" for 30 minutes (the zone's SOA), for everybody who uses it: on 2026-12-24 kpi.chakkritton.com did not
  open for the owner because of such a check at 1.1.1.1. Look at the record with `cf dns records list`, wait two minutes, then
  ask. To clear 1.1.1.1: `curl -X POST 'https://one.one.one.one/api/v1/purge?domain=<name>&type=A'` (and AAAA, HTTPS).
- **Never trigger extra forecast runs** (no manual `POST /runs`, avoid needless api restarts): one run uses
  ~2,135 of Open-Meteo's 10,000 free calls/day (2,135 locations × 10 variables = 1 call each); 4 scheduled
  runs ≈ 8,540. Keep `HOURLY` in `app/sources/openmeteo.py` at ≤ 10 variables (a test pins it): with 11 every
  location counted 1.1 and the 18Z run of 2026-10-16 failed with 429 (the limit behaves like a rolling day).
  A failed run retries every 30 min. The api skips its start-up run if the latest is < 6 h old.
- **Tests must not touch the owner's real data**: don't post to Dock chat (`/api/chat`, `/chat/alert`), don't
  send pushes or alert e-mails, delete test rows you create. A test once filled the owner's chat.
- **Backups**: Dock → เพิ่มเติม → สำรองข้อมูล makes `chakkritton-server-backup-<date>.zip` (encrypted with the
  owner's passphrase; `restore.sh` inside). Make sure one recent bundle exists before risky server work.
  Nightly `pg_dump` too (`apps-db-backup.timer`, 14 days, `/opt/apps/backups`).
- **Off-server copy on the owner's Mac** (2026-11-15): a launchd agent (`deploy/mac-backup/install.sh`, hourly,
  one bundle a day) pulls a whole-server bundle onto the SSD (`/Volumes/SSD256GB/Backups/vps`, newest 3 kept, older
  ones deleted only after a good new one). It verifies zip, checksum, decryption and the tar listing; failures go to
  `~/Library/Logs/vps-backup.log` and one macOS notification a day. The VPS cannot reach the Mac, so a taken-over
  server cannot delete these. SSH host `vps-backup` = key `~/.ssh/id_ed25519_vps_backup`, forced command
  `restrict,command="/usr/local/sbin/backup-export"` in root's authorized_keys (installed copy of
  `deploy/apps/backup-export.sh`; reinstall by hand after changing it). It accepts only the passphrase whose SHA-256
  is in `/etc/backup-export.sha256`; the passphrase is in the Mac's Keychain ("VPS backup passphrase", account
  vps-backup) and opens the bundles (`restore.sh`). The job runs as the "VPS Backup" applet because macOS does not
  let launchd's bash write to an external disk.
- **Plan upgrades / re-provisioning** at ReadyIDC run cloud-init as a new instance: SSH host keys change and the
  root password is reset to the panel's. Verify host keys from inside before trusting them; set the root
  password back to the Keychain one.
- Next.js app builds on the VPS need the host network + DB mapping (`build.sh`); without it Portfolio's ISR
  pages prerender empty. Portfolio's Prisma pool is capped (2 while building, 5 at run time) because
  `max_connections=40` is shared.
- Next runtime images must create `.next/cache/images` as UID/GID **1000:1000** before Docker seeds
  cache volumes. Existing root-owned named volumes need a one-time ownership repair; rebuilding the
  image cannot change an existing mount. Next memoizes disk-cache initialization failures, so an
  affected process also needs a rolling restart after the repair. Never use world-writable caches.
- Next container health checks use **`/api/healthz`**, not a rendered page or a database/auth probe.
  `init: true` forwards shutdown signals to Bun. Spent/Cost bypasses its auth proxy only for this exact
  liveness path; other application routes remain gated. Public dependency probes (`/api/health`) stay.
- Cloudflare Speed Brain may answer speculative document prefetches with **503** and
  `cf-speculation-refused: prefetch refused: not eligible`, with `sec-purpose: prefetch` on the request.
  These do not reach the origin and do not mean the app is down. Distinguish this exact response in
  browser checks; do not hide other 5xx responses or change Cloudflare settings to make a test pass.
- **Thai Weather's map without WebGL** (iOS Lockdown Mode, 2026-12-03): `WeatherMap` falls back to
  `lib/flatMap.ts`, a Canvas 2D stand-in that takes the same sources, layers and calls (only the expression
  operators and methods WeatherMap and MapPage use today). A new MapLibre call or style expression in those two
  files needs a counterpart there; check with headless Chromium `--disable-webgl --disable-3d-apis`. The map glass
  (WebGL) is skipped on it, so the panes keep Glisse's glass.
- **Blur in Lockdown Mode** (2026-12-07): only `-webkit-backdrop-filter`, and only with literal values (a `var()`
  anywhere in it computes to `none`). Every app restates its blurs behind `<html data-literal-blur>` (Dock: an
  `@supports` block that stays last in style.css); a new glass surface, `--lg-blur` value or `backdrop-blur-*` class
  needs its literal there too. See §9 "Lockdown Mode glass".
- Pages scroll inside `.app-main` (Thai Weather) / `<main id="app-scroll">` (Drive Music), not the window.
- **No `docker volume prune` on the VPS.** `dock-scan-cache` (Trivy's database, about 1.9 GB) belongs to the
  nightly image scan, whose container is removed after each run: between runs Docker lists the volume as unused
  and "reclaimable". `rust-check-*` are caches of the Rust check recipe. Build cache and unused images are safe to
  clear; at 42% disk use (2026-12-07) nothing needs it.
- iOS 27.2 shows letter tiles for every site in "Add to Home Screen" (github.com too) — an iOS bug. Don't
  rework the icons again.

## 6. How to check your work

| Repo | Checks |
|---|---|
| this repo `backend/` | Pinned Rust build/fmt/Clippy/tests: `backend/rust-api/README.md`; `.venv/bin/ruff check app tests scripts verify && .venv/bin/ruff format --check app tests scripts verify && THWX_RUST_TEST_BIN="$PWD/rust-api/target/debug/thwx-api" .venv/bin/pytest -q` |
| this repo `frontend/` | `npx tsc --noEmit && npx vitest run && npx next build` |
| `deploy/apps/services` | `bun test` (`bunx tsc --noEmit -p .` — errors under `src/vendor/` are pre-existing) |
| `deploy/apps/rust-services` | Rust 1.90.0 `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked`, `cargo build --locked`, then `python3 tests/http_contract.py` (see its README) |
| Spent-Cost | `npx tsc --noEmit && npx vitest run && npm run build`; reminders: `cd reminders && bun test server.test.ts` |
| Drive-Music-Web | `npx tsc --noEmit && npx vitest run && npm run build` |
| WebProfile | `npm run build` (`tsc` reports a missing type for `@/assets/ai/land.png` until a build has run — pre-existing) |
| Whiteboard | `npm run typecheck && npm run lint && npm run check && npx next build`; rooms end to end: `node scripts/server.mjs` (ws://localhost:1234, the build's default) + `next start` |

Browser checks run against production with Playwright (Chromium/WebKit, iPhone 13 emulation). Lighthouse:
`npx -y lighthouse@13.5.0 <url> --output=json` with Playwright's Chromium as `CHROME_PATH`.
Build the Rust binary before backend tests: omitting `THWX_RUST_TEST_BIN` skips the real HTTP
integration cases and is not a complete backend check. Test sockets need local socket permissions.

Without a local toolchain (2026-12-06: Homebrew removed python3.14, so `backend/.venv` no longer starts; there is
no local cargo), run the suites on the VPS in throwaway containers, `nice -n 19 docker run --rm --cpus 2
--no-healthcheck` (without it a run longer than ~2 min turns "unhealthy", and the status Worker reports any unhealthy
container as the server down: a Dock alert and a push, 2026-12-07):
- backend: `pip install --target <tmp>` pytest 9.1.1, pluggy 1.6.0, iniconfig 2.3.1, packaging 26.3, fastapi
  0.143.0, starlette 1.8.0 inside `thai-weather-api:local`, then run that image `--network none --user 0
  -e HOME=/tmp -e PYTHONPATH=/deps -e THWX_RUST_TEST_BIN=/usr/local/bin/thwx-api` with the deps and
  `/opt/thai-weather/backend` mounted read-only: `cp -r /src/. /tmp/work && cd /tmp/work && python -m pytest -q
  -p no:cacheprovider` (345 pass).
- rust-services: `git archive HEAD deploy/apps/rust-services` into a temp dir, mount it in the Dockerfile's pinned
  `rust:1.90.0-bookworm@sha256:3914…` with `CARGO_HOME` inside the mount; the image has no rustfmt/clippy, so
  `rustup component add rustfmt clippy` first (the image itself stays unchanged). It has python3 for the
  contract tests.

## 7. What is left

### Waiting for data (nothing to do until then)
- Temperature MLP switches itself on after 90 days + 20,000 pairs (≈ mid-January 2027; 53 days, 90k pairs
  on 2026-12-05). Progress: thai-weather…/verification.
- Rain MLP is ON since the 2026-12-03 16Z fit (52 days, 13,992 rain hours). 2026-12-05 fit, last 14 days:
  Brier raw 0.0578, logistic 0.0544, MLP 0.0520 (4.3 % better than logistic; the gate is 2 %). It turns
  itself off again on any daily fit that misses the gate.
  It did so from the 2026-12-14 fit (12-16: logistic 0.0371, MLP 0.0366, 1.4 %) and stays off until it wins
  by 2 % again. Check of 2026-12-17 (last 30 days, read-only): hours forecast while the network was on
  (12-03..12-16, the first dry weeks, rain in 2.7 % of hours) scored Brier 0.0267 against 0.0264 for today's
  logistic on the same hours and 0.0262 for the rate itself, so it gained nothing there; it over-forecast the
  10-40 % range (shown 33.5 %, rained 8.1 %). Logistic hours: 0.0467 against 0.0522 for the rate. A day-by-day
  backtest of the logistic fit window (7, 10, 14, 21, 30 days; 166,823 unseen hours from 11-12) moved Brier
  by under 1 % (0.0447-0.0451): the 30-day window stays. Scripts that did it read the DB with `mode=ro` inside
  the verify container (`docker exec -i thai-weather-verify python -`).
- ~2026-10-23: recheck rain-occurrence frequency bias (was 4.7–5×) after the probability-matched-mean change
  (report section 6) and the chance-of-rain calibration (section 8).
- 2026-11-13: learned temperature bias rechecked. Hold-out stations ran ~0.8 °C cold because the per-station
  bias fades away from stations; a regional background (300 km Gaussian of the station biases, pulled to the
  national mean; `app/downscale/tempbias.py`) now fills in there. `verify tempbias` switches it on daily only
  while it cuts the hold-out MAE (fit on the 30 days before the last 14, scored on those 14; >= 2000 pairs,
  >= 0.02 °C): first check 1.564 -> 1.354 °C, bias -0.73 -> -0.02. Result in `temp_bias.json`
  (`background`, `background_check`) and the report's learning section. The MLP path, once active, replaces it.

### Needs the owner's decision
- **Memory limits** were removed on the owner's instruction (2026-10-19). The rooms/sync services now cap
  themselves in code (2026-10-22: ~1 GB of Whiteboard documents in total), so container limits stay off.
- **Admin UIs** nginx./portainer.chakkritton.com sit behind Cloudflare Access since 2026-11-13 (see Security).
- **WRF 3 km**: not feasible on this VPS (full domain ~9–18 h per run even on the 14-core plan). Options: rent
  compute per run, a smaller nested domain, or ingest an existing high-resolution model.
- **Drive Music** stays on `drive.readonly` (Google shows a warning at login unless the app passes
  restricted-scope verification, which the owner declined). The Picker/`drive.file` code is kept; it failed
  in iPhone Safari (third-party cookies).

### Other follow-up work
- **All ten standalone Bun → Rust ports are complete and deployed.** The five web
  apps retain Next/Bun and now call native Rust for their formerly Elysia-owned APIs.
  See §9 and `deploy/apps/rust-services/runtime/README.md` for boundaries/deploy order.
- **gRPC pilot live (2026-12-14):** health's calls to rooms, sync, reminders and chat (alerts) go over gRPC
  (h2c, internal networks; `deploy/apps/rust-services/runtime/README.md`). The owner chose Rust-to-Rust first;
  next steps, only if asked: Next to Rust (the Python worker's socket costs 0.5 ms a call: not worth gRPC). Browsers stay on HTTP/JSON.
  2026-12-17, owner asked for Next to Rust: measured first from inside the weather web container (Bun 1.4.2), read-only.
  Plain `fetch` (HTTP/1.1 keep-alive) to rooms `/health` p50 0.19 ms; h2c `Probe/Status` to rooms 0.5-0.6 ms; JSON.parse
  of the biggest SSR payload (provinces, 82 KB) 0.9 ms. SSR calls are server work, not transport (meta 8 ms,
  alerts 11, verification 3, provinces 90), and most go through Next's data cache (`revalidate`). Bun's
  `node:http2` ends normal gRPC calls but never closes a stream on a trailers-only reply (every gRPC error), so
  grpc-js/Connect on Bun would need a workaround. Not adopted: no gain. Browser gRPC-Web also rejected (protobuf
  runtime in every page, POST loses caching, the public API stays JSON anyway). The 90 ms led to 5641fed:
  `provinces()` rebuilt the day-coverage table once per province (7,392 strftime calls); now once, 87 -> 5 ms,
  output identical on the live run.
  Deployed 2026-12-17 07:24 UTC: backend tests in the new image 365 passed; API recreated with the refresher idle
  and run 20261217T0600Z 0.6 h old (same run after, no new fetch); `/api/v1/provinces` 11-15 ms end to end inside
  the VPS. Rollback: `thai-weather-api:rollback-20261217`, which `verify` still runs (recreated on it earlier the
  same day); untag it when verify is next recreated.
  Same day, an endpoint sweep (24 GETs, read-only, VPS host to the container, p50): everything 1-15 ms except
  `air/forecast` 78 ms (353 KB) and the first `forecast` for a new place 0.26-0.7 s (MET Norway fetch, cached after;
  left as is). `alerts` 4.7 ms and `meta` 1.9 ms in Python: nothing to fix. 9fd4e6e keeps the encoded PM2.5
  forecast until the SILAM field or the set of fresh station readings changes and answers If-None-Match: 6-8 ms
  after the first build, 304 through Cloudflare (origin gzip keeps the strong ETag). Deployed 07:51 UTC (tests 366
  passed, run 1.05 h old, refresher idle, same run after). Note: right after an API restart `health` shows
  `last_success: null`, so check the run age with `meta.run.created`. The provinces-only image was not kept;
  rollback is still `thai-weather-api:rollback-20261217` (before both changes).
  Then e85593f + fcd04f2 (owner asked): the worker gives `meta`, `point`, `forecast`, `provinces`, `province`, `alerts`,
  `air_stations`, `nowcast` and `nowcast_frames` a strong ETag over the exact JSON body (`worker.TAGGED`,
  `with_etag`) and answers a matching If-None-Match, weak or listed, with 304; the Rust handlers for point,
  forecast, nowcast, province and alerts now forward If-None-Match (only the simple routes did; test_rust_http
  caught it). Contract tests accept a tag only where the legacy API had none. Rust fmt/clippy/7 tests, backend 366
  passed; deployed 08:20 UTC (run 1.5 h old, refresher idle, same run). Through Cloudflare all nine answer a
  repeat with 304 0 B (bodies under 1 KB come back as W/ tags from Cloudflare and still match). Pages 200.
  2026-12-18 (owner said go): verify recreated on `thai-weather-api:local` (run 20261218T0100Z already archived,
  no errors after) and `thai-weather-api:rollback-20261217` removed, so no API rollback image is kept: revert in git
  and rebuild. Same day dock-metrics moved to DB-IP 2026-12 (11593ff; a full-mode candidate on a temp data dir and
  127.0.0.1 only loaded 366,769 IPv4 + 344,474 IPv6 ranges, 0 unlocated; live swap healthy in 9 s, 7-day history
  intact, no security event for the candidate since it was neither compose nor privileged; rollback tag removed
  after). /root cleaned of 47 old deploy logs, scripts and backups; left: `origin-ca` (the two SymOS
  accounts-DB dumps of December 1 and 3 were deleted 2026-12-24 with the owner's yes; the nightly backup has that database).
- **Patches (checked 2027-01-01, a fresh Trivy scan + host + npm audit):** host has nothing pending. Ten containers still ran
  an `apps-rust` image that no longer had a name, so the scan skipped them: recreated on the current one (2026-12-26), all
  healthy. Left: `apps-turn` sqlite-libs 3.54.1-r2 (2 HIGH, built 12-30: from 2027-01-13 by the 14-day rule; coturn's
  SQLite file is in an empty tmpfs), krb5 1.22.5 in `apps-db` and `apps-turn` (from 2027-01-02), `ws` 8.23.4 in Whiteboard (12-18; only
  its local `scripts/server.mjs`, the live rooms are Rust), minimatch in ESLint. Portainer's 4 HIGH wait for its makers.
- **Patches (checked 2026-12-24, nightly Trivy + host + npm audit + OSV):** host has nothing pending, no fixable
  CRITICAL/HIGH in our images. Waiting for the 14-day rule: krb5 1.22.5 in `apps-db` and `apps-turn` (built 12-19, from
  2027-01-02; only a Kerberos server is affected). Waiting for others: Portainer's 4 fixable HIGH (2.45.6 is its newest),
  NPM with nginx 1.31.11, a fix for pillow. Held on purpose: Bun 1.5, Next 16.5.3, TypeScript 7, ESLint 10.
- **Patches of 2026-12-18:** host has nothing pending (no
  reboot). Portainer 2.45.6 LTS went in the same day (21c45f8, owner waived the wait): data saved to
  `/root/portainer-20261218/portainer-data.tgz` (0600 dir), DB migrated, status 2.45.6, Dock's `/api` answers 401
  without login; rescan: Portainer 12 -> 4 fixable HIGH (docker/cli, buildkit, go-archive still bundled). Rollback
  `portainer/portainer-ce:rollback-20261218`; timer `cleanup-portainer-20261225` removes it and the tarball on 12-25.
  Then the owner waived the wait for the rest too (e5b4ef0, f0acc77): `ALPINE_UPDATES`/`DEBIAN_UPDATES` 2026-12-18
  everywhere; backup pins BusyBox 1.37.0-r24 and postgresql-common 1.2-r2 (Alpine 3.22 keeps only the newest
  revision, so the r22/r1 pins failed). New images: BusyBox r24 (3.22) / r35 (3.24), krb5 1.22.4, SQLite 3.54.1-r1,
  shadow 4.17.5. Built by a unit holding the autodeploy lock (12 images tagged `:rollback-20261218` first), then:
  five Next apps + weather web by rollout.sh, backup, TURN, Dock + symos-updates (`nginx -t` on both configs with
  the new image first), apps-db-backup + a symos-accounts-db dump, db + symos-accounts-db (healthy in 15 s),
  apps-rest restarted; NPM after a candidate on copied volumes matched all 13 hosts (status, HTTP version, the http
  redirect) and the admin API, swap 9 s offline; api with the refresher idle and run 3.6 h old (provinces and
  alerts ETags identical after; meta differs only by `status.last_success`), verify on the same image. Rescan: every
  image 0 fixable CRITICAL/HIGH except Portainer's 4 (vendor). Two "คอนเทนเนอร์ใหม่" warnings at 11:39/11:41 on
  Dock's security page are the build check's throwaway `docker run --rm` containers (no chat alert). Timer
  `cleanup-patch-20261225` removes the 12 rollback tags and `/root/patch-20261218` (logs, dump) on 12-25. Image rebuilds for Alpine busybox r22/r33
  (CVE-2026-38754, shell word-splitting DoS; 10 images, published 12-18) eligible 2027-01-01; krb5 1.22.4 (KDC only),
  sqlite r1 (`.recover` in the CLI only) and Debian shadow 4.17.5 (LPE needs AccountsService) from 12-17, eligible
  12-31. None is reachable in how these images run, so no waiver was asked.
- Whiteboard has no skeleton (the board opens fast; fine as is).
- Portfolio redirects `/` → `/en` for English browsers (~0.8 s on Lighthouse, which browses in en-US).
- `restore.sh` has been exercised with `--check` and partial restores, never end-to-end on a fresh server.

### Watch after deploys of 2026-10-17 → 18
- **Rust API (2026-10-18):** the first ordinary forecast after cutover completed successfully at
  **13:55 Bangkok**, publishing real run `20261018T0600Z-open-meteo`, created
  `2026-10-18T06:55:58.323593+00:00`. At 18:23 Bangkok the refresher was idle, without errors;
  the API container had not restarted. Forty-two normal verification cycles had accepted
  observations through Rust by 18:27, with no rejection or loop failure; the new run was archived. Keep verify's in-use image and the pre-Rust rollback tag.
- **Portfolio CPU:** scanner rejection and owned-image routing are addressed separately (see §9).
  The owner explicitly paused further CPU investigation to prioritize Rust migration. Raising RAM
  did not help; do not resume tuning without new direction. All six Next sites run Bun 1.4.5
  since 2026-12-24.
- **Spent/Cost speed**: signed-in pages had TTFB p75 ≈ 2.1 s (Dock → สถิติเว็บ → expenses). The proxy and
  server actions now verify the session with `supabase.auth.getClaims()` (local ES256 check) instead of
  `getUser()`. The owner confirmed sign-in works (2026-10-22); still watch that TTFB drops. If a deeper
  look is needed: `/` also runs `ensureMonth` and four queries; `/settings` still calls `getUser()` on
  purpose (linked identities).

### Ask the owner to confirm on the iPhone
- CalorieFlow app: reinstall before the free-team profile ends (2026-11-20 08:12 Bangkok), which also brings the
  2026-11-18 audit fixes; then look over a skin other than classic at night (colours were synced wrong before).
  The Release of 2026-11-19 20:42 (native 1cd5995) is built and waits for the cable: it also brings the water
  card's amount field that empties after adding (type an amount, press +: the box empties and the keyboard goes).
- CalorieFlow: passkey sign-up with Face ID, Web Push (needs the Home Screen app); after 2026-10-25 evening: the PIN lock, skins (incl. Halloween), the Health page animations,
  photo estimates on real meals, and the Thai date format (Buddhist year) under Bun.
- New Drive Music skeletons with the real Google session (browser checks used mocked auth/data).
- Collapsed bottom sheet no longer covers the map controls (safe-area fix).
- Bottom-nav tab scrolls to top in Spent/Cost and Drive Music (behind a login, not tested by us).
- Confirmed by the owner on the iPhone on 2026-11-19 ("everything passes"): the redesigns with real data
  (Spent/Cost, the Whiteboard's pinch, "more" menu and Share), the studio's Home backdrop card, the glass edges,
  CalorieFlow's bar that turns with the backdrop (its fade, and the tab change of 9c20308), Dock's chat with the LLM.
- Spent/Cost's new settings list signed in (the notifications row should read this device's state), and the
  portfolio's capsule header on the iPhone (frosted glass on phones and tablets by design; desktop Safari and
  Firefox bend a copy of the page since 090fdab).
- Drive Music's pill and player card over a dark cover on the iPhone (the same flip as CalorieFlow's bar; not asked
  separately).
- Dock's chat with tools (2026-11-20): questions such as "how was the server over the last 24 hours", "check
  security", "is site X down", "last month"; under each answer "ดูข้อมูลจาก …" lists what the model looked at. If the
  answers feel slow or thin, LLM_MODEL in chat.env can name the other model (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`).
- The status alert e-mail (sent once as a test on 2026-10-16) renders well in Gmail and is not in spam.
- The PM2.5 view (button PM2.5 on the map): forecast shading + station dots, no other layer at the same time.

## 8. Where the sites stand (Lighthouse 13.5, mobile, 2026-12-24)

| Site | Perf | A11y | Best practices | SEO | Agentic (12-07) |
|---|---|---|---|---|---|
| thai-weather /map | 97–100 | 100 | 100 | 100 | 100 |
| thai-weather / (home) | 98 | 100 | 100 | 100 | 100 |
| chakkritton.com / (Desk) | 67 (the 3D scene without a graphics card: 1.6 s of blocking; FCP and LCP 1.5 s) | 100 | 96 (Page Shield's report-only policy) | 100 | 100 |
| chakkritton.com /about, /blog, /projects | 96, 85, 97 | 100 | 100 | 100 | |
| calorieflow / | 100 | 100 | 100 | 92 (canonical, by design) | 100 |
| expenses /login | 100 | 100 | 100 | 100 | 100 |
| whiteboard / | 99 | 100 | 100 | 100 | 100 |
| docker (Dock) | 99 | 100 | 100 | 54 (noindex, by design) | 100 |
| drive-music | 96 | 100 | 100 | 100 | 100 |
| status (2026-10-16) | ~97 | 100 | 100 | 100 | 100 |

Thai Weather's map was 76–82 while Glisse's rim, a `background-image` data URL drawn once the page is idle, was its
largest paint (5–6 s simulated). The rim is a `border-image` now (base.css), which is no LCP candidate: the largest
paint is the legend's text (0.33–0.52 s observed, 3.7–4.0 s simulated).

Performance moves ±10 between runs. The map page renders on the server now; only `WeatherMap`
(MapLibre) is `dynamic(..., { ssr: false })` inside `views/MapPage.tsx` — keep it that way, and keep
browser-only reads (localStorage, navigator) in effects so the two renders match.

## 9. Recent changes (2026-10-14 → 29)

### Dock: a group for SymOS, and Docker's new mark (2027-01-01, Claude)

- SymOS's six containers are a group of their own (`SERVICES` and `GROUP_ORDER` in `deploy/dock/www/app.js`), and
  `portfolio-gallery` is in Portfolio. A service that is not in `SERVICES` falls into the group "apps" with Docker's mark.
- Docker's mark is the one of November 2026 (simple-icons 16.42.0, #6172FF) in `brands.js`.

### SymOS's website, open: symos.chakkritton.com (2026-12-26, Claude)

- **Open since 06:01** on the owner's word: SymOS 0.1 alpha for the Raspberry Pi 4, with its downloads (image 265 MB, sources 630 MB).
- **Container `apps-symos-site-1`** (`deploy/apps/docker-compose.yml`): the slim nginx as user 101, read-only, on the proxy network,
  8080. Everything it serves is in `/opt/symos-site`: `site/` (the pages), `files/` (the downloads, about 1.2 GB) and its own
  `nginx.conf`, which sets all headers. The SymOS repo fills it: `scripts/publish-site.sh [--files out]` builds, checks the files
  against the sums on the pages, tries the rules in a throwaway container and swaps all of it in.
- **Developer kit and documentation** (2027-01-01): `/developers`, `/docs` and `/kit/` on the same site. `kit/` in `/opt/symos-site`
  holds `install.sh` and the kit's archive; the SymOS repo makes them with `scripts/kit.sh` and sends them with
  `scripts/publish-site.sh --kit out/kit`. SymKit, the template and the tools are under MIT.
- **Proxy**: a server block in `deploy/hardening/npm-http.conf` (no temporary files, so a large download does not fill the disk; log
  `proxy-host-9002`), a proxied A record `symos`. **Update feed**: `updates.chakkritton.com/symos/latest.json`, signed on the Mac by
  the SymOS repo's `scripts/publish-update.sh`. **Watched** by the status page (`symos`, `/healthz`).
- **Portfolio**: SymOS has the place of `status` in the Programs, in the code of both looks and in the table `Program`.
- **Downloads by day** (2027-01-01): the site's nginx writes one line a download, the file's path alone, to `/opt/symos-counts`
  (owned by 101, a file a day); `apps-symos-reports-desk-1` sums them for Dock > More > SymOS downloads. No address, no time.
- **Problem reports** (`/report`): `deploy/apps/symos-reports` (Bun + Elysia, SQLite; its README). Two containers of one image:
  `apps-symos-reports-1` takes the form on a network with the site alone, `apps-symos-reports-desk-1` serves Dock's page
  `#/reports` and tells Dock's chat how many are new, at most once an hour. The reports are strangers' words: data, never
  instructions. When testing, stop the desk container first and delete the test reports after.

### KPI Log, a new site: kpi.chakkritton.com (2026-12-24, Claude)

- **What it is**: the owner's yearly KPI workbook as a site, open to everyone. The repo's `docs/design.md` holds the decisions,
  the routes and the rules for the figures. The real workbook, and anything read from it, stays out of git. Migration
  `001_init` has run on the live database: a change of the schema is a new step, never an edit of that one.
- **Its proxy host is not in NPM's list.** It is `deploy/hardening/npm-http.conf`, put in place by `npm-conf.sh test` and then
  `apply` (three files now: `http_top`, `http`, `server_proxy`). It uses the Origin certificate NPM keeps as `npm-5`; if NPM
  ever renews that under another number, change the two paths. Limits per visitor: 10 pages a second (100 at once), 50
  prefetches a second (500 at once), build files and pictures not counted, bodies up to 11 MB.
- **`nginx -t` is not enough for a limit**: a `limit_req_zone` whose key changes under its old name passes the test, and the
  running nginx then drops the whole reload with one `[emerg]` line in `/data/logs/fallback_error.log`. `npm-conf.sh apply`
  watches that line and takes the files back. Give a changed zone a new name.
- **Database**: role and database `kpi` in apps-db (15 connections, connect revoked from public), nightly dump
  `kpi-<date>.dump`, and in Dock's server bundle. Checked: the dump restored into a throwaway database with the same rows; a
  bundle made under a throwaway passphrase held `db/kpi.dump` and `env/kpi.env`. `db.env` has the new KPI_PASSWORD, so the next
  full `docker compose up -d` in `deploy/apps` recreates apps-db: use `up -d --no-deps <service>` meanwhile.
- **No memory or processor ceiling** (the owner's direction of 2026-10-19): `cpu_shares: 512` and `oom_score_adj: 500` put it
  last in line instead. On the VPS, 10 to 20 requests at once: start page 39–74 a second, overview 34, tasks of a year with
  150 rows 19 and with 5,000 rows 6 (p50 1.5 s); 250 MB at most.
- **Watched** by the status page (`kpi`, `/api/health`, which asks the database at most every 5 s) and Dock's statistics.
- **Portfolio**: KPI Log is in Programs: the built-in list and the icon in both looks, and a row in the table `Program`.

### Dock's page changes, Bun 1.4.5, figures and pictures on the desk (2026-12-24, Claude)

- **Dock stood still when its pages were changed quickly.** The overview drew all of its 75 charts at once at every visit,
  though two are on the screen. Now (0206a36) `charts.js` draws a chart only near the screen, a few milliseconds of them a
  frame, and leaves out points that share a pixel (peaks stay); `app.js` keeps each page's last answers, so a page opened
  again shows them at once and asks anew, and leaving a page drops its requests. Sixteen quick changes stood still for
  563 ms in all before and 20 ms after (Chromium), 9.3 s and 0.1 s in WebKit at a phone's size with 24 hours shown. A new
  chart goes through `charts.js`, a new page asks through `ask`/`askApi`/`askDocker`, or it loses both.
- **dock-metrics** (d89923c): `/metrics?range=…&for=dock` leaves out containers that are gone and columns nobody draws
  (7 days: 8.5 MB before, 0.9 MB now). Without `for=dock` the answer is as before.
- **Versions**: Bun 1.4.5 and Node 24.24.0 in the six Next sites and the Gallery look (a2ff726), Node 26.15.0 and mysql2
  3.26.1 in NPM (82dd214, offline for 9 s). Every new image ran beside the live one first: same status, headers and
  size. Rollback tags `:rollback-20261224` (nine images; `dock-metrics` has one too) and copies in `/root/patch-20261224`
  and `/root/dm-20261224`: the timers `cleanup-dm-20261231` and `cleanup-patch-20261231` remove them. Dock's security page
  lists the four unit files as new: they are these two timers.
- **Map**: an alert pin has 24 px to press. Where two are nearer than that, the lesser one only shows until the map is
  closer (f17acaa).
- **Slow presses are named**: the portfolio and Drive Music send which control was slow with their INP, as CalorieFlow
  does (table `taps` of the analytics). To read in January: iPhones measure about 330 ms again and again on the portfolio
  and on CalorieFlow, and one press in Drive Music took 1.8 s; neither could be repeated here. The portfolio also sent a
  load's figures again after every change of language (92 of 384 INP rows in 14 days were repeats, ae86ec5), so its
  numbers in Dock from before 2026-12-24 count some visits several times.
- **Desk** (WebProfile): two pictures and the cover of the song playing hang on the wall (`desk/wall-art.ts`), and each
  festival has a figure on the desk, on a phone on the computer (`desk/figures.ts`). The figures are modelled as signed
  distances in `scripts/desk-figures`; `build.mjs` writes `public/desk/figures/*.bin`. The new year's one shows the coming
  year by the page's clock. Browsers without WebGL get them too: after a change of the desk, its books or a figure run
  `node scripts/desk-pictures.mjs` (a minute); it leaves holes where the site's colour shows, and holds the new year's
  numerals up to 2031. The snow at the foot of the intro is a smooth bank with a fine grain. Gallery got the snow and the two
  changes of the statistics, not the wall and the figures.
- **whoami.chakkritton.com is deleted** (owner's ask): the Worker `whoami`, its custom domain and its DNS record. Nothing
  linked to it. The code is in git history (`git checkout 29de731 -- deploy/whoami-worker`); `wrangler deploy` in that
  folder would bring the site back.

### Drive Music in 3D; the portfolio's Desk look, now its `main`; nginx's limit per visitor (2026-12-23, Claude)

- **Drive Music** 517bbce and 685d4d3, live: Now Playing is a record player in CSS 3D (`components/three/`), no WebGL. The
  tonearm rests beside the record while nothing plays, and lifts, swings and lowers as a track starts (`Tonearm.tsx`);
  the title's box has a fixed height, so the controls stay put. Way back: revert those two (before them `e5d0fab`).
  Safari's engine sorts 3D planes by their middles and tears them while a plane's 3D transform moves: every plane there is
  the same size (`inset: 0`) and only 2D transforms inside a plane are animated.
- **Two looks, by name**: **Desk** (3D, branch `main` of WebProfile) and **Gallery** (the earlier one, branch `gallery`).
  The owner on 12-23: Desk for now, Gallery kept in a branch of its own. The owner says "switch to Gallery" or "switch to
  Desk".
- **Desk is live on chakkritton.com** since 12-23, 13:15. It is `main` since that evening (before, the branch
  `redesign-3d`), so a push to `main` deploys it by itself. Gallery runs beside it on the same live database
  (`apps-portfolio-gallery-*`); after a push to `gallery`, `deploy/apps/portfolio-look.sh build`. The same script says
  which one the domain shows: `status`, `gallery`, `desk`. The switch is one line that nginx reads
  (`/data/nginx/custom/portfolio_look.conf`, included by `hardening/npm-server_proxy.conf`); 60 of 60 requests were
  answered during one. On the Mac: `Projects/WebProfile` is Desk, `Projects/WebProfile-gallery` a worktree of Gallery.
- **nginx, for all sites** (12-23, both approved by the owner): `deploy/hardening/npm-conf.sh apply` tries
  `npm-http_top.conf` and `npm-server_proxy.conf` on an nginx of its own and then puts them in the live one. One visitor
  of chakkritton.com gets 20 requests a second with 500 in hand, then 429; `/_next/static` and `/desk-set` are not
  counted, no other site is limited. In 30 days of its log (5,377 visitors) the most a person's browser had asked for at
  once was 179. A test that opens many live pages at once is refused too. While a rollout runs two versions, a 404 is asked
  again of the other container: half of the requests for a file that only one version has came back 404 before; in the
  rollout of 1da86f7, one of 274 (nginx's workers learn of the new container within 10 s, not together).
- **What Desk is**: a completely new design, the site as the owner's desk. The home page is one 3D desk whose camera
  moves with the scroll (three.js, all models from code, `components/desk/`); without WebGL (the owner's iPhone in Lockdown Mode) pictures of the same desk go
  with the scroll, each bent towards the next (`film.ts`, a worker decodes them; `public/desk/`, made by
  `scripts/desk-pictures.mjs`; run it again after changing the desk or its books). The scene is made once a visit and kept
  between pages; a splash screen (`desk-splash.tsx`) stands until it is ready, never a picture. The phone on the desk has
  the visitor's time. Article and project pages open with Gallery's cover header.
  Styles: `app/desk.css`; a framed block in a text (code, table, card) takes `--inlay`, never the sheet's own colour.
  Icons and launch screens: `lib/brand-assets.ts`, a changed drawing needs a new name. Unused there and to be deleted
  once the owner keeps Desk for good: the old intro and its backdrops, the splash,
  the loupe, the panels' glass and its page copy. The studio's intro backdrop does nothing in it; a corner radius of 0
  means the design's own 18 px.
- **One database, two looks**: Desk changes nothing in the data (no migration, the same `Setting` rows). What only
  Gallery uses, the backdrop and the corner radius, keeps its values and its controls in a drawer at the end of the
  studio's Home page tab, and has no effect on Desk. Keep it so.
- **Load, security and speed test of Desk (12-23, 1f6bb3f live)**, from inside the VPS with one processor for the test:
  about 200 home pages a second, 32 to 44 of `/en/blog` (made for each request), no errors, other sites unaffected.
  Fixed: `POST /api/views` counts one address once in 30 minutes for an item; the weather answers kept are capped; the
  studio's fetches by URL go to the open internet only (`lib/public-fetch.ts`: names, redirects, size); pages made for
  invented addresses stay in memory (`page-cache.mjs`), before about 1 MB each stayed on the disk. The pages of the build
  are still written: a first version wrote none, and after a restart each page came back once as it was built
  (`page-cache.test.ts`). Do not use `isrFlushToDisk: false` for that: it also stops the disk cache of `/_next/image`,
  which Cloudflare does not cache. That cache has a limit of 25 MB: Next reads all of it at the first picture after a
  start, 5.6 s for 38 MB. A browser that draws without a graphics card gets the pictures. Scrolling or pressing ends the
  song-change ring in 0.2 s (`lib/ripple.ts`). Gallery has the ring and the four fixes too, not the pictures without a
  graphics card.
- **preview.chakkritton.com is gone** since 12-23, on the owner's word (nothing of it should turn up on Google): the DNS
  record is deleted and the container, its image and its databases are removed. Its proxy host is still listed in NPM with
  nothing behind it; delete it in NPM's own page. `deploy/apps/preview.sh <branch>` still makes a test container
  (`portfolio-preview`, 512 MB, no health check, a database of its own with what is published only), without a domain:
  open it through an SSH tunnel, and take it away after with `--remove`.
- 39 unused images were removed from the VPS on 12-23, rollback tags included, so the timers `cleanup-nginx-20261229` and
  `cleanup-libs-20261229` are gone; `cleanup-portainer-20261225` and `cleanup-patch-20261225` now only delete
  `/root/portainer-20261218` and `/root/patch-20261218`.

### Thai Weather redesign with a 3D map; Dock restyled with 3D metrics (2026-12-23, Claude)

The owner sent four reference dashboards for the weather site and one for Dock, saw clips and stills first, then
picked app icon B (charcoal ground) and had all of it deployed.

Thai Weather (`frontend/`):
- Look: `src/design/deck.css` (loaded last, over base.css) and warm stone tokens in `design-system/tokens`. Figures in
  Sofia Sans Extra Condensed, self-hosted in `public/fonts/sofia`.
- 2D/3D switch, remembered in `localStorage` (`thwx.view`): a desktop opens in 3D, a phone in 2D. With WebGL it is
  MapLibre terrain (`lib/map3d.ts`, own height tiles in `public/terrain/v1`, built by `scripts/terrain`). Without it
  (Lockdown Mode) `lib/flatRelief.ts` draws the relief in a worker (`lib/reliefMarch.ts`) over `lib/flatMap.ts`.
- MapLibre keeps the ground's drawn tiles in 3D: after a change of paint alone (colour, opacity, a canvas frame) call
  `redrape(map)`, or the old picture stays. The style has no transitions for the same reason.
- Clay pictures: weather icons, app icon (ICON_VERSION 8) and province reliefs are ray-marched in headless Chromium by
  `scripts/clay` (`render.mjs` with `DARK=1` for the icon in use, `relief.mjs` for provinces and the home page's model).
  It replaces `scripts/app-icon`. The public API's SVG icons still come from `scripts/weather-icons`.
- Sharing: `/provinces/<slug>?t=YYYYMMDDHH` (Thai time) is its own address with a card drawn from that hour
  (`lib/og.tsx`). The share sheet also makes a 1080x1920 story picture in the browser (`lib/story.ts`,
  `lib/captureMap.ts`) and hands it to the phone's own share sheet: a site cannot post to Instagram itself.
- Charts (`lib/chart-shapes.ts`): a line is flat, with a wash under the fine one, and curved so that it never leaves the
  values of its two hours. Only bars have thickness, no deeper than half their height. Until 12-24 lines were 3D ribbons:
  the owner found them hard to read (one hid the other, 0 % looked like 5) and picked look A, flat, of three.

Dock (`deploy/dock/www`): light grey room, white cards, large thin figures, green for what is live. `stage.js` draws a
column per container (SVG, no WebGL); `charts.js` draws lines and areas flat (12-24, the same pick) and columns as boxes. From
1000 px the menu is a row of pills at the top (`nav.tabs` itself); below that the glass bar as before.

Not tested on a real iPhone at deploy time: how smoothly the software 3D map moves, and handing a story to Instagram.

- **The map's side card is the same glass as the panes round it** (12-23, owner: "การ์ดนี้ไม่เป็นกระจกเหมือนอันอื่น"). It had
  a blur of its own in CSS, which the owner's Firefox 162 never draws on a pane over this map (seen on 11-16 too), so it
  was a bare tint over a sharp map. Now it is a `.glass` host with a `<GlassPane/>`, drawn by the map; its words scroll
  in `.map-sidebar-scroll` inside it. Rule: over the map a pane never relies on a CSS blur alone. A phone keeps the CSS
  frost (`--wgl-bend: 0`). City names, pins and PM2.5 dots stand in one layer, `.map-marks`, that ends at the card.
  Small words read at 4.5 to 1 over the afternoon's yellow and orange (before: 169 of 279 texts under it).
  `clusterRects` joins two panes in one copy of the map only when that is no more pixels than two copies.
- **Solid glass works on the new look again**: `data-tone="smoke"`, `.map-sidebar`, `.tray` and `.header` set tints of
  their own, which the `!important` on `:root` did not reach, so all eight surfaces stayed see-through with "reduce
  transparency" on. A new surface with a tint of its own goes into both blocks in base.css.

### Audit of every site (2026-12-22, Claude)

Owner: check every site for faults, drift from the plan, speed and security. Read-only pass first: 85 + 30 + 12 sitemap
pages and their links, 20 pages in WebKit (iPhone) and Chromium, live data ages, headers, exposed files, secrets and
source maps in the public JS, direct access to the origin, database rights and row security, server actions, npm audit,
last night's Trivy scan, container logs, real visitors' Web Vitals.

- **Fixed: the origin lock left out one Cloudflare range.** `while read` dropped the last line of Cloudflare's list (it
  ends without a newline), so 131.0.72.0/22 was refused: visitors Cloudflare sent through it reached no site. 15 of 15
  now (baaceac). The weekly refresh never ran either: `RemainAfterExit=yes` kept the unit active, so its timer had
  nothing to start (3c66f72; next run is listed by `systemctl list-timers cf-origin-lock.timer`).
- **Fixed**: www.chakkritton.com served a copy of every page, now a 308 to the bare domain (WebProfile c704987).
  Drive Music's privacy and terms linked to a private GitHub repository (404) and called the app open source; they name
  the portfolio's contact form (0287d98). CalorieFlow's sign-in was 12 px too wide on a 390 px phone in English, and
  `.rise` starts at opacity 0.01, as Chromium recorded no first contentful paint from 0 (36331f3). Thai Weather's splash
  icon is a 6 KB WebP, was a 39 KB PNG, and `/app-icons` (always `?v=`) is cached for a year (f4bfcd0).
- **Fixed: nginx. and portainer. would have gone down on 2027-01-11.** Their Let's Encrypt certificates could not renew:
  Cloudflare Access (2026-11-13) answers the HTTP-01 challenge with its sign-in page. NPM proxy hosts 2 and 3 now use
  certificate 5, the origin CA certificate the other eight hosts have (to 2041); checked on the server, as Access hides
  the origin from outside. Certificates 2 and 3 were deleted the same day (owner: "ลบเลย"): `certbot delete` for
  npm-2 and npm-3, and `is_deleted` in NPM's database. Copies of both and of the database: `/root/npm-cert-20261222`,
  removed 12-31 by `cleanup-patch-20261231` (the first timer was a transient unit and did not survive a reboot).
- **Open, small**: no DNSSEC or CAA. (The three `*.before-db-move` env files were deleted 2026-12-24.) Cloudflare's
  minimum TLS is 1.3, so API clients limited to 1.2 cannot connect.
- **Real visitors, p75, last 14 days**: portfolio LCP 0.66 s, Thai Weather 0.67 s, all good. Over the limit: CalorieFlow
  INP 320 ms (17 samples; over 28 days, 19 of 56 phone visits had a tap of 240-456 ms, desktop none) and Whiteboard TTFB 950 ms (visitors abroad; Thailand 526 ms). Both followed up below.
- **Sound**: no broken link in any sitemap, no console error, no sideways scroll elsewhere, accessibility 100
  everywhere; forecast, radar and air data current; backups ran; direct access to the origin refused; no secret or source
  map in public JS; private endpoints answer 401; every table the web roles reach has row security; npm audit has
  semver (waived) and mysql2 through the prisma CLI (not in the image).

### Follow-up of the audit: slow taps, visitors abroad, DMARC (2026-12-22, Claude)

- **CalorieFlow names its slowest tap** (af59abe, `src/lib/slow-tap.ts`): the INP beacon carries `d`, "page control event
  wait/work/paint" in ms. Controls are named by markup only (link path without ids, else id or classes), never text; the
  privacy page says so. Next's `webVitalsAttribution` does nothing in the App Router. The analytics service (eb8aad1)
  keeps it in a table of its own, `taps`, so an older image can still write to the database. Read it after a week or two:
  `SELECT detail, value FROM taps WHERE host LIKE 'calorieflow%' AND value > 200 ORDER BY value DESC` on
  `/var/lib/docker/volumes/apps_analytics-data/_data/analytics.db`. Before it: 16 of 43 visits on `/` and 3 of 6 on `/add`
  were over 200 ms, nearly all iPhone Safari (the path is where the visit ended, not where the tap was). Checked live in
  both engines with a button slowed by 260 ms: Chromium files it under work of the `click`, Safari under paint of the
  `pointerdown`, so read Safari's third number as "handlers and paint".
- **Whiteboard abroad**: the first request from a far Cloudflare city took 1.0-1.4 s, a warm one 0.2-0.3 s: the time went
  into opening a connection to the server. Two parts, both needed. A cache rule (zone ruleset phase
  `http_request_cache_settings`) caches only `/` and `/en`, without a query or the `rsc` header, for the
  `Cloudflare-CDN-Cache-Control: max-age=120` the app sends (Whiteboard next.config.ts; without that header Next's own
  `s-maxage` is a year, so never remove one without the other). Smart Tiered Cache needs **both** switches,
  `argo/tiered_caching` and `cache/tiered_cache_smart_topology_enable`; with only the second nothing changed. It is
  zone-wide and also serves every app's static files. Measured from GitHub's US
  runners, first request per city: 1.0-1.4 s before; 0.2-0.3 s with a copy in the upper tier; 0.33-0.38 s (one 0.70) with
  every layer expired. The unchanged portfolio took 1.0-1.4 s in the same runs.
- **Portfolio abroad** (52 visitors in 30 days, Whiteboard 7): the same, but `/` picks a language and pages set a cookie.
  - Two cache rules (English, Japanese) beside Whiteboard's, for the prerendered pages only: home, about, topics and
    the pages under blog, projects and topics. They match only a reader the site would answer in that language without
    setting a cookie: `NEXT_LOCALE` is that language, or there is no cookie, the first `Accept-Language` is it and no other
    site language is named. Queries, `rsc`, share images and a signed-in session go to the server.
  - Two redirect rules (phase `http_request_dynamic_redirect`) send the same readers from `/` to `/en` or `/ja` at the
    edge. Everyone else, and every Thai page, is still decided by next-intl.
  - The app sends `Cloudflare-CDN-Cache-Control: max-age=60` on those pages (WebProfile next.config.ts). Never list a page
    there that reads the query or the session: the header wins over `no-store`. Without it `about` would stay a day.
  - A change published in the studio reaches these readers about a minute later; the signed-in owner sees it at once.
  - A new language, page type or cookie name needs the rules changed too. `cf rulesets entrypoint update` replaces every
    rule in the phase: `get` first and send them all.
  - Checked: 32 combinations of page, language and cookie, and the language switch in WebKit and Chromium. English first
    visit from US runners: `/` 0.85-1.14 s (one 0.31) then `/en` 0.56-1.36 s before; 0.02 s then 0.03-0.26 s after,
    0.32-0.45 s when the copy had expired. Empty 503s with `cf-speculation-refused` are Cloudflare's Speed Brain
    declining a prefetch of an uncached page; the click itself is normal.
- **DMARC**: `_dmarc` is `p=reject` with reports to Cloudflare (Email > DMARC Management). The only sender is the status
  Worker; Gmail's headers on its 2026-10-16 mail show SPF and DKIM both passing for chakkritton.com itself. Anything
  new that sends as @chakkritton.com needs its own SPF/DKIM first, or its mail is refused.
- **Dropped** database and role `cf_chattest` (three made-up users). It was not in the nightly dumps, so a last copy is
  `/opt/apps/backups/cf_chattest-final-2026-12-22.dump`, removed by the 14-day cleanup. The env-gated PIN tests in
  CalorieFlow's API want a database of that name on 127.0.0.1:15432: create an empty one when they are next needed.
- All ten other `apps-rust` services recreated on the new image, so Trivy sees them again. Rollback
  `apps-rust:rollback-20261222` is removed.

### Libraries of every site moved to their newest versions (2026-12-22, Claude)

- Owner: "เช็คอัปเดทไลบรารี่ในทุกเว็บให้เป็นเวอร์ชั่นใหม่ถ้าตัวไหนมีอัปเดทแล้วเปลี่ยนแปลงก็แก้". The 14-day rule held for everything
  (npm 11 enforces it: `--min-release-age=14 --min-release-age-exclude=next ...`; crates and PyPI by a script that reads
  publish dates). WebProfile 120684f, Spent-Cost db46c9e, Whiteboard 8e40d83, Drive-Music-Web e5d0fab, CalorieFlowWeb
  8c9b582 + 4f233e0, here d030d4e, ffe40b5, 88c18ec, 59794e1.
- What a new version changed and the fix: **music-metadata 13** renamed `common.albumartist` to `albumArtist` (a track with
  only an album artist would have lost it; test added); **TypeScript 6** loads no ambient types by itself (`types` in the
  weather web's tsconfig); **vitest 5** wants vite as a direct dependency where `legacy-peer-deps` is on; **web-push 4** is
  ESM without a default export; **argon2 0.6** makes its own salt, **scrypt 0.12** takes the length from the buffer,
  **hmac 0.13** needs `KeyInit`, `Nonce::from_slice` is gone. Tests open an argon2 0.5.3 hash, a PIN hashed by Node and
  text/photos sealed by the old web app, so stored passwords, PINs and photos keep working.
- motion 15, three 0.187, maplibre 6.21: same pictures as the old build in WebKit and Chromium (dialogs, black hole,
  map). Start-up JavaScript: portfolio +7 KB gzipped (motion), Drive Music -5 KB, the others unchanged.
- WebProfile pins `mysql2` 3.26.1 in `overrides` (only the Prisma CLI brings it; the advisory has no Prisma release yet).
- **Held back, with the reason**: glisse 1.0.2 (+40 KB script and +10 KB styles gzipped on every page, and the dark bar
  turns grey without its rim line: the owner's look would change); TypeScript 7 and ESLint 10 (typescript-eslint and
  eslint-config-next's plugins do not take them); reqwest 0.13 (would change the TLS library); serde 1.0.230 (a few hours short of 14 days; 1.0.229
  is withdrawn, and the new release names only an attribute fix); @types/node 26 (the runtime is Node 24); Next 16.5.3, pillow (no fix out
  for GHSA-rr9w-vmjp-9cg9, needs ImageMath, not called here).
- Server side: new images compared first. The collector's three ranges equal; the forecast API's 34 answers equal, with
  `/forecast` compared old against new both offline (a serve-only candidate has no air, pressure or UV data).
  In service 18:19-18:22 Bangkok: 31 containers, run 20261222T0900Z kept, no forecast fetched, every site clean in WebKit
  and Chromium.
- **A mistake in the swap script, no harm done**: it listed the services by `docker ps --format '{{.Image}}'`, but once
  `:local` moves to a new build the running containers show an image id, so the list was empty and `docker compose up -d
  --no-deps` with no names recreated every changed service at once, the forecast API before its idle check (it was idle,
  2.2 h into its run) and health/weather-web-api without rollout. Take names from `docker compose config --services`
  and stop when the list is empty.
- Second round the same evening (owner asked whether a newer compiler exists): **Rust 1.90.0 -> 1.99.1** in all five
  Dockerfiles, CI and `proto/generate.sh` (1.100.1 exists, but its bookworm image was rebuilt on 12-19), with **yrs 0.24 ->
  0.28.2**: observers are named and live in the document, awareness needs `&mut`, client ids have their own type. The
  rooms are in memory only, so no saved board depends on it. `node deploy/dock/build-bases.mjs` after changing a `FROM`.
  In service 18:54-18:56 Bangkok with the corrected script: 34 forecast API answers and three collector ranges equal to the
  old images offline, run 20261222T0900Z kept, 31 containers and 0 unhealthy, eight sites clean in WebKit and Chromium, and
  a throwaway live room passed strokes, Thai text, deletes, cursors and a late joiner. The swap waits on
  `/run/apps-autodeploy.lock` in silence while autodeploy builds. Old images: `:rollback-20261222b`, removed.
- **Portfolio logo ornaments in 3D** (WebProfile 6144099, owner's ask): modelled in `scripts/festival-3d`, rendered once to
  WebPs of 3-8 KB; `?festival=christmas` (or another id) shows one out of season.
- Way back: `:rollback-20261222` tags of all twelve images, removed by `cleanup-libs-20261229.timer` (a unit file).
- Portfolio Doomsday theme removed on schedule (WebProfile c88047f, live 2026-12-23 00:11) and checked on the live site:
  no trace in pages, scripts or styles, the opening is the owner's name again. Reverting that commit brings it back.
- Portfolio Christmas snow piles up along the foot of the home intro (WebProfile fc1ca81, `src/lib/snow-pile.ts`, live
  2026-12-23 07:35): 2px grains, 16px at most, starts over on each visit to the page; the festival switch turns it off.
- Portfolio New Year logo (WebProfile 4de0696, `src/lib/logo-fireworks.ts`, live 2026-12-23 08:53, in season 12-29 to 01-04):
  a small firework circles the header's mark on a leaning ring and opens beside it in one of ten patterns. Off on
  reading pages, with reduced motion and with the festival switch; preview with `?festival=new-year`.
- Portfolio About page: hydration error #418 with reduced motion fixed (WebProfile ebb1849).

### Host patches, kernel 6.8.0-163 and a reboot (2026-12-22, Claude)

- Owner: "อัปเดทหน่อย" (Dock showed 7 pending, all security), then approved the kernel and the reboot. First jq/libjq1
  1.7.1-3ubuntu0.24.04.4 and krb5 1.20.1-6ubuntu2.13 (five packages), with ssh, fwupd and packagekit restarted onto them.
  Then `apt-get --with-new-pkgs upgrade`: kernel 6.8.0-163.163 (uploaded 12-07, in noble-updates only; its changelog
  names 399 CVEs).
- Rebooted 17:25 Bangkok with the refresher idle and run 20261222T0900Z 1.3 h old: sites away for about 58 s, the same 31
  containers back, same run after (nothing fetched), no failed unit, 0 updates pending. Database errors in the logs are
  only from the seconds of the shutdown and the start. Autoremove dropped 6.8.0-151; 6.8.0-155 stays as the way back.
- **Timers made with `systemd-run` do not survive a reboot.** `cleanup-portainer-20261225`, `cleanup-patch-20261225` and
  `cleanup-nginx-20261229` were transient; they are files in `/etc/systemd/system` now and were still scheduled after it.
  Write such timers as files from the start.

### nginx 1.30.9 for Dock and symos-updates (2026-12-22, Claude)

- Owner: "อัปเดทเลย" (waived the 14-day wait, image pushed 12-12). 8c6576c. Of its six CVEs one matches Dock's config:
  CVE-2026-137663 (MEDIUM, `auth_request` + a request body being discarded: an unauthenticated client can restart the
  worker, no data exposed). `nginx -t` passed on both configs with the new image; Dock was back in 2.4 s; 16 public
  answers are byte-identical to before; the signed-in path was checked on a throwaway copy with a stand-in Portainer.
  Rollback `nginx-slim:rollback-20261222`, removed by timer `cleanup-nginx-20261229`.
- **Open: NPM (the edge) is OpenResty 1.31.8.1**, inside the affected range of CVE-2026-137663 (it has `auth_request`
  in two places) and CVE-2026-141128 (TLS 1.3 keepalive, worker crash); not tested, backports unknown. The newest NPM
  (2.17.1, 11-19) and OpenResty (1.31.9.1, 11-25) both predate the fixes. Take the next NPM release with nginx 1.31.11.

### Heavy page work moved off the main thread (2026-12-21, Claude)

Owner asked which work in the five apps could run in the background so the UI stops stuttering and uses less memory,
then "แก้ทั้งหมด". Portfolio (only the Doomsday smoke is heavy, removed 12-23) and Whiteboard (uploads already use
createImageBitmap + OffscreenCanvas) needed nothing. Next 16.5.2 Turbopack builds `new Worker(new URL('./x.ts',
import.meta.url), { type: 'module' })` into a `turbopack-worker-*.js` loader (a classic worker that imports the
chunks); every worker below falls back to the page where it cannot start or dies.

- Weather map 32b8f6a: `lib/grid.worker.ts` + `lib/gridPaint.ts` paint the hillshade, weather, PM2.5 and radar grids
  in an OffscreenCanvas; layers get blob URLs (retired 10 s later) instead of `toDataURL`, the radar gets an
  ImageBitmap. A CPU profile over 8 s of play had ~1.4 s of `renderGrid` + `toDataURL` on the main thread before and
  none after; screenshots against live differed by 0.00-0.02% (the clock). Deployed.
- Drive Music fcf9562: track analysis in `lib/analysis.worker.ts` (decode stays on the page: no audio context in
  workers); loudness decodes in a one-frame OfflineAudioContext at a fixed 44.1 kHz (was a real AudioContext at the
  device rate; 15f53f3 undid a 22.05 kHz decode that measured bright tracks up to 1.6 dB quieter than saved gains);
  the sync clock ticks only while another device's playback is shown (it re-rendered every player consumer twice a
  second).
- CalorieFlow 62545e7: Safari's zxing barcode reading in `lib/barcode.worker.ts` (checked in WebKit and Chromium with
  a drawn EAN-13); food photo, avatar and share card encode via `toBlob` (`lib/canvas-data-url.ts`) not `toDataURL`.

### Next 16.5.2 in all six apps; portfolio stop/resume glitter (2026-12-19, Claude)

- Owner: "ตรวจอัปเดท patch", then "ลงข้อ 1 เลย" (waived the 14-day wait for Next only). Next 16.5.2 (2026-12-15)
  fixes 8 advisories, 5 high (image optimizer DoS x2, HEAD on streaming route handlers, distDir, Server Action
  redirects); 16.0.0-16.5.1 affected. `next` + `eslint-config-next` 16.5.2 in the weather web (1421a89), portfolio
  (86d575b), Spent-Cost (15a1018), Whiteboard (8220178), Drive Music (e70ef77), CalorieFlow (b501766). npm also
  moved fastq 1.20.3 -> 1.20.5 (12-14, under 14 days, through @next/eslint-plugin-next): put back to 1.20.3 in the
  lockfiles, so each lock moves only the Next packages. typecheck/lint/tests/builds passed; every container reports
  16.5.2 and every site answers 200. 16.5.3 (12-17) is bug fixes only: not taken.
- Still waiting (owner's call, not waived; nginx 1.30.9 went in 12-22): stray semver 6.3.1 in the five Next app images (MEDIUM, nothing loads it,
  6.3.2 eligible). Host curl 8.5.0-2ubuntu10.17 goes in with unattended-upgrades. Portainer 2.45.6 and NPM 2.17.1
  are the newest (NPM still OpenResty 1.31.8.1, whose build carries the HTTP/2 fixes: HTTP/2 is on since 12-03).
- Portfolio 064e010 (owner's ask): when a track stops and the studio accent comes back, the wavy ring + glitter
  spread from the header logo; when one plays again, from its cover in the chip (new tracks also start at the cover).
  Checked live with stand-in Spotify answers: rings at the logo's and the cover's centres.

### Thai Weather: weather icons for API users (2026-12-19, Claude)

The owner asked to ship the hourly/daily condition icons with the public API. `frontend/scripts/weather-icons/build.mjs`
renders `ConditionIcon` (via vite ssrLoadModule) into `public/weather-icons/{light,dark}/{code}[-night].svg` with the
`.cond-*` colours written in as attributes, plus PNGs at 64/128/256 (`PLAYWRIGHT=<node_modules/playwright>`); rerun
and commit after changing the icons. `-night` exists for every code (only sun ones differ). next.config gives
`/weather-icons/*` CORS `*`, CORP cross-origin, a day's cache, and no page headers. /developers has a "Weather icons"
section (URL pattern, table, same non-commercial + attribution terms as the API, the owner's default). The API's
JSON is unchanged: clients build the URL from `condition.code` + `condition.night`.

### Dock: "ไม่นับเครื่องนี้" (2026-12-17, Claude)
- Owner asked for a way to keep their own visits out of สถิติเว็บ. The card "เครื่องนี้" at the foot of `#/web`
  POSTs (or DELETEs) `/api/analytics/skip` (Dock nginx, Portainer session required, POST/DELETE only), which
  apps-analytics answers with `dock_skip=1; Domain=chakkritton.com; Path=/_a; Max-Age=34560000; Secure; HttpOnly;
  SameSite=Lax` (Max-Age=0 to clear). Every site's same-origin beacon to `/_a` then carries it, and `record` drops
  that event with a 204 before the rate limit; the sites' code is unchanged. The cookie goes with no other request.
- Dock cannot read the HttpOnly cookie, so it shows the switch from `localStorage['dock.skip']`.
- Per browser: Home Screen web apps on iOS keep their own cookies, so the Thai Weather icon on the iPhone is still
  counted (press the button in Safari, not in the Dock Home Screen app). Rows counted before stay counted.
- Tests: analytics unit test for the cookie parse, `http_contract.py` for `/skip` and a dropped beacon. In the pinned
  image the whole suite passes except `chat_tools::the_repo_skills_parse`, which needs the repo's skills folder
  outside the copied `rust-services` tree.

### Thai Weather: frosted-glass app icon (2026-12-16, Claude)

The owner asked for the icon as frosted glass. The 3x3 grid mark now sits on a frosted pane (backdrop blur,
grain) over a sky gradient with a sun and two soft colour glows; ICON_VERSION 7.
- Source: `frontend/scripts/app-icon/art.html` (`?s=<px>&m=full|maskable|small`); `render.cjs` renders every static
  PNG in `public/` (apple-touch-icon*, app-icons/icon-32/192/512, maskable-512) with Playwright Chromium
  (`PLAYWRIGHT=<path to node_modules/playwright>`), plus `app-icons/art-768.jpg` for satori.
- `IconGlyph mode="any"` (launch screens, OG cards) embeds art-768.jpg; only the notification badge is still drawn
  with flex boxes. `/icons/[size]` serves the static PNGs (sw.js uses /icons/192 and /icons/badge-96).
- `public/favicon.svg` (old blue mark, linked nowhere since 8fa70b6) removed.
- Same day, icons inside the site: three glass styles went live and back (colour dots behind, an even tint, a
  coloured copy offset behind). The owner then found them hard to read and out of place with the site's line style,
  and picked, from a side-by-side, the original line icons with thin frosted glass inside: `Icon` keeps the 1.75
  stroke paths and fills closed bodies (`fill`) with a faint currentColor wash (`.icon-fill`, stronger on the
  active tab) under a white frost fading downwards (`.icon-frost`, weaker on dark). `ConditionIcon` is the original
  set except that clouds are frosted glass (`Frosted`): the sun, moon or far cloud behind shows blurred under a
  white frost (`.cond-frost-a/-b`). Per-instance ids: `lib/svgId.ts`. `LogoMark` (in-app splash) is the app icon PNG;
  `ICON_VERSION` lives in `lib/iconVersion.ts` (iconGlyph reads files with node:fs).
- Then the details tiles: the PM2.5 level dot is a glass bead (`.aq-dot`: colour via inline `backgroundColor`, a CSS
  highlight on top) and `MoonPhase` is a frosted glass moon (lit part blurred under a white frost, warmer lit colour
  on light surfaces so the phase still reads).

### Thai Weather: saved places, PM2.5 alerts, morning summary (2026-12-15, Claude)

The owner picked three features: PM2.5 alerts, several saved places, a morning summary. Done in 4facca9:

- **Places** (web): up to 5 per browser in localStorage `thwx.places` (the old one-place `thwx.push` is read once
  and removed). The alerts page (`/alerts#notifications`) lists, adds, edits and removes them; the home page shows
  today at each place (`MyPlaces`, live `/api/v1/forecast`); the map's point panel links to save or manage the spot.
  Places without alerts never leave the browser.
- **Push store** (`backend/app/push/store.py`): a device (endpoint) now has a `places` table (max 5). A device from
  before becomes one place whose id is the device id, so its tags and cooldowns carry over. `store.all()` returns one
  `Subscription` per place (`id` = place, `device` = subscription row). The subscribe API takes
  `{subscription, prefs: {quiet_start, quiet_end, morning_at}, places: [{lat, lon, label, prefs}]}` and still accepts the
  old `lat`/`lon`/`label`/`prefs` body. The 4 KB body limit in the Rust API is why the limit is 5.
- **PM2.5** (`push/pm.py`): 18:00-22:00 Bangkok, when tomorrow's 24 h mean of the SILAM field adjusted to Air4Thai
  (`Services.pm_field`) reaches level 4 (> 37.5 ug/m3); tier 2 above 75. Once an evening (20 h cooldown, a worse level
  still goes out), quiet hours apply, field must be under 9 h old.
- **Morning summary** (`push/morning.py`): at the device's `morning_at` (05:00-09:00 in the UI, default 06:30), within
  an hour, once a day, even inside quiet hours; from the latest run (temperature range for the rest of today, rain
  window by the icon rules, heat index from 41 C, PM2.5 mean). Skipped while the run is stale.
- Both run in the push worker's 5-minute loop next to heat (`last_pm_run`, `last_morning_run` in push status).
- Tests: `tests/test_push_places.py` + an HTTP case in `test_push.py`; frontend `push.test.ts`. No real push was sent;
  the live check covered the UI only (subscribe calls blocked).

### Portfolio: water wake, warm paper, black hole artwork, accent colours (2026-12-07, Claude)

The owner asked for: the hero pattern to tear like a stick through water under the mouse; light mode on warm paper
instead of white; a fix for the hero buttons overflowing on the phone; the black hole as a main artwork; a switch for
the mouse effect; and the accent colour as a choice, with Blade Runner's and the TVA's oranges. Done:
- f3d960a: the mouse tears a patterned hero like water, and it heals in 1.3 s (`lib/hero-wake.ts`,
  `pattern-wake.ts`; runs in the pattern worker; mouse only; off for reduced motion).
- 26d074d: the light theme is on warm paper (`--paper #f7f3ea`, surface `#fcfaf4`; the manifest and theme-color
  follow). The owner was asked whether the other apps should get the paper too (no answer yet).
- 787619f:
  - Studio > Home can make the black hole the hero artwork: three.js, settled at frame 12, 30 fps.
  - Without WebGL (Lockdown Mode) or with reduced motion it shows the still `/hero/gargantua.webp`.
  - Studio > Home also has a Mouse effect switch.
  - `min-w-0` on the hero text column: the h1's scramble had widened it past a phone's width.
- 6e153d3: Studio > Home > Accent colour offers blue (the default), Blade Runner orange, TVA retro orange, Matrix
  green and Tron cyan.
  - Stored in a `site.accent` Setting row; the layout renders it as `<html data-accent>`.
  - `globals.css` holds each accent's tokens for both themes. Bright fills carry dark ink; every text pair is at least
    4.5:1.
  - Two new tokens: `--duotone` (screened over grey pictures and patterns, and in the egg's pull) and `--hero-accent`.
  - Saving calls `revalidatePath('/', 'layout')`.
  - `accent.test.ts` keeps the studio's swatches equal to the CSS.
  - The favicon, app icon and OG card stayed blue until aa9f59b (below).
- Live settings are unchanged (collage + ASCII + blue). The black hole and the accents wait for the owner to pick them.
  (Since then the owner set Blade Runner live.)
- 2026-12-08, CRT scanlines (owner: buttons and dyed pictures with retro orange TV lines, only under the Blade
  Runner and TVA accents), 49bcd5d + 5f39c6d:
  - `Button` primary/secondary/outline carry `crt` (primary also `crt-fill`): faint orange lines, dark ones on the
    orange fill, plain on hover for a fill; none under `prefers-contrast: more`.
  - `.duotone` covers get lines as a `::before` over the picture.
  - None on the hero artwork or its collage pictures (owner: "ตรง artwork ไม่ต้องใส่"; `:not([data-art] *)`).
  - The block is "CRT scanlines" in `globals.css`. Checked live: buttons and all 6 covers lined, the art plain.
- 2026-12-08, aa9f59b (owner: the favicon, app icon and OG card should follow the accent): `lib/brand-assets.ts`
  draws them with sharp from `ACCENT_SWATCHES` (now with `strong` = light `--brand-strong`, tested against the CSS).
  - `/brand/<accent>/<file>`: favicon.ico (16/32/48), icon.svg, apple-icon.png, icon-192/512, icon-maskable-512
    and the 26 launch screens (`splash-WxH@D-light|dark.png`, same layout as the old set, now on the warm paper).
    Drawn once per process, `max-age` a month set in the route (next.config headers would override a route's, and
    a 404 there is `no-store`). The layout links them by the current accent, so a new accent is a new URL.
  - `/favicon.ico`, `/apple-touch-icon.png`, `/apple-touch-icon-precomposed.png` and the manifest read the accent
    per request (a day's cache on the icons).
  - The OG card: the mark and bars in the fill, eyebrow/subtitle/dots in `strong`.
  - Gone: `src/app/icon.svg`, `apple-icon.png`, `favicon.ico`, `public/icon-*`, `public/apple-touch-icon*`,
    `public/splash/`, `scripts/generate-icons.mjs` (`npm run icons`).
  - Checked live under Blade Runner: head links, the 26 launch screens, manifest icons, `/favicon.ico` and the OG
    card all orange.
- 2026-12-12, WebProfile 7e4cab3 (owner: "ทำไมกดดูรูป overlay ด้านหลังมันออกสีแดงแทนที่จะเป็นสีดำ"): the image
  lightbox's ground was #241f2e (a violet near-black) at 85%, now #050505 at 88%; the morphing dialog's dim the same
  black at 55%. Checked live on the Mole article.
- 2026-12-12, WebProfile 9a859f9 (owner, a shot of the capsule's white labels over light grey covers in the dark
  theme: "ตรงสีตัวอักษรไม่เปลี่ยนสีสวนทางกับพื้นหลังแล้วหรอ"): the bar only went dark over the hero (`data-art-under`).
  `src/lib/backdrop-tone.ts` is CalorieFlow's, ported (single quotes, node:test): it reads computed backgrounds and
  same-origin pictures under a grid behind the capsule, skipping `.header-copy`, `.genie` and `.loupe-copy`, and sets
  `data-flip` on `.header-glass`; globals.css gives light glass and dark labels (dark theme) or dark glass and white
  labels (light theme) while floating. Live: over the home page's light covers (y 1120-1240 at 1440x900) the labels
  turn black. Also 7bf6221 (hold the panel copy still during the genie) went out and was reverted (e3e63ce): it did
  nothing. Firefox draws the genie at 14 ms a frame while the panel's lens filter is on under it (7 ms with it off,
  7 ms at rest); asked the owner: bend during the genie at ~72 fps, or blur only and fade the bend in at the end.
- 2026-12-12, WebProfile e5dc052 (owner, in Firefox: "ตอนกดเปิดพื้นหลังการ์ดมันยังไม่บิดมันโปร่งใส่พอมันเปิดเสร็จถึงบิด"):
  a bar panel's page copy (desktop Safari and Firefox glass) is laid as the panel starts out, not once it is at rest,
  shown at once (`usePanelCopy(..., fade = false)`), and the genie cuts its window to the funnel both ways, as it
  does Chromium's ground layer. Scrolly and its chat keep the fade-in. Measured: Firefox 162's first frame 28 ->
  28-49 ms; Playwright WebKit's 66-80 -> 82-108 ms (dev), and its 61-68 ms frame after the genie is gone. Checked
  live in Firefox with the genie slowed tenfold: the page under the music card is bent on the way out.
- 2026-12-12, WebProfile branch `lab-2027` (from e5dc052, nothing on it yet): the owner's "Test Lab" redesign, a
  button and modal that switch the site to the look in progress. Two directions drawn for the owner to pick (retro
  American print, retro-future machine workshop) on a private Design canvas; not on main, not deployed.
- 2026-12-12, WebProfile 5b9a4f8 (owner, a shot of the music card: "หยุดฟังที่เพลงนี้แต่ขึ้นเพลงที่ฟังไปล่าสุด sparkle"):
  Spotify's recently-played lists a track only once it is over, so a track paused halfway was missing and the one
  before it led. Now `pausedOf` (currently-playing with `is_playing: false`, as of its `timestamp`) and the server's
  `remember` (the last track seen in the player, playing or paused, in memory and in Setting `spotify.last`, written
  on a track change or a pause only) lead the list through `withLast` (by time, each track once) whenever nothing
  plays; while a track plays the list is Spotify's as before. `disconnect` deletes both rows. Tested (pure parts).
- 2026-12-12, WebProfile 1c0e376 (owner: "มันลากลงไปสุดไม่ได้อยากให้ลงไปได้ครึ่งนึงของแว่นขยายทุกขอบเลย"): the loupe's centre
  is clamped to the hero itself (`moveTo`, 0..w and 0..h), so half the dome can go past any edge (the section
  clips it); before, it stayed 0.6·d inside (an older ask, "too close to the right"). The first position still keeps
  clear of the edges; the code view's gene keeps its old spot (`inset = d * 0.6` from the top-right). Checked at
  1440 and 390 px: after a drag past each edge the centre sat on it within 3 px (`loupe-edges.mjs`).
- 2026-12-12, WebProfile 557ffa8 (owner, a shot of the hero with the loupe: "ตอนถือแว่นขยายช่วยซ่อนข้อความและปุ่มฝั่ง
  ซ้ายได้ไหมจนกว่าจะวาง", "หายไปแบบ Fade"): `section:has(.loupe[data-dragging])` fades `.hero-text`, `.hero-scrims`
  (a new wrapper round the two scrims, so their own 2.5 s glow crossfade is untouched; the light-theme paper scrim
  rule is now `[data-art][data-patterned] > .hero-scrims > .hero-scrim`) and `[data-art-bar]` to 0 over 0.3 s.
  `data-dragging` is set only once a press moves 5 px, so a tap (switches the loupe's view) hides nothing. Checked in
  Chromium and WebKit on the dev server (1 / 1 on a still press / 0 dragged / 1 after 0.5 s). WebKit pages hold two
  `.loupe` elements (the header's page copy clones one): use `.loupe[data-shown]` in probes.
- 2026-12-12, WebProfile 149485a (owner: "เพลงเปลี่ยนแล้วสีไม่เปลี่ยนทันและเพลงบน navbar ด้วย", then "แถมรีเฟรชแล้วหายไปเลย"):
  - The vanishing chip: f3de7a5's layout called `listening()` while rendering ISR pages; Next refuses a no-store
    fetch there ("Dynamic server usage" / "Page changed from static to dynamic at runtime /en" in the container log),
    `listening()` counted it as a Spotify failure and rested 60 s (503s), and a chip whose first ask failed hid for
    good. Rule: no page render may call `listening()`; it is for the dynamic music route only.
  - Now: the colour a browser saw last is kept in localStorage `music-accent` (10 min) and laid on before paint by
    `lib/music-accent-script.ts` (layout, only with Spotify connected and the switch on; the chip's first ask at
    once confirms it); a failed ask retries in 30 s and the chip comes back.
  - Lag: Spotify's currently-playing is kept 5 s (and only until just after the track ends: `Slot` + `endOf`),
    recently-played 20 s, the assembled answer 2 s; `/api/spotify` adds `now.endsIn` (`withEndsIn`); the chip asks
    2.5 s after the end, every 10 s while playing, 5 s past an end Spotify has not moved on from, 15/30 s otherwise
    (`nextAskIn`, tested). Lab: asks at 0.4 s and 6.4 s for a track with 4 s left; reload with the route blocked
    opened in the kept colour; a failing route hid the chip and it returned within 31 s.
- 2026-12-12, WebProfile f3de7a5 (owner: "เราสามารถเล่น ascent กับสีปกของ spotify ได้ไหม เพลงเปลี่ยนไปเรื่อย ๆ สีก็
  เปลี่ยนไปตาม ตั้งค่าเปิดปิดได้", then "เฉพาะสถานะ now playing"): the accent follows the playing track's cover.
  - `lib/music-accent.ts` (pure, tested): `vibrantOf` (OKLab; the hue that weighs most among colourful pixels, chroma
    squared, mid lightness favoured, with its neighbours; null below ~4% plain colour) and `accentFrom` (the studio
    accents' tokens, both themes: chroma >= 0.14, fill L 0.5-0.78 moved until its ink reads 4.5:1, strong 5:1 on
    every paper/ground and the soft tint, duotone with white 6:1, hero tint L 0.86). A test runs 1,500 colours.
  - Server: `coverAccent` reads a cover at 32px with sharp (Map by URL, 200); `/api/spotify` carries `accent`
    ({ key, css }) only while a track plays and Setting `site.musicAccent` is on (studio: Accent colour card, "Follow
    the song's cover", `setMusicAccent`, off by default, needs Spotify connected). Layout: `musicAccentNow()` into
    `<style id="music-accent">` (`html:root[data-music]` and `html:root.dark[data-music]`, every token in both, which
    beats the studio accents' `:root[data-accent]` rules) and `<html data-music=fill>`.
  - Client: the chip (`follow`) asks at once on loading (a page made a while ago carries an old colour) and every
    45 s, then `paintAccent` rewrites the style in a View Transition (`fadeColours` in theme-fade.ts). Not registering
    the tokens with @property on purpose: several places read them back as hex (`pageDuotone`, splash, loupe).
    `PatternArt` draws again when `data-music` changes; the footer grid restyles; CRT scanlines are
    `:not([data-music])`.
  - Checked locally with a mock of the live answer's covers (pink, magenta; two covers had no colour): rendered pink
    in both themes, a swap to magenta taken up within 50 s, stopping brought the studio's blue back. Mac note: Node's
    fetch to i.scdn.co timed out over IPv6 here (curl -4 works); the VPS reads covers fine (the image optimiser does).
- 2026-12-12, WebProfile b06fd7a (owner, a shot of the accent swatches beside the new sidebar: "มันโดนบีบกัน"): six
  across left names on three lines and Grayscale out of its tile in a 736-864px column; now two, three from `sm`.
  Measured on a lab page at 1024-1440px in en and th (`studio-fit.mjs`): nothing wraps past two lines.
- 2026-12-12, WebProfile 1dfe11e (owner, with a shot of the studio's tabs: "ในหน้า studio เปลี่ยนเป็น sidebar แทนดีไหม
  และแสดงพวกเมนูย่อยใน sidebar กดแล้วไป section นั้น"): `components/studio/studio-nav.tsx` (was studio-tabs.tsx).
  From `lg` a sticky sidebar (12.5rem column, `top: header-h + 1.5rem`): Posts and Projects with counts, Home page, and
  under it the Home tab's cards (accent, corners, backdrop, sections, programs, Spotify) on a line, the one in view
  marked (scrollspy on the cards' tops against the header's foot; the last card once the page ends). Narrower: the
  tabs in a row and, on Home, the cards as sideways-scrolling chips. A click glides to the card (`scrollIntoView`; the
  html's own `scroll-padding-top` stops it under the header, so no `scroll-margin` on the cards: both together
  doubled the gap) and holds the mark through the glide and after, until the reader scrolls (`scrollend`, else 1 s).
  From another tab it links to `/studio?tab=home#studio-<card>`. Anchors come from `lib/studio-parts.ts`;
  `StickerCard` takes an `id`. Checked on a lab page (studio page without the sign-in, removed) in Chromium and
  WebKit at 1280/820/375. Lab shots must be written to the scratchpad: a run from the repo dropped PNGs in its root.
- 2026-12-12, WebProfile 80d4dc6 (owner: "อยากเอาเพลงจาก spotify มาแสดงด้วย", then a screenshot of another site's
  "Recently Played" dropdown: "ดึงแบบ recent play แบบนี้น่ะ"; picked "a button on the bar beside the weather" when asked):
  - Header: `components/music/listening-chip.tsx` after the weather chip, rendered only when the layout's
    `spotifyShown()` finds the connection. The bar shows the latest track's cover (bars over it while one plays), its
    title from `lg`; Spotify's mark overlaps the cover's lower left corner in a ring of the paper (8bb7d68, the
    owner's ask from the bar's screenshot); fits at 320 px. The card (the weather card's `usePanel` + glass) has the
    playing or latest track, then six recent tracks (`recentOf`: newest first, each track once) with "4 ชม. ที่แล้ว"
    (`Intl.RelativeTimeFormat`, narrow), the account's name and "Open in Spotify". Messages: namespace `music`
    (shared, `SHARED_NAMESPACES`). Covers go through `/_next/image` (`i.scdn.co`, `*.spotifycdn.com` allowed).
  - Server: `lib/spotify-server.ts`, `GET /api/spotify` (404 until connected, 503 on failure). Spotify is asked at
    most every 30 s whoever reads (`keeper`), and not for 60 s after a failure (logged once). The chip asks every 20 s
    with the card open, every 2 min without, while the page is visible.
  - Connecting (Studio > Home > Spotify card, `components/studio/spotify-card.tsx`): the owner makes a Spotify app at
    developer.spotify.com (Web API; Development Mode needs the app owner on Premium since 2026-02), adds the Redirect
    URI `https://chakkritton.com/api/spotify/callback`, pastes the Client ID and presses Connect:
    `/api/spotify/connect` (owner only) → Spotify → `/api/spotify/callback` (owner only, state checked against the
    `spotify-connect` cookie, path `/api/spotify`, 10 min) → back to `?tab=home&spotify=connected|denied|expired|failed`.
    Authorization Code with PKCE: no client secret anywhere. Setting row `spotify.account` = Client ID, refresh token
    (saved again when Spotify turns it over; a server that loses that race re-reads the row), display name, profile
    URL. Scopes `user-read-currently-playing user-read-recently-played` only; Disconnect deletes the row.
  - Checked on a local dev server with a lab-only mock (removed; never committed): Chromium and WebKit, light and
    dark, 1280/820/375/320 px, playing and not; the studio card on a lab page. The owner made the Spotify app and
    connected the same day: `/api/spotify` answers 200 with the playing track and six recent ones.
  - 5725ba2 (owner: "ชื่อบัญชี spotify มันมีพื้นหลัง"): the account name had `.panel-text` and `truncate` on one
    element, and `overflow: hidden` clipped the soft backing over glass into a hard box. Truncate inside a child of
    the `.panel-text`, never on it (the weather card already did).
  - 26c3515: a faint square holds a cover's place while the image optimiser fetches a new track's cover (the live card
    showed a gap the first time). 5529f7d (owner: "ลูกคลื่นมันห่างไม่เท่ากัน"): the playing bars were three boxes 2px
    wide, 1.5px apart, and on screens where 1.5px is not whole pixels each gap rounded its own way; now one SVG
    (bars 2 wide, 2 apart, 10px square), measured equal from pixels in Chromium and WebKit at 1/1.25/2/3x
    (`bars-measure.mjs` + `bars-gaps.py` in the scratchpad, reduced motion to hold them still).
- 2026-12-12, WebProfile 29f4e88 (owner, studio screenshot: "กดย้อมสีหลุมดำทำไมมันไม่ย้อมสีเหมือนอันอื่น"): Studio > Home's
  "Tint it in the accent colour" switch only reached an uploaded picture; the black hole was always in its own gold
  (page.tsx passed `tint: false`), so pressing it with the black hole in use did nothing. Now `backdrop.tint` is the
  black hole's too: `BlackHoleArt` puts the still and the live WebGL canvas under one `.duotone` (`.duotone > canvas`
  takes the grey filter; one screen over both, so the still is not tinted twice while the live one fades in), patterns
  drawn from it are tinted, and a tinted black hole gets the ordinary hero scrim (`glow` only when untinted). The
  studio previews the black hole tile and the pattern tiles by the switch and dims the switch only for the paintings
  (always tinted); the hint names the black hole (th/en/ja). Checked on a local dev server (plain and ASCII, tint on
  and off) and live: under the owner's grayscale accent the ASCII black hole is grey now, as tinted pictures are.
  A lab-only override (`LAB_BACKDROP` file read in `getHeroBackdrop`) showed the black hole without a database; it
  was never committed. Use `http://localhost:3123`, not 127.0.0.1: `next dev` blocks dev resources across origins and
  the page never hydrates. `next dev` also appends an `agentUpgrade` block to AGENTS.md: revert it, not committed.
- 2026-12-12, WebProfile 4ddb84f (owner, iPad: "Webring แคปแล้วแว่นขยายไม่บิด"): the webring shows members as its bot's
  screenshot (wonderfulsoftware/webring `automation/site-fetcher`: Playwright 1.52, Chromium 136 headless shell, user
  agent "webring.wonderful.software", 375 x 640). With no `Chrome/` in that agent the loupe takes the Safari/Firefox
  copy path; since b6c87d5 the copy holds the hero's pattern, but the 12-11 capture still had the dome unbent:
  Chromium 136 applies no displacement whose map comes from the element's own pixels (the map beside the shape
  changed 11 of 17,424 px under the dome; an feImage map bent it, as Chromium 153 bends with either). The copies now
  take the beside map only in WebKit (`CSS.supports('-webkit-backdrop-filter', ...)`, which Firefox 155 and 162
  lack) and feImage elsewhere. Checked live with Playwright 1.52's own Chromium, run as the bot runs it: feImage
  filter, 3,223 px bent, the dome as the Chrome path draws it; Playwright WebKit keeps the beside map. The bot
  recaptures a site whose data is over 20 h old on its daily run (GitHub starts it hours late), so the new picture
  comes with a run after 12-12 09:32 UTC. Reproduce: `playwright-core@1.52.0` in an empty scratch folder; its
  install deletes cached browsers no install links to (put WebProfile's back with its own `playwright install`).
- 2026-12-12, WebProfile 2316246 (owner, iPad: "Navbar ในไอแพดมันโปร่งใส"): the capsule over the hero was a bare
  tint on the owner's iPad (iPadOS 27.3, the Google app `GSA/450`, mobile iPad user agent, not Lockdown Mode): in the
  screenshot the hero's letters under it were dimmed by the 35% art tint but sharp. The system WebKit computes the
  pane's `blur(var(--lg-blur)) ...` as `blur(20px) saturate(1.5)`, so the style was right and the drawing was not;
  WebKit has drawn no blur from var() values on some OS builds (bugs.webkit.org 297620), and the iPhone in Lockdown
  Mode, which already got literal values, was frosted. `data-literal-blur` is now set in every WebKit
  (`CSS.supports('-webkit-backdrop-filter', ...)`; Chromium knows only the unprefixed property and keeps the var()
  rules its Glisse bend needs), plus an 8 px literal for Scrolly's chat window (`.mw-console > .mw-glass`; the generic
  3 px rule caught it). Check: a WKWebView probe (in the scratchpad; rebuild from this note) that toggles the
  attribute and diffs every element's computed `-webkit-backdrop-filter`, as the owner's iPad (its user agent,
  maxTouchPoints 5, no fine pointer) and as desktop Safari, on /, /blog, an article, /about, /projects with the
  weather card, language list and search open: all equal. Thai Weather, CalorieFlow web, Drive Music and Dock still
  set the attribute only under Lockdown: extend them once the owner confirms the iPad (each needs the same diff).
- 2026-12-12, WebProfile 59b50fe (owner, on an iPad: "อยากให้ค้นหาแล้วมี animation spring แบบปุ่มกดดู resume"): the
  navbar search grows out of its icon and back into it on the résumé panel's spring (MORPH, now in `lib/morph.ts`).
  Still a native `<dialog>`: `showModal()` runs inside the tap, so the field is focused there and the iPad/iPhone
  keyboard comes up as before (checked: focused before the tap's dispatch ends, Chromium and WebKit). `lib/morph.ts`
  draws the morph a layout animation would (edges in step with `useSpring` progress, radius divided by the stretch);
  Escape is answered with the way back, the dialog closes at 2% from the icon (~330 ms), ⌘K or a tap mid-way turns
  it round, reduced motion opens and closes at once. Checked live in both engines, iPad and phone sizes.
- 2026-12-11, 034c243 (owner showed the portfolio's weather card next to the forecast site's detail for the same place:
  "ตำแหน่งเดียวกันเหมือนค่าไม่ตรงกันนะ"): the card printed the API's `air.aqi` (Thai AQI 134) under "PM2.5" while the
  forecast site shows `air.pm25` (49.9 -> 50 µg/m³); everything else matched (temp, feels like, rain, high/low all
  come from the same `/forecast`). The row now shows µg/m³ with a dot in the API's level colour (`#rrggbb` only); the
  level in words and the AQI are the tooltip and a screen-reader label, so the old truncated "134 เริ่มมีผลต่อ..." is
  gone. An answer a browser kept from before (no `pm25`) hides the row. Checked live in Chromium and WebKit.
  Note: today's "low" on both pages is the lowest of the run's remaining hours (the 03Z run starts at 10:00 Bangkok),
  not the night's low.
- 2026-12-11, f8ef6d9 (owner: "อยากได้ accent แบบ grayscale"): a sixth accent, `grayscale` ("ขาวดำ", "Grayscale",
  "グレースケール"). Black (#141414, white ink) on the paper and white (#ededed, ink #0a0a0a) on the dark ground: the
  only accent whose fill turns with the theme, since a black fill vanishes on #050505. `ACCENT_SWATCHES` entries may
  carry `dark: { fill, ink }`; `accent.test.ts` checks it against `:root.dark[data-accent=...]` (`--brand`,
  `--brand-ink` and the selection) and that every other accent leaves `--brand` alone in dark.
  - Pictures and patterns plain grey (`--duotone` #1c1c1c; the black hole and tinted patterns screen with it too),
    `--brand-soft` #e8e8e8 / #222, the orb's `--accent-2` #666 / #9a9a9a (4.9:1+ on the papers, 6.7+ dark), every
    accent text pair 13.6:1 or more.
  - The studio's swatch takes the theme's own fill (`--sw`/`--sw-dark` variables with `dark:` classes), six in a row
    from `lg`. The dark iOS launch screens draw the white badge (`badgeSvg(..., { theme })`, tested by counting
    white pixels); favicon, icons and the OG card stay black.
  - Checked by laying the tokens over the live home, about, blog, article and topics pages in both themes
    (`gray-lab.mjs`), and the picker, icons and launch screens on a local build (lab page, not committed). The live
    accent is still the owner's Blade Runner; grayscale waits to be picked in Studio > Home.
- 2026-12-08, 0b4d7b5 (owner: when the opening's word leaves only the C, that moment should be animated):
  `components/home/splash.tsx` reels "hakkrit" into the C (`REEL` 900 ms, ease-in): the letters slide behind a clip
  at the inner face of the C's back, shrink and close up down a funnel and scramble near it; the C bites (+7%) on
  each letter and gulps (+13%, `GULP` 260 ms) after the last, then flies as before. About a second longer; a click
  skips to the reel. The landing C now takes `--brand-ink` (it turned white, wrong on the orange mark).
  Frame-by-frame check: Playwright `page.clock.install()` + `runFor` on `next start`, `/en?splash`.
- 2026-12-08, 405a239 (owner: the C that lands is not the navbar's C): from the gulp into the flight (`RESHAPE`
  560 ms) the font's C morphs into LogoMark's square C. `fontC()` traces the glyph (ellipse fitted to the bowl, then
  rays from its centre read the glyph's inner/outer edge at 29 points), `markC()` gives the mark's stroke edges at
  the same 29 points (corners on points; a box unit is capH / 24 because the flight's `endScale` maps the cap height
  to half the mark), `fillC()` fills between them. The trace is opaque over the glyph fading out beneath it.
- 2026-12-08, c7598fb (owner: letters slid past the C's edges, some flashed during the flight, and the C should
  move to the middle while they go in): the tail is clipped to the band right of the C (its height) plus its
  counter and shrinks to `fit` the counter before the open side; reel noise is `REEL_GLYPHS` (no descenders), drawn
  centred and squeezed to the letter's width; letters fade past the back of the C and the tail is not drawn after
  the reel. The C glides to the screen's middle during the reel (`glide`; the letters take the rest of the shift,
  so they only move left) and flies from there. The trace is now 57 points (1 box unit) and swaps in at once.
- 2026-12-08, a3e959d (owner: letters pulled in as by a black hole, rainbow edges like bent light): near the C
  (`p`, 0 a funnel's length out to 1 at its back) a letter stretches along the pull (x up to 4.2), thins across, and
  its middle leads its ends (each half sheared about the centre line: a < into the C). `SPECTRUM` copies (red,
  amber, cyan, violet) are drawn behind, each bent less or more and set behind or ahead, alpha = the letter's
  squared so they fade first. About 70 `fillText` a frame at most, for under a second.
- 2026-12-08, 9fe7f28 (owner: the C turning into the navbar's looked broken): `fontC` now traces at
  `TRACE_SCALE` 4 with sub-pixel edges (bilinear coverage, crossing interpolated), `C_POINTS` 241, two light
  smoothing passes; its sweep runs between the last rays that meet each tip (`tip()`), so the ends follow the
  terminals' cuts. `markC` samples its outer and inner edges as separate paths by length (`along()`); the old
  pushed-out centre line doubled back at the inner corners (ticks mid-morph). Tracing costs ~5-14 ms once.
- 2026-12-08, headline (owner): Thai "บันทึกงานสร้างซอฟต์แวร์" (5844adf), English "Notes from building software.",
  Japanese "ソフトウェア制作ノート" (0183edc). b29d736: each `introTitle` sets its lines with "\n" (block spans; the
  opening's scramble walks text nodes, so they survive), and the hero grid has one column while `SHOW_TAG_ORB` is off
  (the empty second column capped the headline at 515 px: 3-4 lines on wide screens, Japanese broken inside words).
  Two lines from 390 to 1920 px, English on a phone three. Locally `/` (Thai) loops on 307s; check Thai live.
- 2026-12-08, 32faa0d (owner): articles and projects open with a breadcrumb (`components/content/breadcrumbs.tsx`:
  Home / Blog or Projects / title, the title `aria-current` and truncated, plus BreadcrumbList JSON-LD) in place of
  the "Back to" link (`common.backTo` removed, `common.breadcrumb` names the nav). The local build has no posts; checked live.
- 2026-12-08, 8bfa788 (owner, after creaml4tt3.me in the Thai webring): `components/home/loupe.tsx`, a loupe dragged
  over the hero (glass dome, black ring with an engraved rim, styles in globals.css under "The hero's loupe"). Lens
  `HOLE` 0.58 of its width, `ZOOM` 1.5: ORIGINAL shows the picture untinted and unpatterned (photo or the owner's
  own, cover-cropped at its focus), a tap flips it (coin turn) to SOURCE, the picture's colours as noise glyphs.
  Hidden while the egg plays. 2529292: no how-to hint (owner). 923c9dd (owner, from the iPhone): the dome's rim bends
  the page under it on every browser - Chromium with a Glisse pane on the backdrop (bezel 0.26 of the width, thickness
  0.34, refraction 2.2), elsewhere `loupe-copy.ts`: a live clone of the hero section under the dome (attributes
  followed, CSS animations set to their originals' time, canvases such as the worker's ASCII pattern repainted every
  200 ms) bent by an SVG filter made from Glisse's optics, with an RGB split. The lens has no pane (sharp; the owner's
  phone runs `data-literal-blur`, whose 3 px blur on every `.lg-glass` had clouded it; `.loupe-bend` is excluded).
  Drawn designs are the loupe's picture (`svgOf(..., 2)`, via PatternArt's `onSource` under a pattern), glyphs are as
  bright as the picture under them (none over dark or empty). No source (motion design, backdrop off): no loupe.
  Check Safari in Playwright WebKit (`webkit-2370/pw_run.sh`), or Chromium with a Safari user agent.
- 2026-12-08, a814ba5 (owner): the header capsule bends the hero too where the backdrop cannot be bent
  (`components/layout/header-copy.ts`): while settled with `data-art-under`, a copy of the hero sits behind Glisse's
  pane (`.header-copy`, lined up every frame, bent by the pane's own `--lg-bezel/thickness/refraction`), the bar gets
  `data-bend-copy` and the pane's blur drops from the frosted 20 px to 3 px. Elsewhere frosted as before. Shared code
  in `lib/glass-copy.ts` (`lensFilter`: Glisse's rounded-box map, a new filter id per build because WebKit never
  re-resolves a missing/replaced `url(#id)`; `copyUnder(section, skipSelector, host)`). WebKit draws an SVG
  displacement only on an element with its own layer: both copies carry `transform: translateZ(0)`.
- 2026-12-08, b6b134a (owner: fast loupe drag hitches, content black while scrolling): copies repaint a canvas only
  when it says it changed (`canvasChanged(canvas, movingMs)` from PatternArt's paints and wake, and the loupe's lens);
  one displacement per filter (the loupe's colour split is gone), maps cached per shape at 1 px per CSS px; the
  header's copy rests (`copy.rest(true)`) off the art instead of being rebuilt, and finds the hero with
  `!into.contains(el)` (the header comes first in the DOM, so a plain `querySelector('[data-art]')` finds its copy).
  Scroll entrances (`motion/reveal.tsx`) start 25% of a screen ahead: before, every card arrived at opacity 0.
- 2026-12-08, 7b8dae0 (owner: bend everything, not only the hero): outside Chromium the settled capsule bends a copy
  of the whole page (`copyUnder(document.body, '[data-site-header], .header-copy, .header-copy-defs, .loupe-copy',
  host)`), with Chromium's 3px blur and `--header-tint`. The copy follows mutations node by node (no rebuilds), drops
  fixed elements, scripts and styles, holds a box for the sticky header, stops videos/iframes from loading, renames
  SVG ids, matches inner scroll and stuck sticky elements, paints canvases on `canvasChanged` once under the glass
  (tag orb, pattern, loupe lens). Its shell copies the parent's inherited look, line-height as a ratio (px made the copy
  drift). The host is the body's LAST child (`.header-copy`, fixed, z-49, inert): inside the header it came first in
  the DOM and `querySelector('footer')` found the copy. Made at idle after the splash; resting = laid out but hidden
  with animations paused. Tests: select the page's own nodes with `#main ...` or `.first()` (copies duplicate them).
- 2026-12-09, e2f7455 (owner, iPhone in Lockdown Mode: "the navbar does not bend, back to the old blur"): the
  header copy is gone (`header-copy.ts` deleted, no page mode or `.glass-page` in `glass-copy.ts`, no header
  `canvasChanged` calls in the loupe or tag orb). Safari, iPhone browsers and Firefox have the frosted capsule again
  (`data-no-bend`: 20 px blur, `--header-frost`); Chromium still bends the page behind with Glisse, as before 12-08.
  The owner's Firefox "black page" (header in its top state, the rest black) did not reproduce in a clean Firefox
  162 copy (GPU and software WebRender, 1920x1080 at 144 Hz); the page-sized filtered copy was the likely stall.
- 2026-12-09, 4587aec (owner, Lockdown Mode: the loupe does not bend and has a shadow at its bottom right): the
  system WebKit (macOS 27 WKWebView, as Safari on the iPhone) draws NO `feImage` in a CSS filter on HTML (data: or
  blob: PNG, SVG, a reference to an element: all empty, in both modes; Playwright's WebKit 2370 differs, so test
  WebKit filters with the system one). The missing map shifted the copy by -scale/2, and WebKit does not clip a
  filtered element to its own rounded edge, hence the corner. `lensFilter` now picks per engine: WebKit gets
  `drawn()`, the field made inside the filter from the outline of an opaque disc (SourceAlpha blurred by
  0.17 x bezel, its slope across that width each way as R and G, scale 1.87 x refraction x thickness, fitted to
  Glisse's shifts across the band the ring leaves open), with the region in objectBoundingBox units (a user-space
  region landed a quarter of the width off); Firefox (`/\bGecko\/\d/`) keeps `pictured()`, the feImage map, because
  it ignores a displacement whose map comes from the element's own pixels. DOM: `.loupe-copy` (round clip) > span
  (the filter, own layer) > span (opaque `--paper` disc, the copy's host). Two blur widths matched Glisse better
  (rms 0.017 against 0.06) but cost WebKit about five times as much (a 420 px loupe: 71 ms a frame against 16).
- 2026-12-09, 2d552ee (owner): the loupe's view changes with a blur-fade, not the coin turn: lens canvas and label
  blur (a twentieth of the width) and fade out, the view swaps at 42%, held to 58%, back in by 440 ms.
- 2026-12-09, 13d5c75 (owner's easter egg, "a protein that tells being human, its code pairs seen through the
  loupe"): in the code view the middle of the hero holds `GENE` CAC TGA ATG GCC AAC as base pairs on a turning
  ladder, its amino acids H U M A N down the axis (TGA = selenocysteine; the commonest human codons), bases in the
  rim's colours; the label reads HUMAN while the lens is over it (`geneAt` in loupe.tsx).
- 2026-12-09, e4396f6 (owner): the logo (`.logo-mark`) turns from a square to a circle as the capsule floats
  (350 ms), concentric with its round ends; a festival ornament moves 3 px in onto its shoulder.
- 2026-12-09, 3af049c (owner: "on the phone the loupe drags sluggishly, the switch is not smooth"): the `drawn()`
  rim of 4587aec is gone. Measured as CPU of the page's GPU process (WebKit filters run there, so rAF timing in the
  page shows nothing on a Mac): at an iPhone's 3x in Lockdown it took 109% of a core while dragging and 30% at rest,
  because the hero's kenburns zoom also ran in the copy and re-ran the filter every frame (no filter: 15% / 1%).
  Now WebKit gets `beside()`: Glisse's field PNG (`fieldOf`, as Firefox's feImage) as an `<img data-glass-map>` right
  of the disc inside the bent layer, region objectBoundingBox 0 0 2 1, filter = feOffset(dx = -width) +
  feDisplacementMap, both limited to the disc's box; the filter is set once the picture has decoded. 38% while
  dragging, the exact Glisse field; checked with the loupe at all four screen edges (a map off screen still works).
  `copyUnder` pauses the copy's CSS animations (`twin.pause()`) and sets them to the originals' time when the copy
  moves and every 250 ms, only when it changed (`held`, `retime`, `clock`; class changes re-sync): 3% at rest. The
  switch's blur-fade itself costs 4% (blur or not). Probe tools: `_setOverrideDeviceScaleFactor:` for 3x, a `mark`
  message handler reading `proc_pidinfo` of `_webProcessIdentifier` and the pool's `_gpuProcessIdentifier`, and a
  fixed `Math.random` (the hero picks a random picture) to compare runs.
- 2026-12-09, e06f713: on the live ASCII hero the drag still cost 120%: WebKit filtered the whole hero-sized copy
  every frame (a plain gradient stand-in cost the same; the local photo hero happened to be cheap). `contain: paint`
  on the disc (`.loupe-copy > span > span`) keeps the filter to it: 43% live, 40% for the stand-in, 20% with no
  filter. Measure on the live site too: the local build has no database, so its hero art differs.
- 2026-12-09, 280cdf7 (owner: the PageSpeed list; 6807443 before it carried only the typewriter's removal, a failed
  `git add`, and autodeploy built the two together):
  - Motion runs as `m` under LazyMotion (`components/motion/lazy-motion.tsx`): `MotionFeatures` (domAnimation) around
    the site in `Providers`, `MotionMax` (domMax, its own chunk) around the morphing trigger and dialog. Import `m` as
    `import * as m from 'motion/react-m'`: motion/react 13.1 binds `m` next to the full `motion`, which kept every
    feature in the first script. Start-up motion 63 -> 49 KB gzipped on every page; the 16 KB layout chunk loads only
    where a morphing dialog is (about, studio). A `MotionMax` that animated with domAnimation until domMax arrived
    broke the morph (the trigger's projection, added later, never joined the layout tree): the résumé panel appeared
    full size. Toasts have no `MotionMax`: Motion's features are global once loaded.
  - The about page's stack marquee (`motion/marquee-row.tsx`) is a server component; each mark is drawn once into a
    `<symbol>` sprite (`MarqueeMarks`) and the rows `<use>` it. tech-icons (24 KB gzipped) left the about page's
    JavaScript, and with it the 31 KB the home page fetched when prefetching /about. `Typewriter` was unused: deleted.
  - Client messages (`i18n/client-messages.tsx`): the layout's provider gets only `common, nav, search, footer,
    assistant`; the home page adds `home`, about `home, meta, contact`, the studio `studio, toast, home`, its sign-in
    page `studio`. A nested provider replaces messages (use-intl), so the shared ones come along; Flight dedupes the
    shared objects. 16 KB per page -> 3.8 KB on most pages. A client component reading another namespace shows its
    keys: add the namespace where it renders. `selectOpen` moved from studio to common (the blog's date filter).
  - Loupe: `aria-label` starts with the ring's words ("ORIGINAL · 1.5× - Loupe: ..."), PageSpeed's label-in-name.
  - Headings: card titles are h2 on /blog and /projects (`heading` prop, h3 elsewhere); article headings get `rank`
    from `buildOutline` (h2 under the title, no level skipped going down; the writer's level stays the size;
    `lib/toc.test.ts`).
  - LCP pictures: the first card (`coverLoad(i)`: lcp, eager for the first row, lazy) and the article/project cover
    load eagerly with `fetchPriority="high"`; Next 16 deprecated `priority`, and React preloads eager pictures.
  - `/webring.svg` cached a month like /hero and /apps. App icons go through the optimiser (`sizes="44px"`; Next 16
    needs `images.localPatterns` for their `?v=`): 508 B WebP at 96 px instead of a 9 KB PNG.
  - Left as they are: the legacy-JavaScript flag is Next's own `polyfill-module` (1.4 KB, required unconditionally by
    `client/app-globals.js` in 16.5; PageSpeed's 14 KiB is its own estimate). The CSS twice in each page is
    `inlineCss`'s documented cost (a `<style>` plus the RSC payload); brotli keeps the second copy to ~4.6 KB, and an
    A/B on the local build (3 runs) put first paint 110-280 ms later with a stylesheet link, LCP unchanged. On pages
    other than home, the home page's own chunks still count as unused: the logo link prefetches it after load, so a
    tap on it is instant.
  - The CSP issue (Best Practices 96 now and then) is Cloudflare's client-side security (Page Shield script monitor):
    on about one HTML response in ten it adds `content-security-policy-report-only: script-src 'unsafe-inline'
    'unsafe-eval'; connect-src 'none'; report-uri https://csp-reporting.cloudflare.com/...`, so every script and
    fetch of that visit is reported (nothing is blocked) and Chrome lists each as an issue. Turning it off is a
    Cloudflare security setting: asked the owner (2026-12-09), who asked whether it must go: it need not (it blocks
    nothing; only Lighthouse's Best Practices drops to 96 on the runs that get it), so it stays on unless asked. Catch it with `lighthouse -G` in a loop and the
    artifacts' `InspectorIssues.contentSecurityPolicyIssue` (isReportOnly, violatedDirective); curl did not get the
    header in 40 tries. `/_next/image` answers carry Next's own `script-src 'none'; sandbox` CSP: unrelated.
  - Live Lighthouse (mobile, 2 runs a page against 1 before): Accessibility 98 -> 100 on every page; heading order,
    label-in-name, cache lifetime and LCP request discovery no longer flagged; unused JavaScript 75-88 -> 26 KiB on
    home, 52 elsewhere. Performance moves 82-94 between two runs of the same build (simulated LCP 3.0-4.9 s against
    0.2-0.4 s observed), so the score alone shows no change either way.
  - Bundle map: `npx next analyze --output --snapshot NAME` then `npx next analyze export --snapshot NAME > g.jsonl`
    (module, route, group, part records: which modules are in which chunk, sync or async). The project has no
    prettier config: `npx prettier` rewrote files in its own style (double quotes, semicolons); do not run it.
- 2026-12-09, 2e4cbf9 (owner: "why no sitelinks like The Standard's under the Google result?"): sitelinks are
  Google's choice (no markup or setting; the Search Console control went in 2016), shown when it has enough search
  and click data on a site. The site already has what Google asks for: a `<nav>` of short labels, short distinct
  titles, a 30-URL sitemap, the domain verified in Search Console (DNS TXT). Found on the way and fixed: the home's
  hreflang and og:locale and the blog list's metadata dated from before Japanese (home: th and en only, og:locale
  en_US on /ja; blog list: no hreflang at all, /ja/blog canonical /en/blog). The layout now uses
  `languageAlternates('/')` and `ogLocale()`, the blog list keeps buildMetadata's alternates. `/` serves Thai to a
  request without Accept-Language (Googlebot) and sends English browsers to /en with a 307.
- 2026-12-09, a7b2041 (owner: "only in Firefox, it opens and hangs"): moving the mouse over the home hero froze
  Firefox 162 for exactly 10 s, again and again (1x and 2x, both themes; a still mouse and other pages were fine).
  The stir calls `canvasChanged`, and the loupe's copy (`copyUnder`) then `drawImage`s the hero canvas, which had been
  handed to the pattern worker (`transferControlToOffscreen`): Firefox holds the page until the worker's frame comes,
  and here that wait ended only at 10 s. a7b2041 drew the pattern on the page in Firefox; 564c41c (owner: "but the
  loupe drags sluggishly now?") keeps the worker there too: `copiesReadWorkerCanvases()` (glass-copy.ts) is false in
  Firefox, and the copy asks the worker for a picture instead (`pictureOf` / `pictureFrom`, the worker's `picture`
  message: createImageBitmap there, sent over, one request in flight per canvas). Loupe drag in Firefox at 144 Hz
  (`layout.frame_rate`): page drawing 104 fps (38% of frames late), worker + pictures 139 fps (3%), no stir 144; at
  2x 60 Hz one late frame in 751. Chromium and WebKit read the canvas as before. The owner's earlier Firefox "black
  page" was probably the same freeze. 564c41c also moved the HUMAN gene to the hero's top-right corner (owner's ask):
  the lens stopped there by the edges (`edge()` = 0.3 x its width) is centred on the axis at H. How it was found: a
  BiDi preload script that wraps
  listeners, rAF, timers and observers and records any call over 50 ms with where it was registered
  (scratchpad `ff-trace-preload.js`; a call that never returns stays in `__open`); `ff-hang.mjs` runs the copy with
  extra prefs (`layout.css.devPixelsPerPx`, `layout.css.prefers-color-scheme.content-override`) and mouse input.
- 2026-12-09, 090fdab (owner: "the navbar bent in Safari and Firefox on desktop only, frosted elsewhere"; Chromium
  left as it is): the header copy is back (`components/layout/header-copy.ts`, page mode and `.glass-page` in
  `glass-copy.ts`, the loupe's and tag orb's `canvasChanged`, `data-site-header`), only where
  `(hover: hover) and (pointer: fine)` matches and not on an iPad passing for a Mac (`Macintosh` with
  `maxTouchPoints > 1`); phones and tablets keep `data-no-bend`'s frost. Built as the loupe's now: `.header-copy`
  (fixed window of the capsule's shape, z-49) > div (the filter, own layer; WebKit's map img lies right of the shape
  in it) > div (opaque `--paper`, `contain: paint`, the copy's host): paint containment keeps the filter to the
  capsule (the page-sized filtered copy was the cost in e2f7455's time). A ResizeObserver on the body resizes the
  copy. Local build: Firefox 162 at 2x and 144 Hz scrolls at 142 fps with the copy (144 without); desktop WKWebView
  at 2x keeps its frame times but one 30-40 ms frame when the copy first shows (55-70 ms in Lockdown Mode). Older and
  not the copy's: in Lockdown Mode a 240-265 ms frame about 0.3 s after the capsule settles, with or without the
  copy: Glisse's `fit()` makes its rim maps in JavaScript, which runs without JIT there.
- 2026-12-09, 1ce6922 (owner: "the HUMAN egg is too close to the right"): the loupe's `edge()` is 0.6 of its width
  (was 0.3): the whole dome stays in the hero on every side, and the gene, placed where the lens stops in the top-right
  corner, moves in with it (137 px from the right edge at 1440 px, was 68, where the screen's edge cut the dome off).
- 2026-12-09, b8df14b and 284260a (Firefox: stirring the hero under the bent capsule cost frames): b8df14b sends
  pictures in parts (`Part`, shares of the canvas's box; the worker's `picture` crops with `createImageBitmap(canvas,
  x, y, w, h)` and says what it took; the copy asks for the part under the glass +-16 px while a canvas moves). That
  alone moved 125 to 130 fps: the cost was the glass's filter running again on every repaint of the copy (repaints
  without the filter 142 fps, the filter without repaints 143, both 130). 284260a: `canvasChanged(canvas, moving,
  part)` says where a canvas changes; the hero sends its wake's reach round the stick's path (`WAKE_REACH`,
  hero-wake.ts: 44 + 70 + 12 px), and a copy repaints only when a live change reaches its glass. Live, Firefox 162 at 2x and 144 Hz (`ff-stir-hdr.mjs`, three
  2.4 s circles of the pointer): circling well below the capsule (`CY=0.62 RY=0.12`) 143-144 fps with the copy, as
  without it (160 pictures asked); circling up to the capsule's lower edge, the wake under the glass, 130-133 fps against
  143-144 without the copy (318 pictures): what remains is the glass showing a wake that moves under it.
- 2026-12-09, 9698f1e (owner: "sometimes the spring animation is gone"): in WebKit the outline's switch, pressed soon
  after the page came up, changed at once: Motion's layout features (`MotionMax`, their own chunk after hydration) had
  not arrived. `whenMorphs()` (lazy-motion.tsx) waits for them and two frames, at most 500 ms, then runs the change.
  `ol-spring.mjs` (scratchpad) presses the switch in a reader's places and flags a change with no widths between
  (`SLOW`/`CHUNK` hold the chunk back).
- 2026-12-09, f8e2244 (owner: a switch on an article's outline between the text and Medium's lines, with the résumé
  button's morph; text size and face as a floating bar at the bottom centre): the desktop rail
  (`table-of-contents.tsx`) folds into a line per heading (20/14/10 px by level, read ones darker, the current one
  in brand, no frame or ground, the owner's follow-ups; a heading beside its line on hover or focus). The card morphs
  on `MORPH` (layout through `MotionMax`), its frame and ground fade, the new look fades in after 0.1 s. The old look
  leaves at once: popLayout's style tag, when removed, made WebKit restyle and lay out the whole page (a 130 ms frame
  mid-morph, 80 ms without the header copy). The choice is `localStorage['reading-outline']`; `ReadingPrefsScript`
  sets `data-outline-lines` before paint and globals.css hides the server's text outline until the page has taken
  over (`data-armed`). `ReadingBar` (reading-prefs.tsx): a frosted capsule fixed at the bottom centre on `lg`, away
  while the footer is in view; phones keep the cards. Morph checked live in Chromium, WebKit and the Firefox copy.
- 2026-12-09, 05c4a45 (owner: most edges are square; a setting to round them): a Corners card in the studio's home tab
  (`corner-card.tsx`), a slider 0-24 px by 2: the studio follows it at once, the value is saved 600 ms after it rests
  (`site.corner`, `selectCorner`, every page revalidated) and the layout sets `--corner` on <html> when it is not 0.
  globals.css: the radius tokens are Tailwind's proportions of it (xl = 1x, lg 2/3, md 1/2), the `sticker` utilities
  take it (sm 2/3, lg 4/3), outlined pills 2x; plain bordered boxes got radius classes; the about page's grids have a
  frame of their own (cells a pixel under it). At 0 nothing changes. Not tried in the studio itself (it needs the
  owner's sign-in); local pictures at 12 px looked of a piece. 54c6933 redid the card (owner: not pretty): the value
  large, a `.studio-range` slider whose knob rounds with the value (`--knob`, `--rail`, `--fill` set inline; Firefox
  fills with `::-moz-range-progress`) over a tick per step, five set looks (0/6/12/18/24, `.corner-glyph` draws the
  corner at true size) and a sample card at the value (`.corner-sample-art`); `cornerPreset_*`, `cornerSample*` in
  the `studio` messages. Checked in a local lab page (not committed).
- 2026-12-09, 649c916, e947292 and b5d9470 (owner: art in the footer, squares like GitHub's graph whose levels follow
  the pointer's distance, the text overlapping them a little with a shadow, no line above it; the webring icon in the
  icons' ink; in the capsule the icons sat too far from the right end): `footer-grid.tsx`, a canvas band (12 px squares, 7 rows; levels
  by distance within 80 px; the squares left behind settle a level per 200 ms, at once with reduced motion; noise
  levels under it, new each visit; colours read back from CSS: the accent as its `color`, `--surface-2` as its border
  colour; rounds with `--corner`; tells the header copy). It lies behind the footer's first lines (content from 76 px
  down it), `.footer-shade` fades its lower rows into the paper and `.footer-over` gives the text halos of it. The
  webring mark is the ring's own two paths (webring.black.svg and .white.svg are them in one colour) in
  `currentColor`. Header: 03b4d6d replaced e947292's way (the nav stretched to the capsule, whose width it chased while
  the capsule still moved: the mark ran 52 px out and back at 1440 px, the owner's "it bounces"), and 54c6933 gave the
  capsule a little more length (owner): it closes in on the page container (`max-width: 72rem`, the nav's own width),
  the content 24 px from its ends (its own padding); the nav is never stretched or re-padded, so on a wide screen the
  content does not move at all and narrower it comes in with the capsule's ends, one way. `morph-track.mjs`
  (scratchpad) logs the edges per frame both ways.
- 2026-12-09, 3052904 (owner: weather on the portfolio from this site's API, the place from the reader's connection
  unless they share theirs, icons like a set of frosted-glass clouds they sent): a chip on the header bar before the
  search (icon + temperature), a card of the sky on a click (place and how it was found, feels like, high/low, rain
  chance, PM2.5, "Use my location", a link here, the credit `/forecast` asks for). WebProfile:
  `app/api/weather/route.ts` asks `/api/v1/forecast` at `http://thai-weather-web:3000` (the web container on the
  `proxy` network; its rewrite reaches the API with no `X-Real-IP`, so no per-IP quota), the public site when that
  does not resolve (a laptop); each place kept 10 min at most (6a0391b, below); `?lat&lon` (device, 0.01 deg) > `x-geo-lat/lon`
  (connection, 0.05 deg, from the Worker) > Bangkok, also for a place off the 2.2 km grid (5.5-20.5 N, 97.3-105.7 E;
  points over the border inside it get their own weather, with no province name). `components/weather/`:
  `weather-icon.tsx` (ten conditions, day/night, glass = `currentColor` gradients), `weather-chip.tsx`
  (asks when idle, keeps its room until then, re-asks the device only while the permission is already granted,
  `localStorage['weather-device']`). The Worker (`deploy/visitor-geo-worker/`) only sets the two headers from
  `request.cf` on that path: chosen over Cloudflare's zone-wide "visitor location headers" so the other apps get none.
  54c6933 (owner: no motion opening or closing, too close to the bar): the card springs open from under the chip
  (Motion, origin at the chip's middle measured on mount) and drops away in 0.16 s, 12 px under the bar's foot (the
  chip's box runs the bar's height). 29a27ab (owner: the moving dark sky was not pretty or real; a clean white card,
  clouds of glass that bends): `.wx-card` is white (the dark theme's surface in dark) with the weather's colour faint
  in its top corner; `weather-hero.tsx` beside the temperature draws the sun or moon, a colour wash, rain, a bolt,
  stars, mist under clouds of clear glass. The bend is drawn, not filtered (see the SVG-filter notes: WebKit draws no
  displacement map in a filter, Firefox none from the page's pixels): inside a cloud's outline the scene again 1.18x
  about its middle, along the rim 0.7x (a three-step mask) so the outside wraps into the edge; the clouds sway and the
  copies inside sway back, so only the bend moves. No filters; transforms and opacity; still for reduced motion.
  Same in Chromium, WebKit and Firefox; Chromium 60 fps open, about 1.2 ms main thread a frame. The local lab page
  (`lab-keep/zz-weather-lab`, never committed) shows every condition by day and night.
  6a0391b (owner at 22:00: "why is there still a sun?"; the card had 15:00's sky and 33 degrees): the route kept
  answers in Next's fetch cache (`next.revalidate: 600`), which is stale-while-revalidate, so the first reader after a
  quiet spell got the old answer however old (the owner's own place last asked at 15:00; Chiang Mai's entry was a day
  old) while the new one was fetched behind it. The API had the right hour (first hour >= now - 30 min, night from
  sunrise/sunset; `extras/forecast.py`). Now `keeper` (lib/weather.ts, tested) keeps each place 10 min at most in the
  server's memory and asks `no-store` once older, the reader waiting: one ask per place at a time, failures not kept,
  422 kept. Probe: `/api/weather?lat&lon` on live gives `time` (the hour) and `night`; the old fetch-cache files on the
  `apps_portfolio-cache` volume are no longer read.
  e3ba4ff (owner: the "Use my location" button was not pretty): a full-width action in the accent's soft tint, the
  way back quiet grey. It also found the site's `Permissions-Policy: geolocation=()` (next.config.ts, since 3a53a94),
  which refused every press on the live site: now `geolocation=(self)`. Test the press in Playwright with the context's
  `geolocation` and `permissions: ['geolocation']` from the start (`wx-button.mjs` in the scratchpad).
  244d4c3 (owner: Chrome, Firefox and Safari take bent glass for the card; Firefox and Safari on a phone keep white):
  `glassOf()` in weather-chip.tsx picks Chromium (Glisse's pane bends the backdrop, Android too), desktop Safari and
  Firefox (`card-copy.ts`: a copy of the page under the card, built as `header-copy.ts` and in its classes so the two
  copies skip each other, laid after the spring settles), else white (phones and tablets in those, reduced
  transparency, no backdrop blur). A frost (80%, 16 px blur, masked in from a 12 px clear rim) keeps the text at
  4.5:1 or more. The card's parts fade by `--wx-fade` and the card's own opacity stays 1: a faded ancestor is a
  backdrop root. Only Chromium screenshots draw backdrop blur (not Playwright WebKit, headless Firefox or WKWebView
  snapshots), so Safari/Firefox frost cannot be checked by picture.
  7692441 (owner: open and close it as a Mac minimizes a window; the clouds did not move smoothly; no warm paper in
  the white; why white in the middle; why it bends only at the edge): `genie.ts` draws the card as slices of 20 rows,
  each a copy of it on its trapezoid in a funnel down from the chip (a projective `matrix3d`), meeting on whole device
  pixels (rows drawn twice showed as light seams through glass); 500 ms each way, turned back midway; a fade for
  reduced motion. Under the slices the glass's view of the page stays where the card stood, cut to the funnel:
  Chromium a layer with the pane's backdrop blur and bend, Safari/Firefox the page copy's window (z 47, the slices at
  48). The copies' animations are off; they take the card's current animated values, read once and set before they
  enter the page (reading each copy's animations restyled the page every time: 125 ms in Chromium). First frame:
  Chromium ~10 ms, Playwright WebKit ~75-90 ms (the 20 copies' ~1800 nodes are ~40 ms of it; only building the slices
  before the click would cut more). The glass is warm paper: 60% paper tint, 8 px blur, a 56 px bend band, no frost
  (text 4.93:1 light, 4.98:1 dark). The picture is HTML layers swaying by transform on the compositor
  (`weather-hero.tsx`; `.wxh-pane { overflow: hidden }`, as Firefox fits an objectBoundingBox clip to the overflow
  box). In Safari/Firefox the copy's window carries the blur (a CSS filter, on the compositor) and the lens filter only
  the bend, and the pane blurs nothing: a backdrop blur ran again every frame the clouds moved (Firefox lost a third
  of its frames). The copy is made once the card is at rest (copying the page cost WebKit up to 0.3 s at the start),
  so on the way out the glass is the bare tint and the blur fades in as it lands. Playwright WebKit screenshots
  flatten 3D transforms (the genie looks striped there; its boxes are right): Safari's genie needs the owner's eye.
  Headless Firefox renders in software, so its genie frame counts are pessimistic.
  0c22d4a (2026-12-10, owner: the weather after the theme's button; the capsule's left and right padding equal to its
  top and bottom, as before; the card showed at the top left while opening; a shadow blinked while closing): the chip
  is the bar's last item (before the phone menu's button). In the capsule the nav's padding eases (with `--morph`) to
  10 px at the mark and 6 px at the last button, their top and bottom insets, as e947292 had; the nav keeps its own
  width (never stretched: that was the bounce), so its ends move one way, 14 px at most (`morph-track.mjs`). Genie
  fixes: the copies carried `visibility: visible`, which beat their slices' hidden, so slices not yet out of the chip
  showed at the page's top left (seen only scrolled, where no bar covers that corner); and back in the chip the page
  copy is hidden until React drops it (WebKit showed it one frame as a blurred card: `close-flash.mjs`).
  1fbc2e9 (owner: the language button's list as a genie with bent glass too): the card's machinery is shared in
  `components/panel/` (`use-panel.ts` the states, genie or fade, glass and copy; `genie.ts`; `panel-copy.ts`;
  `glass.ts`), CSS `.glass-panel`/`.panel-glass`/`.panel-copy`/`.genie`/`[data-genie]`, the weather card keeping its
  own colours (its computed look unchanged, 126 values). A genie's copies keep the panel's classes; a picture to drop
  from far slices is marked `data-genie-art`; each copy has its own window and lens id (two panels can overlap in
  time). The list hangs 12 px from the bar's foot like the card, closes on Escape from anywhere (Safari does not focus
  a clicked button), text 5.6:1 or more; in the phone menu it still opens in the flow, plain, at once. Locally
  `--corner` is 0 (the studio's setting is read on the server), so compare looks with the live site's 12 px in mind.
  ebfc518 (owner: the clouds frosted as before, not bent; in Firefox the card's edge did not bend and the page showed
  through; Scrolly as tinted bent glass, and the chat too): each cloud holds a copy of the scene under a CSS blur in
  `cqw` (`.wxh` is its own container, a picture unit is 0.5 cqw), 5.9 px in every engine, as the bar's weather icon.
  The edge: a blurred page copy the panel's own size goes clear over its outer 3 sigma, so the page showed through
  unbent (a magenta sheet under it showed 16% at the rim; now 1%). The copy's window reaches `ceil(3 * --lg-blur)`
  past the panel (`--panel-copy-margin`) and `clip-path: inset(margin round radius)` cuts it back after the filter;
  the lens map has the same neutral margin (`Lens.margin`) and the genie's funnel is shifted by it (`marginOf`). Page
  copies never clone a `<dialog>` (`INERT`, glass-copy.ts): the capsule's copy held Scrolly's chat, opened by its
  mirrored `open`, and that clone took Escape, so on the live site Escape left the chat open in desktop Safari and
  Firefox. Scrolly is a square of the accent's glass (50 to 68% tint, glints, a 16 px bend band): Glisse bends in
  Chromium, Safari and Firefox get a page copy at z 29 under the button (`usePanelCopy(panel, on, z)`), made 1.5 s
  after it appears; solid where glass cannot be. The chat console is bent glass from 640 px up (62% paper, 8 px blur,
  48 px bend band), its copy laid once it has opened (400 ms), over a lighter dim (0.22, dark 0.38: under the full
  dim the glass read as a grey slab); a phone's full-screen sheet stays solid. Firefox frame times: a local
  `next start` drops more frames than the live site whatever the build (1fbc2e9 built in a worktree and served here:
  19-29 frames over 25 ms a scroll pass, this build 16-24, live 1-5), so compare builds on the same server
  (`scroll-cost.mjs` with `WARM=1`). Refusing a chunk to leave a component out is no A/B: Scrolly's two chunks also
  held four of the home page's sections.
  1fce01e (owner, a dark screenshot over the home page's most-read cards: "not as clear as the navbar"; then the
  language list and Scrolly too): the panels take the capsule's tint (`--panel-glass: var(--header-tint)`, 24%, dark
  26%) and 3 px blur. That clear, the dark theme's text over a bright picture fell to 1.4:1, and halos (text-shadow)
  were too thin to help, so each block of text carries `.panel-text`: a blurred backing of the paper's tone (72%)
  under it, unseen over a page of that tone, a soft shade where a picture would wash the text out. Every line holds
  4.5:1, 5.95:1 at the least (dark, over a most-read picture; `panel-clear.mjs`, which scrolls there, forces a weather
  code with `WX=` and saves crops with `SHOT=`). The language list has one backing for its rows (row by row they would
  overlap). Scrolly: the accent at 24 to 34%; its face takes `--ink` instead of `--brand-ink` (through clear glass it
  stands on the page: the orange accent's dark ink vanished on the dark page), with a halo of the paper's tone. The page
  copy's margin is now `max(3 * blur, lensReach(...))`: a point in the rim shows what lies `level` times its shift
  further in, so on the 120 px list a point near one edge takes what lies up to 19 px past the other; with only the
  3 px blur's 9 px of copy those points fell off it (4 to 8% of the real page at the list's top and bottom in Firefox).
  Scrolly's square needed 10 px (6 before). WebKit still shows a sub-pixel sliver at the list's left edge
  (`see-through.mjs` with `EDGES=1`; `SEED=` pins the hero's random picture, `SHEET=transparent` tells page colour from
  leak). The local build has no database, so the home page has no most-read cards there: test that view on live with
  `CSS=` injected.
  caa6642 (owner: a hovered card's picture took its colour back, the one under the glass did not): a page copy is
  never under the pointer, so no `:hover` rule reached it. `glass-hover.ts` gives each `:hover` rule a twin right
  after it with `[data-glass-hover]` for `:hover` (same layer, media and specificity; 50 rules in Firefox, 48 in
  WebKit), and every copy marks the copies of what the pointer is over (`mouseover` on the document, so the navbar's,
  the panels' and Scrolly's copies all follow). A rule with `:hover` inside `:not()` gets no twin (it would hold for a
  hovered original too: the CRT fill's `:not(:hover)`), so such a look stays unhovered in a copy. Checks
  (`hover-copy.mjs`, `FAKE=1` lays a duotone card for a local build; `twin-check.mjs` reads every element's look with
  and without the twins, a card hovered: none differs but the hero's running Ken Burns zoom; Firefox scroll frames the
  same with `VARIANT=notwin`).
  b6c87d5 (owner, the webring's preview of the site: the loupe's glass not bent, Scrolly's corners not following the
  studio): Scrolly's button, square and pane take `--radius-xl` (the quick-contact buttons' corner; Glisse and the page
  copy read the pane's radius for the lens). The webring (webring.wonderful.software) shows a screenshot its fetcher
  takes (wonderfulsoftware/webring `automation/site-fetcher`: Playwright 1.52's headless Chromium 136 on Linux, user
  agent "webring.wonderful.software", 375 x 640, networkidle, then screenshots with animations disabled until two
  match, 5 s at most), saved as `webring-site-screenshots/chakkritton.com_375w@2x.png` with `screenshotUpdatedAt` in
  `webring-site-data/data.json`; its updater runs on pushes to that repo (lately about daily) and fetches a site again
  once its data is 20 h old. With no "Chrome/" in that user agent the loupe takes the copy path, and the copy, reading
  the canvas the pattern worker draws, got nothing there: an empty paper disc under the dome. The same capture on the
  Mac (also the commit live then, with no GPU, no WebGL, a 6x slower CPU) always bent, so the empty read is that
  server's; making reads of a worker's canvas come back empty (`webring-shot.mjs` with `BLANKREAD=1`) gave the
  webring's disc. Now every copy also asks the worker for its picture (`pictureOf`, before only in Firefox) once the
  canvas is still: read at once while it changes, the worker's picture after.
  6011c5c (owner: "why is this not bent glass like the navbar?", the article's text size and face bar at the bottom):
  the bar takes the capsule's tint (`--header-tint`), 3 px blur and lens (bezel 20, thickness 34, refraction 1.5) on
  Glisse's pane where the panels bend (`glassOf`): the backdrop in Chromium, a page copy (`usePanelCopy`, z 39) in
  desktop Safari and Firefox, the old frost elsewhere (the pane is then a plain span). It fades its parts
  (`--panel-fade`) as it rises in and steps down at the footer, never itself: a faded bar is a backdrop root, and the
  pane blurred and bent nothing until the fade ended. Its edge is the pane's now, and every panel copy fades its lens
  with its panel's `--panel-fade`. Through glass this clear the labels fell to 1:1 over pictures; a paper-tone halo
  (text-shadow, a drop-shadow on the size steps) and `--ink-soft` for the quieter label keep 4.9:1 at the least, light
  and dark, measured under the strokes (`bar-contrast2.mjs`: shots with the labels hidden but haloed, magenta without
  halos, hidden without halos). Backings as the panels' text has frosted the whole middle of so small a bar. Lockdown's
  literal 3 px blur no longer lands on the panes over a page copy (panels, Scrolly, this bar). Other checks:
  `bar-fade.mjs`, `bar-timing.mjs` (the fade per frame), `bar-live.mjs` (`CONTRAST=1`; live on the llms.txt article:
  bent in all three engines, 11.8:1 at the least over its text and code); a local article needs a lab page (never
  committed), as the build has no database.
  fee6ce1 (owner: the chosen face's pill "too white"): the soft accent, opaque and all but white on the clear glass,
  is now the accent at 14% (22% dark) with an inset edge at 30% (45%); a tint alone all but vanished over a picture
  (`bar-pill.mjs` renders variants on the live article with paintings laid in after it settles: laid in at once, the
  hydrating article dropped them). Labels 4.7:1 at the least, the chosen one 6.7:1, in the studio's accent and the
  default blue (`bar-live-contrast.mjs`). The soft accent stays as the fallback in a rule outside an `@supports`
  block: Tailwind's Lightning CSS pass follows any declaration with color-mix(var()) by its own fallback, the first
  colour whole (here the full accent under dark ink), which beat a fallback written in the same rule.
- Browser checks on the Mac: a WKWebView probe with Lockdown Mode per view
  (`defaultWebpagePreferences.isLockdownModeEnabled`; window occlusion detection off through the SPI
  `_setWindowOcclusionDetectionEnabled:` so rAF keeps running; a content rule blocking `/_a`). WebKit snapshots
  (WKWebView and Playwright) do not draw backdrop-filter: check computed styles for the capsule. Playwright's Firefox
  cannot start here (macOS blocks the Firefox data folder): copy Firefox.app, give the copy its own
  `application.ini` (Name, Profile, RemotingName changed) through `XUL_APP_FILE`, and drive it over WebDriver BiDi
  (`--remote-debugging-port`), with a policies.json that turns updates off. Never the owner's own Firefox.
- Testing locally: `next start` on 127.0.0.1 redirects `/th` and a Thai `/` in a loop, because the locale rewrite
  targets `localhost`. Live is fine. Test on `/en`.

### Lockdown Mode glass (2026-12-07, Claude)

Owner: "ตอนเปิด lockdown mode ใน iphone แล้วทำให้พื้นหลังของ Glisse มันโปร่งใส ทุกระบบที่ใช้ Glisse". Measured in WebKit
(a WKWebView with `defaultWebpagePreferences.isLockdownModeEnabled = true`, which macOS honours per view): Lockdown
Mode drops the unprefixed `backdrop-filter`, keeps `-webkit-backdrop-filter` for literal values only, and computes it
to `none` as soon as the value holds a `var()`. Glisse's `.lg-glass` (`blur(var(--lg-blur, 3px)) ...`) and Tailwind's
`backdrop-blur-*` utilities both do, so every pane was a bare tint (19 of 19 on the map). WebGL and WebAssembly are off
there too; the map's Canvas 2D stand-in (WeatherMap.tsx) draws.

Fix, everywhere: restate each blur as a number in a lone `-webkit-backdrop-filter`, only where Lockdown applies.
Lightning CSS (Turbopack, Tailwind v4) rules out the obvious ways: it folds a `-webkit-` value written next to an
unprefixed one into the unprefixed value (or drops the unprefixed one), and rewrites `@supports (backdrop-filter: ...)`
to accept the `-webkit-` form too. A lone `-webkit-` rule survives. So:
- Thai Weather 97856ae, Portfolio c59c9fb, CalorieFlow 412cd49, Drive Music cdbe17a: an inline script before paint
  (nonce'd in CalorieFlow, `nonceFrom` in lib/csp.ts, and Drive Music) sets `<html data-literal-blur>` when
  `backdrop-filter` is unsupported and `-webkit-backdrop-filter` is; the CSS restates every blur as
  `:root[data-literal-blur] <selector> { -webkit-backdrop-filter: <number> }`, Glisse's no-backdrop states (tab lens,
  `[data-copy]`) last. Safari before 18 matches too and draws the same blurs.
- Dock 97856ae: its CSS is served as written, so an `@supports (-webkit-...) and (not (backdrop-filter...))` block that
  must stay last in style.css (no inline script under its CSP).
- A new glass surface, `--lg-blur` value or `backdrop-blur-*` class needs its literal there too.
- Checked by diffing every element's computed backdrop filter, normal against Lockdown, in that WKWebView, at 390 and
  1280 px: Thai Weather /, /map, /provinces and a province, the Portfolio's pages and its search dialog's `::backdrop`,
  and pages built from CalorieFlow's, Drive Music's and Dock's real CSS with their glass shapes (their app screens need
  a sign-in). All equal. Live after the rollouts: Thai Weather /, /map, /provinces; Portfolio /en, /en/projects,
  /en/about; Drive Music /; CalorieFlow's script runs under its nonce policy (its sign-in page has no blur); Dock
  serves the new style.css.

### Thai Weather home page, map LCP and a memory pass (2026-12-07, Claude)

Owner: "thaiweather ทำหน้าแรกมาคั้นไว้เหมือนระบบอื่น ๆได้ไหมแล้วค่อยกดเข้าไปแผนที่ ... ถ้า optimize ได้ทุกระบบอยากทำและ
อยากเน้นเรื่องหน่วยความจำ".
- d7283e2: `/` is a server-rendered home page (the day in six cities, one per region, linking to their province
  pages; what the site does; why 2 km matters); the map moved to `/map`. Shared points and push alerts from before
  (`/?lat=...&lon=...`, which the backend still sends) get a 308 to `/map` with their query, the manifest starts at
  `/map`, and an app installed while the map was at `/` goes on to `/map` (standalone display mode). The home page
  loads none of the map's code: 11 scripts and a 10 MB JS heap against the map's 19 and 30 MB.
- 750685c: the map's largest paint was Glisse's rim, a `background-image` data URL set once the page is idle. As a
  `border-image` it is no LCP candidate: map 81-86 (was 76-82), home 89-90 (§8).
- Memory, `docker stats` in MiB:

  | Service | Before | After | What changed |
  |---|---|---|---|
  | thai-weather-api (Rust + the Python engine worker) | 224.7 + swap | 153.9 at the 15:27 restart, 158-172 in the next 40 min | d58e914: the 88k places as numpy arrays (108 to about 27 MB live, a search 144 to 61 ms, identical JSON for 5,985 queries); `MALLOC_ARENA_MAX=2`, `MALLOC_MMAP_THRESHOLD_=131072`; `malloc_trim` after each run |
  | thai-weather-verify | 206 | 108.1 at restart, 95-97 in the next 40 min | the same image settings; `malloc_trim` after each round |
  | apps-chat | 79.7 | 1.3-1.6 | e03e575: the daily digest fetches the 7-day metrics (4.7 MB of JSON) only while a day lacks one, not every 5 min, and skips the per-container series while parsing |
  | dock-metrics | 118.6 | 68.0 right after the swap (16:01) | 375e388: one shared copy of each series name, bucket trees rebuilt full; on a copy of the live history 66.4 to 26.1 MiB after load, identical `/metrics` |

  First forecast run under the new allocator settings:
  - Run `20261207T1400Z-open-meteo`, the run after the 13Z data (run ids name the first forecast hour).
  - It finished normally at 14:11:09 UTC: the Open-Meteo fetches ended at 14:09:10, then the pipeline took 118.7 s.
  - The API container peaked at 645 MiB during the run.
  - Twelve minutes later it held 330 MiB in `docker stats` (397 in the cgroup, cache included) and 118 MiB of swap:
    - the Python engine worker: 281 MiB RSS, plus 15 swapped out;
    - the Rust server: 6 MiB RSS, plus 57 swapped out.
  - Verify peaked at 637 MiB and settled at 124.
  - So after a run the API sits above the 224.7 MiB from before the change. The next run (about 20:10 UTC) will
    show whether that is the current run's data, which stays, or growth.
  - The next runs (checked 2026-12-08, Dock's 7-day series, hourly): 333 MiB after 14Z, 484 after 20Z, 617 after
    02Z, then 169 at 04Z when the NPM image builds and host upgrades pressed on memory, and 263-265 after that.
    The cgroup's `memory.stat` at 06:57 UTC: anon 104.7 MiB, file 170.8 (active 150.7, mapped 155.7); the engine
    worker 103 MiB anon + 163 MiB file + 44 MiB swap, the Rust server 2 MiB + 59 swap. The climb between runs is
    the page cache of the run files the worker maps, which the kernel gives back under pressure, not a leak in
    the heap. The host reboot at 06:58 UTC reset it; to see whether the worker keeps mapping old runs, count the
    run directories in `/proc/<worker pid>/maps` after a few runs.

  Bun `--smol` on the web runtimes gave nothing and was left out. Possible later work: OG image rendering (about
  64 MiB in each Next web container) and NPM.
- Incident, my own: a throwaway run of the API image without `--no-healthcheck` (11:50) outlived its health check's
  start period and turned unhealthy. The status Worker counts any unhealthy container as the server being down, so
  the owner got a Dock message and a push until it was gone (12:05). The test recipe in §6 now passes
  `--no-healthcheck`; keep such runs short.

### Hero patterns and a speed pass (2026-12-07, Claude)

Owner: the ASCII and circuit hero patterns showed too little of the picture ("ต้องย่อและเพิ่มรายละเอียด?"), and
"ทุกระบบสามารถ optimize ได้ดีกว่านี้ได้อีกไหม". Done:
- Portfolio a96c4fc: ASCII is drawn in the pattern worker too; the worker loads JetBrains Mono from the page's own
  `@font-face` rules (only the faces the ramp needs). Worst frame after the splash at 4x CPU: 183 ms to 33 ms. The
  canvas carries `-webkit-font-smoothing: auto`: the page's `antialiased` reaches only a canvas drawn on the main
  thread, and with it both paths draw the same pixels.
- Portfolio f52a0a0: detail. The tones were the problem, not the cell size: a dark bronze face or a gold painting came
  out as one even texture. Now CLAHE local contrast (`localContrast`, regions of about 200 px), ASCII leaves ink under
  40 blank (no blue haze on the ground) and draws semi-bold glyphs, marks are lifted on the dark ground and deepened on
  paper (`markTone`), and the circuit has 6 px cells (5 on phones) with density ink^0.7. Tuned in a scratch lab page
  (the repo's pattern code bundled with esbuild, the hero pictures rendered with Playwright), not a Next rebuild per try.
- Portfolio 874ed8b (2026-12-18, owner's ask): the light theme drew the picture's darkness as ink, so a night sky came
  out solid while the dark theme left it black. The ink is now the brightness on both themes: on paper the same marks
  are a negative, coloured by the inverted tone (untinted colours keep their hue at that tone). Dark theme pixels are
  unchanged (lab check: identical data URLs); all four patterns leave the dark parts as paper.
- Portfolio 2011839: a pattern worker that fails to start used to leave the art blank for good (Lighthouse caught its
  script 404ing mid-rollout: new HTML, old container). Those canvases now show their fallback; later ones draw here.
- CalorieFlow 904f14c: Anuphan from `next/font/google` (variable; Thai 35 KB + Latin 19 KB preloaded) instead of six
  static TTFs (457 KB, all preloaded, 64% of the landing page's bytes). Same design and weights.
- Whiteboard f35a18e: the landing scene's cursor name tags mix 35% black into their colour (contrast 2.7 and 3.4:1 to
  5.7 and 6.9:1).
- Measured and left as they are: Thai Weather (the two `layers/temp` requests are step N and a prefetch of N+1; a layer's
  `toDataURL` costs 17-27 ms at 4x CPU; the load is MapLibre's own JS, about 1.9 s of long tasks at 4x). CalorieFlow's
  "/" in the visitor's language by rewrite (Lighthouse flags the canonical for en-US browsers; crawlers get Thai, by
  design). Inline CSS stays on Portfolio only: CalorieFlow is opened daily and a cached stylesheet serves it better.
  Whiteboard's six Mali files are three weights x two scripts (Mali has no variable font). Docker's "reclaimable"
  volumes are caches, not forgotten data (§5).
- Lighthouse run while a rollout is under way loads scripts from both deployments (two `dpl` ids): measure after
  `rollout ...: done`.
- Dock's nginx answered every path with the page (200 `text/html`), `/llms.txt` and `/.well-known/ai-catalog.json`
  included (agentic 50). It routes by hash, so a path that is no file is a 404 now.

### Audit of the six apps (2026-12-06, Claude)

Owner: "ช่วยตรวจโครงสร้างปรับ optimizer โค้ดหาบั๊กฟังก์ชันที่ทำงานผิดปกติ" for Portfolio, CalorieFlow, Spent Cost,
Whiteboard, Thai Weather and Dock. Every repo's type check, lint and tests, plus a type-aware bug lint
(no-floating-promises, no-misused-promises, switch-exhaustiveness and others; a temporary config, not committed),
production logs and container health. Fixed:
- Portfolio 9220acb crayon pattern; fd5ed56 hero patterns draw in a Web Worker (OffscreenCanvas), so the random
  opening run no longer stutters (frames over 50 ms in the run: 12-14 to 0).
- CalorieFlow Native fcd97a4: expo-file-system 58 made `File.write` and `copy` asynchronous; the share image was
  read before it was written, and the outbox's kept upload now uses `copySync`. Needs a native rebuild.
- Spent Cost 2730720: `saveEntry` took any `plan_id` (the row policy checks only `user_id`, the foreign key ignores
  it), so an entry could take another user's (plan_id, due_date) slot; the plan must be visible to the user.
  acdd3a4: the reminder section no longer stays on "checking" when the push API rejects.
- Whiteboard 40a9963, b86ace2: live room items go through the same check as an imported file (`lib/item-check.ts`:
  `drawable` defaults what it can and leaves out what cannot be drawn); one malformed item could break a room for
  everyone. Template connectors (no stored ends) made an exported board fail its own import. `nextZ`/`sendToBack`
  skip a z that is not a number. Tested against the local room server with a seeded bad room.
- Thai Weather 4e526c6: `loadStatic` cached a rejected promise, so one failed static fetch left the map without
  colours, relief and PM2.5 until a reload (reproduced on production by aborting requests); now retried and
  forgotten. 4ba8026: a network fault in the radar/cyclone polls or a verify step is one warning line, not a
  traceback (about 60 a week).
- Dock 4ba8026: `<link id="glisse-styles">` stops Glisse injecting a `<style>` the CSP blocks (a console error on
  every load). 4e526c6: vulnerability rows show the severity as text (`SEV_TEXT` was never used); dead `skeleton`.

Checked clean: CalorieFlow Web (100 tests; every API handler checks ownership or membership; the chat listener
reconnects), dock-metrics (fmt, clippy, 38 unit and 5 contract tests, memory regression peak ~86 MiB), weather
backend 345, frontend 106, Spent Cost 213 + reminders 3, WebProfile 47 + worker 44, 31 containers healthy.
Left as they are: Spent Cost `touched()` throws PostgREST's error object (`run()` shows the generic message, by
design); `parseLogs`' `\x1b` regex (strips ANSI colours). apps-autodeploy's two failures were
outside it: 2026-12-01 22:45 SIGTERM from the host reboot, 12-02 19:11 GitHub closing the SSH fetch (the next
run caught up). The ASCII hero pattern still draws on the main
thread (~200 ms on its final paint at 4x CPU throttling).

### SymOS accounts (2026-11-25, Claude)

- The owner asked for SymOS online accounts on the VPS in Rust with the database in a new container (this overrides
  the Bun + Elysia default). Code: `deploy/apps/symos-accounts/` (axum, tokio-postgres, Argon2id). Containers in the
  apps stack: `symos-accounts` (scratch image, read-only, user 1000, `build.sh symos-accounts`) and
  `symos-accounts-db` (the pinned `apps-db:local` Postgres 17.12, volume `symos-accounts-db`), alone on the internal
  network `symos-accounts`; the service is also on `proxy`. Secrets: `/opt/apps/env/symos-accounts{,-db}.env`
  (generated on the VPS, never printed). Nightly dump: `db/backup.sh` (`symos-accounts-DATE.dump`).
- API (JSON): `POST /v1/accounts` sign-up, `POST|DELETE /v1/sessions` sign-in/out, `GET|DELETE /v1/account`,
  `PUT /v1/account/password` (old password + every device's escrow wrapped again; other sessions end),
  `PUT|GET|DELETE /v1/devices/{id}` (a device's recovery key, wrapped on the device with a key from the account
  password: the server never sees the key). Tokens: 32 random bytes, SHA-256 stored, 180 days. Limits in memory:
  sign-up 5/h per visitor, sign-in 30/15 min per visitor and 10/15 min per address. No e-mail is ever sent.
- Since 2027-01-01 a device sends `proof`, a value derived from the password, instead of the password (which opens the
  escrows). Accounts from before (`scheme` 1) are asked to move at their next sign-in: 409 `{"error":"move","salt"}`,
  answered with `moves` next to the proof. `password` is still taken from SymOS 0.1, and its proof derived here. The
  derivation stands twice, here and in SymOS's `system/symos-account`, with the same test values: change both or none.
- `accounts.chakkritton.com`: proxied A record (created by the owner 2026-11-25) → NPM host (npm-hosts.py).

### SymOS update feed (2026-11-25, Claude)

- The owner approved a SymOS update server on the VPS (2026-11-25): `updates.chakkritton.com` (one proxied A
  record, like the other app hosts) → NPM (`npm-hosts.py`, the Origin CA cert) → `symos-updates` in the apps
  stack: the pinned Dock nginx as user 101, read-only, GET/HEAD only, serving `/opt/symos-updates/symos/` on
  the host (`latest.json`, `latest.json.sig`, `symos-VERSION.img`; everything else is 404).
- Nothing secret is on the VPS: each manifest is signed on the owner's Mac with a key kept only in its
  Keychain ("SymOS update signing key"); SymOS verifies the signature and the image's SHA-256 before using
  anything. Publishing is `scripts/publish-update.sh` in the (private) SymOS repo.

### Workers AI retired Qwen 3 30B (2026-11-20, Claude)
- Cloudflare decommissioned a list of models on 2026-11-20 (e-mail "Model Decommissioning", changelog
  `2026-11-05-planned-model-deprecations`); `@cf/qwen/qwen3-30b-a3b-fp8` answers 404 since then. From 08:00 the status
  page showed "Scrolly AI" and "โค้ช AI ของ CalorieFlow" down: Scrolly's answers and CalorieFlow's coach chat used it,
  and Dock's chat had it as the fallback.
- Fixed and deployed 10:51: Scrolly (WebProfile worker, mr-worldwide) and CalorieFlow's coach (calorieflow-ai) run
  Gemma 4 26B A4B with thinking off (`reasoning_effort: none`, `enable_thinking: false`); Scrolly's stream reader takes
  OpenAI-style deltas as well as `response` (Gemma streams deltas); Dock's fallback (dock-ai) is DeepSeek V4.1 Flash
  (tools, `reasoning_effort: none`). A live Scrolly question streamed in 2 s.
- Model IDs live in WebProfile `worker/src/health.ts`, CalorieFlowWeb `worker/src/index.ts` and `api/src/ai.rs`
  (ESTIMATE_MODEL), and here `deploy/dock-ai-worker/lib.ts`. When Cloudflare announces retirements, grep every repo for
  the listed IDs. CalorieFlow's API still appends Qwen's `/no_think` to a few prompts: harmless for Gemma (menu
  estimates have sent it since 2026-11-05); drop it at the next API deploy.

### Whiteboard without AI, Whiteboard and Spent/Cost redesigns, krathong and paper rolls (2026-11-19, Claude)

- **Whiteboard** (3aafa04): Mr. Worldwide is gone (guide, panel, strings, tidy and flowchart layout, checks,
  llms.txt). New chrome in the common whiteboard layout: logo menu (files, save a copy, zoom, theme, language,
  layers, home), title with undo/redo and a layer count top left; who is here and a Share card top right; grouped
  tool dock with a hand tool and tooltips; zoom bottom right from lg, mini map from xl. Touch: two-finger pinch
  moves and zooms, and a pinch that starts on a note just placed takes it back. Phones: the dock fits 360 px (spare
  tools and the shapes under "more"). Checked on `next dev` with no room server (nothing reached the live rooms).
- **Whiteboard mini map** (9dea039, the owner's ask: draggable): drag the window frame to pan, press elsewhere on
  the map to jump there; the map's frame is held during a drag (it fits the window too, so it would rescale under
  the pointer) and the view's centre stays over the items' box. Check script idea: drive it on `next dev` and read
  the camera from `.board-paper`'s background-position.
- **Portfolio Worker** (536d2e6, deployed with wrangler 4.144.0): `/api/assistant/board` and the Whiteboard origin
  removed; Scrolly's `/api/assistant` unchanged (health 200, preflight 204; board 404, Whiteboard origin 403).
- **Spent/Cost** (203078c, 593e964): the ledger look is replaced by a modern money app (grey page, rounded cards,
  gradient debt card, rounded charts, iOS-style switches and sheets, round PIN keys); one typeface, JetBrains Mono
  dropped. New icon (gradient with a white baht sign) and launch screens, rendered by a Playwright script. It had
  no AI. Checked on made-up data with the data layer stubbed locally (never committed): all pages, both themes.
  The installed app keeps its old home-screen icon until it is added again.
- **Portfolio**: Loy Krathong ornament is the owner's pick "D", folds fanned like a lotus (ad203d7); the chat's paper
  rolls are cylinders with a spiral end, shading, grain and a cast shadow (a1d95b4).
- **Portfolio header** (fa89b72, the owner's asks: Thai Weather's glass on the navbar only, visible bending, more room
  above it, full width at the top): at the top of the page the old header (paper 90% over a blur, hairline); once
  scrolled past 8 px it shrinks (350 ms) into a capsule 12 px below the edge, `min(100% - 24px, 76rem)` x 52 px, and
  Glisse 0.4.3 takes over only after the shrink (`data-floating`, then `data-settled`, site-header.tsx). Glisse keeps a
  lens per size it fits and never frees one, so it must not fit mid-animation; the shrink runs on the bar's own CSS
  glass (`::before`). The 12 px is `top` on the relative bar, not a margin (a margin collapses through the sticky
  header and the capsule sat on the edge). Over the hero picture the capsule goes dark (35% black) with white labels
  (HeroArt sets `html[data-art-under]`); links measured 5:1+ over the art. Checked in Chromium: both states, phone
  and desktop, both themes, one lens after repeated toggles, 60 fps while scrolling.
  Follow-ups the same day (the owner: "no bending at the edge", "no edge in light mode", "frosted is fine where it
  cannot bend"): 02eb0eb - Glisse's blur 12 -> 3 px as Thai Weather's tab bar (at 12 px the page under the rim was a
  smear and the bend could not be seen), lens bezel 20 / thickness 34 / refraction 1.5, light tint 18 -> 24%; every
  engine but Chromium (`data-no-bend`, set from the user agent as Glisse itself decides) gets frosted glass instead
  (20 px blur, paper 55%, `--header-frost`); solid where blur is missing or reduced transparency is asked for.
  93fb007 - the capsule's edge (`--bar-edge`) is a ring in `--line` (#d6d7e4, the site's 1px rule) plus a soft
  shadow; a faint white ring over the picture, a 12% white ring in dark mode. Live check: the ring is there.
- **Portfolio phone menu** (38758cd, the owner's iPhone): the language list floated under its button and the menu's
  rounded clip cut it off. In the menu it now opens in the flow (the menu grows), and the menu is capped at the
  screen and scrolls inside itself. Live check: all three languages tappable, switching to Thai works. (`next dev`
  loops on `/` locally; the live root answers 200.)
- **Portfolio home backdrop** (54a2fe4, the owner's ask): studio Home tab, Backdrop card - the Artwork tile (the
  collection as before) or one of the owner's uploaded pictures (one tap, live at once), Upload (through
  /api/upload, adds without changing the page), delete on a second tap (the picture in use puts the artwork back;
  the file goes once nothing references it), a switch to tint the picture blue or keep its colours. One Setting row
  `home.backdrop` (lib/hero-backdrop.ts with tests; writes read the row strictly so a failed read never wipes the
  list; up to 24 pictures, our own uploads only). The page renders the chosen picture on the server (optimiser at
  screen width, fetched first), no timelapse or caption; Hide backdrop unchanged. `pruneOrphanedMedia` counts every
  Setting row as a reference now. Checked locally with a stand-in for the session and the row (a scratchpad patch,
  never committed); no picture is set on the live site yet, so it still shows the artwork.
- **Portfolio logo ornaments** (e06a009, the owner's ask after krathong D): Christmas hat, Valentine heart, Songkran
  blossom with a water drop, New Year gem-cut sparkle, Halloween bat across a full moon - each with the krathong's
  dark outline in both themes, shading, highlights and a soft glow; gradient ids from useId. Preview any of them
  with `?festival=<id>`.
- **Portfolio hero art** (fa89b72, the owner's ask): the picture and the black hole drift up to 2.5% toward the mouse
  with a lag (scale 1.06 hides the edges); mouse and trackpad only, still for reduced motion, idle off screen.
- **Portfolio Programs icons** (dc5af1e): `/apps/*` is cached for a month under its name and the paths live in the
  Program table, so local icons load as `?v=ICONS_REV` (lib/programs.ts); bump it when an icon file changes. The
  Spent/Cost icon was replaced with the redesigned one.
- **Spent/Cost settings and calendar** (6d6c658, the owner's asks): settings is a list as in CalorieFlow (account
  card, Security / Notifications / Install as app rows that open their own pages with a back link, the status page as
  a link out, sign-out at the foot; each row shows its current state, the notifications row for this device). The
  calendar day sits in the middle of its square; the paid/due/overdue marks hang under it out of the flow.
- **Glass edges that follow the backdrop** (the owner's ask, after the portfolio's capsule): CalorieFlow 43aee1f,
  Drive Music ccfc44f, Thai Weather and Dock 0162297. Then **bars that turn with the backdrop** (white icons on dark
  glass over a dark card or cover): CalorieFlow a2035de and 0f5e18a, Drive Music f65ac2e; the switch fades over
  0.3 s (CalorieFlow d11f0ed, Drive Music 478674c), except on a new page, where it switches at once, and CalorieFlow's
  tapped tab is the chosen one at once (CalorieFlow 9c20308, Drive Music 019337a). How and where: "Glass across the
  apps".
- **CalorieFlow app: the water card's amount field empties after adding** (the owner's iPhone kept the number):
  native 1cd5995 gives the field a new `key` after each typed amount; why, in the native repo's HANDOFF.
- **Dock's chat answers with an LLM** (the owner's ask: "connect it to the Cloudflare Worker's LLM"). The chat
  service already spoke to any OpenAI-compatible server, so no Rust change: Worker `dock-ai`
  (`deploy/dock-ai-worker/`, its own secret and rate limit, 20/min, namespace 1003) answers POST
  `/ai/v1/chat/completions` with Workers AI. Gemma 4 26B by default, Qwen 3 30B when it fails or takes over 25 s;
  thinking off. It folds the system messages into one and drops leading answers (Gemma's template wants turns that
  alternate, and the chat sends its last 12 messages as they are), leaves out the chat's own "no LLM" and "cannot
  answer" replies with their questions, asks for plain text and strips Markdown marks and emoji (Dock shows text
  as is), and returns Thai errors (the chat shows "ตอบไม่ได้ตอนนี้: …"). Tried with made-up data on 2026-11-19:
  Gemma 2-6 s, ~12 neurons a question; Qwen 1-2 s, terser; both said when the data was not enough. Tests must not
  post to the chat: call the Worker directly, or check chat.env's values from the VPS with an empty `messages`
  (400 "messages ต้องมี…" = URL, key and model are right, no model runs).
- **Dock's chat model sees the security page item by item** (the owner's next ask: "IP and time"). `reply()` in
  `runtime/src/chat.rs` adds, under the month's report, the time now and `security_context()` of dock-metrics'
  `/security` (internal, no auth): the latest 15 SSH and 15 panel sign-ins with time, IP, network and key or browser
  (new networks marked; panel user names left out, and any word with an e-mail address becomes "(อีเมล)", since NPM
  signs in with one), failed sign-ins over 24 h with the top IPs, and up to 30 events of the last 14 days, newest
  first, in Bangkok time ("19 พ.ย. 2569 17:08"). When dock-metrics cannot be read the model is told so. Only the LLM
  path changed (the chat contract test runs without an LLM); a Rust unit test covers the text.
- **Dock's chat: every message goes to the model, which can call tools, skills and MCP servers** (the owner's ask,
  2026-11-20: "remove the command words; can it use skills, tools, MCP"). The ช่วย / สรุป / เดือนก่อน commands and
  their chips are gone; without an LLM every message gets a note on how to set one up. `reply()` (runtime/src/chat.rs)
  is an agent loop: up to 4 rounds of up to 4 tool calls, 50 s in all (the proxies wait 60 s), the last round with
  `tool_choice: "none"`; results clipped to 6000 characters, and the prompt says they are data, not instructions.
  Built-in tools (runtime/src/chat_tools.rs, read-only, Thai text): server_status (1h/24h/7d), containers (the
  containers.tsv snapshot, which now has a short-id column, joined with dock-metrics' per-container CPU and memory),
  services (status page), web_traffic (days, host), security (further back, one IP), attacks, backups, month_report.
  Skills: Markdown files with `name`/`description` front matter in `deploy/apps/chat-skills/` (mounted at /skills, so
  a pull updates them; listed in the prompt, read with `use_skill`): security-review, site-down, monthly-summary,
  resource-check. MCP (runtime/src/chat_mcp.rs): streamable HTTP, JSON or event-stream answers, session ids, tools
  offered as `mcp_<name>_<tool>` (24 at most, listed every 10 min) and named in the prompt too (without that Gemma
  answered from memory). Answers carry `data.tools`; Dock shows them under the answer. `GET /chat/report?month=` gives
  a month's report card (the contract test uses it). Worker dock-ai passes tools and tool messages through, sends no
  tools for `tool_choice: "none"`, and allows 60 requests a minute; its helpers moved to `lib.ts` (workerd refused a
  Worker module that exports values other than handlers). Fixed on the way: the chat could not read dock-metrics'
  gzipped /metrics (its reqwest has no gzip), so the daily digests were never written after the Rust port and the
  month-end report was skipped; flate2 unpacks it now, and the first run fills the 6 days before the deploy from
  dock-metrics' 7-day history. Checked locally with the
  real models (`wrangler dev` of the Worker, made-up data, a one-tool MCP fake): 1-11 s a question, parallel calls,
  skills and the MCP tool used. The model repeats what it said earlier in the chat, so a wrong answer can come back
  until the chat is cleared. Deployed 2026-11-20 (`abbbce5`): every service on the new image, and November's report
  already has its CPU line from the backfilled digests.
- **Scrolly is the site's blue square** (WebProfile `a04c444`, the owner: "the parchment scroll does not fit the
  redesign"). `pixel-guide.tsx`: a brand-blue square with a face of white pixels in the bottom-right corner (52 px,
  60 px from 640 px wide), acting the chat out with CSS keyed off `data-act` (scanning eyes and a scan line while it
  waits, a level-meter mouth while it streams, smiling eyes with cards, a blink at rest), a mono "Ask Scrolly" label
  on hover. The chat's `variant="console"` uses the site's tokens in both themes (full screen on phones, as before).
  The `mr-worldwide` Worker's persona now says "a little blue square with a pixel face" (deployed). Checked locally
  with a made-up index and a mocked stream; the globe (`SHOW_GLOBE`) still has the amber terminal.

### UI audit: Dock, Thai Weather, CalorieFlow web and app (2026-11-18, Claude)

- **How it was checked**: Playwright on every page (iPhone 15 WebKit and desktop 1440 Chromium, light and dark) with
  axe, plus pictures; CalorieFlow on a throwaway local stack (Postgres, the API, `next dev`, Metro) with made-up
  users, nothing sent to Dock chat or push; the native app in the iPhone 18 Pro simulator through deep links. The
  eight CalorieFlow skins each had their own contrast pass (set `data-skin`, wait ~800 ms for transitions).
- **Dock** (8e59226): sign-in form no longer redrawn by the old view's timer, start retry, the chat end follows the
  composer, readable faint/warn/red text, whole sub lines, tables that fit a phone.
- **Thai Weather** (150726f, cd8e29d): chart end labels no longer overlap and sit on a surface halo, no "-0.0°",
  readable coarse-model text, the whole alert criteria table, scroll hints and keyboard access on tables, the copy
  button clear of the code, targets of 24 px or more.
- **CalorieFlow web** (2348107, 0f10f75, a21d727): chat rooms open at, and stay on, the newest message in Safari
  (its scroll anchoring moved the page first); muted text and accent text tokens (`--red-fg` and the rest) at
  4.5:1 on every skin; `--red-fill` under white text (badges, delete buttons); BMI chips with an ink per band; food
  and Christmas put readable text on their accent; the fast card's tabs beside the ring when there is room; 24 px
  targets; accessible names; the public pages (language button name, an h1 on the 404).
- **CalorieFlow app** (126c414, d1e8337): `scripts/sync-web.mjs` now follows the cascade for a skin's dark colours
  (seven skins had light values at night, the water gradient among them); the web's text shades are worked out in
  `src/lib/color.ts`, and `Txt tone="red"`/`"orange"` use them; the stats title is no longer cut (Thai marks were
  counted as width); no Reanimated, Worklets or DateTimePicker warnings. Metro misses edits on the SSD: restart it
  with `--clear`.
- **Left as designed**: the glass composer's transparency (where it blurs; solid where it cannot, see "Solid glass"
  under Glass across the apps), faded future days in the calendars, the map search placeholder over the map's glass. The Christmas skin only applies 1 Dec - 6 Jan (checked by forcing `data-skin`).
- **Not tested**: the real iPhone (not connected), Web Push, calls, Google sign-in, the camera.

### nginx HTTP/2 RCE (2026-11-19, Claude)

- CVE-2026-123633 (HTTP/2 use-after-free, mainly with proxy_pass; nginx 1.19.7-1.31.8) and CVE-2026-123007 (HTTP/2
  flow-control memory corruption, even for static files; 1.9.5-1.31.8), disclosed 2026-11-18 by Wiz, Xint and others:
  unauthenticated remote code execution wherever HTTP/2 is on. Fixed in nginx 1.30.7 / 1.31.9, which also fix a
  resolver use-after-free, an HTTP/3 one, a TLS 1.3 request-body loop and a mail proxy one.
- **NPM** runs OpenResty 1.31.1.1 (nginx 1.31.1) and had `http2 on` on 10 hosts. No fixed build yet (OpenResty's
  newest is 1.31.8.1, NPM's 2.17.0 predates the disclosure), so HTTP/2 is **off** on every host since 2026-11-19
  00:01 (owner's go): the generated configs (`http2 on;` -> `off`, `nginx -t`, reload, no restart) and the listen
  template, first in the running container, then in the image (`deploy/npm/Dockerfile`; full rebuild, swapped at
  00:25 after a candidate on copied volumes answered all ten hostnames like the live proxy). Hosts that had it:
  `/root/npm-http2-on-20261119-0001.txt`. Visitors still get HTTP/2 and 3 from Cloudflare; Cloudflare reaches the
  origin over HTTP/1.1 (checked: every site 200). Exposure before the change was only through Cloudflare: the
  DOCKER-USER lock drops 80/443 from anything else, and the VPS has no global IPv6.
- **To undo once fixed**: rebuild NPM on a release whose OpenResty carries nginx 1.30.7/1.31.9 or later (drop the
  Dockerfile's sed), then in the container `sed -i 's/http2 off;/http2 on;/'` the files in that list, `nginx -t`,
  `nginx -s reload`.
- **Dock** moved from nginx 1.30.6 to 1.30.7 (it never had HTTP/2, so the two RCEs did not reach it).
- **Undone 2026-12-03** (owner: "ทำ Nginx Proxy Manager"; 987a857): NPM on jc21 **2.17.1** (2026-11-19), whose
  OpenResty 1.31.8.1 carries backports of both CVE fixes (NginxProxyManager/docker-nginx-full 38654e07). The
  template sed is gone and the ten listed hosts are `http2 on` again (curl over 127.0.0.1: h2 on all ten, same
  status codes as before). 2.17.1 runs Node 26.13.1 and migrates NPM's database (`user_permission_meta`), so the
  2.16.0 image is not a drop-in rollback; its volume tarball was deleted 2026-12-17, so there is no way back to 2.16. The candidate on copied volumes matched all 13 hosts and the admin API first.
- The origin lock (`deploy/hardening/cf-origin-lock.sh`) is IPv4 only, while docker-proxy also listens on `[::]:80`
  and `[::]:443`. Harmless without a global IPv6 address; if the VPS ever gets one, add the same rules to ip6tables.

### Container check and hardening (2026-11-12, Claude)

- **Checked, sound**: SSH is key-only (fail2ban on, 22 rate-limited); ufw denies all but 22/80/443 and TURN; the
  origin does not answer 443 from outside Cloudflare; NPM's admin listens on 127.0.0.1 only; env files are 600
  root; no security updates pending (17 ordinary ones: Docker Engine, containerd, kernel meta packages); nightly
  backups ran; every site sends HSTS, nosniff and a frame policy.
- **Changed**: `dock` drops all capabilities but CHOWN, SETGID, SETUID, NET_BIND_SERVICE (what nginx's root
  master needs) with no-new-privileges; the weather `web` drops all with no-new-privileges (rolled out, healthy).
  The set was tried on a throwaway nginx first.
- **Left as it is, on purpose**: the weather `api` and `verify` still run on Docker's default capability set.
  Do not add `cap_drop`/`security_opt` to them in passing: a changed definition recreates the api on the next
  `docker compose up`, and it runs a forecast on startup (THWX_RUN_ON_STARTUP). Bundle it with a planned restart.
- **Cloudflare Access** (2026-11-13): Zero Trust org "Admin" (calm-wind-3dfb.cloudflareaccess.com), login by
  e-mailed one-time PIN, reusable policy "Owner only" (the owner's address), apps "NPM admin" and "Portainer" on
  nginx./portainer.chakkritton.com, 24 h sessions; their own passwords still follow. Nothing automated calls these
  hosts. Dock (docker.) stays outside Access. Undo: delete the two apps in Zero Trust > Access > Applications.
- **Open, the owner's call**: No container has a memory limit. CalorieFlow and Drive Music
  enforce a nonce CSP since 2026-11-13 (src/proxy.ts + src/lib/csp.ts in each repo): `script-src 'self'
  'nonce-…' 'strict-dynamic'`, `style-src 'unsafe-inline'`, img https:, frame-ancestors/object none. CalorieFlow:
  connect-src 'self' only, frame-src https: (chat link viewer), no form-action (calorieflow:// sign-in redirect).
  Drive Music: connect-src *.googleapis.com, *.googleusercontent.com and the PartyKit host (build-time env);
  every page is now dynamic, HTML sent `no-cache` so sw.js still caches the offline shell. A new external
  origin in either app needs adding to its csp.ts. Playwright WebKit crashes opening a second tab while sw.js
  is active: test with one tab.
- **Host packages** (2026-11-13): glibc 2.39-0ubuntu8.12, snapd, distro-info installed with needrestart in
  list mode; host services restarted, docker/containerd too (06:44Z, ~1m45s for all 28 containers; all came
  back healthy, no forecast run: the api's startup waits until the latest run is due, scheduler.first_wait_s).
  The health endpoint's `refresher.last_success` is empty after an api restart: judge run age by `run`.
- **Spent/Cost tokens** (2026-11-13): dbgw accepts tokens signed with `DBGW_APP_JWT_SECRET` (iss `expenses`) and
  re-signs them for PostgREST, so expenses.env's `DATA_JWT_SECRET` can differ from `PGRST_JWT_SECRET`. Its
  `/site/health` checks only the database (Supabase Auth is no longer probed).

### Dock PostgreSQL manager (2026-10-29, Codex)

- Dock → More → Database browses the four Postgres databases and their table metadata.
  It supports paging, search, sorting, confirmed row insert/edit/delete, an edit history,
  and a link to the existing encrypted server backup. Table counts are estimates.
- SQL is a deliberately limited, parsed subset: SELECT * with optional ORDER BY/LIMIT,
  plus single-row INSERT, UPDATE and DELETE with literal values and complete primary
  keys. It is translated to the same guarded operations; arbitrary SQL never reaches
  PostgreSQL. Writes require a one-use enablement and confirmation.
- `deploy/apps/database/policy.json` explicitly lists reviewed columns. New columns,
  unknown types, JSON/binary and credential-related fields are hidden until reviewed;
  the UI cannot search, sort or write hidden columns. Postgres table locks protect the
  schema check and row versions include relation/table OIDs and xmin. The durable
  audit volume records attempts, changed column names and outcomes, but no values.
- Internal service `apps-database` joins only the two internal networks
  `dock-database` (Dock ↔ manager) and `database-postgres` (manager ↔ apps-db).
  Dock uses its existing Portainer authentication and does not forward its bearer
  token to the manager. No additional public port or Cloudflare setting is needed.
- Provision/rotation: `sh deploy/apps/database/setup.sh` generates a mode-0600
  `database.env` containing only POSTGRES_PASSWORD from the existing db.env; rerun
  and recreate the database manager when the password changes. The restore script
  regenerates it and creates the two networks. See `deploy/apps/database/README.md`
  for test and deployment details. `tests/database_contract.py` uses isolated Docker
  fixtures and never connects to the real databases or sends notifications.

### CalorieFlow chat (2026-10-29, Claude)
Owner: the Coach tab becomes a chat list (AI coach pinned first), friends by QR code or link (scan, or pick a
QR picture from the album), group chats, photos and videos.
- Schema migration 8 (`friends`, `chats`, `chat_members`, `messages`, `chat_media`, `chat_presence`,
  `users.friend_code`, `users.notify_chat`). Photos and videos live **in the `calorieflow` database**
  (`chat_media.data`, storage external, served by byte range) so no new volume was needed; this makes the DB
  and its nightly dump grow with use. Limits: photo 10 MB (resized to 2048 px in the browser), video 60 MB,
  600 MB per person per day, groups of 50.
- Live updates: Postgres `LISTEN/NOTIFY` on `cf_chat` → SSE `/api/chat/stream` (25 s heartbeat; presence row,
  so no push while the app is open). Friend links are `/f/<code>`.
- NPM `client_max_body_size` for the host raised 10m → 70m (`deploy/apps/npm-hosts.py`).
- **Encrypted at rest** (2026-10-29, schema 23, `api/src/vault.rs`): message text and notes, notes, story captions
  and all chat/story files are AES-256-GCM sealed under `DATA_KEY` (32 bytes, base64) in
  `/opt/apps/env/calorieflow-api.env`; copy in the Mac Keychain as "calorieflow DATA_KEY" (account `calorieflow`).
  **Losing the key loses every chat**, and the nightly dumps are useless without it; never rotate it by hand
  (there is no re-encrypt tool yet). Rows have `enc`; every row is sealed (the backlog sealer was retired 2026-10-30
  with 0 unsealed rows left).


### CalorieFlow calls and TURN (2026-10-29, Claude)

- Voice/video calls are WebRTC peer to peer (CalorieFlow schema 12: `calls`, `call_signals`; `api/src/calls.rs`,
  `src/components/chat/call.tsx`). The API signs 12-hour TURN credentials with `TURN_SECRET` (in
  `/opt/apps/env/calorieflow-api.env`, with `TURN_URLS`); without them it falls back to a public STUN server.
- TURN is the `turn` service in `deploy/apps` (`apps-turn:local`: coturn 4.18.0-alpine by digest plus `apk upgrade`,
  `turn/Dockerfile`, `build.sh turn`; host network, UDP relays only,
  private/loopback peers denied, quotas, ~4 Mbit/s per session). Provision once on the VPS, then restart CalorieFlow:
  `cd /opt/thai-weather/deploy/apps && sudo sh turn/setup.sh && ./build.sh turn && docker compose up -d turn && ../rollout.sh calorieflow-api`.
  setup.sh opens ufw 3478/udp, 3478/tcp and 49160-49250/udp; the config with the secret is `/opt/apps/env/turnserver.conf`
  (0400, uid 65534). Owner approved opening these ports on 2026-10-29.
- GIF search uses GIPHY (Tenor's API closed 2026-06-30) and stays hidden until `GIPHY_KEY` is in
  `/opt/apps/env/calorieflow-api.env` (then `../rollout.sh calorieflow-api`). The key never reaches the browser.

### CalorieFlow on the VPS (2026-10-25, Claude)
Owner: bring the CalorieFlow web app over with a new layout (reference images), accounts with data on the
server, an LLM coach like Scrolly (daily analysis + notifications), Web Push, Apple Health if possible.
- Repo **CalorieFlowWeb** rewritten (Vite + IndexedDB → Next 16.4.1 on Bun) and made **private**; deploy key
  `/root/.ssh/github-deploy/calorieflow`; in `autodeploy.sh`, `build.sh`, rollout like the other Next apps.
  The iOS app repo CalorieFlowIOS is untouched. The `.wgd` export/import of the old version was removed
  2026-10-30 (owner's request).
- Sign-in: passkeys (ES256, discoverable, user verification required; `api/src/webauthn.rs` since 2026-10-30),
  Google (`api/src/signin.rs`), DB sessions (cookie `cf_session`).
- **Rust API** (2026-10-29): `api/` in the same repo, service `calorieflow-api` (Axum + tokio-postgres, scratch
  image, health check `/calorieflow-api --healthcheck`). Since 2026-10-30 it owns **all of `/api/`** on
  calorieflow.chakkritton.com through NPM (`npm-hosts.py`: unbuffered for the chat's SSE stream, 70m bodies,
  X-Real-IP set there because the API rate-limits by it); the Next app has no database and reads through the API
  (`src/lib/api.ts`: `api()` for `/api/v1`, `legacy()` for the older `/api` paths) and `http://apps-calorieflow-api:8080` inside the apps network. Bearer tokens are rows in the
  web's `sessions` table: the web passes its `cf_session` token, the native app (repo CalorieFlow-Native) gets
  `cfa_…` tokens by `/app/connect` (PKCE, one-time `app_codes`). `autodeploy.sh` builds and rolls it out before
  the web app whenever `api/` changed. Env `/opt/apps/env/calorieflow-api.env` (see §4; never print). Its
  scheduler (reminders, the 20:30 daily insight, story expiry) runs in-process (`api/src/jobs.rs`). Status checks
  `calorieflow` (the sign-in page) and `calorieflowapi` (`/api/health`: database + scheduler heartbeat).
- Data: database `calorieflow` (role `calorieflow`, created by `db/init.sh` on fresh clusters when
  `CALORIEFLOW_PASSWORD` is in db.env); the API migrates the schema on start (`api/src/schema.rs`,
  advisory lock). Nightly dump + backup bundle include it.
- AI: Worker `calorieflow-ai` (Workers AI qwen3-30b, route `calorieflow.chakkritton.com/ai/*`, rate limit
  namespace 1002), deploy `cd worker && npx -y wrangler@4.144.0 deploy`. Workers AI streams number tokens as
  JSON numbers (`"response":9`) — read `choices[0].delta.content` first (fixed in `src/lib/sse.ts`).
- Scheduler in-process (`src/lib/scheduler.ts`): 13:00 meal / 15:00 water reminders, 20:30–21:59 daily
  analysis + push; each job is claimed in the `usage` table so the two containers of a rollout never push twice.
  `/api/health` is ok only with the DB answering and the scheduler heartbeat < 5 min.
- Apple Health: no web API exists (Google Fit's API is shut, Health Connect is Android-only), so an iOS
  Shortcut posts the day's totals to `/api/health-sync` with a personal `cfh_` token (Settings → Apple Health).
- Status page group CalorieFlow (app + hourly AI check), Dock group, analytics host, NPM host
  (`client_max_body_size 10m` for imports), portfolio home apps list (no blog/project page, owner's request).
- CVE: `npm audit` 0, Trivy image scan 0 findings (2026-10-25).

### CalorieFlow round 2 (2026-10-25 evening, Claude)
Owner: sub-pages in settings, profile pictures, Health/stress page with heartbeat and dreamy sleep animations,
photo calorie estimates, theme (system/light/dark), the portfolio's three languages, custom skins that change the
bottom-nav icons (cartoon, coloured pencil, pixel, then Halloween), an optional PIN lock in the skin, carbs worked
out from the other macros, SEO files, Google sign-in.
- i18n: `src/lib/i18n` (th source + en + ja, a test checks keys and placeholders). Users have locale/theme/skin;
  signed-out pages use cookies `cf_lang`/`cf_theme`. Landing pages `/` (signed out, rewritten by `src/proxy.ts`
  to the visitor's language), `/en`, `/ja`; `/th` redirects to `/`. robots, sitemap (hreflang), llms.txt,
  llms-full.txt, feed.xml from `src/lib/landing.ts` and `src/lib/changelog.ts` (add an entry per release).
  IndexNow key file is `public/<key>.txt` (public by design).
- Worker: new `/ai/vision` (Llama 4 Scout, OpenAI-style `image_url` data URL, ≤1.4 MB); 25 photos/user/day.
- PIN: scrypt hash on users, sessions.away_at/locked; `/api/lock` beacons; 10 wrong PINs a day sign the device out.
  "Use passkey" on the PIN screen runs `/api/auth/unlock-options` → `unlock` (a passkey of that account only).
- Skins: classic, cartoon, pencil, pixel, comic, nightcat, halloween, christmas (`SKINS` + the `users_skin_check`
  migration + glyphs in `skin-icons.tsx` + tokens in `globals.css`). Halloween is offered on the home page
  15 Oct–1 Nov, Christmas 1 Dec–6 Jan. Night cat answers the owner's wish for LINE's Peanuts theme: Snoopy is
  licensed, so the cat is our own character in that line style — keep it that way.
- Google: code flow + PKCE (`src/lib/google.ts`), hidden without GOOGLE_CLIENT_ID/SECRET. gcloud cannot create
  OAuth web clients; the owner made one in the console (project `calorieflow-bb756`), redirect URI
  `https://calorieflow.chakkritton.com/api/auth/google/callback`. While the consent screen is in "Testing", only
  its test users can sign in.
- Health Shortcut on the owner's devices is named "ส่งข้อมูลไป CalorieFlow"; the public one imports as
  "CalorieFlow-Health". The "Sync now" button uses the name saved per device (Settings → Apple Health).

### Security fixes from the first image scan (2026-10-25, Claude)
Owner: update Next to 16.4.1 and fix everything the scan found. These are owner-approved exceptions to the
14-day rule (versions released 2026-10-14 … 10-21); everything is still pinned exactly.
- **Next 16.4.1** (GHSA-2464-fhr4-w9xw image-optimizer RCE, GHSA-673q-mjm6-r5xr `use cache` RCE) in the weather
  web and all four app repos (+ `eslint-config-next` 16.4.1, sharp 0.35.5 where it is a direct dependency).
- Next runtimes (`deploy/apps/next.Dockerfile`, `frontend/Dockerfile`): `oven/bun:1.4.2-alpine` pinned by digest and
  `apk upgrade` at build (Alpine stable takes only security/bug fixes: OpenSSL 3.5.8, zlib, musl).
- Dock `nginx-slim:local` (deploy/nginx, 1.30.8 since 2026-12-03; 1.30.7 from 2026-11-19, see "nginx HTTP/2 RCE"); Portainer current `lts` digest (2.45.3).
- Postgres: `deploy/apps/db/Dockerfile` replaces the entrypoint's gosu (Go 1.24.6, ~60 stdlib CVEs) with Alpine's
  su-exec; same postgres 17.11 data, no migration. The old binary is deleted and the wrapper lives in
  `/usr/local/sbin`: Trivy kept reporting it when a later layer only overwrote or symlinked the same path.
- NPM (`deploy/npm/Dockerfile`, still jc21 2.16.0 = latest upstream): Debian security updates (nodejs held), npm
  CLI and node-gyp removed, eight API packages replaced by their published tarballs (`patch-node-modules.mjs`
  checks every dependency range both ways; only get-uri → basic-ftp 6 is outside its range, ftp:// PAC only),
  certbot's venv: certifi, cryptography 50.0.2 + pyOpenSSL 26.4.0, filelock, setuptools. Drop these once jc21
  ships them. A candidate on copied volumes served every site and its API/login before the swap.
- Weather API: Pillow 13.0.0, certifi 2026.10.19, pip 26.2.1, Debian updates; 292 backend tests passed in the
  image. Restarted with the refresher idle and the run 2.8 h old: same run `20261024T1500Z`, no forecast fetched.
  `verify` was recreated only because its image record had been deleted.
- Backup: musl/musl-utils 1.2.5-r13, zlib 1.3.2-r1. All Rust services recreated on the current `apps-rust`.
- Build cache had grown to 36 GB (VPS disk 82 %, 2026-10-25): `docker builder prune -f --keep-storage` pruned only
  dangling cache, and Docker 29 made keep-storage a floor. `autodeploy.sh` now runs `-af --max-used-space 3gb`.
  The "unused" images Dock lists (rust/trivy as `<none>`, jc21 NPM, node, postgres, python) are build or scan
  bases pinned by digest — keep them.
- `autodeploy.sh` no longer runs `docker image prune`: under the containerd image store it deleted images that
  containers still ran (that is why nine services showed "image เดิมถูกลบไปแล้ว"). It removes only dangling
  images no container uses.
- Rescan afterwards: 13 of 14 images have **no fixable findings** (was 312 fixable, 23 critical, in 10 images).
  Left: Portainer 2.45.3 (newest LTS) bundles containerd 2.2.5, docker/cli 28.5.1, buildkit 0.25.1, go-archive
  0.1.0 with 5 fixable HIGH; wait for a Portainer LTS that updates them (nightly scan will show it).
- 2026-11-06 (owner: "มีอีกแล้ว อัปเดทแก้ที"): the weather API image had apt/libapt-pkg 3.0.3 (CVE-2026-109518,
  HIGH, fixed in 3.0.4) because the cached `apt-get upgrade` layer was from 10-25. `backend/Dockerfile` now has
  `ARG DEBIAN_UPDATES=<date>`: bump it to rerun Debian's upgrade. api and verify recreated with the refresher idle
  and the run 3.3 h old (same run `20261105T2300Z-open-meteo` afterwards). Nine Rust services (chat, dbgw, health,
  media, portfolio-api, reminders, rooms, sync, weather-web-api) still ran a deleted apps-rust image ("image
  เดิมถูกลบไปแล้ว"); recreated on the current one (no code change for them since). Rescan: only Portainer (still
  2.45.3, newest) and NPM's minimatch 10.2.6 (MEDIUM, glob-pattern DoS; the fix is only in 11.x, 11.0.1 of
  2026-10-27, a major outside its dependents' range; NPM never globs user input) remain. Trivy without the scan's
  `--skip-files` also lists pip's vendored certifi/msgpack/urllib3/setuptools: that is why the nightly scan skips
  those SBOMs.
- 2026-11-14 (owner: "วันนี้มี image ตัวไหนที่ต้องอัปเดทบ้างไหม"): ten Rust services (analytics, chat, database,
  health, media, portfolio-api, reminders, rooms, sync, weather-web-api) again ran deleted apps-rust images after
  the 11-13 dbgw build; recreated on the current one (built after the last Rust change). NPM: certbot's soupsieve
  2.9.2 -> 3.0.2 (CVE-2026-126191). Waiting on the 14-day rule: soupsieve 4.0.0 (CVE-2026-126190, released
  2026-11-03, eligible 11-17); backup's libpq/postgresql17-client 17.12-r0 (38 HIGH, built 2026-11-13, eligible
  11-27; pinned in `deploy/apps/backup.Dockerfile`); zlib 1.4-r0 (MEDIUM, 2026-11-07, eligible 11-21). Portainer
  still 2.45.3 (newest). Host rebooted 17:23 the same day for libc6 (owner asked; 16 min after a forecast run):
  28 containers back, sites 200, reboot-required gone.
- 2026-11-18 (owner: "ไม่ต้องรอกฏ 14 วันแล้วอัปเดทเลยและเช็คความเรียบร้อย", after CVE-2026-6460 and the Nov 11
  Node release), all before the 14-day rule: apps-db on **Postgres 17.12** (pre-switch dump by apps-db-backup, then
  `up -d --no-deps db` and `docker restart apps-rest`; CalorieFlow API's LISTEN connection logged one "chat listen:
  db error" and reconnected by itself). Backup image: pg_dump/libpq 17.12, zlib 1.4-r0. NPM: **Node 22.23.5**,
  soupsieve 4.0.0; its candidate on copied volumes answered all ten hostnames like the live proxy before the swap.
  A readiness probe must send SNI (`--resolve host:port:127.0.0.1`): NPM rejects TLS handshakes without it
  (curl exit 35), which is normal. Build stages on **Node 24.22.3** (web and all five Next apps rebuilt). DB-IP
  2026-11 in dock-metrics (old history copied to `/root/dock-metrics-bak-20261118`; delete after a few days).
  apps-rust had no build cache left, so it was recompiled and all eleven Rust services plus backup recreated.
  The five Next images still had zlib 1.3.2-r1 from a cached `apk upgrade` layer (Thai Weather web had 1.4-r0):
  `next.Dockerfile` and `frontend/Dockerfile` now take `ARG ALPINE_UPDATES=<date>`; bump it like backend's
  `DEBIAN_UPDATES`. Docker CE was already 29.9.3. Sandboxed Trivy on the rebuilt images (db, backup, NPM,
  apps-rust, dock-metrics, web, drive-music): 0 fixable CRITICAL/HIGH. The Mac's nvm default is Node 24.22.3
  (24.22.1 kept; globals unchanged).
  Then (owner showed the dev overlay's "Upgrade Next.js to a safe version"): **Next 16.4.5** + `eslint-config-next`
  16.4.5 in all six apps (Nov 3 security release, GHSA-mfr8-8qww-v76h, -vc7v-qv4w-wrv8, -vvgp-ww4w-46vf,
  -rhh4-g77r-r9qj, -pc58-hwjq-p385, -7qx7-33qx-rqx2, -f3mh-rxg3-f5g2; 16.0.0-16.4.4 affected). 16.4.6 (Nov 9) is
  bug fixes only and compresses route-handler responses by default: not taken. Lockfiles moved only the Next
  packages; typecheck/lint/tests/builds passed. Portfolio, Spent-Cost and Whiteboard are not checked out on the
  Mac: they were cloned into a scratch directory for this. A fresh clone needs `next typegen` (or a build) before
  `tsc`: `next-env.d.ts` is gitignored and declares the image imports.
- 2026-12-01 (owner: "ตรวจสอบ Dock อัปเดทแก้แพทช์", then approved the host reboot): the nightly scan showed 0
  critical and HIGH fixes in 13 images. 38dc8c5/d64c09e: `ALPINE_UPDATES`/`DEBIAN_UPDATES` 2026-12-01 (Next runtimes,
  weather web, weather API), and the same args added to `db/Dockerfile`, `turn/Dockerfile` and `npm/Dockerfile`
  (they had none, so their cached upgrade layer never reran). Backup pins OpenSSL 3.5.9-r2 and zstd-libs 1.6.0-r1
  (1.5.7-r0 had left the 3.22 index, so the old pin list no longer resolved). Fixed: OpenSSL CVE-2026-124709,
  libxml2 (db, symos-accounts-db, TURN), krb5 1.21.3-5+deb13u2 (NPM), libzstd (API). Sandboxed Trivy on all 11
  rebuilt images: 0 fixable CRITICAL/HIGH. Rolled out: web + five Next apps by rollout.sh, backup, TURN, apps-db and
  symos-accounts-db (apps-db-backup ran first; symos-accounts-db dumped to `/root/symos-accounts-db-20261201.sql`,
  0600), apps-rest restarted, api + verify with the refresher idle and run `20261201T1100Z` 4.2 h old (same run
  after), NPM after a candidate on copied volumes answered all 13 hostnames like the live proxy. Portainer: the
  `lts` tag is now 2.45.4 (2026-11-18) but still bundles the same 7 HIGH (containerd 2.2.5, docker/cli 28.5.1,
  buildkit 0.25.1, go-archive 0.1.0, x/net 0.60.0): stays on 2.45.3. Host: Docker CE 29.10.1, systemd
  255.4-1ubuntu8.19, sqlite, then OpenSSL 3.0.13-0ubuntu3.17 (phased, so `apt upgrade` held it; installed with
  `--only-upgrade`), rebooted into 6.8.0-151 at 22:46; all 31 containers back healthy, sites 200 within ~30 s of
  boot, reboot-required gone, needrestart clean. Scripts run on the VPS as `systemd-run` units: a `nohup ... &`
  started over SSH died with the session.
- 2026-12-06 (owner: "ช่วยเช็คและอัปเดตให้ที" over Dock's ports page): host `apt-get --with-new-pkgs upgrade`
  with phased updates included: nftables/libnftables1 1.0.9-1ubuntu0.2, qemu-guest-agent 1:8.2.2+ds-0ubuntu1.20,
  kernel 6.8.0-155; rebooted into it at 03:14 UTC (owner approved; run 20261206T0100Z 1.8 h old, refresher idle):
  31/31 containers back, sites 200 within ~1 min, same run after (nothing fetched), autoremove dropped 6.8.0-149. Dock: port 3478 is named (TURN for CalorieFlow
  calls) and the containers whose extra rights are meant (`INTENDED` in `www/app.js`: portainer, dock, apps-backup,
  apps-turn) show as intended; any other right still shows as a warning.
- 2026-12-03 (owner: "วันนี้มีแพทช์อะไรอัปเดทไหม", then "แก้เลย"): the nightly scan had OpenSSL 3.5.10
  (CVE-2026-107494) and BusyBox r21/r32 (CVE-2026-140044) in every Alpine image, and node-tar 7.5.22 (16 HIGH) in
  NPM. The five Next apps and the weather web had them already from that day's Next 16.5.0 rebuild. a716cbc:
  backup pins OpenSSL 3.5.10-r0 and BusyBox/ssl_client 1.37.0-r21; db and TURN `ALPINE_UPDATES` 2026-12-03; NPM
  drops /app/node_modules/tar (only sqlite3's install script requires it). Dock and symos-updates now run
  **`nginx-slim:local`** (`deploy/nginx`: upstream 1.30.8 slim plus Alpine's fixes; built by
  docker-compose.build.yml `dock` and by the apps stack's `symos-updates`, same tag): upstream's 1.30.8 rebuild
  still shipped OpenSSL 3.5.9. Pitfall (82a20e2/1d65706): a plain `apk upgrade` there replaces nginx.org's
  `nginx-1.30.8-r1` with Alpine's package of the same version (nginx.conf without conf.d), and Dock crash-looped
  for ~6 min until it was put back on 1.30.7; the Dockerfile now upgrades everything except nginx and checks the
  conf.d include. npm audit: Portfolio 71ba2a0 (effect overridden to 3.22.4 under @prisma/config 7.10.1, which
  pins 3.20.0; drop the override once Prisma moves), Spent 146771a, Whiteboard 0043149, Drive Music 1c64dd0; all
  six apps now audit clean (production deps). Rolled out with a candidate NPM on copied volumes first (13 hosts
  and the admin API matched), apps-db-backup and a symos-accounts-db dump (`/root/symos-accounts-db-20261203.sql`)
  before db; Trivy on the five rebuilt images: 0 fixable CRITICAL/HIGH. Host: nothing to upgrade, no reboot.
  The 11 native services still ran the 11-19 apps-rust image ("image เดิมถูกลบไปแล้ว" in the scan, so never
  scanned): moved to the 12-01 build (0 fixable), health and weather-web-api by rollout.sh, the rest one by one.
  Portainer: still the same 7 HIGH, stays on 2.45.3. Same day: all six apps on Next.js 16.5.0 (owner asked;
  released 2026-12-02, so before the 14-day rule) with sharp 0.35.6.
- 2026-12-08 (owner showed Dock's image page: "แก้ได้ไหม"): NPM had 2 CRITICAL + 132 HIGH fixable, all but six
  in linux-libc-dev 6.12.118 (fixed 6.12.121), the rest OpenSSL 3.5.9 (3.5.10-1~deb13u1). 6061e67: `deploy/npm`
  purges gcc/g++/make/cpp/libc6-dev/linux-libc-dev (jc21 ships them only so certbot DNS plugins can compile at
  `pip install` time; all four certificates use webroot) and `DEBIAN_UPDATES` 2026-12-08. A throwaway container
  with the purge loaded bcrypt/better-sqlite3 and certbot's crypto, and no ELF lost a library. Candidate on copied
  volumes matched all 13 hosts (status and HTTP version) and the admin API; swap 11 s offline. Rescan: NPM 0
  fixable CRITICAL/HIGH, 706 findings in all (was 3,082). The running image's record was already gone, so the
  rollback is rebuilding 987a857's `deploy/npm` (volumes in `/root/npm-volumes-20261208.tgz`, 0600; delete after a
  week). Portainer: `lts` still 2.45.4 (2026-11-18) with the same 7 HIGH in its Go dependencies; stays on 2.45.3.
- 2026-12-08, later (owner: "ตรวจ dock ให้ที", Dock's host card showed 8 pending updates; then "reboot เลย"): host
  `apt-get --with-new-pkgs upgrade` at 11:25 Bangkok: expat 2.6.1-2ubuntu0.9, zstd/libzstd1 1.5.5+dfsg2-2ubuntu0.1,
  ICU 74.2-1ubuntu3.3, parted/libparted2t64 3.6-4ubuntu0.1, open-iscsi/libopeniscsiusr 2.1.9-3ubuntu5.6
  (`updates-available` regenerated with `--force` so Dock's card cleared at once). No kernel, but dbus, docker,
  logind and networkd kept the old libraries until the reboot at 06:58 UTC (13:58 Bangkok; run 20261208T0200Z
  4.5 h old, refresher idle): 31/31 containers back within 2 min, sites 200, same run after, needrestart clean.
  The rollback copies (`/root/dock-metrics-bak-20261207`, image `dock-metrics:rollback-20261207`,
  `/root/npm-volumes-20261208.tgz`) go by themselves: `cleanup-backups-202612.timer` (daily 04:40 Bangkok) removes
  the dock-metrics pair from 2026-12-11 if dock-metrics is healthy and `/security` answers, the NPM volumes from
  2026-12-15, then deletes its own units. Dock's security watch flags the new unit files (and their removal later):
  that is this timer. `/root/npm-volumes-20261203.tgz` (the 2.16 rollback) is still there.
- 2026-12-11 (owner showed Dock's image page: "ช่วยแก้ให้ที"; 1 CRITICAL + 18 HIGH fixable): a0c0855 bumps
  `DEBIAN_UPDATES`/`ALPINE_UPDATES` to 2026-12-11 in `deploy/npm`, `backend` and `deploy/apps/turn`. Fixed: NPM
  apache2-utils 2.4.72-1~deb13u1 (1 CRITICAL, 4 HIGH) and glibc 2.41-12+deb13u6 (CVE-2026-136270, also the weather
  API's two HIGH), TURN sqlite-libs 3.54.1-r0 (3 HIGH). Built by a `systemd-run` unit holding the autodeploy lock
  (the API's Rust stage recompiled, its cache pruned; no backend code had changed since the running image of 12-07);
  sandboxed Trivy on the three: 0 fixable CRITICAL/HIGH. TURN recreated (8 listeners on 3478). NPM after a candidate
  on copied volumes matched all 13 hosts (status, HTTP version, the http redirect) and the admin API; swap 8 s
  offline. api + verify recreated at 04:00 UTC right after run 20261211T0300Z landed, refresher idle (same run
  after, healthy in 21 s). Rescan by hand (`systemctl start dock-image-scan.service`): 0 CRITICAL, 7 HIGH, all
  Portainer. Previous images tagged `apps-turn:rollback-20261211`, `thai-weather-api:rollback-20261211`,
  `nginx-proxy-manager:rollback-20261211`: rollback = retag to `:local` and `up -d --no-deps`; remove them after a
  week. Portainer 2.45.5 LTS (2026-12-09) fixes 3 of its 7 HIGH (containerd 2.2.10, x/net 0.62.0) but still bundles
  docker/cli 28.5.1, buildkit 0.25.1 and go-archive 0.1.0 (4 HIGH, sandboxed Trivy); eligible under the 14-day rule
  from 2026-12-23 (asked the owner). The summary rule "never restart the API" came from a one-off read-only check's
  prompt, not the owner: the procedure in section 3 (refresher idle, run under 6 h) stands.
- 2026-12-11 (owner: "แก้และอัปเดทให้ทีเฉพาะระบบที่ deploy บน vps ตอนนี้", after the library audit dashboard): every
  system on the VPS moved to the newest versions at least 14 days old, inside their current majors, plus the majors
  that fix an advisory. npm went through `npm install/update --before=<14 days ago>`; Rust pins exact, lockfiles
  checked crate by crate against crates.io release times.
  - Weather API e4f6ddc: tokio 1.54.1, serde_json 1.0.154 and three small crates; Python anyio 4.16.0, certifi
    2026.11.20, httpx 0.29.0, numpy 2.5.5, pydantic 2.14.4/core 2.50.5, pydantic-settings 2.16.3 and four more.
    Backend tests in the new image 346 passed; a serve-only candidate (read-only data, no network) matched the
    running API byte for byte on meta, provinces, places, alerts, verification, openapi, points, layers and three
    province pages (`/forecast` differs only by MET Norway/air, which need the network). api + verify recreated at
    05:14 UTC on run 20261211T0300Z, refresher idle, same run after. Rollback: `thai-weather-api:rollback-20261211b`.
  - Apps Rust a3ef550: runtime rusqlite 0.43.0 (bundled SQLite 3.54.1, RUSTSEC-2026-0459; `column_names()` is an
    iterator since 0.41), url 2.5.9 (RUSTSEC-2026-0592), ctutils 0.4.4 (RUSTSEC-2026-0385), tokio 1.54.1, hyper
    1.13.0, uuid 1.29.3, reqwest 0.12.28 and others; dock-metrics and symos-accounts the same small set. Unit and
    contract tests pass (the contract scripts need Python 3.11+: the Mac's `/usr/bin/python3` is 3.9, use
    `/opt/homebrew/bin/python3`). All ten apps-rust services, backup and symos-accounts recreated, healthy
    (`weather-web-api` also runs `apps-rust:local` but lives in `weather.yml`: recreated later with the host update);
    dock-metrics after its final save, history equal old vs new with one fixed clock (see the README note: a
    candidate needs the host mounts). Rollback tags `apps-rust`, `apps-backup`, `symos-accounts`, `dock-metrics`
    `:rollback-20261211`.
  - Weather web ff2a83b (react 19.3.1, maplibre-gl 6.19.0, vitest 5.1.2 for the vitest/vite/esbuild advisories,
    typescript 5.9.3: `urlBase64ToUint8Array` returns `Uint8Array<ArrayBuffer>`), Dock glass 42651d4 (React 19.3.1,
    vite 8.4.0; `glass.js?v=20261211a`). Spent-Cost 033a666, Whiteboard 4bcafab, Drive-Music-Web a1a6c3a
    (happy-dom 21.0.4), CalorieFlowWeb 469fa88 (web + API: url 2.5.9, ctutils 0.4.4, tokio 1.54.1), WebProfile
    0aaf26e (Editor.js 2.31.7, Prisma 7.10.1, next-intl 4.16.2). Every app: production npm audit 0. Weather web
    rolled out at 05:5x UTC (rollback `thai-weather-web:rollback-20261211`), the apps by autodeploy by 12:46 Bangkok.
  - Host, same day (owner showed Dock's card "อัปเดตระบบที่รอ 5, ความปลอดภัย 1": "อัปเดทให้ที", then chose update +
    reboot): `apt-get --with-new-pkgs upgrade`, phasing respected (gnupg 2.4.4-2ubuntu17.7 and landscape-common
    26.02.2 stay deferred): docker-ce/cli/rootless-extras 29.10.2, containerd.io 2.4.3, patch 2.7.6-7ubuntu0.24.04.1
    (security), tmux 3.4-1ubuntu0.3. `NEEDRESTART_MODE=l` deferred Docker's restart, so the only outage was the reboot
    at 06:04:42 UTC, which also took in libc6 and dbus from the morning's unattended upgrades (reboot-required since
    06:43 Bangkok). A `systemd-run` unit waited for the weather web and portfolio deploys, held the autodeploy lock,
    checked the refresher idle on run 20261211T0300Z and recreated weather-web-api first. Back in ~2 min: 31/31
    containers (verify, NPM, TURN, Dock, Portainer and PostgREST have no health check), same run and idle,
    every site clean in Chromium and WebKit, reboot-required gone, `updates-available` 0, kernel still 6.8.0-155.
  - `npm --before` hides Next 16.5.0 (2026-12-02, the approved exception), so a package with a `next` peer cannot
    update that way (WebProfile's next-intl failed with `next@undefined`): install it alone with
    `--before ... --legacy-peer-deps` and diff the lock (nothing else changed).
  - Same afternoon the owner waived the 14-day wait ("ทำเลยได้ไหมไม่ต้องรอกฏ 14 วัน") for everything that was waiting:
    e647fad serde_json 1.0.157 (RUSTSEC-2026-0649/0650/0659) in the weather API, dock-metrics, runtime and
    symos-accounts; in the runtime p256 0.14 (ecdsa 0.17.1, crypto-bigint 0.7.12: RUSTSEC-2026-0387), jsonwebtoken 12
    (rsa 0.10: RUSTSEC-2023-0071; curve25519-dalek 5.1.0: RUSTSEC-2026-0620), aes-gcm 0.11, hkdf 0.13, sha2 0.11,
    rand 0.10. Code: digests through `util::hex` (same lower-case text, so Party Play room ids and stored hashes keep
    their values), HMAC keys are a `Result` (an empty secret is refused instead of signing with an empty key),
    `Generate::generate_from_rng(&mut UnwrapErr(SysRng))`, `to_sec1_point`, `rand::rng()`. CalorieFlowWeb b891cd9:
    API p256 0.14 + serde_json 1.0.157 (`Sec1Point`, `VerifyingKey::from_sec1_point`, `normalize_s()` returns the
    signature itself now), dev cross-spawn 7.1.2 and minimatch 11.0.12 (npm audit 0); its other crypto crates stay
    (no advisories). WebProfile 6f7028a @editorjs/paragraph 2.11.9. Portainer 2.45.5 LTS 1d5e700.
    Not taken (majors with no advisory): TypeScript 7, ESLint 10, glisse 0.6/1.0, three 0.187, music-metadata 13,
    motion 14, dotenv 18, @types/node majors, base64 0.23, yrs 0.28, reqwest 0.13. Playwright and next-auth's beta stay.
  - Deployed by a `systemd-run` unit at 07:27 UTC: the serve-only API candidate matched the running API on all 16
    products; api + verify recreated on run 20261211T0300Z, refresher idle, same run after; the 11 apps-rust users
    (weather-web-api included), backup and symos-accounts on the new images; dock-metrics old/new equal on all three
    ranges (host mounts given). Gateway health of Spent-Cost and the portfolio answer `db ok` (jsonwebtoken 12
    signing). CalorieFlow by autodeploy (API 14:34, web 14:36 Bangkok), API container healthy. Portainer 2.45.5:
    stopped, data volume saved to `/root/portainer-data-20261211.tgz` (0600), DB migrated from 2.45.3, status answers
    2.45.5. Rescan (`dock-image-scan.service`): 0 fixable CRITICAL/HIGH in every image except Portainer, 4 HIGH
    (docker/cli 28.5.1, buildkit 0.25.1, go-archive 0.1.0) until it bundles newer ones. Rollback tags:
    `thai-weather-api:rollback-20261211c`, `apps-rust`, `apps-backup`, `symos-accounts`, `dock-metrics`
    `:rollback-20261211b`, `portainer/portainer-ce:rollback-20261211`; remove all of today's tags and the Portainer
    tarball after a week.
- 2026-12-14 (owner: "เช็คอัปเดท dock ให้ที"): host had 12 pending, none from the security pocket: gnupg
  2.4.4-2ubuntu17.7 (11 packages) and landscape-common 26.02.2-0ubuntu1~24.04.1, both out of phasing now.
  `apt-get --with-new-pkgs upgrade` with `NEEDRESTART_MODE=l`, `updates-available` regenerated (0), no reboot needed,
  unattended-upgrades restarted (needrestart clean), 31/31 containers, none unhealthy. Nightly scan of 12-14: 0
  fixable CRITICAL/HIGH except Portainer 2.45.5 (still the newest LTS): 5 fixable HIGH, now docker/cli 28.5.1,
  go-archive 0.1.0, buildkit 0.25.1 x2 and go-openapi swag/yamlutils 0.25.5; wait for an LTS that bundles them.
  Later the same day ("มี patch อัปเดทอะไรไหม"): libarchive13t64 3.7.2-2ubuntu0.10 (noble-security) installed, fwupd
  restarted, no reboot. npm audit (production) 0 in all seven web projects; OSV over every Cargo.lock and the API's
  requirements: only two informational "unmaintained" notices in the runtime (chrono, RUSTSEC-2026-0543; smallstr,
  RUSTSEC-2026-0215, transitive), no fix to take.
- 2026-12-14 (owner: "ยกเลิก Test Lab และทำ gRPC ต่อ", then chose "Rust คุยกับ Rust ก่อน"): Test Lab dropped
  (WebProfile's empty lab-2027 branch deleted; the concept artifact stays private). c432dfa: gRPC pilot.
  `proto/internal.proto` has Probe.Status (rooms 9787, sync 9788, reminders 9792 with x-status-secret) and
  Alerts.Send (chat 9795 with x-alert-secret); servers open GRPC_PORT beside HTTP, health uses gRPC for each
  `*_GRPC` target, and its `/health` and `/alert` answers keep their JSON (gRPC codes map to the old statuses and
  reasons). Generated code committed (`proto/generate.sh`: protoc only in a throwaway container). Checks in a
  throwaway rust:1.90.0 container: fmt, clippy -D warnings, 41 unit tests (4 new gRPC ones), http/gateway/web_api
  contracts (backup_contract needs the whole repo, not run). A candidate set on an internal network with temp data
  and fixture secrets answered the same over gRPC and HTTP (checks, alert 200, missing title 400, rooms down).
  Rolled out at about 15:55 Bangkok: rooms, sync, reminders, chat, then health by rollout.sh (gRPC connections seen
  on 9787/9788/9792; chat listening on 9795), then the other apps-rust users and weather-web-api. 31/31 healthy;
  health's checks ok before and after. apps-backup keeps its own image (no change there). Rollback:
  `apps-rust:rollback-20261214` retagged to `:local` and the same recreate order, or just drop the `*_GRPC` lines and
  recreate health; remove the tag with the 12-11 ones.
- 2026-12-14, later: WebProfile ae0d8a4 (owner chose the recommended fix for the Firefox genie drag): the page copy
  under a bar panel is flattened (`data-flat`, blur kept, lens filter off) while the genie moves and the lens's
  displacement grows back over 250 ms at rest, in Firefox and Safari; Chromium unchanged. Live check (Playwright
  Firefox and WebKit, weather card): flat mid-genie, full scale (276) at rest. The 144 Hz gain could not be measured
  again (the lab window ran at 60 Hz, and a forced 144 Hz refresh driver showed 7 ms either way); it rests on the
  12-13 measurement with the same filter off (14 -> 7 ms). The lab Firefox copies had lost files to /tmp cleaning:
  remade (`ff162` from /Applications, `ffapp` from Playwright's firefox-1543, each with its own Name/Profile in
  `Contents/Resources/browser/application.ini`).
  gRPC next step measured, read-only, inside thai-weather-api: a worker socket round trip costs 0.5 ms (p90 0.8) for
  an op refused at once; alerts 5 ms, forecast 12 ms, point 20 ms, almost all of it the products' own work. The
  framed binary Unix socket leaves gRPC nothing to win there; not pursued.
- 2026-12-17 (owner: "ทำได้เลย"): the week-old rollback copies are gone: every `:rollback-20261211*` tag (api a/b/c,
  web, apps-rust, apps-backup, apps-turn, symos-accounts, dock-metrics, NPM, Portainer), `apps-rust:rollback-20261214`,
  `/root/portainer-data-20261211.tgz`, `/root/push-subscriptions-20261215.sqlite` and `/root/npm-volumes-20261203.tgz`
  (so the NPM 2.16 rollback above no longer exists). Same day 06:42 UTC, with the 00Z run archived and no fit
  running, `verify` was recreated on the current `thai-weather-api:local` (it had run the 12-11 image) and the
  last tag, `thai-weather-api:rollback-20261215`, removed. Disk 46% to 42%, all containers healthy.
- 2026-11-06 (75b3a9f, deployed): Dock's `.grid`, `.sec-cats` and `.mini-grid` use `align-items: start`, so a card
  opening a table (memory per container) no longer stretches its neighbour (CPU). Weather site: `.prose` cards fill
  their row; only their children keep the 75ch measure ("ปัญหาที่พบในเขตร้อน" on the method page).

### Glass across the apps (2026-11-15/16, Claude)

- Clear glass everywhere (tint 14-26% of the surface, 3-4 px blur; Thai Weather's text panes 12 px); Glisse's own
  hairline off (`--lg-edge: transparent`), and since 2026-11-19 an edge that follows the backdrop instead (below); one
  tab bar size in all four apps (50 px tabs, `min(88px, (100vw - 48px) / 5)` wide, Glisse's default lens growth).
- **Edge that follows the backdrop** (2026-11-19, the owner's ask after the portfolio's capsule: the bottom nav and
  anything that can melt into what is behind it). Two hairlines in both themes: `--edge-dark` (black 12%) just
  outside and `--edge-lit` (white 20%) just inside. Each shows only where the other cannot, spot by spot (the dark
  one over a light card, map or photo, the light one over a dark page), with no script, so it works in every engine
  and in solid mode. The light one must be on the top glass layer (Glisse's pane, never the tab lens): a pane blurs
  and, in Chromium, bends what lies under it at the rim, so an inset shadow on a host under a pane shows as a bent
  smear. The dark one is the host's 1px border (the widths were kept) or a ring outside the box. CalorieFlow web: tab
  bar, add button, chat and coach fields (43aee1f). Drive Music: nav pill, phone player card (ccfc44f). Thai
  Weather: nav, panes, layer chips, round map buttons, on Glisse and on the WebGL glass; Dock: nav pill, chat field
  (0162297). Not changed: Spent/Cost (solid nav with a rule), Whiteboard (solid panels with their own edge), the
  CalorieFlow app (system tabs), Drive Music's dark chip. Checked locally at iPhone 15 size in Chromium, both
  themes, before/after crops: CalorieFlow on the local stack with made-up users, Dock on the mock, Drive Music with a
  stand-in session, Thai Weather on `next dev` reading the live API (GETs only).
- **Bars that turn with the backdrop** (2026-11-19, the owner's iPhone: CalorieFlow's bar over the dark coach card
  had dark icons on dark glass, "should be white, as the portfolio's nav"). `src/lib/backdrop-tone.ts`, the same
  file in CalorieFlowWeb and Drive Music (keep them identical; unit tests beside it): each part samples a grid of
  points behind itself (`elementsFromPoint`, skipping its own subtree), composites the computed backgrounds up the
  ancestors (rgb/color(srgb) parsed, other syntaxes through a 1 px canvas, gradients averaged, same-origin and
  data-URL pictures averaged on a 4 px canvas, `data-tone="dark|light"` as a hint for what cannot be read), and while
  60% of the points differ from the page's own tone (body background, else `--bg` under pencil's paper) it sets
  `data-flip="dark|light"` (back below 40%). CSS then swaps the part's tint (black 36% / white 56%) and ink, Glisse's
  `--lg-foreground`/`--lg-muted`/`--lg-selection`/`--lg-lens`; CalorieFlow also classic's chosen icon and pencil's
  outline, Drive Music turns Tailwind's zinc scale over inside the card. Never in solid mode. One reading ~0.5 ms, at
  most every 100 ms while scrolling, plus resize/theme/1 s ticks. The switch fades (the owner's next ask): every
  colour it changes is registered with `@property` and eases over 320 ms on the part's box (`data-tone-part`; in
  CalorieFlow a box of its own inside the moving one, whose transition `lib/bars.ts` writes inline), and for 360 ms the
  part also carries `data-tone-fading`, which turns off Glisse's 200 ms colour transition on `.lg-tab` so the labels
  move with the glass instead of trailing it. A token added to the flip must be registered too, or it snaps. Checked
  frame by frame (labels settle at ~300 ms, both themes, both ways) and as paused stills. A new page does not fade
  (the owner's recording, "the icon colour sticks when changing pages"): `check(true)` on a path change reads the new
  page at the next frame and switches at once (`data-tone-instant` on the part for one frame turns the transitions
  off), as the first reading does. CalorieFlow's tab bar also takes the tapped tab as its value until the path moves:
  the path changes only when the new page is in (~0.4 s on the phone), and until then the tab left behind kept its
  chosen look beside the lens. CalorieFlow: tab bar and add button (a2035de, 0f5e18a, fade d11f0ed, page change
  9c20308); Drive Music: nav pill and phone player card (f65ac2e, fade 478674c, page change 019337a; its chosen look
  is Glisse's tint under the lens, so it never showed two tabs). Checked locally: CalorieFlow's coach card
  (`bg-ink`, dark in light mode and light in dark mode) in classic and pencil, Drive Music with injected dark, light
  and data-URL cover blocks. Thai Weather (map canvas, same-tone cards) and Dock (same-tone cards) did not need it.
- Thai Weather prototype: WebGL Liquid Glass under the round map buttons (`lib/mapGlass.ts`, `components/MapGlass.tsx`).
  A MapLibre custom layer copies the crop under the buttons from the map's frame buffer and bends it (Glisse's optics
  in GLSL, `DEFAULT_LOOK` bend 0.75, dispersion 1.05), so Safari/iPhone shows refraction; Glisse's pane is the
  fallback. An overlay canvas was ~6.4 ms/frame in WebKit; the in-map layer is ~0.02 ms. HTML labels over the map are
  not in the bent pixels (a 2 px CSS blur covers them). Waiting on the owner's iPhone check before the chips, search
  field and nav get it. Glisse 0.5/0.6 have no bend/dispersion props (checked 2026-11-16).
- Dock: a re-rendered page's range picker adopts the mounted glass bar (glass/src/main.js), no rebuild animation.
- Portfolio: Glisse on the navbar only (2026-11-19, the owner's ask; other glass work stays paused): a 3 px blur so
  the bend shows in Chromium, frosted glass elsewhere (`data-no-bend`), solid where blur is missing; see the
  2026-11-19 section under Recent changes.
- **Solid glass** (2026-11-18, the owner's ask: where glass cannot blur, solid, not see-through). A clear tint only works
  over a blur, so wherever the blur cannot be drawn every glass surface is opaque: a browser without backdrop-filter
  (`@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))`) or
  `prefers-reduced-transparency: reduce` (Chrome 118+, Firefox; Safari/iOS do not pass the iPhone's Reduce
  Transparency to pages). Each app keeps both blocks identical, with plain colours (no color-mix in a fallback).
  Thai Weather: base.css "Solid glass" (`--pane-tint`, `--picker-tint`, `--chip-on-tint`, `--color-bg-glass`), and
  `useMapGlass` does not start the WebGL glass without backdrop-filter. CalorieFlow: `@custom-variant solid-glass`
  (top of globals.css), the "Solid glass" section at its end, and `solid-glass:` utilities on what blurs inline (chat
  heads, lock cover, message-menu backdrop, offline toast, call/camera/photo-viewer controls). Dock: style.css "Solid
  glass" (`--glass-tint`, `--surface-glass`, `--bar-tint`). Drive Music: the `@supports not` twin of its block. Left
  alone: dark dimming scrims (black 30-45 %) and Glisse's lens (clear at rest, over a now-solid bar while pressed).
  Checked in Chromium with the media feature emulated and with the `@supports not` rules forced on and every blur
  off. Every glass surface on the owner's devices blurs (no ancestor shape from Firefox bugs 1782876/1816561), so
  they see no change unless Reduce Transparency is on in Chrome or Firefox.

### Dock Cyber page (2026-11-14, Claude)
Owner asked for a 2D world map of where attacks on the VPS come from. Dock -> เพิ่มเติม -> แผนที่การโจมตี (also a card
in the ความปลอดภัย area): `#/cyber`, `deploy/dock/www/cyber.js`. Deployed 2026-11-14 (`095bec5`): `dock-metrics`
rebuilt and recreated (history volume kept), `docker restart dock` for the new nginx location.
- Data: `dock-metrics` `GET /security/attacks?days=1|7|30` (Dock: `/api/security/attacks`, behind the Portainer login).
  `src/attacks.rs` counts failed SSH logins (auth.log), firewall blocks (ufw.log, public sources only; its IPv6 lines are
  mostly the LAN's `fe80::` multicast, which is skipped) and web bot probes (NPM logs) by country, per hour for 26 h (the
  24 h view) and per Bangkok day for 30 days, plus top ports and a capped IP list. First run backfilled silently from the
  rotated and gzip logs (~4 weeks of ufw.log). State: `attacks.json` in the metrics volume, **separate from
  `security.json`: view-only, never an event, chat message or push** (checked after deploy: security events and the outbox
  unchanged). Details: `deploy/apps/rust-services/README.md` (Attack map).
- Cloudflare: about half of NPM's `[Client ...]` addresses are Cloudflare edge IPs (not every host restores
  `CF-Connecting-IP`). Those probes cannot be located: they are only counted ("ไม่รวม ... ผ่าน Cloudflare" under the lists).
  The rest are real visitors and are located. SSH and ufw sources are always real.
- Geolocation: DB-IP "IP to Country Lite" **2026-12** (CC BY 4.0; page shows "IP geolocation by DB-IP (CC BY 4.0)"),
  downloaded by `deploy/apps/rust-services/Dockerfile` at a pinned month with a SHA-256 check (`ARG DBIP_MONTH`,
  `ARG DBIP_SHA256`). **Monthly bump** (not urgent: country data moves slowly): take a release that is >= 14 days old,
  put its month and the SHA-256 of `https://download.db-ip.com/free/dbip-country-lite-YYYY-MM.csv.gz` in the Dockerfile,
  rebuild `dock-metrics` as in section 3 (a serve-only candidate needs the read-only `/host/proc`, `/host/cgroup`,
  `/host/hostname` and `/host/os-release` mounts: `/metrics` includes a live host snapshot and answers 500 without them).
  2026-11 went in on 2026-11-18, 2026-12 (published 2026-12-01) on 2026-12-18; bump again after mid-January.
  DB-IP may remove old months, so the pinned month can stop downloading: then bump it.
- Map: `deploy/dock/www/world-map.json` (Natural Earth 110m, public domain, 59 KB) and the country label points in
  `src/centroids.rs` are generated by `node deploy/dock/build-map.mjs` (pinned Natural Earth tag, SHA-256 checked); both
  are committed, nothing runs at build time. Positions are country label points, not attacker locations.
- Tests: Rust unit tests (UFW parser, range lookup, aggregation, rotation, caps, restart) and a new case in
  `tests/http_contract.py`. No new crate (`Cargo.lock` unchanged). Browser check on Chromium and WebKit (iPhone 13
  size, light and dark) against a local copy; the live page behind the login was not opened (no credentials used).
- `deploy/dock/www/build-bases.json` was stale (coturn's Dockerfile) and was regenerated.

### Dock security watch (2026-10-24, Claude)
Owner asked for security monitoring in Dock, grouped into categories on the overview. `dock-metrics`
(`src/security.rs`, see its README) now watches five categories: SSH (logins from a new /24 or /64,
new keys, non-key logins, account changes, failed attempts per day/IP), panels (Dock/Portainer/NPM logins
from a new network, 10 wrong passwords in an hour, NPM config changes), 26 system files (accounts, sudo,
SSH keys/config, cron, systemd units, profile, ufw rules, apt sources, ld.so.preload, PAM), web probes
(bot scans per day by kind, top paths, the 415 guard) and host (new public TCP port, new or newly
privileged containers, pending/security updates, reboot needed). Read-only mounts were added to the
server stack (`/var/log`, `/etc`, `/root/.ssh`, `/var/spool/cron`, `/boot`, update-notifier,
`/var/lib/docker/containers`) plus `group_add: ["4"]` (adm) for auth.log; the collector keeps
`cap_drop: [ALL]` and no socket. Those mounts let the collector read private host files (root's SSH
directory, container env in `config.v2.json`): it stores only hashes, user names and key fingerprints.
- Dock: overview has a ความปลอดภัย row of five category cards; `#/security` (banner, รับทราบแล้ว ack,
  recent events) and `#/security/<ssh|panel|files|web|host>`; also listed under เพิ่มเติม. nginx forwards
  `GET /api/security` and `POST /api/security/ack` behind the Portainer login; `/security/outbox` is not
  forwarded.
- apps-chat polls `dock-metrics:9100/security/outbox` every 30 s (settings key `security_seen`) and posts one
  `kind: "security"` system message per batch plus a push to `/#/security`. The first pass only anchors, and
  the watch's own first run learns silently, so deploying did not post anything.
- 2026-10-25 (owner asked for both follow-ups): **image CVE scan** and **root's dotfiles**.
  - `deploy/hardening/dock-image-scan.py` + `dock-image-scan.{service,timer}` (installed as copies in
    `/etc/systemd/system`, nightly ~04:10 after the 03:30 DB dump). Trivy **0.75.0** pinned by digest (Docker Hub and
    GHCR serve the same digest; well after the March 2026 compromise of 0.69.4–0.69.6; 0.76.x was < 14 days old).
    Each image in use is `docker save`d to `/var/tmp/dock-scan` and scanned with `--network none`, no socket, no
    capabilities, read-only root; only the DB download has network (volume `dock-scan-cache`, ~1.6 GB; do not
    delete as cleanup, it is re-downloaded otherwise). Java archives and Python packages' bundled SBOMs are skipped:
    they make Trivy demand its ~1 GB Java DB and nothing here runs Java. A full run takes ~2 min.
  - Dock: sixth category ช่องโหว่ใน image (`#/security/images`); dock-metrics mounts `/var/lib/dock-scan` read-only.
    Containers still running an image whose record was deleted show "image เดิมถูกลบไปแล้ว" until recreated.
  - The watch now mounts `/root` (was `/root/.ssh`) and also watches `/root/.bashrc`, `.profile`, `.bash_profile`,
    `.bash_login`, `.bash_aliases`, `/root/.ssh/rc`, `/etc/ssh/sshrc`, `/etc/update-motd.d` (34 entries). Entries
    added in a later version are learned silently (state key `watched`).


### Security review of the Rust migration (2026-10-22, Claude)
Read: dbgw, reminders, backup, chat (auth paths), health, analytics, media, sync, rooms, portfolio-api,
weather-web-api, push, the weather Rust API (admin, quota, files). Black-box tests against production
(read-only; no runs, posts or pushes): every auth gate held (health secret, Dock → Portainer login for
chat/backups/metrics/analytics/Docker API, dbgw rejects alg=none and forged HS256, RLS returns [] to
anon, sync needs a token and /internal/token is not routed, weather admin endpoints 401, push
subscribe rejects non-push hosts, media and API traversal 400/404); only port 22 answers on the IP.
Fixed:
- `apps-backup` and `apps-chat` trust their callers (Dock checks the login) but were on `proxy` with every
  site's container. Backup → apps + dock-internal; chat → dock-internal + new egress network `ops`
  (`apps-ops`, shared with analytics and health only).
- reminders POSTed to any https endpoint in `push_subscriptions` (users write that table); now the same
  allow list as chat (`push::allowed`).
- Portfolio, Spent/Cost and Whiteboard sent no nosniff / referrer / anti-framing headers and announced
  `x-powered-by`; they now send Drive Music's set (Portfolio uses SAMEORIGIN).
- restore.sh built the removed Bun images (`services`, `reminders`); it builds `rust` and `backup`.
Left as notes (low), all but the last fixed later the same day (see the 2026-10-22 log): PostgREST's
OpenAPI root; analytics rate limit; the weather API's admin compare; poisoned room mutexes. Commit
metadata in this public repo carries the author's work e-mail.

### 2026-10-22 (Claude)
- Nowcast: the radar speaks for rain within **4 km** (RADIUS_KM, was 5); a 0–120 min trace gives
  `rain_spell` (start/end/lasts) in /api/v1/nowcast; the card shows how long rain lasts, and when the radar
  sees no rain within 4 km it shows the 2.2 km model's next-6-h outlook. Push bodies add the duration.
- PM2.5 detail tile: away from "now" it shows the station-adjusted SILAM forecast for that hour.
- Map: a tap selects only after 300 ms and is cancelled by a second tap or any camera move (double-tap zoom).
- Footer gained the API link; the point panel ends with the same footer. Rolling digits no longer clip the blur.
- Portfolio /topics counts each piece once per slug (Claude showed 4, its page 2) and topic pages match by slug.
- Drive Music "shuffle does not update Up Next": the owner confirmed it works now.
- VPS cleanup: removed unused images (node:22.23.4-bookworm-slim, alpine 3.22.2/3.20), the four cargo-check
  volumes (rust-check-*, apps-rust-check-*: 3.2 GB) and dangling build cache (3.2 GB): disk 25 → 19 GB.
  Kept on purpose: build bases (rust 1.90.0, node 22.23.4-trixie for NPM, node 24.22.1-alpine, jc21 NPM),
  verify's in-use image. The rollback tag `thai-weather-api-before-rust:20261017` was then deleted too
  (owner's request); a pre-Rust API would have to be rebuilt from git.
- Black-box re-check after the day's changes: all auth gates, traversal and dotfile probes, the NPM
  content-encoding guard, TLS ≤1.1 refused and only port 22 on the IP all held. Fixed: Drive Music sent
  `x-powered-by: Next.js` (`8c95a1f`, poweredByHeader off); the status Worker sent no nosniff / frame /
  referrer / HSTS headers (now set in `status/page.ts` `handle`, deployed with wrangler 4.144.0).
- Dock's image page labels Dockerfile base images "ใช้ build" instead of "ไม่ได้ใช้" (`b8c7e36`):
  `node deploy/dock/build-bases.mjs` writes `deploy/dock/www/build-bases.json` from every `FROM` in the repo
  (CI runs it with `--check`; re-run after changing a Dockerfile). Only the rollback tag shows as unused.
- CI had failed since `56a2203`: reminders' new push allow list also rejected the contract test's
  `https://localhost` TLS fixture. `push::deliverable` allows localhost only in debug builds (`4614c5e`);
  release images are unchanged (no redeploy needed). `gh` is now installed on the Mac and logged in
  (`gh run list`, `gh repo edit`, `gh repo deploy-key`).
- Drive Music `7903524`: in the owner's Firefox every normal load stayed on the session skeleton (NPM log:
  `/` via sw.js, then no chunk/session/providers request at all) while a hard reload worked. Chunk names
  are content hashes (prod = local bytes), so a damaged entry in the worker's cache-first chunk cache is
  the likely cause (the profile could not be read). An inline watchdog (`src/lib/bootWatchdog.ts`) waits
  for load + 6 s; if the app has not booted while online and worker-controlled, it unregisters the worker,
  drops `drive-music-shell-*` and reloads once per tab (IndexedDB downloads untouched). Verified in
  headless Firefox 158 locally and on production with deliberately corrupted cached chunks.
- Stacks split on the VPS (owner approved): `server` (NPM, Portainer, Dock, dock-metrics) and Thai Weather's
  web/api/verify/weather-web-api inside `apps`. Web was rolled beside the old one; api/verify were
  recreated while the refresher was idle (same run ID afterwards, no extra forecast); the server
  containers were recreated on their existing volumes (a few seconds without the proxy).
- Node.js CVE-2026-111497 (Brotli decoder RCE, Oct 21 release): the only Node process on the VPS is NPM's
  admin API (Node 22.23.2, Express 5 decompresses request bodies; /api/tokens is unauthenticated). NPM proxy
  host 3 (nginx.chakkritton.com) now starts its advanced config with `if ($http_content_encoding) { return
  415; }` (kept permanently; stored in NPM's DB, survives recreation). Next apps run on Bun, the rest is
  Rust/Python/Go. Then (owner: "make everything safe", approved the 14-day exception for these patches):
  NPM is built from `deploy/npm/Dockerfile` (jc21's image by digest + official Node 22.23.4; drop it once
  jc21 ships the fix); Portainer/Dock nginx pinned by digest; build stages on Node 24.22.1; the Mac's nvm
  Node is 24.22.1 (globals bun/cf/vercel/nest reinstalled at the same versions).
- Review notes closed: weather admin routes compare the token without early exit and are closed when
  THWX_ADMIN_TOKEN is unset; PostgREST OpenAPI disabled; analytics allows 120 events/IP/minute; Whiteboard
  rooms: ≤1000 rooms, ≤64 peers, names ≤256 bytes, 64 MB of document updates per room and 1 GB in total
  (cursors do not count); Party Play ≤32 devices per party; poisoned std mutexes are recovered
  (`util::Locked`) instead of killing a room until restart.
- RustSec/OSV audit of the three Cargo.lock files (290 crates): axum/tokio/tower/hyper clean; apps-runtime
  patched (jsonwebtoken 10.4.0 with `rust_crypto`, rustls 0.23.46, rustls-webpki 0.103.16, webpki-roots
  1.0.10, tokio-postgres 0.7.18, rand 0.8.6). Accepted: rsa RUSTSEC-2023-0071 (Marvin; private-key ops only,
  we only verify) and smallstr (unmaintained). Re-run: OSV querybatch over the lock files.


### Expenses auth and metrics memory (2026-10-20, Codex)
- Spent/Cost `7d6b289` is deployed: callbacks/protected-route redirects use the
  canonical public HTTPS origin rather than Next's `0.0.0.0:3000` bind address.
  Safe `next` paths remain supported; Host/forwarded-header spoofing and a
  second-resolution `//` redirect are rejected. Auth-only isolated build,
  TypeScript, lint and 114 mocked tests passed. Public callback GET without an
  auth code returns the correct same-site Location; no real login was attempted.
- Metrics `2fff7c4` is deployed and healthy. Streaming JSON/gzip and serialized
  requests reduce synthetic peak memory from 273 to 91.4 MiB (206 columns,
  2,808 retained buckets, 16 concurrent requests, Mac debug). Backfill and startup
  prune short tiers before allocating expired data. Ten unit tests, three HTTP
  tests, strict Clippy and the memory regression pass.
- Candidate 1h/24h/7d histories matched (startup pruning can remove expired
  counter keys whose entire visible series is zero). Final continuity checked
  413,499 saved values; all 21 other containers were unchanged. New metrics
  image `6cfd27d97e4e7c0a3abf373c42f5627f44b95fe803a8c448158cbffdc44e1fd5`.
  Rollout backup: `/opt/apps/backups/config/metrics-memory-20261020T114225Z`.
- All containers have memory=0, NanoCpus=0 and CpuQuota=0 after `697d547`.
  PID/security limits remain. Do not restore CPU/RAM ceilings.
- Oct 19 screenshots show Cloudflare 522/525; the root cause is **unproven**.
  An orderly VPS reboot occurred at 10:23 UTC; no host OOM was found. Metrics
  previously hit its own 128 MiB cgroup ceiling, but that does not establish a
  cause for origin timeouts/TLS errors. DNS has one correct proxied A per web
  hostname and no duplicate AAAA; SSL remains strict. No DNS, certificate or
  Cloudflare security changes were made.

### Next + Rust implementation (2026-10-20)
- **All five Next adapters and native destinations are deployed and healthy.**
  The four app checkouts are under `/private/tmp/next-rust-migration`; their
  thin adapters and Elysia dependency removal are validated and pushed.
  Native additions: Portfolio published search/DB probe, Spent/Cost read-only
  health in dbgw, private Drive token signer in sync, Weather text/RSS role.
  Whiteboard already uses Rust Rooms. Deploy destinations before adapters.
- Next/Bun still handles SSR, sessions, server actions and Portfolio Studio
  mutations; this is not a native Rust replacement for Next itself. gRPC stays deferred.
- App commits: Portfolio `d7bb8cd`, Spent/Cost `480287c` (includes login fix
  `7d6b289`), Whiteboard `8f29ce8`, Drive Music `f36ba79`; Weather runtime `d717725`.
  Five production builds and rolling swaps completed. All run `bun server.js`,
  all liveness GET/HEAD checks pass, and no image can resolve Elysia. Spent/Cost
  dependency health is 200 and callback redirects stay canonical; anonymous Drive
  token requests remain 401. Real OAuth sessions were mocked in tests, not exercised.
- Dock recognizes `next-bun-rust` and retains the 20×20 px composite footprint:
  Next on top, Bun/Rust below. Native destination rows have Rust icons and the
  correct app groups. Desktop Safari fixture visual check passed; no physical
  iPhone or signed-in production UI was tested in this rollout.
- Runtime image is `e2d237238fa3c96da81c17b220150ba2cbee624b18e7b373abafb793b3078df5`.
  Web rollout snapshot: `/opt/apps/backups/config/next-rust-web-20261020T115057Z`.
  Current web container/image prefixes:

  | App | Container | Image |
  |---|---|---|
  | Portfolio | `6fb774297de5` | `589a13d31abd` |
  | Spent/Cost | `525c3ff8cc1e` | `86a5add0b5bf` |
  | Whiteboard | `2b80e9bf1808` | `8c08a4a30e22` |
  | Drive Music | `63dfb317ab1e` | `c44e62986d17` |
  | Weather web | `1ccab7b538c0` | `bea199724d25` |

- Root commit `d717725` passed all GitHub CI jobs. Real Postgres fixture verifies
  SQL, translation fallback, published-only data, ordering and read-only sessions.
  Public Portfolio search matches all three locales on real data; Weather text/RSS
  matches every byte (including the 204 KB full text). Native destinations were
  deployed before any adapter push; only dbgw/sync restarted, with SQLite backup
  under `/opt/apps/backups/config/next-rust-20261020T114950Z`.
- Validation: 18 native unit tests, 11 HTTP contracts and the disposable Postgres
  SQL contract; Weather 89 tests including seven native golden cases; Portfolio
  28, Spent/Cost 116 and Drive 357 unit tests, plus Whiteboard design/liveness
  checks. Typechecks and all local/VPS production builds passed. Frozen machine
  response functions/helpers live under `frontend/tests/oracle/weather` only.
- Final checks: all **24 containers** run normally (every configured healthcheck
  healthy), with memory/NanoCpus/CpuQuota all zero. All five Next image-cache
  directories are writable by Bun; Drive web and native Sync share the same
  existing signing secret (values were not printed). Public probes pass for
  Expenses login/health, Portfolio search, Whiteboard, Weather text and Dock;
  Drive's unauthenticated token route correctly returns 401.
- Final static checks caught a deployment permissions error: pulling under 077
  made replaced Dock assets unreadable to nginx. Repaired tracked public assets
  to 0644/directories 0755 without a restart. Public and origin SHA-256 checks
  now match for app.js/style.css/brands.js (all HTTP 200). The deploy rule above prevents it;
  private env/backup files keep their restrictive permissions.
- Cleanup checked all running/stopped container references: removed the replaced
  metrics image and stale rollback tags; old web images had already been pruned
  by the normal timer. No unreferenced volume remains. Current API/verify and
  still-in-use native/backup images, data and caches were retained. No extra
  forecast, real login, chat post, push or email was triggered.
- Final follow-up source changes only move unused machine-text helpers to the
  test oracle and update docs; they require a locked pull, not another runtime
  rebuild. Weather 89 tests and TypeScript passed after this move.
- Root runtime lock has 266 pinned crates, audited non-yanked and at least
  fourteen days old on Oct 20. `runtime/README.md` documents contracts/checks.

### Remove container memory limits (2026-10-19, Antigravity)
- Removed `mem_limit` constraints across all services in `deploy/docker-compose.yml` and
  `deploy/apps/docker-compose.yml` per owner direction, allowing containers to use available host
  memory freely on the 6 GB VPS (where ~3.9 GB was idle/available).
- PIDs limits (`pids_limit`), drop capabilities, security options and health checks are retained.

### Native Dock chat and bill reminders (2026-10-19, Codex)
- **Both are deployed and healthy**, completing all ten authorized standalone ports.
  No new dependencies were added; the 238-dependency lock was already audited.
- Chat preserves SQLite messages/digests/reports/subscriptions/settings and the existing
  VAPID key, paging/read state, secret-authenticated alerts, Thai reports/cards, optional
  Workers AI/OpenAI-compatible replies, nightly digests and once-per-month reports.
- Four native HTTP/TLS suites compare reports to frozen JS and decrypt actual native Web Push
  with WebCrypto, verify ES256 VAPID, and remove expired subscriptions. The earlier chat-only
  static image passed all suites without networking and six GET comparisons against a
  read-only database copy (0 messages, 10 digests, 0 reports, 3 subscriptions, 1 setting).
- Reminders retains Bangkok's ten-minute schedule, status-vs-cron secret priority, month row
  generation, daily claim-before-send receipts, finish acknowledgement fencing, bounded fan-out,
  gone-subscription cleanup and heartbeat only after all deliveries resolve. Only explicit
  pre-SQL JWT clock rejection can retry; unknown push results cannot redeliver automatically.
- Seven native reminder suites use fake REST and HTTPS push only: status/rollout guards, disabled
  candidate cron, JS-equivalent messages/rows, completed-day skips, sent/gone receipts, failed
  claim/finish, uncertain transport, explicit clock skew and ambiguous writes.
- Fourteen Rust unit tests, fmt/strict Clippy and all five existing Python HTTP/JWT/backup fixture
  cases pass. The final static image passed **23 JS contract tests / 139 assertions** across
  rooms, sync, chat and reminders in `--network none`, with synthetic HTTP/TLS services only.
  Its read-only chat GETs matched all six legacy responses; reminders health and authenticated
  status matched the ordinary 08:00 Bangkok heartbeat. No real chat/push/cron was triggered.
- Deployed source `2ec8be2` at 14:44 Bangkok, image
  `sha256:f849f77ba9644eee8a3741dfc5f934f15fdc554e4a69f8d104947e1e325dfd7b`:
  chat `481fabaee92a`, started `2026-10-19T07:44:47.138490743Z`;
  reminders `c763bd1c5958`, started `2026-10-19T07:44:48.879134702Z`.
  No restart/OOM; private rooms/sync/reminders checks all pass. All other containers unchanged.
- Chat's logical database stayed exact, including sequence, all three push subscriptions and
  the original VAPID key. Counts: messages 0, digests 10, reports 0, push subscriptions 3,
  settings 1. Consistent 0600 backup: `/opt/apps/backups/config/chat-before-rust-20261019.db`.
  Reminder heartbeat stayed `2026-10-19T01:00:00.105+00:00`; native waits for its next normal
  ten-minute slot and skips a day already complete. There was no manual production cron.
- Removed the now-unused shared Bun image `639fd018b1ec…`, reminders image `b27b6e91909a…`,
  intermediate candidate `e237c8bcdc41…` and trial directories. No unused volume existed at
  this switch; named data volumes and still-referenced older native images stay.
- Removed legacy production Dockerfiles/build targets and app-autodeploy coupling. Native
  services now deploy solely from this repository; app pushes only roll out their Next web.
  Historical TypeScript protocol/report code remains fixture-only. Next/Bun/Elysia triangles
  stay; native services select Rust icons from their real deployed image labels. A direct Dock
  resolver check passed all ten native services and all five Next composite icon mappings.

- Final inventory caveat: `dock-metrics` already had restart counter 6 and last start
  `2026-10-18T20:53:55.179012944Z` (03:53 Bangkok), before this continuation's rollouts.
  It is healthy with no OOM flag or error/panic in its retained logs; the counter did not
  increase during sync/chat/reminders migration. The other nine native containers have
  zero restarts. No collector restart or CPU tuning was performed in this continuation.

- Final inventory confirms ten healthy native Rust containers and five healthy, unchanged
  Next/Bun/Elysia containers. No unreferenced image or volume remained eligible for cleanup;
  the weather API and Python verify IDs are unchanged. No browser was available for another
  visual check in this continuation; icon resolver checks passed and the existing composite
  SVG layout was unchanged. Implementation CI passed all jobs:
  https://github.com/ChakkritGit/Thai-Weather/actions/runs/39217920239 (`2ec8be2`).

### Native Drive Music sync (2026-10-19, Codex)
- Implemented Party Play protocol 2 in native Rust, retaining account-bound HS256 JWTs,
  per-room serialization, SQLite `kv`, playback after restart (paused), device identity,
  leases, output handoff, generation/revision fencing and legacy snapshot controls.
- Ten Rust unit tests and strict Clippy/fmt pass. Nine real WebSocket contract tests
  and six frozen Bun oracle tests pass with synthetic accounts and temporary SQLite.
  Includes queue persistence, device replacement, stale reports, pending commands and
  lease expiry; no owner's party was joined. The legacy shim/state machine is now
  fixture-only under `services/tests/oracle`, excluded from production image builds.
- Deployed source `fba835a` at 14:33 Bangkok: `apps-sync` is `7ce1c0bedf9f`,
  started `2026-10-19T07:33:03.242449985Z`, image
  `sha256:38e88cfa0de8fa58b31463fde5160f38e682dd0ed508157d7267f4933fdd146a`.
  The actual static image passed all nine JS WebSocket tests in `--network none`;
  its read-only candidate also passed. Healthy, no restart/OOM, all other containers unchanged.
- SQLite integrity and the existing one `kv` row remained exact. Consistent backup:
  `/opt/apps/backups/config/sync-before-rust-20261019.db` (0600).
  Retained `apps_sync-data` and shared Bun image (chat still uses it). Trial removed;
  no unused image/volume was eligible at this cutover. No owner's party joined,
  forecast triggered or real notification sent.

### Native whiteboard rooms (2026-10-19, Codex)
- Implemented native `rooms` with Yrs 0.24.0, Yjs v1 sync/awareness, per-socket cursor
  ownership, 30-second awareness expiry, URL prefix aliases and dropping empty rooms.
  Eight Rust unit tests, fmt/Clippy, four Bun oracle tests and three native JS interoperability
  suites pass. The native image itself passed the JS suites in `--network none`, with only
  synthetic documents: bidirectional strokes, late join, Unicode/rich text, binary map values,
  cursor removal, isolated rooms, bad frames/names and offline browser state seeding.
- All 238 locked registry dependencies passed age/yank checks (2026-10-19); CI pins Bun
  1.4.2 with its official release checksum for protocol clients. No owner board was joined.
  Cutover completed at 08:26 Bangkok: `apps-rooms` is `8d6a584c37c9`, started
  `2026-10-19T01:26:49.837809757Z`, image
  `sha256:66eb6f750f0021a3bb63dee21acfd7d7d2b0bdd748b102370cbded69b5f36b35`.
  Healthy with no restart/OOM; internal rooms/sync/reminders checks pass and all other container
  IDs/start times are unchanged. Removed its old empty anonymous volume `9d6089fb654b…`,
  the unused previous prepared runtime image `77e4c29ffb0e…`, trial files/tag. The original
  TS relay is now only a fixture oracle. Browser documents stay in IndexedDB; no owner room
  was joined or edited during verification.

### Native backup implementation (2026-10-19, Codex)
- `apps-runtime backup` implements the original routes, single-job gate, streamed/range downloads,
  ten-minute links, retention, volume exclusions, git metadata and AES-256-CBC/PBKDF2-600000 zip
  layout. Its image has no Bun or node_modules, uses pinned Alpine 3.22.5 plus the same pg_dump
  17.11/OpenSSL 3.5.9/GNU tar 1.35/zip 3.0 tools (pg_dump/libpq 17.12 and zlib 1.4 since 2026-11-18). Twenty-six APK versions are explicit pins; the
  base and all package build dates were checked against the 14-day rule.
- Seven Rust unit tests, Clippy/fmt, all native HTTP regression suites, two legacy Bun backup
  tests and a real create/decrypt/retention/download suite pass. The final Docker image also
  passed the suite in an internal network with no egress, fake pg_dump and temporary data.
  Its bundled real `restore.sh --check` passed on the VPS against that fixture, without
  changing any owner data. Restore's workspace now uses mktemp; TMPDIR can confine checks.
- The production candidate disables jobs, mounts only bundles read-only and compares existing
  bundle metadata/hashes. Cutover completed at 08:18 Bangkok: `apps-backup` is
  `d49160d0d6e5`, started `2026-10-19T01:18:24.431516611Z`, image
  `sha256:738d0a68c6e8d90186060dd7579fb6ff0d29d5fba2e3ca70da0a85ffa3619405`.
  Healthy with no restart/OOM; every other container retained its ID/start time. The existing
  128,727,949-byte bundle from 2026-10-17 retained its hash. Removed the unused old Bun backup
  image `4fe85af09c33…`, its empty anonymous `/data` volume `c69fa86f732d…`, candidate tags
  and trial files; no unreferenced volumes remain. The prepared `apps-rust:local` image is kept
  for the next ports. No real backup was triggered as a test.
  Build `./build.sh rust && ./build.sh backup`; app-autodeploy no longer rebuilds this service
  for unrelated Bun/Drive source changes. The old TS driver is retained only as a test oracle.

### Native database gateway (2026-10-19, Codex)
- Deployed source `0d504d2`: `apps-dbgw` is native Rust (`681eb9f16703`, started
  `2026-10-19T01:03:50.719101433Z`), image
  `sha256:b0cd64b01deac6a0927636c056b1613a2dc5ae67c0fadf7c2a661d5c87512930`.
  Healthy, no restart/OOM. Every other container retained its ID/start time.
- Synthetic ES256/JWKS and HS256 tests cover issuer/audience/expiry, wrong role/signature,
  RLS session claims, short-lived re-signing, first-user profile creation against a fake
  PostgREST, streamed writes, manual REST redirects and heartbeat function forwarding.
  Six Rust unit tests, native HTTP suites and four original Bun JWT tests pass; all 179
  locked dependencies passed age/yank auditing. The old TS implementation is test-only.
- A read-only VPS candidate matched three existing GET responses byte-for-byte, two invalid
  auth responses, and a signed local anon token. `DBGW_READ_ONLY=true` blocks writes and
  profile creation in candidates. Production status/reminders heartbeat passes through the
  native gateway, verifying the real service_role read path without sending notifications.
- Removed its empty, unreferenced anonymous `/data` volume (`b6a7a2b8f1a7…`), candidate
  container/tag and trial sources. The shared Bun image remains in use by the five ports
  still pending. No database/schema/transport or Next runtime was changed.

### Native health, media and analytics (2026-10-18, Codex)
- Implemented `deploy/apps/rust-services/runtime` with exact Rust 1.90.0/Axum 0.8.9,
  schema-compatible SQLite analytics, atomic media writes and streamed reads, and authenticated
  health/dependency/alert handling. The static scratch image has no Bun or shell, uses UID/GID
  1000, and carries the Rust stack label. Dock now recognizes health in its central-services group.
- Five Rust unit tests, Clippy, formatting, three actual-HTTP integration suites and the seven
  original Bun fixture tests pass. All 120 locked registry packages passed the age/yank audit.
  Alert fixtures use only a local fake sink; production alert/notification endpoints were not tested.
- A candidate image was built on the VPS and removed after comparison: health container/dependency
  outcomes matched the existing Bun service; eight media reads matched byte/header values, with
  all 17 media files hashed; six analytics queries matched Bun exactly against the same consistent
  SQLite copy (898 views, 2,953 vitals, one salt row). Candidate media was read-only and candidate
  alerts disabled. Cutover completed at 23:47 Bangkok: health rolled without a gap; media and
  analytics were stopped before recreation so there was only one writer. All three are healthy
  with zero restarts/OOM, native processes and Rust labels. Internal probes all pass. All 17 media
  hashes and all 898 views/2,953 vitals/one salt row survived exactly; SQLite integrity is OK.
  The final SQLite backup is `/opt/apps/backups/config/analytics-before-rust-20261018.db` (0600).
  The shared native image is `sha256:d30aa7f4cd2a2ad45ca65230d3651024057aca1203144c615fbccff8bf3e27b8`.
  Health is `apps-health-2` (ID `0bb1c8287055`, started 16:47:23Z); media `4d7a2998f6f1`
  (16:47:40Z); analytics `c2750d01ae93` (16:47:40Z). All other containers retained start times,
  including the Weather API, verify and the five Next runtimes.
- Cleanup removed the old health container's empty, unreferenced anonymous `/data` volume
  (`9307fbb5a66f…`) and temporary candidates/build sources. No unreferenced images or volumes remain;
  the shared Bun image is still used by the six remaining ports and must stay. Production public
  media returned 200 and unauthenticated public health returned 401. A browser recheck was unavailable
  because the previously installed Playwright browser cache is absent; Dock's stack mapping was
  checked directly, and the existing triangle/SVG layout was not changed.
- Build with `deploy/apps/build.sh rust`; CI includes the native checks. Health rolls through its
  existing `apps-health` network alias. Media/analytics retain their existing names and volumes;
  stop the old writers before recreating them, with a final SQLite backup first. Native ports are
  excluded from Bun app-autodeploy restarts. The frozen TS files are test-only oracles.


### Standalone Rust collector (2026-10-18, Codex — deployed and verified)
- The owner authorized standalone Bun → Rust implementation and paused further Portfolio CPU
  investigation. First port: `deploy/apps/rust-services`, Rust 1.90.0/Axum; pure Rust native
  host/cgroup/NPM log collection with the old gzip history and `/metrics` JSON contracts.
- The amd64 static binary runs in `scratch`, reusing the already pinned Rust build-image digest.
  All 55 locked crates are the weather API's audited versions. No new framework/runtime version.
- Eight Rust tests and three real HTTP/lifecycle tests pass, including complete-line offsets,
  partial writes/truncation/rotation, time zones, counter/gauge buckets, missing values, persisted
  resume, gzip/status/query compatibility, graceful save, read-only serve mode and writer lease.
  Rust formatting/strict Clippy and Python lint/format passed. CI now runs these checks.
  CI for `f5bb028` passed backend (including the Rust/HTTP tests), frontend and tokens:
  `https://github.com/ChakkritGit/Thai-Weather/actions/runs/39124328270`.
- Linux candidate read **one copied production history** in serve-only mode, with no network and
  read-only host/log/data views. All values, gaps and timestamps matched the Bun reader for 1h
  (360 points/25 container IDs), 24h (1440/41) and 7d (1008/322); all nginx series and static host
  snapshot fields matched. No public routing, production volume writes or real notifications.
- A separate shadow sampler collected new host/container data and saved its private copy on
  shutdown. Its 20 s observation used 36.85 MiB working memory + 4.99 MiB swap and 0.191% of one
  CPU; live Bun used 66.86 MiB + 52.84 MiB swap and 0.922%. These short mostly idle samples are
  not load benchmarks or a promise of exact savings. Candidates and copied data were removed.
- The old Bun source is frozen under `deploy/apps/services/tests/oracle/`, excluded from runtime
  images; `src/metrics.ts` is removed. App autodeploy no longer restarts this separate Rust service.
  Dock selects Rust only for a known Bun service whose actual image label is `com.chakkrit.stack=rust`.
- Deployed **`f5bb0287cea5fef25896382f00152a2537ece71b`**. Only `dock-metrics` was recreated:
  container **`7fa2a9c4955baa1deec170ad1b47b0ee6d01fc4fa93dfdd03088607bdd5c63a7`**, started
  **2026-10-18T11:43:29.580560582Z** (18:43 Bangkok), image
  **`sha256:f3e13aa499b32cd8e48ba2996fcc8bf91168729727aac351217e80036d4a6008`**.
  Docker health passed with zero restarts/OOMs. All other container IDs/start times stayed unchanged.
- Waited for Bun's final save, backed it up privately at
  `/opt/apps/backups/config/dock-metrics-before-rust-20261018T114328Z.json.gz` (1,078,461 bytes),
  and reused **`thai-weather_dock-metrics`**. After cutover **366,352 retained values** matched;
  new host/container samples appeared. No history/database migration or new public port/network.
- The first ordinary periodic save completed at **2026-10-18T11:48:31.949219Z** (18:48 Bangkok),
  without a restart or manual save. The 1,129,451-byte gzip contains the current Rust container's
  samples and resumed offsets for 11 log files. Health stayed good, with zero restarts/OOMs.
- Authenticated production Dock checks passed in Chromium desktop and WebKit/iPhone, light/dark:
  both API and metrics show Rust, verify shows Python, and all five Next/Bun/Elysia triangles stay
  20×20 px. Overview SVG charts rendered; all three metrics ranges returned correct lengths and
  populated data. Anonymous `/api/metrics` still returns 401. No overflow/runtime errors or real
  chat writes; served asset hashes match the checkout.
- Removed only explicitly inventoried, unreferenced images and temporary candidate/rollback tags.
  The old shared Bun image remains in use by other services; verify's Python image/rollback tag
  remains in use too. The unused standalone Python base reference was removed (shared layers were
  retained, so immediate disk gain was only ~2.3 MiB). The unused Portfolio image was removed
  earlier. Every named volume was referenced by a container, including stopped containers:
  **zero unused volumes, zero volume deletions**. Candidate build directories/copied data removed.
- Remaining authorized standalone ports, in review order: **health, analytics, media, dbgw, backup,
  Drive sync, Yjs rooms, chat, reminders**. Keep each protocol/data/notification boundary; see the
  review document. Next/Bun/Elysia renderers remain outside the rewrite; gRPC remains deferred.

### Rust API migration (2026-10-17 → 18, Codex — deployed and verified)
- The owner authorized Rust for the HTTP API, retaining Python numerical science. gRPC is deferred
  until separate HTTP/2 work. `backend/rust-api` now owns HTTP/routing/auth/quotas/CORS/gzip, native
  offline place lookup, persisted grid slices, GeoJSON/report files and OpenAPI. A supervised private
  Python worker provides numerical products and existing background tasks over a bounded Unix socket.
- FastAPI/Uvicorn are removed from the production image; the old thin HTTP adapter/quota oracle is
  test-only under `backend/tests/oracle`. Python base layers were verified **identical** to the running
  pre-migration API; Python 3.12.15 and all 33 scientific/runtime package versions are retained and
  pinned in `requirements-runtime.txt`. All 75 newly added Rust crates passed the 14-day release-age
  audit; ten too-new initial transitive resolutions were downgraded in the committed lockfile.
- Local Rust build, formatting, strict Clippy and six unit tests pass. The real Rust → Python HTTP
  integration passed 46 cases, including byte-identical layers, JSON products, 304s, search, validation,
  auth, quotas, chunked-body limits, redirects and schema. The current **333 Python tests** include
  real HTTP, Unix IPC, writer lease and fake push-worker coverage. The full 332-case suite and final
  46 affected cases passed locally; CI for **`d9e9732`** passed backend, frontend and generated tokens.
  Ruff lint/format passed; weather frontend TypeScript and its two web-owned API tests passed.
- The Linux candidate matched **47 live contracts**, including 22 native grid slices and ten place
  queries, with networking off, production data read-only and background tasks disabled. The first
  candidate exposed missing GeoJSON validators; **`d9e9732`** fixes ETag/Last-Modified and preserves
  legacy integral-decimal query parsing. The corrected Linux comparison passed before cutover.
- Deployed **`d9e9732`**; `thai-weather-api` started **2026-10-18T00:49:43.76355323Z** (07:49 Bangkok),
  image **`sha256:72ad50ea2ee5a23996d11e3404822a5ee72cb38f5d1fc4f2b320ff1ea2212b51`**. Waited for the
  old API's existing normal forecast to finish, then switched only the API. The published real run
  stayed **`20261018T0000Z-open-meteo`**, created `2026-10-18T00:49:38.063223+00:00`; startup's first
  wait was 21,580 s. No extra forecast was triggered. Web, verify and all four other Next container
  IDs/start times were unchanged. The VAPID key and subscription storage were retained.
- Docker health passed with zero restarts/OOMs and no recent import/permission/runtime errors.
  The process tree is Tini → Rust → one private Python numerical worker, with no Uvicorn/FastAPI.
  Read-only checks passed for forecast, radar, Air4Thai/SILAM, public key, authenticated push status,
  verification and schema. At 13:04 Bangkok, **20 normal verification cycles** had accepted station
  observations through Rust, with zero API rejections or loop failures; no manual ingestion was used.
- The first normal forecast after cutover also completed: **`20261018T0600Z-open-meteo`**, created
  **2026-10-18T06:55:58.323593+00:00** (13:55 Bangkok), with refresher success at 06:55:58.713200Z.
  At 18:23 Bangkok the same API container was healthy, idle, error-free and had zero restarts/OOMs.
  This was its ordinary six-hour schedule; no manual forecast request or API restart was used.
- Production Chromium desktop and WebKit/iPhone checks passed for city search → point forecast,
  public API rewrites, machine text/RSS and generated OG images, with no overflow/runtime errors or
  genuine 5xx. Dock checks passed in light/dark: the API now shows Rust, verify still shows Python,
  and all five loaded Next/Bun/Elysia marks retain their **20×20 px** triangular footprint in both
  list and overview. Served Dock asset hashes match the checkout. Chat/analytics writes were blocked.
- Disposable candidates were removed; the only remaining Rust-labelled image is the running one.
  The pre-Rust rollback image `thai-weather-api-before-rust:20261017` was deleted on the owner's request
  (2026-10-22); verify had already moved to its own image. Do not restart verify merely to remove an
  image. Encrypted backup
  `chakkritton-server-backup-20261017-1900.zip` (128,727,949 bytes) existed before cutover. See
  `backend/rust-api/README.md` for operational constraints. gRPC remains deferred.

### Portfolio image path and idle CPU (2026-10-18, Codex — deployed and verified)
- The long-lived `apps-portfolio-19` used **4.96%** CPU during a 30 s sample with zero origin
  requests. Native thread sampling identified most sampled CPU in Bun's `HeapHelper` GC threads.
  Raising RAM from 384 to 512 MiB without restart left CPU at **4.61%**; the cap was restored.
- A same-image replacement, `apps-portfolio-20` (06:10:24Z), initially settled below 1.1%, but
  returned to **5.92%** after full browser navigation. Five hours later a 60 s read-only sample
  still averaged **5.25%** with zero origin requests, no swap, major faults or memory-cap events.
  A restart alone did not solve the problem.
- Controlled Chromium/WebKit navigation with image fixtures idled at 0.12–0.14%; real local-image
  optimization also idled near 0.20%. Shiki initialization and Sharp alone were not demonstrated
  causes. Next 16.3.8 uses dedicated HTTP/HTTPS agents for remote image reads; no specific Bun
  fetch/AbortSignal bug has been proven. No Shiki/Sharp settings, RAM cap or dependency changed.
- WebProfile **`7eceb3b`** sends owned Next image sources through relative `/media/...` paths.
  A `beforeFiles` rewrite reads the existing private media service via `MEDIA_INTERNAL_URL`,
  avoiding a public HTTPS round trip through Cloudflare/NPM. Stored/canonical URLs, external
  images and existing media authentication remain unchanged; the locale proxy skips `/media/`.
- The private candidate stayed on its existing internal network with loopback-only access.
  TH/EN/JA search → article → studio login passed Chromium and WebKit/iPhone with real images,
  no fixtures, no genuine 5xx or runtime errors. Seven optimized image URLs passed, with cache
  HIT. Its following 60 s idle mean was **0.15%**, with no swap or memory-cap events.
- Local Node and Bun each passed **29 tests**; TypeScript, changed-file ESLint, seven locale-proxy
  match checks and the production build (143 pages) passed. No new package/image versions were
  added. Tests did not write analytics, post chat or send notifications.
- Pushed **`7eceb3bdcca3a0eb11f0e63c86935184ec778ffd`** to WebProfile `main`, then promoted that
  exact tested image under the deploy lock. Current **`apps-portfolio-21`** started
  **2026-10-18T11:24:50.957265304Z** (18:24 Bangkok), image
  **`sha256:18a146ec146d53178ab5723a927b96a417c797de9df5d5aadb0dbe98bc8a387e`**.
  Health, 384 MiB cap and zero restarts/OOMs passed; API, verify and the other four Next container
  IDs/start times stayed unchanged. The temporary candidate and SSH loopback listener were removed.
- Production Chromium and WebKit/iPhone repeated the same three-locale SSR/search/article/login
  checks successfully. All seven real optimized image URLs used the private media source and
  cache HIT; no image fixtures, runtime errors, overflow, real analytics writes or genuine 5xx.
  Expected Cloudflare speculative prefetch refusals were identified only by their exact headers.
- Production's first post-browser 60 s mean was **6.20%** with two origin requests; a subsequent
  sample after settling was **0.98%** with zero requests. The image-path change is functionally
  verified, but a persistent runtime CPU fix is not proven. Candidate measurements used a one-CPU
  cap that production lacks; the interrupted follow-up control was discarded. The owner paused
  this investigation on 2026-10-18 to start standalone Rust ports. No CPU-limit/GC setting changed.
- Removed the unused previous Portfolio image and the trial tag after verifying container refs;
  the live image remains `apps-portfolio:local`. All temporary candidates/listeners were removed.

### Portfolio scanner CPU (2026-10-17, Codex — deployed and verified)
- Deployed **`33fbd4d`**. A live 30 s sample after QA browsers closed had 22 origin requests (18 404s)
  and 17.6% mean CPU. Config/secret-file scans were repeatedly invoking expensive localized Next 404s.
  The Portfolio-only NPM guard now returns cheap 404s for confirmed scanner paths, without a Next call.
- Controlled 20-request origin samples before/after used **1877 → 85 ms backend CPU**, with median
  elapsed request **54.5 → 17.4 ms**, including local curl/TLS overhead and any concurrent traffic.
  This measures scanner rejection, not general page speed or guaranteed total idle CPU.
- `nginx -t` passed. The targeted NPM update preserved all existing host settings and saved a private
  rollback config at `/opt/apps/backups/config/npm-portfolio-20261017T164703Z.json`. The guard is also
  included by `deploy/apps/npm-hosts.py` so future host regeneration retains it.
- Chromium desktop and WebKit/iPhone checks passed after deployment for TH/EN/JA SSR/search/article
  navigation, images and studio sign-in; no overflow, runtime errors, genuine 5xx or real analytics
  writes. No app/container restart, forecast, Cloudflare/DNS/certificate change or real notification.

### Next + Bun + Elysia rollout (2026-10-17, Codex — deployed and verified)
- Owner expanded the Portfolio trial to all five Next web apps and requested a circular triangular
  Next/Bun/Elysia icon in Dock. Subsequently the owner authorized Rust for the weather HTTP API,
  retaining Python science, and explicitly deferred gRPC until later (HTTP/2).
- Deployment infrastructure/Dock/weather web: **`649f685`** on this branch. App sources on `main`:
  Portfolio **`df6cac8`**, Spent/Cost **`80c6c85`**, Drive Music **`aec9de3`**, Whiteboard **`481eb59`**.
  Portfolio's original Bun/Elysia API change was `2b6ecaa`; runtime/cache commits here were `66f982f`
  and **`91d1142`**. All source changes have been pushed.
- Initial Bun rollout containers: `apps-portfolio-19`, `apps-expenses-21`, `apps-whiteboard-9`,
  `apps-drive-music-16`, **`thai-weather-web-45`**, all passed Docker health and a direct Bun GET of
  `/api/healthz`. All five production builds and rollouts completed under one SSH batch holding
  `/run/apps-autodeploy.lock`; unmodified reminders/rooms/sync/services were not rebuilt or restarted.
- Elysia routes: Portfolio search/dependency health/liveness; Spent/Cost dependency health/liveness;
  Drive Music authenticated five-minute Party Play token/liveness; Whiteboard liveness (its existing
  Yjs backend already uses Elysia); weather web machine text/RSS/liveness. The browser's weather
  `/api/v1` requests retain the existing Next rewrite (now to Rust). No extra network hop was added
  between Next and its in-process Elysia routes.
- **Portfolio cache/CPU:** the existing `apps_portfolio-cache` was root-owned. Repaired it and added
  owned image-cache directories to both runtime targets; repaired the other three app cache volumes
  before migrating. Confirmed an optimized image changes MISS → HIT, drops from ~487 ms to 5–17 ms,
  and writes files as UID 1000. The broken process had repeated EACCES/unhandled-rejection logs and
  CPU snapshots of 4–47%; post-repair idle snapshots were ~0.4–1%. An isolated Bun browser/profile
  run returned to ~0.5–0.8% after navigation bursts (up to ~34%). The old health check rendered `/`
  every 30 s; `/api/healthz` removes that repeated SSR/database work. Do not describe Bun as using
  zero idle CPU or claim all observed spikes were caused only by the cache error.
- **Measured tradeoff:** the earlier controlled origin trial measured roughly 7% less request CPU
  time for Bun + Elysia, but ~114 MiB more sampled working memory than Node. Median latency changes
  varied by route. The historical report is WebProfile `docs/runtime-trial-2026-10-17.md`; its original
  instruction to limit rollout to Portfolio predates the owner's later request to migrate all apps.
- Dock's composite mark uses the same **20×20 px** footprint, three overlapping circles in a triangle,
  one accessible label and the official Elysia SVG. It appears only when the known Next container's
  image has `com.chakkrit.stack=next-bun-elysia`; older Node images keep the old mark. The API's Rust
  mark is tied to its actual `rust-python` label. Production Chromium and WebKit/iPhone checks
  passed in light/dark themes, including exact dimensions, loaded SVGs, accessible labels and no
  horizontal overflow.
- Local validation passed: weather frontend TypeScript, **79 Vitest tests**, production build;
  Portfolio **25 tests on Node and Bun**, TypeScript and changed-file ESLint; Spent/Cost TypeScript,
  **91 Vitest tests**, changed-file ESLint and build; Drive Music TypeScript, **354 tests** across the
  existing suite and updated API tests, changed-file ESLint and build; Whiteboard TypeScript, ESLint,
  design checks, build and a Bun Elysia liveness check. New API tests also passed with Vitest on Bun.
  Tests mock external auth/data and send no reminders, chat posts or real pushes/e-mails.
- All five public hosts advertise `alt-svc: h3=":443"`. This is user ↔ Cloudflare HTTP/3, not HTTP/3
  to the VPS. Cloudflare's native gRPC proxy requires TLS/HTTP/2; browser gRPC needs a web-compatible
  client/proxy. Existing HTTP/JSON and WebSocket protocols have not been replaced. No DNS, certificate,
  VPS plan or Cloudflare security setting was changed. The owner has deferred gRPC implementation.
- Before rollout, backup bundle `chakkritton-server-backup-20261016-2202.zip` (127,918,989 bytes) existed.
  Weather API start time `2026-10-16T19:10:35.011691526Z` was unchanged after rollout. All five Next
  containers were healthy, with zero restarts/OOMs and no recent EACCES or unhandled rejections.
  Exact temporary pre-migration image tags were checked and were already absent at cleanup.
- Production browser checks passed in Chromium desktop and WebKit/iPhone emulation: Portfolio
  TH/EN/JA search → article and studio sign-in; Expenses public health/auth gates; Drive public routes
  and anonymous token denial; Whiteboard landing; Weather map, TH/EN city search, API rewrites,
  machine text/RSS and generated OG image. No horizontal overflow, runtime errors or genuine 5xx.
  Analytics/chat writes and Cloudflare telemetry were stubbed. Expected Speed Brain prefetch refusals
  were identified by their specific headers, not ignored as generic 503s.
- An isolated, network-disabled production Drive container verified a synthetic NextAuth session →
  Elysia token, SHA-256 room ID, HS256 signature and 300 s expiry; anonymous access returned 401.
  A fresh disposable cache volume verified UID/GID 1000 image-cache writes and was removed. Portfolio
  optimized-image requests were HIT after rollout. No real Google data, notifications or forecast runs.
- Portfolio's scanner-traffic guard and private image-source route are documented separately above.
  The Next runtime rollout itself is complete. Bun 1.4.3 was released on 2026-10-10 and is too young
  for the 14-day dependency rule until 2026-10-24.

Everything moved off Vercel / Workers / Supabase DB to the VPS (2026-10-15). Since then: status page back on
Cloudflare with the VPS health endpoint and e-mail fallback; VPS upgraded to 6 GB (swap use 670 MB → 0) and
swappiness 10; test-notification buttons removed from all apps; Thai Weather got PM2.5 station dots,
10-day/details panel, free API + docs, verification page with MLP progress, self-hosted IBM Plex (FCP 3.6 →
1.2 s), accessibility 100; Portfolio hero images re-encoded and cached a month; Drive Music contrast/landmark
fixes; Dock page-shaped skeletons, backup renaming; skeleton fixes in Thai Weather and Portfolio;
bottom-nav scroll-to-top in all apps; Lighthouse accessibility + agentic browsing 100 on every site;
map page server-rendered (LCP 5.7 → ~2–3.7 s); Bot Fight Mode off (best practices 100); Portfolio DB pool capped;
Spent/Cost auth via getClaims; gust/visibility estimates; PM2.5 forecast map (SILAM) as its own view —
picking a weather layer leaves it, the legend and hover switch to PM2.5.
`git log` in each repo has the details and the reasons.

### Dock shared overview time axis (2026-10-17, Codex)
- Deployed `f6504b8`: all metric charts use the original bucket range and the same Bangkok
  wall-clock ticks for a given width. Missing initial history stays blank, including in compact
  container charts, so selecting 1 h / 24 h / 7 d preserves that range across the whole overview.
- Rebinned traffic columns occupy their actual time intervals on that scale. Their drawing,
  pointer selection and crosshair still share one centre; a partial final bucket has the correct
  width and tooltip duration. Daily visitor/report charts retain their real date labels at column
  centres (the 15th still identifies the 328-view column).
- Reproduced the old mismatch before testing all chart types, missing history/gaps, partial bins,
  resize, theme changes and 1/2/7/30/90-day reports locally. Read-only production checks passed for
  all 11 full-size charts and 44 compact charts in all three ranges, in Chromium desktop and WebKit
  iPhone emulation (also with a New York device zone). Verified mouse/touch selection, daily dates,
  no horizontal overflow or runtime errors, and the served script's hash. Chat was stubbed and
  browser writes blocked. Static rollout only; Dock/API start times unchanged, no extra forecast.

### Dock chart dates (2026-10-17, Codex)
- Deployed `318a862`: column-axis labels now sample actual bucket timestamps and use the same
  centres as the columns, crosshair and tooltip. The old interpolated axis labels could put a
  Thursday 15th column above a Wednesday 14th label. Labels include all seven days when space
  permits and select fewer real buckets on a narrow screen; one/two-day charts show dates too.
- Chart axis, tooltip and table timestamps explicitly use `Asia/Bangkok`, matching the analytics
  day's definition even when the device is set to another time zone. Line/area/stack axis geometry
  remains continuous in time.
- Reproduced the old mismatch and checked weekly/single/two-day charts, missing dates, rebinned
  history and resize in Chromium/WebKit with Bangkok, UTC and New York device zones. Read-only
  production checks passed for every displayed label on daily visitors, proxy requests and HTTP
  status charts; the 15th label and tooltip both identify the 328-view column. Static rollout only,
  no service restart, extra forecast or real notification.

### Dock column-chart alignment (2026-10-17, Codex)
- Deployed `f9831e3`: `deploy/dock/www/charts.js` now uses one per-point x coordinate for drawing
  columns, pointer hit-testing and the crosshair/tooltip anchor. Columns occupy equal-width slots;
  the old time-axis positions put the guide off-centre, especially near the first/last column and
  in reports with missing days. Line/area/stack charts keep their time-axis positions.
- Verified syntax and reproduced the old offset before checking single/two/many columns, stacked
  bars, irregular days, missing initial history, rebinned traffic, keyboard, touch, resize and theme
  changes in Chromium and WebKit iPhone emulation. Read-only production checks passed on the traffic,
  HTTP-status and daily visitor charts after signing in with the Keychain credential held in memory.
  The served script matched the tested file; chat access and browser mutations were blocked.
- Rolled out through the existing static directory mount with one locked `git pull`; Dock and the
  weather API were not restarted. No forecast run or real notification was triggered.

### Status coverage (2026-10-17, Codex)
- The status Worker now lists **Thai Weather** and **Thai Weather API** in their own group (13 checks
  total). Every five minutes it reads the public `/` and `/api/v1/health` endpoints separately, with
  the existing transient retry and two-failure incident threshold. API liveness is independent of a
  forecast job failing; these GET requests never trigger a forecast or use the Open-Meteo quota.
- Deployed commit `7729f55` to the existing Cloudflare Worker `status` (version
  `e0bd62a4-20e0-46d6-b050-dada48308b26`). The same KV namespace retains all existing uptime history;
  the new checks start without historical data. No VPS service or weather API was restarted.
- Validation: **69 Bun tests passed**, one pre-existing skip; status TypeScript and Wrangler dry-run
  passed. Notifications in tests were mocked; no test alert was sent to Dock, push or e-mail.
- The normal cron's first results at **08:10 Bangkok** marked both new checks up (web 862 ms, API
  878 ms). Production Chromium/WebKit iPhone emulation and desktop checks passed: two separate rows,
  no horizontal overflow, and only today's new uptime bars populated.

### Also on 2026-10-17 (Claude, after Codex hit its usage limit)
- Codex's last commit `a56b29b` (search results above the phone keyboard, no input outline, the locate
  button as an icon in the right-hand group) was pushed but not deployed; deployed and checked on an
  iPhone 13 emulation (search → pick → point forecast opens).
- PM2.5 forecast adjusted to the stations; forecast runs ask for 10 Open-Meteo variables (surface
  pressure now from the cell's height). See §2 and §5.

### Delivered and verified on production (2026-10-17)
- **Deployed code**: Thai Weather `1c958e9` on `claude/vigilant-ride-i3yr1m`; Drive Music `37988cf`
  on `main`. Thai Weather API/verify were updated once, the weather web and Drive Music rolled out
  without downtime, and the normal Drive Music deploy rebuilt the Bun services and backup image.
  All affected containers were running and their configured health checks passed after rollout;
  `apps-autodeploy.timer` remained active.
- **City search in the weather app**: `PlaceSearch.tsx` on the map, Thai/English with keyboard and touch
  selection, debounced/abortable requests, flies to the result and opens its point forecast. The local
  GeoNames index contains 88,259 places (77 provinces, 928 districts); `GET /api/v1/places?q=` returns up
  to 10 exact/prefix/contains matches under the existing API rate limit, independently of forecast runs.
  GeoNames credit is in the UI/API; `/developers` documents the endpoint. Regenerate with
  `backend/scripts/build_places.py` using a dump outside the repo; see `backend/app/data/places.md`.
- **Drive Music skeletons**: `LoadingSkeletons.tsx` covers the session gate, route transitions, Drive
  folder/track fetches, playlists and the local library. IndexedDB readiness prevents false empty or
  missing-playlist states; previous folder rows are hidden while fetching. Reduced motion is supported.
  Verified production builds and unit tests, plus Chromium/WebKit iPhone emulation and desktop layouts;
  Drive tests use mocked auth and file responses, never the owner's real Google data.
- **Validation**: backend Ruff lint/format and **258 pytest tests**; weather frontend TypeScript,
  **77 Vitest tests** and production build; Drive Music TypeScript, **349 Vitest tests**, ESLint on
  changed files and production build. Total: **684 passing tests**.
- **Production browser checks**: Chromium and WebKit with iPhone 13 emulation, plus desktop layouts.
  Weather checks covered Thai/English queries, keyboard and touch selection, visible map pins above
  the forecast sheet, empty/error states, clearing, Escape, stale-request cancellation and the 16 px
  input. Drive checks covered five route skeletons, light/dark layouts, reduced motion, policy links,
  folder loading, hidden previous-folder rows and the final empty state. Drive auth and file responses
  were mocked; a physical iPhone with the real Google session and home-screen PWA still needs the
  owner's check (see §7). Test analytics were blocked and tests sent no real notifications.
- **Forecast quota and cleanup**: no extra forecast was requested. The run remained
  `20261016T1200Z-open-meteo` before/after rollout and production checks. Unused replaced weather images
  were removed; the app deploy ran its dangling-image cleanup and builder-cache prune
  (`--keep-storage 3gb`). The downloaded GeoNames dump and temporary Drive Music validation checkout
  were removed.
- **Local Drive Music checkout**: sibling `../drive-music-player` is the `Drive-Music-Web` repository;
  it was fast-forwarded to `37988cf` and is clean. Existing untracked files in Thai Weather
  (`frontend/AGENTS.md`, `frontend/CLAUDE.md`, `frontend/supabase/`, `supabase/`) were left untouched.
