"""Road network for any area of Nepal from OpenStreetMap (Overpass API),
plus evacuation routing from a point to the nearest official open spaces.

Overpass servers are often busy, so we try several mirrors with backoff and
cache each area on disk (roads change slowly; a 7-day cache is fine).
"""

from __future__ import annotations

import heapq
import json
import logging
import math
import os
import time
from pathlib import Path
from typing import Any, Iterable

import networkx as nx
import requests

from .bipad import DISK_CACHE_DIR, FIXTURE_DIR, LiveDataError, USER_AGENT, cached

logger = logging.getLogger(__name__)

OVERPASS_URLS = [
    u.strip()
    for u in os.getenv(
        "OVERPASS_URLS",
        "https://overpass-api.de/api/interpreter,"
        "https://overpass.kumi.systems/api/interpreter,"
        "https://overpass.private.coffee/api/interpreter",
    ).split(",")
    if u.strip()
]

# Roads a vehicle or people on foot can use to evacuate.
ROAD_CLASSES = (
    "motorway|trunk|primary|secondary|tertiary|unclassified|residential|"
    "motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|living_street|service|track|path|footway"
)
MAX_BBOX_DEG2 = 0.09  # ~33 km × 33 km; larger areas are too heavy for Overpass

# Rough travel speeds for time estimates (km/h).
SPEED_KMH = {
    "motorway": 50, "trunk": 45, "primary": 40, "secondary": 35, "tertiary": 30,
    "unclassified": 25, "residential": 20, "living_street": 10, "service": 15,
    "track": 10, "path": 4, "footway": 4,
}


def _haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lng1, lat1, lng2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def _round_bbox(bbox: Iterable[float]) -> tuple[float, float, float, float]:
    west, south, east, north = (float(v) for v in bbox)
    # Snap outward to a 0.01° grid so nearby requests share a cache entry.
    return (
        math.floor(west * 100) / 100,
        math.floor(south * 100) / 100,
        math.ceil(east * 100) / 100,
        math.ceil(north * 100) / 100,
    )


def _overpass(query: str) -> dict[str, Any]:
    last_error: Exception | None = None
    for attempt in range(2):
        for url in OVERPASS_URLS:
            try:
                response = requests.post(
                    url,
                    data={"data": query},
                    headers={"User-Agent": USER_AGENT},
                    timeout=90,
                )
                if response.status_code in (429, 502, 503, 504):
                    raise requests.HTTPError(f"{url} busy (HTTP {response.status_code})")
                response.raise_for_status()
                return response.json()
            except (requests.RequestException, ValueError) as exc:
                last_error = exc
                logger.info("Overpass %s failed: %s", url, exc)
        time.sleep(3 * (attempt + 1))
    raise LiveDataError(f"All Overpass servers failed: {last_error}")


