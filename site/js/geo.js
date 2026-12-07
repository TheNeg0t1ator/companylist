// Calls to the OpenStreetMap services and Transitous. All are only used on an explicit user action.
import config from '../config.js';
import { reachCircles } from './core.js';

export const MODES = { auto: 'by car', bicycle: 'by bike', pedestrian: 'on foot' };
export const LIMITS = { time: 60, distance: 100, straight: 2000, transit: 90 };
// the choices in the public transport submenu and the MOTIS modes each one stands for
export const TRANSIT = {
  train: { label: 'Train', modes: ['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'SUBURBAN'] },
  tram: { label: 'Tram & metro', modes: ['TRAM', 'SUBWAY'] },
  bus: { label: 'Bus', modes: ['BUS', 'COACH'] },
};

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

/** Where you can get by public transport plus walking, leaving at `departure` (a Date). */
export async function transitArea({ pin, kinds, minutes, departure, walk }) {
  const query = new URLSearchParams({
    one: `${pin.lat},${pin.lng}`,
    time: departure.toISOString(),
    maxTravelTime: String(minutes),
    transitModes: kinds.flatMap((k) => TRANSIT[k].modes).join(','),
    maxPreTransitTime: String(walk * 60), // seconds on foot to the first stop
    useRoutedTransfers: 'true', // walk between stops along real streets; without it many changes are missed
  });
  // Transitous identifies browser apps by the Referer, so send the page address, not just the domain
  const res = await fetch(`${config.transitUrl}?${query}`, { referrerPolicy: 'no-referrer-when-downgrade' });
  const body = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(body?.all)) throw new Error(body?.error || `Public transport server said HTTP ${res.status}`);
  const used = kinds.map((k) => TRANSIT[k].label.toLowerCase()).join(', ');
  return {
    kind: 'circles',
    circles: reachCircles(pin, body.all, minutes, walk),
    stops: body.all.length,
    label: `within ${minutes} min by public transport (${used})`,
  };
}
