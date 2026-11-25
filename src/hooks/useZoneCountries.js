/**
 * useZoneCountries — the countries an account's active zones are in, for address search
 * (a UAE company with a Cape Town zone searches the UAE first, then South Africa).
 *
 *   const countries = useZoneCountries(zones, [homeLat, homeLng]);
 *   // [{ code: 'za', lat, lng, zones: 2 }, …] most zones first; lat/lng = a zone centre there
 *
 * A zone stores a centre but no country, so each active zone's centre is looked up once:
 * Nominatim at country level, one request every 1.1 s as its usage policy asks, the zones
 * farthest from `home` (the account's location) first. Answers are kept in localStorage by
 * rounded position (a point doesn't change country), so later visits make no requests.
 * The list fills in as the answers come back.
 */
import { useEffect, useMemo, useReducer } from 'react';
import { distanceM, isZoneActive } from '../lib/zoneGeo';

const STORE_KEY = 'tr_zone_countries';
const GAP_MS = 1100;
const MAX_LOOKUPS = 50; // per page load; any others are looked up on a later visit

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const keyOf = (lat, lng) => `${lat.toFixed(3)},${lng.toFixed(3)}`;

let known = null; // 'lat,lng' → 'za' ('' = no country there, e.g. open sea)
const store = () => {
  if (!known) {
    try { known = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { known = {}; }
  }
  return known;
};

const queue = new Map(); // key → [lat, lng] waiting for a lookup
const listeners = new Set();
let busy = false, lastAt = 0, lookups = 0;

async function drain() {
  if (busy) return;
  busy = true;
  for (const [key, [lat, lng]] of queue) {
    if (lookups >= MAX_LOOKUPS) break;
    const wait = lastAt + GAP_MS - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastAt = Date.now(); lookups++;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10000); // a stuck request mustn't hold up the rest
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=3&lat=${lat}&lon=${lng}`, { signal: ctl.signal });
      if (r.ok) {
        const cc = String((await r.json())?.address?.country_code || '').toLowerCase();
        store()[key] = /^[a-z]{2}$/.test(cc) ? cc : '';
        try { localStorage.setItem(STORE_KEY, JSON.stringify(store())); } catch { /* kept for this page load */ }
      }
    } catch { /* offline: looked up again on the next visit */ }
    clearTimeout(timer);
    queue.delete(key);
    listeners.forEach(fn => fn());
  }
  busy = false;
}

export default function useZoneCountries(zones, home) {
  const [, rerender] = useReducer(n => n + 1, 0);
  const points = useMemo(() => (Array.isArray(zones) ? zones : [])
    .filter(isZoneActive)
    .map(z => [num(z.center_lat), num(z.center_lng)])
    .filter(([lat, lng]) => lat !== null && lng !== null)
    .map(([lat, lng]) => ({ key: keyOf(lat, lng), lat, lng })), [zones]);
  const [homeLat = null, homeLng = null] = (home || []).map(num);

  useEffect(() => {
    listeners.add(rerender);
    const todo = points.filter(p => !(p.key in store()) && !queue.has(p.key));
    if (homeLat !== null && homeLng !== null) {
      todo.sort((a, b) => distanceM(homeLat, homeLng, b.lat, b.lng) - distanceM(homeLat, homeLng, a.lat, a.lng));
    }
    todo.forEach(p => queue.set(p.key, [p.lat, p.lng]));
    if (todo.length) drain();
    return () => { listeners.delete(rerender); };
  }, [points, homeLat, homeLng]);

  const found = new Map();
  for (const p of points) {
    const code = store()[p.key];
    if (!code) continue;
    const c = found.get(code);
    if (c) c.zones++;
    else found.set(code, { code, lat: p.lat, lng: p.lng, zones: 1 });
  }
  return [...found.values()].sort((a, b) => b.zones - a.zones);
}
