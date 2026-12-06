// Leaflet is bundled with the app (npm "leaflet"), loaded on first use.
let leafletPromise: Promise<any> | null = null;

export function loadLeaflet(): Promise<any> {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) {
    leafletPromise = Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([mod]) => {
      window.L = (mod as any).default ?? mod;
      return window.L;
    });
  }
  return leafletPromise;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text from data feeds before putting it in popup HTML. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'unknown time';
  const then = new Date(iso).getTime();
  if (!isFinite(then)) return 'unknown time';
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days} days ago`;
  return new Date(iso).toLocaleDateString();
}
