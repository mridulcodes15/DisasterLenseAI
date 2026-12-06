"""Live data from Nepal's BIPAD portal (bipadportal.gov.np).

BIPAD is the Government of Nepal's national disaster information system. It
republishes DHM river and rainfall telemetry, DHM/DoR/ICIMOD alerts, reported
incidents with losses, and the national inventory of emergency open spaces
and health facilities.

The raw feed needs care before it can drive warnings:

* Many stations stop reporting but keep their last status. In December 2026
  every station BIPAD listed as "ABOVE DANGER LEVEL" was months or years old.
* Some readings are sensor faults (e.g. 100008.56 m, 858993472 mm of rain).
* Some stations report height above sea level, so "1332.9 m" is normal there.
* A few have warning and danger thresholds swapped.

So this module never trusts BIPAD's ``status`` field. It recomputes status
from the reading, the thresholds and the reading's age, and labels every
record with how fresh and trustworthy it is.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

import requests

logger = logging.getLogger(__name__)

BIPAD_BASE = os.getenv("BIPAD_API_BASE", "https://bipadportal.gov.np/api/v1").rstrip("/")
USER_AGENT = "DisasterLenseAI/1.0 (+disaster decision-support prototype)"
REQUEST_TIMEOUT = 30

# Offline/test mode: read recorded responses from this folder instead of the API.
FIXTURE_DIR = os.getenv("DISASTERLENSE_LIVE_FIXTURES")

ROOT = Path(__file__).resolve().parents[2]
DISK_CACHE_DIR = ROOT / "cache" / "live"

NEPAL_TZ = timezone(timedelta(hours=5, minutes=45))

# Telemetry reports every 10–15 minutes. Older than this and we stop treating
# the reading as "now".
LIVE_MAX_AGE = timedelta(hours=3)
DELAYED_MAX_AGE = timedelta(hours=24)

# Approximate area needed per displaced person in an emergency open space.
# 3.5 m² is the Sphere minimum covered living space per person, used here
# only as a rough planning figure.
M2_PER_PERSON = 3.5


# ── HTTP + caching ────────────────────────────────────────────────────────────

_session = requests.Session()
_session.headers.update({"User-Agent": USER_AGENT, "Accept": "application/json"})
_mem_cache: dict[str, tuple[float, Any]] = {}
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


class LiveDataError(RuntimeError):
    """A live source could not be reached and no cached copy exists."""


def _lock_for(key: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(key, threading.Lock())


def _disk_path(key: str) -> Path:
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", key)[:150]
    return DISK_CACHE_DIR / f"{safe}.json"


def cached(key: str, ttl_seconds: float, loader: Callable[[], Any]) -> tuple[Any, dict[str, Any]]:
    """Return (value, meta). Memory cache → loader → last good copy on disk.

    meta = {"fetched_at": iso, "stale": bool, "error": str|None}
    If the live source fails we serve the last saved copy, marked stale, so
    a flaky government server doesn't blank the dashboard.
    """
    now = time.time()
    hit = _mem_cache.get(key)
    if hit and now - hit[0] < ttl_seconds:
        return hit[1]["value"], hit[1]["meta"]

    with _lock_for(key):
        hit = _mem_cache.get(key)
        if hit and time.time() - hit[0] < ttl_seconds:
            return hit[1]["value"], hit[1]["meta"]
        try:
            value = loader()
            meta = {"fetched_at": datetime.now(timezone.utc).isoformat(), "stale": False, "error": None}
            entry = {"value": value, "meta": meta}
            _mem_cache[key] = (time.time(), entry)
            try:
                DISK_CACHE_DIR.mkdir(parents=True, exist_ok=True)
                _disk_path(key).write_text(json.dumps(entry), encoding="utf-8")
            except OSError:
                pass
            return value, meta
        except Exception as exc:  # network, HTTP, JSON
            reason = f"{type(exc).__name__}: {exc}"[:300]
            logger.warning("Live source %s failed: %s", key, reason)
            path = _disk_path(key)
            if path.exists():
                try:
                    entry = json.loads(path.read_text(encoding="utf-8"))
                    meta = dict(entry.get("meta") or {})
                    meta.update(stale=True, error=reason)
                    # Retry again in a minute rather than hammering a down server.
                    _mem_cache[key] = (time.time() - ttl_seconds + 60, {"value": entry["value"], "meta": meta})
                    return entry["value"], meta
                except (OSError, ValueError, KeyError):
                    pass
            raise LiveDataError(f"{key} unavailable and no cached copy: {reason}") from None


def _fixture(name: str) -> Any:
    path = Path(FIXTURE_DIR or "") / name
    return json.loads(path.read_text(encoding="utf-8"))


def _get(path: str, params: dict[str, Any] | None = None) -> Any:
    url = f"{BIPAD_BASE}/{path.lstrip('/')}"
    query = {"format": "json", **(params or {})}
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            response = _session.get(url, params=query, timeout=REQUEST_TIMEOUT)
            if response.status_code >= 500:
                raise requests.HTTPError(f"HTTP {response.status_code}")
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError) as exc:
            last_exc = exc
            time.sleep(1.5 * (attempt + 1))
    raise last_exc  # type: ignore[misc]


def _get_all(path: str, params: dict[str, Any], page_size: int = 1000, max_items: int = 20000) -> list[dict]:
    """Page through a BIPAD list endpoint. Its `count` field is unusable (2**63-1)."""
    items: list[dict] = []
    offset = 0
    while offset < max_items:
        data = _get(path, {**params, "limit": page_size, "offset": offset})
        batch = data.get("results") or []
        items.extend(batch)
        if len(batch) < page_size or not data.get("next"):
            break
        offset += page_size
    return items


# ── Parsing helpers ───────────────────────────────────────────────────────────


def parse_time(value: Any) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=NEPAL_TZ)


def freshness(observed: datetime | None, now: datetime | None = None) -> str:
    """'live' (≤3 h), 'delayed' (≤24 h) or 'offline'."""
    if observed is None:
        return "offline"
    age = (now or datetime.now(timezone.utc)) - observed
    if age <= LIVE_MAX_AGE:
        return "live"
    if age <= DELAYED_MAX_AGE:
        return "delayed"
    return "offline"


def _num(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number and abs(number) != float("inf") else None


def _coords(point: Any) -> tuple[float, float] | None:
    if not isinstance(point, dict):
        return None
    coords = point.get("coordinates")
    if not isinstance(coords, (list, tuple)) or len(coords) < 2:
        return None
    lng, lat = _num(coords[0]), _num(coords[1])
    # Nepal plus a margin; anything else is a bad record.
    if lng is None or lat is None or not (79.0 <= lng <= 89.5 and 25.5 <= lat <= 31.0):
        return None
    return lng, lat


def _population(demography: Any) -> int | None:
    if not isinstance(demography, dict):
        return None
    male, female = _num(demography.get("maleCount")), _num(demography.get("femaleCount"))
    if male is None and female is None:
        return None
    return int((male or 0) + (female or 0))


def _feature(coords: tuple[float, float], properties: dict[str, Any]) -> dict[str, Any]:
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": list(coords)}, "properties": properties}


# ── Rivers ────────────────────────────────────────────────────────────────────


def classify_river(level: float | None, warning: float | None, danger: float | None) -> tuple[str, str | None]:
    """Return (level_status, data_issue). level_status: normal|warning|danger|unknown."""
    if level is None:
        return "unknown", "No reading"
    if abs(level) >= 10000:
        return "unknown", "Faulty reading (sensor error value)"
    thresholds = [t for t in (warning, danger) if t is not None]
    if warning is not None and danger is not None and warning > danger:
        warning, danger = danger, warning  # swapped in source data
    if not thresholds:
        return "unknown", "No warning/danger thresholds published"
    reference = max(thresholds)
    # Depth gauges read a few metres; a reading several times the danger level
    # (or negative) is almost always a sensor fault, not a real flood.
    if reference > 0 and (level > reference * 3 or level < -1) and reference < 100:
        return "unknown", "Implausible reading (check sensor)"
    if danger is not None and level >= danger:
        return "danger", None
    if warning is not None and level >= warning:
        return "warning", None
    return "normal", None


def normalize_river_station(raw: dict[str, Any], now: datetime | None = None) -> dict[str, Any] | None:
    coords = _coords(raw.get("point"))
    if coords is None:
        return None
    level = _num(raw.get("waterLevel"))
    warning = _num(raw.get("warningLevel"))
    danger = _num(raw.get("dangerLevel"))
    observed = parse_time(raw.get("waterLevelOn"))
    fresh = freshness(observed, now)
    level_status, issue = classify_river(level, warning, danger)

    # Only a live, plausible reading may raise an alarm.
    if fresh == "offline":
        status = "offline"
    elif level_status == "unknown":
        status = "unknown"
    else:
        status = level_status

    trend = (raw.get("steady") or "").strip().upper() or None
    return _feature(
        coords,
        {
            "id": raw.get("id"),
            "kind": "river",
            "title": (raw.get("title") or "River station").strip(),
            "basin": raw.get("basin") or None,
            "water_level_m": level,
            "warning_level_m": warning,
            "danger_level_m": danger,
            "observed_at": observed.isoformat() if observed else None,
            "freshness": fresh,
            "status": status,
            "level_status": level_status,
            "trend": trend if trend in {"RISING", "FALLING", "STEADY"} else None,
            "data_issue": issue,
            "bipad_status": raw.get("status"),
            "population_downstream": _population(raw.get("affectedDemography")),
            "district": raw.get("district"),
            "municipality": raw.get("municipality"),
        },
    )


# A jump this big between readings ≤35 min apart is treated as abrupt.
JUMP_M = 1.0
JUMP_WINDOW = timedelta(minutes=35)
MIN_ERRATIC_JUMPS = 3


def find_jumps(readings: list[tuple[datetime, float]]) -> list[tuple[str, float, float]]:
    """Abrupt changes (≥1 m within 35 min) as (direction, level_before, level_after)."""
    jumps = []
    for (t1, v1), (t2, v2) in zip(readings, readings[1:]):
        if t2 - t1 > JUMP_WINDOW:
            continue
        if v2 - v1 >= JUMP_M:
            jumps.append(("up", v1, v2))
        elif v1 - v2 >= JUMP_M:
            jumps.append(("down", v1, v2))
    return jumps


def erratic_jumps(readings: list[tuple[datetime, float]]) -> tuple[int, int]:
    """Count abrupt rises and falls (≥1 m within 35 min) in time-ordered readings."""
    jumps = find_jumps(readings)
    return sum(1 for j in jumps if j[0] == "up"), sum(1 for j in jumps if j[0] == "down")


def _drops_and_returns(jumps: list[tuple[str, float, float]], tolerance: float = 0.5) -> bool:
    """A sudden drop later undone by a sudden rise back to the same level.

    A river does not fall a metre or more in minutes in the middle of high
    water and then jump straight back: that's a gauge switching between two
    bad values.
    """
    for i, (kind, before, _) in enumerate(jumps):
        if kind != "down":
            continue
        for later_kind, _, after in jumps[i + 1:]:
            if later_kind == "up" and abs(after - before) <= tolerance:
                return True
    return False


def check_history(feature: dict[str, Any], readings: list[tuple[datetime, float]]) -> None:
    """Downgrade an alarm to 'suspect' if the last 48 h look like a faulty gauge.

    Real rivers rise and fall over hours. Two signatures of a faulty gauge
    (both seen on Lohandra Khola in Dec 2026, flipping 123.6 m ↔ 125.9 m):
    * the level drops ≥1 m within minutes, then jumps back to the same level;
    * ≥3 abrupt jumps, up and down, within 48 h.
    """
    props = feature["properties"]
    jumps = find_jumps(sorted(readings))
    ups = sum(1 for j in jumps if j[0] == "up")
    downs = len(jumps) - ups
    props["history_checked"] = True
    props["abrupt_jumps_48h"] = len(jumps)
    flip_back = _drops_and_returns(jumps)
    if flip_back or (ups >= 1 and downs >= 1 and len(jumps) >= MIN_ERRATIC_JUMPS):
        props["status"] = "suspect"
        what = (
            "dropped by ≥1 m within minutes and then jumped straight back"
            if flip_back
            else f"jumped ≥{JUMP_M:g} m within minutes {len(jumps)} times (up and down)"
        )
        props["data_issue"] = (
            f"Erratic readings: in the last 48 h the level {what}, typical of a faulty gauge. "
            "Verify on the ground before acting."
        )


def _station_history(title: str) -> list[tuple[datetime, float]]:
    since = (datetime.now(NEPAL_TZ) - timedelta(hours=48)).date().isoformat()

    def load():
        data = _get("river/", {"title": title, "water_level_on__gt": since, "limit": 1000})
        return [
            [r.get("waterLevelOn"), r.get("waterLevel")]
            for r in data.get("results") or []
            if r.get("waterLevelOn") and r.get("waterLevel") is not None
        ]

    rows, _ = cached(f"river_history_{title}", 300, load)
    out = []
    for when, value in rows:
        t, v = parse_time(when), _num(value)
        if t is not None and v is not None and abs(v) < 10000:
            out.append((t, v))
    return out


def verify_alarms(features: list[dict[str, Any]]) -> None:
    """Check the recent history of every station currently in warning/danger."""
    from concurrent.futures import ThreadPoolExecutor

    alarms = [f for f in features if f["properties"]["status"] in ("warning", "danger")]
    if not alarms or FIXTURE_DIR:
        return

    def work(feature):
        try:
            check_history(feature, _station_history(feature["properties"]["title"]))
        except Exception as exc:  # history unavailable: keep the alarm, say so
            feature["properties"]["history_checked"] = False
            logger.info("History check failed for %s: %s", feature["properties"]["title"], exc)

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(work, alarms))


def get_river_stations() -> tuple[dict[str, Any], dict[str, Any]]:
    def load():
        if FIXTURE_DIR:
            return _fixture("river_stations.json")["results"]
        return _get_all("river-stations/", {}, page_size=500, max_items=2000)

    raw, meta = cached("river_stations", 300, load)
    now = datetime.now(timezone.utc)
    features = [f for f in (normalize_river_station(r, now) for r in raw) if f]
    verify_alarms(features)
    return {"type": "FeatureCollection", "features": features}, meta


# ── Rainfall ──────────────────────────────────────────────────────────────────

# Accumulations above these are treated as sensor faults (world records are
# ~300 mm/h and ~1,800 mm/24 h).
_RAIN_MAX = {1: 300, 3: 600, 6: 900, 12: 1300, 24: 1800}


def normalize_rain_station(raw: dict[str, Any], now: datetime | None = None) -> dict[str, Any] | None:
    coords = _coords(raw.get("point"))
    if coords is None:
        return None
    observed = parse_time(raw.get("measuredOn"))
    fresh = freshness(observed, now)

    totals: dict[str, float | None] = {}
    warning = danger = False
    issue = None
    for entry in raw.get("averages") or []:
        interval = entry.get("interval")
        value = _num(entry.get("value"))
        if interval not in _RAIN_MAX:
            continue
        if value is not None and (value < 0 or value > _RAIN_MAX[interval]):
            issue = "Faulty reading (implausible rainfall)"
            value = None
        totals[f"{interval}h"] = value
        flags = entry.get("status") or {}
        if value is not None:
            warning = warning or bool(flags.get("warning"))
            danger = danger or bool(flags.get("danger"))

    if fresh == "offline":
        status = "offline"
    elif issue and all(v is None for v in totals.values()):
        status = "unknown"
    elif danger:
        status = "danger"
    elif warning:
        status = "warning"
    else:
        status = "normal"

    return _feature(
        coords,
        {
            "id": raw.get("id"),
            "kind": "rain",
            "title": (raw.get("title") or "Rain station").strip(),
            "basin": raw.get("basin") or None,
            "rain_mm": totals,
            "observed_at": observed.isoformat() if observed else None,
            "freshness": fresh,
            "status": status,
            "data_issue": issue,
            "district": raw.get("district"),
            "municipality": raw.get("municipality"),
        },
    )


def get_rain_stations() -> tuple[dict[str, Any], dict[str, Any]]:
    def load():
        if FIXTURE_DIR:
            return _fixture("rain_alerts.json")["rain"]["results"]
        return _get_all("rain-stations/", {}, page_size=500, max_items=3000)

    raw, meta = cached("rain_stations", 300, load)
    now = datetime.now(timezone.utc)
    features = [f for f in (normalize_rain_station(r, now) for r in raw) if f]
    return {"type": "FeatureCollection", "features": features}, meta


# ── Alerts ────────────────────────────────────────────────────────────────────

ALERT_SOURCES = {
    "dhm": "Department of Hydrology and Meteorology",
    "dor": "Department of Roads",
    "doe": "Department of Environment",
    "icimod": "ICIMOD (satellite fire detection)",
}


def normalize_alert(raw: dict[str, Any], now: datetime | None = None) -> dict[str, Any] | None:
    coords = _coords(raw.get("point"))
    if coords is None:
        return None
    now = now or datetime.now(timezone.utc)
    started = parse_time(raw.get("startedOn")) or parse_time(raw.get("createdOn"))
    expires = parse_time(raw.get("expireOn"))
    active = expires is None or expires > now
    if expires is None and started is not None and now - started > timedelta(days=7):
        active = False  # open-ended alerts older than a week are history
    return _feature(
        coords,
        {
            "id": raw.get("id"),
            "kind": "alert",
            "title": raw.get("title") or "Alert",
            "type": raw.get("referenceType") or "other",
            "source": raw.get("source"),
            "source_name": ALERT_SOURCES.get(raw.get("source") or "", raw.get("source")),
            "description": raw.get("description"),
            "started_at": started.isoformat() if started else None,
            "expires_at": expires.isoformat() if expires else None,
            "active": active,
            "verified": bool(raw.get("verified")),
            "population_affected_area": _population(raw.get("affectedDemography")),
        },
    )


def get_alerts(days: int = 14) -> tuple[dict[str, Any], dict[str, Any]]:
    def load():
        if FIXTURE_DIR:
            return _fixture("rain_alerts.json")["alerts"]["results"]
        return _get("alert/", {"ordering": "-created_on", "limit": 300}).get("results") or []

    raw, meta = cached("alerts", 300, load)
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)
    features = []
    for item in raw:
        feature = normalize_alert(item, now)
        if not feature:
            continue
        started = parse_time(feature["properties"]["started_at"])
        if FIXTURE_DIR or started is None or started >= cutoff:
            features.append(feature)
    return {"type": "FeatureCollection", "features": features}, meta


# ── Incidents ─────────────────────────────────────────────────────────────────


def normalize_incident(raw: dict[str, Any]) -> dict[str, Any] | None:
    coords = _coords(raw.get("point"))
    if coords is None:
        return None
    hazard = raw.get("hazard") if isinstance(raw.get("hazard"), dict) else {}
    loss = raw.get("loss") if isinstance(raw.get("loss"), dict) else {}

    def count(key: str) -> int:
        value = _num(loss.get(key))
        return int(value) if value is not None and value > 0 else 0

    occurred = parse_time(raw.get("incidentOn"))
    return _feature(
        coords,
        {
            "id": raw.get("id"),
            "kind": "incident",
            "title": raw.get("title") or "Incident",
            "hazard": hazard.get("title") or "Unknown",
            "hazard_color": hazard.get("color") or "#9e9e9e",
            "occurred_on": occurred.date().isoformat() if occurred else None,
            "reported_at": raw.get("reportedOn"),
            "verified": bool(raw.get("verified")),
            "deaths": count("peopleDeathCount"),
            "missing": count("peopleMissingCount"),
            "injured": count("peopleInjuredCount"),
            "houses_destroyed": count("infrastructureDestroyedHouseCount"),
            "houses_affected": count("infrastructureAffectedHouseCount"),
            "families_affected": count("familyAffectedCount"),
            "estimated_loss_npr": _num(loss.get("estimatedLoss")),
        },
    )


def get_incidents(days: int = 7) -> tuple[dict[str, Any], dict[str, Any]]:
    since = (datetime.now(NEPAL_TZ) - timedelta(days=days)).date().isoformat()

    def load():
        if FIXTURE_DIR:
            return _fixture("incidents.json")["incidents"]["results"]
        return _get_all(
            "incident/",
            {"ordering": "-incident_on", "incident_on__gt": since, "expand": "loss,hazard"},
            page_size=500,
            max_items=3000,
        )

    raw, meta = cached(f"incidents_{days}", 900, load)
    features = [f for f in (normalize_incident(r) for r in raw) if f]
    return {"type": "FeatureCollection", "features": features}, meta


# ── Shelters (emergency open spaces) and health facilities ───────────────────

_AREA_RE = re.compile(r"([\d,]+(?:\.\d+)?)\s*m²")


def parse_open_space_area(description: str | None) -> tuple[float | None, float | None]:
    """Pull (total_m2, usable_m2) from BIPAD's open-space description text.

    e.g. "...an area of 18,238.22 m² out of which 14,475 m² is found to be usable"
    """
    if not description:
        return None, None
    values = [float(v.replace(",", "")) for v in _AREA_RE.findall(description)]
    if not values:
        return None, None
    total = values[0]
    usable = values[1] if len(values) > 1 else None
    if usable is not None and usable > total:
        usable = None
    return total, usable


def normalize_resource(raw: dict[str, Any]) -> dict[str, Any] | None:
    coords = _coords(raw.get("point"))
    if coords is None:
        return None
    kind = raw.get("resourceType") or "resource"
    props: dict[str, Any] = {"id": raw.get("id"), "kind": kind, "title": (raw.get("title") or kind).strip()}
    if kind == "openspace":
        total, usable = parse_open_space_area(raw.get("description"))
        area = usable if usable is not None else total
        props.update(
            total_area_m2=total,
            usable_area_m2=usable,
            capacity_estimate=int(area / M2_PER_PERSON) if area else None,
            capacity_basis=(
                f"{'usable' if usable is not None else 'total'} area ÷ {M2_PER_PERSON} m² per person"
                if area
                else None
            ),
        )
    return _feature(coords, props)


def get_resources(resource_type: str) -> tuple[dict[str, Any], dict[str, Any]]:
    if resource_type not in {"openspace", "health"}:
        raise ValueError("resource_type must be 'openspace' or 'health'")

    def load():
        if FIXTURE_DIR:
            return _fixture("resources.json")[resource_type]["results"]
        fields = "id,title,point,ward,resourceType" + (",description" if resource_type == "openspace" else "")
        return _get_all("resource/", {"resource_type": resource_type, "fields": fields}, page_size=2000, max_items=40000)

    # Inventories change rarely: refresh daily.
    raw, meta = cached(f"resource_{resource_type}", 24 * 3600, load)
    features = [f for f in (normalize_resource(r) for r in raw) if f]
    return {"type": "FeatureCollection", "features": features}, meta


def get_open_space_detail(resource_id: int) -> dict[str, Any]:
    """Full record for one open space (access, ownership, land use)."""
    if FIXTURE_DIR:
        return {}

    def load():
        return _get(f"resource/{int(resource_id)}/")

    data, _ = cached(f"resource_detail_{int(resource_id)}", 7 * 24 * 3600, load)
    keys = ("usableArea", "totalArea", "accessToSite", "ownership", "currentLandUse", "address", "elevation", "issue", "specialFeature")
    return {k: data.get(k) for k in keys if data.get(k) not in (None, "")}


# ── Administrative areas ──────────────────────────────────────────────────────


def get_districts() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    def load():
        if FIXTURE_DIR:
            return _fixture("districts.json")["results"]
        rows = _get("district/", {"limit": 200}).get("results") or []
        out = []
        for row in rows:
            centroid = (row.get("centroid") or {}).get("coordinates")
            out.append(
                {
                    "id": row.get("id"),
                    "title": row.get("title"),
                    "bbox": row.get("bbox"),
                    "centroid": centroid,
                    "province": row.get("province"),
                }
            )
        return out

    rows, meta = cached("districts", 7 * 24 * 3600, load)
    rows = [r for r in rows if r.get("bbox") and len(r["bbox"]) == 4]
    return sorted(rows, key=lambda r: r.get("title") or ""), meta
