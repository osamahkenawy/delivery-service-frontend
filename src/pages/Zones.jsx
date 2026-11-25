import { useState, useEffect, useMemo, useRef, useCallback, useContext } from 'react';
import {
  Plus, MapPin, EditPencil, Trash, Refresh,
  Search, Xmark, NavArrowLeft,
  DollarCircle, Truck, Undo, Check, OpenNewWindow,
  Globe, ShieldCheck, BoxIso, Map as MapIcon,
  HalfMoon, SunLight, PlanetSat, DesignNib, NavArrowDown,
} from 'iconoir-react';
import {
  MapContainer, TileLayer, Circle, Polygon, Marker, Popup, ZoomControl, useMap, useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
// leaflet-draw patches the global L (set by leaflet's UMD build) — must load after leaflet
import 'leaflet-draw';
import { MARKER_ICONS } from '../components/LocationPicker';
import api from '../lib/api';
import Toast, { useToast } from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import MoveZoneDialog, { moveToastText } from '../components/drivers/MoveZoneDialog';
import ZoneDriversDialog from '../components/drivers/ZoneDriversDialog';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import './CRMPages.css';
import './Zones.css';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { DEFAULT_STYLE, TILES, useMapTiles } from '../lib/mapTiles';
import {
  getRegions, getCountryCenter, regionLabelFor, regionDisplayName,
  matchRegion, placeCountry, sameCountry, regionFits, countryDisplayName,
} from '../lib/regions';

// EMIRATES removed: the list view uses getRegions(tenant.country), the form the zone's own country (lib/regions.js)
const ZONE_COLORS = ['#3b82f6','#f97316','#22c55e','#8b5cf6','#ec4899','#14b8a6','#f43f5e','#eab308'];

/* ── Map styles: the tiles come from lib/mapTiles.js (Light and Dark only with CARTO's key) ──── */
const STYLE_LOOK = {
  street:    { label: 'Street',    Icon: MapIcon },
  satellite: { label: 'Satellite', Icon: PlanetSat },
  light:     { label: 'Light',     Icon: SunLight  },
  dark:      { label: 'Dark',      Icon: HalfMoon  },
};
const STYLE_MENU_ORDER = ['street', 'satellite', 'light', 'dark'];

/* The map's tiles in the chosen style, or Street when that style cannot show */
function ZoneTiles({ value }) {
  const { style } = useMapTiles(value);
  const tile = TILES[style];
  return <TileLayer key={style} url={tile.url} attribution={tile.attribution} subdomains={tile.subdomains} maxNativeZoom={tile.maxNativeZoom} maxZoom={19} />;
}

/* Map style button (bottom corner of each map): one button that opens the four styles,
   so it never covers the search box or the zoom buttons */
function MapStyleMenu({ value, onChange }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const { style: shown, styles } = useMapTiles(value);
  const Current = STYLE_LOOK[shown]?.Icon || MapIcon;
  return (
    <div className="zm-style" ref={ref} onClick={e => e.stopPropagation()}>
      {open && (
        <div className="zm-style-menu" role="menu">
          {STYLE_MENU_ORDER.filter(key => styles.includes(key)).map((key) => { const p = STYLE_LOOK[key]; return (
            <button key={key} type="button" role="menuitemradio" aria-checked={shown === key}
              className={shown === key ? 'active' : ''} onClick={() => { onChange(key); setOpen(false); }}>
              <p.Icon width={15} height={15} />
              <span>{p.label}</span>
              {shown === key && <Check width={14} height={14} className="zm-style-check" />}
            </button>
          ); })}
        </div>
      )}
      <button type="button" className="zm-style-btn" aria-haspopup="menu" aria-expanded={open}
        title={t('zones.editor.map_style', 'Map style')} aria-label={t('zones.editor.map_style', 'Map style')}
        onClick={() => setOpen(o => !o)}>
        <Current width={18} height={18} />
      </button>
    </div>
  );
}

const EMPTY_FORM = {
  name:'', city:'', emirate:'', estimated_minutes:'',
  is_active:true, color:'#3b82f6', notes:'',
  center_lat:null, center_lng:null, radius:5000,
  shape:'circle', polygon:[],
  place:null, // country the zone is in, from the map ({ code, name }); null = not known, the account's country is used
};

/* ── Zone prices ─────────────────────────────────────────────────
   What a standard order in a zone costs, the way the backend picks it (standardRule in
   routes/pricing.js, lib/pricing.js priceDelivery): the zone's own rule for every customer,
   else the general rule, else the zone's old base fee, else nothing. Merchant prices and
   customer-type prices come first for those orders and are counted, not shown. */
const isOn = (r) => r.is_active === true || Number(r.is_active) === 1;
const byRank = (a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0) || b.id - a.id;
const forEveryone = (r) => !r.client_id && (r.client_type || 'all') === 'all';
/* The zone's own price rule: the one the engine uses, else a switched off one to edit */
const zoneOwnRule = (rules, zoneId) => {
  if (!zoneId) return null;
  const own = rules.filter(r => forEveryone(r) && Number(r.zone_id) === Number(zoneId)).sort(byRank);
  return own.find(isOn) || own[0] || null;
};
const generalRule = (rules) => rules.filter(r => isOn(r) && forEveryone(r) && !r.zone_id).sort(byRank)[0] || null;
const zonePrice = (rules, zone) => {
  const own = zone?.id ? zoneOwnRule(rules, zone.id) : null;
  if (own && isOn(own)) return { source: 'own', rule: own, base: pf(own.base_price) || 0, perKm: pf(own.price_per_km) || 0 };
  const gen = generalRule(rules);
  if (gen) return { source: 'general', rule: gen, base: pf(gen.base_price) || 0, perKm: pf(gen.price_per_km) || 0 };
  const fee = pf(zone?.base_delivery_fee);
  if (fee > 0) return { source: 'fee', base: fee, perKm: 0 };
  return { source: 'none', base: null, perKm: 0 };
};
const merchantPricesIn = (rules, zoneId) => (zoneId ? rules.filter(r => isOn(r) && r.client_id && Number(r.zone_id) === Number(zoneId)).length : 0);
const PRICE_FIELDS = ['base_price', 'price_per_km', 'express_surcharge'];

/* ── Helpers ─────────────────────────────────────────────────── */
const pf = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };
/* The area a map address sits in ("Al Barsha"), the name a new zone gets until the user types one */
const areaName = (a) => (a ? String(a.suburb || a.neighbourhood || a.quarter || a.city_district || a.residential
  || a.village || a.town || a.city || a.county || '').trim() : '');
const uiLang = (i18n) => String(i18n?.language || 'en').split('-')[0];
const hasCoords = (lat, lng) => pf(lat) !== null && pf(lng) !== null;

/* ── Polygon geometry ────────────────────────────────────────────
   Stored as [[lat, lng], ...] — the format lib/zone-detect.js reads. */
const POLY_MAX_POINTS = 500;          // backend limit (lib/validation.js)
const POLY_MIN_AREA_KM2 = 0.0001;    // 100 m², same as the backend
const ZONE_MAX_RADIUS_M = 500000; // same 500 km cap the backend applies to circles
const round6 = (n) => Math.round(n * 1e6) / 1e6;

/* DB value (JSON string / [[lat,lng]] / [{lat,lng}]) → [[lat,lng],...] or null */
const parsePolygon = (raw) => {
  if (!raw) return null;
  let p = raw;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return null; } }
  if (!Array.isArray(p)) return null;
  const pts = p.map(pt => (Array.isArray(pt) ? [pf(pt[0]), pf(pt[1])]
      : pt && typeof pt === 'object' ? [pf(pt.lat), pf(pt.lng)] : null))
    .filter(pt => pt && pt[0] !== null && pt[1] !== null);
  return pts.length >= 3 ? pts : null;
};

const haversineM = (a, b) => {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR, dLng = (b[1] - a[1]) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

/* Area-weighted centroid (falls back to the vertex average for degenerate shapes) */
const polygonCentroid = (pts) => {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [y1, x1] = pts[j], [y2, x2] = pts[i];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-12) {
    return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  }
  return [cy / (3 * a), cx / (3 * a)];
};

/* Smallest radius around the centroid that still covers every vertex (metres) */
const polygonRadius = (pts, center) => Math.ceil(Math.max(...pts.map(p => haversineM(center, p))));

/* Approximate area in km² (local equirectangular projection — fine at city scale) */
const polygonAreaKm2 = (pts) => {
  const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.574;
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][1] * kx) * (pts[i][0] * ky) - (pts[i][1] * kx) * (pts[j][0] * ky);
  }
  return Math.abs(a) / 2;
};

/* A regular n-gon approximating a circle — starting point for "convert circle to polygon" */
/* Metres per degree on the same sphere as haversineM, so the covering check holds exactly */
const M_PER_DEG = 6371000 * Math.PI / 180;
const circleToPolygon = (lat, lng, radius, n = 12) => {
  const out = [];
  // Put the vertices on radius / cos(π/n) so the edges touch the circle instead of cutting
  // inside it — the area never covers less than the circle it came from
  const r = radius / Math.cos(Math.PI / n);
  for (let i = 0; i < n; i++) {
    const ang = (2 * Math.PI * i) / n;
    const dLat = (r * Math.cos(ang)) / M_PER_DEG;
    const dLng = (r * Math.sin(ang)) / (M_PER_DEG * Math.cos(lat * Math.PI / 180));
    out.push([round6(lat + dLat), round6(lng + dLng)]);
  }
  return out;
};

const polyKey = (pts) => (pts || []).map(p => `${round6(p[0])},${round6(p[1])}`).join(';');

/* True when two non-adjacent edges cross, touch or overlap (a "bow-tie" boundary can't be matched
   reliably). Same test as the backend (src/lib/geo.js polygonSelfIntersects), run on the ring the
   backend checks — rounded, repeated points dropped — so the UI flags every boundary a save would reject. */
