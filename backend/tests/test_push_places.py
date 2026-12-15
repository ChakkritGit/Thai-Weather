"""Several places per device, tomorrow's PM2.5 alert and the morning summary (2026-12-15)."""

import sqlite3
from datetime import UTC, datetime, timedelta

import numpy as np
import pytest

from app.core.grid import FINE_GRID
from app.extras.pmforecast import Field
from app.push import morning as morning_mod
from app.push import store as store_mod
from app.push.dispatcher import morning_due
from app.push.heat import HeatSource
from app.push.pm import PmSource, level
from app.push.pm import outlook as pm_outlook
from app.push.store import MAX_PLACES, PlaceIn, Prefs, PushError, SubscriptionStore

from .test_push import FCM, LAT, LON, T0, Env, _creds

WORK = (13.8, 100.55)  # inside the test radar coverage, a different ~1 km cell
OFF = {"storm": False, "heavy_rain": False, "cyclone": False}


def _place(lat=LAT, lon=LON, label="บ้าน", **prefs):
    return PlaceIn(lat, lon, label, Prefs(**prefs))


# ------------------------------------------------------------------ store
def test_places_keep_ids_and_history_and_moves_reuse_ids(tmp_path):
    store = SubscriptionStore(tmp_path)
    p, a = _creds()
    home, work = store.save(FCM, p, a, [_place(), _place(*WORK, "ที่ทำงาน")], Prefs(quiet_start=23, quiet_end=5))
    assert home.device == work.device and home.id != work.id and store.count() == 1
    assert (work.prefs.quiet_start, work.prefs.quiet_end, work.prefs.morning_at) == (23, 5, 390)
    store.record_sent(work.id, "heat", 1000.0, 2)

    # reorder and rename: same spots keep their ids and alert history
    again = store.save(FCM, p, a, [_place(*WORK, "ออฟฟิศ"), _place()], Prefs())
    assert [s.id for s in again] == [work.id, home.id] and again[0].label == "ออฟฟิศ"
    assert again[0].last_sent == {"heat": [1000.0, 2]}

    # moving the office reuses its id with a fresh history; the device row follows the first place
    moved = store.save(FCM, p, a, [_place(15.0, 101.0, "ออฟฟิศ"), _place()], Prefs())
    assert moved[0].id == work.id and moved[0].last_sent == {}
    assert len(store.all()) == 2

    assert store.delete(home.device) and store.all() == [] and store.count() == 0


def test_place_count_and_duplicates_are_checked(tmp_path):
    store = SubscriptionStore(tmp_path)
    p, a = _creds()
    too_many = [_place(13.0 + i / 10, 100.0) for i in range(MAX_PLACES + 1)]
    with pytest.raises(PushError):
        store.save(FCM, p, a, too_many, Prefs())
    with pytest.raises(PushError):
        store.save(FCM, p, a, [], Prefs())
    with pytest.raises(PushError):
        store.save(FCM, p, a, [_place(13.751, 100.5), _place(13.749, 100.5)], Prefs())  # same ~1 km cell
    assert len(store.save(FCM, p, a, too_many[:MAX_PLACES], Prefs())) == MAX_PLACES


def test_a_device_from_before_places_becomes_one_place(tmp_path):
    db = sqlite3.connect(tmp_path / "subscriptions.sqlite")
    db.execute(store_mod._SCHEMA)
    db.execute(
        "INSERT INTO subscriptions (id, endpoint, p256dh, auth, lat, lon, label, created, last_seen, heat, last_sent)"
        " VALUES ('dev1', 'https://fcm.googleapis.com/x', 'p', 'a', 13.75, 100.5, 'บ้าน', 0, 0, 1,"
        " '{\"heat\": [5.0, 2]}')"
    )
    db.commit()
    db.close()
    (sub,) = SubscriptionStore(tmp_path).all()
    assert (sub.id, sub.device, sub.label, sub.prefs.heat, sub.prefs.pm25) == ("dev1", "dev1", "บ้าน", True, False)
    assert sub.last_sent == {"heat": [5.0, 2]} and sub.prefs.morning_at == 390
    assert len(SubscriptionStore(tmp_path).all()) == 1  # adopted once


