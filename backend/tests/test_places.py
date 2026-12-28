"""Place lookup is local, bounded and available even before a forecast exists."""

import zipfile

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from oracle.ratelimit import RateLimitMiddleware, Tier
from oracle.routes import router

from app.core.places import normalise, search_places
from scripts.build_places import build


@pytest.fixture
def client():
    app = FastAPI()  # deliberately no forecast store, scheduler, pushes or network clients
    app.include_router(router)
    app.add_middleware(RateLimitMiddleware, public=Tier("public", 3, 100), site=Tier("site", 10, 100))
    return TestClient(app)


@pytest.mark.parametrize("q", ["เชียงใหม่", "CHIANG MAI", "  Chiang-Mai  "])
def test_city_exact_match_precedes_province_and_substring(q):
    found = search_places(q)
    assert found[0]["id"] == 1153671
    assert found[0]["name_th"] == "เชียงใหม่"
    assert found[0]["province_th"] == "เชียงใหม่"
    assert found[0]["kind"] == "place"
    assert 18.7 < found[0]["lat"] < 18.9
    assert len(found) <= 10


def test_prefix_contains_district_and_thai_vowels():
    assert search_places("phatthaya")[0]["name_th"] == "พัทยา"  # English alternate name
    assert any(p["kind"] == "district" for p in search_places("ปากเกร็ด"))
    assert any(p["name_th"] == "กำแพงเพชร" for p in search_places("แพงเพชร"))
    assert normalise("กำแพงเพชร") != normalise("กแพงเพชร")
    assert normalise("Zimmé") == "zimme"


@pytest.mark.parametrize("q, name", [("Bangkok", "กรุงเทพมหานคร"), ("Ubon Ratchathani", "อุบลราชธานี")])
def test_known_province_names_use_the_full_thai_name(q, name):
    found = search_places(q)
    assert found[0]["name_th"] == name
    assert found[0]["province_th"] == name


@pytest.mark.parametrize("q", ["", "  ", "ก", "_!", "ไม่มีสถานที่นี้แน่นอน"])
def test_no_results_for_short_or_unknown_query(q):
    assert search_places(q) == []


def test_endpoint_without_forecast_and_query_limit(client):
    r = client.get("/api/v1/places", params={"q": "Bangkok"})
    assert r.status_code == 200
    assert r.json()["places"][0]["id"] == 1609350
    assert r.json()["attribution"]["name"] == "GeoNames"
    assert r.headers["cache-control"] == "public, max-age=3600"
    assert client.get("/api/v1/places").json()["places"] == []
    assert client.get("/api/v1/places", params={"q": "x" * 81}).status_code == 422


def test_search_uses_the_existing_api_rate_limit(client):
    headers = {"X-Real-IP": "198.51.100.70"}
    for _ in range(3):
        assert client.get("/api/v1/places?q=Bangkok", headers=headers).status_code == 200
    r = client.get("/api/v1/places?q=Bangkok", headers=headers)
    assert r.status_code == 429
    assert "retry-after" in r.headers


def test_builder_keeps_thai_aliases_and_only_supported_places(tmp_path):
    def row(id, feature, code, lat="13.75", country="TH"):
        return "\t".join(
            [
                str(id),
                "Amphoe Example",
                "Amphoe Example",
                "Example,อำเภอตัวอย่าง,ตัวอย่าง",
                lat,
                "100.5",
                feature,
                code,
                country,
                "",
                "40",
                "1001",
                "",
                "",
                "20",
                "",
                "",
                "Asia/Bangkok",
                "2026-10-01",
            ]
        )

    archive = tmp_path / "TH.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr(
            "TH.txt",
            "\n".join(
                [row(1, "A", "ADM2"), row(2, "S", "HTL"), row(3, "P", "PPL", "40"), row(4, "P", "PPL", country="LA")]
            ),
        )
    data = build(archive)
    assert len(data["places"]) == 1
    p = data["places"][0]
    assert p[1:3] == ["ตัวอย่าง", "Example"]
    assert "อำเภอตัวอย่าง" in p[9]
    assert data["districts"]["40.1001"] == ["ตัวอย่าง", "Example"]


