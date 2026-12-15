"""Push subscription storage (SQLite) and the validation applied before anything is stored.

A device (one browser push endpoint) holds up to five places. Only coarse coordinates are kept (rounded
to 0.01 deg, ~1 km) and no account or identity: a device is identified by a random id and authorised by
its own push endpoint + auth secret.
"""

from __future__ import annotations

import hmac
import json
import secrets
import sqlite3
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

MAX_SUBSCRIPTIONS = 5000
MAX_ENDPOINT_LEN = 600
MAX_LABEL_LEN = 60
COORD_DECIMALS = 2

# Push services browsers use.  Anything else is rejected so the server never POSTs to an arbitrary host.
ALLOWED_HOSTS = ("fcm.googleapis.com", "web.push.apple.com", "updates.push.services.mozilla.com")
ALLOWED_SUFFIXES = (".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com")


class PushError(Exception):
    """Raised for rejected requests; ``status`` is the HTTP status the API should answer with."""

    def __init__(self, message: str, status: int = 422) -> None:
        super().__init__(message)
        self.status = status


def validate_endpoint(endpoint: str) -> str:
    if len(endpoint) > MAX_ENDPOINT_LEN:
        raise PushError("endpoint too long")
    try:
        parts = urlsplit(endpoint)
        port = parts.port
    except ValueError:
        raise PushError("invalid endpoint") from None
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443):
        raise PushError("endpoint must be a plain https URL")
    if host not in ALLOWED_HOSTS and not host.endswith(ALLOWED_SUFFIXES):
        raise PushError("unsupported push service")
    return endpoint


MORNING_AT = 6 * 60 + 30  # default daily summary time, minutes after local midnight
MAX_PLACES = 5  # per device; keeps a subscribe body under the API's 4 KB limit


@dataclass(frozen=True)
class Prefs:
    """One place's alert switches plus its device's quiet hours and summary time (shared by all its places)."""

    storm: bool = True
    heavy_rain: bool = True
    cyclone: bool = True
    quiet_start: int = 22  # local (Asia/Bangkok) hour; quiet when start <= hour < end (wraps midnight)
    quiet_end: int = 6
    heat: bool = False  # opt-in: subscriptions made before heat alerts existed stay off
    pm25: bool = False  # opt-in: the evening before a day with unhealthy PM2.5
    morning: bool = False  # opt-in: a summary of the day at ``morning_at``
    morning_at: int = MORNING_AT


@dataclass(frozen=True)
class PlaceIn:
    lat: float
    lon: float
    label: str
    prefs: Prefs  # only the alert switches are read; quiet hours and morning_at belong to the device


@dataclass
class Subscription:
    """One saved place of one device: what the dispatcher alerts for (``id`` is the place's id)."""

    id: str
    endpoint: str
    p256dh: str
    auth: str
    lat: float
    lon: float
    label: str
    prefs: Prefs
    created: float
    last_seen: float
    last_sent: dict[str, list[float]] = field(default_factory=dict)  # alert key -> [unix time, tier]
    device: str = ""  # the device's subscription id (deleted when the push service drops the endpoint)

    def info(self) -> dict:
        """The ``subscription_info`` structure pywebpush expects."""
        return {"endpoint": self.endpoint, "keys": {"p256dh": self.p256dh, "auth": self.auth}}


# The device row keeps the first place's coordinates and switches for databases read by older code; places
# are the source of truth since multi-place subscriptions (2026-12-15).
_SCHEMA = """
CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created REAL NOT NULL,
    last_seen REAL NOT NULL,
    storm INTEGER NOT NULL DEFAULT 1,
    heavy_rain INTEGER NOT NULL DEFAULT 1,
    cyclone INTEGER NOT NULL DEFAULT 1,
    quiet_start INTEGER NOT NULL DEFAULT 22,
    quiet_end INTEGER NOT NULL DEFAULT 6,
    last_sent TEXT NOT NULL DEFAULT '{}',
    heat INTEGER NOT NULL DEFAULT 0
)
"""

_PLACES = """
CREATE TABLE IF NOT EXISTS places (
    id TEXT PRIMARY KEY,
    sub_id TEXT NOT NULL,
    pos INTEGER NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    storm INTEGER NOT NULL,
    heavy_rain INTEGER NOT NULL,
    cyclone INTEGER NOT NULL,
    heat INTEGER NOT NULL,
    pm25 INTEGER NOT NULL,
    morning INTEGER NOT NULL,
    last_sent TEXT NOT NULL DEFAULT '{}'
)
"""

