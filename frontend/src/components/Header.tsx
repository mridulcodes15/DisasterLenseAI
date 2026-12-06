import React, { useState } from 'react';
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import { RefreshCw, Activity, Search, MapPin, Globe, Sparkles } from 'lucide-react';

export type DashboardMode = 'live' | 'case';

interface HeaderProps {
  mode: DashboardMode;
  onModeChange: (mode: DashboardMode) => void;
  liveStatus: { at: string | null; ok: boolean } | null;
  onLocationSelect?: (lat: number, lng: number, label: string) => void;
  selectedLocation?: { lat: number; lng: number; label: string } | null;
}

const Header: React.FC<HeaderProps> = ({ mode, onModeChange, liveStatus, onLocationSelect, selectedLocation }) => {
  const { data: health, loading, refetch } = useApi(api.getHealth);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const apiConnected = health?.status === 'healthy';
  // The map is drawn by the browser with VITE_GOOGLE_MAPS_API_KEY (frontend/.env);
  // the backend's GOOGLE_MAPS_API_KEY doesn't affect it, so check the frontend key.
  const mapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const mapsConfigured = !!mapsKey && !/^(YOUR_KEY_HERE|your_google_maps_api_key_here)$/.test(mapsKey);
  const statusColor = loading
    ? 'var(--risk-moderate)'
    : apiConnected
    ? 'var(--risk-low)'
    : 'var(--risk-critical)';
  const statusLabel = loading ? 'Connecting…' : apiConnected ? 'Connected' : 'Offline Mode';

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const result = await api.geocode(searchQuery);
      if (onLocationSelect && result.latitude && result.longitude) {
        onLocationSelect(result.latitude, result.longitude, result.display_name);
      }
    } catch (err: any) {
      setSearchError('Location not found');
    } finally {
      setSearching(false);
    }
  };

  const activeLabel =
    mode === 'live'
      ? selectedLocation?.label || 'Nepal · live monitoring'
      : selectedLocation?.label || 'Bagmati River Basin · Lalitpur, Nepal';

  return (
    <header
      style={{
        height: '60px',
        background: 'var(--bg-secondary)',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 1.25rem',
        flexShrink: 0,
        gap: '1rem',
      }}
    >
      {/* Brand & Incident Info */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              background: 'linear-gradient(135deg, #16888b 0%, #0d5456 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 6px rgba(22, 136, 139, 0.4)',
            }}
          >
            <Globe size={16} color="#ffffff" />
          </div>
          <h1
            style={{
              fontSize: '1.125rem',
              color: 'var(--text-primary)',
              margin: 0,
              fontWeight: 700,
              letterSpacing: '-0.5px',
              whiteSpace: 'nowrap',
            }}
          >
            DisasterLense <span style={{ color: 'var(--accent)' }}>AI</span>
          </h1>
        </div>

        <div style={{ width: '1px', height: '20px', background: 'var(--border)' }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <MapPin size={14} style={{ color: 'var(--accent)' }} />
          <span style={{ color: 'var(--text-primary)', fontSize: '0.8125rem', fontWeight: 600, maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {activeLabel}
          </span>
        </div>

        <div style={{ display: 'flex', background: 'var(--bg-primary)', border: '1px solid var(--border)', borderRadius: 6, padding: 2 }}>
          {(
            [
              ['live', 'Live Nepal'],
              ['case', 'Case study: Sep 2024'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              onClick={() => onModeChange(m)}
              title={m === 'live' ? 'Live data from BIPAD (Government of Nepal)' : 'Replay of the 27 Sep 2024 Bagmati flood (demo data)'}
              style={{
                border: 'none',
                borderRadius: 4,
                padding: '3px 10px',
                fontSize: '0.72rem',
                fontWeight: 700,
                background: mode === m ? (m === 'live' ? 'rgba(239,68,68,.18)' : 'rgba(234,179,8,.15)') : 'transparent',
                color: mode === m ? (m === 'live' ? '#f87171' : 'var(--risk-moderate)') : 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                whiteSpace: 'nowrap',
              }}
            >
              {m === 'live' && (
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: mode === 'live' ? (liveStatus?.ok === false ? 'var(--risk-moderate)' : '#ef4444') : 'var(--text-secondary)',
                    animation: mode === 'live' ? 'dl-blink 1.6s ease-in-out infinite' : undefined,
                  }}
                />
              )}
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Geocoding Search Bar */}
      <form
        onSubmit={handleSearch}
        style={{
          display: 'flex',
          alignItems: 'center',
          background: 'var(--bg-primary)',
          border: '1px solid var(--border)',
          borderRadius: '6px',
          padding: '2px 8px',
          width: '240px',
          flexShrink: 1,
          minWidth: '160px',
          position: 'relative',
        }}
      >
        <Search size={14} style={{ color: 'var(--text-secondary)', marginRight: '6px', flexShrink: 0 }} />
        <input
          type="text"
          placeholder="Search location or coords..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{
            background: 'none',
            border: 'none',
            outline: 'none',
            color: 'var(--text-primary)',
            fontSize: '0.78125rem',
            width: '100%',
          }}
        />
        <button
          type="submit"
          disabled={searching}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--accent)',
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: 'pointer',
            padding: '2px 4px',
          }}
        >
          {searching ? '...' : 'Go'}
        </button>

        {searchError && (
          <div
            style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              right: 0,
              background: 'var(--risk-critical)',
              color: 'white',
              fontSize: '0.6875rem',
              padding: '4px 8px',
              borderRadius: '0 0 4px 4px',
              marginTop: '2px',
              zIndex: 20,
            }}
          >
            {searchError}
          </div>
        )}
      </form>

      {/* System Status Indicators */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.375rem',
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
          }}
        >
          <Activity size={14} />
          <span>Backend</span>
          <div
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: statusColor,
              boxShadow: `0 0 4px ${statusColor}`,
            }}
          />
          <span>{statusLabel}</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.25rem',
            fontSize: '0.6875rem',
            color: mapsConfigured ? 'var(--risk-low)' : 'var(--text-secondary)',
            background: mapsConfigured
              ? 'rgba(34,197,94,0.1)'
              : 'rgba(255,255,255,0.05)',
            padding: '2px 6px',
            borderRadius: '4px',
            whiteSpace: 'nowrap',
          }}
        >
          {mapsConfigured ? 'Google Maps ✓' : 'OSM map'}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.25rem',
            fontSize: '0.6875rem',
            color: health?.gemini_configured ? 'var(--risk-low)' : 'var(--text-secondary)',
            background: health?.gemini_configured
              ? 'rgba(34,197,94,0.1)'
              : 'rgba(255,255,255,0.05)',
            padding: '2px 6px',
            borderRadius: '4px',
            whiteSpace: 'nowrap',
          }}
        >
          <Sparkles size={11} /> Gemini {health?.gemini_configured ? '✓' : ' (Offline)'}
        </div>

        <button
          onClick={() => {
            refetch();
          }}
          title="Refresh Backend Status"
          style={{
            background: 'none',
            border: '1px solid var(--border)',
            borderRadius: '4px',
            padding: '4px 6px',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.75rem',
          }}
        >
          <RefreshCw size={13} />
        </button>
      </div>
    </header>
  );
};

export default Header;
