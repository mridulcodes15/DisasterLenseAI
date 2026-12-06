import React, { useRef, useState, useEffect, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Stars, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

// Generate a procedural Earth canvas texture for fallback (landmasses, ocean gradient, grid)
function createProceduralEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  // Ocean base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#0a192f');
  grad.addColorStop(0.5, '#0e2a47');
  grad.addColorStop(1, '#081220');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Grid lines (Latitude / Longitude)
  ctx.strokeStyle = 'rgba(100, 200, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Simplified Landmass contours (Eurasia, Africa, Americas, Australia, Antarctica)
  ctx.fillStyle = '#163e5c';
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 1.5;

  const drawLand = (coords: [number, number][]) => {
    ctx.beginPath();
    coords.forEach(([x, y], i) => {
      const px = (x / 360) * canvas.width;
      const py = ((90 - y) / 180) * canvas.height;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  // Asia / Europe / Himalayas
  drawLand([
    [0, 50], [30, 60], [60, 65], [100, 70], [140, 60],
    [150, 35], [120, 20], [100, 10], [80, 25], [70, 30],
    [50, 35], [30, 30], [0, 35], [-10, 50]
  ]);
  // Africa
  drawLand([
    [-15, 35], [30, 32], [50, 12], [40, -15], [30, -34],
    [18, -34], [10, 5], [-17, 15]
  ]);
  // North America
  drawLand([
    [-160, 65], [-120, 70], [-80, 50], [-75, 25], [-100, 20],
    [-120, 35], [-140, 58]
  ]);
  // South America
  drawLand([
    [-80, 10], [-35, -5], [-40, -22], [-65, -55], [-75, -45],
    [-80, -15]
  ]);
  // Australia
  drawLand([
    [114, -22], [130, -12], [150, -20], [152, -38], [130, -32],
    [115, -35]
  ]);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// Convert Lat/Lng to 3D Cartesian coordinates on sphere of radius R
function latLngToVector3(lat: number, lng: number, radius: number): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  const x = -(radius * Math.sin(phi) * Math.cos(theta));
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

interface GlobeProps {
  location?: { lat: number; lng: number; label: string };
}

const Globe: React.FC<GlobeProps> = ({ location }) => {
  const groupRef = useRef<THREE.Group>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  const fallbackTex = useMemo(() => createProceduralEarthTexture(), []);

  useEffect(() => {
    let isMounted = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg',
      (tex) => {
        if (isMounted) setTexture(tex);
      },
      undefined,
      () => {
        if (isMounted) setTexture(fallbackTex);
      }
    );
    return () => {
      isMounted = false;
    };
  }, [fallbackTex]);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.08;
    }
    if (beaconRef.current) {
      const s = 1 + Math.sin(Date.now() * 0.005) * 0.25;
      beaconRef.current.scale.set(s, s, s);
    }
  });

  const targetLat = location?.lat ?? 27.67;
  const targetLng = location?.lng ?? 85.31;
  const markerPos = useMemo(() => latLngToVector3(targetLat, targetLng, 2.02), [targetLat, targetLng]);

  return (
    <group ref={groupRef}>
      {/* Primary Earth Sphere */}
      <mesh>
        <sphereGeometry args={[2, 64, 64]} />
        <meshStandardMaterial
          map={texture || fallbackTex}
          roughness={0.65}
          metalness={0.1}
        />
      </mesh>

      {/* Atmosphere Glow Layer */}
      <mesh scale={[1.06, 1.06, 1.06]}>
        <sphereGeometry args={[2, 48, 48]} />
        <meshBasicMaterial
          color="#22d3ee"
          transparent
          opacity={0.15}
          side={THREE.BackSide}
        />
      </mesh>

      {/* Target Location Beacon Marker */}
      <group position={markerPos}>
        {/* Core Pin Dot */}
        <mesh>
          <sphereGeometry args={[0.04, 16, 16]} />
          <meshBasicMaterial color="#ef4444" />
        </mesh>
        {/* Pulsing Outer Ring */}
        <mesh ref={beaconRef}>
          <ringGeometry args={[0.05, 0.08, 32]} />
          <meshBasicMaterial color="#ef4444" transparent opacity={0.7} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
};

interface EarthIntroProps {
  onEnter: () => void;
  selectedLocation?: { lat: number; lng: number; label: string } | null;
}

const EarthIntro: React.FC<EarthIntroProps> = ({ onEnter, selectedLocation }) => {
  const locationLabel = selectedLocation?.label || 'Bagmati River Basin · Lalitpur, Nepal';

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', backgroundColor: '#070c14', overflow: 'hidden' }}>
      <Canvas camera={{ position: [0, 0, 5.2], fov: 45 }}>
        <ambientLight intensity={0.4} />
        <directionalLight position={[6, 4, 6]} intensity={2.2} />
        <directionalLight position={[-6, -2, -4]} intensity={0.5} color="#0284c7" />
        <Stars radius={120} depth={50} count={6000} factor={4} saturation={0} fade speed={0.8} />
        <Globe location={selectedLocation || undefined} />
        <OrbitControls
          enableZoom={true}
          minDistance={3.2}
          maxDistance={8}
          autoRotate={false}
          enablePan={false}
        />
      </Canvas>

      {/* Top Left Branding */}
      <div style={{ position: 'absolute', top: '2rem', left: '2rem', display: 'flex', alignItems: 'center', gap: '0.75rem', pointerEvents: 'none' }}>
        <div
          style={{
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            background: '#22c55e',
            boxShadow: '0 0 10px #22c55e',
          }}
        />
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', letterSpacing: '1px', textTransform: 'uppercase', fontWeight: 600 }}>
          Global Operational Context Active
        </span>
      </div>

      {/* Main Overlay Call to Action */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          textAlign: 'center',
          color: 'white',
          pointerEvents: 'none',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1.5rem',
          maxWidth: '600px',
          width: '90%',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '3.5rem',
              fontWeight: 800,
              marginBottom: '0.5rem',
              letterSpacing: '-1px',
              background: 'linear-gradient(135deg, #ffffff 0%, #94a3b8 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              textShadow: '0 4px 20px rgba(0,0,0,0.6)',
            }}
          >
            DisasterLense <span style={{ color: 'var(--accent)', WebkitTextFillColor: 'var(--accent)' }}>AI</span>
          </h1>
          <p style={{ fontSize: '1.125rem', color: '#94a3b8', letterSpacing: '0.5px', margin: 0 }}>
            Geospatial Disaster Intelligence & Emergency Command Centre
          </p>
        </div>

        {/* Selected AOI Context Badge */}
        <div
          style={{
            background: 'rgba(15, 23, 42, 0.85)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            borderRadius: '20px',
            padding: '0.5rem 1.25rem',
            fontSize: '0.8125rem',
            color: '#38bdf8',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            backdropFilter: 'blur(8px)',
          }}
        >
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ef4444' }} />
          <span>Active AOI: <strong>{locationLabel}</strong></span>
        </div>

        <button
          onClick={onEnter}
          style={{
            pointerEvents: 'auto',
            background: 'linear-gradient(135deg, #16888b 0%, #0d5456 100%)',
            color: 'white',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            padding: '0.875rem 2.5rem',
            fontSize: '1.0625rem',
            borderRadius: '6px',
            cursor: 'pointer',
            fontWeight: 700,
            transition: 'all 0.2s ease-in-out',
            boxShadow: '0 8px 24px rgba(22, 136, 139, 0.4)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
          onMouseOver={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px)';
            e.currentTarget.style.boxShadow = '0 12px 28px rgba(22, 136, 139, 0.6)';
          }}
          onMouseOut={(e) => {
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 8px 24px rgba(22, 136, 139, 0.4)';
          }}
        >
          Enter Command Centre →
        </button>
      </div>

      {/* Bottom Right Skip Button */}
      <div style={{ position: 'absolute', bottom: '2rem', right: '2rem' }}>
        <button
          onClick={onEnter}
          style={{
            background: 'rgba(15, 23, 42, 0.6)',
            border: '1px solid var(--border)',
            padding: '0.5rem 1rem',
            borderRadius: '4px',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            fontSize: '0.8125rem',
            transition: 'color 0.2s',
          }}
          onMouseOver={(e) => (e.currentTarget.style.color = '#ffffff')}
          onMouseOut={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
        >
          Skip intro
        </button>
      </div>
    </div>
  );
};

export default EarthIntro;

