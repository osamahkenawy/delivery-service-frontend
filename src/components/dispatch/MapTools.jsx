/**
 * Dispatch's map tools (release 1.7c, Figma 01b 150:3226 and 01c 151:3563).
 * - MapToolbar: Select, Draw area, Map options (on the map, top left).
 * - DrawArea: click points on the map to outline an area; double click, Enter or Done closes it, Escape cancels,
 *   Backspace takes the last point off. Drawn on the map itself, so the page doesn't redraw for every point.
 * - AreaBar: "5 orders in this area · 4 not assigned · 1 with Fatima" and Clear; the orders are selected, so the
 *   usual bar (assign, labels, run sheet, status) works on them.
 * - Map options: what order pins and drivers show, the zones with their prices, warehouses, the map style. Kept
 *   in this browser (localStorage).
 * Helpers: pointInPolygon, circlePolygon, zoneShape, labeledIcon.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import { CheckCircle, EditPencil, Filter, Xmark } from 'iconoir-react';
import './MapTools.css';

export const MAP_OPTION_DEFAULTS = { orderTag: 'due', driverTag: 'photo', zones: true, warehouses: true, style: 'street' };
const STORE = 'dsp.mapOptions';
const ORDER_TAGS = ['due', 'number', 'customer'];
const DRIVER_TAGS = ['photo', 'vehicle', 'name'];
const STYLES = ['street', 'light', 'dark', 'satellite'];

/** The map options, kept in this browser */
export function useMapOptions() {
  const [opts, setOpts] = useState(() => {
    try { return { ...MAP_OPTION_DEFAULTS, ...(JSON.parse(localStorage.getItem(STORE) || '{}') || {}) }; } catch { return { ...MAP_OPTION_DEFAULTS }; }
  });
  const set = (patch) => setOpts(prev => {
    const next = { ...prev, ...patch };
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* private window */ }
    return next;
  });
  return [opts, set];
}

/** Ray casting on [lat, lng] pairs */
export function pointInPolygon(lat, lng, poly) {
  if (!Array.isArray(poly) || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

/** A circle (centre and metres) as a polygon of 48 points */
export function circlePolygon(lat, lng, meters, n = 48) {
  const out = [];
  const dLat = meters / 111320;
  const dLng = meters / (111320 * Math.cos((lat * Math.PI) / 180) || 1);
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push([lat + dLat * Math.sin(a), lng + dLng * Math.cos(a)]);
  }
  return out;
}

/** A zone's outline: its polygon, else its circle; null when it has neither */
export function zoneShape(z) {
  let poly = z.polygon;
  if (typeof poly === 'string') { try { poly = JSON.parse(poly); } catch { poly = null; } }
  if (Array.isArray(poly) && poly.length >= 3) {
    const pts = poly.map(p => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [Number(p.lat), Number(p.lng)])).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length >= 3) return pts;
  }
  const lat = Number(z.center_lat), lng = Number(z.center_lng), r = Number(z.radius);
  return Number.isFinite(lat) && Number.isFinite(lng) && r > 0 ? circlePolygon(lat, lng, r) : null;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iconCache = new Map();
/** A pin with a small label next to it (the pin's own icon underneath), cached so pins aren't rebuilt each render */
export function labeledIcon(base, text, tone = '') {
  if (!text || !base?.options) return base;
  const key = `${base.options.html?.length}|${base.options.className}|${text}|${tone}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const icon = L.divIcon({
    html: `<div class="mpt-pin">${base.options.html || ''}<span class="mpt-tag${tone ? ` ${tone}` : ''}">${esc(text)}</span></div>`,
    iconSize: base.options.iconSize, iconAnchor: base.options.iconAnchor, popupAnchor: base.options.popupAnchor,
    className: base.options.className || 'custom-map-marker',
  });
  if (iconCache.size > 2000) iconCache.clear();
  iconCache.set(key, icon);
  return icon;
}
/** A driver pin with their initials (Drivers show: photo and name) */
export function initialsIcon(name, text) {
  const ini = String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const key = `ini|${ini}|${text}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const icon = L.divIcon({
    html: `<div class="mpt-pin"><span class="mpt-ini">${esc(ini)}</span>${text ? `<span class="mpt-tag is-driver">${esc(text)}</span>` : ''}</div>`,
    iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14], className: 'custom-map-marker',
  });
  iconCache.set(key, icon);
  return icon;
}

