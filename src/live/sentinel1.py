"""Near-real-time flood mapping from Sentinel-1 radar for any area of Nepal.

Data: Sentinel-1 "RTC" (radiometrically terrain-corrected gamma0) and the
Copernicus 30 m DEM, both from Microsoft Planetary Computer. No account is
needed; files are cloud-optimised GeoTIFFs, so only the pixels of the area
asked for are downloaded.

Method (standard change-detection approach for SAR flood mapping):

1. Post-event image: the newest pass over the area on or before the chosen
   date. If several image frames from the same pass cover the area, they're
   stitched together.
2. Baseline: the median of up to 3 earlier passes from the *same orbit*
   (same viewing geometry), 6–60 days before. A median suppresses noise and
   one-off wet days.
3. Water threshold: Otsu's method on the post image's dB histogram, clamped
   to [-20, -15] dB; falls back to -17 dB when there isn't enough water to
   split the histogram.
4. Flood = post < water threshold AND post − baseline ≤ −3 dB
   (new, darkening water). Water that was already dark in the baseline is
   reported as permanent water (rivers, lakes), not flood.
5. Slopes steeper than 8° are masked: radar shadow in mountains looks like
   water. Clusters smaller than the minimum mapping unit are dropped.

Output is a *candidate* flood extent from satellite evidence, not a field-
verified map. Flooding under vegetation or in dense built-up areas is often
missed by C-band radar.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Iterable, Optional

import numpy as np
import requests

from .bipad import DISK_CACHE_DIR, USER_AGENT

logger = logging.getLogger(__name__)

STAC_URL = os.getenv("PC_STAC_URL", "https://planetarycomputer.microsoft.com/api/stac/v1")
SAS_URL = os.getenv("PC_SAS_URL", "https://planetarycomputer.microsoft.com/api/sas/v1/token")
S1_COLLECTION = "sentinel-1-rtc"
DEM_COLLECTION = "cop-dem-glo-30"

MAX_AREA_DEG2 = 0.25          # ~50 km × 50 km
MAX_PIXELS_PER_SIDE = 1500    # resolution coarsens for bigger areas
MIN_RESOLUTION_M = 20.0
POST_SEARCH_DAYS = 12         # how far back to look for the post-event pass
BASELINE_MIN_DAYS = 6
BASELINE_MAX_DAYS = 60
BASELINE_SCENES = 3
CHANGE_DB = -3.0
DEFAULT_WATER_DB = -17.0
WATER_DB_RANGE = (-20.0, -15.0)
MAX_SLOPE_DEG = 8.0
MIN_MAPPING_UNIT_M2 = 5000.0  # 0.5 ha: removes speckle and sandbar noise
NOISE_FRACTION = 0.003        # mapped "flood" below 0.3% of the area is within method noise

RESULT_CACHE_DIR = DISK_CACHE_DIR / "floodmaps"


class FloodMapError(RuntimeError):
    """User-facing error: no imagery, area too large, source unreachable."""


# ── Planetary Computer access ────────────────────────────────────────────────

_session = requests.Session()
_session.headers.update({"User-Agent": USER_AGENT})
try:
    from requests.adapters import HTTPAdapter
    from urllib3.util.retry import Retry

    _retry = Retry(total=4, backoff_factor=1.5, status_forcelist=(429, 500, 502, 503, 504),
                   allowed_methods=frozenset({"GET", "POST"}))
    _session.mount("https://", HTTPAdapter(max_retries=_retry))
except Exception:  # pragma: no cover - very old urllib3
    pass
_tokens: dict[str, tuple[float, str]] = {}


def _sas_token(collection: str) -> str:
    """Anonymous read token for a Planetary Computer collection (cached)."""
    hit = _tokens.get(collection)
    if hit and hit[0] > time.time() + 300:
        return hit[1]
    response = _session.get(f"{SAS_URL}/{collection}", timeout=30)
    response.raise_for_status()
    data = response.json()
    expiry = data.get("msft:expiry")
    try:
        expires_at = datetime.fromisoformat(expiry.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        expires_at = time.time() + 1800
    _tokens[collection] = (expires_at, data["token"])
    return data["token"]


def _signed(href: str, collection: str) -> str:
    return f"{href}?{_sas_token(collection)}"


def stac_search(collection: str, bbox: list[float], start: datetime, end: datetime, limit: int = 100) -> list[dict]:
    body = {
        "collections": [collection],
        "bbox": bbox,
        "datetime": f"{start.strftime('%Y-%m-%dT%H:%M:%SZ')}/{end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
        "limit": limit,
    }
    response = _session.post(f"{STAC_URL}/search", json=body, timeout=60)
    response.raise_for_status()
    return response.json().get("features", [])


# ── Scene selection ──────────────────────────────────────────────────────────


@dataclass
class Pass:
    """One satellite pass over the area: may be several adjacent frames."""

    when: datetime
    platform: str
    relative_orbit: Optional[int]
    orbit_state: Optional[str]
    items: list[dict]

    @property
    def day(self) -> str:
        return self.when.date().isoformat()

    def coverage(self, bbox: list[float]) -> float:
        """Fraction of bbox inside this pass's image footprint (0–1)."""
        from shapely.geometry import box, shape
        from shapely.ops import unary_union

        area = box(*bbox)
        footprints = [shape(i["geometry"]) for i in self.items if i.get("geometry")]
        if not footprints:
            return 1.0  # unknown footprint: assume full, the pixel check will tell
        return float(unary_union(footprints).intersection(area).area / area.area)

    def describe(self) -> dict[str, Any]:
        return {
            "date": self.day,
            "time_utc": self.when.strftime("%Y-%m-%d %H:%M"),
            "platform": self.platform,
            "relative_orbit": self.relative_orbit,
            "orbit_direction": self.orbit_state,
            "scene_ids": [i["id"] for i in self.items],
        }