# ------------------------------------------------------------------ dispatch to several places
def test_each_place_gets_its_own_alert_and_a_gone_device_goes_whole(tmp_path, monkeypatch):
    from app.push.sender import PushGone

    env = Env(tmp_path, monkeypatch)
    p, a = _creds()
    env.store.save(FCM, p, a, [_place(), _place(*WORK, "ที่ทำงาน")], Prefs())
    env.result = {
        "now": {"class": "thunderstorm", "max_dbz": 50},
        "eta_rain": None,
        "eta_storm": None,
        "nearest": None,
        "motion": {"speed_kmh": 0, "heading_deg": None},
    }
    assert env.run()["sent"] == 2
    tags = {c[1]["tag"] for c in env.sender.calls}
    bodies = sorted(c[1]["body"].split(" · ")[0] for c in env.sender.calls)
    assert len(tags) == 2 and bodies == ["ที่ทำงาน", "บ้าน"]

    env.sender.error = PushGone("410")
    env.now += timedelta(hours=4)
    env.refresh()
    assert env.run()["removed"] == 2 and env.store.count() == 0 and env.store.all() == []


# ------------------------------------------------------------------ PM2.5 outlook
PM_HOURS = [T0 + timedelta(hours=h) for h in range(48)]  # T0 = 13:00 Bangkok, 9 Oct
TOMORROW = [t for t in PM_HOURS if (t + timedelta(hours=7)).day == 10]


def _pm(base: float, peak: float | None = None, peak_at: datetime | None = None) -> list[float]:
    return [peak if peak_at is not None and t == peak_at else base for t in PM_HOURS]


@pytest.mark.parametrize(("ug", "lvl"), [(15.0, 1), (15.1, 2), (37.5, 3), (37.6, 4), (75.0, 4), (75.1, 5)])
def test_pm_levels_follow_the_pcd_bands(ug, lvl):
    assert level(ug) == lvl


def test_pm_outlook_is_tomorrows_mean():
    peak_at = TOMORROW[7]  # 07:00 Bangkok
    o = pm_outlook(PM_HOURS, _pm(45.0, 90.0, peak_at), T0)
    assert (o.level, o.tier, o.peak, o.peak_time) == (4, 1, 90.0, peak_at)
    assert o.mean == pytest.approx(45.0 + 45.0 / 24, abs=0.05)
    assert pm_outlook(PM_HOURS, _pm(80.0), T0).tier == 2
    assert pm_outlook(PM_HOURS, _pm(30.0, 200.0, peak_at), T0) is None  # one bad hour is not a bad day
    assert pm_outlook(PM_HOURS[:20], _pm(80.0)[:20], T0) is None  # tomorrow barely covered


def _field(ug: float, created: datetime) -> tuple[Field, datetime]:
    grid = np.full((len(PM_HOURS), 10, 10), ug, dtype=np.uint8)
    return Field(13.0, 100.0, 0.2, 0.2, PM_HOURS, grid), created


class PmEnv(Env):
    def __init__(self, tmp_path, monkeypatch):
        super().__init__(tmp_path, monkeypatch)
        self.now = T0 + timedelta(hours=5)  # 18:00 Bangkok
        self.pm_value = 60.0
        self.dispatcher.pm = PmSource(lambda: _field(self.pm_value, self.now - timedelta(hours=1)))

    def pm_sub(self, endpoint=FCM, **prefs):
        return self.subscribe(endpoint, prefs=Prefs(**OFF, pm25=True, **prefs))


@pytest.fixture
def penv(tmp_path, monkeypatch):
    return PmEnv(tmp_path, monkeypatch)


