# DisasterLense AI — System Architecture

## Overview

DisasterLense AI is an emergency-response decision-support platform built around real geospatial data, satellite-derived flood extent analysis, and evidence-grounded AI reporting. The system uses a React + TypeScript frontend with a FastAPI Python backend, preserving the full analytical pipeline.

## Architecture Diagram

```mermaid
flowchart TD
    subgraph Frontend["React + Vite Frontend (:5173)"]
        EarthIntro["3D Earth Intro<br/>Three.js Globe"]
        Dashboard["Command Centre Dashboard"]
        GoogleMaps["Google Maps JS API<br/>(Leaflet Fallback)"]
        Sidebar["Intelligence Sidebar"]
        Metrics["Metrics Bar"]
        Header["Header & Geocoding Search"]
        
        EarthIntro -->|"Enter Command Centre"| Dashboard
        Dashboard --> Header
        Dashboard --> GoogleMaps
        Dashboard --> Sidebar
        Dashboard --> Metrics
    end

    subgraph Backend["FastAPI Backend (:8000)"]
        API["REST API Endpoints"]
        
        subgraph Services["Python Service Layer"]
            CD["Change Detection"]
            CTX["Context Service"]
            PRI["Priority Service"]
            RT["Routing Service"]
            WX["Weather Service"]
            FI["Future Impact"]
            LLM["LLM Report Service"]
        end
        
        API --> Services
    end

    subgraph Data["Local Data Files"]
        Flood["flood_extent.geojson"]
        AOI["aoi.geojson"]
        Roads["roads.geojson"]
        Hospitals["hospitals.geojson"]
        Bridges["bridges.geojson"]
        Destinations["demo_destinations.geojson"]
        PopRaster["worldpop_nakhhu.tif"]
        DEM["copernicus_dem_nakhhu.tif"]
    end

    subgraph External["External APIs"]
        OpenMeteo["Open-Meteo API<br/>(Free, no key required)"]
        Gemini["Google Gemini API<br/>(Optional)"]
        GMaps["Google Maps Platform<br/>(Optional)"]
        Nominatim["Nominatim Geocoder<br/>(Free)"]
    end

    Frontend -->|"HTTP / JSON"| Backend
    Services --> Data
    WX --> OpenMeteo
    LLM --> Gemini
    GoogleMaps --> GMaps
    API --> Nominatim
```

## Component Details

### Frontend (React 18 + TypeScript + Vite)

| Component | Purpose |
|-----------|---------|
| `EarthIntro` | 3D rotating Earth globe using Three.js with atmosphere lighting & stars. Skippable, saves state in `sessionStorage` |
| `Dashboard` | Command-centre shell coordinating map, header location search, sidebar tabs, and bottom metrics bar |
| `MapView` | Primary Google Maps JavaScript API integration with satellite view, layer controls, and interactive feature inspector. Includes an automatic Leaflet / CartoDB Dark Matter map fallback when `VITE_GOOGLE_MAPS_API_KEY` is not provided |
| `Header` | Brand identity, event context label, geocoding location search, API health status indicators, refresh action |
| `Sidebar` | Tabbed intelligence panels: Risk & Intelligence, Evacuation Routes, Live Weather, AI Incident Report |
| `MetricsBar` | Bottom ribbon displaying impact metrics: AOI area, affected area, affected %, population exposure, roads, hospitals, bridges |
| `PriorityPanel` | Ranked priority zones, risk scoring, contributing factors, future impact forecasting, satellite change metadata |
| `RoutePanel` | Access routes evaluation, destination selector, risk scores, road flood intersection warnings, safety disclaimers |
| `WeatherPanel` | Real-time weather, 24h recent/forecast rainfall, humidity, wind, and 5-day daily forecast from Open-Meteo |
| `ReportPanel` | Gemini-powered evidence-grounded incident report generation, text export, clipboard copy, operational disclaimers |

### Backend (FastAPI + Python Services)