def get_roads(bbox: Iterable[float]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Road lines inside bbox (west, south, east, north) as GeoJSON."""
    west, south, east, north = _round_bbox(bbox)
    if (east - west) * (north - south) > MAX_BBOX_DEG2:
        raise ValueError("Area too large for a road network request; zoom in to a municipality-sized area.")

    def load():
        if FIXTURE_DIR:
            path = Path(FIXTURE_DIR) / "roads.geojson"
            return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"type": "FeatureCollection", "features": []}
        query = (
            f'[out:json][timeout:80];way["highway"~"^({ROAD_CLASSES})$"]'
            f"({south},{west},{north},{east});out tags geom;"
        )
        data = _overpass(query)
        features = []
        for element in data.get("elements", []):
            geometry = element.get("geometry") or []
            coords = [[p["lon"], p["lat"]] for p in geometry if "lon" in p and "lat" in p]
            if len(coords) < 2:
                continue
            tags = element.get("tags") or {}
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": coords},
                    "properties": {
                        "osm_id": element.get("id"),
                        "highway": tags.get("highway"),
                        "name": tags.get("name:en") or tags.get("name"),
                        "bridge": tags.get("bridge") == "yes",
                    },
                }
            )
        return {"type": "FeatureCollection", "features": features}

    key = f"roads_{west:.2f}_{south:.2f}_{east:.2f}_{north:.2f}"
    return cached(key, 7 * 24 * 3600, load)


# ── Routing ───────────────────────────────────────────────────────────────────


def build_graph(roads: dict[str, Any]) -> nx.Graph:
    graph = nx.Graph()
    for feature in roads.get("features", []):
        coords = feature["geometry"]["coordinates"]
        props = feature.get("properties") or {}
        speed = SPEED_KMH.get(props.get("highway") or "", 15)
        for a, b in zip(coords, coords[1:]):
            u, v = (round(a[0], 6), round(a[1], 6)), (round(b[0], 6), round(b[1], 6))
            if u == v:
                continue
            length = _haversine_m(u, v)
            minutes = length / 1000 / speed * 60
            existing = graph.get_edge_data(u, v)
            if existing is None or existing["length_m"] > length:
                graph.add_edge(u, v, length_m=length, minutes=minutes, highway=props.get("highway"),
                               name=props.get("name"), bridge=props.get("bridge", False))
    return graph


def _nearest_node(graph: nx.Graph, point: tuple[float, float], max_m: float) -> tuple[Any, float] | None:
    best, best_d = None, float("inf")
    for node in graph.nodes:
        # cheap prefilter (~0.01° ≈ 1 km)
        if abs(node[0] - point[0]) > 0.03 or abs(node[1] - point[1]) > 0.03:
            continue
        d = _haversine_m(node, point)
        if d < best_d:
            best, best_d = node, d
    if best is None or best_d > max_m:
        return None
    return best, best_d


def _hazard_penalty(graph: nx.Graph, hazards: list[dict[str, Any]]) -> dict[tuple, list[str]]:
    """Edges within a hazard's radius → reasons. Used to warn and to avoid."""
    flagged: dict[tuple, list[str]] = {}
    if not hazards:
        return flagged
    from shapely.geometry import Point
    from shapely.prepared import prep

    areas = [(prep(hz["geometry"]), hz["geometry"].bounds, hz["label"]) for hz in hazards if hz.get("geometry") is not None]
    points = [hz for hz in hazards if hz.get("geometry") is None]
    for u, v in graph.edges:
        mid = ((u[0] + v[0]) / 2, (u[1] + v[1]) / 2)
        for hz in points:
            if _haversine_m(mid, hz["point"]) <= hz["radius_m"]:
                flagged.setdefault((u, v), []).append(hz["label"])
        for prepared, (minx, miny, maxx, maxy), label in areas:
            if minx <= mid[0] <= maxx and miny <= mid[1] <= maxy and prepared.contains(Point(mid)):
                flagged.setdefault((u, v), []).append(label)
    return flagged


def evacuation_routes(
    origin: tuple[float, float],
    shelters: list[dict[str, Any]],
    roads: dict[str, Any],
    hazards: list[dict[str, Any]] | None = None,
    max_routes: int = 3,
) -> dict[str, Any]:
    """Shortest road routes from origin to the nearest shelters.

    hazards: [{"point": (lng, lat), "radius_m": float, "label": str}] or
    [{"geometry": shapely polygon (WGS84), "label": str}] — e.g. satellite
    flood extents,
    river stations at warning/danger, active road-closure alerts, recent flood
    or landslide incidents. Routes avoid them where possible and say so when
    they can't.
    """
    graph = build_graph(roads)
    if graph.number_of_nodes() == 0:
        return {"status": "no_roads", "routes": [], "warnings": ["No road data for this area."]}

    start = _nearest_node(graph, origin, 1500)
    if start is None:
        return {"status": "origin_off_network", "routes": [], "warnings": ["The selected point is more than 1.5 km from any mapped road."]}
    start_node, start_gap = start

    flagged = _hazard_penalty(graph, hazards or [])
    for (u, v), reasons in flagged.items():
        graph[u][v]["hazards"] = reasons

    def weight(u, v, data):
        # Strongly prefer avoiding hazard zones but don't make them impassable:
        # a hazardous route is better than none, and we'll warn about it.
        return data["minutes"] * (20 if data.get("hazards") else 1)

    times = nx.single_source_dijkstra_path_length(graph, start_node, weight=weight, cutoff=24 * 60)

    candidates = []
    for shelter in shelters:
        coords = tuple(shelter["geometry"]["coordinates"])
        snapped = _nearest_node(graph, coords, 600)
        if snapped is None or snapped[0] not in times:
            continue
        candidates.append((times[snapped[0]], shelter, snapped))
    candidates = heapq.nsmallest(max_routes, candidates, key=lambda c: c[0])

    routes = []
    for _, shelter, (end_node, end_gap) in candidates:
        path = nx.dijkstra_path(graph, start_node, end_node, weight=weight)
        length = sum(graph[a][b]["length_m"] for a, b in zip(path, path[1:])) + start_gap + end_gap
        minutes_drive = sum(graph[a][b]["minutes"] for a, b in zip(path, path[1:]))
        hazards_on_route = sorted({r for a, b in zip(path, path[1:]) for r in graph[a][b].get("hazards", [])})
        bridges = sum(1 for a, b in zip(path, path[1:]) if graph[a][b].get("bridge"))
        props = shelter["properties"]
        warnings = []
        if hazards_on_route:
            warnings.append("Passes near: " + "; ".join(hazards_on_route[:5]))
        if bridges:
            warnings.append(f"Crosses {bridges} mapped bridge segment(s); check they are open.")
        routes.append(
            {
                "shelter_id": props.get("id"),
                "shelter_name": props.get("title"),
                "shelter_capacity_estimate": props.get("capacity_estimate"),
                "distance_km": round(length / 1000, 2),
                "walk_minutes": round(length / 1000 / 4.5 * 60),
                "drive_minutes": round(minutes_drive),
                "hazard_count": len(hazards_on_route),
                "status": "caution" if hazards_on_route else "clear_of_known_hazards",
                "warnings": warnings,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [list(origin)] + [list(n) for n in path] + [list(shelter["geometry"]["coordinates"])],
                },
            }
        )

    status = "routes_found" if routes else "no_reachable_shelter"
    notes = [
        "Routes use OpenStreetMap roads and do not know about live closures except those in BIPAD alerts.",
        "'Clear' means no known hazard nearby, not that the road is confirmed passable.",
    ]
    if not routes:
        notes.insert(0, "No official open space reachable by road within this area. Try a larger area or another point.")
    return {"status": status, "origin": list(origin), "routes": routes, "warnings": notes}
