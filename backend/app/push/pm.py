"""PM2.5 push alerts: the evening before a day whose forecast PM2.5 reaches an unhealthy level.

``outlook`` is pure (times + values + clock in, outlook or None out). ``PmSource`` hands over the SILAM
field adjusted to the latest Air4Thai readings (see ``app/extras/pmforecast.py``) while it is fresh.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from ..extras.pmforecast import Field, point_series

BANGKOK = timedelta(hours=7)
# The PCD's PM2.5 bands (24 h µg/m³): upper bounds of levels 1-4, as frontend/src/lib/pmField.ts
BANDS = (15.0, 25.0, 37.5, 75.0)
ALERT_LEVEL = 4  # "starting to affect health"
MIN_HOURS = 20  # the forecast must cover most of tomorrow
MAX_AGE = timedelta(hours=9)  # three missed 3-hourly refreshes: stop alerting from it


def level(ug: float) -> int:
    """PCD level 1 (very good) .. 5 (affects health)."""
    return 1 + sum(ug > b for b in BANDS)


def local_date(t: datetime) -> date:
    return (t.astimezone(UTC) + BANGKOK).date()


@dataclass(frozen=True)
class PmOutlook:
    mean: float  # µg/m³ over the local day
    peak: float
    peak_time: datetime
    level: int  # PCD level of the mean
    tier: int  # 1 = starting to affect health, 2 = affects health


def day_mean(times: list[datetime], values: list[float], day: date) -> tuple[float, float, datetime, int] | None:
    """(mean, peak, peak time, hours) of one local day, or None without data."""
    pts = [(v, t) for t, v in zip(times, values, strict=True) if local_date(t) == day and v is not None]
    if not pts:
        return None
    peak, when = max(pts, key=lambda p: p[0])
    return sum(v for v, _ in pts) / len(pts), peak, when, len(pts)


def outlook(times: list[datetime], values: list[float], now: datetime) -> PmOutlook | None:
    """Tomorrow (Bangkok) when its mean PM2.5 is forecast at an unhealthy level; None otherwise."""
    day = day_mean(times, values, local_date(now) + timedelta(days=1))
    if day is None or day[3] < MIN_HOURS:
        return None
    mean, peak, when, _ = day
    lvl = level(mean)
    if lvl < ALERT_LEVEL:
        return None
    return PmOutlook(round(mean, 1), round(peak, 1), when, lvl, lvl - ALERT_LEVEL + 1)


class PmSource:
    """The adjusted PM2.5 field and its fetch time, or None while missing or stale."""

    def __init__(self, field: Callable[[], tuple[Field, datetime] | None], max_age: timedelta = MAX_AGE) -> None:
        self.field = field
        self.max_age = max_age

    def usable(self, now: datetime) -> Field | None:
        got = self.field()
        if got is None or now - got[1] > self.max_age:
            return None
        return got[0]

    @staticmethod
    def series(fl: Field, lat: float, lon: float) -> tuple[list[datetime], list[float]] | None:
        values = point_series(fl, lat, lon)
        return (fl.times, values) if values is not None else None