# columns added after the first release: (name, definition) – existing rows get the default
_MIGRATIONS = (("heat", "INTEGER NOT NULL DEFAULT 0"), ("morning_at", f"INTEGER NOT NULL DEFAULT {MORNING_AT}"))

# a device from before places existed becomes one place with the device's id (keeps its tags and cooldowns)
_ADOPT = """
INSERT INTO places (id, sub_id, pos, lat, lon, label, storm, heavy_rain, cyclone, heat, pm25, morning, last_sent)
SELECT s.id, s.id, 0, s.lat, s.lon, s.label, s.storm, s.heavy_rain, s.cyclone, s.heat, 0, 0, s.last_sent
FROM subscriptions s WHERE NOT EXISTS (SELECT 1 FROM places p WHERE p.sub_id = s.id)
"""

_SELECT = (
    "SELECT p.id AS pid, p.lat AS plat, p.lon AS plon, p.label AS plabel, p.storm AS pstorm,"
    " p.heavy_rain AS pheavy, p.cyclone AS pcyclone, p.heat AS pheat, p.pm25, p.morning, p.last_sent AS psent, s.*"
    " FROM places p JOIN subscriptions s ON s.id = p.sub_id"
)


def _row(r: sqlite3.Row) -> Subscription:
    return Subscription(
        id=r["pid"],
        endpoint=r["endpoint"],
        p256dh=r["p256dh"],
        auth=r["auth"],
        lat=r["plat"],
        lon=r["plon"],
        label=r["plabel"],
        prefs=Prefs(
            bool(r["pstorm"]),
            bool(r["pheavy"]),
            bool(r["pcyclone"]),
            r["quiet_start"],
            r["quiet_end"],
            bool(r["pheat"]),
            bool(r["pm25"]),
            bool(r["morning"]),
            r["morning_at"],
        ),
        created=r["created"],
        last_seen=r["last_seen"],
        last_sent=json.loads(r["psent"] or "{}"),
        device=r["id"],
    )


def auth_matches(sub: Subscription, auth: str) -> bool:
    return hmac.compare_digest(sub.auth.encode(), auth.encode())


