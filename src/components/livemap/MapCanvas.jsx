/**
 * MapCanvas: the Leaflet map of the live map control room (CONTRACTS.md, section 1).
 *
 * Fills .lv-stage and draws:
 *   drivers      34px circles in the status colour with a truck and a heading arrow; grey when offline or stale
 *   pins         waiting orders as numbered coral badges (navy when selected, bigger with a ring when focused),
 *                orders on the way as small navy dots, done orders as small green dots, sample orders as
 *                coral outline badges at 70% opacity. Numbered pins are never clustered.
 *   routes       one line per driver in the route colour, dashed when it is a straight line
 *   sampleRoute  a dashed coral line, no interaction
 *   places       where orders leave from: the main address (navy tile with a building) and each pickup place
 *                (white tile with a warehouse); the one the From filter shows has a coral ring
 * and the controls on the inline end: map style menu, fit everything, zoom in, zoom out, full screen.
 * Optional, used by Dispatch only (left out, nothing changes): `zones` (dashed outlines; a click shows the names of
 * the zones under that point, owner Nov 14 2026: names only on click), a pin's
 * `late` (red), a place's `tag` and `count` (a navy name pill with a count, Figma Dispatch/WarehousePin). Their
 * styles live in components/dispatch/DispatchV2.css.
 *
 * While `lasso` is on, a transparent layer over the map takes the pointer: the dispatcher draws a shape and
 * gets its corners back as [lat, lng] pairs (onLasso), or onLassoCancel for a tap or Esc.
 *
 * The map itself never mirrors (it sits in a dir="ltr" box); controls, notices and texts follow the page.
 * The root is its own stacking context (z-index 0), so the page's floating cards always sit above the map.
 * Fitting and flying leave room for the side panel and the setup card when they cover part of the map,
 * and the control stack moves out from under the "Finish setting up" card on its own.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Polygon, CircleMarker, Tooltip, AttributionControl } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useTranslation } from 'react-i18next';
import { Map as MapIcon, ScaleFrameReduce, Plus, Minus, Expand, Collapse, Check, WarningTriangle } from 'iconoir-react';
import { num, validGPS, timeAgo } from './geo';
import { driverStatusLabel } from '../../lib/driverAvailability';
import { isRtlLang } from '../../lib/rtl';
import { DEFAULT_STYLE, TILES, useMapTiles } from '../../lib/mapTiles';
import './lv-map.css';

/* ── Constants ──────────────────────────────────────────────────────── */
const CORAL = '#cf3f26';
const NAVY = '#244066';
const FALLBACK_CENTER = [25.2048, 55.2708];
const FALLBACK_ZOOM = 11;
const MIN_ZOOM = 3;
const MAX_ZOOM = 19;
const FIT_PADDING = 60;
const FIT_MAX_ZOOM = 15;
const FLY_SECONDS = 0.8;

const STYLE_LABELS = {
  street: ['liveMap.map_street', 'Street'],
  light: ['liveMap.room.map.style_light', 'Light'],
  dark: ['liveMap.map_dark', 'Dark'],
  satellite: ['liveMap.map_satellite', 'Satellite'],
};

/** Marker stacking: done < places < moving < sample < waiting < drivers < selected < focused. Hover lifts above all. */
const Z = { done: 0, place: 500, moving: 1000, sample: 2000, waiting: 3000, driver: 4000, pinSelected: 5000, driverSelected: 6000, pinFocused: 7000 };
const RISE = 20000;

const PIN_KINDS = ['waiting', 'moving', 'done', 'sample'];
const TONE_BY_STATE = { available: 'available', no_location: 'available', busy: 'busy', on_break: 'break', offline: 'offline', inactive: 'offline' };
const SAMPLE_ROUTE_STYLE = { color: CORAL, weight: 3, opacity: 0.8, dashArray: '6 9', lineCap: 'round', lineJoin: 'round' };

const TRUCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3V6a1 1 0 0 1 1-1h9v12m-4 0h6m4 0h2v-6h-8m0-5h5l3 5"/></svg>';
/* A warehouse with a roller door (pickup places) and an office building (the main address) */
const WAREHOUSE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<path d="M3 20V9.2a1 1 0 0 1 .55-.9l8-4a1 1 0 0 1 .9 0l8 4a1 1 0 0 1 .55.9V20"/><path d="M7 20v-7.5h10V20M7 16h10"/></svg>';
const BUILDING_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<path d="M5 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M15 9h3a1 1 0 0 1 1 1v10M3 20h18M8.5 8h3M8.5 12h3M8.5 16h3"/></svg>';

/* ── Small helpers ──────────────────────────────────────────────────── */
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);

const reducedMotion = () => {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** [lat, lng] from an array or {lat, lng}, or null when it is not a real point */
function toLatLng(p) {
  if (!p) return null;
  const lat = Array.isArray(p) ? p[0] : p.lat;
  const lng = Array.isArray(p) ? p[1] : p.lng;
  return validGPS(lat, lng) ? [num(lat), num(lng)] : null;
}

function cleanPoints(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const p of list) {
    const q = toLatLng(p);
    if (q) out.push(q);
  }
  return out;
}

function driverTone(d) {
  const av = d._av || null;
  if (av && av.stale) return 'offline';
  const state = (av && (av.state || av.key)) || d.status;
  return TONE_BY_STATE[state] || 'offline';
}

const fmtKm = (km) => (km < 10 ? Math.round(km * 10) / 10 : Math.round(km));

/**
 * Leaflet gives divIcon markers role="button" and tabindex 0 but fires no click for Enter or Space.
 * Returns the keyboard event when it should act like a click, else null.
 */