const polygonSelfIntersects = (raw) => {
  const points = [];
  raw.forEach(p => {
    const q = [round6(p[0]), round6(p[1])], prev = points[points.length - 1];
    if (!prev || prev[0] !== q[0] || prev[1] !== q[1]) points.push(q);
  });
  if (points.length > 1 && points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]) points.pop();
  const n = points.length;
  if (n < 4) return false;
  const orient = (p, q, r) => {
    const v = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
    return Math.abs(v) < 1e-15 ? 0 : (v > 0 ? 1 : 2);
  };
  const onSeg = (p, q, r) => Math.min(p[0], r[0]) <= q[0] && q[0] <= Math.max(p[0], r[0])
    && Math.min(p[1], r[1]) <= q[1] && q[1] <= Math.max(p[1], r[1]);
  const cross = (p1, q1, p2, q2) => {
    const o1 = orient(p1, q1, p2), o2 = orient(p1, q1, q2), o3 = orient(p2, q2, p1), o4 = orient(p2, q2, q1);
    if (o1 !== o2 && o3 !== o4) return true;
    return (o1 === 0 && onSeg(p1, p2, q1)) || (o2 === 0 && onSeg(p1, q2, q1))
      || (o3 === 0 && onSeg(p2, p1, q2)) || (o4 === 0 && onSeg(p2, q1, q2));
  };
  for (let i = 0; i < n; i++) {
    const a1 = points[i], a2 = points[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      // skip the edge itself and edges sharing a vertex with it
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (cross(a1, a2, points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
};

/* Geometry fields for the zones API (contract C8): circle → center + radius;
   polygon → polygon points plus the derived centroid/covering radius, because zone
   auto-detection and the older list views still key off center_lat/center_lng. */
const zoneGeometry = (shape, polygon, lat, lng, radius) => {
  if (shape === 'polygon' && polygon && polygon.length >= 3) {
    const pts = polygon.map(p => [round6(p[0]), round6(p[1])]);
    const c = polygonCentroid(pts);
    return { shape: 'polygon', polygon: pts, center_lat: round6(c[0]), center_lng: round6(c[1]), radius: polygonRadius(pts, c) };
  }
  return { shape: 'circle', polygon: null, center_lat: lat, center_lng: lng, radius: radius || 5000 };
};

/* Everything the map needs to draw a saved zone, circle or polygon */
const zoneShape = (z) => {
  const poly = parsePolygon(z.polygon);
  if (poly) {
    const c = hasCoords(z.center_lat, z.center_lng) ? [pf(z.center_lat), pf(z.center_lng)] : polygonCentroid(poly);
    return { type: 'polygon', points: poly, center: c, radius: polygonRadius(poly, c) };
  }
  if (!hasCoords(z.center_lat, z.center_lng)) return null;
  return { type: 'circle', center: [pf(z.center_lat), pf(z.center_lng)], radius: pf(z.radius) || 5000 };
};

/* Is a point inside a saved zone's shape (circle or polygon)? For the map's click list */
const pointInZone = (shp, lat, lng) => {
  if (!shp) return false;
  if (shp.type === 'circle') return haversineM(shp.center, [lat, lng]) <= shp.radius;
  const ring = shp.points;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/* ── Icons ───────────────────────────────────────────────────── */
const myLocIcon = L.divIcon({
  html: '<div style="width:16px;height:16px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 4px rgba(59,130,246,0.25),0 2px 8px rgba(0,0,0,0.2)"></div>',
  iconSize:[16,16], iconAnchor:[8,8], className:'custom-map-marker',
});

/* ── Sub-components ──────────────────────────────────────────── */
function FlyTo({ lat, lng, zoom, seq }) {
  const map = useMap();
  useEffect(() => {
    if (lat != null && lng != null) map.flyTo([lat, lng], zoom || 13, { duration: 0.6 });
  }, [lat, lng, zoom, seq, map]);
  return null;
}

function ClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick(e.latlng) });
  return null;
}

function FitAllZones({ zones, fitKey = '', animate = true }) {
  const map = useMap();
  const fitted = useRef(null);
  useEffect(() => {
    if (fitted.current === fitKey) return;
    if (!zones || zones.length === 0) return;
    const shapes = zones.filter(z => z.is_active).map(zoneShape).filter(Boolean);
    if (shapes.length === 0) return;
    const bounds = L.latLngBounds(shapes.map(s => {
      if (s.type === 'polygon') return s.points.map(p => L.latLng(p[0], p[1]));
      const [lat, lng] = s.center;
      const latOff = s.radius / 111320;
      const lngOff = s.radius / (111320 * Math.cos(lat * Math.PI / 180));
      return [L.latLng(lat - latOff, lng - lngOff), L.latLng(lat + latOff, lng + lngOff)];
    }).flat());
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 13, animate });
      fitted.current = fitKey;
    }
  }, [zones, map, fitKey]);
  return null;
}

/* Move the form map once per focus.key: to bounds ([[s, w], [n, e]]) or to a centre and zoom.
   Clicking the map or dragging the pin never moves it. */
