"""Satellite flood mapping, tested on synthetic Sentinel-1-like rasters."""

from datetime import date, datetime, timedelta, timezone

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

from src.live import sentinel1 as s1

# A ~6 km × 6 km area near Khokana, Lalitpur (UTM 45N).
BBOX = [85.27, 27.62, 85.33, 27.67]
ORIGIN = (328000.0, 3063000.0)  # top-left in EPSG:32645; 9 km square covers BBOX
SIZE = 900                      # 10 m pixels → 9 km


def _write(path, data, crs="EPSG:32645", nodata=-32768.0):
    with rasterio.open(
        path, "w", driver="GTiff", width=data.shape[1], height=data.shape[0], count=1,
        dtype="float32", crs=crs, transform=from_origin(ORIGIN[0], ORIGIN[1], 10, 10), nodata=nodata,
        tiled=True, blockxsize=256, blockysize=256,
    ) as dst:
        dst.write(data.astype("float32"), 1)


def _scene(rng, flood=False):
    """Linear gamma0: land ≈ -8 dB, river ≈ -22 dB, optional flood patch."""
    db = rng.normal(-8, 1.2, (SIZE, SIZE))
    db[:, 430:445] = rng.normal(-22, 1.0, (SIZE, 15))          # permanent river
    if flood:
        db[300:420, 445:620] = rng.normal(-21, 1.0, (120, 175))  # new water east of river
    return 10 ** (db / 10)


@pytest.fixture
def scenes(tmp_path):
    rng = np.random.default_rng(7)
    files = {}
    for name, flooded in [("post", True), ("pre1", False), ("pre2", False), ("pre3", False)]:
        files[name] = tmp_path / f"{name}.tif"
        _write(files[name], _scene(rng, flooded))
    # DEM: flat valley floor with a steep hillside in the west third.
    y, x = np.mgrid[0:SIZE, 0:SIZE]
    dem = 1300 + np.where(x < 250, (250 - x) * 10 * 0.5, 0)  # ~27° slope
    files["dem"] = tmp_path / "dem.tif"
    _write(files["dem"], dem, nodata=-9999)
    return files


def _item(item_id, when, orbit, href, collection="sentinel-1-rtc"):
    asset = {"vv": {"href": str(href)}} if collection == "sentinel-1-rtc" else {"data": {"href": str(href)}}
    return {
        "id": item_id,
        "properties": {
            "datetime": when.isoformat().replace("+00:00", "Z"),
            "platform": "SENTINEL-1A",
            "sat:relative_orbit": orbit,
            "sat:orbit_state": "descending",
        },
        "assets": asset,
    }


def _fake_search(files, post_day):
    def search(collection, bbox, start, end, limit=100):
        if collection == s1.DEM_COLLECTION:
            return [_item("dem", datetime(2021, 1, 1, tzinfo=timezone.utc), None, files["dem"], collection)]
        t = datetime.combine(post_day, datetime.min.time(), tzinfo=timezone.utc).replace(hour=0, minute=11)
        items = [
            _item("post", t, 121, files["post"]),
            _item("pre1", t - timedelta(days=12), 121, files["pre1"]),
            _item("pre2", t - timedelta(days=24), 121, files["pre2"]),
            _item("pre3", t - timedelta(days=36), 121, files["pre3"]),
            _item("other-orbit", t - timedelta(days=3), 85, files["pre1"]),  # must not be used as baseline
        ]
        return [i for i in items if start <= datetime.fromisoformat(i["properties"]["datetime"].replace("Z", "+00:00")) <= end]
    return search


def _local_reader(href, grid):
    return s1.read_to_grid(href, grid, "average")