function activationKey(e) {
  const ev = e && e.originalEvent;
  if (!ev || ev.repeat || (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar')) return null;
  if (ev.preventDefault) ev.preventDefault();
  return ev;
}

function fmtMinutes(min, t) {
  const m = Math.max(1, Math.round(min));
  if (m < 60) return t('liveMap.time_minutes', { minutes: m, defaultValue: '{{minutes}} min' });
  return t('liveMap.time_hours_minutes', { hours: Math.floor(m / 60), minutes: m % 60, defaultValue: '{{hours}}h {{minutes}}m' });
}

/* ── Marker icons (L.divIcon with HTML strings, every text escaped) ─── */
function driverIcon({ tone, selected, heading, name }) {
  const size = selected ? 42 : 34;
  const arrow = heading == null ? '' : `<span class="lv-map-drv-dir" style="transform:rotate(${heading}deg)"><i></i></span>`;
  return L.divIcon({
    className: 'lv-map-icon lv-map-icon--round',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    tooltipAnchor: [0, -(size / 2) - 4],
    html: `<div class="lv-map-drv lv-map-drv--${tone}${selected ? ' is-selected' : ''}">${arrow}`
      + `<span class="lv-map-drv-dot">${TRUCK_SVG}</span><span class="lv-map-sr">${esc(name)}</span></div>`,
  });
}

function pinIcon({ kind, number, selected, focused, label, late }) {
  // `late` is optional (Dispatch): the pin turns red. Without it the markup is exactly as before.
  const state = `${selected ? ' is-selected' : ''}${focused ? ' is-focused' : ''}${late ? ' is-late' : ''}`;
  const sr = `<span class="lv-map-sr">${esc(label)}</span>`;
  if (kind === 'moving' || kind === 'done') {
    const base = kind === 'moving' ? 16 : 12;
    const size = focused ? base + 6 : base;
    return L.divIcon({
      className: 'lv-map-icon lv-map-icon--round',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      tooltipAnchor: [0, -(size / 2) - 2],
      html: `<div class="lv-map-pin lv-map-pin--${kind}${state}">${sr}</div>`,
    });
  }
  // Waiting and sample: a rounded square badge with a short tail; the tail tip sits on the point
  const box = focused ? 34 : 28;
  const tail = 6;
  const text = String(number ?? '');
  return L.divIcon({
    className: 'lv-map-icon',
    iconSize: [box, box + tail],
    iconAnchor: [box / 2, box + tail],
    tooltipAnchor: [0, -(box + tail) - 2],
    html: `<div class="lv-map-pin lv-map-pin--${kind}${state}">`
      + `<span class="lv-map-pin-badge${text.length > 2 ? ' is-long' : ''}" aria-hidden="true">${esc(text)}</span>${sr}</div>`,
  });
}

/**
 * A place with a name tag (optional, Dispatch's warehouse pins, Figma Dispatch/WarehousePin): a navy pill with the
 * building, the name and how many parcels wait there. A 0 x 0 icon on the point; the pill sits above it, centred.
 */
function placeTagIcon({ main, active, label, tag, count }) {
  const n = Number(count) > 0 ? `<b class="lv-map-whpin-n">${esc(count)}</b>` : '';
  return L.divIcon({
    className: 'lv-map-icon lv-map-icon--tag',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    tooltipAnchor: [0, -40],
    html: `<div class="lv-map-whpin${main ? ' is-main' : ''}${active ? ' is-active' : ''}">`
      + `<span class="lv-map-whpin-ico">${main ? BUILDING_SVG : WAREHOUSE_SVG}</span>`
      + `<span class="lv-map-whpin-name">${esc(tag)}</span>${n}<span class="lv-map-sr">${esc(label)}</span></div>`,
  });
}

/** Where orders leave from: a rounded tile with a short tail, the tail tip on the point */
function placeIcon({ main, active, label, tag, count }) {
  if (tag != null && String(tag).trim() !== '') return placeTagIcon({ main, active, label, tag: String(tag).trim(), count });
  const box = active ? 34 : 30;
  const tail = 6;
  return L.divIcon({
    className: 'lv-map-icon',
    iconSize: [box, box + tail],
    iconAnchor: [box / 2, box + tail],
    tooltipAnchor: [0, -(box + tail) - 2],
    html: `<div class="lv-map-place${main ? ' lv-map-place--main' : ''}${active ? ' is-active' : ''}">`
      + `<span class="lv-map-place-tile">${main ? BUILDING_SVG : WAREHOUSE_SVG}</span><span class="lv-map-sr">${esc(label)}</span></div>`,
  });
}

/* ── What covers the map: the side panel and the setup card ────────── */
/**
 * Pixels of the map hidden by the page's floating cards on each side. A tall card on the start or end
 * side counts for that side; a wide card at the bottom (the phone sheet) counts for the bottom.
 * Small things such as the setup pill are ignored. Each side is capped at 45% of the map.
 */
function measureCover(rootEl, mapEl) {
  const out = { left: 0, right: 0, top: 0, bottom: 0 };
  if (!rootEl || !mapEl) return out;
  const stage = rootEl.closest('.lv-stage') || rootEl.parentElement;
  if (!stage) return out;
  const m = mapEl.getBoundingClientRect();
  if (!m.width || !m.height) return out;
  const cards = [
    stage.querySelector('.lv-side .lv-card') || stage.querySelector('.lv-side > *'),
    stage.querySelector(':scope > .lv-setup:not(.is-sheet)'),
  ].filter(Boolean);
  cards.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (Math.min(m.right, r.right) <= Math.max(m.left, r.left) || Math.min(m.bottom, r.bottom) <= Math.max(m.top, r.top)) return;
    if (r.width >= m.width * 0.8) {
      if (r.bottom >= m.bottom - 4) out.bottom = Math.max(out.bottom, m.bottom - r.top);
      else if (r.top <= m.top + 4) out.top = Math.max(out.top, r.bottom - m.top);
      return;
    }
    if (r.height < m.height * 0.35) return;
    if (r.left - m.left <= m.right - r.right) out.left = Math.max(out.left, r.right - m.left);
    else out.right = Math.max(out.right, m.right - r.left);
  });
  out.left = Math.min(out.left, m.width * 0.45);
  out.right = Math.min(out.right, m.width * 0.45);
  out.top = Math.min(out.top, m.height * 0.45);
  out.bottom = Math.min(out.bottom, m.height * 0.45);
  return out;
}