function MapFocus({ focus }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    if (focus.bounds) {
      const b = L.latLngBounds(focus.bounds);
      if (b.isValid()) map.fitBounds(b, { padding: [48, 48], maxZoom: 16, animate: false });
    } else if (focus.center) {
      map.setView(focus.center, focus.zoom || 14, { animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key, map]);
  return null;
}

/* Bounds of a circle, for MapFocus */
const circleBounds = (lat, lng, radius) => {
  const dLat = radius / 111320, dLng = radius / (111320 * Math.cos(lat * Math.PI / 180));
  return [[lat - dLat, lng - dLng], [lat + dLat, lng + dLng]];
};

const ringOf = (layer) => {
  const ll = layer.getLatLngs();
  const ring = Array.isArray(ll[0]) ? ll[0] : ll;
  return ring.map(p => [p.lat, p.lng]);
};

/* ── Polygon draw / edit (leaflet-draw, driven imperatively) ─────
   drawing=true  → L.Draw.Polygon handler: click to add points, click the first
                   point (or "Finish") to close the shape.
   drawing=false → the saved points are shown as an editable polygon: drag the
                   square handles to move a vertex, drag a midpoint to add one,
                   click a handle to remove it. */
function PolygonEditor({ points, color, drawing, controlRef, labels, onDrawn, onEdited, onDrawStop, onVertex }) {
  const map = useMap();
  const layerRef = useRef(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const cbRef = useRef({});
  cbRef.current = { onDrawn, onEdited, onDrawStop, onVertex };
  const hasPoly = !drawing && points && points.length >= 3;
  const style = { color, fillColor: color, fillOpacity: 0.18, weight: 2.5 };

  // Drawing handler
  useEffect(() => {
    if (!drawing) return undefined;
    if (!L.Draw?.Polygon) { cbRef.current.onDrawStop?.('unavailable'); return undefined; }
    if (L.drawLocal?.draw?.handlers?.polygon) {
      L.drawLocal.draw.handlers.polygon.tooltip = {
        start: labels.start, cont: labels.cont, end: labels.end,
      };
    }
    const handler = new L.Draw.Polygon(map, {
      allowIntersection: false,
      showArea: false,
      showLength: false,
      drawError: { color: '#dc2626', timeout: 2500, message: labels.intersect },
      shapeOptions: { ...style, opacity: 0.9, clickable: true },
    });
    const onCreated = (e) => cbRef.current.onDrawn?.(ringOf(e.layer));
    const onStop = () => cbRef.current.onDrawStop?.();
    // Points placed so far, so the map toolbar can count them and enable "Finish"
    const onVertexAdded = () => cbRef.current.onVertex?.(handler._markers?.length || 0);
    map.on(L.Draw.Event.CREATED, onCreated);
    map.on(L.Draw.Event.DRAWSTOP, onStop);
    map.on(L.Draw.Event.DRAWVERTEX, onVertexAdded);
    handler.enable();
    cbRef.current.onVertex?.(0);
    if (controlRef) {
      controlRef.current = {
        // false → not enough points yet (leaflet-draw would silently ignore the click)
        finish: () => {
          if ((handler._markers?.length || 0) < 3) return false;
          handler.completeShape();
          return true;
        },
        undo: () => { handler.deleteLastVertex(); onVertexAdded(); },
      };
    }
    return () => {
      map.off(L.Draw.Event.CREATED, onCreated);
      map.off(L.Draw.Event.DRAWSTOP, onStop);
      map.off(L.Draw.Event.DRAWVERTEX, onVertexAdded);
      if (controlRef) controlRef.current = null;
      handler.disable();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing, map]);

  // Editable polygon layer
  useEffect(() => {
    if (!hasPoly) return undefined;
    const poly = L.polygon(pointsRef.current, style).addTo(map);
    layerRef.current = poly;
    poly.editing?.enable();
    const onEdit = () => cbRef.current.onEdited?.(ringOf(poly));
    poly.on('edit', onEdit);
    return () => {
      poly.off('edit', onEdit);
      poly.editing?.disable();
      map.removeLayer(poly);
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPoly, map]);

  // Points changed from outside (e.g. "convert circle") → move the existing layer
  const key = polyKey(points);
  useEffect(() => {
    const poly = layerRef.current;
    if (!poly || !points || points.length < 3 || polyKey(ringOf(poly)) === key) return;
    poly.editing?.disable();
    poly.setLatLngs(points);
    poly.editing?.enable();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => { layerRef.current?.setStyle({ color, fillColor: color }); }, [color]);

  return null;
}

/* ── Location search with Nominatim ──────────────────────────── */
function LocationSearch({ onSelect, initialQuery }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState(initialQuery || '');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => { setQuery(initialQuery || ''); }, [initialQuery]);

  useEffect(() => {
    const h = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const doSearch = useCallback((q) => {
    if (!q || q.length < 3) { setResults([]); setOpen(false); return; }
    clearTimeout(timerRef.current);
    setLoading(true);
    timerRef.current = setTimeout(async () => {
      try {
        const r = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5&addressdetails=1&namedetails=1`,
          { headers: { 'Accept-Language': 'en' } }
        );
        const data = await r.json();
        setResults(data);
        setOpen(data.length > 0);
      } catch { setResults([]); }
      finally { setLoading(false); }
    }, 350);
  }, []);

  return (
    <div className="loc-search-wrap" ref={wrapRef}>
      <div className="loc-search-bar">
        <Search width={14} height={14} />
        <input type="text" value={query}
          onChange={e => { setQuery(e.target.value); doSearch(e.target.value); }}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder={t("zones.location_placeholder")}
          aria-label={t("zones.location_placeholder")}
        />
        {loading && <span className="loc-search-spin" />}
        {query && !loading && (
          <button type="button" onClick={() => { setQuery(''); setResults([]); setOpen(false); }}
            title={t('common.clear', 'Clear')} aria-label={t('common.clear', 'Clear')}>
            <Xmark width={14} height={14} />
          </button>
        )}
      </div>
      {open && results.length > 0 && (
        <ul className="loc-search-list">
          {results.map((item, i) => (
            <li key={i} onClick={() => {
              setQuery(item.display_name.split(',').slice(0, 2).join(', '));
              setOpen(false);
              onSelect({
                lat: parseFloat(item.lat), lng: parseFloat(item.lon),
                address: item.display_name,
                city: item.address?.city || item.address?.town || item.address?.village || '',
                state: item.address?.state || '',
                place: placeCountry(item.address),
                // The place's own name in the dashboard language when the map has it ("البرشاء"), else in English
                name: item.namedetails?.[`name:${uiLang(i18n)}`] || item.name || item.display_name.split(',')[0],
              });
            }}>
              <MapPin width={14} height={14} style={{ flexShrink:0, marginTop:2 }} />
              <div>
                <div className="loc-name">{item.display_name.split(',').slice(0, 3).join(', ')}</div>
                <div className="loc-detail">{item.display_name}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════ */
export default function Zones() {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const country = tenant?.country; // lib/regions maps the 'UAE' default to 'United Arab Emirates'
  const [zones, setZones]             = useState([]);
  const [loading, setLoading]         = useState(true);
  const [showForm, setShowForm]       = useState(false);
  const [selected, setSelected]       = useState(null);
  const [activeZone, setActiveZone]   = useState(null);
  const [flyReq, setFlyReq]           = useState(null);   // { id, seq }: a card was picked, the map flies to its zone
  const [mapPick, setMapPick]         = useState(null);   // { at: [lat, lng], ids, seq }: the zones under a click on the map
  const pickSeq = useRef(0);
  const zoneLayers = useRef({});
  const [emirateFilter, setEmirateFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [form, setForm]               = useState(EMPTY_FORM);
  const [error, setError]             = useState('');
  const [saving, setSaving]           = useState(false);
  const [myLocation, setMyLocation]   = useState(null);
  const [confirmDlg, setConfirmDlg]   = useState(null);
  const [driversOf, setDriversOf]     = useState(null);   // zone whose drivers are open
  const [moveOut, setMoveOut]         = useState(null);   // { zone, drivers, subtitle, then }: drivers to move before the zone closes
  const [formTile, setFormTile]       = useState(DEFAULT_STYLE);
  const [listTile, setListTile]       = useState(DEFAULT_STYLE);
  const [polyDrawing, setPolyDrawing] = useState(false);
  const [drawCount, setDrawCount]     = useState(0);      // points placed while drawing
  const [mapFocus, setMapFocus]       = useState(null);   // { key, bounds } or { key, center, zoom }: where the form map goes next
  const [rules, setRules]             = useState(null);   // price rules: null = loading, false = could not load
  const [price, setPrice]             = useState(null);   // the form's price choice: { mode: 'general' | 'own', base_price, price_per_km, express_surcharge }
  const drawCtl                       = useRef(null);
  const focusSeq                      = useRef(0);
  const placeSeq                      = useRef(0);        // drops a reverse-geocode answer that a newer pick overtook
  const [placeLoading, setPlaceLoading] = useState(false); // the map is still naming the picked point
  const [placeOpen, setPlaceOpen]     = useState(false);  // City and region fields shown ("Change")
  const [moreOpen, setMoreOpen]       = useState(false);  // "More settings" opened
  const autoName                      = useRef('');       // the name the map gave; replaced on the next pick until the user types their own
  const { toasts, showToast }         = useToast();

  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        p => setMyLocation([p.coords.latitude, p.coords.longitude]),
        () => {}, { enableHighAccuracy: true, maximumAge: 60000 }
      );
    }
    if (!document.getElementById('leaflet-zoom-spacing')) {
      const style = document.createElement('style');
      style.id = 'leaflet-zoom-spacing';
      style.textContent = '.leaflet-control-zoom { display: flex; flex-direction: column; gap: 8px; } .leaflet-control-zoom-in, .leaflet-control-zoom-out { margin: 0 !important; }';
      document.head.appendChild(style);
    }
  }, []);

  useEffect(() => { fetchZones(); }, []);

  const fetchZones = async () => {
    setLoading(true);
    fetchRules();
    try {
      const r = await api.get('/zones');
      if (r?.success) setZones(r.data || []);
      else showToast(r?.message || t('zones.load_failed', 'Could not load zones — please refresh'), 'error');
    } catch (e) {
      console.error('fetchZones error:', e);
      showToast(t('zones.load_failed', 'Could not load zones — please refresh'), 'error');
    }
    finally { setLoading(false); }
  };

  /* Price rules, so each zone shows what its deliveries really cost */
  const fetchRules = async () => {
    try {
      const r = await api.get('/pricing');
      setRules(r?.success && Array.isArray(r.data) ? r.data : false);
    } catch {
      setRules(false);
    }
  };

  const focusMap = (f) => setMapFocus({ ...f, key: ++focusSeq.current });

  /* The form's price choice, once the rules are in: the zone's own price when it has one,
     else the general price (or the zone's old fee), with the fields ready from what applies now */
  const priceChoiceFor = (zone) => {
    if (!Array.isArray(rules)) return null;
    const num = (v) => (pf(v) === null ? '' : String(pf(v))); // "25.00" → "25"
    const own = zoneOwnRule(rules, zone?.id);
    if (own) {
      return { mode: isOn(own) ? 'own' : 'general', ruleId: own.id,
        base_price: num(own.base_price), price_per_km: num(own.price_per_km), express_surcharge: num(own.express_surcharge) };
    }
    const now = zonePrice(rules, zone);
    return { mode: 'general', ruleId: null,
      base_price: num(now.base), price_per_km: num(now.rule?.price_per_km), express_surcharge: num(now.rule?.express_surcharge) };
  };
  useEffect(() => {
    if (showForm && !price && Array.isArray(rules)) setPrice(priceChoiceFor(selected));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm, rules, price, selected]);

  /* The form's region list and label follow the country the zone is in: a UAE account's
     Cape Town zone asks for a free-text region, not an emirate. */
  const formCountry = form.place?.name || country;
  const formRegions = getRegions(formCountry);
  const formRegionLabel = regionLabelFor(formCountry, t, i18n.language);
  const placeName = form.place ? countryDisplayName(form.place.code, i18n.language, form.place.name) : '';

  /* ── Form validation ─────────────────────────────────────────── */
  const formCenterLat = pf(form.center_lat);
  const formCenterLng = pf(form.center_lng);
  const formHasCenter = formCenterLat !== null && formCenterLng !== null;
  const isPoly = form.shape === 'polygon';
  const polyPts = isPoly && form.polygon?.length >= 3 ? form.polygon : null;
  const polyInfo = useMemo(() => {
    if (!polyPts) return null;
    const c = polygonCentroid(polyPts);
    return { area: polygonAreaKm2(polyPts), radius: polygonRadius(polyPts, c), crosses: polygonSelfIntersects(polyPts) };
  }, [polyPts]);
  // Same order as the steps: the area first, then the name (the map fills it in), then the price
  const validationMsg = isPoly && polyDrawing ? t('zones.validation.polygon_drawing', 'Finish drawing the boundary first — click the first point or press “Finish shape”')
    : isPoly && !polyPts ? t('zones.validation.polygon_required', 'Draw the zone boundary on the map (at least 3 points)')
    : isPoly && polyPts.length > POLY_MAX_POINTS ? t('zones.validation.polygon_too_many', { max: POLY_MAX_POINTS, defaultValue: 'The boundary can have at most {{max}} points' })
    : isPoly && polyInfo.crosses ? t('zones.validation.polygon_crosses', 'The boundary crosses itself — drag the points so no edges cross')
    : isPoly && polyInfo.radius > ZONE_MAX_RADIUS_M ? t('zones.validation.polygon_too_large', 'The zone is too large — keep it within 500 km')
    : isPoly && polyInfo.area < POLY_MIN_AREA_KM2 ? t('zones.validation.polygon_too_small', 'The zone is too small — draw a larger area')
    : !isPoly && !formHasCenter ? t('zones.validation.location_required', 'Set the zone center — search a location or click the map')
    : !form.name?.trim() ? t('zones.validation.name_required', 'Enter a zone name')
    // Only a listed region is required; free text may stay empty (the server then uses the city)
    : formRegions.length > 0 && !form.emirate?.trim() ? t('zones.validation.region_required', { label: formRegionLabel, defaultValue: 'Select the {{label}} for this zone' })
    : price?.mode === 'own' && !(pf(price.base_price) >= 0) ? t('zones.editor.price_required', 'Enter the delivery fee for this zone, or use the general price')
    : price?.mode === 'own' && PRICE_FIELDS.some(k => pf(price[k]) < 0) ? t('zones.editor.price_negative', 'Prices cannot be below zero')
    : '';
  const canSubmit = !validationMsg;

  /* Save the zone's price as its own rule in Pricing (the same rule the Pricing page edits).
     A new rule copies the per kg, COD, minimum and maximum of the price that applied until now,
     so only what was typed here changes. Choosing the general price switches the zone's rule off.
     Returns an error message, or '' when done. */
  const savePrice = async (zoneId, zoneName) => {
    if (!price || !Array.isArray(rules) || !zoneId) return '';
    const own = price.ruleId ? rules.find(r => r.id === price.ruleId) : null;
    const typed = Object.fromEntries(PRICE_FIELDS.map(k => [k, pf(price[k]) || 0]));
    try {
      let res = null;
      if (price.mode === 'own') {
        const base = own || generalRule(rules) || {};
        const unchanged = own && isOn(own) && PRICE_FIELDS.every(k => (pf(own[k]) || 0) === typed[k]);
        if (unchanged) return '';
        const body = {
          name: own?.name || zoneName.slice(0, 100),
          zone_id: zoneId, client_type: 'all',
          ...typed,
          price_per_kg: pf(base.price_per_kg) || 0,
          cod_fee_pct: pf(base.cod_fee_pct) || 0,
          // A minimum or maximum must not hold the typed fee up or down (same as merchant fees)
          min_price: Math.min(pf(base.min_price) || 0, typed.base_price),
          max_price: Math.max(pf(base.max_price) || 500, typed.base_price),
          priority: own?.priority ?? 0,
          description: own?.description || '',
          is_active: true,
        };
        res = own ? await api.put(`/pricing/${own.id}`, body) : await api.post('/pricing', body);
      } else if (own && isOn(own)) {
        res = await api.put(`/pricing/${own.id}`, { ...own, is_active: false });
      } else {
        return '';
      }
      return res?.success ? '' : (res?.message || t('zones.save_failed'));
    } catch {
      return t('zones.network_error');
    }
  };

  const handleZoneMoved = (r) => {
    showToast(moveToastText(t, r), r.not_released ? 'warning' : 'success');
    fetchZones();
  };

  /* A zone with drivers can't be left: its drivers move first, then the action goes on */
  const moveDriversOut = async (zone, subtitle, then) => {
    try {
      const r = await api.get(`/drivers?zone_id=${zone.id}&is_active=true&limit=200`);
      if (!r?.success) { showToast(r?.message || t('zones.drivers.load_failed', 'Could not load the drivers'), 'error'); return; }
      // Only the drivers whose main zone it is move (several zones per driver, Nov 17 2026): those who have it as one of
      // their other zones keep their main zone, and the server drops the zone from their list when it is deleted
      const based = (r.data || []).filter(d => String(d.zone_id) === String(zone.id));
      if (based.length) setMoveOut({ zone, drivers: based, subtitle, then });
      else then();
    } catch {
      showToast(t('zones.drivers.load_failed', 'Could not load the drivers'), 'error');
    }
  };

  /* ── Submit zone ─────────────────────────────────────────────── */
  const handleSubmit = async (e, { driversMoved = false } = {}) => {
    if (e) e.preventDefault();
    // Button stays clickable so a missing field is explained instead of silently ignored
    if (!canSubmit) { setError(validationMsg); showToast(validationMsg, 'error'); return; }
    if (selected?.is_active && form.is_active === false && selected.driver_count > 0 && !driversMoved) {
      moveDriversOut(selected, t('zones.move_out.then_deactivate', 'Then the zone is deactivated'), () => handleSubmit(null, { driversMoved: true }));
      return;
    }
    setSaving(true); setError('');
    try {
      const payload = {
        name: form.name.trim(),
        emirate: form.emirate.trim(),
        city: form.city || null,
        color: form.color || '#3b82f6',
        notes: form.notes || null,
        is_active: form.is_active !== false,
        ...zoneGeometry(form.shape, form.polygon, formCenterLat, formCenterLng, pf(form.radius) || 5000),
        // Prices live in price rules now (the price card below); the zone's old fee fields stay as they are
        base_delivery_fee: pf(selected?.base_delivery_fee) || 0,
        extra_km_fee: pf(selected?.extra_km_fee) || 0,
        max_weight_kg: pf(selected?.max_weight_kg) || null,
        estimated_minutes: pf(form.estimated_minutes) || null,
      };
      const res = selected
        ? await api.put(`/zones/${selected.id}`, payload)
        : await api.post('/zones', payload);
      if (res?.success) {
        const priceErr = await savePrice(selected?.id || res.data?.id, payload.name);
        if (priceErr) {
          showToast(t('zones.editor.price_save_failed', { message: priceErr, defaultValue: 'The zone is saved, but its price is not: {{message}}' }), 'warning');
        } else {
          showToast(selected ? t('zones.toast_updated', 'Zone updated successfully') : t('zones.toast_created', 'Zone created successfully'));
        }
        closeForm();
        fetchZones();
      } else {
        setError(res?.message || t('zones.save_failed'));
        showToast(res?.message || t('zones.save_failed'), 'error');
      }
    } catch (err) {
      console.error('Zone save error:', err);
      setError(t('zones.network_error'));
      showToast(t('zones.network_error'), 'error');
    }
    finally { setSaving(false); }
  };

  const handleDelete = async (zone) => {
    if (zone.driver_count > 0) {
      moveDriversOut(zone, t('zones.move_out.then_delete', 'Then you can delete the zone'), () => handleDelete({ ...zone, driver_count: 0 }));
      return;
    }
    setConfirmDlg({
      message: t('zones.delete_confirm_named', { name: zone.name, defaultValue: 'Delete the zone “{{name}}”? Pricing rules for this zone are deleted too. This cannot be undone.' }),
      onConfirm: async () => {
        setConfirmDlg(null);
        try {
          const res = await api.delete(`/zones/${zone.id}`);
          if (res?.success) {
            showToast(t('zones.toast_deleted', 'Zone deleted successfully'));
            if (activeZone === zone.id) setActiveZone(null);
            fetchZones();
          } else {
            showToast(res?.message || t('zones.delete_failed', 'Failed to delete zone'), 'error');
          }
        } catch (e) {
          console.error('Delete error:', e);
          showToast(t('zones.delete_failed', 'Failed to delete zone'), 'error');
        }
      },
    });
  };

  /* Toggle active — only send is_active + required fields, NOT the full zone.
     The saved geometry is sent back unchanged (a polygon must not be wiped by a toggle). */
  const handleToggleActive = async (zone) => {
    if (zone.is_active && zone.driver_count > 0) {
      moveDriversOut(zone, t('zones.move_out.then_deactivate', 'Then the zone is deactivated'), () => handleToggleActive({ ...zone, driver_count: 0 }));
      return;
    }
    const poly = parsePolygon(zone.polygon);
    try {
      const res = await api.put(`/zones/${zone.id}`, {
        name: zone.name,
        emirate: zone.emirate,
        city: zone.city || null,
        color: zone.color || '#3b82f6',
        notes: zone.notes || null,
        is_active: zone.is_active ? false : true,
        ...(poly
          ? zoneGeometry('polygon', poly)
          : zoneGeometry('circle', null, pf(zone.center_lat), pf(zone.center_lng), pf(zone.radius) || 5000)),
        base_delivery_fee: pf(zone.base_delivery_fee) || 0,
        extra_km_fee: pf(zone.extra_km_fee) || 0,
        max_weight_kg: pf(zone.max_weight_kg) || null,
        estimated_minutes: pf(zone.estimated_minutes) || null,
      });
      if (!res?.success) { showToast(res?.message || t('zones.save_failed'), 'error'); return; }
      showToast(zone.is_active ? t('zones.toast_deactivated', 'Zone deactivated') : t('zones.toast_activated', 'Zone activated'));
      fetchZones();
    } catch (e) {
      console.error('Toggle error:', e);
      showToast(t('zones.toggle_failed', 'Failed to change the zone status'), 'error');
    }
  };

  /* reshape=true ("Reshape" on a circle zone): open it already turned into an editable custom area */
  const openEdit = (z, reshape = false) => {
    const poly = parsePolygon(z.polygon);
    const lat = pf(z.center_lat), lng = pf(z.center_lng), radius = pf(z.radius) || 5000;
    const fromCircle = reshape && !poly && lat !== null && lng !== null ? circleToPolygon(lat, lng, radius) : null;
    setSelected(z);
    setForm({
      name: z.name||'', city: z.city||'', emirate: z.emirate||'',
      estimated_minutes: z.estimated_minutes||'',
      is_active: z.is_active !== 0 && z.is_active !== false,
      color: z.color||'#3b82f6', notes: z.notes||'',
      center_lat: lat, center_lng: lng,
      radius,
      shape: poly || fromCircle ? 'polygon' : 'circle',
      polygon: poly || fromCircle || [],
      place: null,
    });
    setPolyDrawing(false); setPrice(priceChoiceFor(z));
    autoName.current = ''; setPlaceOpen(false); setMoreOpen(false); setPlaceLoading(false);
    const pts = poly || fromCircle;
    if (pts) focusMap({ bounds: pts });
    else if (lat !== null && lng !== null) focusMap({ bounds: circleBounds(lat, lng, radius) });
    setError(''); setShowForm(true);
    if (lat !== null && lng !== null) detectSavedPlace(lat, lng);
    else placeSeq.current++;
  };

  /* A new zone gets the first colour no zone uses yet, so it stands out from its neighbours */
  const freeColor = () => {
    const used = new Set(zones.map(z => String(z.color || '').toLowerCase()));
    return ZONE_COLORS.find(c => !used.has(c)) || ZONE_COLORS[zones.length % ZONE_COLORS.length];
  };
  const openNew = () => {
    placeSeq.current++; autoName.current = '';
    setForm({ ...EMPTY_FORM, color: freeColor() }); setSelected(null); setPolyDrawing(false); setMapFocus(null);
    setPrice(priceChoiceFor(null)); setError(''); setPlaceOpen(false); setMoreOpen(false); setPlaceLoading(false); setShowForm(true);
  };
  const closeForm = () => { placeSeq.current++; setPlaceLoading(false); setShowForm(false); setSelected(null); setForm({...EMPTY_FORM}); setPolyDrawing(false); setMapFocus(null); setPrice(null); setError(''); };

  /* ── Shape mode (circle ↔ polygon) ───────────────────────────── */
  const setShape = (shape) => {
    if (shape === form.shape) return;
    setError('');
    if (shape === 'polygon') {
      if (form.polygon?.length >= 3) {
        setForm(f => ({ ...f, shape }));
        focusMap({ bounds: form.polygon });
      } else if (formHasCenter) {
        // A circle is already placed: turn it straight into an editable area of the same size
        const pts = circleToPolygon(formCenterLat, formCenterLng, pf(form.radius) || 5000);
        setForm(f => ({ ...f, shape, polygon: pts }));
        focusMap({ bounds: pts });
      } else {
        // Brand-new zone: go straight into drawing
        setForm(f => ({ ...f, shape }));
        setPolyDrawing(true);
      }
    } else {
      setPolyDrawing(false);
      setForm(f => {
        if (!(f.polygon?.length >= 3)) return { ...f, shape };
        // An area made from the circle and never edited: back to that exact circle, and drop the copy
        // so "Custom area" starts again from the circle as it is then
        const lat = pf(f.center_lat), lng = pf(f.center_lng);
        if (lat !== null && lng !== null && polyKey(f.polygon) === polyKey(circleToPolygon(lat, lng, pf(f.radius) || 5000))) {
          return { ...f, shape, polygon: [] };
        }
        // Keep the drawn area on screen as the circle that covers it
        const g = zoneGeometry('polygon', f.polygon);
        const r = Math.min(50000, Math.max(500, Math.round(g.radius / 500) * 500));
        return { ...f, shape, center_lat: g.center_lat, center_lng: g.center_lng, radius: r };
      });
    }
  };

  const handlePolygonDrawn = (pts) => {
    setPolyDrawing(false);
    const c = polygonCentroid(pts);
    setForm(f => ({ ...f, polygon: pts, center_lat: c[0], center_lng: c[1] }));
    setError('');
    fillPlaceFrom(c[0], c[1]);
  };

  const handlePolygonEdited = (pts) => {
    const c = polygonCentroid(pts);
    setForm(f => ({ ...f, polygon: pts, center_lat: c[0], center_lng: c[1] }));
  };

  const handlePolygonDrawStop = (reason) => {
    setPolyDrawing(false);
    if (reason === 'unavailable') {
      showToast(t('zones.polygon.unavailable', 'Polygon drawing could not start — please use a circle zone instead'), 'error');
    }
  };

  const convertCircleToPolygon = () => {
    if (!formHasCenter) return;
    const pts = circleToPolygon(formCenterLat, formCenterLng, pf(form.radius) || 5000);
    setForm(f => ({ ...f, polygon: pts }));
    focusMap({ bounds: pts });
  };

  // The current boundary stays in the form while redrawing, so Cancel / Esc brings it back
  const redrawPolygon = () => setPolyDrawing(true);
  const clearPolygon = () => { setPolyDrawing(false); setForm(f => ({ ...f, polygon: [] })); };

  const filtered = useMemo(() => zones.filter(z => {
    if (emirateFilter && z.emirate !== emirateFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return z.name?.toLowerCase().includes(q) || z.city?.toLowerCase().includes(q) || z.emirate?.toLowerCase().includes(q);
    }
    return true;
  }), [zones, emirateFilter, searchQuery]);

  // The map flies only when a card is picked in the list, never on a click on the map itself
  const flyTarget = useMemo(() => {
    const z = flyReq ? zones.find(x => x.id === flyReq.id) : null;
    const shp = z ? zoneShape(z) : null;
    if (shp) {
      const km = shp.radius / 1000;
      const zoom = km > 20 ? 10 : km > 10 ? 11 : km > 5 ? 12 : km > 2 ? 13 : 14;
      return { lat: shp.center[0], lng: shp.center[1], zoom, seq: flyReq.seq };
    }
    return null;
  }, [flyReq, zones]);
  const pickCard = (zone) => {
    const on = activeZone === zone.id;
    setActiveZone(on ? null : zone.id);
    if (!on) setFlyReq({ id: zone.id, seq: ++pickSeq.current });
  };

  // The map shows the zones the list shows (search and region), active ones only; with many zones they are lighter
  const mapZones = useMemo(() => filtered.filter(z => z.is_active).map(z => ({ z, shp: zoneShape(z) })).filter(x => x.shp), [filtered]);
  const zoneColor = (z) => z.color || ZONE_COLORS[Math.max(0, zones.findIndex(x => x.id === z.id)) % 8];
  // A click on the map lists every zone under that point, each with Edit
  const pickOnMap = (zone, latlng) => {
    // The clicked zone first, then the others under the same point
    const ids = [zone.id, ...mapZones.filter(x => x.z.id !== zone.id && pointInZone(x.shp, latlng.lat, latlng.lng)).map(x => x.z.id)];
    setMapPick({ at: [latlng.lat, latlng.lng], ids, seq: ++pickSeq.current });
    setActiveZone(zone.id);
    showCard(zone.id);
  };
  // Scroll the list column (never the page) to the zone's card
  const showCard = (id) => {
    requestAnimationFrame(() => {
      const card = document.getElementById(`zl-card-${id}`);
      const box = card?.closest('.zones-list-panel');
      if (!card || !box) return;
      const c = card.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (c.top < b.top) box.scrollBy({ top: c.top - b.top - 8, behavior: 'smooth' });
      else if (c.bottom > b.bottom) box.scrollBy({ top: c.bottom - b.bottom + 8, behavior: 'smooth' });
    });
  };
  const pickZones = useMemo(() => (mapPick ? mapPick.ids.map(id => zones.find(z => z.id === id)).filter(Boolean) : []), [mapPick, zones]);
  // The picked zone's outline sits on top of the others
  useEffect(() => { if (activeZone != null) zoneLayers.current[activeZone]?.bringToFront?.(); }, [activeZone]);

  /* Reverse-geocode a point (English names) → its Nominatim address, or null */
  const reverseGeocode = async (lat, lng, lang = 'en', zoom = 18) => {
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1&zoom=${zoom}`,
        { headers: { 'Accept-Language': lang } }
      );
      return (await r.json())?.address || null;
    } catch { return null; }
  };

  /* A place was picked (search result, map click, drawn area): take its city, country and region.
     Moving the zone to another country drops the old country's city and region ('Dubai' can't
     stay on a Cape Town zone). */
  const withPlace = (f, { city, state, place }) => {
    const prev = f.place?.name || country;
    const next = place?.name || prev;
    const same = sameCountry(prev, next);
    return {
      ...f,
      place: place || f.place,
      city: city || (same ? f.city : ''),
      emirate: matchRegion(next, state, city) || (same && regionFits(next, f.emirate) ? f.emirate : ''),
    };
  };

  /* A new zone is named after the picked place until the user types a name of their own */
  const applyAutoName = (name) => {
    const base = String(name || '').trim().slice(0, 96);
    if (selected || !base) return;
    // A second zone in the same area gets a number ("Al Barsha 2"), so the list never shows two of the same name
    const taken = new Set(zones.map(z => String(z.name || '').trim().toLowerCase()));
    let n = base;
    for (let i = 2; taken.has(n.toLowerCase()) && i < 100; i++) n = `${base} ${i}`;
    setForm(f => {
      if (f.name.trim() && f.name !== autoName.current) return f;
      autoName.current = n;
      return { ...f, name: n };
    });
  };

  const fillPlaceFrom = async (lat, lng) => {
    const seq = ++placeSeq.current;
    setPlaceLoading(true);
    const a = await reverseGeocode(lat, lng);
    if (seq !== placeSeq.current) return;
    if (!a) { setPlaceLoading(false); return; }
    setForm(f => withPlace(f, { city: a.city || a.town || a.village || '', state: a.state || '', place: placeCountry(a) }));
    setPlaceLoading(false);
    if (selected) return;
    // The area's name in the dashboard language (English names stay for city and region matching)
    const lang = uiLang(i18n);
    const local = lang === 'en' ? a : await reverseGeocode(lat, lng, lang, 14);
    if (seq !== placeSeq.current) return;
    applyAutoName(areaName(local) || areaName(a));
  };

  /* Editing a saved zone: learn its country so the region list is that country's. The saved
     region stays unless it belongs to another country ('Dubai' saved on a Cape Town zone). */
  const detectSavedPlace = async (lat, lng) => {
    const seq = ++placeSeq.current;
    const a = await reverseGeocode(lat, lng);
    const place = placeCountry(a);
    if (!place || seq !== placeSeq.current) return;
    setForm(f => (regionFits(place.name, f.emirate)
      ? { ...f, place }
      : { ...f, place, emirate: matchRegion(place.name, a.state, a.city || a.town || a.county) }));
  };

  const handleFormMapClick = (latlng) => {
    setForm(f => ({ ...f, center_lat: latlng.lat, center_lng: latlng.lng }));
    fillPlaceFrom(latlng.lat, latlng.lng);
  };

  const handleLocationSelect = ({ lat, lng, city, state, place, name }) => {
    placeSeq.current++; // a reverse-geocode still on its way is older than this pick
    setPlaceLoading(false);
    applyAutoName(name);
    if (form.shape === 'polygon') {
      // Polygon mode: just take the map there so the boundary can be drawn around it
      focusMap({ center: [lat, lng], zoom: 14 });
      setForm(f => withPlace(f, { city, state, place }));
      return;
    }
    setForm(f => ({ ...withPlace(f, { city, state, place }), center_lat: lat, center_lng: lng }));
    focusMap({ bounds: circleBounds(lat, lng, pf(form.radius) || 5000) });
  };

  const fmtMoney = (v) => { const n = pf(v) || 0; return `${cur} ${Number.isInteger(n) ? n : n.toFixed(2)}`; };
  /* "AED 15 + AED 1 per km", "AED 25", or '' when nothing is set */
  const priceText = (p) => {
    if (!p || p.base == null) return '';
    return p.perKm > 0
      ? t('zones.editor.price_with_km', { base: fmtMoney(p.base), km: fmtMoney(p.perKm), defaultValue: '{{base}} + {{km}} per km' })
      : fmtMoney(p.base);
  };
  const priceTag = {
    own: t('zones.editor.price_tag_own', 'Zone price'),
    general: t('zones.editor.price_tag_general', 'General price'),
    fee: t('zones.editor.price_tag_fee', 'Zone fee'),
    none: t('zones.editor.price_tag_none', 'No price yet'),
  };
  // null while the rules are loading or could not load: a guess could show the wrong price
  const priceOf = (z) => (Array.isArray(rules) ? zonePrice(rules, z) : null);

  /* List filters: a chip for every region the zones use (the account's own list order first) */
  const regionChips = useMemo(() => {
    const own = getRegions(country);
    const pos = (r) => { const i = own.indexOf(r); return i === -1 ? own.length : i; };
    return [...new Set(zones.map(z => z.emirate).filter(Boolean))].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b));
  }, [zones, country]);

  /* ═══════════════════════════════════════════════════════════════
     CREATION / EDIT FORM
     ═══════════════════════════════════════════════════════════════ */
  const moveOutDialog = (
    <MoveZoneDialog open={!!moveOut} drivers={moveOut?.drivers || []} zones={zones} hideZoneId={moveOut?.zone.id} allowCover={false}
      title={t('zones.move_out.title', { zone: moveOut?.zone.name, defaultValue: 'Move the drivers out of {{zone}} first' })}
      subtitle={moveOut?.subtitle}
      onClose={() => setMoveOut(null)}
      onMoved={(r) => { const { then } = moveOut; setMoveOut(null); handleZoneMoved(r); then(); }} />
  );

  if (showForm) {
    const rtl = i18n.dir() === 'rtl';
    const radiusM = pf(form.radius) || 5000;
    const regionName = form.emirate ? regionDisplayName(form.emirate, i18n.language) : '';
    // "Dubai, Dubai" reads as a mistake: a city named like its region shows once
    const placeLine = [form.city && form.city !== form.emirate ? form.city : '', regionName || form.city, placeName].filter(Boolean).join(', ');
    const zoneNow = selected ? (zones.find(z => z.id === selected.id) || selected) : null;
    // What orders here cost without a price of the zone's own: the general price, the old zone fee, or nothing
    const fallback = Array.isArray(rules)
      ? zonePrice(rules.filter(r => !(selected && forEveryone(r) && Number(r.zone_id) === Number(selected.id))), selected)
      : null;
    const ownRule = price?.ruleId && Array.isArray(rules) ? rules.find(r => r.id === price.ruleId) : null;
    const merchantCount = Array.isArray(rules) ? merchantPricesIn(rules, selected?.id) : 0;
    const setPriceField = (k, v) => setPrice(p => ({ ...p, [k]: v }));
    // City and region: filled from the map and hidden; open on "Change", or by themselves when a listed region is missing
    const hasArea = isPoly ? !!polyPts : formHasCenter;
    const regionMissing = formRegions.length > 0 && !form.emirate?.trim();
    const showPlaceFields = hasArea && !placeLoading && (placeOpen || regionMissing);
    const placeBtn = (
      <button type="button" className="zf2-place-edit" aria-expanded={showPlaceFields}
        onClick={() => setPlaceOpen(o => !o)} disabled={placeLoading}>
        {t('zones.editor.place_change', 'Change')}
      </button>
    );
    const moreSummary = [
      form.is_active ? t('zones.active_status') : t('zones.inactive_status'),
      pf(form.estimated_minutes) > 0 ? t('zones.editor.more_minutes', { count: pf(form.estimated_minutes), defaultValue: '{{count}} min' }) : '',
      zoneNow ? t('zones.editor.drivers', { count: zoneNow.driver_count || 0, defaultValue: 'Drivers in this zone: {{count}}' }) : '',
    ].filter(Boolean).join(' · ');
    const mapHint = !isPoly && !formHasCenter ? t('zones.editor.hint_circle', 'Search a place or click the map to set the center')
      : isPoly && !polyDrawing && !polyPts ? t('zones.editor.hint_draw', 'Find the area, then press Draw area')
      : '';
    const fallbackTitle = fallback?.source === 'general' ? t('zones.editor.price_general', 'Use the general price')
      : fallback?.source === 'fee' ? t('zones.editor.price_keep_fee', 'Keep the current fee')
      : t('zones.editor.price_later', 'Set it later');
    const fallbackSub = fallback?.source === 'general'
      ? t('zones.editor.price_general_sub', { price: priceText(fallback), rule: fallback.rule.name, defaultValue: '{{price}} from the rule “{{rule}}”' })
      : fallback?.source === 'fee' ? priceText(fallback)
      : t('zones.editor.price_later_sub', 'Orders here get no delivery fee until you set one');

    return (
      <div className="page-container zf2">
        {/* Header */}
        <div className="zf-header">
          <button type="button" className="zf-back" onClick={closeForm}
            title={t('common.back', 'Back')} aria-label={t('common.back', 'Back')}>
            <NavArrowLeft width={20} height={20} />
          </button>
          <div className="zf-header-text">
            <h2>{selected ? t('zones.edit_title') : t('zones.create_title')}</h2>
            <p>{selected
              ? t('zones.editor.subtitle', 'Mark the area on the map, then choose what deliveries here cost.')
              : t('zones.editor.subtitle_simple', 'Pick a place on the map. We fill in the name and area for you.')}</p>
          </div>
          <div className="zf-header-actions">
            <button type="button" className="module-btn module-btn-outline on-light" onClick={closeForm}>{t("zones.discard")}</button>
            <button className="module-btn module-btn-primary" onClick={handleSubmit} disabled={saving}
              title={validationMsg}>
              {saving ? t('zones.saving') : selected ? t('zones.save_changes') : t('zones.create_btn')}
            </button>
          </div>
        </div>

        {error && <div className="alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

        <div className="zf-layout zf2-layout">
          {/* ── Map ── */}
          <div className="zf-map-col">
            {/* The search floats over the map but sits outside its overflow:hidden wrap, so the results list isn't clipped */}
            <div className="zf-map-area">
              <div className="zf2-map-search">
                <LocationSearch onSelect={handleLocationSelect} />
              </div>
              <div className={`zf-map-wrap ${isPoly && polyDrawing ? 'zf-map-drawing' : ''}`}>
                <MapContainer
                  center={formHasCenter ? [formCenterLat, formCenterLng]
                    : hasCoords(tenant?.company_lat, tenant?.company_lng) ? getCountryCenter(country, tenant.company_lat, tenant.company_lng)
                    : (myLocation || getCountryCenter(country))}
                  zoom={formHasCenter ? 13 : 11}
                  style={{ height:'100%', width:'100%', zIndex:1 }}
                  scrollWheelZoom={true} attributionControl={false} zoomControl={false}
                >
                  <ZoomControl position={rtl ? 'topleft' : 'topright'} />
                  <ZoneTiles value={formTile} />
                  <MapFocus focus={mapFocus} />
                  {/* A new zone opens on the company's own zones, so the next one is drawn beside them */}
                  {!selected && <FitAllZones zones={zones} fitKey="new-zone" animate={false} />}

                  {!isPoly && <ClickHandler onClick={handleFormMapClick} />}
                  {!isPoly && formHasCenter && (
                    <>
                      <Circle
                        center={[formCenterLat, formCenterLng]}
                        radius={radiusM}
                        pathOptions={{ color:form.color, fillColor:form.color, fillOpacity:0.18, weight:2.5, dashArray:'6 4' }}
                      />
                      <Marker position={[formCenterLat, formCenterLng]} icon={MARKER_ICONS.zone} draggable
                        eventHandlers={{ dragend: (e) => handleFormMapClick(e.target.getLatLng()) }} />
                    </>
                  )}

                  {isPoly && (
                    <PolygonEditor
                      points={form.polygon}
                      color={form.color}
                      drawing={polyDrawing}
                      controlRef={drawCtl}
                      labels={{
                        start: t('zones.polygon.tip_start', 'Click to place the first point of the boundary'),
                        cont: t('zones.polygon.tip_continue', 'Click to add the next point'),
                        end: t('zones.polygon.tip_end', 'Click the first point to close the shape'),
                        intersect: t('zones.polygon.tip_intersect', 'Edges cannot cross each other'),
                      }}
                      onDrawn={handlePolygonDrawn}
                      onEdited={handlePolygonEdited}
                      onDrawStop={handlePolygonDrawStop}
                      onVertex={setDrawCount}
                    />
                  )}
                  {/* Previous boundary as a faint reference while redrawing */}
                  {isPoly && polyDrawing && polyPts && (
                    <Polygon positions={polyPts} interactive={false}
                      pathOptions={{ color: form.color, fillColor: form.color, fillOpacity: 0.05, weight: 1.5, dashArray: '6 4' }} />
                  )}

                  {/* Other zones faintly */}
                  {zones.filter(z => !selected || z.id !== selected.id).map((z, i) => {
                    const shp = zoneShape(z);
                    if (!shp) return null;
                    const col = z.color || ZONE_COLORS[i % 8];
                    const faint = { color: col, fillColor: col, fillOpacity: 0.08, weight: 1.5, opacity: 0.35 };
                    return shp.type === 'polygon'
                      ? <Polygon key={z.id} positions={shp.points} pathOptions={faint} interactive={false} />
                      : <Circle key={z.id} center={shp.center} radius={shp.radius} pathOptions={faint} interactive={false} />;
                  })}
                  {myLocation && <Marker position={myLocation} icon={myLocIcon}><Popup><strong>{t('zones.you')}</strong></Popup></Marker>}
                </MapContainer>

                <MapStyleMenu value={formTile} onChange={setFormTile} />

                {/* While drawing, the controls sit on the map, next to the points being placed */}
                {isPoly && polyDrawing ? (
                  <div className="zf2-drawbar" role="toolbar" aria-label={t('zones.editor.step_area', 'Area on the map')}>
                    <span className="zf2-drawbar-text" aria-live="polite">
                      {drawCount < 3
                        ? t('zones.editor.drawing_add', { count: drawCount, defaultValue: 'Click the map to add points around the area ({{count}} so far)' })
                        : t('zones.editor.drawing_close', { count: drawCount, defaultValue: '{{count}} points. Click the first point or press Finish' })}
                    </span>
                    <div className="zf2-drawbar-actions">
                      <button type="button" onClick={() => drawCtl.current?.undo()} disabled={drawCount === 0}>
                        <Undo width={14} height={14} /> {t('zones.editor.undo', 'Undo')}
                      </button>
                      <button type="button" onClick={() => setPolyDrawing(false)}>{t('common.cancel', 'Cancel')}</button>
                      <button type="button" className="primary" disabled={drawCount < 3}
                        onClick={() => { if (drawCtl.current?.finish() === false) showToast(t('zones.polygon.need_points', 'Add at least 3 points before finishing the shape'), 'warning'); }}>
                        <Check width={14} height={14} /> {t('zones.editor.finish', 'Finish')}
                      </button>
                    </div>
                  </div>
                ) : mapHint && (
                  <div className="zf-map-hint">
                    <MapPin width={18} height={18} />
                    <span>{mapHint}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Steps: the area, then its name (the map fills it in), then the price. The rest is folded away ── */}
          <div className="zf-form-col zf2-panel">
            {/* 1 · Area on the map */}
            <section className="zf2-sec">
              <h3 className="zf2-sec-title"><span className="zf2-num">1</span>{t('zones.editor.step_area', 'Area on the map')}</h3>
              <div className="zf2-shapes" role="radiogroup" aria-label={t('zones.shape.label', 'Zone shape')}>
                <button type="button" role="radio" aria-checked={!isPoly} className={`zf2-shape ${!isPoly ? 'active' : ''}`}
                  onClick={() => setShape('circle')}>
                  <span className="zf2-shape-icon zf2-shape-circle" aria-hidden="true" />
                  <span className="zf2-shape-text">
                    <strong>{t('zones.editor.shape_circle', 'Circle')}</strong>
                    <small>{t('zones.editor.shape_circle_sub', 'Pick a point and set the size')}</small>
                  </span>
                </button>
                <button type="button" role="radio" aria-checked={isPoly} className={`zf2-shape ${isPoly ? 'active' : ''}`}
                  onClick={() => setShape('polygon')}>
                  <span className="zf2-shape-icon zf2-shape-poly" aria-hidden="true" />
                  <span className="zf2-shape-text">
                    <strong>{t('zones.editor.shape_draw', 'Draw the area')}</strong>
                    <small>{t('zones.editor.shape_draw_sub', 'Click around the exact streets')}</small>
                  </span>
                </button>
              </div>

              {!isPoly ? (
                formHasCenter && (
                  <>
                    <div className="zf2-place" title={`${formCenterLat.toFixed(5)}, ${formCenterLng.toFixed(5)}`}>
                      <MapPin width={16} height={16} />
                      <div>
                        <strong>{placeLoading ? t('zones.editor.place_finding', 'Finding the place...') : (placeLine || `${formCenterLat.toFixed(4)}, ${formCenterLng.toFixed(4)}`)}</strong>
                        <small>{t('zones.editor.place_move', 'Click the map or drag the pin to move it')}</small>
                      </div>
                      {placeBtn}
                    </div>
                    <div className="zf2-radius">
                      <label htmlFor="zf-radius">{t('zones.radius')}</label>
                      <input id="zf-radius" type="range" min="500" max="50000" step="500"
                        value={radiusM}
                        onChange={e => setForm(f => ({ ...f, radius: parseInt(e.target.value) }))}
                        className="radius-slider" />
                      <span className="zf2-km">
                        <input type="number" min="0.5" max="50" step="0.5" inputMode="decimal"
                          aria-label={`${t('zones.radius')} (${t('zones.km')})`}
                          value={radiusM / 1000}
                          onChange={e => {
                            const km = parseFloat(e.target.value);
                            if (km > 0) setForm(f => ({ ...f, radius: Math.round(Math.min(50, Math.max(0.5, km)) * 1000) }));
                          }} />
                        {t('zones.km')}
                      </span>
                    </div>
                  </>
                )
              ) : polyDrawing ? (
                <p className="zf2-empty"><DesignNib width={16} height={16} /> {t('zones.editor.drawing_panel', 'You are drawing on the map. The buttons are at the bottom of the map.')}</p>
              ) : polyPts ? (
                <>
                  <div className={`zf2-place ${polyInfo?.crosses ? 'error' : ''}`}>
                    <DesignNib width={16} height={16} />
                    <div>
                      <strong>
                        {t('zones.polygon.summary', { count: polyPts.length, area: (polyInfo?.area || 0).toFixed(polyInfo?.area < 10 ? 2 : 1), defaultValue: '{{count}} points · ≈ {{area}} km²' })}
                        {placeLine && <> · {placeLine}</>}
                      </strong>
                      <small>{polyInfo?.crosses
                        ? t('zones.validation.polygon_crosses', 'The boundary crosses itself — drag the points so no edges cross')
                        : t('zones.editor.drawn_hint', 'Drag the white squares on the map to adjust the edges')}</small>
                    </div>
                    {placeBtn}
                  </div>
                  <div className="zf2-actions">
                    <button type="button" className="zf2-btn" onClick={redrawPolygon}>{t('zones.polygon.redraw', 'Redraw')}</button>
                    <button type="button" className="zf2-btn danger" onClick={clearPolygon}>{t('common.clear', 'Clear')}</button>
                  </div>
                </>
              ) : (
                <div className="zf2-empty zf2-empty-col">
                  <span><MapPin width={16} height={16} /> {t('zones.editor.hint_draw', 'Find the area, then press Draw area')}</span>
                  <div className="zf2-actions">
                    {formHasCenter && (
                      <button type="button" className="zf2-btn" onClick={convertCircleToPolygon}>{t('zones.polygon.from_circle', 'Start from the circle')}</button>
                    )}
                    <button type="button" className="zf2-btn primary" onClick={() => setPolyDrawing(true)}>
                      <DesignNib width={14} height={14} /> {t('zones.editor.draw', 'Draw area')}
                    </button>
                  </div>
                </div>
              )}

              {/* City and region come from the map: shown only on "Change", or when the map could not tell the region */}
              {showPlaceFields && (
                <>
                  <div className="zf-row zf2-row">
                    <div className="zf-field">
                      <label className="zf-card-label" htmlFor="zf-city">{t('zones.city')}</label>
                      <input id="zf-city" type="text" value={form.city}
                        onChange={e => setForm(f => ({ ...f, city: e.target.value }))} placeholder={t("zones.auto_detected")} />
                    </div>
                    <div className="zf-field">
                      <label className="zf-card-label" htmlFor="zf-region">{formRegionLabel}</label>
                      {formRegions.length > 0 ? (
                        <select id="zf-region" value={form.emirate} onChange={e => setForm(f => ({ ...f, emirate: e.target.value }))}>
                          <option value="">{t('orders.form.select_region', 'Select...')}</option>
                          {form.emirate && !formRegions.includes(form.emirate) && (
                            <option value={form.emirate}>{form.emirate}</option>
                          )}
                          {formRegions.map(em => <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>)}
                        </select>
                      ) : (
                        <input id="zf-region" type="text" value={form.emirate} onChange={e => setForm(f => ({ ...f, emirate: e.target.value }))}
                          placeholder={formRegionLabel} />
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* 2 · Name and colour: the map names it, the user can change it */}
            <section className="zf2-sec">
              <h3 className="zf2-sec-title"><span className="zf2-num">2</span>{t('zones.editor.step_name', 'Name and color')}</h3>
              <input required type="text" value={form.name} className="zf-input-lg" maxLength={100}
                aria-label={t('zones.zone_name', 'Zone Name')}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder={t("zones.zone_name_placeholder")} />
              {!selected && form.name && form.name === autoName.current && (
                <p className="zf2-help">{t('zones.editor.name_auto', 'Named after the place you picked. You can change it.')}</p>
              )}
              <div className="zf-color-row" role="radiogroup" aria-label={t('zones.color_label', 'Zone color')}>
                {ZONE_COLORS.map(c => (
                  <button key={c} type="button" onClick={() => setForm(f => ({ ...f, color: c }))}
                    className={`zf-color-dot ${form.color === c ? 'selected' : ''}`}
                    role="radio" aria-checked={form.color === c}
                    title={c} aria-label={t('zones.color_option', { color: c, defaultValue: 'Color {{color}}' })}
                    style={{ '--dot-color': c }} />
                ))}
              </div>
            </section>

            {/* 3 · Delivery price: the zone's own rule in Pricing, or the general price */}
            <section className="zf2-sec">
              <h3 className="zf2-sec-title"><span className="zf2-num">3</span>{t('zones.editor.step_price', 'Delivery price')}</h3>
              {rules === null || (Array.isArray(rules) && !price) ? (
                <p className="zf2-help">{t('zones.editor.price_loading', 'Loading prices...')}</p>
              ) : rules === false ? (
                <p className="zf2-empty">
                  {t('zones.editor.price_failed', 'Prices could not be loaded. You can set this zone’s price in Pricing.')}{' '}
                  <Link to="/pricing" target="_blank" rel="noopener noreferrer">{t('zones.editor.price_all', 'All prices')}</Link>
                </p>
              ) : (
                <>
                  <div className="zf2-choices" role="radiogroup" aria-label={t('zones.editor.step_price', 'Delivery price')}>
                    <button type="button" role="radio" aria-checked={price.mode === 'general'}
                      className={`zf2-choice ${price.mode === 'general' ? 'active' : ''}`}
                      onClick={() => setPriceField('mode', 'general')}>
                      <span className="zf2-radio" aria-hidden="true" />
                      <span className="zf2-choice-text">
                        <strong>{fallbackTitle}</strong>
                        <small>{fallbackSub}</small>
                      </span>
                    </button>
                    <button type="button" role="radio" aria-checked={price.mode === 'own'}
                      className={`zf2-choice ${price.mode === 'own' ? 'active' : ''}`}
                      onClick={() => setPrice(p => ({ ...p, mode: 'own', base_price: p.base_price === '' && fallback?.base != null ? fallback.base : p.base_price }))}>
                      <span className="zf2-radio" aria-hidden="true" />
                      <span className="zf2-choice-text">
                        <strong>{t('zones.editor.price_own', 'Set a price for this zone')}</strong>
                        <small>{fallback?.source === 'general'
                          ? t('zones.editor.price_own_sub', 'Used here instead of the general price')
                          : t('zones.editor.price_own_sub_plain', 'Every delivery here gets this price')}</small>
                      </span>
                    </button>
                  </div>

                  {price.mode === 'own' && (
                    <div className="zf2-price-fields">
                      {[
                        ['base_price', t('zones.editor.price_fee', 'Delivery fee'), '25'],
                        ['price_per_km', t('zones.editor.price_per_km', 'Per km'), '0'],
                        ['express_surcharge', t('zones.editor.price_express', 'Express extra'), '0'],
                      ].map(([k, label, ph]) => (
                        <div className="zf-field" key={k}>
                          <label className="zf-card-label" htmlFor={`zf-${k}`}>{label}</label>
                          <div className="zf2-money">
                            <span>{cur}</span>
                            <input id={`zf-${k}`} type="number" min="0" step="0.5" inputMode="decimal" value={price[k]}
                              onChange={e => setPriceField(k, e.target.value)} placeholder={ph} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="zf2-help">
                    {price.mode === 'own' && (ownRule
                      ? t('zones.editor.price_saved_as', { name: ownRule.name, defaultValue: 'Saved in Pricing as “{{name}}”.' })
                      : t('zones.editor.price_saved_new', 'Saved in Pricing as a rule for this zone.'))}
                    {merchantCount > 0 && <> {t('zones.editor.price_merchants', { count: merchantCount, defaultValue: 'Merchants with their own price here: {{count}}.' })}</>}
                    {' '}<Link to="/pricing" target="_blank" rel="noopener noreferrer" className="zf2-link">
                      {t('zones.editor.price_all', 'All prices')} <OpenNewWindow width={12} height={12} />
                    </Link>
                  </p>
                </>
              )}
            </section>

            {/* More settings: delivery time, on or off, drivers, notes. Folded, with what is set shown on the bar */}
            <section className={`zf2-sec zf2-more ${moreOpen ? 'open' : ''}`}>
              <button type="button" className="zf2-more-head" aria-expanded={moreOpen} onClick={() => setMoreOpen(o => !o)}>
                <span className="zf2-more-title">{t('zones.editor.step_more', 'More settings')}</span>
                <small>{moreSummary}</small>
                <NavArrowDown width={18} height={18} className="zf2-more-arrow" aria-hidden="true" />
              </button>
              {moreOpen && (
                <div className="zf2-more-body">
                <div className="zf-field">
                  <label className="zf-card-label" htmlFor="zf-eta">{t('zones.editor.eta', 'Usual delivery time (minutes)')}</label>
                  <input id="zf-eta" type="number" min="0" inputMode="numeric" value={form.estimated_minutes}
                    onChange={e => setForm(f => ({ ...f, estimated_minutes: e.target.value }))} placeholder="45" />
                  <p className="zf2-help">{t('zones.editor.eta_hint', 'Customers see an arrival time on the tracking page once the parcel is on its way.')}</p>
                </div>

                <div className="zf-status-row zf2-status">
                  <button type="button" className={`toggle-switch ${form.is_active ? 'active' : ''}`}
                    role="switch" aria-checked={!!form.is_active}
                    aria-label={t('zones.active_toggle', 'Zone active')} title={t('zones.active_toggle', 'Zone active')}
                    onClick={() => setForm(f => ({ ...f, is_active: !f.is_active }))}>
                    <span className="toggle-knob" />
                  </button>
                  <span>
                    <strong style={{ color: form.is_active ? '#16a34a' : '#64748b' }}>
                      {form.is_active ? t('zones.active_status') : t('zones.inactive_status')}
                    </strong>
                    <small>{form.is_active
                      ? t('zones.editor.active_on', 'New orders in this area are matched to this zone')
                      : t('zones.editor.active_off', 'Orders in this area are not matched to this zone')}</small>
                  </span>
                </div>

                {zoneNow && (
                  <div className="zf2-drivers">
                    <Truck width={16} height={16} />
                    <span>{t('zones.editor.drivers', { count: zoneNow.driver_count || 0, defaultValue: 'Drivers in this zone: {{count}}' })}</span>
                    <button type="button" className="zf2-btn" onClick={() => setDriversOf(zoneNow)}>{t('zones.editor.drivers_manage', 'Manage')}</button>
                  </div>
                )}

                <textarea rows={2} value={form.notes} className="zf-notes" aria-label={t('zones.notes_placeholder')}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder={t("zones.notes_placeholder")} />
                </div>
              )}
            </section>
          </div>
        </div>

        {moveOutDialog}
        <ZoneDriversDialog zone={driversOf} zones={zones} onClose={() => setDriversOf(null)} onMoved={handleZoneMoved} />
        <Toast toasts={toasts} />
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════════
     MAIN LIST VIEW
     ═══════════════════════════════════════════════════════════════ */
  return (
    <div className="page-container">
      {/* ── Hero ── */}
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><MapIcon width={26} height={26} /></div>
          <div>
            <h2 className="module-hero-title">{t('zones.title')}</h2>
            <p className="module-hero-sub">{t('zones.zones_configured', { count: zones.length })}</p>
            <p className="module-hero-sub zones-hero-hint">{t('zones.list_shape_hint', 'A zone can be a circle or a custom area you draw on the map. Use “Reshape” on a circle zone to turn it into a custom area.')}</p>
          </div>
        </div>
        <div className="module-hero-actions">
          <button className="module-btn module-btn-outline" onClick={fetchZones}><Refresh width={15} height={15} /> {t('zones.refresh_btn')}</button>
          <button className="module-btn module-btn-primary" onClick={openNew}><Plus width={16} height={16} /> {t('zones.add_btn')}</button>
        </div>
      </div>

      {/* Filters */}
      <div className="zl-filters">
        <div className="search-box" style={{ maxWidth:220 }}>
          <Search width={14} height={14} className="search-icon" />
          <input type="text" placeholder={t("zones.search_placeholder")} value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)} className="search-input" />
        </div>
        <div className="zl-chips">
          <button onClick={() => setEmirateFilter('')}
            className={`summary-chip ${!emirateFilter ? 'active' : ''}`}
            style={{ '--chip-color':'#244066', '--chip-bg':'#eff6ff' }}>{t('zones.all_count', { count: zones.length })}</button>
          {regionChips.map(em => {
            const cnt = zones.filter(z => z.emirate === em).length;
            return (
              <button key={em} onClick={() => setEmirateFilter(emirateFilter === em ? '' : em)}
                className={`summary-chip ${emirateFilter === em ? 'active' : ''}`}
                style={{ '--chip-color':'#244066', '--chip-bg':'#eff6ff' }}>{regionDisplayName(em, i18n.language)} ({cnt})</button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="loading-rows">{[1,2,3].map(i => <div key={i} className="skeleton-card" style={{ height:100 }} />)}</div>
      ) : (
        <div className="zones-layout">
          {/* LEFT: Zone cards */}
          <div className="zones-list-panel">
            {filtered.length === 0 ? (
              <div className="zl-empty">
                <MapPin width={36} height={36} />
                <p>{t("zones.no_zones")}</p>
                <button className="module-btn module-btn-primary" onClick={openNew}><Plus width={15} height={15} /> {t('zones.add_btn')}</button>
              </div>
            ) : filtered.map((zone, i) => {
              const c = zone.color || ZONE_COLORS[i % 8];
              const isActive = activeZone === zone.id;
              const shp = zoneShape(zone);
              const hasLoc = !!shp;
              const zp = priceOf(zone);
              return (
                <div key={zone.id} id={`zl-card-${zone.id}`} className={`zl-card ${isActive ? 'active' : ''} ${!zone.is_active ? 'dim' : ''}`}
                  onClick={() => hasLoc && pickCard(zone)}>
                  <div className="zl-card-accent" style={{ background: c }} />
                  <div className="zl-card-body">
                    <div className="zl-card-top">
                      <div>
                        <div className="zl-card-name">{zone.name}</div>
                        <div className="zl-card-sub">
                          {zone.city ? `${zone.city}, ` : ''}{regionDisplayName(zone.emirate, i18n.language)}
                          {shp?.type === 'polygon'
                            ? ` \u00b7 ${t('zones.polygon.card_label', { area: polygonAreaKm2(shp.points).toFixed(1), defaultValue: 'Custom area ≈ {{area}} km²' })}`
                            : zone.radius ? ` \u00b7 ${(pf(zone.radius)/1000).toFixed(1)} ${t('zones.km')}` : ''}
                        </div>
                        {!hasLoc && (
                          <div style={{ fontSize:'0.7rem', color:'#d97706', fontWeight:600, marginTop:2 }}>
                            {'\u26a0'} {t('zones.card.no_location', 'No location — edit to set coordinates')}
                          </div>
                        )}
                      </div>
                      <div className="zl-card-right" onClick={e => e.stopPropagation()}>
                        <button type="button" className={`toggle-switch sm ${zone.is_active ? 'active' : ''}`}
                          role="switch" aria-checked={!!zone.is_active}
                          title={zone.is_active ? t('zones.deactivate_zone', 'Deactivate zone') : t('zones.activate_zone', 'Activate zone')}
                          aria-label={zone.is_active ? t('zones.deactivate_zone', 'Deactivate zone') : t('zones.activate_zone', 'Activate zone')}
                          onClick={() => handleToggleActive(zone)}>
                          <span className="toggle-knob" />
                        </button>
                      </div>
                    </div>
                    <div className="zl-card-stats">
                      {zp && (
                        <div className={`zl-stat zl-price zl-price-${zp.source}`} title={priceTag[zp.source]}>
                          <DollarCircle width={12} height={12} />
                          <span>{zp.base != null ? priceText(zp) : priceTag.none}</span>
                          {zp.base != null && <em>{priceTag[zp.source]}</em>}
                        </div>
                      )}
                      <button type="button" className="zl-stat zl-stat-btn"
                        title={t('zones.drivers.title', { zone: zone.name, defaultValue: 'Drivers in {{zone}}' })}
                        onClick={e => { e.stopPropagation(); setDriversOf(zone); }}>
                        <Truck width={12} height={12} />
                        <span>{t('zones.driver_count', { count: zone.driver_count || 0 })}</span>
                      </button>
                      <div className="zl-stat">
                        <BoxIso width={12} height={12} />
                        <span>{t('zones.order_count', { count: zone.order_count || 0, defaultValue: '{{count}} orders' })}</span>
                      </div>
                    </div>
                    <div className="zl-card-actions" onClick={e => e.stopPropagation()}>
                      <button onClick={() => openEdit(zone)}>
                        <EditPencil width={12} height={12} /> {t('zones.edit_btn')}
                      </button>
                      {shp?.type === 'circle' && (
                        <button type="button" onClick={() => openEdit(zone, true)}>
                          <DesignNib width={12} height={12} /> {t('zones.reshape_btn', 'Reshape')}
                        </button>
                      )}
                      <button type="button" className="danger" onClick={() => handleDelete(zone)}
                        title={t('zones.delete_zone', 'Delete zone')} aria-label={t('zones.delete_zone', 'Delete zone')}>
                        <Trash width={12} height={12} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* RIGHT: Map */}
          <div className="zones-map-panel">
            <MapContainer center={myLocation || getCountryCenter(country, tenant?.company_lat, tenant?.company_lng)} zoom={9}
              style={{ height:'100%', width:'100%', zIndex:1 }}
              scrollWheelZoom={true} attributionControl={false}>
              <ZoneTiles value={listTile} />
              {flyTarget && <FlyTo lat={flyTarget.lat} lng={flyTarget.lng} zoom={flyTarget.zoom} seq={flyTarget.seq} />}
              <FitAllZones zones={mapZones.map(x => x.z)} fitKey={`${emirateFilter}|${searchQuery.trim().toLowerCase()}`} />

              {mapZones.map(({ z, shp }) => {
                const col = zoneColor(z);
                const act = activeZone === z.id;
                const many = mapZones.length > 10;
                let pathOptions;
                if (act) pathOptions = { color: col, fillColor: col, fillOpacity: 0.3, weight: 3, opacity: 1 };
                else if (activeZone != null) pathOptions = { color: col, fillColor: col, fillOpacity: many ? 0.03 : 0.08, weight: 1.5, opacity: 0.45 };
                else pathOptions = { color: col, fillColor: col, fillOpacity: many ? 0.07 : 0.16, weight: many ? 1.5 : 2, opacity: 0.8 };
                const keep = (el) => { if (el) zoneLayers.current[z.id] = el; else delete zoneLayers.current[z.id]; };
                const eventHandlers = { click: (e) => pickOnMap(z, e.latlng) };
                return shp.type === 'polygon'
                  ? <Polygon key={`poly-${z.id}`} ref={keep} positions={shp.points} pathOptions={pathOptions} eventHandlers={eventHandlers} />
                  : <Circle key={`circle-${z.id}`} ref={keep} center={shp.center} radius={shp.radius} pathOptions={pathOptions} eventHandlers={eventHandlers} />;
              })}

              {pickZones.length > 0 && (
                <Popup key={`pick-${mapPick.seq}`} position={mapPick.at} className="zn-pick-popup" maxWidth={320} minWidth={240}
                  eventHandlers={{ remove: () => setMapPick(p => (p && p.seq === mapPick.seq ? null : p)) }}>
                  <div className="zn-pick">
                    {pickZones.map(z => {
                      const shp = zoneShape(z);
                      const size = !shp ? '' : shp.type === 'polygon'
                        ? t('zones.polygon.area_short', { area: polygonAreaKm2(shp.points).toFixed(1), defaultValue: '≈ {{area}} km²' })
                        : `${(shp.radius / 1000).toFixed(1)} ${t('zones.km')}`;
                      const zp = priceOf(z);
                      return (
                        <div key={z.id} className={`zn-pick-row${activeZone === z.id ? ' on' : ''}`}>
                          <button type="button" className="zn-pick-name" onClick={() => { setActiveZone(z.id); showCard(z.id); }}>
                            <i style={{ background: zoneColor(z) }} aria-hidden="true" />
                            <span>
                              <b dir="auto">{z.name}</b>
                              <small>{[zp && zp.base != null ? priceText(zp) : '', size].filter(Boolean).join(' \u00b7 ')}</small>
                            </span>
                          </button>
                          <button type="button" className="zn-pick-edit" onClick={() => { setMapPick(null); openEdit(z); }}>
                            <EditPencil width={13} height={13} /> {t('zones.edit_btn')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </Popup>
              )}

              {myLocation && <Marker position={myLocation} icon={myLocIcon}><Popup><strong>{t("zones.your_location")}</strong></Popup></Marker>}
            </MapContainer>

            <MapStyleMenu value={listTile} onChange={setListTile} />
          </div>
        </div>
      )}

      {/* ── Toast ── */}
      {moveOutDialog}
      <ZoneDriversDialog zone={driversOf} zones={zones} onClose={() => setDriversOf(null)} onMoved={handleZoneMoved} />

      <Toast toasts={toasts} />

      {/* ── Confirm Dialog (shared: Esc / focus trap / RTL) ── */}
      <ConfirmDialog
        open={!!confirmDlg}
        title={t('zones.delete_title', 'Delete zone?')}
        message={confirmDlg?.message}
        confirmLabel={t('common.delete', 'Delete')}
        tone="danger"
        onConfirm={() => confirmDlg?.onConfirm?.()}
        onCancel={() => setConfirmDlg(null)}
      />
    </div>
  );
}