/** Select · Draw area · Map options, and the options popover */
export function MapToolbar({ tool, setTool, opts, setOpts }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key); };
  }, [open]);
  const radio = (group, value, list) => (
    <div className="mpt-group" role="radiogroup" aria-label={t(`mapTools.${group}`)}>
      <h4>{t(`mapTools.${group}`)}</h4>
      {list.map(v => (
        <label key={v} className="mpt-radio">
          <input type="radio" name={`mpt-${group}`} checked={value === v} onChange={() => setOpts({ [group === 'order_pins' ? 'orderTag' : 'driverTag']: v })} />
          <span>{t(`mapTools.${group}_${v}`)}</span>
        </label>
      ))}
    </div>
  );
  const toggle = (key, label) => (
    <label className="mpt-toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={!!opts[key]} onChange={() => setOpts({ [key]: !opts[key] })} />
      <i aria-hidden="true" />
    </label>
  );
  return (
    <div className="mpt-bar" ref={ref}>
      <button type="button" className={tool === 'select' ? 'on' : ''} aria-pressed={tool === 'select'} onClick={() => setTool('select')}>
        <CheckCircle width={15} height={15} aria-hidden="true" /> {t('mapTools.select', 'Select')}
      </button>
      <button type="button" className={tool === 'draw' ? 'on' : ''} aria-pressed={tool === 'draw'} onClick={() => setTool(tool === 'draw' ? 'select' : 'draw')}>
        <EditPencil width={15} height={15} aria-hidden="true" /> {t('mapTools.draw', 'Draw area')}
      </button>
      <button type="button" className={open ? 'on' : ''} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <Filter width={15} height={15} aria-hidden="true" /> {t('mapTools.options', 'Map options')}
      </button>
      {open && (
        <div className="mpt-pop" role="dialog" aria-label={t('mapTools.options', 'Map options')}>
          {radio('order_pins', opts.orderTag, ORDER_TAGS)}
          {radio('drivers', opts.driverTag, DRIVER_TAGS)}
          <div className="mpt-group">
            <h4>{t('mapTools.on_map', 'On the map')}</h4>
            {toggle('zones', t('mapTools.zones', 'Zones and their prices'))}
            {toggle('warehouses', t('mapTools.warehouses', 'Warehouses (with waiting counts)'))}
            <div className="mpt-later"><span>{t('mapTools.traffic', 'Traffic')}</span><em>{t('mapTools.later', 'Coming later')}</em></div>
          </div>
          <div className="mpt-group">
            <h4>{t('mapTools.style', 'Map style')}</h4>
            <div className="mpt-chips">
              {STYLES.map(v => (
                <button key={v} type="button" className={opts.style === v ? 'on' : ''} aria-pressed={opts.style === v} onClick={() => setOpts({ style: v })}>
                  {t(`mapTools.style_${v}`)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Drawing an area on the map (mapRef: MapView's ref with getMap) */
export function DrawArea({ mapRef, onDone, onCancel }) {
  const { t } = useTranslation();
  const [count, setCount] = useState(0);
  const finishRef = useRef(() => {});
  useEffect(() => {
    const map = mapRef.current?.getMap?.();
    if (!map) return undefined;
    const pts = [];
    const style = { color: '#244066', weight: 2, dashArray: '6 4', interactive: false };
    const line = L.polyline([], style).addTo(map);
    const poly = L.polygon([], { ...style, fillColor: '#244066', fillOpacity: 0.14 }).addTo(map);
    const dots = L.layerGroup().addTo(map);
    const box = map.getContainer();
    box.classList.add('mpt-drawing');
    map.doubleClickZoom.disable();
    const redraw = () => {
      line.setLatLngs(pts);
      poly.setLatLngs(pts.length >= 3 ? pts : []);
      dots.clearLayers();
      pts.forEach(p => L.circleMarker(p, { radius: 4, color: '#244066', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(dots));
      setCount(pts.length);
    };
    const finish = () => { if (pts.length >= 3) onDone(pts.map(p => [p[0], p[1]])); };
    finishRef.current = finish;
    const onClick = (e) => { pts.push([e.latlng.lat, e.latlng.lng]); redraw(); };
    const onDbl = () => finish();
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
      else if (e.key === 'Enter') finish();
      else if (e.key === 'Backspace' && pts.length && !/input|textarea|select/i.test(e.target?.tagName || '')) { e.preventDefault(); pts.pop(); redraw(); }
    };
    map.on('click', onClick);
    map.on('dblclick', onDbl);
    document.addEventListener('keydown', onKey);
    return () => {
      map.off('click', onClick); map.off('dblclick', onDbl);
      document.removeEventListener('keydown', onKey);
      map.removeLayer(line); map.removeLayer(poly); map.removeLayer(dots);
      box.classList.remove('mpt-drawing');
      map.doubleClickZoom.enable();
    };
  }, [mapRef]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mpt-hint" role="status">
      <span>{count < 3
        ? t('mapTools.draw_hint', 'Click on the map around the orders. Double click to finish.')
        : t('mapTools.draw_points', { count, defaultValue: '{{count}} points. Double click or press Done.' })}</span>
      <button type="button" className="mpt-hint-btn primary" disabled={count < 3} onClick={() => finishRef.current()}>{t('mapTools.done', 'Done')}</button>
      <button type="button" className="mpt-hint-btn" onClick={onCancel}>{t('common.cancel', 'Cancel')}</button>
    </div>
  );
}

/** What a drawn area holds, and Clear */
export function AreaBar({ summary, onClear }) {
  const { t } = useTranslation();
  const parts = [];
  if (summary.unassigned) parts.push(t('mapTools.not_assigned', { count: summary.unassigned, defaultValue: '{{count}} not assigned' }));
  if (summary.drivers.length === 1) parts.push(t('mapTools.with_driver', { count: summary.withDrivers, name: summary.drivers[0], defaultValue: '{{count}} with {{name}}' }));
  else if (summary.drivers.length > 1) parts.push(t('mapTools.with_drivers', { count: summary.withDrivers, drivers: summary.drivers.length, defaultValue: '{{count}} with {{drivers}} drivers' }));
  return (
    <div className="mpt-area" role="status">
      <div>
        <b>{t('mapTools.in_area', { count: summary.total, defaultValue: '{{count}} orders in this area' })}</b>
        {parts.length > 0 && <span>{parts.join(' · ')}</span>}
        {summary.total > 0 && <small>{t('mapTools.area_hint', 'They are selected: use the bar below to assign them or print labels.')}</small>}
      </div>
      <button type="button" className="mpt-hint-btn" onClick={onClear}><Xmark width={14} height={14} aria-hidden="true" /> {t('mapTools.clear', 'Clear')}</button>
    </div>
  );
}
