/**
 * TrackMap: one order on the map (Nov 18 2026; Figma "Simplify · Tracking" K2 and K4, made from the customer tracking
 * page's parts): the drop off as a navy house, the pickup as a shop while the parcel waits there, the driver as a coral
 * van with their name and road distance, and the road it takes (owner, Nov 18: "there is no route optimization? its shown
 * as line"): the driver's road to the door, or to the shop then on to the door, from the backend's OSRM as the live map
 * draws its driver lines. A dotted straight line only where no road route is found. A driver position older than 15
 * minutes keeps a faint dashed road. A failed order shows where the driver was. The map fits everything once per order,
 * and again when the road first arrives; Recenter fits it again. OpenStreetMap tiles, softened.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, AttributionControl, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useTranslation } from 'react-i18next';
import { LocateFixed, Plus, Minus } from 'lucide-react';
import api from '../../../lib/api';
import { distanceKm, distanceText } from './journey';

// OpenStreetMap tiles, as the customer tracking page uses in production (CARTO's light tiles answered "API key required");
// Tracking.css softens them so the pins stand out
const TILE = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', // one host, as OpenStreetMap now asks (no a/b/c)
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
};
const svg = (paths) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const HOUSE = svg('<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>');
const STORE = svg('<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>');
const TRUCK = svg('<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>');
const MARK_X = svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');
const MARK_OK = svg('<path d="M20 6 9 17l-5-5"/>');

const icon = (cls, html, size) => L.divIcon({ className: 'trk-mk-wrap', html: `<div class="trk-mk ${cls}">${html}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2], tooltipAnchor: [0, -size / 2] });
const ICONS = {
  drop: icon('is-drop', HOUSE, 44),
  pickup: icon('is-pickup', STORE, 40),
  driver: icon('is-driver', TRUCK, 46),
  driverOld: icon('is-driver is-old', TRUCK, 46),
  failed: icon('is-event is-failed', MARK_X, 30),
  done: icon('is-event is-done', MARK_OK, 30),
};

// Line looks, set on the line itself (react-leaflet hands pathOptions to setStyle, which drops className)
const STYLE = {
  casing: { color: '#ffffff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' },
  go: { color: '#244066', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' },
  pickup: { color: '#7c3aed', weight: 5, opacity: 0.9, lineCap: 'round', lineJoin: 'round' },
  old: { color: '#64748b', weight: 4, opacity: 0.85, dashArray: '8 9', lineCap: 'round', lineJoin: 'round' },
  plan: { color: '#475569', weight: 4, opacity: 0.8, dashArray: '8 9', lineCap: 'round', lineJoin: 'round' },
  failed: { color: '#e11d48', weight: 3, opacity: 0.9, dashArray: '6 6', lineCap: 'round' },
};
const DOTTED = { dashArray: '1 10', weight: 4 }; // a straight line where no road route was found
const RETRY_MS = 60000;
const straight = (a, b) => [[a.lat, a.lng], [b.lat, b.lng]];

/**
 * The road from a to b (POST /api/routing/route, the backend's OSRM with its cache), asked again only when either end
 * moves about 100 m (3 decimals), so the 15 second refresh does not ask each time. The road on screen stays until the
 * next one arrives. Where no road route is found (outside the routing map, the service down) a straight line, road: false,
 * asked again a minute later. null until the first answer.
 */
function useRoad(a, b, on) {
  const key = on && a && b ? [a.lat, a.lng, b.lat, b.lng].map(v => Number(v).toFixed(3)).join(',') : '';
  const [route, setRoute] = useState(null);
  const [retry, setRetry] = useState(0);
  const ends = useRef({ a, b });
  ends.current = { a, b };
  useEffect(() => {
    if (!key) { setRoute(null); return undefined; }
    let cancelled = false;
    let timer = null;
    const { a: from, b: to } = ends.current;
    const fallback = () => {
      if (cancelled) return;
      setRoute({ key, coords: straight(from, to), road: false, km: null });
      timer = setTimeout(() => setRetry(n => n + 1), RETRY_MS);
    };
    api.post('/routing/route', { from_lat: from.lat, from_lng: from.lng, to_lat: to.lat, to_lng: to.lng })
      .then((r) => {
        if (cancelled) return;
        const coords = r?.success && Array.isArray(r.data?.polyline) && r.data.polyline.length > 1 ? r.data.polyline : null;
        if (coords) setRoute({ key, coords, road: true, km: Number(r.data.distance_km) || null, min: Number(r.data.duration_min) || null });
        else fallback();
      })
      .catch(fallback);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [key, retry]);
  return key ? route : null;
}

/** About 20 points of a long road, for fitting the map */
const sample = (coords) => {
  if (!Array.isArray(coords) || coords.length < 3) return (coords || []).map(c => ({ lat: c[0], lng: c[1] }));
  const step = Math.max(1, Math.floor(coords.length / 20));
  return coords.filter((_, i) => i % step === 0 || i === coords.length - 1).map(c => ({ lat: c[0], lng: c[1] }));
};

function Fit({ points, fitKey }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView([points[0].lat, points[0].lng], 15);
    // room for the drop off card on top and the note at the bottom, so neither covers a pin
    else map.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lng])), { paddingTopLeft: [56, 100], paddingBottomRight: [56, 100], maxZoom: 16 });
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/**
 * drop, pickup, driver, event: { lat, lng } or null. driver.live: the position is fresh. event.kind: failed | done.
 * line: 'to_drop' (the driver to the door), 'to_pickup' (the driver to the shop, then on to the door), 'plan' (shop to door).
 * driverName: the tag on the van (with the road distance); onRoad(km): the road distance of the driver's road, or null.
 */
