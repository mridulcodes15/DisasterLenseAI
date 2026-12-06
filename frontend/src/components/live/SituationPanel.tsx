import React from 'react';
import { RefreshCw, AlertTriangle, CloudRain, Activity, Waves } from 'lucide-react';
import LoadingSpinner from '../LoadingSpinner';
import { timeAgo } from '../../lib/leaflet';
import { LiveSummary, PointFeature, RiverProps, STATUS_COLORS, SelectedPoint } from '../../types/live';

interface Props {
  summary: LiveSummary | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelectPoint: (p: SelectedPoint) => void;
}

const LEVEL_TEXT = {
  normal: { label: 'NORMAL', text: 'No live river or rain station is at warning level.', color: 'var(--risk-low)' },
  warning: { label: 'WARNING', text: 'At least one live station or alert is at warning level.', color: 'var(--risk-high)' },
  danger: { label: 'DANGER', text: 'At least one live station is above danger level.', color: 'var(--risk-critical)' },
};

const Pill: React.FC<{ status: string }> = ({ status }) => {
  const color = (STATUS_COLORS as Record<string, string>)[status] || '#888';
  return (
    <span className="pill" style={{ background: `${color}22`, color, border: `1px solid ${color}55` }}>
      {status.toUpperCase()}
    </span>
  );
};

