// Calls to the two OpenStreetMap services. Both are only used on an explicit user action.
import config from '../config.js';

export const MODES = { auto: 'by car', bicycle: 'by bike', pedestrian: 'on foot' };
export const LIMITS = { time: 60, distance: 100, straight: 2000 };

export async function geocode(query) {
  const url = `${config.geocodeUrl}?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Address search failed (HTTP ${res.status})`);
  const [hit] = await res.json();
  return hit ? { lat: Number(Number(hit.lat).toFixed(5)), lng: Number(Number(hit.lon).toFixed(5)), name: hit.display_name } : null;
}

/** Reachable area as an area object understood by core.inArea. */
export async function travelArea({ pin, mode, measure, amount }) {
  if (measure === 'straight') {
    return { kind: 'circle', center: pin, km: amount, label: `within ${amount} km in a straight line` };
  }
  const res = await fetch(config.valhallaUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locations: [{ lat: pin.lat, lon: pin.lng }],
      costing: mode,
      contours: [{ [measure]: amount }],
      polygons: true,
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.features?.length) throw new Error(body?.error || `Routing server said HTTP ${res.status}`);
  const unit = measure === 'time' ? 'min' : 'km';
  return { kind: 'polygon', geojson: body, label: `within ${amount} ${unit} ${MODES[mode]}` };
}
