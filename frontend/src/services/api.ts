import {
  HealthStatus,
  ConfigData,
  FloodExtent,
  ImpactData,
  RoutesResponse,
  WeatherData,
  PriorityData,
  FutureImpactData,
  TemporalChangeData,
  ReportData,
  Coordinates,
} from '../types';
import type {
  LiveSummary,
  FeatureCollection,
  RiverProps,
  RainProps,
  AlertProps,
  IncidentProps,
  ShelterProps,
  HealthProps,
  District,
  AreaPicture,
  LiveRoutes,
  FloodMapResult,
} from '../types/live';


// Default: same origin (Vite proxies /api to the backend). Set VITE_API_BASE to call a backend elsewhere.
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => response.statusText);
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed?.detail === 'string') detail = parsed.detail;
    } catch {
      /* not JSON */
    }
    throw new Error(response.status === 422 || response.status === 400 ? detail : `API Error ${response.status}: ${detail}`);
  }
  return response.json();
}

export const api = {
  getHealth: () => fetchApi<HealthStatus>('/api/health'),
  getConfig: () => fetchApi<ConfigData>('/api/config'),
  getFloodExtent: () => fetchApi<FloodExtent>('/api/flood-extent'),
  getAoi: () => fetchApi<any>('/api/aoi'),
  getLayer: (name: string) => fetchApi<any>(`/api/layers/${name}`),
  getDestinations: () => fetchApi<any>('/api/destinations'),
  getImpact: () => fetchApi<ImpactData>('/api/impact'),
  getRoutes: () => fetchApi<RoutesResponse>('/api/routes'),
  getLiveWeather: (lat: number = 27.67, lng: number = 85.31) =>
    fetchApi<WeatherData>(`/api/weather/live?lat=${lat}&lng=${lng}`),
  getHistoricalWeather: (lat: number = 27.67, lng: number = 85.31, start: string = '2024-09-20', end: string = '2024-09-27') =>
    fetchApi<any>(`/api/weather/historical?lat=${lat}&lng=${lng}&start=${start}&end=${end}`),
  getPriority: () => fetchApi<PriorityData>('/api/priority'),
  getFutureImpact: () => fetchApi<FutureImpactData>('/api/future-impact'),
  getTemporalChange: () => fetchApi<TemporalChangeData>('/api/temporal-change'),
  generateReport: () => fetchApi<ReportData>('/api/report', { method: 'POST' }),
  geocode: (address: string) =>
    fetchApi<Coordinates>('/api/geocode', {
      method: 'POST',
      body: JSON.stringify({ address }),
    }),

  // ── Live Nepal (BIPAD + OpenStreetMap) ──
  live: {
    summary: () => fetchApi<LiveSummary>('/api/live/summary'),
    rivers: () => fetchApi<FeatureCollection<RiverProps>>('/api/live/rivers'),
    rain: () => fetchApi<FeatureCollection<RainProps>>('/api/live/rain'),
    alerts: (days = 14) => fetchApi<FeatureCollection<AlertProps>>(`/api/live/alerts?days=${days}`),
    incidents: (days = 7) => fetchApi<FeatureCollection<IncidentProps>>(`/api/live/incidents?days=${days}`),
    shelters: () => fetchApi<FeatureCollection<ShelterProps>>('/api/live/shelters'),
    shelterDetail: (id: number) => fetchApi<Record<string, any>>(`/api/live/shelters/${id}`),
    health: (bbox: number[]) => fetchApi<FeatureCollection<HealthProps>>(`/api/live/health-facilities?bbox=${bbox.join(',')}`),
    districts: () => fetchApi<{ districts: District[] }>('/api/live/districts'),
    area: (bbox: number[]) => fetchApi<AreaPicture>(`/api/live/area?bbox=${bbox.join(',')}`),
    routes: (lat: number, lng: number, floodMapId?: string | null) =>
      fetchApi<LiveRoutes>(
        `/api/live/routes?lat=${lat}&lng=${lng}${floodMapId ? `&flood_map_id=${encodeURIComponent(floodMapId)}` : ''}`
      ),
    floodMap: (bbox: number[], date?: string) =>
      fetchApi<FloodMapResult>(`/api/live/flood-map?bbox=${bbox.join(',')}${date ? `&date=${date}` : ''}`),
    report: (bbox: number[] | null, areaName: string | null, floodMapId?: string | null) =>
      fetchApi<ReportData>('/api/live/report', {
        method: 'POST',
        body: JSON.stringify({ bbox, area_name: areaName, flood_map_id: floodMapId ?? null }),
      }),
  },
};