def test_detects_new_flood_not_permanent_river(scenes):
    day = date(2024, 9, 27)
    result = s1.map_flood(BBOX, day, search=_fake_search(scenes, day), reader=_local_reader)
    assert result["status"] == "ok"
    assert result["post"]["date"] == "2024-09-27"
    assert [b["date"] for b in result["baseline"]] == ["2024-09-15", "2024-09-03", "2024-08-22"]
    # Injected flood: 120 × 175 px at 10 m = 2.1 km². Allow for edges/resampling.
    assert 1.5 < result["flood_km2"] < 2.6, result["flood_km2"]
    assert result["permanent_water_km2"] > 0.5
    assert result["flood"]["features"], "expected flood polygons"
    lng, lat = result["flood"]["features"][0]["geometry"]["coordinates"][0][0]
    assert BBOX[0] <= lng <= BBOX[2] and BBOX[1] <= lat <= BBOX[3]
    assert result["method"]["water_threshold_basis"].startswith("adaptive")
    assert result["confidence"]["level"] in ("high", "medium")
    assert result["significant_flooding"] is True


def test_no_flood_when_nothing_changed(scenes):
    day = date(2024, 9, 27)
    files = dict(scenes, post=scenes["pre1"])
    result = s1.map_flood(BBOX, day, search=_fake_search(files, day), reader=_local_reader)
    assert result["flood_km2"] < 0.05
    assert result["significant_flooding"] is False


def test_steep_slopes_are_excluded(scenes, tmp_path):
    # Put a "flood" on the steep western hillside: must be masked out.
    rng = np.random.default_rng(3)
    db = rng.normal(-8, 1.2, (SIZE, SIZE))
    db[300:420, 140:240] = rng.normal(-21, 1.0, (120, 100))
    hill = tmp_path / "hill_post.tif"
    _write(hill, 10 ** (db / 10))
    day = date(2024, 9, 27)
    files = dict(scenes, post=hill)
    with_dem = s1.map_flood(BBOX, day, search=_fake_search(files, day), reader=_local_reader)
    without = s1.map_flood(BBOX, day, search=_fake_search(files, day), reader=_local_reader, use_dem=False)
    assert without["flood_km2"] > 0.8
    assert with_dem["flood_km2"] < 0.1


def test_scene_selection_rules():
    t = datetime(2026, 12, 5, 0, 10, tzinfo=timezone.utc)
    items = [
        _item("a1", t, 121, "x"), _item("a2", t + timedelta(seconds=25), 121, "y"),  # two frames, one pass
        _item("b", t - timedelta(days=12), 121, "z"),
        _item("c", t - timedelta(days=4), 85, "w"),
    ]
    passes = s1.group_passes(items)
    post, base = s1.choose_scenes(passes, t + timedelta(hours=1))
    assert [i["id"] for i in post.items] == ["a1", "a2"]
    assert [b.day for b in base] == ["2026-11-23"]
    with pytest.raises(s1.FloodMapError):
        s1.choose_scenes(passes, t - timedelta(days=30))


def test_rejects_large_or_foreign_areas():
    with pytest.raises(s1.FloodMapError):
        s1.map_flood([80.0, 26.5, 82.0, 28.5], search=lambda *a, **k: [])
    with pytest.raises(s1.FloodMapError):
        s1.map_flood([10.0, 40.0, 10.1, 40.1], search=lambda *a, **k: [])


def test_otsu_finds_split_between_land_and_water():
    rng = np.random.default_rng(0)
    values = np.concatenate([rng.normal(-8, 1.5, 20000), rng.normal(-22, 1.5, 4000)])
    t = s1.otsu_threshold(values)
    assert -18 < t < -12


