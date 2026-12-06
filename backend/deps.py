"""Shared dependencies, path constants, and caching for the FastAPI backend."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Data file paths
FLOOD_EXTENT_PATH = ROOT / "data" / "demo" / "flood" / "flood_extent.geojson"
AOI_PATH = ROOT / "data" / "demo" / "flood" / "aoi.geojson"
POPULATION_RASTER_PATH = ROOT / "data" / "raw" / "worldpop_nakhhu.tif"
DEM_RASTER_PATH = ROOT / "data" / "raw" / "copernicus_dem_nakhhu.tif"
ROADS_PATH = ROOT / "data" / "raw" / "roads.geojson"
HOSPITALS_PATH = ROOT / "data" / "raw" / "hospitals.geojson"
BRIDGES_PATH = ROOT / "data" / "raw" / "bridges.geojson"
DESTINATIONS_PATH = ROOT / "data" / "raw" / "demo_destinations.geojson"
DHM_REPORT_PATH = ROOT / "data" / "raw" / "dhm_report_text.txt"

LAYERS = {
    "hospitals": HOSPITALS_PATH,
    "roads": ROADS_PATH,
    "bridges": BRIDGES_PATH,
    "destinations": DESTINATIONS_PATH,
}