export default function TrackMap({ orderId, drop, pickup, driver, event, line, driverName, onRoad, children }) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.dir() === 'rtl';
  const [again, setAgain] = useState(0);
  const [map, setMap] = useState(null);
  const goTo = line === 'to_pickup' ? pickup : line === 'to_drop' ? drop : null;
  const goRoad = useRoad(driver, goTo, !!driver && !!goTo);
  const planRoad = useRoad(pickup, drop, (line === 'plan' || line === 'to_pickup') && !!pickup && !!drop);
  const roadKm = goRoad?.road ? goRoad.km : null;
  useEffect(() => { onRoad?.(roadKm); }, [roadKm]); // eslint-disable-line react-hooks/exhaustive-deps

  const points = useMemo(() => [drop, pickup, driver, event].filter(Boolean), [drop, pickup, driver, event]);
  const fitPoints = useMemo(() => [...points, ...(goRoad?.road ? sample(goRoad.coords) : []), ...(planRoad?.road ? sample(planRoad.coords) : [])],
    [points, goRoad, planRoad]);
  const fitKey = `${orderId}|${drop ? 'd' : ''}${pickup ? 'p' : ''}${driver ? 'v' : ''}${event ? 'e' : ''}|${goRoad?.road ? 'r' : ''}${planRoad?.road ? 'q' : ''}|${again}`;
  const center = points[0] ? [points[0].lat, points[0].lng] : [25.2, 55.27];
  const goStyle = { ...(driver && !driver.live ? STYLE.old : line === 'to_pickup' ? STYLE.pickup : STYLE.go), ...(goRoad && !goRoad.road ? DOTTED : {}) };
  const planStyle = { ...STYLE.plan, ...(planRoad && !planRoad.road ? DOTTED : {}) };
  const km = goRoad?.road && goRoad.km != null ? goRoad.km : (driver && goTo ? distanceKm(driver, goTo) : null);
  const tag = driverName ? [driverName, km != null ? (line === 'to_pickup'
    ? t('trackPage.km_to_shop', { km: distanceText(t, km), defaultValue: '{{km}} to the shop' })
    : t('trackPage.km_away', { km: distanceText(t, km), defaultValue: '{{km}} away' })) : ''].filter(Boolean).join(' · ') : null;

  return (
    <div className="trk-map">
      <div className="trk-map-canvas" dir="ltr">
        <MapContainer ref={setMap} center={center} zoom={13} zoomControl={false} scrollWheelZoom={false} attributionControl={false} className="trk-map-leaflet">
          {/* the credits sit on the side the map note leaves free */}
          <AttributionControl position={rtl ? 'bottomleft' : 'bottomright'} prefix={false} />
          <TileLayer url={TILE.url} attribution={TILE.attribution} maxZoom={19} />
          <Fit points={fitPoints} fitKey={fitKey} />
          {/* every road gets a white edge, so it reads on the busy map */}
          {planRoad?.road && <Polyline positions={planRoad.coords} pathOptions={STYLE.casing} interactive={false} />}
          {planRoad && <Polyline positions={planRoad.coords} pathOptions={planStyle} interactive={false} />}
          {goRoad?.road && <Polyline positions={goRoad.coords} pathOptions={STYLE.casing} interactive={false} />}
          {goRoad && <Polyline positions={goRoad.coords} pathOptions={goStyle} interactive={false} />}
          {event && drop && <Polyline positions={straight(event, drop)} pathOptions={STYLE.failed} interactive={false} />}
          {pickup && <Marker position={[pickup.lat, pickup.lng]} icon={ICONS.pickup} keyboard={false} title={t('trackPage.map_pickup', 'Pickup')} />}
          {drop && <Marker position={[drop.lat, drop.lng]} icon={ICONS.drop} keyboard={false} title={t('trackPage.map_drop', 'Drop off')} />}
          {event && <Marker position={[event.lat, event.lng]} icon={event.kind === 'failed' ? ICONS.failed : ICONS.done} keyboard={false} zIndexOffset={300} />}
          {driver && (
            <Marker position={[driver.lat, driver.lng]} icon={driver.live ? ICONS.driver : ICONS.driverOld} keyboard={false} zIndexOffset={600}>
              {tag && <Tooltip permanent direction="top" offset={[0, -24]} className="trk-map-tag">{tag}</Tooltip>}
            </Marker>
          )}
        </MapContainer>
      </div>
      <div className="trk-map-ctrls">
        <button type="button" onClick={() => map?.zoomIn()} aria-label={t('trackPage.map_zoom_in', 'Zoom in')}><Plus size={18} /></button>
        <button type="button" onClick={() => map?.zoomOut()} aria-label={t('trackPage.map_zoom_out', 'Zoom out')}><Minus size={18} /></button>
        <button type="button" onClick={() => setAgain(a => a + 1)} title={t('trackPage.map_recenter', 'Show everything')} aria-label={t('trackPage.map_recenter', 'Show everything')}><LocateFixed size={18} /></button>
      </div>
      {children}
    </div>
  );
}
