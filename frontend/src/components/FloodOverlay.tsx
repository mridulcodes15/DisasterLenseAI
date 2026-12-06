import { useEffect } from 'react';
import { FloodExtent } from '../types';

interface FloodOverlayProps {
  map: google.maps.Map | null;
  floodExtent: FloodExtent | null;
  visible: boolean;
}

const FloodOverlay = ({ map, floodExtent, visible }: FloodOverlayProps) => {
  useEffect(() => {
    if (!map || !floodExtent || !window.google?.maps) return;

    const dataLayer = new window.google.maps.Data();
    dataLayer.addGeoJson(floodExtent as any);

    dataLayer.setStyle({
      fillColor: '#ef4444',
      fillOpacity: 0.35,
      strokeColor: '#ef4444',
      strokeWeight: 1,
      clickable: false,
    });

    if (visible) {
      dataLayer.setMap(map);
    } else {
      dataLayer.setMap(null);
    }

    return () => {
      dataLayer.setMap(null);
    };
  }, [map, floodExtent, visible]);

  return null;
};

export default FloodOverlay;
