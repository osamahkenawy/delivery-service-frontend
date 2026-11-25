import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, TileLayer, Marker, Polygon, Circle, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Plus, Minus, Position, MapPin, WarningTriangle } from 'iconoir-react';
import { zoneShape, shapeBounds, shapesBounds, zoneColor, zoneContains, detectZoneAt, isZoneActive } from '../../lib/zoneGeo';
import './OrderWizard.css';

const PIN_ZOOM = 15;
// View changes jump instead of flying: a fly animation runs on animation frames, which a background
// tab doesn't get, and it would stop half-way, away from the pin
const FIT_OPTS = { padding: [28, 28], maxZoom: 14, animate: false };

/* Zones spread over a country (a company in several cities or emirates) fitted at once give a map
   too far out to drop a pin: the company's own area is shown instead (owner, Nov 15: "the map ...
   doesn't look good at all") */
const WIDE_DEG = 0.8;
const isWide = (b) => !!b && (Math.abs(b[1][0] - b[0][0]) > WIDE_DEG || Math.abs(b[1][1] - b[0][1]) > WIDE_DEG);
export function showAll(map, allBounds, fallbackCenter) {
  if (allBounds && !isWide(allBounds)) map.fitBounds(allBounds, FIT_OPTS);
  else if (fallbackCenter) map.setView(fallbackCenter, 11, { animate: false });
  else if (allBounds) map.fitBounds(allBounds, FIT_OPTS);
}

/* Keeps the view on what matters: the pin when there is one, else the chosen zone, else the zones (or
   the company's area when they are spread far). Runs on mount and when the pin or the chosen zone
   changes; zones arriving late are shown once. */
function ViewController({ pin, chosenShape, allBounds, fallbackCenter }) {
  const map = useMap();
  const pinKey = pin ? `${pin[0]},${pin[1]}` : '';
  const zoneKey = chosenShape ? JSON.stringify(shapeBounds(chosenShape)) : '';
  const fittedZones = useRef(false);
  const first = useRef(true);

  useEffect(() => {
    const initial = first.current;
    first.current = false;
    if (pin) {
      // A pin dropped while zoomed in and in view stays where it is; anything else is brought into view
      const inView = map.getBounds().pad(-0.15).contains(pin);
      if (initial) map.setView(pin, PIN_ZOOM, { animate: false });
      else if (!inView || map.getZoom() < 14) map.setView(pin, Math.max(map.getZoom(), PIN_ZOOM), { animate: false });
      return;
    }
    if (chosenShape) { map.fitBounds(shapeBounds(chosenShape), FIT_OPTS); fittedZones.current = true; return; }
    if (allBounds) { showAll(map, allBounds, fallbackCenter); fittedZones.current = true; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinKey, zoneKey]);

  useEffect(() => {
    if (pin || chosenShape || !allBounds || fittedZones.current) return;
    showAll(map, allBounds, fallbackCenter);
    fittedZones.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allBounds && JSON.stringify(allBounds)]);
  return null;
}

function ClickToPick({ onPick, onHover }) {
  const frame = useRef(0);
  useMapEvents({
    click: (e) => onPick(e.latlng.lat, e.latlng.lng),
    // The zone under the mouse, once a frame (names are not drawn on the map: they piled up)
    mousemove: (e) => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => onHover(e.latlng));
    },
    mouseout: () => { cancelAnimationFrame(frame.current); onHover(null); },
  });
  return null;
}

/* Map for picking a pickup or drop-off point in the order wizard. The tenant's zones are drawn on
   it: the chosen zone (or, with none chosen, the one under the pin) stands out and the others are
   faint. Zone names are not drawn on the map (they piled up when zoomed out): the zone under the mouse
   shows in a small label, the pin's zone in the chip. Click to drop the pin, drag it to adjust. */
