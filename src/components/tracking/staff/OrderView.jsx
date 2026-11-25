/**
 * OrderView: one order on the Tracking page (Nov 18 2026; Figma "Simplify · Tracking" K2 on its way, K3 delivered,
 * K4 could not deliver, P1 phone). It reads GET /orders/:id (the order, its history with who did what, photos, parcels,
 * tries) and GET /tracking/:token as staff (the expected time, the planned time, the driver's last position, the rating,
 * who received it). It refreshes every 15 s while a driver is on the road with it or on the way to it, every 60 s while
 * it waits, and not at all once it is finished. Open order opens the order panel (OrderDetail), as on the Orders page.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, Copy, ArrowUpRight, Phone, MessageCircle, Clock, History, CircleCheck, TriangleAlert, CalendarClock, Undo2,
  Store, Package, House, Signature, Image as ImageIcon, Star, MapPin, RefreshCw, UserRound,
} from 'lucide-react';
import api from '../../../lib/api';
import { AuthContext } from '../../../context/AuthContext';
import { fmtServerTime, fmtServerDateTime } from '../../../lib/dates';
import { payLabel } from '../../../lib/paymentMethods';
import Toast, { useToast } from '../../Toast';
import OrderDetail from '../../../pages/OrderDetail';
import TrackSearch from './TrackSearch';
import JourneyBar from './JourneyBar';
import TrackMap from './TrackMap';
import { STAGE_LOOK } from './JourneyBoard';
import {
  journeySteps, headlineOf, moneyOf, durationText, agoText, toMs, isFinished, stageOf, driverOf, senderOf, distanceKm, pointOf,
  telHref, waHref, customerLink, pushRecent, noteText, distanceText,
} from './journey';

const LIVE_MS = 15 * 60 * 1000;
const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const isProofPhoto = (p) => p && p.photo_type !== 'pickup_proof' && !p.stop_id && !/^Package #\d+$/.test(String(p.caption || ''));

/** A photo that becomes a quiet tile when its file is gone */
function Photo({ src, label }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span className="trk-photo is-missing"><ImageIcon size={26} aria-hidden="true" /><small>{label}</small></span>;
  return (
    <a className="trk-photo" href={src} target="_blank" rel="noopener noreferrer" aria-label={label}>
      <img src={src} alt={label} loading="lazy" onError={() => setBroken(true)} />
    </a>
  );
}

function Contact({ phone, waText }) {
  const { t } = useTranslation();
  const tel = telHref(phone), wa = waHref(phone, waText);
  if (!tel && !wa) return null;
  return (
    <div className="trk-contact">
      {tel && <a className="trk-btn sm" href={tel}><Phone size={15} aria-hidden="true" />{t('trackPage.call', 'Call')}</a>}
      {wa && <a className="trk-btn sm" href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} aria-hidden="true" />{t('trackPage.whatsapp', 'WhatsApp')}</a>}
    </div>
  );
}

