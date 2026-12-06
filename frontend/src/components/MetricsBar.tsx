
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import LoadingSpinner from './LoadingSpinner';

const MetricsBar = () => {
  const { data: impact, loading, error } = useApi(api.getImpact);

  if (loading)
    return (
      <div style={{ height: '76px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-secondary)' }}>
        <LoadingSpinner />
      </div>
    );

  if (error)
    return (
      <div style={{ height: '76px', borderTop: '1px solid var(--border)', color: 'var(--risk-moderate)', padding: '1rem', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', background: 'var(--bg-secondary)' }}>
        Impact metrics offline — check backend server connection
      </div>
    );

  if (!impact) return null;

  const fmtNum = (v: number | null | undefined, digits = 2): string =>
    v != null ? v.toLocaleString(undefined, { maximumFractionDigits: digits }) : 'Unavailable';

  const metrics = [
    { label: 'AOI Area', value: `${fmtNum(impact.aoi_area_km2, 2)} km²`, note: 'Analysis boundary' },
    { label: 'Affected Area', value: `${fmtNum(impact.affected_area_km2, 3)} km²`, note: impact.extent_source || 'Candidate extent' },
    { label: 'AOI Affected', value: impact.affected_percentage != null ? `${fmtNum(impact.affected_percentage, 1)}%` : 'N/A', note: 'Extent ÷ AOI ratio' },
    { label: 'Population Exposed', value: impact.population_exposure != null ? fmtNum(impact.population_exposure, 0) : 'Unavailable', note: impact.population_note || 'Raster estimate' },
    { label: 'Road Segments', value: impact.roads_affected != null ? String(impact.roads_affected) : 'N/A', note: 'Intersecting extent' },
    { label: 'Hospitals Exposed', value: impact.hospitals_affected != null ? String(impact.hospitals_affected) : 'N/A', note: 'Inside extent' },
    { label: 'Bridges Exposed', value: impact.bridges_affected != null ? String(impact.bridges_affected) : 'N/A', note: 'Inside extent' },
  ];

  return (
    <div
      style={{
        height: '76px',
        background: 'var(--bg-secondary)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 0.75rem',
        gap: '0.5rem',
        overflowX: 'auto',
      }}
    >
      {metrics.map((m, i) => (
        <div
          key={i}
          style={{
            flex: 1,
            minWidth: '130px',
            background: 'var(--bg-surface)',
            padding: '0.375rem 0.625rem',
            borderRadius: '6px',
            border: '1px solid var(--border)',
          }}
        >
          <span style={{ fontSize: '0.625rem', textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: 600, letterSpacing: '0.5px' }}>
            {m.label}
          </span>
          <div style={{ fontSize: '1.0625rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px', whiteSpace: 'nowrap' }}>
            {m.value}
          </div>
          <div style={{ fontSize: '0.625rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {m.note}
          </div>
        </div>
      ))}
    </div>
  );
};

export default MetricsBar;
