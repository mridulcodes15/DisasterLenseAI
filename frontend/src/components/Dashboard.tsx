import { useCallback, useState } from 'react';
import Header, { DashboardMode } from './Header';
import MapView from './MapView';
import Sidebar from './Sidebar';
import MetricsBar from './MetricsBar';
import LiveDashboard from './live/LiveDashboard';
import ErrorBoundary from './ErrorBoundary';
import { RouteInfo } from '../types';

const MODE_KEY = 'disasterlense_mode';

function initialMode(): DashboardMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'case' ? 'case' : 'live';
  } catch {
    return 'live';
  }
}

const Dashboard = () => {
  const [mode, setMode] = useState<DashboardMode>(initialMode);
  const [selectedLocation, setSelectedLocation] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [highlightedRoute, setHighlightedRoute] = useState<RouteInfo | null>(null);
  const [liveStatus, setLiveStatus] = useState<{ at: string | null; ok: boolean } | null>(null);

  const changeMode = (m: DashboardMode) => {
    setMode(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* storage unavailable; mode just won't be remembered */
    }
  };

  const handleLocationSelect = (lat: number, lng: number, label: string) => {
    setSelectedLocation({ lat, lng, label });
  };

  const onLiveUpdated = useCallback((at: string | null, ok: boolean) => setLiveStatus({ at, ok }), []);

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header
        mode={mode}
        onModeChange={changeMode}
        liveStatus={liveStatus}
        onLocationSelect={handleLocationSelect}
        selectedLocation={selectedLocation}
      />
      {mode === 'live' ? (
        <ErrorBoundary componentName="Live dashboard">
          <LiveDashboard searchPoint={selectedLocation} onUpdated={onLiveUpdated} />
        </ErrorBoundary>
      ) : (
        <>
          <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <MapView selectedLocation={selectedLocation} highlightedRoute={highlightedRoute} />
            </div>
            <div style={{ width: '380px', borderLeft: '1px solid var(--border)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column' }}>
              <Sidebar onSelectRoute={setHighlightedRoute} selectedLocation={selectedLocation} />
            </div>
          </div>
          <MetricsBar />
        </>
      )}
    </div>
  );
};

export default Dashboard;