export default function OrderView({ id, onTrack }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || '';
  const { toasts, showToast } = useToast();
  const [order, setOrder] = useState(null);
  const [live, setLive] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | not_found | failed
  const [panel, setPanel] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [roadKm, setRoadKm] = useState(null); // the driver's road distance, when the map found the road
  const remembered = useRef(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/orders/${encodeURIComponent(id)}`);
      if (!r?.success || !r.data) { setState(s => (s === 'ready' ? s : /not found/i.test(String(r?.message || '')) ? 'not_found' : 'failed')); return; }
      setOrder(r.data);
      setState('ready');
      if (r.data.tracking_token) {
        const l = await api.get(`/tracking/${encodeURIComponent(r.data.tracking_token)}`).catch(() => null);
        if (l?.success) setLive(l.data);
      }
      setUpdatedAt(Date.now());
    } catch {
      setState(s => (s === 'ready' ? s : 'failed'));
    }
  }, [id]);

  useEffect(() => { setOrder(null); setLive(null); setState('loading'); load(); }, [load]);

  // Remember it in Recent (this computer only)
  useEffect(() => {
    if (!order || remembered.current === order.id) return;
    remembered.current = order.id;
    pushRecent(tenant?.id, { id: order.id, number: order.order_number, status: order.status });
  }, [order, tenant?.id]);

  // Refresh: 15 s while a driver has it or is on the way to it, 60 s while it waits, never when finished
  const status = order?.status;
  const every = !status || isFinished(status) ? 0
    : ['picked_up', 'out_for_delivery', 'assigned', 'accepted', 'pickup_assigned', 'delivery_assigned'].includes(status) ? 15000 : 60000;
  useEffect(() => {
    if (!every) return undefined;
    const tick = () => { if (!document.hidden) load(); };
    const timer = setInterval(tick, every);
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [every, load]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 10000); return () => clearInterval(timer); }, []);

  const logs = useMemo(() => (Array.isArray(order?.status_logs) ? order.status_logs : []), [order]);
  const steps = useMemo(() => (order ? journeySteps(order, logs, now) : []), [order, logs, now]);

  if (state === 'loading') {
    return (
      <div className="trk trk--order" aria-busy="true">
        <div className="trk-ohead"><div className="trk-skel" style={{ width: 260, height: 54 }} /></div>
        <div className="trk-ogrid"><div className="trk-card trk-skel-card" /><div className="trk-card trk-skel-card" /></div>
      </div>
    );
  }
  if (state !== 'ready' || !order) {
    return (
      <div className="trk trk--order">
        <Link className="trk-back" to="/tracking"><ArrowLeft size={14} className="trk-flip" aria-hidden="true" />{t('trackPage.all_orders', 'All orders')}</Link>
        <div className="trk-card trk-empty trk-empty--big">
          <TriangleAlert size={30} aria-hidden="true" />
          <b>{state === 'not_found' ? t('trackPage.not_found', 'This order was not found') : t('trackPage.order_failed', 'Could not load this order')}</b>
          <span>{state === 'not_found' ? t('trackPage.not_found_hint', 'It may belong to another company or a warehouse you do not see.') : t('trackPage.check_connection', 'Check your connection and try again.')}</span>
          {state === 'failed' && <button type="button" className="trk-btn" onClick={() => { setState('loading'); load(); }}><RefreshCw size={15} aria-hidden="true" />{t('trackPage.try_again', 'Try again')}</button>}
        </div>
      </div>
    );
  }

  const o = order;
  const stage = stageOf(o.status);
  const tone = STAGE_LOOK[stage]?.tone || (o.status === 'cancelled' ? 'slate' : 'navy');
  const open = !isFinished(o.status);
  const money = moneyOf(o);
  const shop = senderOf(o);
  const driverName = driverOf(o);
  const fmtMoney = (v) => `${cur ? `${cur} ` : ''}${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const at = (v) => fmtServerTime(v, lang);

  // Points on the map
  const drop = pointOf(o.recipient_lat, o.recipient_lng);
  const shopPoint = pointOf(o.sender_lat, o.sender_lng);
  const loc = live?.driver_location;
  const locMs = toMs(loc?.recorded_at);
  const driverPoint = loc ? { ...pointOf(loc.lat, loc.lng), live: Number.isFinite(locMs) && now - locMs < LIVE_MS } : null;
  const goingToPickup = ['assigned', 'accepted', 'pickup_assigned'].includes(o.status);
  const lastLogOf = (st) => [...logs].reverse().find(l => l.status === st);
  const failLog = ['failed', 'returned'].includes(o.status) ? lastLogOf('failed') : null;
  const deliveredLog = ['delivered', 'completed'].includes(o.status) ? lastLogOf('delivered') || lastLogOf('completed') : null;
  const failPoint = failLog ? pointOf(failLog.lat, failLog.lng) : null;
  const deliveredPoint = deliveredLog ? pointOf(deliveredLog.lat, deliveredLog.lng) : null;
  const showDriver = driverPoint?.lat != null && open && o.status !== 'in_transit' && (goingToPickup || ['picked_up', 'out_for_delivery', 'delivery_assigned'].includes(o.status));
  const target = goingToPickup ? shopPoint : drop;
  const driverKm = showDriver ? (roadKm ?? distanceKm(driverPoint, target)) : null;
  const kmText = (km) => distanceText(t, km);

  // Times: expected (live), planned, and how long so far
  const eta = live?.eta || null;
  const etaMs = toMs(eta);
  const plannedMs = toMs(live?.planned_eta);
  const plannedLate = open && Number.isFinite(plannedMs) && plannedMs < now ? Math.round((now - plannedMs) / 60000) : 0;
  const etaIn = Number.isFinite(etaMs) ? Math.round((etaMs - now) / 60000) : null;
  const createdMs = toMs(o.created_at);
  const firstLog = logs[0];
  const placedBy = firstLog?.changed_by_name
    ? t('trackPage.placed_by_name', { name: firstLog.changed_by_name, defaultValue: 'by {{name}}' })
    : o.created_via === 'portal' ? t('trackPage.placed_portal', { shop: shop || t('trackPage.the_shop', 'the shop'), defaultValue: 'by {{shop}} in their portal' })
      : ['import', 'import_history'].includes(o.created_via) ? t('trackPage.placed_import', 'from an uploaded file')
        : o.created_via === 'api' ? t('trackPage.placed_api', 'from a connected store or the API')
          : t('trackPage.placed_team', 'by your team');
  const placedLine = t('trackPage.placed_line', { time: at(o.created_at), who: placedBy, defaultValue: 'Placed {{time}} {{who}}' });
  const etaSource = {
    driver: t('trackPage.eta_driver', { driver: firstName(driverName) || t('trackPage.the_driver', 'the driver'), defaultValue: 'From {{driver}}\'s live position' }),
    route: t('trackPage.eta_route', 'From the road time since it left'),
    zone: o.zone_name ? t('trackPage.eta_zone', { zone: o.zone_name, defaultValue: 'From the usual time in {{zone}}' }) : t('trackPage.eta_zone_any', 'From the area\'s usual time'),
    estimated: t('trackPage.eta_estimated', 'From the order\'s planned time'),
  }[live?.eta_source] || '';

  const finishedAt = o.delivered_at || o.failed_at || o.returned_at || o.cancelled_at;
  const deliveredText = at(o.delivered_at);
  const headline = headlineOf(t, o, { place: o.warehouse_name, time: deliveredText });
  const toText = [o.recipient_address, o.recipient_area].filter(Boolean).join(', ');
  const fromText = shop ? (o.sender_address && o.sender_address !== shop ? `${shop}, ${String(o.sender_address).split(',')[0]}` : shop) : '';
  const km = parseFloat(o.calculated_distance_km);
  const subline = [fromText && toText ? t('trackPage.from_to', { from: fromText, to: toText, defaultValue: '{{from}} to {{to}}' }) : toText, km > 0 ? t('trackPage.km', { km: km.toFixed(1), defaultValue: '{{km}} km' }) : ''].filter(Boolean).join(' · ');
  const tries = o.tries || null;

  // The two fact boxes
  let facts;
  if (['delivered', 'completed'].includes(o.status)) {
    const tookMin = (toMs(o.delivered_at) - createdMs) / 60000;
    const vsPlan = Number.isFinite(plannedMs) ? Math.round((toMs(o.delivered_at) - plannedMs) / 60000) : null;
    facts = [
      { icon: CircleCheck, tint: 'green', over: t('trackPage.f_delivered', 'Delivered'), value: deliveredText,
        chip: vsPlan == null ? null : vsPlan <= 0 ? { tone: 'green', text: vsPlan < 0 ? t('trackPage.early', { time: durationText(t, -vsPlan), defaultValue: '{{time}} early' }) : t('trackPage.on_time', 'On time') } : { tone: 'rose', text: t('trackPage.late_by', { time: durationText(t, vsPlan), defaultValue: 'Late {{time}}' }) },
        small: Number.isFinite(plannedMs) ? t('trackPage.expected_was', { time: at(live.planned_eta), defaultValue: 'Expected around {{time}}' }) : '' },
      { icon: History, tint: 'sky', over: t('trackPage.f_order_to_door', 'Order to door'), value: Number.isFinite(tookMin) ? durationText(t, tookMin) : '', small: placedLine },
    ];
  } else if (o.status === 'failed') {
    const reason = o.failure_reason || failLog?.note || '';
    const next = tries?.state === 'to_return' || tries?.state === 'used_up'
      ? { value: t('trackPage.next_return', 'Goes back to the shop'), small: tries.reason === 'hub_days' ? t('trackPage.next_return_days', { count: tries.days_kept, defaultValue: 'It waited {{count}} days after its last try.' }) : t('trackPage.next_return_tries', 'It used all its tries.') }
      : { value: t('trackPage.next_try', 'Plan another try'), small: tries?.state === 'can_retry' ? t('trackPage.next_try_left', { count: tries.tries_left, defaultValue: 'Open the order to give it a new day or a new driver. {{count}} tries left.' }) : t('trackPage.next_try_hint', 'Open the order to give it a new day or a new driver.') };
    facts = [
      { icon: TriangleAlert, tint: 'rose', over: t('trackPage.f_tried_at', 'Tried at'), value: at(o.failed_at || failLog?.created_at), small: reason },
      { icon: CalendarClock, tint: 'sky', over: t('trackPage.f_next', 'Next step'), value: next.value, small: next.small, action: true },
    ];
  } else if (o.status === 'returned' || o.status === 'cancelled') {
    const tookMin = (toMs(finishedAt) - createdMs) / 60000;
    facts = [
      { icon: o.status === 'returned' ? Undo2 : TriangleAlert, tint: 'slate', over: o.status === 'returned' ? t('trackPage.f_returned', 'Returned') : t('trackPage.f_cancelled', 'Cancelled'),
        value: at(finishedAt), small: o.status === 'returned' ? (o.failure_reason || failLog?.note || '') : (o.cancellation_reason || lastLogOf('cancelled')?.note || '') },
      { icon: History, tint: 'sky', over: t('trackPage.f_since', 'Since the order'), value: Number.isFinite(tookMin) ? durationText(t, tookMin) : '', small: placedLine },
    ];
  } else {
    const since = (now - createdMs) / 60000;
    facts = [
      eta
        ? { icon: Clock, tint: 'coral', over: t('trackPage.f_expected', 'Expected around'), value: at(eta),
          chip: etaIn != null && etaIn > 0 && etaIn < 24 * 60 ? { tone: 'coral', text: t('trackPage.in_time', { time: durationText(t, etaIn), defaultValue: 'in {{time}}' }) } : etaIn != null && etaIn <= 0 ? { tone: 'rose', text: t('trackPage.late_by', { time: durationText(t, -etaIn || 1), defaultValue: 'Late {{time}}' }) } : null,
          small: [etaSource, showDriver && driverKm != null && !goingToPickup ? t('trackPage.to_go', { km: kmText(driverKm), defaultValue: '{{km}} to go' }) : ''].filter(Boolean).join(', ') }
        : { icon: Clock, tint: 'slate', over: t('trackPage.f_expected', 'Expected around'), value: t('trackPage.not_known', 'Not known yet'), muted: true,
          small: ['picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'].includes(o.status)
            ? t('trackPage.not_known_way', 'No live position from the driver and no usual time for this area yet.')
            : t('trackPage.not_known_hint', 'It shows once the order is on its way.') },
      { icon: History, tint: 'sky', over: t('trackPage.f_since', 'Since the order'), value: Number.isFinite(since) ? durationText(t, since) : '', small: placedLine },
    ];
  }

  const link = customerLink(o.tracking_token);
  const copyLink = async () => {
    try { if (!link) throw new Error('none'); await navigator.clipboard.writeText(link); showToast(t('trackPage.link_copied', 'Link copied. Send it to the customer.')); }
    catch { showToast(t('trackPage.copy_failed', 'Could not copy. Select the link and copy it.'), 'error'); }
  };
  const waText = t('trackPage.wa_text', { name: firstName(o.recipient_name), number: o.order_number, link, defaultValue: 'Hello {{name}}, follow your order {{number}} here: {{link}}' });
  const openPanel = () => setPanel(true);

  // History: every change, oldest first, and where it stands now
  const history = logs.map((l, i) => {
    const bits = [at(l.created_at)];
    if (l.changed_by_name) bits.push(t('trackPage.by', { name: l.changed_by_name, defaultValue: 'by {{name}}' }));
    const note = noteText(t, l, { shop });
    if (note) bits.push(note);
    const failed = ['failed', 'returned', 'cancelled'].includes(l.status);
    return { key: l.id || i, title: t(`orders.status.${l.status}`, l.status), detail: bits.filter(Boolean).join(' · '), state: failed ? 'failed' : 'done' };
  });
  if (open) {
    history.push({ key: 'now', title: t('trackPage.now_title', { what: headline, defaultValue: 'Now: {{what}}' }),
      detail: eta ? t('trackPage.now_expected', { time: at(eta), defaultValue: 'Expected around {{time}}' }) : t('trackPage.now_waiting', { time: durationText(t, (now - toMs(logs[logs.length - 1]?.created_at || o.created_at)) / 60000), defaultValue: 'In this step for {{time}}' }),
      state: 'current' });
  }

  // Map note
  let mapNote = null;
  if (showDriver && driverPoint.live) mapNote = { live: true, text: t('trackPage.map_live', { driver: firstName(driverName), ago: agoText(t, locMs, now), defaultValue: '{{driver}}\'s position {{ago}}. The van moves on the map by itself.' }) };
  else if (showDriver) mapNote = { text: t('trackPage.map_last', { driver: firstName(driverName), ago: agoText(t, locMs, now), defaultValue: '{{driver}}\'s last position was {{ago}}.' }) };
  else if (failPoint && drop) mapNote = { text: t('trackPage.map_failed', { dist: kmText(distanceKm(failPoint, drop)), defaultValue: 'Marked failed {{dist}} from the drop off pin.' }) };
  else if (open && driverName && !showDriver && o.status !== 'in_transit') mapNote = { text: t('trackPage.map_no_position', 'No position from the driver app yet.') };

  const proofPhotos = (o.photos || []).filter(isProofPhoto);
  const pickupPhotos = (o.photos || []).filter(p => p.photo_type === 'pickup_proof');
  const rating = live?.rating?.rated ? live.rating : null;
  const delivered = ['delivered', 'completed'].includes(o.status);

  return (
    <div className="trk trk--order">
      <header className="trk-ohead">
        <div className="trk-ohead-title">
          <Link className="trk-back" to="/tracking"><ArrowLeft size={14} className="trk-flip" aria-hidden="true" />{t('trackPage.all_orders', 'All orders')}</Link>
          <h1 dir="ltr">{o.order_number}</h1>
          <p>{[shop, o.recipient_name].filter(Boolean).join(' · ')}{o.recipient_area ? `, ${o.recipient_area}` : ''}</p>
        </div>
        <div className="trk-ohead-actions">
          <TrackSearch variant="compact" onOpen={(oid) => onTrack?.(oid)} placeholder={t('trackPage.track_another', 'Track another order')} />
          <button type="button" className="trk-btn" onClick={copyLink} disabled={!link}><Copy size={16} aria-hidden="true" />{t('trackPage.copy_link', 'Copy customer link')}</button>
          <button type="button" className="trk-btn primary" onClick={openPanel}><ArrowUpRight size={16} className="trk-flip" aria-hidden="true" />{t('trackPage.open_order', 'Open order')}</button>
        </div>
      </header>

      <div className="trk-ogrid">
        <div className="trk-ocol">
          <section className="trk-card trk-status">
            <div className="trk-status-top">
              <span className={`trk-chip tone-${tone} is-dot`}>{t(`orders.status.${o.status}`, o.status)}</span>
              {plannedLate > 0 && <span className="trk-chip tone-rose">{t('trackPage.late_by', { time: durationText(t, plannedLate), defaultValue: 'Late {{time}}' })}</span>}
              {tries?.tries > 0 && <span className="trk-chip tone-slate">{t('trackPage.try_of', { n: o.status === 'failed' ? tries.tries : tries.try_no, max: tries.allowed, defaultValue: 'Try {{n}} of {{max}}' })}</span>}
              <span className="trk-grow" />
              {open
                ? <span className="trk-live"><i aria-hidden="true" />{t('trackPage.live', 'Live')} · {agoText(t, updatedAt, now) || t('trackPage.just_now', 'just now')}</span>
                : <span className="trk-muted">{t('trackPage.finished_at', { time: fmtServerDateTime(finishedAt, lang), defaultValue: 'Finished {{time}}' })}</span>}
            </div>
            <h2 className="trk-headline">{headline}</h2>
            {subline && <p className="trk-subline">{subline}</p>}
            <div className="trk-facts">
              {facts.map((f, i) => {
                const Tag = f.action ? 'button' : 'div';
                return (
                  <Tag key={i} type={f.action ? 'button' : undefined} onClick={f.action ? openPanel : undefined} className={`trk-fact${f.muted ? ' is-muted' : ''}${f.action ? ' is-action' : ''}`}>
                    <span className={`trk-fact-ico tone-${f.tint}`}><f.icon size={20} aria-hidden="true" /></span>
                    <span className="trk-fact-text">
                      <small className="trk-over">{f.over}</small>
                      <span className="trk-fact-value"><b>{f.value || '—'}</b>{f.chip && <span className={`trk-chip tone-${f.chip.tone}`}>{f.chip.text}</span>}</span>
                      {f.small && <span className="trk-fact-small">{f.small}</span>}
                    </span>
                  </Tag>
                );
              })}
            </div>
            <JourneyBar steps={steps} eta={open ? eta : null} />
          </section>

          {delivered ? (
            <section className="trk-card trk-proof" aria-labelledby="trk-proof-title">
              <div className="trk-card-head">
                <h2 id="trk-proof-title">{t('trackPage.proof_title', 'Proof of delivery')}</h2>
                {driverName && <span className="trk-muted">{t('trackPage.proof_from', { driver: firstName(driverName), defaultValue: 'From {{driver}} in the driver app' })}</span>}
              </div>
              {(proofPhotos.length > 0 || o.signature_url || o.proof_of_delivery_url) ? (
                <div className="trk-photos">
                  {proofPhotos.map((p, i) => (
                    <figure key={p.id || i}><Photo src={p.photo_url} label={p.caption || t('trackPage.photo_n', { n: i + 1, defaultValue: 'Photo {{n}}' })} /><figcaption>{p.caption || t('trackPage.photo_n', { n: i + 1, defaultValue: 'Photo {{n}}' })}</figcaption></figure>
                  ))}
                  {!proofPhotos.length && o.proof_of_delivery_url && <figure><Photo src={o.proof_of_delivery_url} label={t('trackPage.photo_n', { n: 1, defaultValue: 'Photo {{n}}' })} /><figcaption>{t('trackPage.photo_n', { n: 1, defaultValue: 'Photo {{n}}' })}</figcaption></figure>}
                  {o.signature_url && <figure className="is-sign"><Photo src={o.signature_url} label={t('trackPage.signature', 'Signature')} /><figcaption><Signature size={13} aria-hidden="true" /> {t('trackPage.signature', 'Signature')}</figcaption></figure>}
                </div>
              ) : <p className="trk-muted">{t('trackPage.no_proof', 'The driver added no photo or signature.')}</p>}
              <dl className="trk-rows-dl">
                {live?.received_by && <div><dt>{t('trackPage.received_by', 'Received by')}</dt><dd>{live.received_by}</dd></div>}
                {deliveredPoint && drop && <div><dt>{t('trackPage.where', 'Where')}</dt><dd>{t('trackPage.from_pin', { dist: kmText(distanceKm(deliveredPoint, drop)), defaultValue: '{{dist}} from the drop off pin' })}</dd></div>}
                {money.cod && <div><dt>{t('trackPage.cash', 'Cash')}</dt><dd>{t('trackPage.cash_collected_line', { amount: fmtMoney(money.collectedAmount), defaultValue: '{{amount}} collected in cash' })}</dd></div>}
                {rating && <div><dt>{t('trackPage.rating', 'Customer rating')}</dt><dd className="trk-stars"><span aria-label={t('trackPage.stars', { count: rating.stars, defaultValue: '{{count}} stars' })}>{[1, 2, 3, 4, 5].map(s => <Star key={s} size={15} className={s <= rating.stars ? 'is-on' : ''} aria-hidden="true" />)}</span>{rating.comment ? <q>{rating.comment}</q> : null}</dd></div>}
              </dl>
            </section>
          ) : (drop || shopPoint) ? (
            <section className="trk-card trk-mapcard" aria-label={t('trackPage.map_title', 'Map')}>
              <TrackMap
                orderId={o.id}
                drop={drop}
                pickup={['pending', 'confirmed', 'assigned', 'accepted', 'pickup_assigned'].includes(o.status) ? shopPoint : null}
                driver={showDriver ? driverPoint : null}
                event={failPoint ? { ...failPoint, kind: 'failed' } : null}
                line={goingToPickup ? 'to_pickup' : ['pending', 'confirmed'].includes(o.status) ? 'plan' : ['picked_up', 'out_for_delivery'].includes(o.status) ? 'to_drop' : null}
                driverName={showDriver ? firstName(driverName) : null}
                onRoad={setRoadKm}
              >
                {drop && (
                  <div className="trk-map-drop">
                    <span className="trk-fact-ico tone-navy"><House size={18} aria-hidden="true" /></span>
                    <span><small className="trk-over">{t('trackPage.drop_off', 'Drop off')}</small><b>{o.recipient_address || o.recipient_area || t('trackPage.pin', 'Pin on the map')}</b></span>
                  </div>
                )}
                {mapNote && <div className={`trk-map-note${mapNote.live ? ' is-live' : ''}`}>{mapNote.live && <span className="trk-chip tone-green is-dot">{t('trackPage.live', 'Live')}</span>}<span>{mapNote.text}</span></div>}
              </TrackMap>
            </section>
          ) : (
            <section className="trk-card trk-empty"><MapPin size={26} aria-hidden="true" /><b>{t('trackPage.no_map', 'No pin for this address yet')}</b><span>{t('trackPage.no_map_hint', 'Add the location on the order to see it on the map.')}</span></section>
          )}

          <section className="trk-card trk-history" aria-labelledby="trk-history-title">
            <div className="trk-card-head">
              <h2 id="trk-history-title">{t('trackPage.history_title', 'Everything that happened')}</h2>
              <span className="trk-muted">{t('trackPage.history_count', { count: logs.length, defaultValue: '{{count}} updates · newest last' })}</span>
            </div>
            <ol className="trk-hist">
              {history.map((h, i) => (
                <li key={h.key} className={`is-${h.state}${i === history.length - 1 ? ' is-last' : ''}`}>
                  <span className="trk-hist-dot" aria-hidden="true" />
                  <span className="trk-hist-text"><b>{h.title}</b><small>{h.detail}</small></span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="trk-side">
          <section className="trk-card trk-person">
            <small className="trk-over">{goingToPickup && o.status === 'pickup_assigned' ? t('trackPage.pickup_driver', 'Pickup driver') : t('trackPage.driver', 'Driver')}</small>
            {driverName ? (
              <>
                <div className="trk-who">
                  <i className="trk-avatar is-big is-navy" aria-hidden="true">{initials(driverName)}</i>
                  <span><b>{driverName}</b><small>{[o.vehicle_type ? t(`drivers.vehicle.${o.vehicle_type}`, o.vehicle_type) : '', o.vehicle_plate].filter(Boolean).join(' · ')}</small></span>
                  {showDriver && driverPoint.live && <span className="trk-chip tone-green is-dot">{t('trackPage.live', 'Live')}</span>}
                </div>
                <Contact phone={o.status === 'pickup_assigned' ? o.pickup_driver_phone || o.driver_phone : o.driver_phone || o.pickup_driver_phone} />
                {showDriver && <p className="trk-muted">{t('trackPage.last_seen', { ago: agoText(t, locMs, now), defaultValue: 'Last position {{ago}}' })}{driverKm != null ? ` · ${goingToPickup ? t('trackPage.km_to_shop', { km: kmText(driverKm), defaultValue: '{{km}} to the shop' }) : t('trackPage.km_to_door', { km: kmText(driverKm), defaultValue: '{{km}} from the door' })}` : ''}</p>}
                {o.pickup_driver_name && o.driver_name && o.pickup_driver_name !== o.driver_name && <p className="trk-muted">{t('trackPage.picked_by', { name: o.pickup_driver_name, defaultValue: 'Picked up by {{name}}' })}</p>}
              </>
            ) : (
              <div className="trk-nodriver">
                <span><UserRound size={18} aria-hidden="true" />{t('trackPage.no_driver', 'No driver yet')}</span>
                {open && <button type="button" className="trk-btn sm" onClick={openPanel}>{t('trackPage.give_driver', 'Give it a driver')}</button>}
              </div>
            )}
          </section>

          <section className="trk-card trk-person">
            <small className="trk-over">{t('trackPage.customer', 'Customer')}</small>
            <div className="trk-who">
              <i className="trk-avatar is-big" aria-hidden="true">{initials(o.recipient_name)}</i>
              <span><b>{o.recipient_name || t('trackPage.no_name', 'No name')}</b><small dir="ltr">{o.recipient_phone}</small></span>
            </div>
            {toText && <p className="trk-addr">{[toText, o.recipient_emirate].filter(Boolean).join(', ')}</p>}
            {o.special_instructions && <p className="trk-note">{t('trackPage.driver_note', { note: o.special_instructions, defaultValue: 'Note for the driver: {{note}}' })}</p>}
            <Contact phone={o.recipient_phone} />
          </section>

          <section className={`trk-card trk-money is-${money.cod ? (delivered ? 'done' : open ? 'due' : 'none') : 'paid'}`}>
            <small className="trk-over">{money.cod
              ? (delivered ? t('trackPage.cash_collected', 'Cash collected') : open ? t('trackPage.cash_to_collect', 'Cash to collect') : t('trackPage.cash_not_collected', 'Cash not collected'))
              : t('trackPage.nothing_to_collect', 'Nothing to collect')}</small>
            <b className="trk-money-big">{money.cod ? fmtMoney(delivered ? money.collectedAmount : money.cash) : payLabel(t, o.payment_method)}</b>
            {money.cod && (
              <dl className="trk-money-lines">
                {money.customerPaysFee && <div><dt>{t('trackPage.goods', 'Goods')}</dt><dd>{fmtMoney(money.goods)}</dd></div>}
                <div><dt>{money.customerPaysFee ? t('trackPage.fee_customer', 'Delivery fee, the customer pays') : t('trackPage.fee_shop', 'Delivery fee, the shop pays')}</dt><dd>{fmtMoney(money.fee)}</dd></div>
                {money.vat > 0 && <div><dt>{t('trackPage.vat', 'VAT')}</dt><dd>{fmtMoney(money.vat)}</dd></div>}
              </dl>
            )}
            {money.cod && delivered && money.collected === 1 && <p className="trk-muted">{t('trackPage.with_driver', { driver: firstName(driverName) || t('trackPage.the_driver', 'the driver'), defaultValue: 'With {{driver}}, not handed in yet' })}</p>}
            {money.cod && delivered && money.collected >= 2 && <p className="trk-muted">{t('trackPage.handed_in', 'Handed in')}</p>}
            {!money.cod && <p className="trk-muted">{t('trackPage.paid_already', 'Paid already, nothing to take at the door.')}</p>}
          </section>

          <section className="trk-card trk-person">
            <small className="trk-over">{t('trackPage.pickup', 'Pickup')}</small>
            <div className="trk-who">
              <span className="trk-fact-ico tone-sky"><Store size={18} aria-hidden="true" /></span>
              <span><b>{shop || t('trackPage.no_sender', 'No shop')}</b>{o.sender_address && <small>{o.sender_address}</small>}</span>
            </div>
            <p className="trk-muted">{o.picked_up_at
              ? t('trackPage.picked_line', { time: at(o.picked_up_at), defaultValue: 'Picked up {{time}}' }) + (pickupPhotos.length ? ` · ${t('trackPage.photos', { count: pickupPhotos.length, defaultValue: '{{count}} photos' })}` : '')
              : t('trackPage.not_picked', 'Not picked up yet')}</p>
          </section>

          {Array.isArray(o.packages) && o.packages.length > 0 && (
            <section className="trk-card trk-parcels">
              <small className="trk-over">{t('trackPage.parcels', 'Parcels')}</small>
              {o.packages.map(p => (
                <div key={p.id} className="trk-parcel">
                  <Package size={18} aria-hidden="true" />
                  <span><b dir="ltr">{p.barcode || p.tracking_number}</b><small>{[p.description, parseFloat(p.weight_kg ?? p.weight) > 0 ? t('trackPage.kg', { kg: parseFloat(p.weight_kg ?? p.weight), defaultValue: '{{kg}} kg' }) : ''].filter(Boolean).join(', ')}</small></span>
                  {p.status && <span className={`trk-chip tone-${STAGE_LOOK[stageOf(p.status)]?.tone || 'slate'}`}>{t(`orders.status.${p.status}`, p.status)}</span>}
                </div>
              ))}
            </section>
          )}

          {link && (
            <section className="trk-card trk-share">
              <small className="trk-over">{t('trackPage.link_for', { name: firstName(o.recipient_name) || t('trackPage.the_customer', 'the customer'), defaultValue: 'Tracking link for {{name}}' })}</small>
              <a className="trk-share-url" href={link} target="_blank" rel="noopener noreferrer" dir="ltr">{link.replace(/^https?:\/\//, '')}</a>
              <div className="trk-contact">
                <button type="button" className="trk-btn sm" onClick={copyLink}><Copy size={15} aria-hidden="true" />{t('trackPage.copy', 'Copy')}</button>
                {waHref(o.recipient_phone) && <a className="trk-btn sm" href={waHref(o.recipient_phone, waText)} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} aria-hidden="true" />{t('trackPage.send_wa', 'Send on WhatsApp')}</a>}
              </div>
              <p className="trk-muted">{t('trackPage.link_hint', { name: firstName(o.recipient_name) || t('trackPage.the_customer', 'the customer'), defaultValue: '{{name}} sees the same journey, the driver\'s first name and the expected time.' })}</p>
            </section>
          )}
        </aside>
      </div>

      {panel && (
        <>
          <div className="trk-scrim" onClick={() => setPanel(false)} />
          <div className="trk-panel" role="dialog" aria-modal="true" aria-label={t('trackPage.open_order', 'Open order')}>
            <OrderDetail orderId={o.id} embedded wide onClose={() => setPanel(false)} onChanged={load} />
          </div>
        </>
      )}
      <Toast toasts={toasts} />
    </div>
  );
}
