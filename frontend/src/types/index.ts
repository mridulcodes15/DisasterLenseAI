/* Types matching the actual FastAPI backend responses */

export interface HealthStatus {
  status: string;
  gemini_configured: boolean;
  google_maps_configured: boolean;
  flood_data_available: boolean;
  aoi_data_available: boolean;
}

export interface ConfigData {
  gemini: boolean;
  google_maps: boolean;
  weather: boolean;
  flood_data: boolean;
  population_raster: boolean;
  dem_raster: boolean;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
  display_name: string;
}

export interface GeoJSONFeatureCollection {
  type: string;
  features: Array<{
    type: string;
    geometry: {
      type: string;
      coordinates: any;
    };
    properties: Record<string, any>;
  }>;
  metadata?: Record<string, any>;
}

export type FloodExtent = GeoJSONFeatureCollection;

export interface ImpactData {
  aoi_area_km2: number;
  affected_area_km2: number;
  affected_percentage: number | null;
  population_exposure: number | null;
  population_note: string;
  roads_affected: number | null;
  hospitals_affected: number | null;
  bridges_affected: number | null;
  confidence: number | null;
  extent_source: string;
  provenance: string;
}

export interface RouteInfo {
  route_id: string;
  distance_km: number;
  affected_segments: number;
  risk_score: number;
  reasons: string[];
  geometry: { type: string; coordinates: any } | null;
  destination_id: string | null;
  destination_name: string | null;
  status: string;
  warnings: string[];
}

export interface RoutesResponse {
  status: string;
  routes: RouteInfo[];
  origin_label: string;
  destination_available: boolean;
  warnings: string[];
  sources: string[];
}

export interface WeatherData {
  mode: string;
  latitude: number;
  longitude: number;
  observed_at: string;
  timezone: string;
  current: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    apparent_temperature: number;
    precipitation: number;
    rain: number;
    weather_code: number;
    wind_speed_10m: number;
    wind_gusts_10m: number;
  };
  recent_24h_rainfall_mm: number;
  recent_24h_hours_available: number;
  forecast_next_24h_rainfall_mm: number;
  forecast_next_24h_hours_available: number;
  forecast_next_24h_precipitation_probability_max: number | null;
  daily_forecast: Array<{
    date: string;
    precipitation_sum_mm: number | null;
    precipitation_probability_max: number | null;
    weather_code: number | null;
  }>;
  source: string;
  warning: string;
}

export interface PriorityZone {
  zone_id: string;
  geometry?: any;
  priority_score: number;
  confidence: number;
  population_exposed: number;
  infrastructure_count: number;
  reasons: string[];
}

export interface PriorityData {
  disaster_type: string | null;
  zones: PriorityZone[];
  priority_scores: Record<string, number>;
  confidence: number | null;
  reasons: Record<string, string>;
}

export interface FutureImpactData {
  severity: string;
  affected_zones: string[];
  rainfall_factor: number | null;
  alert_factor: number | null;
  confidence: number;
  assumptions: string[];
}

export interface TemporalChangeData {
  status: string;
  disaster_type: string;
  pre_date: string | null;
  post_date: string | null;
  sensor: string | null;
  affected_area_km2: number | null;
  confidence: number | null;
  warnings: string[];
  sources: string[];
}

export interface ReportData {
  summary: string;
  observations: string[];
  priority_zones: string[];
  uncertainties: string[];
  recommendations: string[];
  sources: string[];
  confidence: number | null;
  /** "ai" when Gemini wrote it, "fallback" for the automatic evidence summary */
  generation_mode?: 'ai' | 'fallback';
  generation_note?: string;
}