/* ── Map markers and lines ──────────────────────────────────────────── */
const DriverMarker = memo(function DriverMarker({ driver, selected, onPick, t }) {
  const lat = num(driver.last_lat);
  const lng = num(driver.last_lng);
  const position = useMemo(() => [lat, lng], [lat, lng]);
  const tone = driverTone(driver);
  const h = num(driver.heading);
  // Some devices send -1 when the heading is unknown
  const heading = Number.isFinite(h) && h >= 0 ? Math.round(h % 360) : null;
  const name = driver.full_name || t('liveMap.driver_type_fallback', 'Driver');
  const icon = useMemo(() => driverIcon({ tone, selected, heading, name }), [tone, selected, heading, name]);
  const id = driver.id;
  const handlers = useMemo(() => ({
    click: () => onPick(id),
    keydown: (e) => { if (activationKey(e)) onPick(id); },
  }), [onPick, id]);
  const status = driver._av?.label || (driver.status ? driverStatusLabel(driver.status, t) : '');
  const ago = timeAgo(driver.last_ping, t);
  const sub = [status, ago].filter(Boolean).join(' · ');
  return (
    <Marker
      position={position}
      icon={icon}
      eventHandlers={handlers}
      zIndexOffset={selected ? Z.driverSelected : Z.driver}
      riseOnHover
      riseOffset={RISE}
    >
      <Tooltip key={selected ? 'pinned' : 'hover'} className="lv-map-tip" direction="top" opacity={1} permanent={selected}>
        <span className="lv-map-tip-title" dir="auto">{name}</span>
        {sub && <span className="lv-map-tip-sub" dir="auto">{sub}</span>}
      </Tooltip>
    </Marker>
  );
});

const pinEqual = (a, b) => a.onPick === b.onPick
  && a.pin.id === b.pin.id && a.pin.kind === b.pin.kind && a.pin.number === b.pin.number
  && a.pin.lat === b.pin.lat && a.pin.lng === b.pin.lng && a.pin.label === b.pin.label && a.pin.sub === b.pin.sub
  && !!a.pin.selected === !!b.pin.selected && !!a.pin.focused === !!b.pin.focused && !!a.pin.late === !!b.pin.late;

const PinMarker = memo(function PinMarker({ pin, onPick }) {
  const lat = num(pin.lat);
  const lng = num(pin.lng);
  const position = useMemo(() => [lat, lng], [lat, lng]);
  const kind = PIN_KINDS.includes(pin.kind) ? pin.kind : 'moving';
  const selected = !!pin.selected;
  const focused = !!pin.focused;
  const number = pin.number == null ? '' : String(pin.number);
  const label = pin.label == null ? '' : String(pin.label);
  const sub = pin.sub == null ? '' : String(pin.sub);
  const late = !!pin.late;
  const icon = useMemo(() => pinIcon({ kind, number, selected, focused, label, late }), [kind, number, selected, focused, label, late]);
  const pinRef = useRef(pin);
  pinRef.current = pin;
  const handlers = useMemo(() => ({
    click: (e) => onPick(pinRef.current, (e && e.originalEvent) || e),
    // Enter or Space on a focused pin; Shift, Ctrl or Cmd with it adds to the selection like a click
    keydown: (e) => {
      const ev = activationKey(e);
      if (ev) onPick(pinRef.current, ev);
    },
  }), [onPick]);
  let z = Z[kind];
  if (selected) z = Z.pinSelected;
  if (focused) z = Z.pinFocused;
  return (
    <Marker position={position} icon={icon} eventHandlers={handlers} zIndexOffset={z} riseOnHover riseOffset={RISE}>
      {(label || sub) && (
        <Tooltip key={focused ? 'pinned' : 'hover'} className="lv-map-tip" direction="top" opacity={1} permanent={focused}>
          {label && <span className="lv-map-tip-title" dir="auto">{label}</span>}
          {sub && <span className="lv-map-tip-sub" dir="auto">{sub}</span>}
        </Tooltip>
      )}
    </Marker>
  );
}, pinEqual);

const placeEqual = (a, b) => a.onPick === b.onPick && a.active === b.active && a.t === b.t
  && a.place.id === b.place.id && !!a.place.main === !!b.place.main && a.place.name === b.place.name
  && a.place.address === b.place.address && a.place.lat === b.place.lat && a.place.lng === b.place.lng
  && a.place.tag === b.place.tag && a.place.count === b.place.count;

const PlaceMarker = memo(function PlaceMarker({ place, active, onPick, t }) {
  const lat = num(place.lat);
  const lng = num(place.lng);
  const position = useMemo(() => [lat, lng], [lat, lng]);
  const main = !!place.main;
  const title = main
    ? t('liveMap.room.main_address', 'Main address')
    : (String(place.name || '').trim() || t('liveMap.room.map.place', 'Warehouse'));
  const address = place.address == null ? '' : String(place.address).trim();
  // Screen readers hear the name, and whether the orders on screen are this place's
  const label = active ? `${title}. ${t('liveMap.room.map.place_active', 'Showing orders from here')}` : title;
  // Optional name tag and count (Dispatch); places without a tag draw the tile as before
  const tag = place.tag;
  const count = place.count;
  const icon = useMemo(() => placeIcon({ main, active, label, tag, count }), [main, active, label, tag, count]);
  const placeRef = useRef(place);
  placeRef.current = place;
  const handlers = useMemo(() => ({
    click: () => onPick(placeRef.current),
    keydown: (e) => { if (activationKey(e)) onPick(placeRef.current); },
  }), [onPick]);
  return (
    <Marker position={position} icon={icon} eventHandlers={handlers} zIndexOffset={Z.place} riseOnHover riseOffset={RISE}>
      <Tooltip className="lv-map-tip" direction="top" opacity={1}>
        <span className="lv-map-tip-title" dir="auto">{title}</span>
        {address && <span className="lv-map-tip-sub" dir="auto">{address}</span>}
      </Tooltip>
    </Marker>
  );
}, placeEqual);