def test_pm_alert_goes_out_in_the_evening_once(penv):
    penv.subscribe("https://fcm.googleapis.com/no-pm")
    penv.pm_sub()
    stats = penv.dispatcher.run_pm()
    assert stats["subscriptions"] == 1 and stats["sent"] == 1
    _, payload, ttl, urgent = penv.sender.calls[0]
    assert payload["title"] == "พรุ่งนี้ฝุ่น PM2.5 เริ่มมีผลกระทบต่อสุขภาพ"
    assert payload["body"] == (
        "บ้าน · คาดเฉลี่ยทั้งวันราว 60 µg/m³ หนักสุดราว 60 µg/m³ ช่วง 00:00 น. · ลดเวลาอยู่กลางแจ้งและใส่หน้ากากกันฝุ่น"
    )
    assert payload["kind"] == "pm25" and ttl == 6 * 3600 and urgent is False
    penv.now += timedelta(hours=1)
    assert penv.dispatcher.run_pm()["sent"] == 0  # once an evening
    penv.pm_value = 90.0
    assert penv.dispatcher.run_pm()["sent"] == 1  # unless it gets worse


def test_pm_alert_waits_for_the_evening_and_honours_quiet_hours(penv):
    penv.pm_sub(quiet_start=17, quiet_end=19)
    penv.now = T0  # 13:00
    assert penv.dispatcher.run_pm()["subscriptions"] == 0
    penv.now = T0 + timedelta(hours=5)  # 18:00, quiet
    assert penv.dispatcher.run_pm()["sent"] == 0
    penv.now = T0 + timedelta(hours=6)  # 19:00
    assert penv.dispatcher.run_pm()["sent"] == 1
    penv.now = T0 + timedelta(hours=9, minutes=30)  # 22:30: too late for anything new
    assert penv.dispatcher.run_pm()["subscriptions"] == 0


def test_pm_alert_needs_a_fresh_field_and_a_bad_day(penv):
    penv.pm_sub()
    penv.pm_value = 30.0
    assert penv.dispatcher.run_pm()["sent"] == 0
    penv.pm_value = 60.0
    penv.dispatcher.pm = PmSource(lambda: _field(60.0, penv.now - timedelta(hours=10)))
    assert penv.dispatcher.run_pm()["field_ok"] is False
    penv.dispatcher.pm = PmSource(lambda: None)
    assert penv.dispatcher.run_pm()["sent"] == 0 and penv.sender.calls == []


# ------------------------------------------------------------------ morning summary
DAWN = datetime(2026, 10, 9, 23, 30, tzinfo=UTC)  # 06:30 Bangkok, 10 Oct
DAY_HOURS = [DAWN.replace(minute=0) + timedelta(hours=h) for h in range(-1, 30)]


def _local(t: datetime) -> int:
    return (t + timedelta(hours=7)).hour


def _day(**over) -> dict[str, list[float]]:
    """A dry, hot day: 26 °C at 06:00 up to 35 °C at 14:00, heat index 3 °C above."""
    temp = [26.0 + 9.0 * max(0.0, 1 - abs(_local(t) - 14) / 8) for t in DAY_HOURS]
    out = {
        "temp": temp,
        "heat": [v + 3.0 for v in temp],
        "rain": [0.0] * len(DAY_HOURS),
        "pop": [5.0] * len(DAY_HOURS),
        "storm": [0.0] * len(DAY_HOURS),
        "cloud": [20.0] * len(DAY_HOURS),
    }
    for layer, hours, value in over.get("set", []):
        for i, t in enumerate(DAY_HOURS):
            if _local(t) in hours and (t + timedelta(hours=7)).day == 10:
                out[layer][i] = value
    return out


class LayerRun:
    def __init__(self, layers, created=DAWN - timedelta(hours=2), times=DAY_HOURS):
        self.meta = {"created": created.isoformat()}
        self.times = times
        self.fine_grid = FINE_GRID
        self.layers = layers

    def series(self, res, layer, iy, ix):
        return self.layers[layer]


