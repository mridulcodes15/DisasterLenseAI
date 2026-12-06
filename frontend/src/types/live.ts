/* Types for the live Nepal endpoints (/api/live/...). */

export type StationStatus = 'danger' | 'warning' | 'suspect' | 'normal' | 'unknown' | 'offline';
export type Freshness = 'live' | 'delayed' | 'offline';

export interface SourceMeta {
  fetched_at: string | null;
  stale: boolean;
  error: string | null;
}

export interface PointFeature<P> {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: P;
}

export interface FeatureCollection<P> {
  type: 'FeatureCollection';
  features: PointFeature<P>[];
  meta?: SourceMeta;
}

export interface RiverProps {
  id: number;
  kind: 'river';
  title: string;
  basin: string | null;
  water_level_m: number | null;
  warning_level_m: number | null;
  danger_level_m: number | null;
  observed_at: string | null;
  freshness: Freshness;
  status: StationStatus;
  level_status: string;
  trend: 'RISING' | 'FALLING' | 'STEADY' | null;
  data_issue: string | null;
  population_downstream: number | null;
}

export interface RainProps {
  id: number;
  kind: 'rain';
  title: string;
  rain_mm: Record<string, number | null>;
  observed_at: string | null;
  freshness: Freshness;
  status: StationStatus;
  data_issue: string | null;
}

export interface AlertProps {
  id: number;
  kind: 'alert';
  title: string;
  type: string;
  source_name: string | null;
  description: string | null;
  started_at: string | null;
  expires_at: string | null;
  active: boolean;
}

export interface IncidentProps {
  id: number;
  kind: 'incident';
  title: string;
  hazard: string;
  hazard_color: string;
  occurred_on: string | null;
  verified: boolean;
  deaths: number;
  missing: number;
  injured: number;
  houses_destroyed: number;
  houses_affected: number;
  families_affected: number;
  estimated_loss_npr: number | null;
}

export interface ShelterProps {
  id: number;
  kind: 'openspace';
  title: string;
  total_area_m2?: number | null;
  usable_area_m2?: number | null;
  capacity_estimate?: number | null;
  capacity_basis?: string | null;
}

export interface HealthProps {
  id: number;
  kind: 'health';
  title: string;
}

export interface LiveSummary {
  generated_at: string;
  overall_level: 'normal' | 'warning' | 'danger';
  rivers: {
    total: number;
    by_status: Record<string, number>;
    by_freshness: Record<string, number>;
    alarms: PointFeature<RiverProps>[];
    suspect: PointFeature<RiverProps>[];
    rising_live: number;
  };
  rain: {
    total: number;
    by_status: Record<string, number>;
    by_freshness: Record<string, number>;
    alarms: PointFeature<RainProps>[];
    heaviest_24h: PointFeature<RainProps>[];
  };
  alerts: { active: PointFeature<AlertProps>[]; recent_total: number };
  incidents: {
    last_7_days: number;
    by_hazard: Record<string, number>;
    deaths: number;
    missing: number;
    injured: number;
    recent: PointFeature<IncidentProps>[];
  };
  sources: Record<string, SourceMeta>;
  notes: string[];
}

export interface District {
  id: number;
  title: string;
  bbox: [number, number, number, number];
  centroid: [number, number] | null;
  province: number;
}

export interface AreaPicture {
  bbox: number[];
  rivers: PointFeature<RiverProps>[];
  rain: PointFeature<RainProps>[];
  alerts: PointFeature<AlertProps>[];
  incidents: PointFeature<IncidentProps>[];
  shelters: PointFeature<ShelterProps>[];
  health: PointFeature<HealthProps>[];
  stats: {
    river_stations: number;
    river_by_status: Record<string, number>;
    shelters: number;
    shelter_capacity_estimate: number;
    shelters_with_area_data: number;
    health_facilities: number;
    incidents_30d: number;
    incident_deaths_30d: number;
  };
  notes: string[];
}

export interface LiveRoute {
  shelter_id: number;
  shelter_name: string;
  shelter_capacity_estimate: number | null;
  distance_km: number;
  walk_minutes: number;
  drive_minutes: number;
  hazard_count: number;
  status: 'caution' | 'clear_of_known_hazards';
  warnings: string[];
  geometry: { type: 'LineString'; coordinates: [number, number][] };
}

export interface LiveRoutes {
  status: string;
  origin?: [number, number];
  routes: LiveRoute[];
  warnings: string[];
  hazards_considered?: number;
}

export interface SelectedArea {
  name: string;
  bbox: [number, number, number, number];
}

export interface SelectedPoint {
  lat: number;
  lng: number;
  label: string;
}

export const STATUS_COLORS: Record<StationStatus, string> = {
  danger: '#ef4444',
  warning: '#f97316',
  suspect: '#c084fc',
  normal: '#22c55e',
  unknown: '#a3a3a3',
  offline: '#52606d',
};

export interface SatellitePass {
  date: string;
  time_utc: string;
  platform: string;
  relative_orbit: number | null;
  orbit_direction: string | null;
  scene_ids: string[];
}

export interface PolygonFC {
  type: 'FeatureCollection';
  features: Array<{ type: 'Feature'; geometry: any; properties: { kind: string; area_km2: number } }>;
}

export interface FloodMapResult {
  id: string;
  status: string;
  bbox: number[];
  requested_date: string;
  post: SatellitePass;
  baseline: SatellitePass[];
  flood_km2: number;
  significant_flooding: boolean;
  permanent_water_km2: number;
  analysed_km2: number;
  flood_polygons: number;
  flood: PolygonFC;
  permanent_water: PolygonFC;
  method: Record<string, string | number>;
  coverage: { valid_fraction: number; steep_fraction_excluded: number };
  confidence: { level: 'high' | 'medium' | 'low'; reasons: string[] };
  exposure: {
    note: string;
    shelters_flooded?: string[];
    health_facilities_flooded?: string[];
    river_stations_in_flood?: string[];
    road_km_flooded?: number | null;
    road_note?: string;
  };
  warnings: string[];
  source: string;
  processing_seconds: number;
  from_cache: boolean;
}
