import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import LoadingSpinner from './LoadingSpinner';
import { RouteInfo } from '../types';
import { Navigation, AlertTriangle, MapPin } from 'lucide-react';

interface RoutePanelProps {
  onSelectRoute?: (route: RouteInfo | null) => void;
}

const RoutePanel: React.FC<RoutePanelProps> = ({ onSelectRoute }) => {
  const { data: routesData, loading, error, refetch } = useApi(api.getRoutes);
  const [calculating, setCalculating] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  useEffect(() => {
    if (routesData?.routes && routesData.routes.length > 0 && !selectedRouteId) {
      const firstId = routesData.routes[0].route_id;
      setSelectedRouteId(firstId);
      if (onSelectRoute) onSelectRoute(routesData.routes[0]);
    }
  }, [routesData, selectedRouteId, onSelectRoute]);

  const handleCalculate = async () => {
    setCalculating(true);
    try {
      await refetch();
    } catch (e) {
      console.error(e);
    } finally {
      setCalculating(false);
    }
  };

  const handleSelectChange = (id: string) => {
    setSelectedRouteId(id);
    const selected = routesData?.routes.find((r) => r.route_id === id) || null;
    if (onSelectRoute) onSelectRoute(selected);
  };

  if (loading && !routesData) return <LoadingSpinner />;
  if (error)
    return (
      <div style={{ color: 'var(--risk-critical)', padding: '1rem', fontSize: '0.875rem' }}>
        Route assessment service error. Ensure the Python backend is running.
      </div>
    );

  const routesList = routesData?.routes || [];
  const selectedRoute = routesList.find((r) => r.route_id === selectedRouteId) || routesList[0];

  return (
    <div className="flex-col gap-4">
      {/* Header & Calculate Action */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '1rem', margin: 0, color: 'var(--text-primary)' }}>Evacuation Routes</h2>
        <button
          className="btn btn-primary"
          onClick={handleCalculate}
          disabled={calculating}
          style={{ padding: '0.375rem 0.75rem', fontSize: '0.8125rem' }}
        >
          {calculating ? (
            <span
              className="spinner"
              style={{
                display: 'inline-block',
                width: '13px',
                height: '13px',
                border: '2px solid white',
                borderTopColor: 'transparent',
                borderRadius: '50%',
              }}
            />
          ) : (
            <Navigation size={14} />
          )}
          Re-evaluate
        </button>
      </div>

      {/* Origin & Operational Disclaimer */}
      <div
        style={{
          background: 'var(--bg-surface)',
          padding: '0.75rem 0.875rem',
          borderRadius: '4px',
          border: '1px solid var(--border)',
          fontSize: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
          <MapPin size={12} color="var(--accent)" />
          <span>Origin: </span>
          <strong style={{ color: 'var(--text-primary)' }}>{routesData?.origin_label || 'AOI Centroid'}</strong>
        </div>
        <div style={{ color: 'var(--risk-moderate)', fontSize: '0.6875rem', lineHeight: 1.4 }}>
          ⚠ Road network candidate routes — not verified field-passable.
        </div>
      </div>

      {routesList.length > 0 ? (
        <>
          {/* Destination Selector */}
          <div
            style={{
              background: 'var(--bg-surface)',
              padding: '0.875rem',
              borderRadius: '4px',
              border: '1px solid var(--border)',
            }}
          >
            <label
              style={{
                display: 'block',
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
                marginBottom: '0.375rem',
                fontWeight: 600,
              }}
            >
              Select Destination Facility
            </label>
            <select
              value={selectedRoute?.route_id || ''}
              onChange={(e) => handleSelectChange(e.target.value)}
              style={{
                width: '100%',
                padding: '0.5rem',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
                borderRadius: '4px',
                fontSize: '0.8125rem',
              }}
            >
              {routesList.map((r) => (
                <option key={r.route_id} value={r.route_id}>
                  {r.destination_name || r.route_id} ({r.distance_km.toFixed(1)} km)
                </option>
              ))}
            </select>
          </div>

          {/* Selected Route Detailed Card */}
          {selectedRoute && (
            <div
              style={{
                background: 'var(--bg-surface)',
                padding: '1rem',
                borderRadius: '6px',
                border: '1px solid var(--border)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.875rem' }}>
                <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {selectedRoute.destination_name || 'Destination'}
                </span>
                <span
                  style={{
                    background:
                      selectedRoute.affected_segments > 0
                        ? 'rgba(249, 115, 22, 0.15)'
                        : 'rgba(34, 197, 94, 0.15)',
                    color: selectedRoute.affected_segments > 0 ? 'var(--risk-high)' : 'var(--risk-low)',
                    border: `1px solid ${
                      selectedRoute.affected_segments > 0 ? 'rgba(249, 115, 22, 0.3)' : 'rgba(34, 197, 94, 0.3)'
                    }`,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                  }}
                >
                  {selectedRoute.affected_segments > 0 ? 'AT RISK' : 'CLEAR'}
                </span>
              </div>

              {/* Metrics Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem', marginBottom: '0.875rem' }}>
                <div style={{ background: 'var(--bg-primary)', padding: '0.5rem', borderRadius: '4px' }}>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Distance</div>
                  <div style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {selectedRoute.distance_km.toFixed(1)} km
                  </div>
                </div>
                <div style={{ background: 'var(--bg-primary)', padding: '0.5rem', borderRadius: '4px' }}>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Risk Score</div>
                  <div
                    style={{
                      fontSize: '0.9375rem',
                      fontWeight: 700,
                      color: selectedRoute.risk_score > 30 ? 'var(--risk-high)' : 'var(--risk-low)',
                    }}
                  >
                    {Math.round(selectedRoute.risk_score)}/100
                  </div>
                </div>
                <div style={{ background: 'var(--bg-primary)', padding: '0.5rem', borderRadius: '4px' }}>
                  <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Flood Cuts</div>
                  <div style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {selectedRoute.affected_segments} seg
                  </div>
                </div>
              </div>

              {/* Reasons & Warnings */}
              {selectedRoute.warnings && selectedRoute.warnings.length > 0 && (
                <div
                  style={{
                    background: 'rgba(249, 115, 22, 0.1)',
                    border: '1px solid rgba(249, 115, 22, 0.25)',
                    padding: '0.75rem',
                    borderRadius: '4px',
                    marginBottom: '0.75rem',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.375rem',
                      color: 'var(--risk-high)',
                      marginBottom: '0.375rem',
                      fontWeight: 600,
                      fontSize: '0.8125rem',
                    }}
                  >
                    <AlertTriangle size={14} /> Safety Warnings
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '1rem',
                      fontSize: '0.75rem',
                      color: 'var(--text-primary)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      lineHeight: 1.4,
                    }}
                  >
                    {selectedRoute.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedRoute.reasons && selectedRoute.reasons.length > 0 && (
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', background: 'var(--bg-primary)', padding: '0.5rem', borderRadius: '4px' }}>
                  <strong style={{ color: 'var(--text-primary)', display: 'block', marginBottom: '2px' }}>Route Assessment Details:</strong>
                  {selectedRoute.reasons.join('; ')}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div
          style={{
            padding: '2rem',
            textAlign: 'center',
            color: 'var(--text-secondary)',
            background: 'var(--bg-surface)',
            borderRadius: '4px',
            fontSize: '0.875rem',
          }}
        >
          Click "Re-evaluate" to compute candidate evacuation routes.
        </div>
      )}
    </div>
  );
};

export default RoutePanel;
