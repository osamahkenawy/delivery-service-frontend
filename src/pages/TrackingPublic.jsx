/**
 * TrackingPublic — the page a customer opens from the tracking link (/track/:token).
 * Design: Figma RMbNWDCmzpG8aAZkVjf0zA, page "Simplify · Customer tracking" (358:5): T1 to T3 desktop,
 * P1 to P3 phone. The courier company leads (its logo, name and Call); Traseallo is only the footer line,
 * like the customer emails. One status card says where the order is, when it comes and what to do; the
 * map shows the delivery area from the start, the van once it is on its way, a delivered mark at the end.
 * Data: GET /api/tracking/:token (public: driver first name, area not street, rounded drop off point).
 */
import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { useTranslation } from 'react-i18next';
import {
  Phone, Share2, Copy, House, Truck, Clock, RotateCw, Check, X, Banknote, Package, PackageCheck,
  CircleHelp, Search, TriangleAlert, LocateFixed, CircleCheck, Plus, Minus, Undo2, Ban,
} from 'lucide-react';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { buildJourney, parseServerDate, normalizeEta, formatDateTime } from '../components/tracking/ShipmentTimeline';
import RateDriver from '../components/tracking/RateDriver';
import './TrackingPublic.css';

let leafletLoaded = false;
function ensureLeaflet() {
  if (leafletLoaded || typeof window === 'undefined') return;
  leafletLoaded = true;
  if (!document.getElementById('leaflet-css')) {
    const link = document.createElement('link');
    link.id = 'leaflet-css';
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(link);
  }
  if (!document.getElementById('leaflet-js')) {
    const script = document.createElement('script');
    script.id = 'leaflet-js';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    document.head.appendChild(script);
  }
}

const STATUS_LABELS = {
  pending: 'Order Placed', confirmed: 'Confirmed', assigned: 'Driver Assigned', accepted: 'Driver Accepted',
  picked_up: 'Picked Up', in_transit: 'In Transit', out_for_delivery: 'Out for Delivery', delivered: 'Delivered',
  failed: 'Delivery Failed', returned: 'Returned', cancelled: 'Cancelled',
};
const LIVE_STATUSES = new Set(['picked_up', 'in_transit', 'out_for_delivery']);
const FINAL = ['delivered', 'failed', 'returned', 'cancelled'];
const EXCEPTION = ['failed', 'returned', 'cancelled'];
/* The customer sees a pickup driver's step as Driver Assigned, and a delivery driver given at the
   warehouse as In Transit (the timeline groups them the same way) */
const CUSTOMER_STATUS = { pickup_assigned: 'assigned', delivery_assigned: 'in_transit' };
const shownStatus = (s) => CUSTOMER_STATUS[s] || s;
const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* The four steps of the customer emails: Received, Picked up, On the way, Delivered */
/* (In Transit is "On the way", as in the customer email) */
const STEP_OF = { pending: 0, confirmed: 0, assigned: 0, accepted: 0, picked_up: 1, in_transit: 2, out_for_delivery: 2, delivered: 3 };
const TONE = {
  pending: 'brand', confirmed: 'brand', assigned: 'brand', accepted: 'brand',
  picked_up: 'accent', in_transit: 'accent', out_for_delivery: 'accent',
  delivered: 'success', failed: 'danger', returned: 'warning', cancelled: 'neutral',
};

const VAN_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';
const HOUSE_SVG = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const CHECK_SVG = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

