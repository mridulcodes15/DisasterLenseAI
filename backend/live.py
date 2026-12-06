"""Live Nepal endpoints (/api/live/...)."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from src.live import bipad
from src.live import service as live
from src.live.roads import get_roads

router = APIRouter(prefix="/api/live", tags=["live"])


def _bbox(value: Optional[str]) -> Optional[list[float]]:
    if not value:
        return None
    try:
        parts = [float(v) for v in value.split(",")]
    except ValueError:
        raise HTTPException(status_code=400, detail="bbox must be 'west,south,east,north'") from None
    if len(parts) != 4 or parts[0] >= parts[2] or parts[1] >= parts[3]:
        raise HTTPException(status_code=400, detail="bbox must be 'west,south,east,north'")
    return parts


def _wrap(fc_and_meta, bbox=None):
    fc, meta = fc_and_meta
    if bbox:
        fc = {"type": "FeatureCollection", "features": live._filter(fc, bbox)}
    return {**fc, "meta": meta}


def _call(fn):
    try:
        return fn()
    except bipad.LiveDataError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@router.get("/summary")
def summary():
    """National situation: station alarms, rain, active alerts, incidents."""
    return _call(live.national_summary)


@router.get("/rivers")
def rivers(bbox: Optional[str] = Query(None)):
    return _call(lambda: _wrap(bipad.get_river_stations(), _bbox(bbox)))


@router.get("/rain")
def rain(bbox: Optional[str] = Query(None)):
    return _call(lambda: _wrap(bipad.get_rain_stations(), _bbox(bbox)))


@router.get("/alerts")
def alerts(days: int = Query(14, ge=1, le=90), bbox: Optional[str] = Query(None)):
    return _call(lambda: _wrap(bipad.get_alerts(days), _bbox(bbox)))


@router.get("/incidents")
def incidents(days: int = Query(7, ge=1, le=90), bbox: Optional[str] = Query(None)):
    return _call(lambda: _wrap(bipad.get_incidents(days), _bbox(bbox)))


@router.get("/shelters")
def shelters(bbox: Optional[str] = Query(None)):
    """Official emergency open spaces (BIPAD inventory) with capacity estimates."""
    return _call(lambda: _wrap(bipad.get_resources("openspace"), _bbox(bbox)))


@router.get("/shelters/{shelter_id}")
def shelter_detail(shelter_id: int):
    return _call(lambda: bipad.get_open_space_detail(shelter_id))


@router.get("/health-facilities")
def health_facilities(bbox: Optional[str] = Query(None)):
    return _call(lambda: _wrap(bipad.get_resources("health"), _bbox(bbox)))


@router.get("/districts")
def districts():
    rows, meta = _call(bipad.get_districts)
    return {"districts": rows, "meta": meta}


@router.get("/area")
def area(bbox: str = Query(..., description="west,south,east,north")):
    return _call(lambda: live.area_picture(_bbox(bbox)))


@router.get("/roads")
def roads(bbox: str = Query(...)):
    return _call(lambda: _wrap(get_roads(_bbox(bbox))))


@router.get("/routes")
def routes(
    lat: float = Query(...),
    lng: float = Query(...),
    radius_km: float = Query(6.0, ge=1, le=15),
    flood_map_id: Optional[str] = Query(None, description="Avoid this satellite flood map"),
):
    """Evacuation routes from a point to the nearest official open spaces."""
    if not (26.0 <= lat <= 30.6 and 80.0 <= lng <= 88.3):
        raise HTTPException(status_code=400, detail="Point is outside Nepal.")
    return _call(lambda: live.routes_from((lng, lat), radius_km, flood_map_id))


@router.get("/flood-map")
def flood_map(
    bbox: str = Query(..., description="west,south,east,north (max ~50 km × 50 km)"),
    date: Optional[str] = Query(None, description="YYYY-MM-DD; default today. Uses the newest pass on or before it."),
):
    """Candidate flood extent from Sentinel-1 radar (can take 20–90 s the first time)."""
    from datetime import date as date_cls

    from src.live.sentinel1 import FloodMapError

    target = None
    if date:
        try:
            target = date_cls.fromisoformat(date)
        except ValueError:
            raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD") from None
    try:
        return live.flood_map(_bbox(bbox), target)
    except FloodMapError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


class LiveReportRequest(BaseModel):
    bbox: Optional[list[float]] = None
    area_name: Optional[str] = None
    flood_map_id: Optional[str] = None


@router.post("/report")
def report(req: LiveReportRequest):
    from backend.main import _serialize
    from src.llm.service import generate_report_from_evidence

    bbox = req.bbox if req.bbox and len(req.bbox) == 4 else None
    evidence = _call(lambda: live.report_evidence(bbox, req.area_name, req.flood_map_id))
    result, mode, note = generate_report_from_evidence(evidence)
    payload = _serialize(result)
    payload["generation_mode"] = mode
    payload["generation_note"] = note
    return payload
