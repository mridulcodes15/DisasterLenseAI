
import React from 'react';
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import LoadingSpinner from './LoadingSpinner';
import { CloudRain, Wind, Droplets, Sun, Cloud, CloudLightning, RefreshCw } from 'lucide-react';

interface WeatherPanelProps {
  selectedLocation?: { lat: number; lng: number; label: string } | null;
}

const WeatherPanel: React.FC<WeatherPanelProps> = ({ selectedLocation }) => {
  const lat = selectedLocation?.lat ?? 27.67;
  const lng = selectedLocation?.lng ?? 85.31;
  const locationLabel = selectedLocation?.label || 'Lalitpur, Nepal';

  const { data: weather, loading, error, refetch } = useApi(
    () => api.getLiveWeather(lat, lng),
    [lat, lng]
  );

  if (loading && !weather) return <LoadingSpinner />;

  if (error && !weather)
    return (
      <div
        style={{
          color: 'var(--risk-moderate)',
          padding: '1rem',
          fontSize: '0.8125rem',
          background: 'var(--bg-surface)',
          borderRadius: '6px',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
          Live weather temporarily unavailable
        </div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          Target location: {locationLabel} ({lat.toFixed(2)}, {lng.toFixed(2)})
        </div>
        <button
          onClick={() => refetch()}
          style={{
            marginTop: '0.75rem',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border)',
            color: 'var(--accent)',
            borderRadius: '4px',
            padding: '0.375rem 0.75rem',
            cursor: 'pointer',
            fontSize: '0.75rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '0.375rem',
          }}
        >
          <RefreshCw size={12} /> Retry Weather Fetch
        </button>
      </div>
    );

  if (!weather || !weather.current) return null;

  const cur = weather.current;

  // Helper for weather code descriptions
  const getWeatherDesc = (code: number): string => {
    if (code === 0) return 'Clear sky';
    if (code <= 3) return 'Partly cloudy';
    if (code <= 48) return 'Foggy / Hazy';
    if (code <= 67) return 'Rain / Drizzle';
    if (code <= 77) return 'Snow / Sleet';
    if (code <= 82) return 'Heavy Rain Showers';
    if (code <= 99) return 'Thunderstorm';
    return 'Cloudy';
  };

  const getWeatherIcon = (code: number) => {
    if (code === 0) return <Sun size={24} color="#f59e0b" />;
    if (code <= 3) return <Cloud size={24} color="#94a3b8" />;
    if (code <= 67) return <CloudRain size={24} color="#38bdf8" />;
    if (code <= 99) return <CloudLightning size={24} color="#eab308" />;
    return <CloudRain size={24} color="#38bdf8" />;
  };

  return (
    <div className="flex-col gap-4">
      {/* Location Context & Refresh */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <span style={{ fontSize: '0.6875rem', textTransform: 'uppercase', color: 'var(--accent)', fontWeight: 700, letterSpacing: '0.5px' }}>
            Live Weather Station
          </span>
          <h2 style={{ fontSize: '0.9375rem', margin: 0, color: 'var(--text-primary)', fontWeight: 700 }}>
            {locationLabel}
          </h2>
        </div>
        <button
          onClick={() => refetch()}
          title="Refresh Live Weather"
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: '4px',
            padding: '4px 8px',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.75rem',
          }}
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          {loading ? 'Fetching...' : 'Refresh'}
        </button>
      </div>

      {/* Current Conditions Hero Card */}
      <div
        style={{
          background: 'var(--bg-surface)',
          padding: '1rem',
          borderRadius: '6px',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h3 style={{ fontSize: '0.8125rem', margin: 0, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Current Conditions
          </h3>
          <span style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>
            {weather.observed_at ? new Date(weather.observed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Live'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.25rem' }}>
          {getWeatherIcon(cur.weather_code)}
          <div>
            <div style={{ fontSize: '2.25rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1 }}>
              {Math.round(cur.temperature_2m)}°C
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '2px' }}>
              {getWeatherDesc(cur.weather_code)} · Feels like {Math.round(cur.apparent_temperature)}°C
            </div>
          </div>
        </div>

        {/* 2x2 Grid Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--bg-primary)', padding: '0.5rem 0.625rem', borderRadius: '4px' }}>
            <Droplets size={16} color="var(--accent)" />
            <div>
              <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Humidity</div>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {cur.relative_humidity_2m}%
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--bg-primary)', padding: '0.5rem 0.625rem', borderRadius: '4px' }}>
            <Wind size={16} color="var(--accent)" />
            <div>
              <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Wind Speed</div>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {Math.round(cur.wind_speed_10m)} km/h
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Precipitation Summary Card */}
      <div
        style={{
          background: 'var(--bg-surface)',
          padding: '1rem',
          borderRadius: '6px',
          border: '1px solid var(--border)',
        }}
      >
        <h3 style={{ fontSize: '0.75rem', marginBottom: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Precipitation Accumulation
        </h3>

        <div style={{ display: 'flex', gap: '0.625rem', marginBottom: '1rem' }}>
          <div
            style={{
              flex: 1,
              background: 'var(--bg-primary)',
              padding: '0.625rem 0.75rem',
              borderRadius: '4px',
              borderLeft: '3px solid var(--risk-critical)',
            }}
          >
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Recent 24h</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {weather.recent_24h_rainfall_mm != null ? `${weather.recent_24h_rainfall_mm.toFixed(1)} mm` : '0 mm'}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              background: 'var(--bg-primary)',
              padding: '0.625rem 0.75rem',
              borderRadius: '4px',
              borderLeft: '3px solid var(--risk-high)',
            }}
          >
            <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>Forecast 24h</div>
            <div style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {weather.forecast_next_24h_rainfall_mm != null ? `${weather.forecast_next_24h_rainfall_mm.toFixed(1)} mm` : '0 mm'}
            </div>
          </div>
        </div>

        {/* 5-Day Forecast Breakdown */}
        {weather.daily_forecast && weather.daily_forecast.length > 0 && (
          <>
            <h3 style={{ fontSize: '0.75rem', margin: '1rem 0 0.5rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Daily Forecast
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              {weather.daily_forecast.slice(0, 5).map((day, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.5rem 0.75rem',
                    background: 'var(--bg-primary)',
                    borderRadius: '4px',
                    fontSize: '0.8125rem',
                  }}
                >
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', width: '85px' }}>
                    {new Date(day.date).toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' })}
                  </span>
                  <span style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <CloudRain size={13} color="var(--accent)" />
                    {day.precipitation_sum_mm != null ? `${day.precipitation_sum_mm.toFixed(1)} mm` : '0 mm'}
                  </span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    {day.precipitation_probability_max != null ? `${day.precipitation_probability_max}% rain` : ''}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
        Source: {weather.source || 'Open-Meteo API (Live, no key required)'}
      </div>
    </div>
  );
};

export default WeatherPanel;