def _item_time(item: dict) -> datetime:
    return datetime.fromisoformat(item["properties"]["datetime"].replace("Z", "+00:00"))


def group_passes(items: Iterable[dict]) -> list[Pass]:
    """Group frames from the same platform/orbit acquired within minutes."""
    passes: list[Pass] = []
    for item in sorted(items, key=_item_time):
        props = item["properties"]
        when = _item_time(item)
        orbit = props.get("sat:relative_orbit")
        platform = (props.get("platform") or "sentinel-1").lower()
        for p in passes:
            if p.platform == platform and p.relative_orbit == orbit and abs((p.when - when).total_seconds()) < 600:
                p.items.append(item)
                break
        else:
            passes.append(Pass(when, platform, orbit, props.get("sat:orbit_state"), [item]))
    return passes


MIN_GOOD_COVERAGE = 0.6
MIN_USABLE_COVERAGE = 0.3
SWAP_WINDOW = timedelta(days=2)


def choose_scenes(
    passes: list[Pass],
    target: datetime,
    post_search_days: int = POST_SEARCH_DAYS,
    bbox: Optional[list[float]] = None,
) -> tuple[Pass, list[Pass]]:
    """Newest pass on/before target, plus same-orbit baseline passes.

    Recency matters most in an emergency, so the newest pass covering at
    least 30% of the area wins. It is swapped for an older pass only if that
    one is at most 2 days older and covers the area well (≥60%) while the
    newest doesn't. Partial coverage is always reported.
    """
    candidates = [p for p in passes if target - timedelta(days=post_search_days) <= p.when <= target]
    if not candidates:
        raise FloodMapError(
            f"No Sentinel-1 pass over this area in the {post_search_days} days up to {target.date()}."
        )

    def cover(p: Pass) -> float:
        return p.coverage(bbox) if bbox else 1.0

    def preference(p: Pass) -> list[Pass]:
        """Candidates in order of preference, starting from p."""
        better = [
            q for q in candidates
            if q is not p and p.when - SWAP_WINDOW <= q.when < p.when
            and cover(q) >= MIN_GOOD_COVERAGE > cover(p)
        ]
        return sorted(better, key=lambda q: q.when, reverse=True) + [p]

    newest_first = sorted(candidates, key=lambda p: p.when, reverse=True)
    usable = [p for p in newest_first if cover(p) >= MIN_USABLE_COVERAGE] or sorted(candidates, key=cover, reverse=True)
    ordered: list[Pass] = []
    for p in usable:
        for q in preference(p):
            if q not in ordered:
                ordered.append(q)

    # Prefer the first pass in that order that has a same-orbit baseline.
    for post in ordered:
        baseline = [
            p for p in passes
            if p.relative_orbit == post.relative_orbit
            and timedelta(days=BASELINE_MIN_DAYS) <= post.when - p.when <= timedelta(days=BASELINE_MAX_DAYS)
        ]
        baseline = sorted(baseline, key=lambda p: p.when, reverse=True)[:BASELINE_SCENES]
        if baseline:
            return post, baseline
    raise FloodMapError(
        "Found a recent pass but no earlier pass from the same orbit within "
        f"{BASELINE_MAX_DAYS} days to compare against."
    )