def test_flood_map_api_exposure_and_routing(scenes, monkeypatch):
    """Endpoint → exposure counts → routes that avoid the mapped flood."""
    from pathlib import Path
    from fastapi.testclient import TestClient

    from src.live import bipad, service

    fixtures = Path(__file__).parent / "fixtures" / "live"
    monkeypatch.setattr(bipad, "FIXTURE_DIR", str(fixtures))
    monkeypatch.setattr("src.live.roads.FIXTURE_DIR", str(fixtures))
    bipad._mem_cache.clear()

    day = date(2024, 9, 27)
    original = s1.map_flood
    monkeypatch.setattr(
        service.sentinel1,
        "map_flood",
        lambda bbox, target=None: original(bbox, target, search=_fake_search(scenes, day), reader=_local_reader),
    )
    from backend.main import app

    client = TestClient(app)
    response = client.get("/api/live/flood-map", params={"bbox": ",".join(map(str, BBOX)), "date": "2024-09-27"})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["flood_km2"] > 1.5 and data["id"]
    assert "shelters_flooded" in data["exposure"]
    assert isinstance(data["exposure"].get("road_km_flooded"), (float, int))

    # Route from a point inside the synthetic flood must be flagged.
    flood_poly = data["flood"]["features"][0]["geometry"]["coordinates"][0]
    lng = sum(p[0] for p in flood_poly) / len(flood_poly)
    lat = sum(p[1] for p in flood_poly) / len(flood_poly)
    routes = client.get("/api/live/routes", params={"lat": lat, "lng": lng, "flood_map_id": data["id"]}).json()
    if routes["routes"]:
        assert any("Satellite-mapped flooding" in w for r in routes["routes"] for w in r["warnings"])
    assert any("satellite flood map" in w for w in routes["warnings"])

    bad = client.get("/api/live/flood-map", params={"bbox": "80,26.5,82,28.5"})
    assert bad.status_code == 422
    bipad._mem_cache.clear()


def test_prefers_pass_that_covers_the_area():
    from shapely.geometry import box, mapping

    t = datetime(2026, 12, 5, 0, 10, tzinfo=timezone.utc)
    bbox = [85.27, 27.62, 85.34, 27.69]

    def item(i, when, orbit, footprint):
        it = _item(i, when, orbit, "x")
        it["geometry"] = mapping(footprint)
        return it

    edge = box(85.30, 27.0, 86.0, 28.0)   # covers ~57% of bbox
    full = box(85.0, 27.0, 86.0, 28.0)
    items = [
        item("newest_edge", t, 121, edge), item("edge_base", t - timedelta(days=12), 121, edge),
        item("older_full", t - timedelta(days=4), 19, full), item("full_base", t - timedelta(days=16), 19, full),
    ]
    # Newest pass covers ~57% (≥30%) and the full one is 4 days older: recency wins.
    post, base = s1.choose_scenes(s1.group_passes(items), t + timedelta(hours=1), bbox=bbox)
    assert post.items[0]["id"] == "newest_edge"

    # A full-coverage pass only 1 day older is preferred over a partial newest one.
    items[2] = item("older_full", t - timedelta(days=1), 19, full)
    items[3] = item("full_base", t - timedelta(days=13), 19, full)
    post, base = s1.choose_scenes(s1.group_passes(items), t + timedelta(hours=1), bbox=bbox)
    assert post.items[0]["id"] == "older_full"
    assert base[0].items[0]["id"] == "full_base"

    # A sliver (<30%) is skipped in favour of an older pass that covers the area.
    sliver = box(85.33, 27.0, 86.0, 28.0)
    items = [
        item("sliver", t, 121, sliver), item("sliver_base", t - timedelta(days=12), 121, sliver),
        item("full", t - timedelta(days=5), 19, full), item("full_b", t - timedelta(days=17), 19, full),
    ]
    post, _ = s1.choose_scenes(s1.group_passes(items), t + timedelta(hours=1), bbox=bbox)
    assert post.items[0]["id"] == "full"


def test_debug_output(scenes, tmp_path):
    day = date(2024, 9, 27)
    out = tmp_path / "dbg"
    s1.map_flood(BBOX, day, search=_fake_search(scenes, day), reader=_local_reader, debug_dir=out)
    for name in ("quicklook.png", "post_db.tif", "baseline_db.tif", "classes.tif", "stats.json"):
        assert (out / name).exists(), name
