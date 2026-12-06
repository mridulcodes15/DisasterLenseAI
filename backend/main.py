"""DisasterLense AI — FastAPI backend wrapping all existing Python services."""

import json
import math
import os
import time
import warnings
from dataclasses import fields, is_dataclass, asdict
from pathlib import Path
from typing import Any, Optional

import geopandas as gpd
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

load_dotenv()

from backend.deps import (
    AOI_PATH,
    BRIDGES_PATH,
    DEM_RASTER_PATH,
    DESTINATIONS_PATH,
    DHM_REPORT_PATH,
    FLOOD_EXTENT_PATH,
    HOSPITALS_PATH,
    LAYERS,
    POPULATION_RASTER_PATH,
    ROADS_PATH,
    ROOT,
)

app = FastAPI(title="DisasterLense AI", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Helpers ────────────────────────────────────────────────────────────────────


def _load_geojson(path: Path) -> dict:
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Data file not found: {path.name}")
    # utf-8-sig tolerates files saved with a byte-order mark (common on Windows)
    with open(path, "r", encoding="utf-8-sig") as f:
        return json.load(f)


def _serialize(obj: Any) -> Any:
    """Recursively convert dataclass / Shapely objects into JSON-safe dicts."""
    if isinstance(obj, float):
        # NaN/inf are not valid JSON and crash the response encoder.
        return obj if math.isfinite(obj) else None
    if obj is None or isinstance(obj, (str, bool, int)):
        return obj
    if hasattr(obj, "item") and callable(obj.item) and not isinstance(obj, (list, tuple, dict)):
        try:
            return _serialize(obj.item())  # numpy scalar
        except Exception:
            pass
    if is_dataclass(obj) and not isinstance(obj, type):
        return {field.name: _serialize(getattr(obj, field.name)) for field in fields(obj)}
    if isinstance(obj, dict):
        return {str(k): _serialize(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_serialize(item) for item in obj]
    if hasattr(obj, "__geo_interface__"):
        return mapping(obj)
    return str(obj)


def _load_flood_geometry():
    """Load and dissolve flood extent from the demo GeoJSON."""
    gdf = gpd.read_file(FLOOD_EXTENT_PATH)
    geoms = [g for g in gdf.geometry.dropna() if not g.is_empty]
    if not geoms:
        raise HTTPException(status_code=500, detail="Flood extent has no valid geometries")
    return unary_union(geoms), gdf


def _load_aoi_geometry():
    gdf = gpd.read_file(AOI_PATH)
    geoms = [g for g in gdf.geometry.dropna() if not g.is_empty]
    if not geoms:
        raise HTTPException(status_code=500, detail="AOI has no valid geometries")
    return unary_union(geoms), gdf


def _area_km2(geometry) -> float:
    return float(gpd.GeoSeries([geometry], crs="EPSG:4326").to_crs(6933).area.iloc[0] / 1_000_000)


def _count_intersections(layer_path: Path, geometry) -> Optional[int]:
    if not layer_path.exists():
        return None
    gdf = gpd.read_file(layer_path)
    if gdf.empty:
        return 0
    return int(gdf.geometry.notna().mul(gdf.geometry.intersects(geometry)).sum())


# ── Endpoints ──────────────────────────────────────────────────────────────────


# Live Nepal data (BIPAD, OpenStreetMap)
from backend.live import router as live_router  # noqa: E402

app.include_router(live_router)


@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY")),
        "google_maps_configured": bool(os.getenv("GOOGLE_MAPS_API_KEY")),
        "flood_data_available": FLOOD_EXTENT_PATH.exists(),
        "aoi_data_available": AOI_PATH.exists(),
    }


@app.get("/api/config")
def get_config():
    return {
        "gemini": bool(os.getenv("GEMINI_API_KEY")),
        "google_maps": bool(os.getenv("GOOGLE_MAPS_API_KEY")),
        "weather": True,  # Open-Meteo needs no key
        "flood_data": FLOOD_EXTENT_PATH.exists(),
        "population_raster": POPULATION_RASTER_PATH.exists(),
        "dem_raster": DEM_RASTER_PATH.exists(),
    }


@app.get("/api/flood-extent")
def get_flood_extent():
    return _load_geojson(FLOOD_EXTENT_PATH)


@app.get("/api/aoi")
def get_aoi():
    return _load_geojson(AOI_PATH)


@app.get("/api/layers/{layer_name}")
def get_layer(layer_name: str):
    if layer_name not in LAYERS:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown layer: {layer_name}. Available: {list(LAYERS.keys())}",
        )
    return _load_geojson(LAYERS[layer_name])


