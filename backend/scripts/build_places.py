"""Build the offline Thai place index from GeoNames (CC BY 4.0).

Download https://download.geonames.org/export/dump/TH.zip outside the repository, then run:
    python scripts/build_places.py /tmp/TH.zip
Only the compact, derived JSON is committed. No network calls are made by the API.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.provinces_meta import PROVINCES_TH  # noqa: E402

SOURCE = "https://download.geonames.org/export/dump/TH.zip"
OUTPUT = Path(__file__).resolve().parents[1] / "app" / "data" / "places.json"
THAI = re.compile(r"[\u0e00-\u0e7f]")
ENGLISH = re.compile(r"[A-Za-z][A-Za-z0-9 .,'()/-]*\Z")
PREFIX = re.compile(r"^(?:Changwat |Amphoe |Khet |จังหวัด|อำเภอ|เขต)\s*")
PROVINCE_NAMES = {re.sub(r"[^a-z]", "", en.lower()): th for th, en in PROVINCES_TH.values()}


def names(row: list[str]) -> tuple[str, str, list[str]]:
    candidates = [row[1], row[2], *row[3].split(",")]
    thai = list(dict.fromkeys(n.strip() for n in candidates if THAI.search(n) and not re.search(r"[A-Za-z]", n)))
    # Administrative prefixes are useful aliases, but the shorter name fits the result list.
    name_th = min((PREFIX.sub("", n) for n in thai), key=len, default="")
    name_en = PREFIX.sub("", row[2] or row[1])
    canonical = PROVINCE_NAMES.get(re.sub(r"[^a-z]", "", name_en.lower()))
    if canonical and canonical in [PREFIX.sub("", n) for n in thai]:
        name_th = canonical
    aliases = sorted({n for n in candidates if n and (n in thai or ENGLISH.fullmatch(n))} - {name_th, name_en})
    return name_th, name_en, aliases


def place_row(r: list[str]) -> list | None:
    """One GeoNames row (19 columns) as an index row, or None if the index leaves it out."""
    if r[8] != "TH" or not (r[6] == "P" or r[7] in ("ADM1", "ADM2")):
        return None
    lat, lon = float(r[4]), float(r[5])
    if not (5.5 <= lat <= 20.5 and 97.3 <= lon <= 105.7):
        return None
    th, en, aliases = names(r)
    return [int(r[0]), th, en, round(lat, 5), round(lon, 5), r[7], r[10], r[11], int(r[14] or 0), aliases]


def admin_entry(place: list) -> tuple[str, str] | None:
    """Where a province or district row's names go: ("provinces", "15") or ("districts", "15.1503")."""
    if place[5] == "ADM1":
        return "provinces", place[6]
    if place[5] == "ADM2":
        return "districts", f"{place[6]}.{place[7]}"
    return None


def build(archive: Path) -> dict:
    with zipfile.ZipFile(archive) as z, z.open("TH.txt") as f:
        rows = [r for r in csv.reader(io.TextIOWrapper(f, encoding="utf-8"), delimiter="\t") if len(r) == 19]
    admin: dict[str, dict[str, list[str]]] = {"provinces": {}, "districts": {}}
    places = []
    for r in rows:
        place = place_row(r)
        if place is None:
            continue
        if entry := admin_entry(place):
            admin[entry[0]][entry[1]] = place[1:3]
        places.append(place)
    places.sort(key=lambda p: p[0])
    # Daily GeoNames changes after this day are applied by scripts/update_places.py.
    modified = max((r[18] for r in rows if len(r[18]) == 10), default="")
    return {
        "source": SOURCE,
        "attribution": "GeoNames",
        "license": "CC BY 4.0",
        "updated": modified,
        "columns": ["id", "name_th", "name_en", "lat", "lon", "feature", "admin1", "admin2", "population", "aliases"],
        "provinces": admin["provinces"],
        "districts": admin["districts"],
        "places": places,
    }


def write(data: dict, output: Path) -> None:
    """One place per line, so a change to the index reads as a small diff."""
    header = {k: v for k, v in data.items() if k != "places"}
    encode = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))  # noqa: E731
    output.write_text(
        encode(header)[:-1] + ',"places":[\n' + ",\n".join(encode(p) for p in data["places"]) + "]}\n",
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    data = build(args.archive)
    write(data, args.output)
    places = data["places"]
    print(
        f"Wrote {len(places):,} places, {len(data['provinces'])} provinces, {len(data['districts'])} districts to {args.output}"
    )


if __name__ == "__main__":
    main()
