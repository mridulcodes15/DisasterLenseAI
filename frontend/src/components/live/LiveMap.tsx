import React, { useEffect, useRef, useState } from 'react';
import LayerControls from '../LayerControls';
import { loadLeaflet, esc, timeAgo } from '../../lib/leaflet';
import {
  FeatureCollection,
  RiverProps,
  RainProps,
  AlertProps,
  IncidentProps,
  ShelterProps,
  HealthProps,
  LiveRoutes,
  FloodMapResult,
  SelectedArea,
  SelectedPoint,
  STATUS_COLORS,
} from '../../types/live';

interface LiveMapProps {
  rivers: FeatureCollection<RiverProps> | null;
  rain: FeatureCollection<RainProps> | null;
  alerts: FeatureCollection<AlertProps> | null;
  incidents: FeatureCollection<IncidentProps> | null;
  shelters: FeatureCollection<ShelterProps> | null;
  health: FeatureCollection<HealthProps> | null;
  routes: LiveRoutes | null;
  floodMap: FloodMapResult | null;
  highlightedRouteIndex: number | null;
  selectedArea: SelectedArea | null;
  selectedPoint: SelectedPoint | null;
  onMapClick: (lat: number, lng: number) => void;
}

const NEPAL_BOUNDS: [[number, number], [number, number]] = [
  [26.3, 80.0],
  [30.5, 88.25],
];

const ALERT_COLORS: Record<string, string> = {
  river: '#3b82f6',
  rain: '#38bdf8',
  road: '#eab308',
  fire: '#ef4444',
  pollution: '#a855f7',
};

type LayerKey =
  | 'satelliteFlood'
  | 'riverStations'
  | 'rainStations'
  | 'alerts'
  | 'incidents'
  | 'shelters'
  | 'healthFacilities'
  | 'evacuationRoutes';