export default function OrderLocationMap({
  lat, lng, onPick, zones = [], zoneId = '', height = 260, fallbackCenter = [25.2048, 55.2708],
  showZoneChip = true, label,
}) {
  const { t } = useTranslation();
  // Phones: one finger scrolls the form, two fingers move / zoom the map (as before)
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const [map, setMap] = useState(null);
  const [hover, setHover] = useState(null);
  const [locating, setLocating] = useState(false);
  const [wheelHint, setWheelHint] = useState(false);
  const wrapRef = useRef(null);
  const hintTimer = useRef(null);

  const la = parseFloat(lat), ln = parseFloat(lng);
  const hasPin = Number.isFinite(la) && Number.isFinite(ln);
  const pin = useMemo(() => (hasPin ? [la, ln] : null), [hasPin, la, ln]);

  const chosen = zoneId ? zones.find(z => String(z.id) === String(zoneId)) || null : null;
  // Active zones, plus the chosen one even when it has been switched off since (an older order)
  const drawn = useMemo(() => zones
    .filter(z => isZoneActive(z) || (chosen && z.id === chosen.id))
    .map(z => ({ z, shape: zoneShape(z) }))
    .filter(x => x.shape), [zones, chosen]);
  const allBounds = useMemo(() => shapesBounds(drawn.filter(x => isZoneActive(x.z)).map(x => x.shape)), [drawn]);
  const chosenShape = chosen ? zoneShape(chosen) : null;
  const pinZone = pin ? detectZoneAt(zones, pin[0], pin[1]) : null;
  const focusId = chosen ? chosen.id : pinZone?.id;
  const pinOutsideChosen = !!(chosen && pin && chosenShape && !zoneContains(chosen, pin[0], pin[1]));

  // Leaflet measures its box once; the modal and the cards around it change size after that
  useEffect(() => {
    if (!map || !wrapRef.current || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [map]);

  // The wheel scrolls the form; Ctrl / ⌘ + wheel (and a trackpad pinch, which arrives as one) zooms
  // the map. Toggled before Leaflet's own wheel handler sees the event.
  useEffect(() => {
    if (!map || isMobile) return undefined;
    const el = map.getContainer();
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey) { map.scrollWheelZoom.enable(); setWheelHint(false); return; }
      map.scrollWheelZoom.disable();
      setWheelHint(true);
      clearTimeout(hintTimer.current);
      hintTimer.current = setTimeout(() => setWheelHint(false), 1500);
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => { el.removeEventListener('wheel', onWheel, { capture: true }); clearTimeout(hintTimer.current); };
  }, [map, isMobile]);

  const locate = () => {
    if (!map) return;
    const fallback = () => showAll(map, allBounds, fallbackCenter);
    if (!navigator.geolocation) { fallback(); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); map.setView([pos.coords.latitude, pos.coords.longitude], PIN_ZOOM, { animate: false }); },
      () => { setLocating(false); fallback(); },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  };

  const initialCenter = pin || (chosenShape ? (chosenShape.center || chosenShape.points[0]) : fallbackCenter);
  const focusZone = focusId != null ? zones.find(z => z.id === focusId) : null;
  const hoverZone = hover ? detectZoneAt(drawn.map(x => x.z), hover.lat, hover.lng) : null;
  // The hover label sits where the chip would; when the chip shows, below it
  const chipShown = showZoneChip && (pinOutsideChosen || focusZone || (pin && drawn.length > 0));

  return (
    <div className="ow-map" ref={wrapRef} style={{ height }} role="group"
      aria-label={label || t('orders.wizard.map_label', 'Map — click to place the pin')}>
      <MapContainer ref={setMap} center={initialCenter} zoom={pin ? PIN_ZOOM : 11}
        style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl={false}
        scrollWheelZoom={false} dragging={!isMobile} touchZoom doubleClickZoom={false}>
        <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
        <ViewController pin={pin} chosenShape={chosenShape} allBounds={allBounds} fallbackCenter={fallbackCenter} />
        <ClickToPick onPick={onPick} onHover={setHover} />
        {drawn.map(({ z, shape }) => {
          const color = zoneColor(z);
          const focus = z.id === focusId;
          const pathOptions = focus
            ? { color, fillColor: color, fillOpacity: 0.12, weight: 2.5, opacity: 0.95 }
            : { color, fillColor: color, fillOpacity: 0.06, weight: 1.5, opacity: 0.6, dashArray: '6 6' };
          return shape.type === 'polygon'
            ? <Polygon key={`p-${z.id}-${focus}`} positions={shape.points} pathOptions={pathOptions} interactive={false} />
            : <Circle key={`c-${z.id}-${focus}`} center={shape.center} radius={shape.radius} pathOptions={pathOptions} interactive={false} />;
        })}
        {pin && (
          <Marker position={pin} draggable autoPan
            eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); onPick(p.lat, p.lng); } }} />
        )}
      </MapContainer>

      {/* Zoom + my location, on the end side */}
      <div className="ow-map-ctrls">
        <div className="ow-map-zoom">
          <button type="button" onClick={() => map?.zoomIn()} aria-label={t('orders.wizard.zoom_in', 'Zoom in')} title={t('orders.wizard.zoom_in', 'Zoom in')}>
            <Plus width={18} height={18} />
          </button>
          <button type="button" onClick={() => map?.zoomOut()} aria-label={t('orders.wizard.zoom_out', 'Zoom out')} title={t('orders.wizard.zoom_out', 'Zoom out')}>
            <Minus width={18} height={18} />
          </button>
        </div>
        <button type="button" className={`ow-map-locate${locating ? ' is-busy' : ''}`} onClick={locate}
          aria-label={t('orders.wizard.locate_me', 'Go to my location')} title={t('orders.wizard.locate_me', 'Go to my location')}>
          <Position width={18} height={18} />
        </button>
      </div>

      {/* The pin's zone */}
      {showZoneChip && (pinOutsideChosen ? (
        <div className="ow-map-chip is-warn" role="status">
          <WarningTriangle width={14} height={14} />
          {t('orders.wizard.pin_outside_zone', { zone: chosen.name, defaultValue: 'The pin is outside {{zone}}' })}
        </div>
      ) : focusZone ? (
        <div className="ow-map-chip" role="status">
          <span className="ow-map-dot" style={{ background: zoneColor(focusZone) }} />
          {focusZone.name}
        </div>
      ) : pin && drawn.length > 0 ? (
        <div className="ow-map-chip is-muted" role="status">
          {t('orders.wizard.no_zone_here', 'Outside your delivery zones')}
        </div>
      ) : null)}

      {hoverZone && hoverZone.id !== focusId && (
        <div className={`ow-map-chip is-hover${chipShown ? ' is-below' : ''}`} aria-hidden="true">
          <span className="ow-map-dot" style={{ background: zoneColor(hoverZone) }} />
          {hoverZone.name}
        </div>
      )}

      {pin && (
        <div className="ow-map-coords">
          <MapPin width={14} height={14} />
          <span dir="ltr">{la.toFixed(5)}, {ln.toFixed(5)}</span>
        </div>
      )}
      {wheelHint && (
        <div className="ow-map-hint" aria-hidden="true">
          {t('orders.wizard.zoom_hint', { key: /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl', defaultValue: 'Use {{key}} + scroll to zoom the map' })}
        </div>
      )}
      <a className="ow-map-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    </div>
  );
}
