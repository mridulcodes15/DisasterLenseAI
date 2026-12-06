"""Check satellite flood mapping on real Sentinel-1 data.

Run from the project root:

    python -m src.live.flood_check            # all reference cases
    python -m src.live.flood_check saptari    # one case
    python -m src.live.flood_check --bbox 86.85,26.45,87.05,26.65 --date 2025-10-05

For each case it prints the result and saves, in cache/live/floodmaps/check/<case>/:
  quicklook.png  – baseline | post-event | result (red = new flood, blue = permanent water, brown = steep, masked)
  post_db.tif, baseline_db.tif, classes.tif, slope_deg.tif, stats.json, flood.geojson
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEMO_EXTENT = ROOT / "data" / "demo" / "flood" / "flood_extent.geojson"

CASES = {
    # Known floods that Sentinel-1 imaged while water was still standing.
    "saptari": {
        "bbox": [86.70, 26.45, 86.90, 26.60],
        "date": date(2017, 8, 16),
        "expect": "large flood (Aug 2017 Terai floods, imaged 15 Aug)",
    },
    "rautahat": {
        "bbox": [85.25, 26.80, 85.45, 26.95],
        "date": date(2017, 8, 17),
        "expect": "large flood (Aug 2017 Terai floods, imaged 16 Aug)",
    },
    # Dry season today: the wide Koshi river should be permanent water, little/no flood.
    "koshi_now": {
        "bbox": [86.85, 26.45, 87.05, 26.65],
        "date": None,
        "expect": "permanent water (Koshi river), little or no new flood",
    },
    # The project's demo event. The only pass was ~05:56 local on 27 Sep 2024,
    # before Kathmandu's worst flooding, so little may be visible.
    "lalitpur_2024": {
        "bbox": [85.27, 27.62, 85.34, 27.69],
        "date": date(2024, 9, 28),
        "expect": "little (pass was before the flood peak)",
    },
}


def _out_dir(case: str) -> Path | None:
    """A writable folder for pictures, or None (results are still printed)."""
    bases = [ROOT / "cache" / "live" / "floodmaps" / "check"]
    try:
        bases.append(Path(tempfile.gettempdir()) / "disasterlense_check")
    except OSError:
        pass
    for base in bases:
        try:
            path = base / case
            path.mkdir(parents=True, exist_ok=True)
            probe = path / ".write_test"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            return path
        except OSError:
            continue
    return None


def run_case(name: str, bbox: list[float], target: date | None, expect: str | None) -> bool:
    from shapely.geometry import shape
    from shapely.ops import unary_union

    from src.live.sentinel1 import FloodMapError, map_flood

    out = _out_dir(name)
    print(f"\n=== {name}: {bbox}  date<={target or 'today'}")
    if out is None:
        print("    (cannot write files here, so no pictures; results are printed only)")
    if expect:
        print(f"    expected: {expect}")
    started = time.time()
    try:
        r = map_flood(bbox, target, debug_dir=out)
    except FloodMapError as exc:
        print(f"    FAILED: {exc}")
        return False
    except Exception as exc:  # diagnostic
        print(f"    FAILED with {type(exc).__name__}: {exc}")
        return False
    print(f"    post pass   : {r['post']['time_utc']} UTC {r['post']['platform']} orbit {r['post']['relative_orbit']} "
          f"({r['post']['footprint_coverage']:.0%} of area in footprint)")
    print(f"    baseline    : {', '.join(b['date'] for b in r['baseline'])}")
    print(f"    threshold   : {r['method']['water_threshold_db']} dB – {r['method']['water_threshold_basis']}")
    print(f"    coverage    : {r['coverage']['valid_fraction']:.0%} imaged, {r['coverage']['steep_fraction_excluded']:.0%} steep excluded")
    verdict = "significant" if r["significant_flooding"] else "within noise, i.e. no significant flooding"
    print(f"    NEW FLOOD   : {r['flood_km2']} km² ({r['flood_polygons']} polygons) – {verdict}")
    print(f"    perm. water : {r['permanent_water_km2']} km²")
    print(f"    confidence  : {r['confidence']['level']}")
    d = r["diagnostics"]
    print(f"    post dB p1/p5/p50/p95     : {d['post_db_p1_p5_p50_p95']}")
    print(f"    baseline dB p1/p5/p50/p95 : {d['baseline_db_p1_p5_p50_p95']}")
    print(f"    change dB p1/p5/p50       : {d['post_minus_baseline_p1_p5_p50']}")
    print(f"    darker than -15 dB        : {d['fraction_post_below_minus15']:.2%}   darkened >=3 dB: {d['fraction_darkened_3db']:.2%}")
    print(f"    time        : {time.time() - started:.0f} s")

    if name == "lalitpur_2024" and DEMO_EXTENT.exists() and r["flood"]["features"]:
        demo = json.loads(DEMO_EXTENT.read_text(encoding="utf-8-sig"))
        demo_geom = unary_union([shape(f["geometry"]) for f in demo["features"] if f.get("geometry")]).buffer(0)
        live_geom = unary_union([shape(f["geometry"]) for f in r["flood"]["features"]]).buffer(0)
        print(f"    vs demo     : {demo_geom.intersection(live_geom).area / demo_geom.area:.0%} of the demo extent also mapped")

    if out is not None:
        try:
            features = r["flood"]["features"] + r["permanent_water"]["features"]
            (out / "flood.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": features}), encoding="utf-8")
            print(f"    saved       : {out}")
        except OSError as exc:
            print(f"    (could not save files: {exc})")
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cases", nargs="*", help=f"any of {', '.join(CASES)} (default: all)")
    parser.add_argument("--bbox", help="west,south,east,north for a custom area")
    parser.add_argument("--date", help="YYYY-MM-DD for a custom area (default today)")
    args = parser.parse_args(argv)

    if args.bbox:
        bbox = [float(v) for v in args.bbox.split(",")]
        ok = run_case("custom", bbox, date.fromisoformat(args.date) if args.date else None, None)
        return 0 if ok else 1

    names = args.cases or list(CASES)
    unknown = [n for n in names if n not in CASES]
    if unknown:
        parser.error(f"unknown case(s): {', '.join(unknown)}")
    results = [run_case(n, CASES[n]["bbox"], CASES[n]["date"], CASES[n]["expect"]) for n in names]
    print(f"\n{sum(results)}/{len(results)} cases ran.")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