/* Straight line distance in km (the drop off point is rounded to about 100 m on the public link) */
function kmBetween(a, b) {
  const R = 6371, rad = (d) => d * Math.PI / 180;
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const sameDay = (a, b) => a && b && a.toDateString() === b.toDateString();

export default function TrackingPublic() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const dir = i18n.dir();
  const { token } = useParams();
  const mapRef = useRef(null);
  const mapObjRef = useRef(null);
  const layersRef = useRef({});
  const timerRef = useRef(null);

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [flash, setFlash] = useState(''); // 'number' | 'link'
  const [logoFailed, setLogoFailed] = useState(false);
  const socketRef = useRef(null);
  const orderRef = useRef(null);
  orderRef.current = order;

  const apiBase = import.meta.env.VITE_API_URL || '/api';
  const T = (key, def, opts) => t('trackingPublic.v2.' + key, def, opts);

  const fetchOrder = async (silent = false) => {
    if (!silent) setLoading(true);
    if (silent) setRefreshing(true);
    try {
      const r = await fetch(`${apiBase}/tracking/${encodeURIComponent(token)}`);
      const data = await r.json().catch(() => null);
      if (data?.success) {
        setOrder(data.data); setError(''); setNotFound(false); setRefreshError(false); setLastRefresh(new Date());
      } else if (silent && orderRef.current) {
        setRefreshError(true); // keep showing the last known status
      } else if (r.status === 404 || r.status === 400) {
        setNotFound(true); setError('notfound');
      } else {
        setNotFound(false); setError('unavailable');
      }
    } catch {
      if (silent && orderRef.current) setRefreshError(true);
      else { setNotFound(false); setError('unavailable'); }
    }
    finally { if (!silent) setLoading(false); setRefreshing(false); }
  };

  useEffect(() => {
    if (!token) { setNotFound(true); setError('notfound'); setLoading(false); return; }
    ensureLeaflet();
    fetchOrder();
  }, [token]);

  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    // every 15 s while on the way (the socket moves the van in between), every minute before that, never once final
    if (order && !FINAL.includes(order.status)) {
      timerRef.current = setInterval(() => fetchOrder(true), LIVE_STATUSES.has(order.status) ? 15000 : 60000);
    }
    return () => clearInterval(timerRef.current);
  }, [order?.status]);

  /* ── Socket.IO for the driver's live position ── */
  useEffect(() => {
    if (!token || !order || !LIVE_STATUSES.has(order.status)) {
      if (socketRef.current) { socketRef.current.disconnect(); socketRef.current = null; }
      return;
    }
    const base = (import.meta.env.VITE_API_URL || '/api').replace('/api', '');
    const socket = io(base, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('connect', () => { socket.emit('join-tracking', token); });
    socket.on('driver:location', (data) => {
      setOrder(prev => prev ? { ...prev, driver_location: { lat: data.lat, lng: data.lng, recorded_at: data.timestamp } } : prev);
      setLastRefresh(new Date());
    });
    return () => { socket.disconnect(); socketRef.current = null; };
  }, [token, order?.status]);

  const company = order?.company || {};
  const companyName = company.name || T('company_fallback', 'Your courier');
  const shop = order?.merchant_name || '';
  const status = order ? shownStatus(order.status) : '';
  const isFinal = order && FINAL.includes(order.status);
  const isException = EXCEPTION.includes(status);
  const driverFirst = order?.driver_name || '';

  /* Tab title: the courier's name, not ours */
  useEffect(() => {
    if (order) document.title = `${T('tab_title', 'Track your order')} · ${companyName}`;
  }, [order?.order_number, companyName, lang]);

  /* ── Map: the delivery area from the start, the van once it is on its way (with a dashed line to the
     door and how far it is), a delivered mark at the end ── */
  const destPoint = order && Number(order.recipient_lat) && Number(order.recipient_lng)
    ? [Number(order.recipient_lat), Number(order.recipient_lng)] : null;
  const loc = order?.driver_location;
  const driverPoint = loc && Number(loc.lat) && Number(loc.lng) ? [Number(loc.lat), Number(loc.lng)] : null;
  const showMap = !!order && !loading && (order.status === 'delivered' || !isFinal) && !!(destPoint || driverPoint);
  const delivered = order?.status === 'delivered';
  const km = driverPoint && destPoint ? kmBetween(driverPoint, destPoint) : null;
  const awayText = km === null ? '' : km < 0.2 ? T('map.nearby', 'Nearby') : T('map.away', '{{km}} km away', { km: km < 10 ? km.toFixed(1) : Math.round(km) });
  const fitRef = useRef(null);

  const fitMap = (force = false) => {
    const map = mapObjRef.current; const L = window.L;
    if (!map || !L) return;
    const small = window.innerWidth < 640;
    const pad = small ? { paddingTopLeft: [40, 70], paddingBottomRight: [40, 90] } : { paddingTopLeft: [60, 90], paddingBottomRight: [60, 100] };
    if (driverPoint && destPoint) { map.fitBounds([driverPoint, destPoint], { ...pad, maxZoom: 15 }); fitRef.current = 'both'; }
    else if (force || !fitRef.current) { map.setView(driverPoint || destPoint, 14); fitRef.current = 'one'; }
  };

  useEffect(() => {
    if (!showMap) {
      if (mapObjRef.current) { mapObjRef.current.remove(); mapObjRef.current = null; layersRef.current = {}; fitRef.current = null; }
      return undefined;
    }
    let stale = false;
    const draw = () => {
      if (stale || !mapRef.current) return;
      const L = window.L;
      if (!L) { setTimeout(draw, 300); return; }
      if (!mapObjRef.current) {
        mapObjRef.current = L.map(mapRef.current, { zoomControl: false, scrollWheelZoom: false, attributionControl: true });
        mapObjRef.current.attributionControl.setPrefix(false);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(mapObjRef.current);
      }
      const map = mapObjRef.current;
      const ly = layersRef.current;
      if (destPoint) {
        if (ly.area) ly.area.setLatLng(destPoint); // the drop off point can be edited while the page is open
        else ly.area = L.circle(destPoint, { radius: 250, color: '#244066', weight: 1.5, opacity: 0.45, dashArray: '6 6', fillColor: '#244066', fillOpacity: 0.08, interactive: false }).addTo(map);
        if (!ly.home || ly.homeDone !== delivered) {
          const html = `<div class="tp-pin${delivered ? ' is-done' : ''}">${delivered ? CHECK_SVG : HOUSE_SVG}</div>`;
          const icon = L.divIcon({ className: 'tp-leaflet-icon', html, iconSize: [42, 42], iconAnchor: [21, 21] });
          if (ly.home) ly.home.setIcon(icon);
          else ly.home = L.marker(destPoint, { icon, keyboard: false, title: T('map.area', 'Delivery area') }).addTo(map);
          ly.homeDone = delivered;
        }
        ly.home.setLatLng(destPoint);
      }
      if (driverPoint && !delivered) {
        // the map itself is left to right; the tag reads in the page's own direction
        const tag = `<span dir="${dir}">${escapeHtml([driverFirst || t('trackingPublic.driver_fallback', 'Driver'), destPoint ? awayText : ''].filter(Boolean).join(' · '))}</span>`;
        if (ly.van) { ly.van.setLatLng(driverPoint); ly.van.setTooltipContent(tag); }
        else {
          const icon = L.divIcon({ className: 'tp-leaflet-icon', html: `<div class="tp-van"><span class="tp-van-ring"></span><span class="tp-van-dot">${VAN_SVG}</span></div>`, iconSize: [76, 76], iconAnchor: [38, 38] });
          ly.van = L.marker(driverPoint, { icon, keyboard: false, zIndexOffset: 500 }).addTo(map)
            .bindTooltip(tag, { permanent: true, direction: 'top', offset: [0, -26], className: 'tp-tag' });
        }
        if (destPoint) {
          if (ly.line) ly.line.setLatLngs([driverPoint, destPoint]);
          else ly.line = L.polyline([driverPoint, destPoint], { color: '#244066', weight: 4, opacity: 0.85, dashArray: '1 10', lineCap: 'round', interactive: false }).addTo(map);
        }
      } else {
        if (ly.van) { ly.van.remove(); ly.van = null; }
        if (ly.line) { ly.line.remove(); ly.line = null; }
      }
      if (driverPoint && destPoint && fitRef.current !== 'both') fitMap();
      else if (!fitRef.current) fitMap();
      else if (driverPoint && !map.getBounds().contains(driverPoint)) map.panTo(driverPoint, { animate: true, duration: 0.5 });
    };
    draw();
    return () => { stale = true; };
  }, [showMap, delivered, destPoint?.[0], destPoint?.[1], driverPoint?.[0], driverPoint?.[1], awayText, driverFirst, dir]);

  useEffect(() => () => { if (mapObjRef.current) { mapObjRef.current.remove(); mapObjRef.current = null; } }, []);

  /* ── Dates and times in the reader's language ── */
  const now = new Date();
  const timeOf = (d) => formatDateTime(d, lang, { hour: 'numeric', minute: '2-digit' });
  const dayOf = (d) => formatDateTime(d, lang, { weekday: 'long', day: 'numeric', month: 'long' });
  const shortWhen = (d) => (sameDay(d, now) ? timeOf(d) : formatDateTime(d, lang, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  const wallClock = (v) => { const d = v ? new Date(String(v).replace(' ', 'T')) : null; return d && !isNaN(d.getTime()) ? d : null; }; // scheduled_at is company wall clock time

  const journey = useMemo(
    () => (order ? buildJourney(order.status, order.timeline, order.status_logs, order.picked_up_at) : { items: [], events: [] }),
    [order?.status, order?.timeline, order?.status_logs, order?.picked_up_at],
  );
  const lastEventAt = (statuses) => {
    for (let i = journey.events.length - 1; i >= 0; i--) if (statuses.includes(journey.events[i].status)) return journey.events[i];
    return null;
  };
  const exceptionEvent = isException ? lastEventAt([order.status]) : null;
  const deliveredAt = delivered ? (parseServerDate(order.delivered_at) || lastEventAt(['delivered'])?.at || null) : null;

  /* The four step bar */
  const reached = journey.events.reduce((m, e) => Math.max(m, STEP_OF[shownStatus(e.status)] ?? 0), STEP_OF[status] ?? 0);
  const excIdx = isException ? (reached >= 1 || order?.picked_up_at ? 2 : 1) : -1;
  const stepLabels = [T('steps.received', 'Received'), T('steps.picked_up', 'Picked up'), T('steps.on_the_way', 'On the way'), T('steps.delivered', 'Delivered')];
  const excLabel = { failed: T('steps.missed', 'Missed'), returned: t('trackingPublic.status.returned', 'Returned'), cancelled: t('trackingPublic.status.cancelled', 'Cancelled') }[status];
  const steps = stepLabels.map((label, i) => {
    if (isException) return i < excIdx ? { label, st: 'done' } : i === excIdx ? { label: excLabel, st: 'failed' } : { label, st: 'next' };
    if (delivered) return { label, st: 'ok' };
    const cur = STEP_OF[status] ?? 0;
    return { label, st: i < cur ? 'done' : i === cur ? 'current' : 'next' };
  });

  /* Title and message */
  const title = (() => {
    switch (status) {
      case 'pending': case 'confirmed': return T('title.placed', 'We have your order');
      case 'assigned': case 'accepted': return T('title.assigned', 'Your driver is on it');
      case 'picked_up': return T('title.picked_up', 'Your order is on the move');
      case 'in_transit': return T('title.in_transit', 'Your order is on its way');
      case 'out_for_delivery': return driverFirst ? T('title.out_named', '{{driver}} is on the way', { driver: driverFirst }) : T('title.out', 'Your order is out for delivery');
      case 'delivered': return T('title.delivered', 'Delivered, enjoy!');
      case 'failed': return exceptionEvent?.at && !sameDay(exceptionEvent.at, new Date())
        ? T('title.failed_other', 'We could not deliver your order') : T('title.failed', 'We missed you today');
      case 'returned': return T('title.returned', 'Your order went back');
      case 'cancelled': return T('title.cancelled', 'This order was cancelled');
      default: return t('trackingPublic.status.' + status, STATUS_LABELS[status] || status);
    }
  })();
  const message = (() => {
    const live = !!driverPoint;
    const follow = live ? ' ' + T('msg.follow', 'Follow it live on the map.') : '';
    switch (status) {
      case 'pending': case 'confirmed':
        return shop ? T('msg.placed_shop', '{{company}} has your order from {{shop}}. Your driver shows up on the map once it leaves.', { company: companyName, shop })
          : T('msg.placed', '{{company}} has your order. Your driver shows up on the map once it leaves.', { company: companyName });
      case 'assigned': case 'accepted':
        return T('msg.assigned', 'A driver picks up your order soon. You will see them on the map once it is on the way.');
      case 'picked_up':
        return (shop ? T('msg.picked_shop', 'Your order left {{shop}}.', { shop }) : T('msg.picked', 'Your order has been picked up.')) + follow;
      case 'in_transit':
        return T('msg.in_transit', '{{company}} is moving your order closer to you.', { company: companyName }) + follow;
      case 'out_for_delivery':
        return (shop ? T('msg.out_shop', 'Your order from {{shop}} is out for delivery.', { shop }) : T('msg.out', 'Your order is out for delivery.')) + follow;
      case 'delivered': {
        const time = deliveredAt ? timeOf(deliveredAt) : '';
        if (!time) return shop ? T('msg.delivered_shop_notime', 'Your order from {{shop}} reached your door.', { shop }) : T('msg.delivered_notime', 'Your order reached your door.');
        return shop ? T('msg.delivered_shop', 'Your order from {{shop}} reached your door at {{time}}.', { shop, time }) : T('msg.delivered', 'Your order reached your door at {{time}}.', { time });
      }
      case 'failed':
        return exceptionEvent?.at ? T('msg.failed', 'Your driver came by at {{time}} but could not hand over your order.', { time: shortWhen(exceptionEvent.at) })
          : T('msg.failed_notime', 'Your driver could not hand over your order.');
      case 'returned': return T('msg.returned', 'This order went back to the sender.');
      case 'cancelled': return T('msg.cancelled', 'This order will not be delivered.');
      default: return '';
    }
  })();

  /* When box */
  const eta = !isFinal ? normalizeEta(order?.eta) : null;
  const scheduled = !isFinal && !eta ? wallClock(order?.scheduled_at) : null;
  const moving = ['picked_up', 'in_transit', 'out_for_delivery'].includes(status);

  /* Payment */
  const currency = company.currency || ''; // the company's own currency, never a guessed one
  const codAmount = Number(order?.cod_amount) > 0 ? `${currency} ${Number(order.cod_amount).toFixed(2)}`.trim() : '';
  const payText = codAmount
    ? (delivered ? T('pay.cod_amount', 'Cash on delivery, {{amount}}', { amount: codAmount }) : T('pay.cod', 'Cash on delivery'))
    : T('pay.none', 'Nothing to pay at the door');
  const vehicle = order?.vehicle_type ? T('vehicle.' + String(order.vehicle_type).toLowerCase(), order.vehicle_type) : '';

  const copy = async (text, kind) => {
    try { await navigator.clipboard.writeText(text); setFlash(kind); setTimeout(() => setFlash(''), 2000); } catch { /* the browser said no */ }
  };
  const share = async () => {
    const url = window.location.href;
    if (navigator.share) { try { await navigator.share({ title: T('tab_title', 'Track your order'), url }); return; } catch { return; } }
    copy(url, 'link');
  };
  const tel = (p) => 'tel:' + String(p).replace(/[^\d+]/g, '');
  const initials = companyName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  const seenAt = driverPoint ? parseServerDate(loc.recorded_at) : null;
  const seenRecently = seenAt && Date.now() - seenAt.getTime() < 15 * 60 * 1000;

  /* ── Pieces ── */
  const topBar = (
    <header className="tp-top">
      <div className="tp-top-in">
        <div className="tp-brand">
          {company.logo && !logoFailed
            ? <img className="tp-logo" src={company.logo} alt={companyName} onError={() => setLogoFailed(true)} />
            : <span className="tp-logo tp-logo--initials" aria-hidden="true">{initials || 'T'}</span>}
          <span className="tp-brand-text">
            <span className="tp-brand-name">{companyName}</span>
            <span className="tp-brand-sub">{shop ? T('top.from_shop', 'Your order from {{shop}}', { shop }) : T('top.tracking', 'Order tracking')}</span>
          </span>
        </div>
        <div className="tp-top-actions">
          <LanguageSwitcher className="tp-lang" />
          {company.phone && (
            <a className="tp-btn tp-btn--secondary tp-top-call" href={tel(company.phone)} aria-label={T('call_company', 'Call {{company}}', { company: companyName })}>
              <Phone size={16} aria-hidden="true" /><span>{T('call_company', 'Call {{company}}', { company: companyName })}</span>
            </a>
          )}
        </div>
      </div>
    </header>
  );

  const footer = (
    <footer className="tp-foot">
      <span>{T('footer', 'Delivery tracking by')}</span>
      <a href="https://traseallo.com" target="_blank" rel="noopener noreferrer" className="tp-foot-brand">
        <img src="/assets/images/logos/T_ONLY.png" alt="" width="16" height="16" />
        <span>Traseallo</span>
      </a>
    </footer>
  );

  if (loading) {
    return (
      <div className="tp" dir={dir}>
        {topBar}
        <main className="tp-main" aria-busy="true" aria-label={t('trackingPublic.loading', 'Loading tracking info...')}>
          <div className="tp-col tp-col--a"><div className="tp-skel tp-skel--hero" /><div className="tp-skel" /><div className="tp-skel tp-skel--tall" /></div>
          <div className="tp-col tp-col--b"><div className="tp-skel tp-skel--map" /><div className="tp-skel" /></div>
        </main>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="tp" dir={dir}>
        <main className="tp-empty" role="alert">
          <span className="tp-empty-icon" aria-hidden="true">{notFound ? <Search size={30} /> : <TriangleAlert size={30} />}</span>
          <h1>{notFound ? T('notfound.title', 'We can’t find this order') : T('error.title', 'We couldn’t load your order')}</h1>
          <p>{notFound ? T('notfound.body', 'The link may be cut short. Open it again from your message, or ask the shop for a new one.') : T('error.body', 'Check your connection and try again.')}</p>
          {token && (
            <button type="button" className="tp-btn tp-btn--secondary" onClick={() => fetchOrder()}>
              <RotateCw size={16} aria-hidden="true" /> {T('try_again', 'Try again')}
            </button>
          )}
        </main>
        {footer}
      </div>
    );
  }

  const statusCard = (
    <section className={`tp-card tp-status${showMap ? ' tp-status--sheet' : ''}`} aria-labelledby="tp-title">
      <span className="tp-handle" aria-hidden="true" />
      <div className="tp-status-row">
        <span className={`tp-chip tp-chip--${TONE[status] || 'brand'}`}>
          {!delivered && <span className="tp-chip-dot" aria-hidden="true" />}
          {t('trackingPublic.status.' + status, STATUS_LABELS[status] || status)}
        </span>
        <button type="button" className="tp-updated" onClick={() => fetchOrder(true)} disabled={refreshing}
          aria-label={t('trackingPublic.refresh', 'Refresh')}>
          <RotateCw size={14} aria-hidden="true" className={refreshing ? 'tp-spin' : ''} />
          {lastRefresh && <span>{T('updated', 'Updated {{time}}', { time: timeOf(lastRefresh) })}</span>}
        </button>
      </div>
      <div className="tp-heading">
        <button type="button" className="tp-orderno" onClick={() => copy(order.order_number, 'number')}
          aria-label={T('copy_number', 'Copy order number')}>
          <span>{T('order_no', 'Order {{number}}', { number: order.order_number })}</span>
          {flash === 'number' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {flash === 'number' && <span className="tp-flash" role="status">{T('copied', 'Copied')}</span>}
        </button>
        <h1 id="tp-title">{title}</h1>
        {message && <p className="tp-message">{message}</p>}
      </div>

      {delivered && (
        <div className="tp-when tp-when--done">
          <span className="tp-when-icon" aria-hidden="true"><PackageCheck size={22} /></span>
          <span className="tp-when-text">
            <span className="tp-over">{T('when.delivered', 'Delivered')}</span>
            <strong>{deliveredAt ? timeOf(deliveredAt) : t('trackingPublic.status.delivered', 'Delivered')}</strong>
            <span className="tp-when-sub">{order.received_by ? t('trackingPublic.received_by', 'Received by {{name}}', { name: order.received_by }) : (deliveredAt && !sameDay(deliveredAt, now) ? dayOf(deliveredAt) : '')}</span>
          </span>
        </div>
      )}
      {!isFinal && (eta || scheduled) && (
        <div className="tp-when">
          <span className="tp-when-icon" aria-hidden="true"><Clock size={22} /></span>
          <span className="tp-when-text">
            <span className="tp-over">{eta ? (moving ? T('when.arriving', 'Arriving around') : T('when.expected', 'Expected by')) : T('when.scheduled', 'Scheduled for')}</span>
            <strong><time dateTime={(eta?.at || scheduled).toISOString()}>{timeOf(eta?.at || scheduled)}</time></strong>
            <span className="tp-when-sub">{sameDay(eta?.at || scheduled, now) ? T('when.today', 'Today') : dayOf(eta?.at || scheduled)}</span>
          </span>
          {eta && moving && eta.minutes !== null && eta.minutes > 0 && eta.minutes <= 180 && (
            <span className="tp-chip tp-chip--accent tp-when-chip">{T('when.minutes', 'about {{count}} min', { count: eta.minutes })}</span>
          )}
        </div>
      )}
      {isException && exceptionEvent?.note && (
        <div className={`tp-when tp-when--${status === 'failed' ? 'danger' : 'warning'}`}>
          <span className="tp-when-icon" aria-hidden="true">{status === 'cancelled' ? <Ban size={22} /> : status === 'returned' ? <Undo2 size={22} /> : <TriangleAlert size={22} />}</span>
          <span className="tp-when-text">
            <span className="tp-over">{T('reason', 'Reason')}</span>
            <span className="tp-reason">{exceptionEvent.note}</span>
          </span>
        </div>
      )}

      <ol className="tp-steps" aria-label={t('trackingTimeline.aria_label', 'Shipment progress')}>
        {steps.map((s, i) => (
          <li key={i} className={`tp-step is-${s.st}`} aria-current={s.st === 'current' || s.st === 'failed' ? 'step' : undefined}>
            <span className="tp-step-bar" aria-hidden="true" />
            <span className="tp-step-label">{s.label}</span>
          </li>
        ))}
      </ol>

      {isException && company.phone && (
        <div className="tp-next">
          <p>{status === 'failed'
            ? T('next.failed', 'Call {{company}} to set a new time for your order.', { company: companyName })
            : T('next.other', 'Questions? {{company}} can help.', { company: companyName })}</p>
          <a className="tp-btn tp-btn--primary tp-btn--block" href={tel(company.phone)}>
            <Phone size={18} aria-hidden="true" /> {T('call_company', 'Call {{company}}', { company: companyName })}
          </a>
        </div>
      )}
    </section>
  );

  // Rate the driver once Delivered (release 1.9a, D50): the server says whether this order can still be rated
  const rateCard = delivered && order.rating && (
    <RateDriver token={token} apiBase={apiBase} rating={order.rating} driverFirst={driverFirst} companyName={companyName} T={T}
      onRated={(r) => setOrder(o => ({ ...o, rating: r }))} onStale={() => fetchOrder(true)} />
  );

  const refreshNote = refreshError && (
    <div className="tp-refresh-error" role="status">
      <span><TriangleAlert size={15} aria-hidden="true" /> {T('refresh_failed', 'Could not refresh. Showing the last known status.')}</span>
      <button type="button" onClick={() => fetchOrder(true)} disabled={refreshing}>{t('common.retry', 'Retry')}</button>
    </div>
  );

  const cashCard = codAmount && !isFinal && (
    <section className="tp-cash">
      <span className="tp-tile tp-tile--warn" aria-hidden="true"><Banknote size={22} /></span>
      <span className="tp-cash-text">
        <span className="tp-cash-title">{T('cash.title', 'Cash to pay on delivery')}</span>
        <strong>{codAmount}</strong>
        <span className="tp-cash-hint">{driverFirst ? T('cash.hint_driver', 'Keep it ready for {{driver}} and your handover takes seconds.', { driver: driverFirst }) : T('cash.hint', 'Keep it ready and your handover takes seconds.')}</span>
      </span>
    </section>
  );

  const driverCard = driverFirst && !['pending', 'confirmed', 'failed', 'returned', 'cancelled'].includes(status) && (
    <section className="tp-card tp-driver" aria-label={t('trackingPublic.your_driver', 'Your Driver')}>
      <span className="tp-avatar" aria-hidden="true">{driverFirst.charAt(0).toUpperCase()}</span>
      <span className="tp-driver-text">
        <strong>{driverFirst}</strong>
        <span>{delivered ? T('driver.delivered', 'Delivered your order') : [T('driver.your', 'Your driver'), vehicle, order.vehicle_plate].filter(Boolean).join(' · ')}</span>
      </span>
      {order.driver_phone && !delivered && (
        <a className="tp-btn tp-btn--primary tp-btn--sm" href={tel(order.driver_phone)} aria-label={T('call_driver', 'Call {{driver}}', { driver: driverFirst })}>
          <Phone size={16} aria-hidden="true" /> {T('call', 'Call')}
        </a>
      )}
    </section>
  );

  const journeyCard = (
    <section className="tp-card tp-journey" aria-labelledby="tp-journey-h">
      <div className="tp-card-head">
        <h2 id="tp-journey-h">{T('journey', 'Journey')}</h2>
        {journey.events.length > 0 && (
          <button type="button" className="tp-link" aria-expanded={showHistory} onClick={() => setShowHistory(v => !v)}>
            {showHistory ? T('hide_history', 'Hide history') : T('full_history', 'Full history')}
          </button>
        )}
      </div>
      <ol className="tp-jlist" aria-label={t('trackingTimeline.aria_label', 'Shipment progress')}>
        {journey.items.map((it, i) => {
          const st = it.tone === 'danger' || it.tone === 'warning' || it.tone === 'muted' ? 'failed' : it.state === 'upcoming' ? 'next' : it.state === 'current' && it.key !== 'delivered' ? 'current' : 'done';
          const label = t('trackingPublic.status.' + it.labelStatus, STATUS_LABELS[it.labelStatus] || it.labelStatus);
          const firstTimed = journey.items.findIndex(x => x.at) === i;
          const when = it.at ? (firstTimed && sameDay(it.at, now) ? T('when.today_at', 'Today, {{time}}', { time: timeOf(it.at) }) : shortWhen(it.at)) : '';
          const extra = it.key === 'delivered' && order.received_by ? t('trackingPublic.received_by', 'Received by {{name}}', { name: order.received_by }) : it.note;
          return (
            <li key={it.key + i} className={`tp-jitem is-${st}`} aria-current={st === 'current' ? 'step' : undefined}>
              <span className="tp-jdot" aria-hidden="true">
                {st === 'done' && <Check size={15} />}
                {st === 'failed' && <X size={15} />}
                {st === 'current' && <span className="tp-jpulse" />}
              </span>
              <span className="tp-jtext">
                <span className="tp-jtitle">{label}</span>
                {(when || extra) && <span className="tp-jsub">{[when, extra].filter(Boolean).join(' · ')}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {showHistory && (
        <ol className="tp-history">
          {journey.events.map((e, i) => (
            <li key={i}>
              <span>{t('trackingPublic.status.' + shownStatus(e.status), STATUS_LABELS[shownStatus(e.status)] || e.status)}</span>
              {e.at && <time dateTime={e.at.toISOString()}>{formatDateTime(e.at, lang)}</time>}
              {e.note && <span className="tp-history-note">{e.note}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );

  const areaText = [order.recipient_area, order.recipient_emirate].filter(Boolean).join(', ');
  const mapCard = showMap && (
    <section className="tp-map" aria-label={T('map.label', 'Map')}>
      <div ref={mapRef} dir="ltr" className="tp-map-canvas" />
      {areaText && (
        <div className="tp-map-area">
          <span className="tp-tile tp-tile--brand tp-tile--sm" aria-hidden="true"><House size={18} /></span>
          <span><span className="tp-over">{T('map.area', 'Delivery area')}</span><strong>{areaText}</strong></span>
        </div>
      )}
      <div className="tp-map-tools">
        <button type="button" onClick={() => mapObjRef.current?.zoomIn()} aria-label={T('map.zoom_in', 'Zoom in')}><Plus size={18} /></button>
        <button type="button" onClick={() => mapObjRef.current?.zoomOut()} aria-label={T('map.zoom_out', 'Zoom out')}><Minus size={18} /></button>
        <button type="button" onClick={() => fitMap(true)} aria-label={T('map.recenter', 'Show the whole route')}><LocateFixed size={18} /></button>
      </div>
      <div className="tp-map-note" role="status">
        {driverPoint && !delivered ? (
          <>
            {seenRecently && <span className="tp-live"><span className="tp-live-dot" aria-hidden="true" />{t('trackingPublic.live', 'Live')}</span>}
            <span>{seenRecently
              ? T('map.note_live', '{{driver}}’s position updates by itself. Last position {{time}}.', { driver: driverFirst || t('trackingPublic.driver_fallback', 'Driver'), time: timeOf(seenAt) })
              : T('map.note_stale', '{{driver}} was last seen here at {{time}}.', { driver: driverFirst || t('trackingPublic.driver_fallback', 'Driver'), time: shortWhen(seenAt) })}</span>
          </>
        ) : delivered ? (
          <><span className="tp-tile tp-tile--ok tp-tile--sm" aria-hidden="true"><CircleCheck size={18} /></span><span>{T('map.note_delivered', 'Delivered right here.')}</span></>
        ) : (
          <><span className="tp-tile tp-tile--brand tp-tile--sm" aria-hidden="true"><Truck size={18} /></span>
            <span>{moving
              ? T('map.note_no_position', 'Your driver is on the way. Their position shows here when it comes in.')
              : shop ? T('map.note_waiting_shop', 'Your driver shows up here once your order leaves {{shop}}.', { shop })
                : T('map.note_waiting', 'Your driver shows up here once your order is on its way.')}</span></>
        )}
      </div>
    </section>
  );

  const rows = [
    shop && [T('detail.from', 'From'), shop],
    [T('detail.deliver_to', 'Deliver to'), [order.recipient_name, areaText].filter(Boolean).join(', ') || '—'],
    [T('detail.payment', 'Payment'), payText],
    order.scheduled_at && !isFinal && [t('trackingPublic.detail.scheduled', 'Scheduled'), formatDateTime(wallClock(order.scheduled_at), lang)],
  ].filter(Boolean);
  const pkgTone = { delivered: 'success', failed: 'danger', returned: 'warning', cancelled: 'neutral', out_for_delivery: 'accent', in_transit: 'accent', picked_up: 'accent' };
  const detailsCard = (
    <section className="tp-card tp-details" aria-labelledby="tp-details-h">
      <h2 id="tp-details-h">{t('trackingPublic.order_details', 'Order details')}</h2>
      <dl className="tp-rows">
        {rows.map(([k, v]) => (<div key={k} className="tp-row"><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
      {order.packages?.length > 1 && (
        <div className="tp-parcels">
          <h3 className="tp-over">{T('parcels', 'Parcels')}</h3>
          <ul>
            {order.packages.map((p, i) => {
              const ps = shownStatus(p.status);
              return (
                <li key={i}>
                  <span className="tp-tile tp-tile--plain tp-tile--sm" aria-hidden="true"><Package size={18} /></span>
                  <span className="tp-parcel-text">
                    <strong>{T('parcel', 'Parcel {{n}}', { n: p.sequence || i + 1 })}</strong>
                    <span>{[p.description || p.barcode, p.weight ? `${Number(p.weight)} kg` : ''].filter(Boolean).join(', ')}</span>
                  </span>
                  {p.status && <span className={`tp-chip tp-chip--${pkgTone[ps] || 'neutral'}`}>{t('trackingPublic.status.' + ps, STATUS_LABELS[ps] || ps)}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );

  const helpCard = (
    <section className="tp-card tp-help">
      <span className="tp-tile tp-tile--brand" aria-hidden="true"><CircleHelp size={22} /></span>
      <span className="tp-help-text">
        <strong>{T('help.title', 'Questions about this delivery?')}</strong>
        <span>{company.phone
          // the number kept left to right inside any sentence (U+2066 … U+2069 isolate it)
          ? `${T('help.phone', '{{company}} is on {{phone}}.', { company: companyName, phone: '⁦' + company.phone + '⁩' })} ${T('help.share', 'Share this page so family can follow along.')}`
          : T('help.share', 'Share this page so family can follow along.')}</span>
      </span>
      <span className="tp-help-actions">
        <button type="button" className="tp-btn tp-btn--ghost" onClick={share}>
          {flash === 'link' ? <Check size={16} aria-hidden="true" /> : <Share2 size={16} aria-hidden="true" />}
          {flash === 'link' ? T('link_copied', 'Link copied') : T('share', 'Share')}
        </button>
        {company.phone && (
          <a className="tp-btn tp-btn--secondary" href={tel(company.phone)} aria-label={T('call_company', 'Call {{company}}', { company: companyName })}>
            <Phone size={16} aria-hidden="true" /> {T('call', 'Call')}
          </a>
        )}
      </span>
    </section>
  );

  return (
    <div className="tp" dir={dir}>
      {topBar}
      <main className={`tp-main${showMap ? ' has-map' : ''}`}>
        <div className="tp-col tp-col--a">
          {statusCard}
          {rateCard}
          {refreshNote}
          {driverCard}
          {cashCard}
          {journeyCard}
        </div>
        <div className="tp-col tp-col--b">
          {mapCard}
          {detailsCard}
          {helpCard}
        </div>
      </main>
      {footer}
    </div>
  );
}