def test_morning_outlook_reads_the_rest_of_today():
    day = morning_mod.outlook(DAY_HOURS, _day(), DAWN)
    assert (day.tmin, day.tmax, day.rain, day.pm25) == (26.0, 35.0, None, None)
    wet = _day(set=[("pop", range(15, 18), 70.0), ("rain", range(15, 18), 2.0), ("storm", [16], 60.0)])
    day = morning_mod.outlook(DAY_HOURS, wet, DAWN)
    assert day.rain == "thunderstorm" and (_local(day.rain_from), _local(day.rain_to)) == (15, 17)
    assert day.pop_max == 70.0
    late = DAWN + timedelta(hours=13)  # 19:30: under six hours of today left
    assert morning_mod.outlook(DAY_HOURS, _day(), late) is None


def test_morning_wording():
    from app.push import messages as msg

    wet = _day(set=[("pop", range(15, 18), 70.0), ("rain", range(15, 18), 2.0), ("heat", [13], 43.0)])
    pm = (DAY_HOURS, [42.0] * len(DAY_HOURS))
    body = msg.morning_body(morning_mod.outlook(DAY_HOURS, wet, DAWN, pm))
    assert body == (
        "26–35°C · ฝนช่วง 15:00–18:00 น. (โอกาส 70%)\n"
        "ดัชนีความร้อนสูงสุดราว 43°C ช่วง 13:00 น.\n"
        "ฝุ่น PM2.5 เฉลี่ยราว 42 µg/m³ (เริ่มมีผลกระทบต่อสุขภาพ)"
    )
    assert msg.morning_body(morning_mod.outlook(DAY_HOURS, _day(), DAWN)) == "26–35°C · ไม่น่ามีฝน"
    assert msg.morning_title("บ้าน") == "อากาศวันนี้ · บ้าน" and msg.morning_title("") == "อากาศวันนี้"


class MorningEnv(Env):
    def __init__(self, tmp_path, monkeypatch):
        super().__init__(tmp_path, monkeypatch)
        self.now = DAWN
        self.forecast = LayerRun(_day())
        self.dispatcher.heat = HeatSource(lambda: self.forecast, timedelta(hours=13))

    def morning_sub(self, endpoint=FCM, **prefs):
        return self.subscribe(endpoint, prefs=Prefs(**OFF, morning=True, **prefs))


@pytest.fixture
def menv(tmp_path, monkeypatch):
    return MorningEnv(tmp_path, monkeypatch)


def test_morning_summary_once_a_day_at_its_time_even_in_quiet_hours(menv):
    menv.subscribe("https://fcm.googleapis.com/no-summary")
    menv.morning_sub(quiet_start=22, quiet_end=7)
    stats = menv.dispatcher.run_morning()
    assert stats["subscriptions"] == 1 and stats["sent"] == 1
    _, payload, ttl, _ = menv.sender.calls[0]
    assert payload["title"] == "อากาศวันนี้ · บ้าน" and payload["kind"] == "morning" and ttl == 2 * 3600
    menv.now += timedelta(minutes=5)
    assert menv.dispatcher.run_morning()["subscriptions"] == 0
    menv.now += timedelta(days=1)
    menv.forecast = LayerRun(_day(), created=menv.now, times=[t + timedelta(days=1) for t in DAY_HOURS])
    assert menv.dispatcher.run_morning()["sent"] == 1


def test_morning_summary_window_and_missing_run(menv):
    sub = menv.morning_sub(morning_at=7 * 60)
    assert not morning_due(sub, DAWN)  # 06:30, set for 07:00
    assert morning_due(sub, DAWN + timedelta(minutes=30))
    assert morning_due(sub, DAWN + timedelta(minutes=89))
    assert not morning_due(sub, DAWN + timedelta(minutes=90))  # an hour late: skip the day
    menv.now = DAWN + timedelta(minutes=30)
    menv.forecast = None
    assert menv.dispatcher.run_morning()["sent"] == 0
    menv.forecast = LayerRun(_day())
    menv.now += timedelta(minutes=5)
    assert menv.dispatcher.run_morning()["sent"] == 1  # a run that turns up later in the hour still counts
