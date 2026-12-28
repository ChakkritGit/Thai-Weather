"""Apply GeoNames' daily changes to the offline Thai place index, so only new or changed places are written.

GeoNames publishes, for each day, every row that changed (``modifications-YYYY-MM-DD.txt``, the 19 columns of
the country dumps) and every row that was removed (``deletes-YYYY-MM-DD.txt``: id, name, comment). This script
reads the days after the index's ``updated`` date up to yesterday (UTC), keeps the Thai rows the full build keeps
(scripts/build_places.py), and rewrites ``places.json`` only when something changed. Run from ``backend/``:

    python scripts/update_places.py                 # download the days it needs into a temporary folder
    python scripts/update_places.py --from-dir DIR  # use files downloaded already, for example offline

GeoNames keeps daily files for a limited time only. When a needed day is missing, the script stops without
writing and asks for a full rebuild from TH.zip, which records a new ``updated`` date.
The API still reads only this local file and never calls GeoNames.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import sys
import tempfile
import urllib.error
import urllib.request
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.build_places import OUTPUT, admin_entry, place_row, write  # noqa: E402

DUMP = "https://download.geonames.org/export/dump/"
csv.field_size_limit(1 << 24)


class MissingDay(Exception):
    """A day's change files are not available; only a full rebuild can bring the index up to date."""


@dataclass
class Changes:
    added: list[int] = field(default_factory=list)
    changed: list[int] = field(default_factory=list)
    removed: list[int] = field(default_factory=list)

    def __bool__(self) -> bool:
        return bool(self.added or self.changed or self.removed)


def days_after(updated: str, today: dt.date) -> list[dt.date]:
    """Every day after ``updated`` up to yesterday: GeoNames writes a day's files once the day is over."""
    first = dt.date.fromisoformat(updated) + dt.timedelta(days=1)
    return [first + dt.timedelta(days=n) for n in range((today - first).days)]


def rows(path: Path, columns: int) -> Iterable[list[str]]:
    with path.open(encoding="utf-8", newline="") as f:
        for r in csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            if len(r) >= columns:
                yield r


def apply_day(data: dict, modified: Path, deleted: Path, changes: Changes) -> None:
    """Patch ``data`` in place with one day of GeoNames changes, in the order GeoNames made them."""
    places: dict[int, list] = {p[0]: p for p in data["places"]}

    def drop(place_id: int) -> None:
        old = places.pop(place_id, None)
        if old is None:
            return
        if (entry := admin_entry(old)) and data[entry[0]].get(entry[1]) == old[1:3]:
            del data[entry[0]][entry[1]]
        changes.removed.append(place_id)

    for r in rows(modified, 19):
        place_id = int(r[0])
        new = place_row(r)
        if new is None:  # moved abroad or out of the domain, or no longer a populated place
            drop(place_id)
            continue
        old = places.get(place_id)
        if old == new:
            continue
        (changes.changed if old else changes.added).append(place_id)
        if old and (entry := admin_entry(old)) and entry != admin_entry(new):
            data[entry[0]].pop(entry[1], None)
        places[place_id] = new
        if entry := admin_entry(new):
            data[entry[0]][entry[1]] = new[1:3]
    for r in rows(deleted, 1):
        if r[0].isdigit():
            drop(int(r[0]))
    data["places"] = sorted(places.values(), key=lambda p: p[0])


def download(day: dt.date, folder: Path) -> tuple[Path, Path]:
    files = []
    for kind in ("modifications", "deletes"):
        name = f"{kind}-{day.isoformat()}.txt"
        target = folder / name
        if not target.exists():
            try:
                with urllib.request.urlopen(DUMP + name, timeout=60) as response:
                    target.write_bytes(response.read())
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    raise MissingDay(name) from error
                raise
        files.append(target)
    return files[0], files[1]


def local(day: dt.date, folder: Path) -> tuple[Path, Path]:
    files = [folder / f"{kind}-{day.isoformat()}.txt" for kind in ("modifications", "deletes")]
    for f in files:
        if not f.exists():
            raise MissingDay(f.name)
    return files[0], files[1]


def update(data: dict, days: list[dt.date], fetch) -> Changes:
    """Apply each day in turn and move ``updated`` forward. Nothing in ``data`` changes if a day is missing."""
    paths = [fetch(day) for day in days]  # all or nothing: fetch every day before touching the index
    changes = Changes()
    for day, (modified, deleted) in zip(days, paths, strict=True):
        apply_day(data, modified, deleted, changes)
        data["updated"] = day.isoformat()
    return changes


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--index", type=Path, default=OUTPUT)
    parser.add_argument("--from-dir", type=Path, help="read the daily files from here instead of downloading")
    parser.add_argument("--today", type=dt.date.fromisoformat, default=dt.datetime.now(dt.UTC).date())
    args = parser.parse_args()
    data = json.loads(args.index.read_text(encoding="utf-8"))
    if not data.get("updated"):
        print("The index has no 'updated' date: rebuild it from TH.zip (scripts/build_places.py).", file=sys.stderr)
        return 2
    days = days_after(data["updated"], args.today)
    if not days:
        print(f"Up to date ({data['updated']}).")
        return 0
    try:
        if args.from_dir:
            changes = update(data, days, lambda day: local(day, args.from_dir))
        else:
            with tempfile.TemporaryDirectory() as folder:
                changes = update(data, days, lambda day: download(day, Path(folder)))
    except MissingDay as missing:
        print(f"GeoNames no longer has {missing}: rebuild from TH.zip (scripts/build_places.py).", file=sys.stderr)
        return 2
    write(data, args.index)
    print(
        f"{days[0]}..{days[-1]}: {len(changes.added)} added, {len(changes.changed)} changed, "
        f"{len(changes.removed)} removed; index now {len(data['places']):,} places, updated {data['updated']}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