# ── Raster reading ───────────────────────────────────────────────────────────


@dataclass
class Grid:
    crs: str
    transform: Any
    width: int
    height: int
    resolution: float


def utm_epsg(lng: float, lat: float) -> int:
    zone = int((lng + 180) // 6) + 1
    return (32600 if lat >= 0 else 32700) + zone


def make_grid(bbox: list[float]) -> Grid:
    from pyproj import Transformer
    from rasterio.transform import from_origin

    west, south, east, north = bbox
    epsg = utm_epsg((west + east) / 2, (south + north) / 2)
    to_utm = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    xs, ys = zip(*[to_utm.transform(x, y) for x, y in ((west, south), (west, north), (east, south), (east, north))])
    minx, maxx, miny, maxy = min(xs), max(xs), min(ys), max(ys)
    extent = max(maxx - minx, maxy - miny)
    resolution = max(MIN_RESOLUTION_M, math.ceil(extent / MAX_PIXELS_PER_SIDE))
    width = int(math.ceil((maxx - minx) / resolution))
    height = int(math.ceil((maxy - miny) / resolution))
    return Grid(f"EPSG:{epsg}", from_origin(minx, maxy, resolution, resolution), width, height, float(resolution))


def read_to_grid(href: str, grid: Grid, resampling: str = "average", nodata: Optional[float] = None) -> np.ndarray:
    """Read only the needed part of a (remote) raster onto the target grid.

    Uses a decimated read so GDAL pulls from overviews when the grid is
    coarser than the source, then reprojects in memory.
    """
    import rasterio
    from affine import Affine
    from rasterio.enums import Resampling
    from rasterio.warp import reproject, transform_bounds
    from rasterio.windows import from_bounds

    env = {
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.tiff",
        "GDAL_HTTP_MAX_RETRY": "3",
        "GDAL_HTTP_RETRY_DELAY": "2",
        "VSI_CACHE": "TRUE",
    }
    out = np.full((grid.height, grid.width), np.nan, dtype="float32")
    left, top = grid.transform.c, grid.transform.f
    right, bottom = left + grid.width * grid.resolution, top - grid.height * grid.resolution
    with rasterio.Env(**env), rasterio.open(href) as src:
        src_nodata = nodata if nodata is not None else src.nodata
        bounds = transform_bounds(grid.crs, src.crs, left, bottom, right, top, densify_pts=21)
        window = from_bounds(*bounds, transform=src.transform).round_offsets().round_lengths()
        window = window.intersection(rasterio.windows.Window(0, 0, src.width, src.height))
        if window.width <= 0 or window.height <= 0:
            return out
        src_res = abs(src.transform.a)
        factor = max(1.0, grid.resolution / src_res / 1.5)  # keep some oversampling
        out_h = max(1, int(window.height / factor))
        out_w = max(1, int(window.width / factor))
        data = src.read(
            1,
            window=window,
            out_shape=(out_h, out_w),
            resampling=getattr(Resampling, resampling),
            masked=False,
        ).astype("float32")
        win_transform = src.window_transform(window) @ Affine.scale(window.width / out_w, window.height / out_h)
        if src_nodata is not None:
            data[data == src_nodata] = np.nan
        reproject(
            data,
            out,
            src_transform=win_transform,
            src_crs=src.crs,
            src_nodata=np.nan,
            dst_transform=grid.transform,
            dst_crs=grid.crs,
            dst_nodata=np.nan,
            resampling=getattr(Resampling, resampling),
        )
    return out


def to_db(gamma0: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        db = 10.0 * np.log10(gamma0)
    db[~np.isfinite(db)] = np.nan
    return db


def read_pass_db(p: Pass, grid: Grid, reader: Callable[[str, Grid], np.ndarray]) -> np.ndarray:
    """Mosaic all frames of one pass onto the grid, in dB, lightly despeckled."""
    mosaic = np.full((grid.height, grid.width), np.nan, dtype="float32")
    for item in p.items:
        asset = item["assets"].get("vv")
        if not asset:
            continue
        values = reader(asset["href"], grid)
        values[(values <= 0)] = np.nan
        fill = np.isnan(mosaic) & np.isfinite(values)
        mosaic[fill] = values[fill]
    return despeckle(to_db(mosaic))


def despeckle(db: np.ndarray, size: int = 3) -> np.ndarray:
    """3×3 median filter that ignores NaNs (radar speckle suppression).

    Pure numpy, so it doesn't depend on scipy's compiled extensions.
    """
    valid = np.isfinite(db)
    if not valid.any():
        return db
    pad = size // 2
    padded = np.pad(db.astype("float32"), pad, mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(padded, (size, size))
    with np.errstate(all="ignore"):
        import warnings

        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN windows
            smoothed = np.nanmedian(windows.reshape(db.shape[0], db.shape[1], -1), axis=2)
    smoothed[~valid] = np.nan
    return smoothed.astype("float32")


def slope_degrees(dem: np.ndarray, resolution: float) -> np.ndarray:
    gy, gx = np.gradient(np.where(np.isfinite(dem), dem, np.nanmean(dem) if np.isfinite(dem).any() else 0), resolution)
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    slope[~np.isfinite(dem)] = np.nan
    return slope


# ── Classification ───────────────────────────────────────────────────────────


def otsu_threshold(values: np.ndarray, bins: int = 256) -> Optional[float]:
    values = values[np.isfinite(values)]
    if values.size < 500:
        return None
    lo, hi = np.percentile(values, [0.5, 99.5])
    hist, edges = np.histogram(np.clip(values, lo, hi), bins=bins, range=(lo, hi))
    centers = (edges[:-1] + edges[1:]) / 2
    weight1 = np.cumsum(hist)
    weight2 = weight1[-1] - weight1
    mean1 = np.cumsum(hist * centers) / np.maximum(weight1, 1)
    total_mean = (hist * centers).sum() / max(hist.sum(), 1)
    mean2 = (total_mean * weight1[-1] - np.cumsum(hist * centers)) / np.maximum(weight2, 1)
    between = weight1 * weight2 * (mean1 - mean2) ** 2
    return float(centers[int(np.argmax(between))])


def water_threshold(post_db: np.ndarray) -> tuple[float, str]:
    """Otsu split of the post-event image, clamped to a plausible water range.

    Only trusted when the image really has two populations: enough dark
    pixels, clearly darker than the rest. Otherwise (e.g. dry season, almost
    no open water) the split is meaningless and a standard value is used.
    """
    values = post_db[np.isfinite(post_db)]
    otsu = otsu_threshold(values)
    if otsu is None:
        return DEFAULT_WATER_DB, "default (too few valid pixels for an adaptive threshold)"
    dark, bright = values[values < otsu], values[values >= otsu]
    dark_fraction = dark.size / values.size
    gap = float(bright.mean() - dark.mean()) if dark.size and bright.size else 0.0
    if dark_fraction < 0.002 or gap < 6.0 or dark.mean() > -14.0:
        return DEFAULT_WATER_DB, "default (image has little open water to calibrate on)"
    lo, hi = WATER_DB_RANGE
    clamped = min(max(otsu, lo), hi)
    note = "adaptive (Otsu)" if clamped == otsu else f"adaptive (Otsu {otsu:.1f} dB, clamped to water range)"
    return clamped, note


def remove_small(mask: np.ndarray, min_pixels: int) -> np.ndarray:
    """Drop connected clusters smaller than min_pixels (uses GDAL's sieve)."""
    from rasterio.features import sieve

    if not mask.any() or min_pixels <= 1:
        return mask
    sieved = sieve(mask.astype("uint8"), size=min_pixels, connectivity=8)
    return (sieved == 1) & mask


def classify(
    post_db: np.ndarray,
    baseline_db: np.ndarray,
    slope: Optional[np.ndarray],
    resolution: float,
) -> dict[str, Any]:
    valid = np.isfinite(post_db) & np.isfinite(baseline_db)
    steep = np.zeros_like(valid)
    if slope is not None:
        steep = np.isfinite(slope) & (slope > MAX_SLOPE_DEG)
    usable = valid & ~steep

    threshold, threshold_basis = water_threshold(np.where(usable, post_db, np.nan))
    post_water = usable & (post_db < threshold)
    base_water = usable & (baseline_db < threshold)
    darkened = usable & ((post_db - baseline_db) <= CHANGE_DB)

    min_pixels = max(2, int(round(MIN_MAPPING_UNIT_M2 / (resolution * resolution))))
    flood = remove_small(post_water & darkened & ~base_water, min_pixels)
    permanent = remove_small(post_water & base_water, min_pixels)
    pixel_km2 = resolution * resolution / 1e6
    return {
        "flood": flood,
        "permanent": permanent,
        "threshold_db": threshold,
        "threshold_basis": threshold_basis,
        "valid_fraction": float(valid.mean()) if valid.size else 0.0,
        "steep_fraction": float(steep[valid].mean()) if valid.any() else 0.0,
        "flood_km2": float(flood.sum() * pixel_km2),
        "permanent_water_km2": float(permanent.sum() * pixel_km2),
        "analysed_km2": float(usable.sum() * pixel_km2),
    }


def mask_to_geojson(mask: np.ndarray, grid: Grid, kind: str, simplify_m: Optional[float] = None) -> list[dict]:
    """Vectorise a boolean mask and reproject to WGS84."""
    from pyproj import Transformer
    from rasterio.features import shapes
    from shapely.geometry import mapping, shape
    from shapely.ops import transform as shp_transform, unary_union

    if not mask.any():
        return []
    polys = [shape(g) for g, v in shapes(mask.astype("uint8"), mask=mask, transform=grid.transform) if v == 1]
    merged = unary_union(polys).simplify(simplify_m or grid.resolution * 0.75, preserve_topology=True)
    to_wgs = Transformer.from_crs(grid.crs, "EPSG:4326", always_xy=True).transform
    geoms = list(merged.geoms) if merged.geom_type == "MultiPolygon" else [merged]
    features = []
    for g in geoms:
        if g.is_empty:
            continue
        area_km2 = g.area / 1e6
        features.append(
            {
                "type": "Feature",
                "geometry": mapping(shp_transform(to_wgs, g)),
                "properties": {"kind": kind, "area_km2": round(area_km2, 4)},
            }
        )
    return sorted(features, key=lambda f: -f["properties"]["area_km2"])


def confidence_assessment(result: dict[str, Any], post: Pass, baseline: list[Pass], target: Optional[datetime] = None) -> dict[str, Any]:
    reasons, score = [], 3
    if result["analysed_km2"] > 0 and result["flood_km2"] < NOISE_FRACTION * result["analysed_km2"]:
        reasons.append(
            f"Mapped change ({result['flood_km2']:.2f} km²) is within this method's normal noise "
            f"(<{NOISE_FRACTION:.1%} of the area): treat as no significant new flooding."
        )
    if len(baseline) >= 2:
        reasons.append(f"Baseline is the median of {len(baseline)} earlier passes from the same orbit.")
    else:
        score -= 1
        reasons.append("Baseline uses a single earlier pass, so noise is higher.")
    if result["threshold_basis"].startswith("adaptive"):
        reasons.append(f"Water threshold {result['threshold_db']:.1f} dB found from the image itself.")
    else:
        reasons.append(f"Water threshold fixed at {result['threshold_db']:.1f} dB ({result['threshold_basis']}).")
    if result["valid_fraction"] < 0.7:
        score -= 1
        reasons.append(
            f"Only {result['valid_fraction']:.0%} of the area is imaged by both passes "
            "(the area is at the edge of the satellite's swath); flooding outside it can't be seen."
        )
    if result["steep_fraction"] > 0.5:
        score -= 1
        reasons.append(f"{result['steep_fraction']:.0%} of the area is steep and excluded (radar shadow risk).")
    reference = target or datetime.now(timezone.utc)
    age_days = (reference - post.when).total_seconds() / 86400
    if age_days > 2:
        when = "the requested date" if target else "now"
        reasons.append(f"The image was taken {age_days:.0f} days before {when}; conditions may have changed since.")
    level = "high" if score >= 3 else "medium" if score == 2 else "low"
    return {"level": level, "reasons": reasons}


# ── Debug output ─────────────────────────────────────────────────────────────


def save_debug(out_dir: Path, grid: Grid, post_db, baseline_db, slope, result) -> None:
    """GeoTIFFs of the inputs/outputs and a quick-look PNG (baseline | post | result)."""
    import rasterio
    from PIL import Image

    out_dir.mkdir(parents=True, exist_ok=True)
    profile = dict(driver="GTiff", width=grid.width, height=grid.height, count=1, crs=grid.crs,
                   transform=grid.transform, compress="deflate")
    for name, arr in (("post_db", post_db), ("baseline_db", baseline_db), ("slope_deg", slope)):
        if arr is None:
            continue
        with rasterio.open(out_dir / f"{name}.tif", "w", dtype="float32", nodata=np.nan, **profile) as dst:
            dst.write(arr.astype("float32"), 1)
    classes = np.zeros((grid.height, grid.width), "uint8")
    classes[result["permanent"]] = 1
    classes[result["flood"]] = 2
    with rasterio.open(out_dir / "classes.tif", "w", dtype="uint8", nodata=255, **profile) as dst:
        dst.write(classes, 1)

    def gray(db):
        g = np.clip((db + 25.0) / 25.0, 0, 1) * 255
        g = np.where(np.isfinite(db), g, 0).astype("uint8")
        return np.stack([g, g, g], axis=-1)

    base_img, post_img = gray(baseline_db), gray(post_db)
    result_img = post_img.copy() // 2
    result_img[result["permanent"]] = (40, 90, 255)
    result_img[result["flood"]] = (255, 50, 50)
    if slope is not None:
        steep = np.isfinite(slope) & (slope > MAX_SLOPE_DEG)
        result_img[steep & ~result["flood"]] = (90, 70, 40)
    gap = np.full((grid.height, 6, 3), 255, "uint8")
    panel = np.concatenate([base_img, gap, post_img, gap, result_img], axis=1)
    image = Image.fromarray(panel)
    if image.width > 2400:
        image = image.resize((2400, int(image.height * 2400 / image.width)))
    image.save(out_dir / "quicklook.png")

    (out_dir / "stats.json").write_text(json.dumps(image_stats(post_db, baseline_db, result), indent=2), encoding="utf-8")


def image_stats(post_db, baseline_db, result) -> dict[str, Any]:
    """Small numeric summary of the images, for diagnosing odd results."""
    def pct(a):
        return [round(float(v), 2) for v in np.nanpercentile(a, [1, 5, 50, 95])] if np.isfinite(a).any() else None

    valid = np.isfinite(post_db)
    both = valid & np.isfinite(baseline_db)
    diff = (post_db - baseline_db)[both]
    return {
        "post_db_p1_p5_p50_p95": pct(post_db),
        "baseline_db_p1_p5_p50_p95": pct(baseline_db),
        "post_minus_baseline_p1_p5_p50": [round(float(v), 2) for v in np.percentile(diff, [1, 5, 50])] if diff.size else None,
        "fraction_post_below_minus15": round(float((post_db[valid] < -15).mean()), 4) if valid.any() else None,
        "fraction_darkened_3db": round(float((diff <= CHANGE_DB).mean()), 4) if diff.size else None,
        "threshold_db": round(float(result["threshold_db"]), 2),
    }


# ── Orchestration ────────────────────────────────────────────────────────────


def _cache_key(bbox: list[float], post: Pass, baseline: list[Pass]) -> str:
    raw = json.dumps([[round(v, 4) for v in bbox], [i["id"] for i in post.items], [i["id"] for b in baseline for i in b.items]])
    return hashlib.sha1(raw.encode()).hexdigest()[:20]


def map_flood(
    bbox: list[float],
    target_date: Optional[date] = None,
    *,
    search: Callable[..., list[dict]] = stac_search,
    reader: Optional[Callable[[str, Grid], np.ndarray]] = None,
    use_dem: bool = True,
    debug_dir: Optional[Path] = None,
) -> dict[str, Any]:
    """Map candidate flooding in bbox (west, south, east, north) from Sentinel-1."""
    west, south, east, north = bbox
    if not (79.5 <= west < east <= 89 and 25.5 <= south < north <= 31):
        raise FloodMapError("Area must be inside Nepal.")
    if (east - west) * (north - south) > MAX_AREA_DEG2:
        raise FloodMapError("Area too large for satellite flood mapping (max about 50 km × 50 km). Pick a smaller district or zoom in.")

    now = datetime.now(timezone.utc)
    target = (
        datetime.combine(target_date, datetime.max.time(), tzinfo=timezone.utc) if target_date else now
    )
    if target > now:
        target = now

    try:
        items = search(S1_COLLECTION, bbox, target - timedelta(days=BASELINE_MAX_DAYS + POST_SEARCH_DAYS), target)
    except requests.RequestException as exc:
        raise FloodMapError(f"Satellite catalogue unreachable: {type(exc).__name__}") from None
    passes = group_passes(i for i in items if i.get("assets", {}).get("vv"))
    post, baseline = choose_scenes(passes, target, bbox=bbox)
    post_coverage = post.coverage(bbox)

    key = _cache_key(bbox, post, baseline)
    cache_file = RESULT_CACHE_DIR / f"{key}.json"
    if reader is None and debug_dir is None and cache_file.exists():
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            cached["from_cache"] = True
            return cached
        except (OSError, ValueError):
            pass

    grid = make_grid(bbox)

    def s1_reader(href: str, g: Grid) -> np.ndarray:
        return read_to_grid(_signed(href, S1_COLLECTION), g, "average")

    read = reader or s1_reader
    started = time.time()
    try:
        post_db = read_pass_db(post, grid, read)
        baseline_stack = np.stack([read_pass_db(b, grid, read) for b in baseline])
    except Exception as exc:  # network / GDAL errors
        logger.exception("Sentinel-1 read failed")
        raise FloodMapError(f"Could not read satellite images: {type(exc).__name__}: {str(exc)[:200]}") from None
    import warnings

    with np.errstate(all="ignore"), warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # pixels outside every baseline image
        baseline_db = np.nanmedian(baseline_stack, axis=0) if len(baseline) > 1 else baseline_stack[0]

    slope = None
    dem_note = "Slope mask not applied."
    if use_dem:
        try:
            dem_items = search(DEM_COLLECTION, bbox, datetime(2000, 1, 1, tzinfo=timezone.utc), now)
            dem = np.full((grid.height, grid.width), np.nan, dtype="float32")
            for item in dem_items:
                part = (reader or (lambda h, g: read_to_grid(_signed(h, DEM_COLLECTION), g, "bilinear")))(item["assets"]["data"]["href"], grid)
                fill = np.isnan(dem) & np.isfinite(part)
                dem[fill] = part[fill]
            slope = slope_degrees(dem, grid.resolution)
            dem_note = f"Slopes above {MAX_SLOPE_DEG:.0f}° excluded using Copernicus DEM GLO-30."
        except Exception as exc:
            logger.warning("DEM read failed: %s", exc)
            dem_note = "Slope mask unavailable (DEM read failed); mountain shadows may appear as false flooding."

    result = classify(post_db, baseline_db, slope, grid.resolution)
    diagnostics = image_stats(post_db, baseline_db, result)
    if debug_dir is not None:
        try:
            save_debug(Path(debug_dir), grid, post_db, baseline_db, slope, result)
        except OSError as exc:
            logger.warning("Could not save debug output: %s", exc)
    flood_features = mask_to_geojson(result["flood"], grid, "flood")
    water_features = mask_to_geojson(result["permanent"], grid, "permanent_water")

    payload = {
        "status": "ok",
        "bbox": bbox,
        "requested_date": (target_date or now.date()).isoformat(),
        "post": {**post.describe(), "footprint_coverage": round(post_coverage, 3)},
        "baseline": [b.describe() for b in baseline],
        "flood_km2": round(result["flood_km2"], 3),
        "significant_flooding": bool(
            result["analysed_km2"] > 0 and result["flood_km2"] >= NOISE_FRACTION * result["analysed_km2"]
        ),
        "permanent_water_km2": round(result["permanent_water_km2"], 3),
        "analysed_km2": round(result["analysed_km2"], 1),
        "flood_polygons": len(flood_features),
        "flood": {"type": "FeatureCollection", "features": flood_features},
        "permanent_water": {"type": "FeatureCollection", "features": water_features},
        "method": {
            "sensor": "Sentinel-1 C-band SAR, VV polarisation, terrain-corrected gamma0 (RTC)",
            "resolution_m": grid.resolution,
            "water_threshold_db": round(result["threshold_db"], 2),
            "water_threshold_basis": result["threshold_basis"],
            "change_threshold_db": CHANGE_DB,
            "baseline": "median of same-orbit passes 6–60 days earlier",
            "slope_mask": dem_note,
            "min_mapping_unit_m2": MIN_MAPPING_UNIT_M2,
        },
        "coverage": {
            "valid_fraction": round(result["valid_fraction"], 3),
            "steep_fraction_excluded": round(result["steep_fraction"], 3),
        },
        "confidence": confidence_assessment(result, post, baseline, target if target_date else None),
        "warnings": [
            "Candidate flood extent from radar change detection; not field-verified.",
            "Radar misses flooding under dense vegetation and in narrow streets between buildings.",
            "Wet soil, fresh tarmac or smooth surfaces can look like water.",
        ],
        "source": "Copernicus Sentinel-1 via Microsoft Planetary Computer (sentinel-1-rtc); Copernicus DEM GLO-30",
        "diagnostics": diagnostics,
        "processing_seconds": round(time.time() - started, 1),
        "from_cache": False,
    }
    if reader is None:
        try:
            RESULT_CACHE_DIR.mkdir(parents=True, exist_ok=True)
            cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except OSError:
            pass
    return payload
