import React from 'react';
import { Layers } from 'lucide-react';

interface LayerControlsProps {
  layers: Record<string, boolean>;
  toggleLayer: (key: string) => void;
}

const LayerControls: React.FC<LayerControlsProps> = ({ layers, toggleLayer }) => {
  return (
    <div style={{
      position: 'absolute',
      top: '1rem',
      left: '1rem',
      background: 'var(--bg-surface)',
      border: '1px solid var(--border)',
      borderRadius: '4px',
      padding: '0.75rem',
      zIndex: 10,
      boxShadow: '0 4px 6px rgba(0,0,0,0.3)',
      width: '200px'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
        <Layers size={16} />
        <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>Map Layers</span>
      </div>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {Object.entries(layers).map(([key, active]) => (
          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.875rem' }}>
            <input 
              type="checkbox" 
              checked={active} 
              onChange={() => toggleLayer(key)}
              style={{ cursor: 'pointer' }}
            />
            <span style={{ textTransform: 'capitalize' }}>
              {key.replace(/([A-Z])/g, ' $1').trim()}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
};

export default LayerControls;