const LiveMap: React.FC<LiveMapProps> = (props) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const groupsRef = useRef<Record<string, any>>({});
  const extrasRef = useRef<{ area?: any; point?: any }>({});
  const clickRef = useRef(props.onMapClick);
  clickRef.current = props.onMapClick;
  const [ready, setReady] = useState(false);
  const [legendOpen, setLegendOpen] = useState(true);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    satelliteFlood: true,
    riverStations: true,
    rainStations: false,
    alerts: true,
    incidents: true,
    shelters: true,
    healthFacilities: true,
    evacuationRoutes: true,
  });

  // ── Create the map once ──
  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      const map = L.map(containerRef.current, { zoomControl: false, preferCanvas: true, minZoom: 6 });
      map.fitBounds(NEPAL_BOUNDS);
      L.control.zoom({ position: 'bottomright' }).addTo(map);

      const streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      });
      const satellite = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', maxZoom: 19 }
      );
      const terrain = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenTopoMap (CC-BY-SA), OpenStreetMap contributors',
        maxZoom: 17,
      });
      streets.addTo(map);
      L.control.layers({ Streets: streets, Satellite: satellite, Terrain: terrain }, undefined, { position: 'topright' }).addTo(map);

      // Order matters: later groups draw on top.
      for (const key of ['satelliteFlood', 'evacuationRoutes', 'healthFacilities', 'shelters', 'rainStations', 'incidents', 'alerts', 'riverStations']) {
        groupsRef.current[key] = L.layerGroup().addTo(map);
      }
      map.on('click', (e: any) => clickRef.current(e.latlng.lat, e.latlng.lng));
      mapRef.current = map;
      if (import.meta.env.DEV) (window as any).__dlMap = map; // for debugging in dev only
      setReady(true);
    });
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  const L = window.L;
  const visible = (key: LayerKey) => layers[key];

  const resetGroup = (key: LayerKey) => {
    const group = groupsRef.current[key];
    if (!group) return null;
    group.clearLayers();
    return visible(key) ? group : null;
  };

  // ── River stations ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('riverStations');
    if (!group || !props.rivers) return;
    // Draw offline first so live stations sit on top.
    const order = { offline: 0, unknown: 1, normal: 2, suspect: 3, warning: 4, danger: 5 } as const;
    const features = [...props.rivers.features].sort((a, b) => order[a.properties.status] - order[b.properties.status]);
    for (const f of features) {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const alarm = p.status === 'danger' || p.status === 'warning';
      const marker = L.circleMarker([lat, lng], {
        radius: alarm ? 9 : p.status === 'offline' ? 4 : p.status === 'suspect' ? 7 : 6,
        color: alarm ? '#ffffff' : '#0f1923',
        weight: alarm ? 2 : 1,
        fillColor: STATUS_COLORS[p.status],
        fillOpacity: p.status === 'offline' ? 0.6 : 0.95,
        bubblingMouseEvents: false,
        className: p.status === 'danger' ? 'pulse-marker' : '',
      });
      const trend = p.trend ? ` · ${p.trend.toLowerCase()}` : '';
      marker.bindPopup(
        `<div class="dl-popup"><div class="dl-kicker">River station · ${esc(p.basin || 'basin n/a')}</div>
        <b>${esc(p.title)}</b>
        <div class="dl-status" style="color:${STATUS_COLORS[p.status]}">${esc(p.status.toUpperCase())}${esc(trend)}</div>
        <table>
          <tr><td>Water level</td><td>${p.water_level_m != null ? p.water_level_m.toFixed(2) + ' m' : '—'}</td></tr>
          <tr><td>Warning / danger</td><td>${p.warning_level_m ?? '—'} / ${p.danger_level_m ?? '—'} m</td></tr>
          <tr><td>Reading</td><td>${esc(timeAgo(p.observed_at))}</td></tr>
          ${p.population_downstream ? `<tr><td>People in area</td><td>${p.population_downstream.toLocaleString()}</td></tr>` : ''}
        </table>
        ${p.data_issue ? `<div class="dl-note">⚠ ${esc(p.data_issue)}</div>` : ''}
        ${p.status === 'offline' ? '<div class="dl-note">Not reporting — excluded from alarms.</div>' : ''}
        </div>`
      );
      group.addLayer(marker);
    }
  }, [ready, props.rivers, layers.riverStations]);

  // ── Rain stations ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('rainStations');
    if (!group || !props.rain) return;
    for (const f of props.rain.features) {
      const p = f.properties;
      if (p.freshness === 'offline') continue;
      const [lng, lat] = f.geometry.coordinates;
      const r24 = p.rain_mm['24h'] ?? 0;
      const marker = L.circleMarker([lat, lng], {
        radius: 4 + Math.min(10, Math.sqrt(r24)),
        color: '#0ea5e9',
        weight: 1,
        fillColor: p.status === 'normal' ? '#38bdf8' : STATUS_COLORS[p.status],
        fillOpacity: r24 > 0 ? 0.75 : 0.25,
        bubblingMouseEvents: false,
      });
      const rows = ['1h', '3h', '6h', '12h', '24h']
        .map((k) => `<tr><td>${k}</td><td>${p.rain_mm[k] != null ? p.rain_mm[k] + ' mm' : '—'}</td></tr>`)
        .join('');
      marker.bindPopup(
        `<div class="dl-popup"><div class="dl-kicker">Rain gauge</div><b>${esc(p.title)}</b>
        <div class="dl-status" style="color:${STATUS_COLORS[p.status]}">${esc(p.status.toUpperCase())}</div>
        <table>${rows}<tr><td>Reading</td><td>${esc(timeAgo(p.observed_at))}</td></tr></table></div>`
      );
      group.addLayer(marker);
    }
  }, [ready, props.rain, layers.rainStations]);

  // ── Alerts ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('alerts');
    if (!group || !props.alerts) return;
    for (const f of props.alerts.features) {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const color = ALERT_COLORS[p.type] || '#e5e7eb';
      const icon = L.divIcon({
        className: '',
        html: `<div class="dl-alert-icon ${p.active ? 'active' : ''}" style="border-bottom-color:${color}"></div>`,
        iconSize: [16, 14],
        iconAnchor: [8, 14],
      });
      const marker = L.marker([lat, lng], { icon, opacity: p.active ? 1 : 0.45 });
      marker.bindPopup(
        `<div class="dl-popup"><div class="dl-kicker">${p.active ? 'Active alert' : 'Past alert'} · ${esc(p.source_name || '')}</div>
        <b>${esc(p.title)}</b>
        ${p.description ? `<div class="dl-desc">${esc(p.description).replace(/\n/g, '<br>')}</div>` : ''}
        <table><tr><td>Started</td><td>${esc(timeAgo(p.started_at))}</td></tr>
        ${p.expires_at ? `<tr><td>Expires</td><td>${esc(new Date(p.expires_at).toLocaleString())}</td></tr>` : ''}</table></div>`
      );
      group.addLayer(marker);
    }
  }, [ready, props.alerts, layers.alerts]);

  // ── Incidents ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('incidents');
    if (!group || !props.incidents) return;
    for (const f of props.incidents.features) {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const casualties = p.deaths + p.missing + p.injured;
      // Diamonds, so incidents can't be mistaken for river-station circles.
      const size = casualties > 0 ? 13 : 10;
      const icon = L.divIcon({
        className: '',
        html: `<div class="dl-incident-icon" style="width:${size}px;height:${size}px;background:${esc(p.hazard_color || '#9e9e9e')}"></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const marker = L.marker([lat, lng], { icon });
      marker.bindPopup(
        `<div class="dl-popup"><div class="dl-kicker">Incident · ${esc(p.hazard)} · ${esc(p.occurred_on || '')}</div>
        <b>${esc(p.title)}</b>
        <table>
          <tr><td>Deaths / missing / injured</td><td>${p.deaths} / ${p.missing} / ${p.injured}</td></tr>
          <tr><td>Houses destroyed / affected</td><td>${p.houses_destroyed} / ${p.houses_affected}</td></tr>
          <tr><td>Families affected</td><td>${p.families_affected}</td></tr>
          ${p.estimated_loss_npr ? `<tr><td>Estimated loss</td><td>NPR ${p.estimated_loss_npr.toLocaleString()}</td></tr>` : ''}
        </table>
        <div class="dl-note">${p.verified ? 'Verified' : 'Unverified'} report via BIPAD</div></div>`
      );
      group.addLayer(marker);
    }
  }, [ready, props.incidents, layers.incidents]);

  // ── Shelters (official emergency open spaces) ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('shelters');
    if (!group || !props.shelters) return;
    for (const f of props.shelters.features) {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const icon = L.divIcon({ className: '', html: '<div class="dl-shelter-icon">S</div>', iconSize: [14, 14], iconAnchor: [7, 7] });
      const marker = L.marker([lat, lng], { icon });
      marker.bindPopup(
        `<div class="dl-popup"><div class="dl-kicker">Official emergency open space</div><b>${esc(p.title)}</b>
        <table>
          ${p.usable_area_m2 ? `<tr><td>Usable area</td><td>${Math.round(p.usable_area_m2).toLocaleString()} m²</td></tr>` : ''}
          ${p.total_area_m2 ? `<tr><td>Total area</td><td>${Math.round(p.total_area_m2).toLocaleString()} m²</td></tr>` : ''}
          ${p.capacity_estimate ? `<tr><td>Rough capacity</td><td>≈${p.capacity_estimate.toLocaleString()} people</td></tr>` : ''}
        </table>
        ${p.capacity_basis ? `<div class="dl-note">Capacity: ${esc(p.capacity_basis)}. Planning estimate only.</div>` : ''}
        <div class="dl-note">Source: BIPAD open-space inventory</div></div>`
      );
      group.addLayer(marker);
    }
  }, [ready, props.shelters, layers.shelters]);

  // ── Health facilities ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('healthFacilities');
    if (!group || !props.health) return;
    for (const f of props.health.features) {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      // Small dots, not icons: a district can have hundreds of facilities and
      // icons would hide the flood map underneath.
      L.circleMarker([lat, lng], {
        radius: 3.5,
        color: '#ffffff',
        weight: 0.8,
        fillColor: '#2563eb',
        fillOpacity: 0.9,
        bubblingMouseEvents: false,
      })
        .bindPopup(`<div class="dl-popup"><div class="dl-kicker">Health facility</div><b>${esc(p.title)}</b><div class="dl-note">Source: BIPAD</div></div>`)
        .addTo(group);
    }
  }, [ready, props.health, layers.healthFacilities]);

  // ── Satellite flood map ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('satelliteFlood');
    if (!group || !props.floodMap) return;
    const f = props.floodMap;
    const [w, s, e, n] = f.bbox;
    L.rectangle(
      [
        [s, w],
        [n, e],
      ],
      { color: '#60a5fa', weight: 1, dashArray: '2 4', fill: false, interactive: false }
    ).addTo(group);
    if (f.permanent_water.features.length) {
      L.geoJSON(f.permanent_water as any, {
        style: { color: '#1e3a8a', weight: 0.5, fillColor: '#1e3a8a', fillOpacity: 0.55 },
        interactive: false,
      }).addTo(group);
    }
    if (f.flood.features.length) {
      L.geoJSON(f.flood as any, {
        style: f.significant_flooding
          ? { color: '#93c5fd', weight: 1, fillColor: '#3b82f6', fillOpacity: 0.5 }
          : { color: '#93c5fd', weight: 0.5, fillColor: '#3b82f6', fillOpacity: 0.2, dashArray: '2 2' },
        bubblingMouseEvents: false,
        onEachFeature: (feat: any, layer: any) =>
          layer.bindPopup(
            `<div class="dl-popup"><div class="dl-kicker">Satellite flood map · ${esc(f.post.date)}</div>
            <b>Candidate new flooding</b>
            <table><tr><td>This patch</td><td>${feat.properties.area_km2} km²</td></tr>
            <tr><td>Radar pass</td><td>${esc(f.post.time_utc)} UTC</td></tr>
            <tr><td>Compared with</td><td>${esc(f.baseline.map((b) => b.date).join(', '))}</td></tr>
            <tr><td>Confidence</td><td>${esc(f.confidence.level)}</td></tr></table>
            <div class="dl-note">Sentinel-1 radar change detection; not field-verified.</div></div>`
          ),
      }).addTo(group);
    }
  }, [ready, props.floodMap, layers.satelliteFlood]);

  const fittedFloodRef = useRef<FloodMapResult | null>(null);
  useEffect(() => {
    if (!ready || !mapRef.current || !props.floodMap || fittedFloodRef.current === props.floodMap) return;
    fittedFloodRef.current = props.floodMap;
    const [w, s, e, n] = props.floodMap.bbox;
    mapRef.current.fitBounds(
      [
        [s, w],
        [n, e],
      ],
      { padding: [20, 20] }
    );
  }, [ready, props.floodMap]);

  // ── Evacuation routes ──
  useEffect(() => {
    if (!ready) return;
    const group = resetGroup('evacuationRoutes');
    if (!group || !props.routes) return;
    props.routes.routes.forEach((route, index) => {
      const latlngs = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const highlighted = props.highlightedRouteIndex === index;
      const color = highlighted ? '#ec4899' : route.status === 'caution' ? '#f97316' : '#22c55e';
      L.polyline(latlngs, { color: '#0f1923', weight: highlighted ? 9 : 7, opacity: 0.6 }).addTo(group);
      L.polyline(latlngs, { color, weight: highlighted ? 6 : 4, opacity: highlighted ? 1 : 0.85 })
        .bindPopup(
          `<div class="dl-popup"><div class="dl-kicker">Evacuation route ${index + 1}</div><b>To ${esc(route.shelter_name)}</b>
          <table><tr><td>Distance</td><td>${route.distance_km} km</td></tr>
          <tr><td>Walk / drive</td><td>~${route.walk_minutes} / ~${route.drive_minutes} min</td></tr></table>
          ${route.warnings.map((w) => `<div class="dl-note">⚠ ${esc(w)}</div>`).join('')}</div>`
        )
        .addTo(group);
    });
  }, [ready, props.routes, props.highlightedRouteIndex, layers.evacuationRoutes]);

  // Zoom to a new set of routes once (not on every highlight change).
  const fittedRoutesRef = useRef<LiveRoutes | null>(null);
  useEffect(() => {
    if (!ready || !mapRef.current || !props.routes || fittedRoutesRef.current === props.routes) return;
    fittedRoutesRef.current = props.routes;
    const points = props.routes.routes.flatMap((r) => r.geometry.coordinates.map(([lng, lat]) => [lat, lng]));
    if (points.length > 1) mapRef.current.fitBounds(points, { padding: [60, 60], maxZoom: 16 });
    setLegendOpen(false);
  }, [ready, props.routes]);

  // ── Selected area outline + zoom ──
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    if (extrasRef.current.area) {
      extrasRef.current.area.remove();
      extrasRef.current.area = undefined;
    }
    if (!props.selectedArea) return;
    const [w, s, e, n] = props.selectedArea.bbox;
    extrasRef.current.area = L.rectangle(
      [
        [s, w],
        [n, e],
      ],
      { color: '#16888b', weight: 2, fill: false, dashArray: '6 4', interactive: false }
    ).addTo(mapRef.current);
    mapRef.current.fitBounds(
      [
        [s, w],
        [n, e],
      ],
      { padding: [20, 20] }
    );
  }, [ready, props.selectedArea]);

  // ── Selected point marker ──
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    if (extrasRef.current.point) {
      extrasRef.current.point.remove();
      extrasRef.current.point = undefined;
    }
    if (!props.selectedPoint) return;
    const { lat, lng, label } = props.selectedPoint;
    const icon = L.divIcon({ className: '', html: '<div class="dl-origin-icon"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
    extrasRef.current.point = L.marker([lat, lng], { icon, zIndexOffset: 1000 })
      .bindTooltip(esc(label), { direction: 'top', offset: [0, -10] })
      .addTo(mapRef.current);
    if (!mapRef.current.getBounds().contains([lat, lng]) || mapRef.current.getZoom() < 11) {
      mapRef.current.setView([lat, lng], Math.max(mapRef.current.getZoom(), 13));
    }
  }, [ready, props.selectedPoint]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <LayerControls layers={layers} toggleLayer={(k) => setLayers((prev) => ({ ...prev, [k]: !prev[k as LayerKey] }))} />
      <div ref={containerRef} style={{ width: '100%', height: '100%', background: '#0a1017' }} />
      <div className="dl-legend">
        <button className="dl-legend-title" onClick={() => setLegendOpen((o) => !o)} style={{ background: 'none', border: 'none', color: 'inherit', padding: 0 }}>
          Live legend {legendOpen ? '▾' : '▸'}
        </button>
        {legendOpen && (<>
        {(['danger', 'warning', 'suspect', 'normal', 'offline'] as const).map((s) => (
          <div key={s} className="dl-legend-row">
            <span className="dl-dot" style={{ background: STATUS_COLORS[s] }} />
            River {s === 'offline' ? 'station not reporting' : s === 'suspect' ? 'station: suspect reading' : `station: ${s}`}
          </div>
        ))}
        <div className="dl-legend-row">
          <span className="dl-alert-icon active" style={{ borderBottomColor: '#3b82f6' }} /> Alert (DHM / roads / fire)
        </div>
        <div className="dl-legend-row">
          <span className="dl-incident-icon" style={{ width: 9, height: 9, background: '#6D4C41' }} /> Incident, 7 days (colour = hazard)
        </div>
        <div className="dl-legend-row">
          <span style={{ width: 14, height: 9, background: 'rgba(59,130,246,.6)', border: '1px solid #93c5fd', display: 'inline-block' }} /> Satellite-mapped flooding
        </div>
        <div className="dl-legend-row">
          <span className="dl-shelter-icon">S</span> Emergency open space
        </div>
        <div className="dl-legend-row">
          <span className="dl-dot" style={{ background: '#2563eb', width: 7, height: 7 }} /> Health facility
        </div>
        </>)}
        <div className="dl-legend-row" style={{ color: 'var(--accent)' }}>Click the map to plan evacuation routes</div>
      </div>
    </div>
  );
};

export default LiveMap;