@app.get("/api/destinations")
def get_destinations():
    return _load_geojson(DESTINATIONS_PATH)


@app.get("/api/impact")
def get_impact():
    """Compute impact metrics from flood extent vs. infrastructure."""
    try:
        flood_geom, flood_gdf = _load_flood_geometry()
        aoi_geom, aoi_gdf = _load_aoi_geometry()

        aoi_area = _area_km2(aoi_geom)
        affected_area = _area_km2(flood_geom)
        affected_pct = (affected_area / aoi_area * 100) if aoi_area > 0 else None

        # Population exposure
        population = None
        population_note = "Population raster not available"
        try:
            if POPULATION_RASTER_PATH.exists():
                from src.context.population import estimate_population_exposed
                with warnings.catch_warnings():
                    warnings.filterwarnings("ignore")
                    population = estimate_population_exposed(flood_geom, POPULATION_RASTER_PATH)
                    population_note = "WorldPop 2025 raster proxy · not an event-day count"
        except ValueError as exc:
            if "do not overlap" in str(exc).lower():
                population_note = "Population raster does not cover the flood extent"
            else:
                population_note = str(exc)
        except Exception:
            population_note = "Population estimate unavailable"

        roads_count = _count_intersections(ROADS_PATH, flood_geom)
        hospitals_count = _count_intersections(HOSPITALS_PATH, flood_geom)
        bridges_count = _count_intersections(BRIDGES_PATH, flood_geom)

        # Flood metadata
        metadata = flood_gdf.iloc[0] if not flood_gdf.empty else {}
        confidence = metadata.get("confidence") if hasattr(metadata, "get") else None

        return {
            "aoi_area_km2": round(aoi_area, 4),
            "affected_area_km2": round(affected_area, 4),
            "affected_percentage": round(affected_pct, 2) if affected_pct is not None else None,
            "population_exposure": population,
            "population_note": population_note,
            "roads_affected": roads_count,
            "hospitals_affected": hospitals_count,
            "bridges_affected": bridges_count,
            "confidence": float(confidence) if confidence is not None else None,
            "extent_source": "Sentinel-1 candidate extent",
            "provenance": "Demo/unverified",
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Impact calculation failed: {exc}")


@app.get("/api/routes")
def get_routes():
    """Compute evacuation routes using the road-network graph."""
    try:
        from src.routing.service import build_routes

        flood_geom, _ = _load_flood_geometry()
        result = build_routes(
            flood_geometry=flood_geom,
            roads_file=ROADS_PATH,
            aoi_file=AOI_PATH,
            destinations_file=DESTINATIONS_PATH,
        )

        # Need to convert route geometries from projected CRS back to WGS84 for the frontend
        from src.ui.interactive_map import route_geometry_wgs84

        roads_gdf = gpd.read_file(ROADS_PATH)
        route_crs = roads_gdf.estimate_utm_crs() if not roads_gdf.empty else None

        serialized_routes = []
        for route in result.routes:
            wgs84_geom = route_geometry_wgs84(route.geometry, route_crs)
            route_data = {
                "route_id": route.route_id,
                "distance_km": route.distance_km,
                "affected_segments": route.affected_segments,
                "risk_score": route.risk_score,
                "reasons": route.reasons,
                "geometry": mapping(wgs84_geom) if wgs84_geom else None,
                "destination_id": route.destination_id,
                "destination_name": route.destination_name,
                "status": route.status,
                "warnings": route.warnings,
            }
            serialized_routes.append(route_data)

        return {
            "status": result.status,
            "routes": serialized_routes,
            "origin_label": result.origin_label,
            "destination_available": result.destination_available,
            "warnings": result.warnings,
            "sources": result.sources,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Route assessment failed: {exc}")


@app.get("/api/weather/live")
def get_live_weather(
    lat: float = Query(27.67, description="Latitude"),
    lng: float = Query(85.31, description="Longitude"),
):
    try:
        from src.weather.service import get_live_weather_context
        return get_live_weather_context(lat, lng)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Weather request failed: {exc}")


@app.get("/api/weather/historical")
def get_historical_weather(
    lat: float = Query(27.67),
    lng: float = Query(85.31),
    start: str = Query("2024-09-20"),
    end: str = Query("2024-09-27"),
):
    try:
        from src.weather.service import get_weather_context
        return get_weather_context(lat, lng, start, end)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Historical weather failed: {exc}")


# ── Shared analysis pipeline (cached) ──────────────────────────────────────────
#
# /api/priority, /api/future-impact and /api/report all need the same
# change → context → priority chain, which reads rasters and calls the
# historical weather API. Cache it briefly so opening several panels doesn't
# repeat the work; ?refresh=true forces a recompute.

_PIPELINE_TTL_SECONDS = 300
_pipeline_cache: dict[str, Any] = {"at": 0.0, "value": None}


def _build_context(change_result):
    from src.context.service import build_context

    return build_context(
        change_geometry=change_result.change_geometry,
        population_raster=POPULATION_RASTER_PATH,
        roads_file=ROADS_PATH,
        bridges_file=BRIDGES_PATH,
        hospitals_file=HOSPITALS_PATH,
        terrain_raster=DEM_RASTER_PATH,
        dhm_report_text=DHM_REPORT_PATH,
        basin_name="Bagmati",
        weather_start_date="2024-09-20",
        weather_end_date="2024-09-27",
        aoi_file=AOI_PATH,
    )


def _run_pipeline(refresh: bool = False):
    """Return (change_result, context_result, priority_result), cached."""
    now = time.monotonic()
    cached = _pipeline_cache["value"]
    if cached is not None and not refresh and now - _pipeline_cache["at"] < _PIPELINE_TTL_SECONDS:
        return cached

    from src.change_detection.service import load_change_result
    from src.priority.service import build_priority

    change_result = load_change_result(FLOOD_EXTENT_PATH)
    context_result = _build_context(change_result)
    priority_result = build_priority(change_result, context_result)
    value = (change_result, context_result, priority_result)
    _pipeline_cache.update(at=now, value=value)
    return value


def _display_source(source: str) -> str:
    """Show data files by name instead of leaking absolute local paths."""
    try:
        candidate = Path(source)
        if candidate.is_absolute():
            return candidate.name
    except (TypeError, ValueError):
        pass
    return source


@app.get("/api/priority")
def get_priority(refresh: bool = Query(False)):
    """Run the full change → context → priority pipeline."""
    try:
        _, _, priority_result = _run_pipeline(refresh)
        return _serialize(priority_result)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Priority analysis failed: {exc}")


@app.post("/api/report")
def generate_report():
    """Run the full pipeline and generate an AI incident report."""
    try:
        from src.future.service import build_future_impact
        from src.llm.service import generate_incident_report_with_status

        change_result, context_result, priority_result = _run_pipeline()

        # Optional inputs: don't fail the report if these are unavailable.
        routing_result = None
        try:
            from src.routing.service import build_routes
            routing_result = build_routes(
                flood_geometry=change_result.change_geometry,
                roads_file=ROADS_PATH,
                aoi_file=AOI_PATH,
                destinations_file=DESTINATIONS_PATH,
            )
        except Exception:
            pass

        future_result = None
        try:
            future_result = build_future_impact(context_result, priority_result)
        except Exception:
            pass

        report, mode, note = generate_incident_report_with_status(
            change_result=change_result,
            context_result=context_result,
            priority_result=priority_result,
            future_impact=future_result,
            routing_result=routing_result,
        )
        payload = _serialize(report)
        payload["sources"] = list(dict.fromkeys(_display_source(s) for s in payload.get("sources", [])))
        payload["generation_mode"] = mode
        payload["generation_note"] = note
        return payload
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Report generation failed: {exc}")


@app.get("/api/future-impact")
def get_future_impact():
    """Run the future impact assessment model."""
    try:
        from src.future.service import build_future_impact

        _, context_result, priority_result = _run_pipeline()
        future_result = build_future_impact(context_result, priority_result)
        return _serialize(future_result)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Future impact assessment failed: {exc}")


@app.get("/api/temporal-change")
def get_temporal_change():
    """Return satellite change detection temporal comparison metadata."""
    try:
        from src.change_detection.service import load_change_result
        change_result = load_change_result(FLOOD_EXTENT_PATH)
        payload = _serialize(change_result)
        payload["sources"] = [_display_source(s) for s in payload.get("sources", [])]
        return payload
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Temporal change retrieval failed: {exc}")


class GeocodeRequest(BaseModel):
    address: str


@app.post("/api/geocode")
def geocode(req: GeocodeRequest):
    try:
        from src.ui.interactive_map import geocode_location
        lat, lng, display = geocode_location(req.address)
        return {"latitude": lat, "longitude": lng, "display_name": display}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Geocoding failed: {exc}")

