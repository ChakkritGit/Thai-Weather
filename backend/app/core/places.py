"""Offline GeoNames search; cached independently of forecast runs and external services."""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass
from functools import cache, lru_cache
from pathlib import Path

import numpy as np

ATTRIBUTION = {"name": "GeoNames", "url": "https://www.geonames.org/", "license": "CC BY 4.0"}
NON_SEARCH = re.compile(r"[^a-z0-9\u0e00-\u0e7f]")
# A kind's position is also its order among results that match equally well.
KINDS = ("place", "province", "district")
NO_NAME = ("", "")


def normalise(text: str) -> str:
    """Ignore Latin accents, case and separators while preserving Thai vowel/tone marks."""
    return NON_SEARCH.sub("", unicodedata.normalize("NFKD", text.casefold()))


@dataclass(frozen=True)
class Index:
    """The 88k places as flat arrays: about 20 MB, where one Python object per field took 108 MB of the worker."""

    keys: np.ndarray  # each place's distinct normalised names, the places in file order
    key_place: np.ndarray  # the place row of each key
    ids: np.ndarray
    names_th: np.ndarray
    names_en: np.ndarray
    lat: np.ndarray
    lon: np.ndarray
    kind: np.ndarray  # index into KINDS
    population: np.ndarray
    province: np.ndarray  # row in admin
    district: np.ndarray
    admin: tuple[tuple[str, ...], ...]  # (th, en) names of provinces and districts; row 0 is none


@cache
def _index() -> Index:
    data = json.loads((Path(__file__).resolve().parents[1] / "data" / "places.json").read_text(encoding="utf-8"))
    admin: dict[tuple[str, ...], int] = {NO_NAME: 0}
    keys, key_place, ids, th, en, lat, lon, kind, population, province, district = ([] for _ in range(11))
    for row, p in enumerate(data["places"]):
        for k in dict.fromkeys(normalise(n) for n in (p[1], p[2], *p[9]) if n):
            keys.append(k)
            key_place.append(row)
        ids.append(p[0])
        th.append(p[1])
        en.append(p[2])
        lat.append(p[3])
        lon.append(p[4])
        kind.append(1 if p[5] == "ADM1" else 2 if p[5] == "ADM2" else 0)
        population.append(p[8])
        province.append(admin.setdefault(tuple(data["provinces"].get(p[6], NO_NAME)), len(admin)))
        district.append(admin.setdefault(tuple(data["districts"].get(f"{p[6]}.{p[7]}", NO_NAME)), len(admin)))
    text = np.dtypes.StringDType()
    return Index(
        keys=np.array(keys, dtype=text),
        key_place=np.array(key_place, dtype=np.int32),
        ids=np.array(ids, dtype=np.int64),
        names_th=np.array(th, dtype=text),
        names_en=np.array(en, dtype=text),
        lat=np.array(lat, dtype=np.float64),
        lon=np.array(lon, dtype=np.float64),
        kind=np.array(kind, dtype=np.int8),
        population=np.array(population, dtype=np.int64),
        province=np.array(province, dtype=np.int32),
        district=np.array(district, dtype=np.int32),
        admin=tuple(admin),
    )


@lru_cache(maxsize=256)
def _search(query: str) -> list[dict]:
    if len(query) < 2:
        return []
    ix = _index()
    at = np.strings.find(ix.keys, query)
    hit = np.flatnonzero(at >= 0)
    if not hit.size:
        return []
    # Exact names, then prefixes, then contains; a place counts its best name.
    rank = np.where(ix.keys[hit] == query, 0, np.where(at[hit] == 0, 1, 2)).astype(np.int8)
    best = np.full(len(ix.ids), 3, dtype=np.int8)
    np.minimum.at(best, ix.key_place[hit], rank)
    rows = np.flatnonzero(best < 3)
    # Then places before provinces before districts, towns with known populations first; the id breaks ties.
    order = np.lexsort((ix.ids[rows], -ix.population[rows], ix.kind[rows], best[rows]))
    results = []
    for r in rows[order[:10]].tolist():
        province = ix.admin[ix.province[r]]
        district = ix.admin[ix.district[r]]
        results.append(
            {
                "id": int(ix.ids[r]),
                "name_th": str(ix.names_th[r]),
                "name_en": str(ix.names_en[r]),
                "lat": float(ix.lat[r]),
                "lon": float(ix.lon[r]),
                "kind": KINDS[ix.kind[r]],
                "province_th": province[0],
                "province_en": province[1],
                "district_th": district[0],
                "district_en": district[1],
            }
        )
    return results


def search_places(query: str) -> list[dict]:
    return _search(normalise(query))
