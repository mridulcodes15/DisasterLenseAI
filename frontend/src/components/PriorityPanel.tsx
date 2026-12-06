import { useState } from 'react';
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import LoadingSpinner from './LoadingSpinner';
import { ShieldAlert, AlertTriangle, Layers, TrendingUp, Radio } from 'lucide-react';

// One set of thresholds for both the header badge and each zone card, so a
// zone can't show "high" orange while the header says MODERATE.
const scoreLevel = (score: number) =>
  score >= 75 ? 'CRITICAL' : score >= 50 ? 'HIGH' : score >= 25 ? 'MODERATE' : 'LOW';

const levelColor = (level: string) =>
  level === 'CRITICAL'
    ? 'var(--risk-critical)'
    : level === 'HIGH'
    ? 'var(--risk-high)'
    : level === 'MODERATE'
    ? 'var(--risk-moderate)'
    : 'var(--risk-low)';

const PriorityPanel = () => {
  const { data: priority, loading: priorityLoading, error: priorityError } = useApi(api.getPriority);
  const { data: futureImpact, loading: futureLoading } = useApi(api.getFutureImpact);
  const { data: temporal, loading: temporalLoading } = useApi(api.getTemporalChange);

  const [activeSection, setActiveSection] = useState<'zones' | 'future' | 'satellite'>('zones');

  if (priorityLoading) return <LoadingSpinner />;
  if (priorityError)
    return (
      <div style={{ color: 'var(--risk-critical)', padding: '1rem', fontSize: '0.875rem' }}>
        Intelligence data unavailable. Make sure the backend server is running.
      </div>
    );
  if (!priority) return null;

  const zones = priority.zones || [];
  const maxScore = zones.length > 0 ? Math.max(...zones.map((z) => z.priority_score || 0)) : 0;

  const severityLevel = scoreLevel(maxScore);
  const severityColor = levelColor(severityLevel);

  const overallPopExposed = zones.reduce((sum, z) => sum + (z.population_exposed || 0), 0);

  return (
    <div className="flex-col gap-4">
      {/* Top Hazard Summary Card */}
      <div
        style={{
          background: 'var(--bg-surface)',
          padding: '1rem',
          borderRadius: '6px',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <h2 style={{ fontSize: '1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
            <ShieldAlert size={18} style={{ color: severityColor }} />
            Risk & Priority Assessment
          </h2>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              background: 'var(--bg-primary)',
              padding: '0.25rem 0.625rem',
              borderRadius: '12px',
              border: `1px solid ${severityColor}`,
            }}
          >
            <AlertTriangle size={14} color={severityColor} />
            <span style={{ color: severityColor, fontWeight: 700, fontSize: '0.75rem' }}>{severityLevel}</span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem', marginTop: '0.75rem' }}>
          <div style={{ background: 'var(--bg-primary)', padding: '0.5rem 0.625rem', borderRadius: '4px' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Disaster Type</div>
            <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'capitalize' }}>
              {priority.disaster_type || 'Flood'}
            </div>
          </div>
          <div style={{ background: 'var(--bg-primary)', padding: '0.5rem 0.625rem', borderRadius: '4px' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Pop. Exposed</div>
            <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {overallPopExposed > 0 ? Math.round(overallPopExposed).toLocaleString() : 'Raster Proxy'}
            </div>
          </div>
          <div style={{ background: 'var(--bg-primary)', padding: '0.5rem 0.625rem', borderRadius: '4px' }}>
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Model Conf.</div>
            <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {priority.confidence != null ? `${Math.round(priority.confidence * 100)}%` : 'N/A'}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)', borderRadius: '4px 4px 0 0' }}>
        {[
          { id: 'zones', label: 'Priority Zones', icon: <Layers size={14} /> },
          { id: 'future', label: 'Future Risk', icon: <TrendingUp size={14} /> },
          { id: 'satellite', label: 'Satellite Meta', icon: <Radio size={14} /> },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveSection(tab.id as any)}
            style={{
              flex: 1,
              padding: '0.5rem 0.25rem',
              fontSize: '0.75rem',
              fontWeight: 600,
              background: activeSection === tab.id ? 'var(--bg-surface)' : 'transparent',
              border: 'none',
              borderBottom: activeSection === tab.id ? '2px solid var(--accent)' : '2px solid transparent',
              color: activeSection === tab.id ? 'var(--accent)' : 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.375rem',
            }}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Section 1: Ranked Priority Zones */}
      {activeSection === 'zones' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {zones.length > 0 ? (
            zones.map((zone, idx) => {
              const zoneColor = levelColor(scoreLevel(zone.priority_score || 0));

              return (
                <div
                  key={zone.zone_id || idx}
                  style={{
                    background: 'var(--bg-surface)',
                    padding: '0.875rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border)',
                    borderLeft: `4px solid ${zoneColor}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Zone {zone.zone_id}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <span style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Score:</span>
                      <span
                        style={{
                          background: 'var(--bg-primary)',
                          color: zoneColor,
                          padding: '1px 6px',
                          borderRadius: '4px',
                          fontWeight: 700,
                          fontSize: '0.8125rem',
                          border: `1px solid ${zoneColor}`,
                        }}
                      >
                        {(zone.priority_score || 0).toFixed(1)}/100
                      </span>
                    </div>
                  </div>

                  {/* Priority Bar */}
                  <div style={{ width: '100%', height: '5px', background: 'var(--bg-primary)', borderRadius: '3px', overflow: 'hidden', marginBottom: '0.75rem' }}>
                    <div style={{ width: `${Math.min(zone.priority_score, 100)}%`, height: '100%', background: zoneColor }} />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem', fontSize: '0.75rem' }}>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      Exposed Pop: <strong style={{ color: 'var(--text-primary)' }}>{Math.round(zone.population_exposed || 0).toLocaleString()}</strong>
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      Infra Sites: <strong style={{ color: 'var(--text-primary)' }}>{zone.infrastructure_count || 0}</strong>
                    </div>
                  </div>

                  {zone.reasons && zone.reasons.length > 0 && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', background: 'var(--bg-primary)', padding: '0.5rem', borderRadius: '4px' }}>
                      <strong style={{ color: 'var(--text-primary)', display: 'block', marginBottom: '2px' }}>Contributing Factors:</strong>
                      <ul style={{ margin: 0, paddingLeft: '1rem', lineHeight: 1.4 }}>
                        {zone.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', background: 'var(--bg-surface)', borderRadius: '4px', fontSize: '0.8125rem' }}>
              No individual zones identified for this area.
            </div>
          )}
        </div>
      )}

      {/* Section 2: Future Impact & Forecasting */}
      {activeSection === 'future' && (
        <div style={{ background: 'var(--bg-surface)', padding: '1rem', borderRadius: '6px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
          {futureLoading ? (
            <LoadingSpinner />
          ) : futureImpact ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>Predicted Severity</span>
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '4px',
                    fontWeight: 700,
                    fontSize: '0.75rem',
                    background: futureImpact.severity === 'HIGH' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(234, 179, 8, 0.15)',
                    color: futureImpact.severity === 'HIGH' ? 'var(--risk-critical)' : 'var(--risk-moderate)',
                    border: '1px solid var(--border)',
                  }}
                >
                  {futureImpact.severity}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <div style={{ background: 'var(--bg-primary)', padding: '0.625rem', borderRadius: '4px' }}>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Rainfall Risk Factor</div>
                  <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--accent)' }}>
                    {futureImpact.rainfall_factor != null ? `${Math.round(futureImpact.rainfall_factor * 100)}%` : 'N/A'}
                  </div>
                </div>
                <div style={{ background: 'var(--bg-primary)', padding: '0.625rem', borderRadius: '4px' }}>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Alert Risk Factor</div>
                  <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--accent)' }}>
                    {futureImpact.alert_factor != null ? `${Math.round(futureImpact.alert_factor * 100)}%` : 'N/A'}
                  </div>
                </div>
              </div>

              {futureImpact.assumptions && futureImpact.assumptions.length > 0 && (
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>
                    Model Assumptions & Limitations:
                  </span>
                  <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    {futureImpact.assumptions.map((asm, i) => (
                      <li key={i}>{asm}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Future impact model unavailable.</div>
          )}
        </div>
      )}

      {/* Section 3: Satellite Change Metadata */}
      {activeSection === 'satellite' && (
        <div style={{ background: 'var(--bg-surface)', padding: '1rem', borderRadius: '6px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.8125rem' }}>
          {temporalLoading ? (
            <LoadingSpinner />
          ) : temporal ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Observation Status:</span>
                <span style={{ fontWeight: 600, color: 'var(--accent)' }}>{temporal.status}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Sensor:</span>
                <span>{temporal.sensor || 'Sentinel-1 C-band SAR'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Observation Date:</span>
                <span>27 September 2024</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Change Method:</span>
                <span>SAR Backscatter Decrease</span>
              </div>

              {temporal.warnings && temporal.warnings.length > 0 && (
                <div style={{ background: 'rgba(234, 179, 8, 0.1)', border: '1px solid rgba(234, 179, 8, 0.2)', padding: '0.625rem', borderRadius: '4px', color: 'var(--risk-moderate)', fontSize: '0.75rem' }}>
                  <strong>Provenance Note:</strong> {temporal.warnings[0]}
                </div>
              )}
            </>
          ) : (
            <div>Satellite metadata unavailable.</div>
          )}
        </div>
      )}
    </div>
  );
};

export default PriorityPanel;