const RouteLine = memo(function RouteLine({ route, selected, dimmed, driverName, stack, onPick, t }) {
  const ref = useRef(null);
  const coords = useMemo(() => cleanPoints(route.coords), [route.coords]);
  const road = route.road !== false;
  const color = route.color || NAVY;
  const pathOptions = useMemo(() => ({
    color,
    weight: selected ? 6 : 4,
    opacity: dimmed ? 0.4 : 0.9,
    dashArray: road ? null : '8 10',
    lineCap: 'round',
    lineJoin: 'round',
  }), [color, selected, dimmed, road]);
  const driverId = route.driverId;
  const handlers = useMemo(() => ({ click: () => onPick(driverId) }), [onPick, driverId]);

  // The selected driver's line sits on top of the others, also after new lines are added
  useEffect(() => {
    if (selected && ref.current && ref.current._map) ref.current.bringToFront();
  }, [selected, coords, stack]);

  if (coords.length < 2) return null;

  const distance = num(route.distance);
  const duration = num(route.duration);
  let kindText;
  if (route.optimized) kindText = t('liveMap.room.map.optimized', 'Optimized');
  else if (road) kindText = t('liveMap.road_route_info', 'Road route');
  else kindText = t('liveMap.straight_line_info', 'Straight line');
  const parts = [kindText];
  if (Number.isFinite(distance) && distance > 0) parts.push(t('liveMap.distance_km', { distance: fmtKm(distance), defaultValue: '{{distance}} km' }));
  if (Number.isFinite(duration) && duration > 0) parts.push(fmtMinutes(duration, t));

  return (
    <Polyline ref={ref} positions={coords} pathOptions={pathOptions} eventHandlers={handlers}>
      <Tooltip className="lv-map-tip" sticky direction="top" opacity={1}>
        {driverName && <span className="lv-map-tip-title" dir="auto">{driverName}</span>}
        <span className="lv-map-tip-sub" dir="auto">{parts.join(' · ')}</span>
      </Tooltip>
    </Polyline>
  );
});

/* ── Zones (optional, Dispatch): dashed outlines. Names show only on a click (owner, Nov 14 2026: with many zones the
   always-on name tags covered each other and the map): a click lists every zone under that point, a click on the
   map, Esc or the same zone again hides it. A zone without a label (a drawn area) is never clickable. ── */
const pointInRing = (lat, lng, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const zoneLabel = (zone) => (zone && zone.label != null ? String(zone.label).trim() : '');

const ZoneShape = memo(function ZoneShape({ zone, zid, open, onPick }) {
  const coords = useMemo(() => cleanPoints(zone.coords), [zone.coords]);
  const color = zone.color || NAVY;
  const label = zoneLabel(zone);
  const fill = Number.isFinite(num(zone.fillOpacity)) ? num(zone.fillOpacity) : 0.06;
  const weight = Number.isFinite(num(zone.weight)) ? num(zone.weight) : 1.5;
  const pathOptions = useMemo(() => ({
    color,
    fillColor: color,
    fillOpacity: open ? Math.max(fill, 0.16) : fill,
    weight: open ? weight + 1 : weight,
    dashArray: open || zone.dashed === false ? null : '6 6',
    interactive: !!label,
  }), [color, fill, weight, open, zone.dashed, label]);
  const openRef = useRef(open);
  openRef.current = open;
  const handlers = useMemo(() => (label ? {
    click: (e) => { L.DomEvent.stopPropagation(e); onPick(zid, e.latlng); },
    mouseover: (e) => { if (!openRef.current) e.target.setStyle({ weight: weight + 1 }); },
    mouseout: (e) => { if (!openRef.current) e.target.setStyle({ weight }); },
  } : undefined), [label, onPick, zid, weight]);
  if (coords.length < 3) return null;
  return <Polygon positions={coords} pathOptions={pathOptions} interactive={!!label} eventHandlers={handlers} />;
});

/* ── Lasso: draw a shape over the map ───────────────────────────────── */
function LassoLayer({ map, onDone, onCancel }) {
  const lineRef = useRef(null);
  const draw = useRef(null); // { id, rect, pts: [[x, y]] }

  const paint = () => {
    const el = lineRef.current;
    if (!el) return;
    el.setAttribute('points', draw.current ? draw.current.pts.map(([x, y]) => `${x},${y}`).join(' ') : '');
  };

  // Map dragging off while drawing; back to how it was afterwards
  useEffect(() => {
    if (!map) return undefined;
    const handlers = [map.dragging, map.doubleClickZoom, map.boxZoom].filter(Boolean);
    const was = handlers.map(h => h.enabled());
    handlers.forEach(h => h.disable());
    return () => {
      handlers.forEach((h, i) => {
        if (!was[i]) return;
        try { h.enable(); } catch { /* the map was removed first */ }
      });
    };
  }, [map]);

  // Esc cancels (unless a dialog is open and owns the key)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      draw.current = null;
      paint();
      onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const local = (e, rect) => [Math.round(e.clientX - rect.left), Math.round(e.clientY - rect.top)];

  const onPointerDown = (e) => {
    if (!map || draw.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const rect = map.getContainer().getBoundingClientRect();
    draw.current = { id: e.pointerId, rect, pts: [local(e, rect)] };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture not supported */ }
    e.preventDefault();
    paint();
  };
  const onPointerMove = (e) => {
    const d = draw.current;
    if (!d || e.pointerId !== d.id) return;
    const p = local(e, d.rect);
    const last = d.pts[d.pts.length - 1];
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 4) return;
    d.pts.push(p);
    paint();
  };
  const onPointerUp = (e) => {
    const d = draw.current;
    if (!d || e.pointerId !== d.id) return;
    draw.current = null;
    paint();
    if (d.pts.length >= 3) {
      onDone(d.pts.map(([x, y]) => {
        const ll = map.containerPointToLatLng(L.point(x, y));
        return [ll.lat, ll.lng];
      }));
    } else {
      onCancel();
    }
  };
  const onPointerCancel = (e) => {
    if (draw.current && e.pointerId === draw.current.id) {
      draw.current = null;
      paint();
    }
  };

  return (
    <div
      className="lv-map-lasso"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="lv-map-lasso-svg" aria-hidden="true" focusable="false">
        <polyline ref={lineRef} className="lv-map-lasso-path" points="" />
      </svg>
    </div>
  );
}