| Endpoint | Method | Service Module | Description |
|----------|--------|----------------|-------------|
| `/api/health` | GET | — | System health check and API key configuration state |
| `/api/config` | GET | — | Feature configuration matrix |
| `/api/flood-extent` | GET | `src.change_detection.service` | Candidate flood extent GeoJSON |
| `/api/aoi` | GET | — | Analysis boundary polygon GeoJSON |
| `/api/layers/{name}` | GET | — | Infrastructure layers (`hospitals`, `roads`, `bridges`, `destinations`) |
| `/api/destinations` | GET | — | Verified/demo shelter destinations GeoJSON |
| `/api/impact` | GET | `src.context.service` | Spatial area impact, WorldPop exposure, asset intersection counts |
| `/api/routes` | GET | `src.routing.service` | NetworkX graph road routes and flood intersection risk analysis |
| `/api/weather/live` | GET | `src.weather.service` | Real-time weather and forecast from Open-Meteo |
| `/api/weather/historical` | GET | `src.weather.service` | Historical rainfall records |
| `/api/priority` | GET | `src.priority.service` | Weighted priority zone scoring and evidence breakdown |
| `/api/future-impact` | GET | `src.future.service` | Future risk severity, rainfall factors, alert factors |
| `/api/temporal-change` | GET | `src.change_detection.temporal` | SAR backscatter change detection metadata and timeframe |
| `/api/report` | POST | `src.llm.service` | Grounded AI situation report generated via Gemini |
| `/api/geocode` | POST | `src.ui.interactive_map` | Nominatim address and landmark geocoding |

## Data Flow

### 1. Flood Impact & Priority Analysis
```
flood_extent.geojson ──▶ load_change_result() ──▶ ChangeResult
                                                        │
aoi.geojson + roads/hospitals/bridges ──▶ build_context() ──▶ ContextResult
                                                                │
                                                build_priority() ──▶ PriorityResult
                                                                        │
                                                        build_future_impact() ──▶ FutureImpact
```

### 2. Evacuation Route Assessment
```
roads.geojson + flood_extent.geojson ──▶ build_road_graph() ──▶ NetworkX Graph
                                                                     │
demo_destinations.geojson ──▶ build_routes() ──▶ RoutingResult (per route: distance_km, risk_score, affected_segments)
```

### 3. Grounded AI Incident Reporting
```
ChangeResult + ContextResult + PriorityResult + RoutingResult
    │
    ▼
extract_evidence() ──▶ Grounded JSON context
    │
    ▼
build_report_prompt() ──▶ Constrained LLM prompt
    │
    ▼
GeminiProvider.generate() ──▶ Validated IncidentReport (fallback if key omitted)
```

## Mapping & Fallback Architecture

1. **Primary Operational Map**: Google Maps JavaScript API with Satellite/Roadmap base layer, polygon styles, custom circle markers, and polylines.
2. **Interactive Fallback Map**: Leaflet JS with CartoDB Dark Matter vector tile styling, rendering GeoJSON layers dynamically when `VITE_GOOGLE_MAPS_API_KEY` is not present.
3. **Location Search**: Nominatim geocoder converts search strings to latitude/longitude coordinates, which pans the map viewport.

## Configuration & Environment Variables

| Variable | Required | Purpose |
|----------|----------|---------|
| `GOOGLE_MAPS_API_KEY` | Optional | Google Maps API display (Backend validation) |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional | Google Maps JavaScript API (Frontend browser client) |
| `GEMINI_API_KEY` | Optional | Google Gemini LLM incident report generation |

Open-Meteo weather and Nominatim geocoding require no API keys.

## Data Provenance & Limitations

| Dataset | Source | Status / Limitation |
|---------|--------|---------------------|
| Flood extent | Sentinel-1 SAR change detection (27 Sep 2024) | Candidate geometry; unverified field extent |
| Roads, Hospitals, Bridges | OpenStreetMap extracts | Local area extracts |
| Evacuation Destinations | Historical demo locations | Unverified operational status |
| Population Exposure | WorldPop 2025 raster | Spatial raster proxy, not an event-day census |
| Elevation & DEM | Copernicus GLO-90 DEM | Reference terrain dataset |