class SubscriptionStore:
    def __init__(self, directory: Path | str, limit: int = MAX_SUBSCRIPTIONS) -> None:
        path = Path(directory)
        path.mkdir(parents=True, exist_ok=True)
        self.limit = limit
        self._lock = threading.Lock()
        self._db = sqlite3.connect(path / "subscriptions.sqlite", check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        with self._lock:
            self._db.execute(_SCHEMA)
            self._db.execute(_PLACES)
            self._db.execute("CREATE INDEX IF NOT EXISTS places_sub ON places (sub_id)")
            have = {r["name"] for r in self._db.execute("PRAGMA table_info(subscriptions)")}
            for name, definition in _MIGRATIONS:
                if name not in have:
                    self._db.execute(f"ALTER TABLE subscriptions ADD COLUMN {name} {definition}")
            self._db.execute(_ADOPT)
            self._db.commit()

    def close(self) -> None:
        with self._lock:
            self._db.close()

    def count(self) -> int:
        """Devices (the subscription limit counts these, not places)."""
        with self._lock:
            return int(self._db.execute("SELECT COUNT(*) FROM subscriptions").fetchone()[0])

    def all(self) -> list[Subscription]:
        """Every place of every device."""
        with self._lock:
            return [_row(r) for r in self._db.execute(f"{_SELECT} ORDER BY s.id, p.pos")]

    def places(self, sub_id: str) -> list[Subscription]:
        with self._lock:
            return [_row(r) for r in self._db.execute(f"{_SELECT} WHERE s.id = ? ORDER BY p.pos", (sub_id,))]

    def by_endpoint(self, endpoint: str) -> Subscription | None:
        """The device's first place (enough for its id and credentials)."""
        with self._lock:
            r = self._db.execute(f"{_SELECT} WHERE s.endpoint = ? ORDER BY p.pos LIMIT 1", (endpoint,)).fetchone()
        return _row(r) if r else None

    def upsert(
        self, endpoint: str, p256dh: str, auth: str, lat: float, lon: float, label: str, prefs: Prefs
    ) -> Subscription:
        """A device with one place (the pre-2026-12-15 request shape)."""
        return self.save(endpoint, p256dh, auth, [PlaceIn(lat, lon, label, prefs)], prefs)[0]

    def save(self, endpoint: str, p256dh: str, auth: str, places: list[PlaceIn], device: Prefs) -> list[Subscription]:
        """Create a device, or replace the places of the one with this endpoint when the auth secret matches.

        ``device`` supplies the quiet hours and summary time. A place keeps its id and alert history when its
        rounded coordinates are unchanged; a moved place reuses a dropped place's id with a fresh history.
        """
        if not 1 <= len(places) <= MAX_PLACES:
            raise PushError(f"between 1 and {MAX_PLACES} places")
        rounded = [
            PlaceIn(
                round(p.lat, COORD_DECIMALS), round(p.lon, COORD_DECIMALS), p.label.strip()[:MAX_LABEL_LEN], p.prefs
            )
            for p in places
        ]
        if len({(p.lat, p.lon) for p in rounded}) != len(rounded):
            raise PushError("two places at the same spot")
        first = rounded[0]
        now = time.time()
        with self._lock:
            r = self._db.execute("SELECT * FROM subscriptions WHERE endpoint = ?", (endpoint,)).fetchone()
            if r is not None:
                if not hmac.compare_digest(r["auth"].encode(), auth.encode()):
                    raise PushError("subscription belongs to different credentials", 403)
                sub_id = r["id"]
                self._db.execute(
                    "UPDATE subscriptions SET p256dh=?, lat=?, lon=?, label=?, last_seen=?, storm=?, heavy_rain=?,"
                    " cyclone=?, quiet_start=?, quiet_end=?, heat=?, morning_at=? WHERE id=?",
                    (p256dh, first.lat, first.lon, first.label, now, first.prefs.storm, first.prefs.heavy_rain,
                     first.prefs.cyclone, device.quiet_start, device.quiet_end, first.prefs.heat, device.morning_at,
                     sub_id),
                )  # fmt: skip
            else:
                if int(self._db.execute("SELECT COUNT(*) FROM subscriptions").fetchone()[0]) >= self.limit:
                    raise PushError("subscription limit reached", 503)
                sub_id = secrets.token_urlsafe(16)
                self._db.execute(
                    "INSERT INTO subscriptions (id, endpoint, p256dh, auth, lat, lon, label, created, last_seen, storm,"
                    " heavy_rain, cyclone, quiet_start, quiet_end, heat, morning_at)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (sub_id, endpoint, p256dh, auth, first.lat, first.lon, first.label, now, now, first.prefs.storm,
                     first.prefs.heavy_rain, first.prefs.cyclone, device.quiet_start, device.quiet_end,
                     first.prefs.heat, device.morning_at),
                )  # fmt: skip
            old = {
                (o["lat"], o["lon"]): (o["id"], o["last_sent"])
                for o in self._db.execute("SELECT * FROM places WHERE sub_id = ? ORDER BY pos", (sub_id,))
            }
            kept = [old.pop((p.lat, p.lon), None) for p in rounded]
            spare = [pid for pid, _ in old.values()]
            self._db.execute("DELETE FROM places WHERE sub_id = ?", (sub_id,))
            for pos, (p, k) in enumerate(zip(rounded, kept, strict=True)):
                pid, sent = k if k else (spare.pop(0) if spare else secrets.token_urlsafe(16), "{}")
                self._db.execute(
                    "INSERT INTO places (id, sub_id, pos, lat, lon, label, storm, heavy_rain, cyclone, heat, pm25,"
                    " morning, last_sent) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (pid, sub_id, pos, p.lat, p.lon, p.label, p.prefs.storm, p.prefs.heavy_rain, p.prefs.cyclone,
                     p.prefs.heat, p.prefs.pm25, p.prefs.morning, sent),
                )  # fmt: skip
            self._db.commit()
            rows = self._db.execute(f"{_SELECT} WHERE s.id = ? ORDER BY p.pos", (sub_id,)).fetchall()
        return [_row(x) for x in rows]

    def delete(self, sub_id: str) -> bool:
        """Remove a device and all its places (``sub_id`` is the device id, ``Subscription.device``)."""
        with self._lock:
            cur = self._db.execute("DELETE FROM subscriptions WHERE id = ?", (sub_id,))
            self._db.execute("DELETE FROM places WHERE sub_id = ?", (sub_id,))
            self._db.commit()
            return cur.rowcount > 0

    def record_sent(self, place_id: str, key: str, when: float, tier: int) -> None:
        with self._lock:
            r = self._db.execute("SELECT last_sent FROM places WHERE id = ?", (place_id,)).fetchone()
            if r is None:
                return
            sent = json.loads(r["last_sent"] or "{}")
            sent[key] = [when, tier]
            horizon = when - 7 * 86400  # forget alert keys (e.g. finished cyclones) after a week
            sent = {k: v for k, v in sent.items() if v[0] >= horizon}
            self._db.execute("UPDATE places SET last_sent = ? WHERE id = ?", (json.dumps(sent), place_id))
            self._db.commit()
