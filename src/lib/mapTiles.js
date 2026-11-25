/**
 * Map tiles for the dashboard maps that switch style: Live map, Dispatch, the Dashboard map card, the Assign window,
 * Zones and MapView (Drivers, Order detail) (Nov 24 2026, docs/carto-basemap-key-2026-11-24/PLAN.md).
 * Light is the default until the person picks a style (owner, Nov 24 2026); a build without the key starts on Street.
 *
 *   street     OpenStreetMap's own server, one host as its tile policy asks (no a/b/c)
 *   light      CARTO Positron     } since 25 Sep 2026 CARTO serves raster tiles only with a key: VITE_CARTO_KEY,
 *   dark       CARTO Dark Matter  } read at build time. A build without it leaves Light and Dark out of every menu
 *   satellite  Esri World Imagery     and opens a saved light/dark choice as Street.
 *
 * CARTO answers a missing, wrong or blocked key with a normal 200 picture saying "API KEY REQUIRED", the same picture for
 * every tile, so a map cannot tell from tile errors. When a map first shows Light or Dark, this tab fetches two different
 * world tiles (CARTO allows cross-site reads). An error status, or the same bytes twice, means CARTO is not serving our
 * key: every map then shows Street instead, and Light and Dark leave the menus until the tab is closed. A network failure
 * decides nothing (the map's own "could not load" notice covers that).
 */
import { useEffect, useState } from 'react';

const CARTO_KEY = String(import.meta.env.VITE_CARTO_KEY || '').trim();

export const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';
export const CARTO_ATTR = `${OSM_ATTR} &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>`;
export const ESRI_ATTR = '&copy; <a href="https://www.esri.com" target="_blank" rel="noopener noreferrer">Esri</a>';

/** OpenStreetMap's tile address, exactly as its tile policy asks */
export const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const cartoUrl = (name) => `https://basemaps.cartocdn.com/rastertiles/${name}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_KEY)}`;

// Every style carries `subdomains`, even without {s} in its address: Leaflet reads it for each tile and fails on undefined
const ALL_TILES = {
  street: { url: OSM_URL, attribution: OSM_ATTR, subdomains: 'abc', maxNativeZoom: 19 },
  light: { url: cartoUrl('light_all'), attribution: CARTO_ATTR, subdomains: 'abcd', maxNativeZoom: 19 },
  dark: { url: cartoUrl('dark_all'), attribution: CARTO_ATTR, subdomains: 'abcd', maxNativeZoom: 19 },
  satellite: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attribution: ESRI_ATTR, subdomains: 'abc', maxNativeZoom: 19 },
};

export const CARTO_STYLES = ['light', 'dark'];
export const isCartoStyle = (s) => CARTO_STYLES.includes(s);

/** The styles this build can show, in menu order */
export const TILES = Object.fromEntries(Object.entries(ALL_TILES).filter(([s]) => CARTO_KEY || !isCartoStyle(s)));
export const MAP_STYLES = ['street', 'light', 'dark', 'satellite'].filter(s => TILES[s]);

/** What a map shows until the person picks a style: Light (owner, Nov 24 2026), Street in a build without the key */
export const DEFAULT_STYLE = TILES.light ? 'light' : 'street';

/** A saved style this build can show, else the default */
export const knownStyle = (s) => (TILES[s] ? s : DEFAULT_STYLE);

/* ── Is CARTO serving our key? Checked once per tab ── */
const CHECK_STORE = 'carto_tiles_check';
let cartoState = 'unknown'; // 'ok' | 'bad' | 'unknown'
try { const v = sessionStorage.getItem(CHECK_STORE); if (v === 'ok' || v === 'bad') cartoState = v; } catch { /* storage blocked */ }
let checking = false;
const listeners = new Set();

function settle(v) {
  cartoState = v;
  try { sessionStorage.setItem(CHECK_STORE, v); } catch { /* storage blocked */ }
  listeners.forEach(fn => fn(v));
}

function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return false;
  return true;
}

function checkCarto() {
  if (!CARTO_KEY || cartoState !== 'unknown' || checking || typeof fetch !== 'function') return;
  checking = true;
  // Zoom 1: the west and the east half of the world, never the same picture on a working key
  const tile = (x) => fetch(TILES.light.url.replace('{z}', '1').replace('{x}', String(x)).replace('{y}', '0').replace('{r}', ''), { cache: 'no-store' });
  Promise.all([tile(0), tile(1)])
    .then(async ([a, b]) => {
      if (!a.ok || !b.ok) { settle('bad'); return; }
      const [ba, bb] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
      settle(sameBytes(ba, bb) ? 'bad' : 'ok');
    })
    .catch(() => { /* offline or blocked: decide nothing */ })
    .finally(() => { checking = false; });
}

/**
 * The style a map should draw for the person's choice, and the styles its menu should offer.
 * Light and Dark fall back to Street when this build has no key or CARTO is not serving it.
 */
export function useMapTiles(chosen) {
  const want = knownStyle(chosen);
  const [state, setState] = useState(cartoState);
  useEffect(() => {
    listeners.add(setState);
    setState(cartoState);
    return () => { listeners.delete(setState); };
  }, []);
  useEffect(() => { if (isCartoStyle(want)) checkCarto(); }, [want]);
  const cartoOk = state !== 'bad';
  return {
    style: cartoOk || !isCartoStyle(want) ? want : 'street',
    styles: cartoOk ? MAP_STYLES : MAP_STYLES.filter(s => !isCartoStyle(s)),
  };
}
