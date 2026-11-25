/**
 * The small map in the assign window: the picked driver (the live map's driver marker), each order's pickup (navy) and
 * drop off (coral, numbered when there are several), and a dashed line from the driver to where the job starts.
 * Same tiles as the live map (components/livemap/MapCanvas.jsx), in the style the person last chose there.
 * Loaded on demand (React.lazy) so the window opens without waiting for Leaflet. The map is a picture of what the
 * text already says: no keyboard stops, the box carries a label for screen readers.
 * Props: driver ({ lat, lng, tone, name } or null), orders ([{ pickup, drop, label }]), target ({ lat, lng } or null), label
 */
import { useEffect, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../livemap/lv-map.css';
import { TILES, useMapTiles } from '../../lib/mapTiles';

const savedStyle = () => { try { return localStorage.getItem('lv_map_style'); } catch { return null; } };

const TRUCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3V6a1 1 0 0 1 1-1h9v12m-4 0h6m4 0h2v-6h-8m0-5h5l3 5"/></svg>';
const SHOP_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<path d="M3 20V9.2a1 1 0 0 1 .55-.9l8-4a1 1 0 0 1 .9 0l8 4a1 1 0 0 1 .55.9V20"/><path d="M7 20v-7.5h10V20"/></svg>';
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);

const driverIcon = (tone) => L.divIcon({
  className: 'lv-map-icon lv-map-icon--round', iconSize: [38, 38], iconAnchor: [19, 19],
  html: `<div class="lv-map-drv lv-map-drv--${tone} is-selected"><span class="lv-map-drv-dot">${TRUCK_SVG}</span></div>`,
});
const pinIcon = (inner, pickup) => L.divIcon({
  className: 'lv-map-icon', iconSize: [26, 32], iconAnchor: [13, 32],
  html: `<div class="lv-map-pin lv-map-pin--waiting${pickup ? ' is-selected' : ''}"><span class="lv-map-pin-badge" aria-hidden="true">${inner}</span></div>`,
});

/** Fits every point once the window has its size, again when the points change, and again whenever the map's box gets a
 *  new size (phones show the driver pane only after a tap, so the map is first laid out while hidden, at 0 x 0) */
function Fit({ points }) {
  const map = useMap();
  const latest = useRef(points);
  latest.current = points;
  const key = points.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join('|');
  const go = () => {
    try { map.invalidateSize(); } catch { return; }
    const pts = latest.current;
    if (!pts.length) return;
    if (pts.length === 1) map.setView(pts[0], 14, { animate: false });
    else map.fitBounds(L.latLngBounds(pts), { padding: [34, 34], maxZoom: 15, animate: false });
  };
  useEffect(() => {
    go();
    const timer = setTimeout(go, 260); // after the window's opening animation
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  useEffect(() => {
    const el = map.getContainer();
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let last = `${el.clientWidth}x${el.clientHeight}`;
    const ro = new ResizeObserver(() => {
      const now = `${el.clientWidth}x${el.clientHeight}`;
      if (now === last) return;
      last = now;
      if (el.clientWidth && el.clientHeight) go();
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  return null;
}

export default function AssignWindowMap({ driver = null, orders = [], target = null, label = '' }) {
  const { style } = useMapTiles(savedStyle()); // Light and Dark show Street without CARTO's key (lib/mapTiles.js)
  const tile = TILES[style];
  const several = orders.length > 1;
  const marks = useMemo(() => {
    const out = [];
    const seen = new Set();
    orders.forEach((o, i) => {
      if (o.pickup) {
        const k = `${o.pickup.lat.toFixed(5)},${o.pickup.lng.toFixed(5)}`;
        if (!seen.has(k)) { seen.add(k); out.push({ key: `p${i}`, at: [o.pickup.lat, o.pickup.lng], icon: pinIcon(SHOP_SVG, true) }); }
      }
      if (o.drop) out.push({ key: `d${i}`, at: [o.drop.lat, o.drop.lng], icon: pinIcon(several ? esc(i + 1) : '&#9679;', false) });
    });
    return out;
  }, [orders, several]);
  const points = useMemo(() => {
    const pts = marks.map((m) => m.at);
    if (driver) pts.push([driver.lat, driver.lng]);
    return pts;
  }, [marks, driver]);
  const dIcon = useMemo(() => (driver ? driverIcon(driver.tone || 'offline') : null), [driver?.tone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!points.length) return null;
  return (
    <div className="asw-map" dir="ltr" role="img" aria-label={label}>
      <div className="lv-map">
        <MapContainer className="lv-map-leaflet" center={points[0]} zoom={13} zoomControl={false} keyboard={false}
          scrollWheelZoom={false} attributionControl preferCanvas={false} style={{ width: '100%', height: '100%' }}>
          <TileLayer key={style} url={tile.url} attribution={tile.attribution} subdomains={tile.subdomains} maxNativeZoom={19} maxZoom={19} />
          <Fit points={points} />
          {driver && target && (
            <Polyline positions={[[driver.lat, driver.lng], [target.lat, target.lng]]} interactive={false}
              pathOptions={{ color: '#244066', weight: 2.5, opacity: 0.75, dashArray: '5 7', lineCap: 'round' }} />
          )}
          {marks.map((m) => <Marker key={m.key} position={m.at} icon={m.icon} interactive={false} keyboard={false} />)}
          {driver && <Marker position={[driver.lat, driver.lng]} icon={dIcon} interactive={false} keyboard={false} zIndexOffset={1000} />}
        </MapContainer>
      </div>
    </div>
  );
}
