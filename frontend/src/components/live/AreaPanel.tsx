import React from 'react';
import { MapPin, Navigation, Home, Cross } from 'lucide-react';
import LoadingSpinner from '../LoadingSpinner';
import { AreaPicture, District, LiveRoutes, SelectedArea, SelectedPoint, STATUS_COLORS } from '../../types/live';

interface Props {
  districts: District[];
  selectedArea: SelectedArea | null;
  onSelectArea: (area: SelectedArea | null) => void;
  area: AreaPicture | null;
  areaLoading: boolean;
  areaError: string | null;
  selectedPoint: SelectedPoint | null;
  routes: LiveRoutes | null;
  routesLoading: boolean;
  routesError: string | null;
  highlightedRouteIndex: number | null;
  onHighlightRoute: (i: number | null) => void;
  floodSlot?: React.ReactNode;
}

const AreaPanel: React.FC<Props> = (p) => {
  const stats = p.area?.stats;
  return (
    <div className="flex-col gap-4">
      <div className="card">
        <div className="card-title flex items-center gap-2">
          <MapPin size={13} /> Area of interest
        </div>
        <select
          value={p.selectedArea?.name || ''}
          onChange={(e) => {
            const d = p.districts.find((x) => x.title === e.target.value);
            p.onSelectArea(d ? { name: d.title, bbox: d.bbox } : null);
          }}
          style={{
            width: '100%',
            padding: '.5rem',
            background: 'var(--bg-primary)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border)',
            borderRadius: 4,
            fontSize: '.82rem',
          }}
        >
          <option value="">All of Nepal</option>
          {p.districts.map((d) => (
            <option key={d.id} value={d.title}>
              {d.title} district
            </option>
          ))}
        </select>
        <div className="muted" style={{ marginTop: 6 }}>Pick a district, or search a place in the top bar.</div>
      </div>

      {p.selectedArea && (
        <div className="card">
          <div className="card-title">{p.selectedArea.name} · right now</div>
          {p.areaLoading && !p.area ? (
            <LoadingSpinner />
          ) : p.areaError ? (
            <div className="muted" style={{ color: 'var(--risk-moderate)' }}>{p.areaError}</div>
          ) : stats ? (
            <>
              <div className="stat-grid">
                <div className="stat">
                  <div className="stat-label">River stations</div>
                  <div className="stat-value">{stats.river_stations}</div>
                  <div className="muted">
                    {Object.entries(stats.river_by_status)
                      .map(([k, v]) => `${v} ${k}`)
                      .join(', ') || '—'}
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-label">Emergency open spaces</div>
                  <div className="stat-value">{stats.shelters}</div>
                  <div className="muted">
                    {stats.shelters_with_area_data > 0
                      ? `≈${stats.shelter_capacity_estimate.toLocaleString()} people${
                          stats.shelters_with_area_data < stats.shelters ? ` (area known for ${stats.shelters_with_area_data})` : ''
                        }`
                      : 'capacity unknown (no area data)'}
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-label">Health facilities</div>
                  <div className="stat-value">{stats.health_facilities}</div>
                </div>
                <div className="stat">
                  <div className="stat-label">Incidents (30 days)</div>
                  <div className="stat-value">{stats.incidents_30d}</div>
                  <div className="muted">{stats.incident_deaths_30d} deaths</div>
                </div>
              </div>
              {p.area!.rivers.filter((f) => f.properties.status !== 'offline').length > 0 && (
                <div className="flex-col gap-2" style={{ marginTop: 10 }}>
                  {p.area!.rivers
                    .filter((f) => f.properties.status !== 'offline')
                    .slice(0, 8)
                    .map((f) => (
                      <div key={f.properties.id} className="list-row">
                        <span>
                          {f.properties.title}
                          <div className="muted">
                            {f.properties.water_level_m?.toFixed(2)} m · warning {f.properties.warning_level_m ?? '—'} m
                          </div>
                        </span>
                        <span className="dl-dot" style={{ background: STATUS_COLORS[f.properties.status] }} />
                      </div>
                    ))}
                </div>
              )}
              <div className="muted" style={{ marginTop: 8 }}>{p.area!.notes[0]}</div>
            </>
          ) : null}
        </div>
      )}

      {p.floodSlot}

      <div className="card">
        <div className="card-title flex items-center gap-2">
          <Navigation size={13} /> Evacuation routes
        </div>
        {!p.selectedPoint ? (
          <div className="muted" style={{ lineHeight: 1.5 }}>
            <b style={{ color: 'var(--text-primary)' }}>Click anywhere on the map</b> (or search a place) to get road routes from that point to the
            nearest official emergency open spaces. Routes steer around stations at warning/danger level, active road-closure alerts and recent
            flood or landslide incidents.
          </div>
        ) : p.routesLoading ? (
          <>
            <div className="muted">Fetching roads around {p.selectedPoint.label} from OpenStreetMap…</div>
            <LoadingSpinner />
          </>
        ) : p.routesError ? (
          <div className="muted" style={{ color: 'var(--risk-moderate)' }}>{p.routesError}</div>
        ) : p.routes ? (
          <div className="flex-col gap-2">
            <div className="muted">
              From <b style={{ color: 'var(--text-primary)' }}>{p.selectedPoint.label}</b>
              {p.routes.hazards_considered != null && ` · ${p.routes.hazards_considered} known hazard(s) nearby considered`}
            </div>
            {p.routes.routes.map((r, i) => (
              <button
                key={r.shelter_id ?? i}
                className="list-row"
                style={{ flexDirection: 'column', alignItems: 'stretch', borderColor: p.highlightedRouteIndex === i ? '#ec4899' : undefined }}
                onClick={() => p.onHighlightRoute(p.highlightedRouteIndex === i ? null : i)}
              >
                <div className="flex justify-between items-center">
                  <b>
                    <Home size={12} style={{ verticalAlign: -1 }} /> {r.shelter_name}
                  </b>
                  <span
                    className="pill"
                    style={{
                      background: r.status === 'caution' ? 'rgba(249,115,22,.15)' : 'rgba(34,197,94,.15)',
                      color: r.status === 'caution' ? 'var(--risk-high)' : 'var(--risk-low)',
                    }}
                  >
                    {r.status === 'caution' ? 'CAUTION' : 'NO KNOWN HAZARD'}
                  </span>
                </div>
                <div className="muted" style={{ marginTop: 3 }}>
                  {r.distance_km} km · ~{r.walk_minutes} min walk · ~{r.drive_minutes} min drive
                  {r.shelter_capacity_estimate ? ` · ≈${r.shelter_capacity_estimate.toLocaleString()} people` : ''}
                </div>
                {r.warnings.map((w, j) => (
                  <div key={j} style={{ fontSize: '.7rem', color: 'var(--risk-moderate)', marginTop: 2 }}>
                    ⚠ {w}
                  </div>
                ))}
              </button>
            ))}
            {p.routes.warnings.map((w, i) => (
              <div key={i} className="muted">
                {w}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="muted" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
        <Cross size={12} style={{ marginTop: 2, flexShrink: 0 }} />
        Shelter and health-facility locations come from the BIPAD national inventory. Check opening and access with the municipality.
      </div>
    </div>
  );
};

export default AreaPanel;
