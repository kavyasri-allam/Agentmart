// Map geometry for the nearby-landmarks map: which OpenStreetMap tiles to show and where each pin goes.
// Pure functions only, so they can be tested without a screen.
export const TILE = 256;
export const MIN_ZOOM = 10, MAX_ZOOM = 19; // OpenStreetMap tiles exist up to zoom 19

const earth = 156543.03392; // metres per pixel at zoom 0 on the equator
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export type MapView = {
  zoom: number;
  metersPerPixel: number;
  ringRadiusPx: number;
  tiles: { key: string; url: string; left: number; top: number }[];
  point: (latitude: number, longitude: number) => { x: number; y: number };
  // The reverse of point: which latitude and longitude lies under a pixel of the map.
  coords: (x: number, y: number) => { latitude: number; longitude: number };
};

// tile.openstreetmap.org refuses apps and browsers it does not know (HTTP 403 "Access blocked"), and CARTO's free tiles now need an API key (they return an "API KEY REQUIRED" picture), so the default is Esri's World Street Map.
// Set EXPO_PUBLIC_TILE_URL (with {z}, {x}, {y}) to use another provider, for example your own keyed or paid provider for production. Check any provider's terms before a public launch.
const template = (process.env.EXPO_PUBLIC_TILE_URL || '').trim() || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
export const tileCredit = 'Map tiles © Esri, HERE, Garmin, OpenStreetMap contributors';
export function tileUrl(zoom: number, x: number, y: number, from = template) { return from.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y)); }

// Google Maps look: Google's Map Tiles API (2D roadmap). Needs EXPO_PUBLIC_GOOGLE_MAPS_API_KEY with "Map Tiles API" enabled in Google Cloud.
// Restrict the key to your website addresses / Android app. Without a key the map keeps using the default provider above.
export const googleMapsKey = (process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '').trim();
export const googleCredit = 'Map data © Google';
let googleSession: Promise<string> | null = null;
// One session is shared by every tile; it stays valid for days, so it is created once per app start.
export function googleTileTemplate(): Promise<string> {
  if (!googleMapsKey) return Promise.reject(Error('No Google Maps key'));
  googleSession ||= fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(googleMapsKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mapType: 'roadmap', language: 'en-IN', region: 'IN' }),
  }).then(async response => {
    const data = await response.json().catch(() => ({})) as { session?: string };
    if (!response.ok || !data.session) throw Error(`Google Maps session failed (HTTP ${response.status})`);
    return `https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(data.session)}&key=${encodeURIComponent(googleMapsKey)}`;
  }).catch(error => { googleSession = null; throw error; });
  return googleSession;
}

// zoomBy: whole zoom steps away from the zoom that fits the ring. panX/panY: how far the map was dragged, in pixels at the final zoom.
export function mapView({ latitude, longitude, radius, width, height, zoomBy = 0, panX = 0, panY = 0, template: from }: { latitude: number; longitude: number; radius: number; width: number; height: number; zoomBy?: number; panX?: number; panY?: number; template?: string }): MapView {
  const metersZero = earth * Math.cos((latitude * Math.PI) / 180);
  // Largest zoom at which the whole radius circle still fits inside the map with a small margin.
  const room = Math.max(20, Math.min(width, height) / 2 - 14);
  const fit = clamp(Math.floor(Math.log2((room * metersZero) / radius)), MIN_ZOOM, 18), zoom = clamp(fit + zoomBy, MIN_ZOOM, MAX_ZOOM);
  const size = TILE * 2 ** zoom, count = 2 ** zoom;
  const world = (lat: number, lon: number) => {
    const sin = Math.sin((clamp(lat, -85, 85) * Math.PI) / 180);
    return { x: ((lon + 180) / 360) * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
  };
  const middle = world(latitude, longitude), left = middle.x - width / 2 + panX, top = middle.y - height / 2 + panY;
  const tiles: MapView['tiles'] = [];
  for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height - 1) / TILE); ty++) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width - 1) / TILE); tx++) {
      const wrapped = ((tx % count) + count) % count;
      tiles.push({ key: `${zoom}/${tx}/${ty}`, url: tileUrl(zoom, wrapped, ty, from), left: tx * TILE - left, top: ty * TILE - top });
    }
  }
  const metersPerPixel = metersZero / 2 ** zoom;
  return {
    zoom, metersPerPixel, ringRadiusPx: radius / metersPerPixel, tiles,
    point: (lat, lon) => { const p = world(lat, lon); return { x: p.x - left, y: p.y - top }; },
    coords: (x, y) => {
      const wx = x + left, wy = y + top;
      return { latitude: (Math.atan(Math.sinh(Math.PI * (1 - (2 * wy) / size))) * 180) / Math.PI, longitude: (wx / size) * 360 - 180 };
    },
  };
}

const groups: [string, string[]][] = [
  ['#dc2626', ['hospital', 'clinic', 'pharmacy']],
  ['#2563eb', ['school', 'kindergarten', 'college', 'university', 'library']],
  ['#0F766E', ['bus_station', 'bus_stop', 'railway_station', 'fuel']],
  ['#A9771F', ['marketplace', 'supermarket', 'mall', 'bank', 'x:shop', 'x:food']],
];

// One colour per kind of place, so a glance at the map shows what is where.
export function pinColor(category: string) {
  for (const [color, keys] of groups) if (keys.includes(category)) return color;
  return '#64748b';
}
