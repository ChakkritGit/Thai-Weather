"""The morning summary: the rest of today at one place, from the latest forecast run (and PM2.5).

``outlook`` is pure so the window and the rain wording rules are unit-tested without a run on disk.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta

from ..extras.conditions import WET, from_forecast
from .pm import day_mean, local_date

BANGKOK = timedelta(hours=7)
LAYERS = ("temp", "heat", "rain", "pop", "storm", "cloud")
MIN_HOURS = 6  # too little of today left in the run: send nothing
HEAT_NOTE = 41.0  # heat index worth a line ("danger" on the heat scale)
RAIN_RANK = {"drizzle": 0, "rain": 0, "heavy_rain": 1, "thunderstorm": 2}
RAIN_KIND = ("rain", "heavy_rain", "thunderstorm")


@dataclass(frozen=True)
class Today:
    tmin: float
    tmax: float
    heat_max: float
    heat_time: datetime
    pop_max: float
    rain: str | None  # "rain" | "heavy_rain" | "thunderstorm"; None when no hour looks wet
    rain_from: datetime | None
    rain_to: datetime | None  # the last wet hour
    pm25: float | None  # mean µg/m³ over the local day


def _ok(v: float | None) -> bool:
    return v is not None and math.isfinite(v)


def outlook(
    times: list[datetime],
    series: dict[str, list[float]],
    now: datetime,
    pm: tuple[list[datetime], list[float]] | None = None,
) -> Today | None:
    """From the current hour to local midnight, or None when the run covers too little of it."""
    end_day = local_date(now)
    idx = [
        i
        for i, t in enumerate(times)
        if t > now - timedelta(hours=1) and local_date(t) == end_day and all(_ok(series[k][i]) for k in LAYERS)
    ]
    if len(idx) < MIN_HOURS:
        return None
    temps = [series["temp"][i] for i in idx]
    hi = max(idx, key=lambda i: series["heat"][i])
    wet = [
        (i, c)
        for i in idx
        if (c := from_forecast(series["rain"][i], series["pop"][i], series["storm"][i], series["cloud"][i])) in WET
    ]
    rain = RAIN_KIND[max(RAIN_RANK[c] for _, c in wet)] if wet else None
    pm_mean = None
    if pm is not None:
        day = day_mean(pm[0], pm[1], end_day)
        pm_mean = round(day[0], 1) if day else None
    return Today(
        tmin=min(temps),
        tmax=max(temps),
        heat_max=series["heat"][hi],
        heat_time=times[hi],
        pop_max=max(series["pop"][i] for i in idx),
        rain=rain,
        rain_from=times[wet[0][0]] if wet else None,
        rain_to=times[wet[-1][0]] if wet else None,
        pm25=pm_mean,
    )