def _geonames_row(id, name, alternates, feature_class, code, admin1="40", admin2="1001", lat="13.75", country="TH"):
    fields = [str(id), name, name, alternates, lat, "100.5", feature_class, code, country, "", admin1, admin2]
    return "\t".join([*fields, "", "", "20", "", "", "Asia/Bangkok", "2026-10-01"])


def _index(*places):
    return {
        "updated": "2026-10-16",
        "provinces": {"40": ["ขอนแก่น", "Khon Kaen"]},
        "districts": {"40.1001": ["เก่า", "Old"]},
        "places": [list(p) for p in places],
    }


def test_daily_update_adds_changes_and_removes_only_what_geonames_changed(tmp_path):
    from scripts.update_places import Changes, apply_day

    kept = [10, "คงเดิม", "Same", 13.75, 100.5, "PPL", "40", "1001", 20, []]
    gone = [11, "ลบ", "Gone", 13.75, 100.5, "PPL", "40", "1001", 20, []]
    moved = [12, "ย้าย", "Moved", 13.75, 100.5, "PPL", "40", "1001", 20, []]
    district = [13, "เก่า", "Old", 13.75, 100.5, "ADM2", "40", "1001", 20, []]
    data = _index(kept, gone, moved, district)
    (tmp_path / "m.txt").write_text(
        "\n".join(
            [
                _geonames_row(14, "Ban Mai", "บ้านใหม่", "P", "PPL"),  # new village
                _geonames_row(13, "Amphoe New", "อำเภอใหม่,ใหม่", "A", "ADM2"),  # renamed district
                _geonames_row(12, "Moved", "ย้าย", "P", "PPL", country="LA"),  # now outside Thailand
                _geonames_row(15, "Hotel", "", "S", "HTL"),  # never in the index
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (tmp_path / "d.txt").write_text("11\tGone\tduplicate\n99\tUnknown\tnot ours\n", encoding="utf-8")
    changes = Changes()
    apply_day(data, tmp_path / "m.txt", tmp_path / "d.txt", changes)
    assert (changes.added, changes.changed, sorted(changes.removed)) == ([14], [13], [11, 12])
    assert [p[0] for p in data["places"]] == [10, 13, 14]
    assert data["places"][0] == kept
    assert data["places"][2][1:3] == ["บ้านใหม่", "Ban Mai"]
    assert data["districts"]["40.1001"] == ["ใหม่", "New"]
    assert data["provinces"] == {"40": ["ขอนแก่น", "Khon Kaen"]}


def test_daily_update_is_all_or_nothing_and_moves_the_date(tmp_path):
    import datetime as dt

    from scripts.update_places import MissingDay, days_after, local, update

    assert days_after("2026-10-16", dt.date(2026, 10, 19)) == [dt.date(2026, 10, 17), dt.date(2026, 10, 18)]
    assert days_after("2026-10-18", dt.date(2026, 10, 19)) == []
    data = _index([10, "คงเดิม", "Same", 13.75, 100.5, "PPL", "40", "1001", 20, []])
    for kind in ("modifications", "deletes"):
        (tmp_path / f"{kind}-2026-10-17.txt").write_text("", encoding="utf-8")
    (tmp_path / "deletes-2026-10-18.txt").write_text("10\tSame\t\n", encoding="utf-8")
    with pytest.raises(MissingDay):
        update(data, days_after("2026-10-16", dt.date(2026, 10, 19)), lambda day: local(day, tmp_path))
    assert data["updated"] == "2026-10-16" and len(data["places"]) == 1
    (tmp_path / "modifications-2026-10-18.txt").write_text("", encoding="utf-8")
    changes = update(data, days_after("2026-10-16", dt.date(2026, 10, 19)), lambda day: local(day, tmp_path))
    assert changes.removed == [10] and data["places"] == []
    assert data["updated"] == "2026-10-18"


def test_full_build_records_the_last_geonames_change(tmp_path):
    archive = tmp_path / "TH.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("TH.txt", _geonames_row(1, "Ban", "บ้าน", "P", "PPL") + "\n")
    assert build(archive)["updated"] == "2026-10-01"