const SituationPanel: React.FC<Props> = ({ summary, loading, error, onRefresh, onSelectPoint }) => {
  if (loading && !summary) return <LoadingSpinner />;
  if (error && !summary)
    return (
      <div className="card" style={{ color: 'var(--risk-moderate)', fontSize: '.8rem' }}>
        <b style={{ color: 'var(--text-primary)' }}>Live data unavailable</b>
        <div className="muted" style={{ marginTop: 4 }}>{error}</div>
        <button className="btn" style={{ marginTop: 10 }} onClick={onRefresh}>
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  if (!summary) return null;

  const level = LEVEL_TEXT[summary.overall_level];
  const r = summary.rivers;
  const live = r.by_freshness.live || 0;
  const delayed = r.by_freshness.delayed || 0;
  const offline = r.by_freshness.offline || 0;
  const staleSources = Object.entries(summary.sources).filter(([, m]) => m?.stale);

  const pick = (f: PointFeature<{ title: string }>) =>
    onSelectPoint({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], label: f.properties.title });

  return (
    <div className="flex-col gap-4">
      <div className="card" style={{ borderLeft: `4px solid ${level.color}` }}>
        <div className="flex justify-between items-center">
          <div>
            <div className="card-title" style={{ marginBottom: 2 }}>Nepal · live situation</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: level.color }}>{level.label}</div>
          </div>
          <button className="btn" onClick={onRefresh} title="Refresh live data" style={{ padding: '4px 8px', fontSize: '.75rem' }}>
            <RefreshCw size={12} className={loading ? 'spinner' : ''} /> {loading ? 'Updating' : 'Refresh'}
          </button>
        </div>
        <div className="muted" style={{ marginTop: 4 }}>{level.text}</div>
        <div className="muted" style={{ marginTop: 6 }}>Updated {timeAgo(summary.generated_at)} · auto-refresh every 5 min</div>
        {staleSources.length > 0 && (
          <div style={{ marginTop: 8, fontSize: '.72rem', color: 'var(--risk-moderate)' }}>
            ⚠ Showing last saved copy for: {staleSources.map(([k]) => k).join(', ')} (BIPAD unreachable)
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title flex items-center gap-2">
          <Waves size={13} /> River stations ({r.total})
        </div>
        <div className="stat-grid">
          <div className="stat">
            <div className="stat-label">Reporting live</div>
            <div className="stat-value">{live}</div>
          </div>
          <div className="stat">
            <div className="stat-label">Not reporting</div>
            <div className="stat-value" style={{ color: 'var(--text-secondary)' }}>{offline + delayed}</div>
          </div>
          <div className="stat">
            <div className="stat-label">Warning / danger</div>
            <div className="stat-value" style={{ color: (r.by_status.warning || r.by_status.danger) ? 'var(--risk-high)' : undefined }}>
              {(r.by_status.warning || 0) + (r.by_status.danger || 0)}
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">Rising now</div>
            <div className="stat-value">{r.rising_live}</div>
          </div>
        </div>
        {r.alarms.length > 0 ? (
          <div className="flex-col gap-2" style={{ marginTop: 10 }}>
            {r.alarms.map((f: PointFeature<RiverProps>) => (
              <button key={f.properties.id} className="list-row" onClick={() => pick(f)}>
                <span>
                  <b>{f.properties.title}</b>
                  <div className="muted">
                    {f.properties.water_level_m?.toFixed(2)} m (danger {f.properties.danger_level_m ?? '—'}) · {f.properties.trend?.toLowerCase() || 'trend n/a'} ·{' '}
                    {timeAgo(f.properties.observed_at)}
                  </div>
                </span>
                <Pill status={f.properties.status} />
              </button>
            ))}
          </div>
        ) : (
          <div className="muted" style={{ marginTop: 8 }}>No live station at warning or danger level.</div>
        )}
      </div>

      {r.suspect && r.suspect.length > 0 && (
        <div className="card" style={{ borderLeft: '4px solid #c084fc' }}>
          <div className="card-title">Needs checking ({r.suspect.length})</div>
          <div className="muted" style={{ marginBottom: 6 }}>
            These gauges read above warning level, but their recent readings jump up and down like a faulty sensor, so they don't
            raise an alarm. Confirm on the ground.
          </div>
          <div className="flex-col gap-2">
            {r.suspect.map((f) => (
              <button key={f.properties.id} className="list-row" onClick={() => pick(f)}>
                <span>
                  <b>{f.properties.title}</b>
                  <div className="muted">
                    {f.properties.water_level_m?.toFixed(2)} m (danger {f.properties.danger_level_m ?? '—'}) · {timeAgo(f.properties.observed_at)}
                  </div>
                </span>
                <Pill status="suspect" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title flex items-center gap-2">
          <AlertTriangle size={13} /> Active alerts ({summary.alerts.active.length})
        </div>
        {summary.alerts.active.length === 0 ? (
          <div className="muted">
            No active alerts. {summary.alerts.recent_total} alert(s) in the last 14 days are shown faded on the map.
          </div>
        ) : (
          <div className="flex-col gap-2">
            {summary.alerts.active.map((f) => (
              <button key={f.properties.id} className="list-row" onClick={() => pick(f)}>
                <span>
                  <b>{f.properties.title}</b>
                  <div className="muted">
                    {f.properties.source_name} · {timeAgo(f.properties.started_at)}
                  </div>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title flex items-center gap-2">
          <CloudRain size={13} /> Rainfall (live gauges)
        </div>
        {summary.rain.heaviest_24h.length === 0 ? (
          <div className="muted">No rainfall recorded in the last 24 h at live gauges.</div>
        ) : (
          <div className="flex-col gap-2">
            {summary.rain.heaviest_24h.map((f) => (
              <button key={f.properties.id} className="list-row" onClick={() => pick(f)}>
                <span>{f.properties.title}</span>
                <b>{f.properties.rain_mm['24h']} mm / 24 h</b>
              </button>
            ))}
          </div>
        )}
        <div className="muted" style={{ marginTop: 6 }}>
          {summary.rain.by_freshness.live || 0} of {summary.rain.total} gauges reporting live.
        </div>
      </div>

      <div className="card">
        <div className="card-title flex items-center gap-2">
          <Activity size={13} /> Incidents, last 7 days ({summary.incidents.last_7_days})
        </div>
        <div className="muted" style={{ marginBottom: 6 }}>
          {summary.incidents.deaths} deaths · {summary.incidents.missing} missing · {summary.incidents.injured} injured
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
          {Object.entries(summary.incidents.by_hazard)
            .sort((a, b) => b[1] - a[1])
            .map(([h, n]) => (
              <span key={h} className="pill" style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
                {h}: {n}
              </span>
            ))}
        </div>
        <div className="flex-col gap-2">
          {summary.incidents.recent.slice(0, 6).map((f) => (
            <button key={f.properties.id} className="list-row" onClick={() => pick(f)}>
              <span>
                {f.properties.title}
                <div className="muted">{f.properties.occurred_on}</div>
              </span>
              <span className="dl-incident-icon" style={{ width: 9, height: 9, background: f.properties.hazard_color }} />
            </button>
          ))}
        </div>
      </div>

      <div className="muted" style={{ lineHeight: 1.5 }}>
        {summary.notes.map((n, i) => (
          <p key={i} style={{ marginBottom: 4 }}>{n}</p>
        ))}
      </div>
    </div>
  );
};

export default SituationPanel;
