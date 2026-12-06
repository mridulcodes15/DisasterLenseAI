"""Live BIPAD feed handling, tested on real responses recorded on 2026-12-06."""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from src.live import bipad
from src.live.roads import evacuation_routes

FIXTURES = Path(__file__).parent / "fixtures" / "live"
# Moment the fixtures were recorded (00:50 Nepal time).
RECORDED_AT = datetime(2026, 12, 5, 19, 5, tzinfo=timezone.utc)


def load(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def rivers_by_title():
    raw = load("river_stations.json")["results"]
    out = {}
    for r in raw:
        f = bipad.normalize_river_station(r, RECORDED_AT)
        if f:
            out[f["properties"]["title"]] = f["properties"]
    return out


def test_stale_bipad_danger_status_never_raises_an_alarm():
    stations = rivers_by_title()
    # BIPAD says ABOVE DANGER LEVEL, but the reading is from April.
    imja = stations["HS at Imja Lake Downstream"]
    assert imja["bipad_status"] == "ABOVE DANGER LEVEL"
    assert imja["freshness"] == "offline"
    assert imja["status"] == "offline"
    alarms = [t for t, p in stations.items() if p["status"] in ("warning", "danger")]
    assert alarms == []


def test_sensor_fault_values_are_flagged_not_alarmed():
    stations = rivers_by_title()
    assert stations["Kali Gandaki at Kalipul Beni"]["data_issue"].startswith("Faulty")
    assert stations["Innosent at Khokana"]["level_status"] == "unknown"


def test_elevation_datum_gauges_are_read_correctly():
    # This gauge reports metres above sea level: 1332.92 vs warning 1333.9.
    khodku = rivers_by_title()["Khodku Khola at Jharuwarasi"]
    assert khodku["freshness"] == "live"
    assert khodku["status"] == "normal"


def test_fresh_reading_above_danger_is_an_alarm():
    raw = {
        "id": 1, "title": "Test", "point": {"type": "Point", "coordinates": [85.3, 27.6]},
        "waterLevel": 4.2, "warningLevel": 3.5, "dangerLevel": 4.0,
        "waterLevelOn": (RECORDED_AT - timedelta(minutes=20)).isoformat(), "steady": "RISING",
    }
    p = bipad.normalize_river_station(raw, RECORDED_AT)["properties"]
    assert p["status"] == "danger" and p["trend"] == "RISING"


def test_swapped_thresholds_are_handled():
    assert bipad.classify_river(4.5, warning=5.5, danger=4.3) == ("warning", None)


def test_rain_fault_values_are_dropped():
    rain = load("rain_alerts.json")["rain"]["results"]
    chaur = next(r for r in rain if r["title"] == "Chaurbandale")
    p = bipad.normalize_rain_station(chaur, RECORDED_AT)["properties"]
    assert p["rain_mm"]["24h"] is None
    assert p["status"] == "offline"


def test_open_space_area_and_capacity_parsed_from_description():
    total, usable = bipad.parse_open_space_area(
        "It extends to an area of 18,238.22 m² out of which 14,475 m² is found to be usable."
    )
    assert (total, usable) == (18238.22, 14475.0)
    shelters = [bipad.normalize_resource(r) for r in load("resources.json")["openspace"]["results"]]
    shelters = [s for s in shelters if s]
    anfa = next(s for s in shelters if s["properties"]["title"].startswith("ANFA"))
    assert anfa["properties"]["capacity_estimate"] == int(14475 / bipad.M2_PER_PERSON)
    # Records without coordinates are dropped.
    assert all(s["properties"]["title"] != "No point site" for s in shelters)


def test_expired_alert_is_inactive():
    alert = load("rain_alerts.json")["alerts"]["results"][0]
    p = bipad.normalize_alert(alert, RECORDED_AT)["properties"]
    assert p["active"] is False


def test_incident_losses():
    inc = [bipad.normalize_incident(r) for r in load("incidents.json")["incidents"]["results"]]
    slide = next(i for i in inc if i["properties"]["hazard"] == "Landslide")
    assert slide["properties"]["deaths"] == 1 and slide["properties"]["injured"] == 2


def test_evacuation_routes_on_real_lalitpur_roads():
    roads = load("roads.geojson")
    shelters = [bipad.normalize_resource(r) for r in load("resources.json")["openspace"]["results"]]
    shelters = [s for s in shelters if s]
    origin = (85.300, 27.660)
    result = evacuation_routes(origin, shelters, roads)
    assert result["status"] == "routes_found"
    assert 1 <= len(result["routes"]) <= 3
    first = result["routes"][0]
    assert first["distance_km"] > 0 and first["geometry"]["coordinates"][0] == list(origin)
    distances = [r["drive_minutes"] for r in result["routes"]]
    assert distances == sorted(distances)


def test_routes_flag_hazards_on_the_way():
    roads = load("roads.geojson")
    shelters = [bipad.normalize_resource(r) for r in load("resources.json")["openspace"]["results"]]
    shelters = [s for s in shelters if s]
    origin = (85.300, 27.660)
    hazard = {"point": origin, "radius_m": 300, "label": "Test flood"}
    result = evacuation_routes(origin, shelters, roads, hazards=[hazard])
    assert any("Test flood" in w for r in result["routes"] for w in r["warnings"])


def test_live_api_in_fixture_mode(monkeypatch):
    monkeypatch.setattr(bipad, "FIXTURE_DIR", str(FIXTURES))
    monkeypatch.setattr("src.live.roads.FIXTURE_DIR", str(FIXTURES))
    bipad._mem_cache.clear()
    from fastapi.testclient import TestClient
    from backend.main import app

    client = TestClient(app)
    summary = client.get("/api/live/summary").json()
    assert summary["rivers"]["total"] > 0
    assert summary["overall_level"] in ("normal", "warning", "danger")
    area = client.get("/api/live/area", params={"bbox": "85.28,27.64,85.36,27.71"}).json()
    assert area["stats"]["shelters"] > 0
    routes = client.get("/api/live/routes", params={"lat": 27.66, "lng": 85.30}).json()
    assert routes["status"] == "routes_found"
    report = client.post("/api/live/report", json={"bbox": [85.28, 27.64, 85.36, 27.71], "area_name": "Lalitpur"}).json()
    assert report["generation_mode"] in ("ai", "fallback")
    assert client.get("/api/live/routes", params={"lat": 10, "lng": 10}).status_code == 400
    bipad._mem_cache.clear()


def test_routes_flag_polygon_flood_hazard():
    from shapely.geometry import box

    roads = load("roads.geojson")
    shelters = [s for s in (bipad.normalize_resource(r) for r in load("resources.json")["openspace"]["results"]) if s]
    origin = (85.300, 27.660)
    flood = {"geometry": box(85.295, 27.655, 85.305, 27.665), "label": "Satellite-mapped flooding (test)"}
    result = evacuation_routes(origin, shelters, roads, hazards=[flood])
    assert result["routes"]
    assert all(r["status"] == "caution" for r in result["routes"])  # origin itself is in the flood


def _series(values, start=RECORDED_AT - timedelta(hours=10), step_min=20):
    return [(start + timedelta(minutes=step_min * i), v) for i, v in enumerate(values)]


def _danger_feature():
    raw = {
        "id": 9, "title": "Lohandra Khola at East West Highway", "point": {"type": "Point", "coordinates": [87.3, 26.7]},
        "waterLevel": 125.913, "warningLevel": 125.3, "dangerLevel": 125.8,
        "waterLevelOn": (RECORDED_AT - timedelta(minutes=10)).isoformat(), "steady": "RISING",
    }
    return bipad.normalize_river_station(raw, RECORDED_AT)


def test_flip_flopping_gauge_is_suspect_not_danger():
    # Real pattern recorded on 2026-12-05/06: 123.6 m <-> 125.9 m within 20 minutes.
    f = _danger_feature()
    assert f["properties"]["status"] == "danger"
    levels = [123.62, 123.63, 125.86, 125.90, 123.61, 123.62, 125.88, 125.91, 123.63, 125.89, 125.91]
    bipad.check_history(f, _series(levels))
    assert f["properties"]["status"] == "suspect"
    assert "Erratic" in f["properties"]["data_issue"]


def test_real_rising_flood_stays_danger():
    # Steady rise over hours, including one fast 1.1 m surge: still a real alarm.
    f = _danger_feature()
    levels = [123.6, 123.8, 124.0, 124.3, 124.6, 125.7, 125.8, 125.85, 125.9, 125.91]
    bipad.check_history(f, _series(levels))
    assert f["properties"]["status"] == "danger"
    assert f["properties"]["abrupt_jumps_48h"] == 1


def test_drop_and_return_is_suspect():
    # Exactly what Lohandra Khola did on 5–6 Dec 2026: high, sudden drop, sudden return.
    f = _danger_feature()
    levels = [125.95, 125.97, 125.96, 123.62, 123.63, 123.62, 123.63, 125.86, 125.88, 125.91]
    bipad.check_history(f, _series(levels))
    assert f["properties"]["abrupt_jumps_48h"] == 2
    assert f["properties"]["status"] == "suspect"


def test_flash_flood_rise_then_gradual_fall_stays_alarm():
    f = _danger_feature()
    levels = [124.0, 125.2, 125.9, 125.8, 125.6, 125.4, 125.9, 125.91]
    bipad.check_history(f, _series(levels))
    assert f["properties"]["status"] == "danger"
