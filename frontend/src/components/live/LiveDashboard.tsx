import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldAlert, Navigation, CloudLightning, FileText } from 'lucide-react';
import { api } from '../../services/api';
import LiveMap from './LiveMap';
import SituationPanel from './SituationPanel';
import AreaPanel from './AreaPanel';
import FloodCard from './FloodCard';
import WeatherPanel from '../WeatherPanel';
import ReportPanel from '../ReportPanel';
import {
  AreaPicture,
  District,
  FeatureCollection,
  RiverProps,
  RainProps,
  AlertProps,
  IncidentProps,
  ShelterProps,
  HealthProps,
  LiveRoutes,
  LiveSummary,
  FloodMapResult,
  SelectedArea,
  SelectedPoint,
} from '../../types/live';

const REFRESH_MS = 5 * 60 * 1000;

interface Props {
  /** Point chosen from the header search box. */
  searchPoint: SelectedPoint | null;
  onUpdated: (iso: string | null, ok: boolean) => void;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const LiveDashboard: React.FC<Props> = ({ searchPoint, onUpdated }) => {
  const [tab, setTab] = useState<'situation' | 'area' | 'weather' | 'report'>('situation');

  // National live layers
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [rivers, setRivers] = useState<FeatureCollection<RiverProps> | null>(null);
  const [rain, setRain] = useState<FeatureCollection<RainProps> | null>(null);
  const [alerts, setAlerts] = useState<FeatureCollection<AlertProps> | null>(null);
  const [incidents, setIncidents] = useState<FeatureCollection<IncidentProps> | null>(null);
  const [shelters, setShelters] = useState<FeatureCollection<ShelterProps> | null>(null);
  const [districts, setDistricts] = useState<District[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Area + point
  const [selectedArea, setSelectedArea] = useState<SelectedArea | null>(null);
  const [area, setArea] = useState<AreaPicture | null>(null);
  const [areaLoading, setAreaLoading] = useState(false);
  const [areaError, setAreaError] = useState<string | null>(null);
  const [health, setHealth] = useState<FeatureCollection<HealthProps> | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<SelectedPoint | null>(null);
  const [routes, setRoutes] = useState<LiveRoutes | null>(null);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [highlightedRoute, setHighlightedRoute] = useState<number | null>(null);

  // Satellite flood map
  const [floodMap, setFloodMap] = useState<FloodMapResult | null>(null);
  const [floodLoading, setFloodLoading] = useState(false);
  const [floodError, setFloodError] = useState<string | null>(null);

  // ── Load + auto-refresh national data ──
  const refresh = useCallback(async () => {
    setLoading(true);
    const results = await Promise.allSettled([
      api.live.summary(),
      api.live.rivers(),
      api.live.rain(),
      api.live.alerts(14),
      api.live.incidents(7),
    ]);
    const [s, r, rn, a, i] = results;
    if (s.status === 'fulfilled') setSummary(s.value);
    if (r.status === 'fulfilled') setRivers(r.value);
    if (rn.status === 'fulfilled') setRain(rn.value);
    if (a.status === 'fulfilled') setAlerts(a.value);
    if (i.status === 'fulfilled') setIncidents(i.value);
    const failed = results.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
    setError(failed ? errMsg(failed.reason) : null);
    setLoading(false);
    onUpdated(s.status === 'fulfilled' ? s.value.generated_at : null, !failed);
  }, [onUpdated]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(id);
  }, [refresh]);

  // Slow-changing inventories: once.
  useEffect(() => {
    api.live.shelters().then(setShelters).catch((e) => console.warn('Shelters failed', e));
    api.live.districts().then((d) => setDistricts(d.districts)).catch((e) => console.warn('Districts failed', e));
  }, []);

  // ── Area picture ──
  useEffect(() => {
    if (!selectedArea) {
      setArea(null);
      return;
    }
    let active = true;
    setAreaLoading(true);
    setAreaError(null);
    api.live
      .area(selectedArea.bbox)
      .then((a) => active && setArea(a))
      .catch((e) => active && setAreaError(errMsg(e)))
      .finally(() => active && setAreaLoading(false));
    return () => {
      active = false;
    };
  }, [selectedArea, summary?.generated_at]);

  // Health facilities: only for the area/point in focus (there are thousands nationally).
  const healthBbox = useMemo<number[] | null>(() => {
    if (selectedArea) return selectedArea.bbox;
    if (selectedPoint) {
      const d = 0.06;
      return [selectedPoint.lng - d, selectedPoint.lat - d, selectedPoint.lng + d, selectedPoint.lat + d];
    }
    return null;
  }, [selectedArea, selectedPoint]);

  useEffect(() => {
    if (!healthBbox) {
      setHealth(null);
      return;
    }
    api.live.health(healthBbox).then(setHealth).catch((e) => console.warn('Health facilities failed', e));
  }, [healthBbox]);

  // ── Routes from the selected point ──
  useEffect(() => {
    if (!selectedPoint) return;
    let active = true;
    setRoutes(null);
    setRoutesError(null);
    setRoutesLoading(true);
    setHighlightedRoute(null);
    api.live
      .routes(selectedPoint.lat, selectedPoint.lng, floodMap?.id)
      .then((r) => active && setRoutes(r))
      .catch((e) => active && setRoutesError(errMsg(e)))
      .finally(() => active && setRoutesLoading(false));
    return () => {
      active = false;
    };
  }, [selectedPoint, floodMap?.id]);

  // What a flood map would cover: the district, or ~8 km around the point.
  const floodTarget = useMemo<{ label: string; bbox: number[] } | null>(() => {
    if (selectedArea) return { label: `${selectedArea.name} district`, bbox: selectedArea.bbox };
    if (selectedPoint) {
      const dLat = 0.04;
      const dLng = 0.045;
      return {
        label: `≈9 km around ${selectedPoint.label}`,
        bbox: [selectedPoint.lng - dLng, selectedPoint.lat - dLat, selectedPoint.lng + dLng, selectedPoint.lat + dLat],
      };
    }
    return null;
  }, [selectedArea, selectedPoint]);

  const runFloodMap = useCallback(
    (date?: string) => {
      if (!floodTarget) return;
      setFloodLoading(true);
      setFloodError(null);
      api.live
        .floodMap(floodTarget.bbox, date)
        .then(setFloodMap)
        .catch((e) => setFloodError(errMsg(e)))
        .finally(() => setFloodLoading(false));
    },
    [floodTarget]
  );

  const choosePoint = useCallback((p: SelectedPoint) => {
    setSelectedPoint(p);
    setTab('area');
  }, []);

  useEffect(() => {
    if (searchPoint) choosePoint(searchPoint);
  }, [searchPoint, choosePoint]);

  const onMapClick = useCallback(
    (lat: number, lng: number) => choosePoint({ lat, lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` }),
    [choosePoint]
  );

  const tabs = [
    { id: 'situation', icon: <ShieldAlert size={18} />, label: 'Situation' },
    { id: 'area', icon: <Navigation size={18} />, label: 'Area & Routes' },
    { id: 'weather', icon: <CloudLightning size={18} />, label: 'Weather' },
    { id: 'report', icon: <FileText size={18} />, label: 'Report' },
  ] as const;

  const reportScope = (selectedArea?.name || 'all of Nepal') + (floodMap ? ` + satellite flood map ${floodMap.post.date}` : '');

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      <div style={{ flex: 1, position: 'relative' }}>
        <LiveMap
          rivers={rivers}
          rain={rain}
          alerts={alerts}
          incidents={incidents}
          shelters={shelters}
          health={health}
          routes={routes}
          floodMap={floodMap}
          highlightedRouteIndex={highlightedRoute}
          selectedArea={selectedArea}
          selectedPoint={selectedPoint}
          onMapClick={onMapClick}
        />
      </div>
      <div style={{ width: 380, borderLeft: '1px solid var(--border)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.25rem',
                padding: '0.75rem 0.25rem',
                background: tab === t.id ? 'var(--bg-surface)' : 'transparent',
                border: 'none',
                borderBottom: tab === t.id ? '2px solid var(--accent)' : '2px solid transparent',
                color: tab === t.id ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {t.icon}
              <span style={{ fontSize: '0.72rem', fontWeight: 600 }}>{t.label}</span>
            </button>
          ))}
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
          {tab === 'situation' && (
            <SituationPanel summary={summary} loading={loading} error={error} onRefresh={refresh} onSelectPoint={choosePoint} />
          )}
          {tab === 'area' && (
            <AreaPanel
              districts={districts}
              selectedArea={selectedArea}
              onSelectArea={setSelectedArea}
              area={area}
              areaLoading={areaLoading}
              areaError={areaError}
              selectedPoint={selectedPoint}
              routes={routes}
              routesLoading={routesLoading}
              routesError={routesError}
              highlightedRouteIndex={highlightedRoute}
              onHighlightRoute={setHighlightedRoute}
              floodSlot={
                <FloodCard
                  targetLabel={floodTarget?.label ?? null}
                  result={floodMap}
                  loading={floodLoading}
                  error={floodError}
                  onRun={runFloodMap}
                  onClear={() => {
                    setFloodMap(null);
                    setFloodError(null);
                  }}
                />
              }
            />
          )}
          {tab === 'weather' && (
            <WeatherPanel
              selectedLocation={
                selectedPoint ||
                (selectedArea
                  ? {
                      lat: (selectedArea.bbox[1] + selectedArea.bbox[3]) / 2,
                      lng: (selectedArea.bbox[0] + selectedArea.bbox[2]) / 2,
                      label: selectedArea.name,
                    }
                  : { lat: 27.7172, lng: 85.324, label: 'Kathmandu' })
              }
            />
          )}
          {tab === 'report' && (
            <ReportPanel
              key={reportScope}
              scopeLabel={reportScope}
              generate={() => api.live.report(selectedArea?.bbox ?? null, selectedArea?.name ?? null, floodMap?.id)}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default LiveDashboard;