/* ── Map style menu ─────────────────────────────────────────────────── */
function StyleMenu({ id, value, styles, onPick, onClose, triggerRef, t }) {
  const ref = useRef(null);

  useEffect(() => {
    const items = Array.from(ref.current ? ref.current.querySelectorAll('[role="menuitemradio"]') : []);
    const current = items.find(el => el.getAttribute('aria-checked') === 'true') || items[0];
    if (current) current.focus();
    const onDown = (e) => {
      if ((ref.current && ref.current.contains(e.target)) || (triggerRef.current && triggerRef.current.contains(e.target))) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose, triggerRef]);

  const onKeyDown = (e) => {
    const items = Array.from(ref.current.querySelectorAll('[role="menuitemradio"]'));
    const i = items.indexOf(document.activeElement);
    const go = (n) => {
      e.preventDefault();
      const el = items[(n + items.length) % items.length];
      if (el) el.focus();
    };
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break;
      case 'ArrowUp': go(i - 1); break;
      case 'Home': go(0); break;
      case 'End': go(items.length - 1); break;
      case 'Escape':
      case 'Esc':
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
        break;
      case 'Tab': onClose(false); break;
      default: break;
    }
  };

  const title = t('liveMap.room.map.style', 'Map style');
  return (
    <div ref={ref} id={id} className="lv-map-menu" role="menu" aria-label={title} onKeyDown={onKeyDown}>
      <p className="lv-map-menu-title" aria-hidden="true">{title}</p>
      {styles.map((s) => {
        const on = s === value;
        const [key, fallback] = STYLE_LABELS[s];
        return (
          <button
            key={s}
            type="button"
            role="menuitemradio"
            aria-checked={on}
            tabIndex={-1}
            className={`lv-map-menu-item${on ? ' is-on' : ''}`}
            onClick={() => { onPick(s); onClose(true); }}
          >
            <span className={`lv-map-swatch lv-map-swatch--${s}`} aria-hidden="true" />
            <span className="lv-map-menu-label">{t(key, fallback)}</span>
            {on && <Check className="lv-map-menu-check" width={18} height={18} strokeWidth={2} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/* ── Keep the control stack clear of the "Finish setting up" card ───── */
/**
 * The setup card and its pill sit at the top inline end, where the controls live. When one of them covers
 * the controls, the stack moves below it, or beside it when there is no room below. Returns null (stay put)
 * or { top } or { end } in px.
 */
function useAvoidSetup(rootRef, controlsRef, baseTop) {
  const [avoid, setAvoid] = useState(null);

  useEffect(() => {
    const root = rootRef.current;
    const stage = root && (root.closest('.lv-stage') || root.parentElement);
    if (!root || !stage) return undefined;
    let raf = 0;
    let watched = null;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null;

    const measure = () => {
      const setup = stage.querySelector(':scope > .lv-setup:not(.is-sheet), :scope > .lv-setup-pill');
      if (ro && setup !== watched) {
        if (watched) ro.unobserve(watched);
        if (setup) ro.observe(setup);
        watched = setup;
      }
      const ctl = controlsRef.current;
      if (!setup || !ctl) { setAvoid(prev => (prev ? null : prev)); return; }
      const r = root.getBoundingClientRect();
      const s = setup.getBoundingClientRect();
      const c = ctl.getBoundingClientRect();
      if (!r.width || !s.width || !s.height || !c.width) { setAvoid(prev => (prev ? null : prev)); return; }
      const rtl = getComputedStyle(root).direction === 'rtl';
      const gap = parseFloat(getComputedStyle(root).getPropertyValue('--lv-gap')) || 16;
      const colStart = rtl ? r.left + gap : r.right - gap - c.width;
      const colEnd = colStart + c.width;
      const top = r.top + baseTop;
      const overlapX = s.left < colEnd && s.right > colStart;
      const overlapY = s.top < top + c.height && s.bottom > top;
      let next = null;
      if (overlapX && overlapY) {
        const below = Math.ceil(s.bottom - r.top + 12);
        if (below + c.height <= r.height - gap) next = { top: below };
        else next = { end: Math.ceil(rtl ? s.right - r.left + 12 : r.right - s.left + 12) };
      }
      setAvoid(prev => {
        if (!prev && !next) return prev;
        if (prev && next && prev.top === next.top && prev.end === next.end) return prev;
        return next;
      });
    };
    function schedule() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    }

    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null;
    if (mo) mo.observe(stage, { childList: true });
    if (ro) ro.observe(root);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      if (mo) mo.disconnect();
      if (ro) ro.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [rootRef, controlsRef, baseTop]);

  return avoid;
}

/* ── MapCanvas ──────────────────────────────────────────────────────── */
export default function MapCanvas({
  center,
  zoom,
  mapStyle = DEFAULT_STYLE,
  onMapStyle,
  drivers = [],
  selectedDriverId = null,
  onSelectDriver,
  pins = [],
  onPinClick,
  places = [],
  onPlaceClick,
  activePlaceId = null,
  routes = [],
  showRoutes = true,
  sampleRoute = null,
  flyTo = null,
  fitPoints = [],
  lasso = false,
  onLasso,
  onLassoCancel,
  isFullscreen = false,
  onToggleFullscreen,
  controlsTop,
  // Optional (Dispatch only; the Live map and the Dashboard card leave it out and draw nothing new):
  // [{ id, coords: [[lat, lng], ...], color, label, fillOpacity, weight, dashed }]
  zones = [],
}) {
  const { t, i18n } = useTranslation();
  const rtl = isRtlLang(i18n.language);
  const rootRef = useRef(null);
  const controlsRef = useRef(null);
  const styleBtnRef = useRef(null);
  const menuId = useId();
  const [map, setMap] = useState(null);

  // Zone names on a click: { at: [lat, lng], ids } of the zones under the clicked point, or null
  const [zoneTag, setZoneTag] = useState(null);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const pickZone = useCallback((zid, latlng) => {
    setZoneTag((prev) => {
      if (prev && prev.ids.includes(zid)) return null; // the same zone again hides the names
      const ids = [];
      (Array.isArray(zonesRef.current) ? zonesRef.current : []).forEach((z, i) => {
        if (!zoneLabel(z) || !Array.isArray(z.coords)) return;
        const ring = cleanPoints(z.coords);
        if (ring.length > 2 && pointInRing(latlng.lat, latlng.lng, ring)) ids.push(z.id ?? i);
      });
      if (!ids.includes(zid)) ids.unshift(zid);
      return { at: [latlng.lat, latlng.lng], ids };
    });
  }, []);
  const tagZones = useMemo(() => {
    if (!zoneTag || !Array.isArray(zones)) return [];
    const byId = new Map();
    zones.forEach((z, i) => { if (z && zoneLabel(z)) byId.set(z.id ?? i, z); });
    return zoneTag.ids.map((id) => byId.get(id)).filter(Boolean);
  }, [zoneTag, zones]);
  // A click on the map or Esc hides the names
  useEffect(() => {
    if (!map || !zoneTag) return undefined;
    const close = () => setZoneTag(null);
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    map.on('click', close);
    document.addEventListener('keydown', onKey);
    return () => { map.off('click', close); document.removeEventListener('keydown', onKey); };
  }, [map, zoneTag]);

  // Initial view, read once
  const home = useRef(null);
  if (!home.current) {
    const z = num(zoom);
    home.current = {
      center: toLatLng(center) || FALLBACK_CENTER,
      zoom: Number.isFinite(z) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) : FALLBACK_ZOOM,
    };
  }

  // Latest callbacks, so marker handlers can stay stable
  const cb = useRef({});
  cb.current = { onSelectDriver, selectedDriverId, onPinClick, onPlaceClick, onLasso, onLassoCancel, onMapStyle, onToggleFullscreen };
  const fitPointsRef = useRef(fitPoints);
  fitPointsRef.current = fitPoints;

  // Light and Dark need CARTO's key; without it, or while CARTO is not serving it, they show Street (lib/mapTiles.js)
  const { style, styles } = useMapTiles(mapStyle);
  const tile = TILES[style];

  /* ── Callbacks used by markers, routes and the lasso ── */
  const pickDriver = useCallback((id) => {
    const { onSelectDriver: fn, selectedDriverId: current } = cb.current;
    if (!fn) return;
    const isOn = current != null && String(current) === String(id);
    fn(isOn ? null : id);
  }, []);
  const pickRoute = useCallback((id) => {
    const { onSelectDriver: fn, selectedDriverId: current } = cb.current;
    if (fn && (current == null || String(current) !== String(id))) fn(id);
  }, []);
  const pickPin = useCallback((pin, ev) => {
    if (cb.current.onPinClick) cb.current.onPinClick(pin, ev);
  }, []);
  const pickPlace = useCallback((place) => {
    if (cb.current.onPlaceClick) cb.current.onPlaceClick(place);
  }, []);
  const lassoDone = useCallback((polygon) => {
    if (cb.current.onLasso) cb.current.onLasso(polygon);
  }, []);
  const lassoCancel = useCallback(() => {
    if (cb.current.onLassoCancel) cb.current.onLassoCancel();
  }, []);

  /* ── The map container: name it for screen readers ── */
  useEffect(() => {
    if (!map) return;
    const el = map.getContainer();
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', t('liveMap.room.map.label', 'Map of drivers and orders'));
  }, [map, t]);

  /* ── Zoom level for the zoom buttons ── */
  const [zoomNow, setZoomNow] = useState(home.current.zoom);
  useEffect(() => {
    if (!map) return undefined;
    const sync = () => setZoomNow(map.getZoom());
    sync();
    map.on('zoomend', sync);
    return () => { map.off('zoomend', sync); };
  }, [map]);

  /* ── Did the dispatcher move the map already? (then the first fit is skipped) ── */
  const auto = useRef({ done: false, userMoved: false });
  useEffect(() => {
    if (!map) return undefined;
    const el = map.getContainer();
    const mark = () => { auto.current.userMoved = true; };
    const events = ['pointerdown', 'wheel', 'keydown', 'touchstart'];
    events.forEach(ev => el.addEventListener(ev, mark, { passive: true }));
    return () => events.forEach(ev => el.removeEventListener(ev, mark));
  }, [map]);

  /* ── Resize: keep Leaflet in step with the container (panels, full screen, window) ── */
  const [sizeTick, setSizeTick] = useState(0);
  useEffect(() => {
    if (!map) return undefined;
    const el = map.getContainer();
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        try { map.invalidateSize(); } catch { return; }
        if (!auto.current.done) setSizeTick(n => n + 1);
      });
    };
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(el);
    } else {
      window.addEventListener('resize', onResize);
    }
    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', onResize);
    };
  }, [map]);

  /* ── Fit and fly, leaving room for the cards that cover the map ── */
  const cover = useCallback(() => measureCover(rootRef.current, map ? map.getContainer() : null), [map]);

  const centerFor = useCallback((latlng, z) => {
    const c = cover();
    const dx = (c.left - c.right) / 2;
    const dy = (c.top - c.bottom) / 2;
    if (!dx && !dy) return L.latLng(latlng);
    return map.unproject(map.project(L.latLng(latlng), z).subtract([dx, dy]), z);
  }, [map, cover]);

  const fitAll = useCallback((animate) => {
    if (!map) return;
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const anim = !!animate && !reducedMotion();
    const pts = cleanPoints(fitPointsRef.current);
    if (!pts.length) {
      map.setView(home.current.center, home.current.zoom, { animate: anim });
      return;
    }
    const bounds = L.latLngBounds(pts);
    if (pts.length === 1 || bounds.getNorthEast().equals(bounds.getSouthWest())) {
      const z = Math.max(map.getZoom(), FIT_MAX_ZOOM);
      map.setView(centerFor(pts[0], z), z, { animate: anim });
      return;
    }
    const c = cover();
    let padL = FIT_PADDING + c.left;
    let padR = FIT_PADDING + c.right;
    let padT = FIT_PADDING + c.top;
    let padB = FIT_PADDING + c.bottom;
    // A small map (phones, split screens): keep at least 80 px to fit into
    if (padL + padR > size.x - 80) { padL = Math.min(FIT_PADDING, size.x / 4); padR = padL; }
    if (padT + padB > size.y - 80) { padT = Math.min(FIT_PADDING, size.y / 4); padB = padT; }
    map.fitBounds(bounds, {
      paddingTopLeft: [padL, padT],
      paddingBottomRight: [padR, padB],
      maxZoom: FIT_MAX_ZOOM,
      animate: anim,
    });
  }, [map, cover, centerFor]);

  // First fit: once, when there are 2+ points, unless the dispatcher already moved the map.
  // Waits a moment so drivers and orders that load together are fitted together.
  const fitList = cleanPoints(fitPoints);
  let sumLat = 0;
  let sumLng = 0;
  fitList.forEach(([la, lo]) => { sumLat += la; sumLng += lo; });
  const fitSig = `${fitList.length}:${sumLat.toFixed(3)}:${sumLng.toFixed(3)}`;
  useEffect(() => {
    if (!map || auto.current.done || fitList.length < 2) return undefined;
    const timer = setTimeout(() => {
      if (auto.current.done) return;
      if (auto.current.userMoved) { auto.current.done = true; return; }
      const size = map.getSize();
      if (!size.x || !size.y) return; // tried again after the next resize
      auto.current.done = true;
      fitAll(false);
    }, 350);
    return () => clearTimeout(timer);
    // fitSig stands for fitPoints
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitSig, sizeTick, fitAll]);

  // Fly when the key changes
  const lastFly = useRef(null);
  useEffect(() => {
    if (!map || !flyTo || flyTo.key == null || flyTo.key === lastFly.current) return;
    const target = toLatLng([flyTo.lat, flyTo.lng]);
    if (!target) return;
    lastFly.current = flyTo.key;
    auto.current.userMoved = true;
    const zRaw = num(flyTo.zoom);
    const z = Number.isFinite(zRaw) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zRaw)) : map.getZoom();
    const size = map.getSize();
    const at = centerFor(target, z);
    if (!size.x || !size.y || reducedMotion()) map.setView(at, z, { animate: false });
    else map.flyTo(at, z, { duration: FLY_SECONDS });
  }, [map, flyTo, centerFor]);

  /* ── Tiles: notice when they keep failing ── */
  const [tileKey, setTileKey] = useState(0);
  const [tileTrouble, setTileTrouble] = useState(false);
  const tileStats = useRef({ errors: 0, trouble: false });
  const tileHandlers = useMemo(() => ({
    tileerror: () => {
      const s = tileStats.current;
      s.errors += 1;
      if (!s.trouble && s.errors >= 6) { s.trouble = true; setTileTrouble(true); }
    },
    tileload: () => {
      const s = tileStats.current;
      s.errors = 0;
      if (s.trouble) { s.trouble = false; setTileTrouble(false); }
    },
  }), []);
  useEffect(() => {
    tileStats.current = { errors: 0, trouble: false };
    setTileTrouble(false);
  }, [style, tileKey]);

  /* ── Style menu ── */
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback((focusTrigger) => {
    setMenuOpen(false);
    if (focusTrigger && styleBtnRef.current) styleBtnRef.current.focus();
  }, []);
  const pickStyle = useCallback((s) => {
    if (cb.current.onMapStyle) cb.current.onMapStyle(s);
  }, []);
  useEffect(() => { if (lasso) setMenuOpen(false); }, [lasso]);

  /* ── Control stack position ── */
  const baseTop = Number.isFinite(num(controlsTop)) ? num(controlsTop) : 16;
  const avoid = useAvoidSetup(rootRef, controlsRef, baseTop);
  const controlsStyle = { insetBlockStart: avoid && avoid.top != null ? Math.max(baseTop, avoid.top) : baseTop };
  if (avoid && avoid.end != null) controlsStyle.insetInlineEnd = avoid.end;

  /* ── What to draw ── */
  const selKey = selectedDriverId == null ? null : String(selectedDriverId);
  const shownDrivers = (Array.isArray(drivers) ? drivers : []).filter(d => d && validGPS(d.last_lat, d.last_lng));
  const shownPins = (Array.isArray(pins) ? pins : []).filter(p => p && validGPS(p.lat, p.lng));
  const shownPlaces = (Array.isArray(places) ? places : []).filter(p => p && p.id != null && validGPS(p.lat, p.lng));
  const activePlace = activePlaceId == null || activePlaceId === '' ? null : String(activePlaceId);
  const names = {};
  (Array.isArray(drivers) ? drivers : []).forEach((d) => { if (d) names[String(d.id)] = d.full_name || ''; });
  const routeList = showRoutes && Array.isArray(routes) ? routes.filter(r => r && Array.isArray(r.coords) && r.coords.length > 1) : [];
  const selectedHasRoute = selKey != null && routeList.some(r => String(r.driverId) === selKey);
  const orderedRoutes = selectedHasRoute
    ? [...routeList.filter(r => String(r.driverId) !== selKey), ...routeList.filter(r => String(r.driverId) === selKey)]
    : routeList;
  // Memoised: a new array on every render would make react-leaflet redraw the line each time
  const sampleCoords = useMemo(() => cleanPoints(sampleRoute), [sampleRoute]);

  /* ── Controls ── */
  // Hidden where the Fullscreen API is missing (iPhone Safari), unless the page is already full screen
  const canFullscreen = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  const showFullscreen = typeof onToggleFullscreen === 'function' && (canFullscreen || isFullscreen);
  const minZoom = map ? map.getMinZoom() : MIN_ZOOM;
  const maxZoom = map ? map.getMaxZoom() : MAX_ZOOM;

  const zoomBy = (delta) => {
    if (!map) return;
    auto.current.userMoved = true;
    if (delta > 0) map.zoomIn(1, { animate: !reducedMotion() });
    else map.zoomOut(1, { animate: !reducedMotion() });
  };
  const onFit = () => {
    auto.current.userMoved = true;
    auto.current.done = true;
    fitAll(true);
  };

  const labels = {
    style: t('liveMap.room.map.style', 'Map style'),
    fit: t('liveMap.room.map.fit', 'Fit everything'),
    zoomIn: t('liveMap.room.map.zoom_in', 'Zoom in'),
    zoomOut: t('liveMap.room.map.zoom_out', 'Zoom out'),
    fullscreen: isFullscreen
      ? t('liveMap.room.map.exit_fullscreen', 'Exit full screen')
      : t('liveMap.room.map.fullscreen', 'Full screen'),
    lassoHint: t('liveMap.room.map.lasso_hint', 'Draw around the orders you want to select'),
    lassoCancel: t('liveMap.room.map.lasso_cancel', 'Cancel'),
    tiles: t('liveMap.room.map.tiles_failed', 'The map could not load. Check your connection.'),
    retry: t('liveMap.room.map.tiles_retry', 'Try again'),
  };
  let liveText = '';
  if (lasso) liveText = labels.lassoHint;
  else if (tileTrouble) liveText = labels.tiles;

  return (
    <div ref={rootRef} className={`lv-map lv-map--${style}${lasso ? ' is-lasso' : ''}`}>
      <div className="lv-map-canvas" dir="ltr">
        <MapContainer
          ref={setMap}
          className="lv-map-leaflet"
          center={home.current.center}
          zoom={home.current.zoom}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          zoomControl={false}
          attributionControl={false}
          boxZoom={false}
        >
          <AttributionControl position={rtl ? 'bottomleft' : 'bottomright'} />
          <TileLayer
            key={`${style}:${tileKey}`}
            url={tile.url}
            attribution={tile.attribution}
            subdomains={tile.subdomains}
            maxNativeZoom={tile.maxNativeZoom}
            maxZoom={MAX_ZOOM}
            eventHandlers={tileHandlers}
          />

          {Array.isArray(zones) && zones.map((z, i) => (z && Array.isArray(z.coords) && z.coords.length > 2
            ? <ZoneShape key={`zone:${z.id ?? i}`} zone={z} zid={z.id ?? i} open={!!zoneTag && zoneTag.ids.includes(z.id ?? i)} onPick={pickZone} />
            : null))}
          {tagZones.length > 0 && (
            <CircleMarker key={`zonetag:${zoneTag.at.join(',')}`} center={zoneTag.at} radius={1}
              pathOptions={{ stroke: false, fill: false }} interactive={false}>
              <Tooltip permanent direction="top" offset={[0, -4]} className="lv-map-tip lv-map-zone-pop" opacity={1}>
                {tagZones.slice(0, 5).map((z, i) => (
                  <span key={`${z.id ?? i}`} className="lv-map-zone-row" dir={rtl ? 'rtl' : 'ltr'}>
                    <i style={{ background: z.color || NAVY }} aria-hidden="true" />
                    <span dir="auto">{zoneLabel(z)}</span>
                  </span>
                ))}
                {tagZones.length > 5 && <span className="lv-map-zone-more" dir="ltr">+{tagZones.length - 5}</span>}
              </Tooltip>
            </CircleMarker>
          )}

          {sampleCoords.length > 1 && (
            <Polyline positions={sampleCoords} pathOptions={SAMPLE_ROUTE_STYLE} interactive={false} />
          )}

          {orderedRoutes.map((r) => {
            const id = String(r.driverId);
            const selected = selKey != null && id === selKey;
            return (
              <RouteLine
                key={`route:${id}`}
                route={r}
                selected={selected}
                dimmed={selectedHasRoute && !selected}
                driverName={names[id] || ''}
                stack={orderedRoutes.length}
                onPick={pickRoute}
                t={t}
              />
            );
          })}

          {shownPlaces.map(p => (
            <PlaceMarker
              key={`place:${p.id}`}
              place={p}
              active={activePlace != null && String(p.id) === activePlace}
              onPick={pickPlace}
              t={t}
            />
          ))}

          {shownPins.map(p => (
            <PinMarker key={`${p.kind}:${p.id}`} pin={p} onPick={pickPin} />
          ))}

          {shownDrivers.map(d => (
            <DriverMarker
              key={`driver:${d.id}`}
              driver={d}
              selected={selKey != null && String(d.id) === selKey}
              onPick={pickDriver}
              t={t}
            />
          ))}
        </MapContainer>
      </div>

      {lasso && map && <LassoLayer map={map} onDone={lassoDone} onCancel={lassoCancel} />}

      <div
        ref={controlsRef}
        className="lv-map-controls"
        style={controlsStyle}
        data-tour="map-controls"
        role="group"
        aria-label={t('liveMap.room.map.controls', 'Map controls')}
      >
        {typeof onMapStyle === 'function' && (
          <div className="lv-map-ctl-wrap">
            <button
              ref={styleBtnRef}
              type="button"
              className={`lv-map-ctl${menuOpen ? ' is-on' : ''}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              aria-label={labels.style}
              title={labels.style}
              onClick={() => setMenuOpen(o => !o)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setMenuOpen(true); }
              }}
            >
              <MapIcon width={20} height={20} strokeWidth={1.7} aria-hidden="true" />
            </button>
            {menuOpen && (
              <StyleMenu id={menuId} value={style} styles={styles} onPick={pickStyle} onClose={closeMenu} triggerRef={styleBtnRef} t={t} />
            )}
          </div>
        )}

        <button type="button" className="lv-map-ctl" aria-label={labels.fit} title={labels.fit} onClick={onFit} disabled={!map}>
          <ScaleFrameReduce width={20} height={20} strokeWidth={1.7} aria-hidden="true" />
        </button>

        <div className="lv-map-ctl-group lv-map-zoom">
          <button
            type="button"
            className="lv-map-ctl"
            aria-label={labels.zoomIn}
            title={labels.zoomIn}
            onClick={() => zoomBy(1)}
            disabled={!map || zoomNow >= maxZoom}
          >
            <Plus width={20} height={20} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="lv-map-ctl"
            aria-label={labels.zoomOut}
            title={labels.zoomOut}
            onClick={() => zoomBy(-1)}
            disabled={!map || zoomNow <= minZoom}
          >
            <Minus width={20} height={20} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        {showFullscreen && (
          <button
            type="button"
            className={`lv-map-ctl${isFullscreen ? ' is-on' : ''}`}
            aria-label={labels.fullscreen}
            title={labels.fullscreen}
            onClick={() => { if (cb.current.onToggleFullscreen) cb.current.onToggleFullscreen(); }}
          >
            {isFullscreen
              ? <Collapse width={20} height={20} strokeWidth={1.7} aria-hidden="true" />
              : <Expand width={20} height={20} strokeWidth={1.7} aria-hidden="true" />}
          </button>
        )}
      </div>

      {(lasso || tileTrouble) && (
        <div className="lv-map-notices">
          {lasso && (
            <div className="lv-map-hint">
              <span className="lv-map-hint-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false">
                  <path d="M12 4.5c4.4 0 8 2.3 8 5.2s-3.6 5.2-8 5.2-8-2.3-8-5.2 3.6-5.2 8-5.2Z" strokeDasharray="2.6 2.6" />
                  <path d="M8.2 14.2c-.9 1.5-.5 3.3 1 4.1 1.2.7 1.8 1.7 1.8 2.7" />
                </svg>
              </span>
              <span className="lv-map-hint-text">{labels.lassoHint}</span>
              <button type="button" className="lv-btn lv-btn--outline lv-btn--sm lv-map-hint-btn" onClick={lassoCancel}>
                {labels.lassoCancel}
              </button>
            </div>
          )}
          {tileTrouble && (
            <div className="lv-map-hint lv-map-hint--warn">
              <span className="lv-map-hint-icon" aria-hidden="true">
                <WarningTriangle width={18} height={18} strokeWidth={1.8} />
              </span>
              <span className="lv-map-hint-text">{labels.tiles}</span>
              <button type="button" className="lv-btn lv-btn--outline lv-btn--sm lv-map-hint-btn" onClick={() => setTileKey(k => k + 1)}>
                {labels.retry}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="lv-map-sr" role="status" aria-live="polite">{liveText}</div>
    </div>
  );
}
