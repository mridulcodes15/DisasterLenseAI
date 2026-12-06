import React, { useEffect, useRef, useState } from 'react';
import LayerControls from './LayerControls';
import { api } from '../services/api';
import { useApi } from '../hooks/useApi';
import { RouteInfo } from '../types';
import { X } from 'lucide-react';

export interface Layers extends Record<string, boolean> {
  floodExtent: boolean;
  hospitals: boolean;
  bridges: boolean;
  destinations: boolean;
  roads: boolean;
  routes: boolean;
}

// ── Validation Helpers to Prevent Invalid Coordinates & Map Crashes ──
function isValidLatLng(lat: any, lng: any): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!isFinite(lat) || !isFinite(lng)) return false;
  if (isNaN(lat) || isNaN(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return true;
}

function sanitizeGeoJSON(geojson: any): any {
  if (!geojson || typeof geojson !== 'object') return null;
  if (geojson.type === 'FeatureCollection') {
    if (!Array.isArray(geojson.features)) return null;
    const validFeatures = geojson.features.filter((f: any) => {
      if (!f || !f.geometry || !Array.isArray(f.geometry.coordinates)) return false;
      return f.geometry.coordinates.length > 0;
    });
    return { ...geojson, features: validFeatures };
  }
  if (geojson.type === 'Feature') {
    if (!geojson.geometry || !Array.isArray(geojson.geometry.coordinates)) return null;
    if (geojson.geometry.coordinates.length === 0) return null;
    return geojson;
  }
  return geojson;
}

function sanitizeRouteCoords(coords: any[]): [number, number][] {
  if (!Array.isArray(coords)) return [];
  const validPoints: [number, number][] = [];
  for (const c of coords) {
    if (Array.isArray(c) && c.length >= 2) {
      const lng = Number(c[0]);
      const lat = Number(c[1]);
      if (isValidLatLng(lat, lng)) {
        validPoints.push([lat, lng]);
      }
    }
  }
  return validPoints;
}

interface MapViewProps {
  selectedLocation?: { lat: number; lng: number; label: string } | null;
  highlightedRoute?: RouteInfo | null;
}

const MapView: React.FC<MapViewProps> = ({ selectedLocation, highlightedRoute }) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const gmapInstance = useRef<google.maps.Map | null>(null);
  const leafletInstance = useRef<any>(null);
  const gmapDataLayerRef = useRef<google.maps.Data | null>(null);
  const gmapMarkersRef = useRef<google.maps.Marker[]>([]);
  const gmapPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const gmapRoadsLayerRef = useRef<google.maps.Data | null>(null);
  const searchMarkerRef = useRef<any>(null);
  // Fit to the flood extent once per map instance, not on every layer toggle,
  // so toggling layers or picking a route doesn't yank the view back.
  const hasFitBoundsRef = useRef<boolean>(false);

  const leafletLayerGroupRef = useRef<any>(null);

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const [useGoogleMaps, setUseGoogleMaps] = useState<boolean>(!!apiKey && apiKey !== 'YOUR_KEY_HERE');
  const [mapReady, setMapReady] = useState<boolean>(false);
  const [selectedFeature, setSelectedFeature] = useState<{
    title: string;
    type: string;
    details: Record<string, any>;
  } | null>(null);

  const [layers, setLayers] = useState<Layers>({
    floodExtent: true,
    hospitals: true,
    bridges: true,
    destinations: true,
    roads: false,
    routes: true,
  });

  const { data: floodExtent } = useApi(api.getFloodExtent);
  const { data: routesData } = useApi(api.getRoutes);
  const { data: hospitalsData } = useApi(() => api.getLayer('hospitals'));
  const { data: bridgesData } = useApi(() => api.getLayer('bridges'));
  const { data: destinationsData } = useApi(() => api.getLayer('destinations'));

  // Roads is a large layer (~430 KB) and off by default: fetch it the first
  // time the user turns it on.
  const [roadsData, setRoadsData] = useState<any>(null);
  const roadsRequestedRef = useRef(false);
  useEffect(() => {
    if (!layers.roads || roadsRequestedRef.current) return;
    roadsRequestedRef.current = true;
    api
      .getLayer('roads')
      .then(setRoadsData)
      .catch((err) => {
        console.warn('Roads layer failed to load:', err);
        roadsRequestedRef.current = false;
      });
  }, [layers.roads]);

  const toggleLayer = (key: string) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key as keyof Layers] }));
  };

  // Center coordinates (Lalitpur, Nepal event center)
  const defaultCenter = { lat: 27.67, lng: 85.31 };

  // ── 1. Google Maps Initialization ──────────────────────────────────────────
  useEffect(() => {
    if (!apiKey || apiKey === 'YOUR_KEY_HERE') {
      setUseGoogleMaps(false);
      return;
    }

    // Set up auth failure listener to fallback to Leaflet gracefully
    window.gm_authFailure = () => {
      console.warn('Google Maps authentication failed. Switching to Leaflet fallback.');
      setUseGoogleMaps(false);
    };

    const initGMap = () => {
      if (!mapRef.current || gmapInstance.current) return;
      if (!window.google?.maps) {
        setUseGoogleMaps(false);
        return;
      }
      try {
        const map = new window.google.maps.Map(mapRef.current, {
          center: defaultCenter,
          zoom: 13,
          mapTypeId: 'satellite',
          disableDefaultUI: false,
          zoomControl: true,
          mapTypeControl: true,
          mapTypeControlOptions: { position: window.google.maps.ControlPosition.TOP_RIGHT },
          scaleControl: true,
          streetViewControl: false,
          fullscreenControl: true,
        });
        gmapInstance.current = map;
        setMapReady(true);
      } catch (err) {
        console.warn('Google Maps init failed, using Leaflet fallback:', err);
        setUseGoogleMaps(false);
      }
    };

    if (window.google?.maps) {
      initGMap();
      return;
    }

    const existing = document.querySelector('script[src*="maps.googleapis.com"]');
    if (existing) {
      existing.addEventListener('load', initGMap);
      return;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=geometry`;
    script.async = true;
    script.defer = true;
    script.onload = initGMap;
    script.onerror = () => {
      console.warn('Google Maps script failed to load. Falling back to Leaflet.');
      setUseGoogleMaps(false);
    };
    document.head.appendChild(script);
  }, [apiKey]);

  // ── 2. Leaflet Fallback Initialization (when Google Maps API key missing/fails) ────
  useEffect(() => {
    if (useGoogleMaps) return;

    let timerId: any = null;
    let isCancelled = false;

    const initLeaflet = () => {
      if (isCancelled) return;
      if (!mapRef.current) {
        timerId = setTimeout(initLeaflet, 100);
        return;
      }
      if (leafletInstance.current) return;

      const L = window.L;
      if (!L) {
        timerId = setTimeout(initLeaflet, 100);
        return;
      }

      try {
        // Clear any existing Leaflet ID attached to the container element
        if (mapRef.current) {
          (mapRef.current as any)._leaflet_id = null;
          mapRef.current.innerHTML = '';
        }

        const map = L.map(mapRef.current, {
          center: [defaultCenter.lat, defaultCenter.lng],
          zoom: 13,
          zoomControl: false,
        });
        // Top-left is taken by the Map Layers panel
        L.control.zoom({ position: 'bottomright' }).addTo(map);

        // Use reliable OpenStreetMap tiles (NO CARTO API key required)
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }).addTo(map);

        leafletInstance.current = map;
        leafletLayerGroupRef.current = L.layerGroup().addTo(map);
        setMapReady(true);
      } catch (err) {
        console.warn('Leaflet init error:', err);
      }
    };

    const loadLeafletAssets = () => {
      // Leaflet is bundled (npm "leaflet") rather than fetched from a CDN at
      // runtime, so the fallback map works on slow or filtered networks.
      if (window.L) {
        initLeaflet();
        return;
      }
      Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
        .then(([mod]) => {
          window.L = (mod as any).default ?? mod;
          initLeaflet();
        })
        .catch((err) => console.warn('Leaflet failed to load:', err));
    };

    loadLeafletAssets();

    return () => {
      isCancelled = true;
      if (timerId) clearTimeout(timerId);

      // Clean up layer group safely before destroying the map instance
      if (leafletLayerGroupRef.current) {
        try {
          leafletLayerGroupRef.current.clearLayers();
        } catch (e) {}
        leafletLayerGroupRef.current = null;
      }

      if (leafletInstance.current) {
        try {
          leafletInstance.current.off();
          leafletInstance.current.remove();
        } catch (e) {}
        leafletInstance.current = null;
      }

      if (mapRef.current) {
        (mapRef.current as any)._leaflet_id = null;
        mapRef.current.innerHTML = '';
      }
      hasFitBoundsRef.current = false;
      setMapReady(false);
    };
  }, [useGoogleMaps]);

  // ── 3. Handle External Search Location Panning ─────────────────────────────
  useEffect(() => {
    if (!selectedLocation || !mapReady) return;
    const { lat, lng, label } = selectedLocation;
    if (!isValidLatLng(lat, lng)) {
      console.warn('Invalid search location coordinates:', selectedLocation);
      return;
    }
    if (useGoogleMaps && gmapInstance.current && window.google?.maps) {
      gmapInstance.current.panTo({ lat, lng });
      gmapInstance.current.setZoom(14);
      if (searchMarkerRef.current?.setMap) searchMarkerRef.current.setMap(null);
      searchMarkerRef.current = new window.google.maps.Marker({
        position: { lat, lng },
        map: gmapInstance.current,
        title: label,
        animation: window.google.maps.Animation.DROP,
      });
    } else if (leafletInstance.current && window.L) {
      leafletInstance.current.setView([lat, lng], 14);
      if (searchMarkerRef.current?.remove) searchMarkerRef.current.remove();
      searchMarkerRef.current = window.L.marker([lat, lng])
        .addTo(leafletInstance.current)
        .bindPopup(label)
        .openPopup();
    }
  }, [selectedLocation, mapReady, useGoogleMaps]);

  // ── 4. Render Google Maps Layers ───────────────────────────────────────────
  useEffect(() => {
    if (!useGoogleMaps || !mapReady || !gmapInstance.current || !window.google?.maps) return;
    const map = gmapInstance.current;
    const gmaps = window.google.maps;

    // Clear previous
    if (gmapDataLayerRef.current) {
      gmapDataLayerRef.current.setMap(null);
      gmapDataLayerRef.current = null;
    }
    gmapMarkersRef.current.forEach((m) => m.setMap(null));
    gmapMarkersRef.current = [];
    gmapPolylinesRef.current.forEach((p) => p.setMap(null));
    gmapPolylinesRef.current = [];
    if (gmapRoadsLayerRef.current) {
      gmapRoadsLayerRef.current.setMap(null);
      gmapRoadsLayerRef.current = null;
    }

    // Road network (drawn first so everything else sits on top)
    const sanitizedRoadsGmap = sanitizeGeoJSON(roadsData);
    if (layers.roads && sanitizedRoadsGmap) {
      try {
        const roadsLayer = new gmaps.Data();
        roadsLayer.addGeoJson(sanitizedRoadsGmap as any);
        roadsLayer.setStyle({ strokeColor: '#facc15', strokeOpacity: 0.7, strokeWeight: 1.5, clickable: false });
        roadsLayer.setMap(map);
        gmapRoadsLayerRef.current = roadsLayer;
      } catch (e) {
        console.warn('Failed to render roads on Google Maps:', e);
      }
    }

    // Flood Extent GeoJSON
    const sanitizedFloodGmap = sanitizeGeoJSON(floodExtent);
    if (layers.floodExtent && sanitizedFloodGmap) {
      const dataLayer = new gmaps.Data();
      try {
        dataLayer.addGeoJson(sanitizedFloodGmap as any);
        dataLayer.setStyle({
          fillColor: '#ef4444',
          fillOpacity: 0.35,
          strokeColor: '#dc2626',
          strokeWeight: 2,
          clickable: true,
        });
        dataLayer.addListener('click', () => {
          setSelectedFeature({
            title: 'Candidate Flood Extent Polygon',
            type: 'Flood Zone',
            details: {
              Source: 'Sentinel-1 SAR Change Detection',
              Observation: '27 Sep 2024',
              Area: 'Mapped polygon segment',
              Verification: 'Candidate geometry (Unverified)',
            },
          });
        });
        dataLayer.setMap(map);
        gmapDataLayerRef.current = dataLayer;

        // Auto fit Google Maps bounds to flood extent
        const bounds = new (gmaps as any).LatLngBounds();
        (dataLayer as any).forEach((feature: any) => {
          feature.getGeometry()?.forEachLatLng((latLng: any) => bounds.extend(latLng));
        });
        if (!bounds.isEmpty() && !hasFitBoundsRef.current) {
          (map as any).fitBounds(bounds);
          hasFitBoundsRef.current = true;
        }
      } catch (e) {
        console.warn('Failed to render flood extent on Google Maps:', e);
      }
    }

    // Hospitals
    if (layers.hospitals && hospitalsData?.features) {
      for (const feature of hospitalsData.features) {
        const geom = feature.geometry;
        if (!geom) continue;
        let lat: number, lng: number;
        if (geom.type === 'Point') {
          [lng, lat] = geom.coordinates;
        } else {
          const coords = geom.coordinates[0] as number[][];
          lat = coords.reduce((s, c) => s + c[1], 0) / coords.length;
          lng = coords.reduce((s, c) => s + c[0], 0) / coords.length;
        }
        const name = feature.properties?.name || 'Hospital / Clinic';
        const marker = new gmaps.Marker({
          position: { lat, lng },
          map,
          title: name,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            fillColor: '#3b82f6',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            scale: 7,
          },
        });
        marker.addListener('click', () => {
          setSelectedFeature({
            title: name,
            type: 'Medical Facility',
            details: {
              Category: feature.properties?.amenity || 'Hospital',
              Coordinates: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              Source: 'OpenStreetMap',
            },
          });
        });
        gmapMarkersRef.current.push(marker);
      }
    }

    // Bridges
    if (layers.bridges && bridgesData?.features) {
      for (const feature of bridgesData.features) {
        const geom = feature.geometry;
        if (!geom) continue;
        let lat: number, lng: number;
        if (geom.type === 'Point') [lng, lat] = geom.coordinates;
        else if (geom.type === 'LineString') [lng, lat] = geom.coordinates[Math.floor(geom.coordinates.length / 2)];
        else continue;

        const name = feature.properties?.name || 'Bridge Crossing';
        const marker = new gmaps.Marker({
          position: { lat, lng },
          map,
          title: name,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            fillColor: '#f97316',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            scale: 6,
          },
        });
        marker.addListener('click', () => {
          setSelectedFeature({
            title: name,
            type: 'Bridge Crossing',
            details: {
              Bridge: feature.properties?.bridge || 'Yes',
              Coordinates: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              Source: 'OpenStreetMap',
            },
          });
        });
        gmapMarkersRef.current.push(marker);
      }
    }

    // Destinations / Shelters
    if (layers.destinations && destinationsData?.features) {
      for (const feature of destinationsData.features) {
        const geom = feature.geometry;
        if (!geom || geom.type !== 'Point') continue;
        const [lng, lat] = geom.coordinates;
        const name = feature.properties?.name || feature.properties?.display_label || 'Evacuation Centre';
        const marker = new gmaps.Marker({
          position: { lat, lng },
          map,
          title: name,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            fillColor: '#22c55e',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
            scale: 8,
          },
        });
        marker.addListener('click', () => {
          setSelectedFeature({
            title: name,
            type: 'Evacuation Shelter / Destination',
            details: {
              Classification: feature.properties?.historical_classification || 'Shelter',
              Status: feature.properties?.verification_status || 'NOT VERIFIED',
              Coordinates: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
            },
          });
        });
        gmapMarkersRef.current.push(marker);
      }
    }

    // Routes
    if (layers.routes && routesData?.routes) {
      for (const route of routesData.routes) {
        if (!route.geometry?.coordinates) continue;
        const validCoords = sanitizeRouteCoords(route.geometry.coordinates);
        if (validCoords.length < 2) continue;
        const path = validCoords.map(([lat, lng]) => ({ lat, lng }));
        const isAffected = route.affected_segments > 0;
        const isHighlighted = highlightedRoute && highlightedRoute.route_id === route.route_id;

        const polyline = new gmaps.Polyline({
          path,
          geodesic: true,
          strokeColor: isHighlighted ? '#ec4899' : isAffected ? '#f97316' : '#22c55e',
          strokeOpacity: isHighlighted ? 1.0 : 0.85,
          strokeWeight: isHighlighted ? 6 : isAffected ? 5 : 4,
          map,
        });
        polyline.addListener('click', () => {
          setSelectedFeature({
            title: route.destination_name || 'Evacuation Route',
            type: 'Access Route',
            details: {
              Distance: `${route.distance_km.toFixed(1)} km`,
              'Risk Score': `${Math.round(route.risk_score)} / 100`,
              'Flood Cut Segments': route.affected_segments,
              Warnings: route.warnings.join('; ') || 'None',
            },
          });
        });
        gmapPolylinesRef.current.push(polyline);
      }
    }
  }, [useGoogleMaps, mapReady, layers, floodExtent, hospitalsData, bridgesData, destinationsData, routesData, roadsData, highlightedRoute]);

  // ── 5. Render Leaflet Layers (Fallback) ────────────────────────────────────
  useEffect(() => {
    if (useGoogleMaps || !mapReady || !leafletInstance.current) return;
    const L = window.L;
    if (!L || !leafletLayerGroupRef.current) return;

    const map = leafletInstance.current;
    if (!map._container) return;

    const group = leafletLayerGroupRef.current;
    try {
      group.clearLayers();
    } catch (e) {
      console.warn('Safe clearLayers caught:', e);
    }

    // Road network (drawn first so everything else sits on top)
    const sanitizedRoadsLeaflet = sanitizeGeoJSON(roadsData);
    if (layers.roads && sanitizedRoadsLeaflet) {
      try {
        group.addLayer(
          L.geoJSON(sanitizedRoadsLeaflet as any, {
            style: { color: '#facc15', weight: 1.5, opacity: 0.7 },
            interactive: false,
          })
        );
      } catch (e) {
        console.warn('Failed rendering Leaflet roads:', e);
      }
    }

    // Flood Extent GeoJSON
    const sanitizedFloodLeaflet = sanitizeGeoJSON(floodExtent);
    if (layers.floodExtent && sanitizedFloodLeaflet) {
      try {
        const floodLayer = L.geoJSON(sanitizedFloodLeaflet as any, {
          style: {
            color: '#dc2626',
            weight: 2,
            fillColor: '#ef4444',
            fillOpacity: 0.35,
          },
          onEachFeature: (_feature: any, layer: any) => {
            layer.on('click', () => {
              setSelectedFeature({
                title: 'Candidate Flood Extent Polygon',
                type: 'Flood Zone',
                details: {
                  Source: 'Sentinel-1 SAR Change Detection',
                  Observation: '27 Sep 2024',
                  Verification: 'Candidate geometry (Unverified)',
                },
              });
            });
          },
        });
        group.addLayer(floodLayer);

        // Auto-fit Leaflet bounds to flood extent
        try {
          const bounds = floodLayer.getBounds();
          if (bounds.isValid() && !hasFitBoundsRef.current) {
            map.fitBounds(bounds, { padding: [25, 25] });
            hasFitBoundsRef.current = true;
          }
        } catch (e) {}
      } catch (e) {
        console.warn('Failed rendering Leaflet flood extent:', e);
      }
    }

    // Hospitals
    if (layers.hospitals && hospitalsData?.features) {
      for (const feature of hospitalsData.features) {
        const geom = feature.geometry;
        if (!geom) continue;
        let lat: number, lng: number;
        if (geom.type === 'Point') [lng, lat] = geom.coordinates;
        else {
          const coords = geom.coordinates[0] as number[][];
          lat = coords.reduce((s, c) => s + c[1], 0) / coords.length;
          lng = coords.reduce((s, c) => s + c[0], 0) / coords.length;
        }
        if (!isValidLatLng(lat, lng)) continue;
        const name = feature.properties?.name || 'Hospital';
        const marker = L.circleMarker([lat, lng], {
          radius: 7,
          fillColor: '#3b82f6',
          color: '#ffffff',
          weight: 2,
          fillOpacity: 1,
        });
        marker.on('click', () => {
          setSelectedFeature({
            title: name,
            type: 'Medical Facility',
            details: {
              Category: feature.properties?.amenity || 'Hospital',
              Coordinates: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              Source: 'OpenStreetMap',
            },
          });
        });
        group.addLayer(marker);
      }
    }

    // Bridges
    if (layers.bridges && bridgesData?.features) {
      for (const feature of bridgesData.features) {
        const geom = feature.geometry;
        if (!geom) continue;
        let lat: number, lng: number;
        if (geom.type === 'Point') [lng, lat] = geom.coordinates;
        else if (geom.type === 'LineString') [lng, lat] = geom.coordinates[Math.floor(geom.coordinates.length / 2)];
        else continue;

        if (!isValidLatLng(lat, lng)) continue;
        const name = feature.properties?.name || 'Bridge';
        const marker = L.circleMarker([lat, lng], {
          radius: 6,
          fillColor: '#f97316',
          color: '#ffffff',
          weight: 2,
          fillOpacity: 1,
        });
        marker.on('click', () => {
          setSelectedFeature({
            title: name,
            type: 'Bridge Crossing',
            details: {
              Coordinates: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              Source: 'OpenStreetMap',
            },
          });
        });
        group.addLayer(marker);
      }
    }

    // Destinations / Shelters
    if (layers.destinations && destinationsData?.features) {
      for (const feature of destinationsData.features) {
        const geom = feature.geometry;
        if (!geom || geom.type !== 'Point') continue;
        const [lng, lat] = geom.coordinates;
        if (!isValidLatLng(lat, lng)) continue;
        const name = feature.properties?.name || feature.properties?.display_label || 'Destination';
        const marker = L.circleMarker([lat, lng], {
          radius: 8,
          fillColor: '#22c55e',
          color: '#ffffff',
          weight: 2,
          fillOpacity: 1,
        });
        marker.on('click', () => {
          setSelectedFeature({
            title: name,
            type: 'Evacuation Shelter / Destination',
            details: {
              Classification: feature.properties?.historical_classification || 'Shelter',
              Status: feature.properties?.verification_status || 'NOT VERIFIED',
              Coordinates: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
            },
          });
        });
        group.addLayer(marker);
      }
    }

    // Routes
    if (layers.routes && routesData?.routes) {
      for (const route of routesData.routes) {
        if (!route.geometry?.coordinates) continue;
        const latlngs = sanitizeRouteCoords(route.geometry.coordinates);
        if (latlngs.length < 2) continue;
        const isAffected = route.affected_segments > 0;
        const isHighlighted = highlightedRoute && highlightedRoute.route_id === route.route_id;

        const polyline = L.polyline(latlngs, {
          color: isHighlighted ? '#ec4899' : isAffected ? '#f97316' : '#22c55e',
          weight: isHighlighted ? 6 : isAffected ? 5 : 4,
          opacity: 0.85,
        });
        polyline.on('click', () => {
          setSelectedFeature({
            title: route.destination_name || 'Evacuation Route',
            type: 'Access Route',
            details: {
              Distance: `${route.distance_km.toFixed(1)} km`,
              'Risk Score': `${Math.round(route.risk_score)} / 100`,
              'Flood Cut Segments': route.affected_segments,
              Warnings: route.warnings.join('; ') || 'None',
            },
          });
        });
        group.addLayer(polyline);
      }
    }
  }, [useGoogleMaps, mapReady, layers, floodExtent, hospitalsData, bridgesData, destinationsData, routesData, roadsData, highlightedRoute]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      {/* Floating Layer Controls */}
      <LayerControls layers={layers} toggleLayer={toggleLayer} />

      {/* Map Container */}
      <div ref={mapRef} style={{ width: '100%', height: '100%', background: '#0a1017' }} />

      {/* Selected Feature Inspection Inspector Overlay */}
      {selectedFeature && (
        <div
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            padding: '1rem',
            width: '280px',
            zIndex: 20,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
            <div>
              <span style={{ fontSize: '0.6875rem', color: 'var(--accent)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px' }}>
                {selectedFeature.type}
              </span>
              <h3 style={{ fontSize: '0.9375rem', margin: 0, color: 'var(--text-primary)', fontWeight: 700 }}>
                {selectedFeature.title}
              </h3>
            </div>
            <button
              onClick={() => setSelectedFeature(null)}
              style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', fontSize: '0.75rem', marginTop: '0.75rem', background: 'var(--bg-primary)', padding: '0.625rem', borderRadius: '4px' }}>
            {Object.entries(selectedFeature.details).map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>{k}:</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600, textAlign: 'right' }}>{String(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Floating Legend */}
      <div
        style={{
          position: 'absolute',
          bottom: '1.5rem',
          left: '0.75rem',
          background: 'rgba(15, 25, 35, 0.94)',
          border: '1px solid var(--border)',
          borderRadius: '6px',
          padding: '0.625rem 0.75rem',
          fontSize: '0.6875rem',
          zIndex: 10,
          backdropFilter: 'blur(4px)',
        }}
      >
        <div
          style={{
            fontWeight: 700,
            marginBottom: '0.375rem',
            fontSize: '0.625rem',
            textTransform: 'uppercase',
            letterSpacing: '0.5px',
            color: 'var(--text-secondary)',
          }}
        >
          Operational Legend
        </div>
        {[
          { color: 'rgba(239, 68, 68, 0.35)', border: '#ef4444', label: 'Flood Extent (Candidate)', shape: 'rect' },
          { color: '#3b82f6', label: 'Hospital / Clinic', shape: 'circle' },
          { color: '#f97316', label: 'Bridge Crossing', shape: 'circle' },
          { color: '#22c55e', label: 'Evacuation Shelter', shape: 'circle' },
          { color: '#22c55e', label: 'Clear Route', shape: 'line' },
          { color: '#f97316', label: 'At-Risk Route', shape: 'line' },
          { color: '#ec4899', label: 'Selected Route', shape: 'line' },
          ...(layers.roads ? [{ color: '#facc15', label: 'Road Network', shape: 'line' }] : []),
        ].map((item, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginTop: '0.25rem' }}>
            {item.shape === 'rect' ? (
              <div
                style={{
                  width: '14px',
                  height: '10px',
                  background: item.color,
                  border: `1px solid ${item.border || item.color}`,
                  borderRadius: '2px',
                }}
              />
            ) : item.shape === 'circle' ? (
              <div
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: item.color,
                  border: '1px solid rgba(255,255,255,0.6)',
                }}
              />
            ) : (
              <div style={{ width: '14px', height: '3px', background: item.color, borderRadius: '1px' }} />
            )}
            <span style={{ color: 'var(--text-secondary)' }}>{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default MapView;

