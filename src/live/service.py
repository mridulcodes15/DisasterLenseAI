"""Live situation picture for Nepal, built from BIPAD + OSM + Open-Meteo."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

from . import bipad
from . import sentinel1
from .roads import MAX_BBOX_DEG2, _haversine_m, evacuation_routes, get_roads

# Flood maps produced in this session, by id, so routing can avoid them.
_flood_maps: dict[str, dict[str, Any]] = {}

STATUS_ORDER = {"danger": 0, "warning": 1, "suspect": 2, "normal": 3, "unknown": 4, "offline": 5}


def _in_bbox(feature: dict[str, Any], bbox: list[float]) -> bool:
    lng, lat = feature["geometry"]["coordinates"][:2]
    return bbox[0] <= lng <= bbox[2] and bbox[1] <= lat <= bbox[3]


def _filter(fc: dict[str, Any], bbox: list[float] | None) -> list[dict[str, Any]]:
    features = fc.get("features", [])
    return [f for f in features if _in_bbox(f, bbox)] if bbox else list(features)


def _count_by(features: list[dict[str, Any]], key: str) -> dict[str, int]:
    out: dict[str, int] = {}
    for f in features:
        value = f["properties"].get(key) or "unknown"
        out[value] = out.get(value, 0) + 1
    return out


def _safe(loader):
    """Call a bipad getter; on failure return an empty result plus the error."""
    try:
        return loader()
    except bipad.LiveDataError as exc:
        return {"type": "FeatureCollection", "features": []}, {"stale": True, "error": str(exc), "fetched_at": None}


def national_summary() -> dict[str, Any]:
    rivers, river_meta = _safe(bipad.get_river_stations)
    rain, rain_meta = _safe(bipad.get_rain_stations)
    alerts, alert_meta = _safe(lambda: bipad.get_alerts(days=14))
    incidents, inc_meta = _safe(lambda: bipad.get_incidents(days=7))

    river_f = rivers["features"]
    rain_f = rain["features"]
    alarms = sorted(
        (f for f in river_f if f["properties"]["status"] in ("danger", "warning")),
        key=lambda f: (STATUS_ORDER[f["properties"]["status"]], -(f["properties"].get("population_downstream") or 0)),
    )
    suspect = [f for f in river_f if f["properties"]["status"] == "suspect"]
    rain_alarms = [f for f in rain_f if f["properties"]["status"] in ("danger", "warning")]
    rising = [
        f for f in river_f
        if f["properties"]["freshness"] == "live" and f["properties"].get("trend") == "RISING"
        and f["properties"]["status"] in ("normal", "warning", "danger")
    ]
    heaviest_rain = sorted(
        (f for f in rain_f if f["properties"]["freshness"] == "live" and (f["properties"]["rain_mm"].get("24h") or 0) > 0),
        key=lambda f: -(f["properties"]["rain_mm"].get("24h") or 0),
    )[:5]
    active_alerts = [f for f in alerts["features"] if f["properties"]["active"]]
    inc_f = incidents["features"]

    if any(f["properties"]["status"] == "danger" for f in river_f + rain_f):
        level = "danger"
    elif alarms or rain_alarms or any(a["properties"]["type"] in ("river", "rain") for a in active_alerts):
        level = "warning"
    else:
        level = "normal"

    sources = {
        "rivers": river_meta, "rain": rain_meta, "alerts": alert_meta, "incidents": inc_meta,
    }
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "overall_level": level,
        "rivers": {
            "total": len(river_f),
            "by_status": _count_by(river_f, "status"),
            "by_freshness": _count_by(river_f, "freshness"),
            "alarms": alarms[:20],
            "suspect": suspect[:20],
            "rising_live": len(rising),
        },
        "rain": {
            "total": len(rain_f),
            "by_status": _count_by(rain_f, "status"),
            "by_freshness": _count_by(rain_f, "freshness"),
            "alarms": rain_alarms[:20],
            "heaviest_24h": heaviest_rain,
        },
        "alerts": {"active": active_alerts[:30], "recent_total": len(alerts["features"])},
        "incidents": {
            "last_7_days": len(inc_f),
            "by_hazard": _count_by(inc_f, "hazard"),
            "deaths": sum(f["properties"]["deaths"] for f in inc_f),
            "missing": sum(f["properties"]["missing"] for f in inc_f),
            "injured": sum(f["properties"]["injured"] for f in inc_f),
            "recent": inc_f[:15],
        },
        "sources": sources,
        "notes": [
            "Station status is recomputed from the reading, the published thresholds and the reading's age. "
            "Stations that have not reported for 24 h are shown as offline and never raise an alarm.",
            "Stations whose last 48 h of readings jump up and down by a metre or more within minutes are "
            "marked 'suspect' (likely gauge fault) and listed separately instead of raising an alarm.",
            "Source: BIPAD portal (Government of Nepal), which republishes DHM telemetry and alerts.",
        ],
    }


def _hazards_for_routing(rivers, alerts, incidents, bbox) -> list[dict[str, Any]]:
    hazards = []
    for f in _filter(rivers, bbox):
        p = f["properties"]
        if p["status"] in ("warning", "danger"):
            hazards.append({
                "point": tuple(f["geometry"]["coordinates"]),
                "radius_m": 800 if p["status"] == "danger" else 400,
                "label": f"{p['title']} ({p['status']})",
            })
    for f in _filter(alerts, bbox):
        p = f["properties"]
        if p["active"] and p["type"] in ("road", "river", "rain"):
            hazards.append({"point": tuple(f["geometry"]["coordinates"]), "radius_m": 500, "label": p["title"]})
    for f in _filter(incidents, bbox):
        p = f["properties"]
        if p["hazard"] in ("Flood", "Landslide", "Inundation", "Bridge Collapse", "Glacial lake outburst"):
            hazards.append({"point": tuple(f["geometry"]["coordinates"]), "radius_m": 500, "label": f"{p['hazard']}: {p['title']}"})
    return hazards


def area_picture(bbox: list[float]) -> dict[str, Any]:
    """Everything known right now inside a bounding box (west, south, east, north)."""
    rivers, river_meta = _safe(bipad.get_river_stations)
    rain, _ = _safe(bipad.get_rain_stations)
    alerts, _ = _safe(lambda: bipad.get_alerts(days=14))
    incidents, _ = _safe(lambda: bipad.get_incidents(days=30))
    shelters, shelter_meta = _safe(lambda: bipad.get_resources("openspace"))
    health, _ = _safe(lambda: bipad.get_resources("health"))

    area_rivers = sorted(_filter(rivers, bbox), key=lambda f: STATUS_ORDER[f["properties"]["status"]])
    area_shelters = _filter(shelters, bbox)
    capacity = sum(f["properties"].get("capacity_estimate") or 0 for f in area_shelters)
    with_capacity = sum(1 for f in area_shelters if f["properties"].get("capacity_estimate"))
    area_incidents = _filter(incidents, bbox)
    return {
        "bbox": bbox,
        "rivers": area_rivers,
        "rain": _filter(rain, bbox),
        "alerts": [f for f in _filter(alerts, bbox)],
        "incidents": area_incidents,
        "shelters": area_shelters,
        "health": _filter(health, bbox),
        "stats": {
            "river_stations": len(area_rivers),
            "river_by_status": _count_by(area_rivers, "status"),
            "shelters": len(area_shelters),
            "shelter_capacity_estimate": capacity,
            "shelters_with_area_data": with_capacity,
            "health_facilities": len(_filter(health, bbox)),
            "incidents_30d": len(area_incidents),
            "incident_deaths_30d": sum(f["properties"]["deaths"] for f in area_incidents),
        },
        "sources": {"rivers": river_meta, "shelters": shelter_meta},
        "notes": [
            "Shelter capacity is a rough planning estimate: usable open area ÷ 3.5 m² per person. "
            "It ignores access, terrain and services; verify with the municipality.",
        ],
    }


def routes_from(origin: tuple[float, float], radius_km: float = 6.0, flood_map_id: str | None = None) -> dict[str, Any]:
    """Evacuation routes from a point to the nearest official open spaces."""
    lng, lat = origin
    dlat = radius_km / 111.0
    dlng = radius_km / (111.0 * math.cos(math.radians(lat)))
    bbox = [lng - dlng, lat - dlat, lng + dlng, lat + dlat]

    shelters, _ = _safe(lambda: bipad.get_resources("openspace"))
    nearby = sorted(
        _filter(shelters, bbox),
        key=lambda f: _haversine_m(origin, tuple(f["geometry"]["coordinates"])),
    )[:15]
    if not nearby:
        return {
            "status": "no_shelters_nearby",
            "origin": list(origin),
            "routes": [],
            "warnings": [f"No official emergency open space within {radius_km:.0f} km in the BIPAD inventory."],
        }

    roads, road_meta = get_roads(bbox)
    rivers, _ = _safe(bipad.get_river_stations)
    alerts, _ = _safe(lambda: bipad.get_alerts(days=14))
    incidents, _ = _safe(lambda: bipad.get_incidents(days=7))
    hazards = _hazards_for_routing(rivers, alerts, incidents, bbox)
    flood_note = None
    if flood_map_id:
        flood = _flood_maps.get(flood_map_id)
        if flood:
            from shapely.geometry import shape

            date = flood["post"]["date"]
            for f in flood["flood"]["features"]:
                hazards.append({"geometry": shape(f["geometry"]), "label": f"Satellite-mapped flooding ({date})"})
            flood_note = f"Routes avoid the satellite flood map from {date} where possible."
        else:
            flood_note = "The selected flood map is no longer in memory; re-run it to route around it."

    result = evacuation_routes(origin, nearby, roads, hazards)
    result["hazards_considered"] = len(hazards)
    if flood_note:
        result["warnings"].insert(0, flood_note)
    result["road_source"] = {"name": "OpenStreetMap via Overpass", **road_meta}
    return result


def report_evidence(bbox: list[float] | None, area_name: str | None, flood_map_id: str | None = None) -> dict[str, Any]:
    """Compact, JSON-safe evidence for the AI incident report."""
    summary = national_summary()

    def brief(f: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
        p = f["properties"]
        return {k: p.get(k) for k in keys} | {"lng_lat": f["geometry"]["coordinates"]}

    river_keys = ("title", "basin", "status", "freshness", "water_level_m", "warning_level_m", "danger_level_m", "trend", "observed_at", "population_downstream")
    evidence: dict[str, Any] = {
        "generated_at": summary["generated_at"],
        "scope": area_name or "Nepal (national)",
        "national": {
            "overall_level": summary["overall_level"],
            "river_status_counts": summary["rivers"]["by_status"],
            "river_freshness_counts": summary["rivers"]["by_freshness"],
            "river_alarms": [brief(f, river_keys) for f in summary["rivers"]["alarms"][:10]],
            "rain_alarms": [brief(f, ("title", "status", "rain_mm", "observed_at")) for f in summary["rain"]["alarms"][:10]],
            "heaviest_rain_24h": [brief(f, ("title", "rain_mm")) for f in summary["rain"]["heaviest_24h"]],
            "active_alerts": [brief(f, ("title", "type", "source_name", "description", "started_at", "expires_at")) for f in summary["alerts"]["active"][:10]],
            "incidents_last_7_days": {k: summary["incidents"][k] for k in ("last_7_days", "by_hazard", "deaths", "missing", "injured")},
        },
        "data_quality_notes": summary["notes"],
    }
    if bbox:
        area = area_picture(bbox)
        evidence["area"] = {
            "name": area_name,
            "stats": area["stats"],
            "river_stations": [brief(f, river_keys) for f in area["rivers"][:15]],
            "recent_incidents": [brief(f, ("title", "hazard", "occurred_on", "deaths", "injured", "missing")) for f in area["incidents"][:10]],
            "largest_shelters": [
                brief(f, ("title", "usable_area_m2", "capacity_estimate"))
                for f in sorted(area["shelters"], key=lambda f: -(f["properties"].get("capacity_estimate") or 0))[:8]
            ],
            "notes": area["notes"],
        }
    evidence["source_catalog"] = [
        "BIPAD portal, Government of Nepal (bipadportal.gov.np)",
        "Department of Hydrology and Meteorology telemetry via BIPAD",
    ]
    flood = _flood_maps.get(flood_map_id) if flood_map_id else None
    if flood:
        evidence["satellite_flood_map"] = {
            k: flood.get(k)
            for k in ("post", "baseline", "flood_km2", "permanent_water_km2", "analysed_km2", "flood_polygons",
                      "confidence", "exposure", "warnings", "method")
        }
        evidence["source_catalog"].append(flood["source"])
    return evidence


def flood_map(bbox: list[float], target_date=None) -> dict[str, Any]:
    """Satellite flood map for bbox plus what's inside the flooded area."""
    from shapely.geometry import Point, shape
    from shapely.ops import unary_union

    result = sentinel1.map_flood(bbox, target_date)
    map_id = f"{result['post']['date']}_{abs(hash(tuple(round(v, 4) for v in bbox))) % 10**8}"
    result["id"] = map_id
    _flood_maps[map_id] = result
    if len(_flood_maps) > 20:
        _flood_maps.pop(next(iter(_flood_maps)))

    polygons = [shape(f["geometry"]) for f in result["flood"]["features"]]
    exposure: dict[str, Any] = {"note": "Counts of mapped features inside the candidate flood extent."}
    if polygons:
        flooded = unary_union(polygons)
        # A little tolerance (~30 m): a shelter at the water's edge is affected too.
        flooded_buffer = flooded.buffer(0.0003)

        def inside(fc):
            return [f for f in live_filter(fc, bbox) if flooded_buffer.contains(Point(f["geometry"]["coordinates"]))]

        shelters, _ = _safe(lambda: bipad.get_resources("openspace"))
        health, _ = _safe(lambda: bipad.get_resources("health"))
        rivers, _ = _safe(bipad.get_river_stations)
        exposure["shelters_flooded"] = [f["properties"]["title"] for f in inside(shelters)]
        exposure["health_facilities_flooded"] = [f["properties"]["title"] for f in inside(health)]
        exposure["river_stations_in_flood"] = [f["properties"]["title"] for f in inside(rivers)]

        w, s_, e, n = bbox
        if (e - w) * (n - s_) <= MAX_BBOX_DEG2:
            try:
                roads, _ = get_roads(bbox)
                from shapely.geometry import LineString

                km = 0.0
                for road in roads.get("features", []):
                    line = LineString(road["geometry"]["coordinates"])
                    if not line.intersects(flooded):
                        continue
                    part = line.intersection(flooded)
                    km += part.length * 111.0 * 0.89  # degrees → km at ~27°N
                exposure["road_km_flooded"] = round(km, 2)
            except Exception as exc:  # Overpass busy etc.
                exposure["road_km_flooded"] = None
                exposure["road_note"] = f"Road network unavailable: {type(exc).__name__}"
        else:
            exposure["road_km_flooded"] = None
            exposure["road_note"] = "Area too large to fetch roads; pick a smaller area for road impact."
    result["exposure"] = exposure
    return result


def live_filter(fc: dict[str, Any], bbox: list[float]) -> list[dict[str, Any]]:
    return _filter(fc, bbox)
