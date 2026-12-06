# DisasterLense AI

**Live disaster intelligence for Nepal**

A decision-support dashboard for emergency responders. It shows what is happening across Nepal right now (river levels, rainfall, official alerts, reported incidents, shelters and health facilities), maps flooding from Sentinel-1 satellite radar, plans evacuation routes that avoid known hazards, and writes an evidence-based situation report.

![Status](https://img.shields.io/badge/status-prototype-orange) ![Python](https://img.shields.io/badge/python-3.11+-blue) ![React](https://img.shields.io/badge/react-18-blue) ![License](https://img.shields.io/badge/license-MIT-green)

> **⚠ Operational caution.** This is a prototype. Satellite flood extents are candidates from radar change detection, not field-verified maps. River gauges can be faulty. Routes use OpenStreetMap roads and know nothing about closures except those in official alerts. Shelter capacities are rough estimates. Confirm everything on the ground before acting.

---

## Contents

- [Quick start (Windows)](#quick-start-windows)
- [What it does](#what-it-does)
- [Satellite flood mapping](#satellite-flood-mapping)
- [Data quality safeguards](#data-quality-safeguards)
- [Data sources](#data-sources)
- [Configuration](#configuration)
- [API](#api)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)

---

## Quick start (Windows)

### First-time setup

You need **Python 3.11+** (the normal installer from python.org) and **Node.js 18+**.

1. **Python environment.** Double-click **`setup_venv.bat`**. It creates `.venv` from your Python 3.11 install and installs `requirements.txt`. Or do it by hand:
   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
   > Build `.venv` from a normal Python install. A Python bundled with a sandboxed coding tool can run at Windows "Low" integrity and won't be able to save any files (see [Troubleshooting](#troubleshooting)).

2. **Frontend packages.**
   ```powershell
   cd frontend
   npm install
   ```

3. **Keys (optional).** Copy `.env.example` to `.env` and add `GEMINI_API_KEY` for AI-written reports. Everything else works without keys.

### Every day

| To… | Double-click |
|-----|--------------|
| Start the app (backend + frontend, opens the browser) | **`start_disasterlense.bat`** |
| Restart the backend after code changes | **`restart_backend.bat`** |
| Re-run the satellite flood-mapping check | **`run_flood_check.bat`** |

The app runs at **http://localhost:5173** and the API docs at **http://localhost:8000/docs**. The backend takes ~20 s to start; if the header says *Offline*, wait and refresh.

Manual start, in two PowerShell windows (PowerShell doesn't accept `&&`, so run commands one per line):

```powershell
# window 1 – backend
.venv\Scripts\Activate.ps1
python -m uvicorn backend.main:app --port 8000

# window 2 – frontend
cd frontend
npm run dev
```

---

## What it does

The header switch has two modes.

### Live Nepal (default)

**Situation tab.** National status (NORMAL / WARNING / DANGER) worked out from live data only.
- River stations at warning or danger level, with level, thresholds, trend and age of the reading
- **Needs checking**: gauges reading high whose recent history looks like a sensor fault
- Active official alerts (DHM floods and heavy rain, Department of Roads closures, ICIMOD fires)
- Heaviest rainfall in the last 24 h at live gauges
- Incidents in the last 7 days with deaths, missing and injured, by hazard

Click any item to jump to it on the map. Data refreshes every 5 minutes.

**Area & Routes tab.**
- **Area picture**: pick any of Nepal's 77 districts for its river stations, official emergency open spaces with rough capacity, health facilities and 30-day incidents.
- **Satellite flood map**: map flooding in the district (or ~9 km around a clicked point) from the latest Sentinel-1 radar pass, or any past date. See [Satellite flood mapping](#satellite-flood-mapping).
- **Evacuation routes**: **click anywhere on the map** (or search a place) for road routes to the 3 nearest official open spaces. Routes steer around rivers at warning/danger, active road-closure alerts, recent flood/landslide incidents and any satellite-mapped flooding, and say when they can't avoid them.

**Weather tab.** Open-Meteo current conditions and 5-day forecast for the selected point or district.

**Report tab.** A situation briefing for Nepal or the selected district, including the satellite flood map if one is shown. It is written by Gemini when `GEMINI_API_KEY` is set, otherwise an automatic summary restates the live figures. The panel says which one you got.

**Map.** Street, satellite and terrain backgrounds; each layer can be toggled.

### Case study: Sep 2024

A replay of the 27 September 2024 Bagmati / Nakhu flood around Khokana, Lalitpur, built from prepared demo data: flood extent, WorldPop population, OSM roads, hospitals and bridges, priority zones, future-risk scoring and the original route analysis. Its flood extent is a prepared demo geometry, not a verified product.

---

## Satellite flood mapping

**How it works** (`src/live/sentinel1.py`):

1. **Find images.** Search Microsoft Planetary Computer for Sentinel-1 radar passes over the area. The newest pass on or before the chosen date is used if it covers at least 30% of the area; an older pass is used only if it is at most 2 days older and covers the area well. Frames from the same pass are stitched together.
2. **Baseline.** Take the median of up to 3 earlier passes from the **same orbit** (same viewing geometry), 6–60 days before.
3. **Read only what's needed.** The images are cloud-optimised GeoTIFFs, so only this area's pixels are downloaded, on a 20 m grid (coarser for large areas).
4. **Classify.**
   - Water = radar backscatter below an adaptive threshold (Otsu, clamped to −20…−15 dB; default −17 dB when the image has too little water to calibrate on).
   - **New flooding** = water now that darkened by ≥3 dB against the baseline.
   - **Permanent water** = water in both, such as rivers and ponds.
5. **Clean up.** Mask slopes steeper than 8° using the Copernicus 30 m DEM, because radar shadow in hills looks like water. Drop patches smaller than 0.5 ha. If the total is below 0.3% of the area, report *no significant flooding*.
6. **Use the result.** Count shelters, health facilities and km of road inside the flood; routes avoid it; the report includes it. Results are cached in `cache/live/floodmaps/`.

**Validation on real data** (`run_flood_check.bat`, Dec 2026):

| Case | Result |
|------|--------|
| Rautahat, Aug 2017 Terai floods (pass of 16 Aug) | Clear new flooding (≈6 km² in the test box, 18 km² district-wide) where the after-image shows new water |
| Saptari, Aug 2017 (pass of 15 Aug) | New flooding along the river corridor (≈2.3 km²); conservative, so water under crops is missed |
| Koshi river, Dec 2026 | Koshi correctly found as ≈16 km² permanent water; remaining change reported as noise |
| Lalitpur, 27 Sep 2024 | No significant flooding. The only pass was ~05:56 local time, before Kathmandu's worst flooding, and imaged half the area |

The check saves before / after / result quick-look images in `cache/live/floodmaps/check/<case>/`. Run it for any area with:
```powershell
.venv\Scripts\python.exe -m src.live.flood_check --bbox 85.25,26.80,85.45,26.95 --date 2017-08-16
```

**Know the limits.**
- Sentinel-1 passes every few days (every 12 days in 2022–2024, when only one satellite worked). Short flash floods in the Kathmandu Valley often drain before the next pass; for those, the live river gauges are the faster warning. Longer Terai floods suit the method best.
- C-band radar misses water under dense vegetation and between buildings, and smooth surfaces can look like water.
- An area can be at most about 50 km × 50 km; for large Terai districts, click a point instead.
- No reference flood maps were used to measure accuracy. Treat areas in km² as indicative.

---

## Data quality safeguards

The raw BIPAD feed can't drive alarms directly. In December 2026, **every** station it listed as above warning or danger was months or years old, and some reported impossible values. DisasterLense recomputes each station's status itself:

| Check | What happens |
|-------|--------------|
| Reading age | ≤3 h *live*, ≤24 h *delayed*, older *offline*: grey, never raises an alarm |
| Impossible values (e.g. 100,008 m, 858,993,472 mm rain) | Flagged as a sensor fault |
| Warning and danger thresholds swapped | Corrected |
| Gauges that report height above sea level (e.g. 1,333 m) | Read correctly |
| **Flip-flopping gauge**: drops ≥1 m within minutes and jumps straight back, or ≥3 abrupt jumps up and down in 48 h | Status **suspect**, listed under *Needs checking* instead of raising an alarm. Example: Lohandra Khola, Dec 2026, flipping between 123.6 m and 125.9 m |

When BIPAD or Overpass is unreachable, the last good copy in `cache/live/` is shown and marked stale.

**Shelter capacity** = usable open area ÷ 3.5 m² per person, read from BIPAD's site descriptions. It ignores access, terrain and services. Shelters without area data show *capacity unknown*.

---

## Data sources

| Data | Source | Refresh |
|------|--------|---------|
| River levels (~280 stations) with warning/danger thresholds | DHM telemetry via [BIPAD portal](https://bipadportal.gov.np), Government of Nepal | 5 min |
| Rainfall (1–24 h totals, hundreds of gauges) | DHM via BIPAD | 5 min |
| Alerts | DHM, Department of Roads, Department of Environment, ICIMOD, via BIPAD | 5 min |
| Incidents with losses | BIPAD | 15 min |
| Emergency open spaces (~1,000) and health facilities | BIPAD national inventories | daily |
| Districts | BIPAD | weekly |
| Roads for routing | © OpenStreetMap contributors (ODbL), via Overpass API | cached 7 days per area |
| Radar imagery | Copernicus Sentinel-1 (ESA), RTC product on [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc) | every pass (~2–12 days) |
| Elevation (slope mask) | Copernicus DEM GLO-30 on Planetary Computer | static |
| Weather | [Open-Meteo](https://open-meteo.com) | on demand |
| Map backgrounds | OpenStreetMap, Esri World Imagery, OpenTopoMap | — |
| Case-study data | Demo flood extent; WorldPop 2025; OSM roads, hospitals, bridges; Copernicus DEM (Nakhu area) | static |

No account or key is needed for any live source.

---

## Configuration

Backend settings go in `.env` at the project root. All are optional.

| Variable | Purpose |
|----------|---------|
| `GEMINI_API_KEY` | AI-written reports ([get a key](https://aistudio.google.com/apikey)) |
| `GEMINI_MODEL` | Gemini model (default `gemini-2.5-flash`) |
| `GOOGLE_MAPS_API_KEY` | Only reported by `/api/health`; the map itself uses the frontend key below |
| `DISASTERLENSE_LIVE_FIXTURES` | Folder of recorded BIPAD responses for offline work, e.g. `tests/fixtures/live` |
| `BIPAD_API_BASE`, `OVERPASS_URLS`, `PC_STAC_URL`, `PC_SAS_URL` | Override data endpoints (Overpass takes a comma-separated list of mirrors) |

Frontend settings go in `frontend/.env`:

| Variable | Purpose |
|----------|---------|
| `VITE_GOOGLE_MAPS_API_KEY` | Google Maps in Case-study mode; Live mode uses Leaflet/OpenStreetMap and needs no key |
| `VITE_API_BASE` | Call a backend somewhere else. By default the frontend calls `/api` on its own address and Vite forwards it to `http://127.0.0.1:8000` (change with `DISASTERLENSE_BACKEND`) |

---

## API

Interactive docs: **http://localhost:8000/docs**

**Live (`/api/live/…`)**

| Endpoint | Returns |
|----------|---------|
| `GET /summary` | National situation: alarms, suspect gauges, rain, active alerts, incidents |
| `GET /rivers`, `/rain`, `/alerts?days=`, `/incidents?days=` | GeoJSON with recomputed status and freshness (`?bbox=w,s,e,n` to filter) |
| `GET /shelters`, `/shelters/{id}`, `/health-facilities?bbox=` | Open spaces with capacity estimates; health facilities |
| `GET /districts` | 77 districts with bounding boxes |
| `GET /area?bbox=` | Everything inside an area, with stats |
| `GET /roads?bbox=` | OSM road network |
| `GET /routes?lat=&lng=&flood_map_id=` | Evacuation routes to the nearest open spaces |
| `GET /flood-map?bbox=&date=` | Sentinel-1 flood map with exposure (can take 30–90 s the first time) |
| `POST /report` | Situation report `{bbox, area_name, flood_map_id}` |

**Case study (`/api/…`)**: `health`, `config`, `flood-extent`, `aoi`, `layers/{name}`, `destinations`, `impact`, `routes`, `priority`, `future-impact`, `temporal-change`, `weather/live`, `weather/historical`, `POST report`, `POST geocode`.

---

## Project structure

```
DisasterLenseAI/
├── backend/
│   ├── main.py                 # FastAPI app, case-study endpoints
│   └── live.py                 # /api/live endpoints
├── src/
│   ├── live/                   # Live Nepal
│   │   ├── bipad.py            #   BIPAD client, status recomputation, caching
│   │   ├── roads.py            #   OSM roads (Overpass) + evacuation routing
│   │   ├── sentinel1.py        #   Satellite flood mapping
│   │   ├── service.py          #   National summary, area picture, report evidence
│   │   └── flood_check.py      #   Real-data validation script
│   ├── change_detection/  context/  priority/  routing/  future/
│   ├── weather/                # Open-Meteo
│   ├── llm/                    # Gemini reports + automatic fallback
│   └── ui/                     # Legacy Streamlit UI
├── frontend/                   # React + Vite + TypeScript
│   └── src/
│       ├── components/live/    # Live map, Situation, Area & Routes, flood card
│       ├── components/         # Header, case-study map and panels, report
│       ├── services/api.ts     # API client
│       └── types/              # incl. live.ts
├── data/                       # Case-study datasets
├── cache/live/                 # Last good live data + flood maps (git-ignored)
├── tests/                      # pytest suite + recorded BIPAD fixtures
├── *.bat                       # Windows launchers
└── requirements.txt
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram and data flow.

---

## Testing

```powershell
.venv\Scripts\python.exe -m pytest tests -q     # 77 tests
cd frontend
npx tsc --noEmit                                # type check
npm run build
```

The live tests run on BIPAD responses recorded in December 2026 (`tests/fixtures/live/`): stale danger statuses, sensor faults, datum gauges, a flip-flopping gauge and routing on real Lalitpur roads. The satellite tests run on synthetic radar scenes with a known flood, river and hillside. `run_flood_check.bat` checks the method against real imagery.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Header says **Offline** right after starting | The backend needs ~20 s to start. Wait and refresh |
| `PermissionError` / "No usable temporary directory" | `.venv` was built from a sandboxed Python running at Low integrity. Run `setup_venv.bat` to rebuild it from a normal Python install |
| `The token '&&' is not a valid statement separator` | Windows PowerShell 5: run the commands on separate lines |
| scipy "extension modules cannot be imported" | Not needed by the live app. For the legacy code: `pip install --force-reinstall scipy`, with OneDrive syncing paused |
| Routes fail with "All Overpass servers failed" | The public OSM servers are busy; try again in a minute. Areas already fetched are cached |
| Flood map: "No Sentinel-1 pass…" | No pass in the 12 days before that date; pick a later date |
| Flood map: "Area too large" | Pick a smaller district or click a point (maps ~9 km around it) |
| A station shows **suspect** | Its last 48 h of readings jump like a faulty gauge. Check the BIPAD station page or with DHM |

---

## Limitations

1. **Satellite flood maps are candidates**: radar change detection, not field-verified, limited by pass timing, vegetation and buildings.
2. **Gauges can fail in ways no rule catches**: a stuck or slowly drifting sensor still looks plausible.
3. **Routes** use OpenStreetMap roads and travel-time guesses; only closures in official alerts are known. "No known hazard" doesn't mean passable.
4. **Shelter capacity** is an area-based estimate; site status, access and services aren't known.
5. **AI reports** restate the evidence for decision support; they are not orders.
6. **Case-study mode** uses prepared demo data for one area and date.
7. **Population exposure** in live mode is BIPAD's estimate of people in a station's area, not inside a flood.

---

## Contributing

1. Don't commit API keys or `.env` files.
2. Run `python -m pytest tests -q` before submitting changes.
3. Record the source and date of any new dataset.
4. Keep verified data, estimates and proxies clearly labelled.

## License

MIT
