import React, { useState } from 'react';
import { Satellite, X } from 'lucide-react';
import { FloodMapResult } from '../../types/live';

interface Props {
  /** What will be mapped, e.g. "Lalitpur district" or "6 km around 27.66, 85.30". */
  targetLabel: string | null;
  result: FloodMapResult | null;
  loading: boolean;
  error: string | null;
  onRun: (date: string | undefined) => void;
  onClear: () => void;
}

const CONF_COLOR = { high: 'var(--risk-low)', medium: 'var(--risk-moderate)', low: 'var(--risk-high)' };

// Local calendar date (toISOString would give the UTC date, a day off in the evening in Nepal/India).
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const FloodCard: React.FC<Props> = ({ targetLabel, result, loading, error, onRun, onClear }) => {
  const [date, setDate] = useState<string>(todayIso());
  const [showDetails, setShowDetails] = useState(false);

  return (
    <div className="card">
      <div className="card-title flex items-center gap-2" style={{ justifyContent: 'space-between' }}>
        <span className="flex items-center gap-2">
          <Satellite size={13} /> Satellite flood map
        </span>
        {result && (
          <button onClick={onClear} title="Remove flood map" style={{ background: 'none', border: 'none', color: 'var(--text-secondary)' }}>
            <X size={14} />
          </button>
        )}
      </div>

      {!targetLabel ? (
        <div className="muted" style={{ lineHeight: 1.5 }}>
          Pick a district above or click a point on the map, then map flooding there from the latest Sentinel-1 radar pass.
        </div>
      ) : (
        <>
          <div className="muted" style={{ marginBottom: 6 }}>
            Area: <b style={{ color: 'var(--text-primary)' }}>{targetLabel}</b>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <label className="muted" htmlFor="flood-date">
              On or before
            </label>
            <input
              id="flood-date"
              type="date"
              value={date}
              max={todayIso()}
              min="2015-01-01"
              onChange={(e) => setDate(e.target.value)}
              style={{
                flex: 1,
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
                borderRadius: 4,
                padding: '4px 6px',
                fontSize: '.78rem',
                colorScheme: 'dark',
              }}
            />
          </div>
          <button
            className="btn btn-primary w-full"
            style={{ marginTop: 8 }}
            disabled={loading}
            onClick={() => onRun(date === todayIso() ? undefined : date)}
          >
            {loading ? (
              <>
                <span className="spinner" style={{ width: 13, height: 13, border: '2px solid #fff', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block' }} />
                Reading radar images…
              </>
            ) : (
              <>
                <Satellite size={14} /> {result ? 'Map again' : 'Map flooding'}
              </>
            )}
          </button>
          {loading && (
            <div className="muted" style={{ marginTop: 6 }}>
              Downloads only this area's pixels from 4 radar images. First run takes 30–90 s; repeats are instant.
            </div>
          )}
          <div className="muted" style={{ marginTop: 6 }}>
            Tip: to see a past flood, pick Rautahat and 16 Aug 2017.
          </div>
        </>
      )}

      {error && (
        <div style={{ marginTop: 8, fontSize: '.75rem', color: 'var(--risk-moderate)', lineHeight: 1.45 }}>{error}</div>
      )}

      {result && (
        <div style={{ marginTop: 10 }} className="flex-col gap-2">
          <div className="stat-grid">
            <div className="stat">
              <div className="stat-label">New flooding</div>
              {result.significant_flooding ? (
                <>
                  <div className="stat-value" style={{ color: '#60a5fa' }}>
                    {result.flood_km2.toLocaleString(undefined, { maximumFractionDigits: 2 })} km²
                  </div>
                  <div className="muted">{result.flood_polygons} area(s)</div>
                </>
              ) : (
                <>
                  <div className="stat-value" style={{ color: 'var(--risk-low)', fontSize: '.95rem' }}>None significant</div>
                  <div className="muted">{result.flood_km2} km² of change is within noise</div>
                </>
              )}
            </div>
            <div className="stat">
              <div className="stat-label">Radar pass</div>
              <div className="stat-value" style={{ fontSize: '.95rem' }}>
                {result.post.date}
              </div>
              <div className="muted">
                {result.post.platform.replace('sentinel-', 'S-').toUpperCase()} · vs {result.baseline.map((b) => b.date.slice(5)).join(', ')}
              </div>
            </div>
          </div>

          <div className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div>
              Confidence:{' '}
              <b style={{ color: CONF_COLOR[result.confidence.level] }}>{result.confidence.level.toUpperCase()}</b>
            </div>
            {result.confidence.reasons.map((r, i) => (
              <div key={i} className="muted" style={{ marginTop: 2 }}>
                · {r}
              </div>
            ))}
          </div>

          {result.significant_flooding && (
            <div className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <b style={{ fontSize: '.75rem' }}>Inside the flooded area</b>
              <div className="muted" style={{ marginTop: 3 }}>
                Shelters: {result.exposure.shelters_flooded?.length ?? 0}
                {result.exposure.shelters_flooded?.length ? ` (${result.exposure.shelters_flooded.slice(0, 4).join(', ')})` : ''}
              </div>
              <div className="muted">
                Health facilities: {result.exposure.health_facilities_flooded?.length ?? 0}
                {result.exposure.health_facilities_flooded?.length ? ` (${result.exposure.health_facilities_flooded.slice(0, 4).join(', ')})` : ''}
              </div>
              <div className="muted">
                Roads under water:{' '}
                {result.exposure.road_km_flooded != null ? `${result.exposure.road_km_flooded} km` : result.exposure.road_note || 'n/a'}
              </div>
            </div>
          )}

          <div className="muted">
            Permanent water (rivers, ponds): {result.permanent_water_km2} km². Evacuation routes now avoid the mapped flood.
          </div>

          <button
            onClick={() => setShowDetails((s) => !s)}
            style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: '.72rem', textAlign: 'left', padding: 0 }}
          >
            {showDetails ? '▾ Hide method & limits' : '▸ Method & limits'}
          </button>
          {showDetails && (
            <div className="muted" style={{ lineHeight: 1.5 }}>
              {Object.entries(result.method).map(([k, v]) => (
                <div key={k}>
                  {k.replace(/_/g, ' ')}: {String(v)}
                </div>
              ))}
              <div>
                coverage: {(result.coverage.valid_fraction * 100).toFixed(0)}% imaged, {(result.coverage.steep_fraction_excluded * 100).toFixed(0)}% excluded as steep
              </div>
              {result.warnings.map((w, i) => (
                <div key={i} style={{ color: 'var(--risk-moderate)' }}>
                  ⚠ {w}
                </div>
              ))}
              <div>Source: {result.source}</div>
              <div>
                {result.from_cache ? 'Loaded from cache' : `Processed in ${result.processing_seconds} s`}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default FloodCard;
