import React, { useState } from 'react';
import PriorityPanel from './PriorityPanel';
import RoutePanel from './RoutePanel';
import WeatherPanel from './WeatherPanel';
import ReportPanel from './ReportPanel';
import { ShieldAlert, Route, CloudLightning, FileText } from 'lucide-react';
import { RouteInfo } from '../types';

interface SidebarProps {
  onSelectRoute?: (route: RouteInfo | null) => void;
  selectedLocation?: { lat: number; lng: number; label: string } | null;
}

const Sidebar: React.FC<SidebarProps> = ({ onSelectRoute, selectedLocation }) => {
  const [activeTab, setActiveTab] = useState('intelligence');

  const tabs = [
    { id: 'intelligence', icon: <ShieldAlert size={18} />, label: 'Intelligence' },
    { id: 'routes', icon: <Route size={18} />, label: 'Routes' },
    { id: 'weather', icon: <CloudLightning size={18} />, label: 'Weather' },
    { id: 'report', icon: <FileText size={18} />, label: 'Report' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)' }}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.75rem 0.25rem',
              background: activeTab === tab.id ? 'var(--bg-surface)' : 'transparent',
              border: 'none',
              borderBottom: activeTab === tab.id ? '2px solid var(--accent)' : '2px solid transparent',
              color: activeTab === tab.id ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
          >
            {tab.icon}
            <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>{tab.label}</span>
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
        {activeTab === 'intelligence' && <PriorityPanel />}
        {activeTab === 'routes' && <RoutePanel onSelectRoute={onSelectRoute} />}
        {activeTab === 'weather' && <WeatherPanel selectedLocation={selectedLocation} />}
        {activeTab === 'report' && <ReportPanel />}
      </div>
    </div>
  );
};

export default Sidebar;
