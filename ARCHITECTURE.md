# DisasterLense AI — System Architecture

## Overview

DisasterLense AI is a disaster-response decision-support prototype for Nepal. A React + TypeScript frontend talks to a FastAPI backend, which combines:

- **Live data** from the Government of Nepal's BIPAD portal: river levels, rainfall, alerts, incidents, shelters, health facilities
- **Satellite flood mapping** from Sentinel-1 radar (Microsoft Planetary Computer)
- **Evacuation routing** on OpenStreetMap roads
- **Evidence-grounded reports** (Gemini, with an automatic fallback)

A second mode replays the 27 Sep 2024 Bagmati flood from prepared demo data (the original analysis pipeline).

## Architecture Diagram

```mermaid
flowchart TB
    U["User"] --> FE

    subgraph FE["1. React + Vite Frontend (:5173)"]
        INTRO["3D Earth intro<br/>Three.js"]
        LIVEUI["Live Nepal dashboard<br/>components/live"]
        CASEUI["Case-study dashboard<br/>MapView, Sidebar, panels"]
        REPORTUI["Report panel"]
    end

    FE -->|"/api via Vite proxy"| API

    subgraph BE["2. FastAPI Backend (:8000)"]
        API["REST API<br/>backend/main.py, backend/live.py"]
    end

    subgraph LIVE["3. Live services · src/live"]
        BIPAD["BIPAD client<br/>status recomputation, fault checks, cache"]
        S1["Satellite flood mapping<br/>sentinel1.py"]
        ROADS["OSM roads + evacuation routing<br/>roads.py"]
        SVC["Situation, area picture,<br/>report evidence · service.py"]
    end

    subgraph CASE["4. Case-study services"]
        CHANGE["Change detection<br/>src/change_detection"]
        CTX["Context: population, roads,<br/>hospitals, terrain · src/context"]
        PRIORITY["Priority scoring<br/>src/priority"]
        ROUTING["Route assessment<br/>src/routing"]
        FUTURE["Future impact<br/>src/future"]
    end

    subgraph SHARED["5. Shared services"]
        WX["Weather · src/weather"]
        LLM["Report generation · src/llm<br/>Gemini or automatic summary"]
    end

    subgraph EXT["6. External data"]
        BIPADAPI["BIPAD portal<br/>DHM telemetry, alerts, inventories"]
        PC["Planetary Computer<br/>Sentinel-1 RTC, Copernicus DEM"]
        OSM["OpenStreetMap<br/>Overpass API"]
        METEO["Open-Meteo"]
        GEMINI["Google Gemini (optional)"]
        LOCAL["Local demo data<br/>data/demo, data/raw"]
    end

    API --> SVC
    API --> S1
    API --> CASE
    API --> SHARED
    SVC --> BIPAD
    SVC --> ROADS
    SVC --> S1
    BIPAD --> BIPADAPI
    S1 --> PC
    ROADS --> OSM
    WX --> METEO
    LLM --> GEMINI
    CASE --> LOCAL
    CHANGE --> CTX --> PRIORITY
    PRIORITY --> FUTURE

    classDef ui fill:#F0E8FA,stroke:#8261A8,color:#34204D
    classDef api fill:#FFF1D6,stroke:#B88932,color:#513B12
    classDef svc fill:#E5F3E8,stroke:#4F8A60,color:#173D25
    classDef ext fill:#E8F1FA,stroke:#4778A8,color:#172B4D

    class U,INTRO,LIVEUI,CASEUI,REPORTUI ui
    class API api
    class BIPAD,S1,ROADS,SVC,CHANGE,CTX,PRIORITY,ROUTING,FUTURE,WX,LLM svc
    class BIPADAPI,PC,OSM,METEO,GEMINI,LOCAL ext
```

## Main Components

| Component | Location | Responsibility |
|---|---|---|
| Frontend | `frontend/src` | Live Nepal and case-study dashboards, Leaflet / Google maps, panels |
| API | `backend/main.py`, `backend/live.py` | Case-study endpoints (`/api/...`) and live endpoints (`/api/live/...`) |
| BIPAD client | `src/live/bipad.py` | Fetches live feeds; recomputes station status from reading, thresholds and age; flags faulty and flip-flopping gauges; caches last good copy |
| Satellite flood mapping | `src/live/sentinel1.py` | Finds Sentinel-1 passes, reads only the area's pixels, compares with a same-orbit baseline, masks steep slopes, outputs flood polygons |
| Roads and routing | `src/live/roads.py` | OSM roads via Overpass (with mirrors and cache); shortest routes to official open spaces avoiding known hazards and mapped flooding |
| Live situation | `src/live/service.py` | National summary, area picture, flood exposure, report evidence |
| Case-study pipeline | `src/change_detection`, `src/context`, `src/priority`, `src/routing`, `src/future` | Flood extent, exposure, priority zones, routes and future risk for the 2024 demo area |
| Weather | `src/weather` | Open-Meteo current, forecast and historical rainfall |
| Reports | `src/llm` | Builds JSON-safe evidence; Gemini report or deterministic fallback, validated against a schema |
| Legacy UI | `app.py`, `src/ui` | Original Streamlit dashboard |

## Data Flow — Live Nepal

1. Every 5 minutes the frontend asks for the national summary and the live layers.
2. The backend fetches BIPAD feeds (cached 5 min–7 days depending on the feed). It recomputes each station's status, and checks the last 48 h of any station at warning or danger to catch faulty gauges.
3. Selecting a district returns its stations, shelters, health facilities and incidents. Clicking the map asks for evacuation routes: roads come from Overpass, and hazards (alarming stations, road-closure alerts, recent floods or landslides, mapped flooding) are avoided where possible.
4. **Map flooding** searches Planetary Computer, reads the post-event and baseline radar images for the area, classifies new and permanent water, and counts shelters, health facilities and roads inside the flood. The result is cached and can be used by routing and reports.
5. **Report** sends the evidence to Gemini, or produces an automatic summary when Gemini isn't available.

## Data Flow — Case Study

1. Local demo files (flood extent, AOI, roads, hospitals, bridges, WorldPop, DEM) are loaded.
2. Change → context → priority runs once and is cached for 5 minutes. Future impact, routes and the report build on it.
3. The case-study dashboard shows layers, priority zones, future risk and the report.

## Important Limitations

- Satellite flood extents are candidates from radar change detection: not field-verified, limited by pass timing (every few days), vegetation and buildings.
- Gauge checks catch stale, impossible and flip-flopping readings, but not every fault.
- Routes don't confirm that a road is passable; only closures in official alerts are known.
- Shelter capacity is an area-based estimate.
- AI-generated analysis should be checked against its supporting evidence.
- Case-study data are prepared demo datasets and proxies, not verified measurements.

DisasterLense AI is a decision-support prototype, not a replacement for emergency services or official disaster-response systems.
