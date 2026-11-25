/*
 * ORD-2 · Order panel (Figma 13 Orders › "ORD-2 · Order panel — Assigned,
 * web-first [Now]"): the one place for an order, as a 560 drawer over the list.
 * Header (prev/next, Print label, open full page, close), the next step with
 * its actions, then Live · Recipient · Money · Packages · Proof · Timeline · Share.
 *
 * Completing jobs for drivers from the web is first class (SPEC §4.12): the
 * server only moves one step at a time, so "Mark delivered" walks through
 * picked up → on the way → delivered and records who did it.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MapContainer, TileLayer, CircleMarker } from 'react-leaflet';
import {
  ChevronUp, ChevronDown, Printer, SquareArrowOutUpRight, X, Copy, Zap, BadgeCheck, PackageCheck, RefreshCw,
  Ellipsis, Truck, PackageX, Undo2, CalendarClock, UserPlus, CircleSlash, MapPin, MapPinOff, MessageCircle, Link2,
  ExternalLink, Info, HandCoins, CircleCheck, Bot, Camera,
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';
import { fmtCurrency } from '../../utils/currency';
import { Avatar, Button, IconButton, Skeleton, StatusChip } from '../components/ui';
import { Popover, useToast } from '../components/overlays';
import { orderStatus } from '../lib/status';
import { formatTime, fromOrdersListShifted, fromServerUtc } from '../lib/time';
import { CANCELLABLE, hasPin, orderArea, shortName, isCollected, todayIso } from '../lib/orders';
import { MarkDeliveredDialog, StatusDialog } from './orderDialogs';

const SECTIONS = [
  { key: 'live', label: 'Live' },
  { key: 'recipient', label: 'Recipient' },
  { key: 'money', label: 'Money' },
  { key: 'packages', label: 'Packages' },
  { key: 'proof', label: 'Proof' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'share', label: 'Share' },
];
const PAYMENT = { cod: 'Collect at the door', prepaid: 'Prepaid', credit: 'Customer account', wallet: 'Wallet', card: 'Credit card', payment_link: 'Payment link', bank_transfer: 'Bank transfer' };

const digits = (phone) => String(phone || '').replace(/[^\d]/g, '');
const fileUrl = (p) => (!p ? '' : /^https?:\/\//.test(p) ? p : `/${String(p).replace(/^\/+/, '')}`);

function Contact({ phone, name, t, onCopy }) {
  if (!phone) return null;
  return (
    <span className="v2-panel__contact">
      <button type="button" className="v2-btn v2-btn--ghost v2-btn--s" onClick={() => onCopy(phone)} aria-label={t('v2.panel.copy_phone', 'Copy {{phone}}', { phone })}>
        <span className="v2-num">{phone}</span><Copy aria-hidden="true" strokeWidth={2} />
      </button>
      <a className="v2-btn v2-btn--secondary v2-btn--s" href={`https://wa.me/${digits(phone)}`} target="_blank" rel="noopener noreferrer"
        aria-label={t('v2.panel.whatsapp_to', 'WhatsApp {{name}}', { name })}>
        <MessageCircle aria-hidden="true" strokeWidth={2} />WhatsApp
      </a>
    </span>
  );
}

export default function OrderPanel({ id, ids = [], onNavigate, onClose, onChanged, onAssign, onCancel, onPrint, onCopyLink }) {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const timeZone = tenant?.timezone || user?.tenant?.timezone || 'Asia/Dubai';
  const money = useCallback((v) => fmtCurrency(v, tenant?.currency || 'AED'), [tenant?.currency]);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [reload, setReload] = useState(0);
  const [active, setActive] = useState('live');
  const [change, setChange] = useState(null);
  const [delivering, setDelivering] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const bodyRef = useRef(null);
  const closeRef = useRef(null);
  const sectionRefs = useRef({});

  useEffect(() => {
    let alive = true;
    setError(null);
    api.get(`/orders/${id}`).then((res) => {
      if (!alive) return;
      if (res?.success) setOrder(res.data); else setError(res?.message || 'error');
    }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [id, reload]);
  useEffect(() => { setOrder(null); bodyRef.current?.scrollTo?.(0, 0); setActive('live'); }, [id]);
  useEffect(() => { closeRef.current?.focus(); }, []);

  // Esc closes; ↑/↓ (or k/j) move between orders when focus isn't in a field
  const pos = ids.indexOf(String(id));
  const go = useCallback((delta) => { const next = ids[pos + delta]; if (next) onNavigate(next); }, [ids, pos, onNavigate]);
  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector('.v2-dialog-scrim')) return;
      if (e.key === 'Escape') { onClose(); return; }
      if (e.target.closest('input, textarea, select')) return;
      if (e.key === 'ArrowUp' || e.key === 'k') go(-1);
      if (e.key === 'ArrowDown' || e.key === 'j') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);

  // Section anchors follow the scroll
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !order) return undefined;
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.dataset.section);
    }, { root, rootMargin: '0px 0px -70% 0px' });
    Object.values(sectionRefs.current).forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [order]);
  const jump = (key) => {
    setActive(key);
    const el = sectionRefs.current[key];
    if (el && bodyRef.current) bodyRef.current.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' });
  };

  const changed = () => { setReload((n) => n + 1); onChanged?.(); };
  const copy = async (text, title) => {
    try { await navigator.clipboard.writeText(text); showToast({ title: title || t('v2.panel.copied', 'Copied') }); }
    catch { showToast({ tone: 'error', title: text }); }
  };

  const st = order ? orderStatus(order.status) : null;
  const driverShort = shortName(order?.driver_name);
  const at = (value, shifted) => {
    const d = shifted ? fromOrdersListShifted(value) : fromServerUtc(value);
    if (!d) return '';
    const sameDay = todayIso(timeZone) === new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
    const day = sameDay ? t('v2.orders.today', 'Today')
      : new Intl.DateTimeFormat(i18n.language?.startsWith('en') ? 'en-GB' : i18n.language, { day: 'numeric', month: 'short', timeZone }).format(d);
    return `${day} ${formatTime(d, { timeZone })}`;
  };

  /* The next step for this status, with its actions (SPEC ORD-2) */
  const changes = order ? {
    picked_up: {
      title: t('v2.panel.pickup_title', 'Mark {{id}} picked up?', { id: order.order_number }), steps: ['picked_up'], icon: PackageCheck,
      confirm: t('v2.panel.mark_picked_up', 'Mark picked up'), doneTitle: t('v2.panel.picked_up_done', 'Marked picked up'), failTitle: t('v2.panel.change_failed', 'Couldn’t update the order'),
      note: t('v2.orders.completed_web', 'Completed from the web by {{name}}', { name: user?.full_name || '' }),
      impact: t('v2.panel.pickup_impact', 'If recipient messages are on, the recipient is told the parcel was picked up. This can’t be undone.'),
    },
    // On the way = Out for delivery (In Transit is a warehouse step, chosen in the classic Orders page)
    in_transit: {
      title: t('v2.panel.transit_title', 'Mark {{id}} on the way?', { id: order.order_number }), steps: ['out_for_delivery'], icon: Truck,
      confirm: t('v2.panel.mark_on_the_way', 'Mark on the way'), doneTitle: t('v2.panel.transit_done', 'Marked on the way'), failTitle: t('v2.panel.change_failed', 'Couldn’t update the order'),
      impact: t('v2.panel.transit_impact', 'If recipient messages are on, the recipient gets the tracking link now.'),
    },
    failed: {
      title: t('v2.panel.failed_title', 'Mark {{id}} not delivered?', { id: order.order_number }), steps: ['failed'], icon: PackageX, danger: true, needsNote: true,
      noteLabel: t('v2.panel.failed_reason', 'What happened?'), notePlaceholder: t('v2.panel.failed_ph', 'e.g. Recipient not answering'),
      confirm: t('v2.panel.mark_not_delivered', 'Mark not delivered'), doneTitle: t('v2.panel.failed_done', 'Marked not delivered'), failTitle: t('v2.panel.change_failed', 'Couldn’t update the order'),
      impact: t('v2.panel.failed_impact', 'It moves to Not delivered, where you can reschedule it or mark it returned.'),
    },
    reschedule: {
      title: t('v2.panel.reschedule_title', 'Try {{id}} again?', { id: order.order_number }), steps: ['confirmed'], icon: CalendarClock,
      confirm: t('v2.panel.reschedule', 'Back to To assign'), doneTitle: t('v2.panel.reschedule_done', 'Back in To assign'), failTitle: t('v2.panel.change_failed', 'Couldn’t update the order'),
      impact: t('v2.panel.reschedule_impact', 'The order goes back to To assign so you can give it to a driver again. If recipient messages are on, the recipient gets an “Order confirmed” message.'),
    },
    returned: {
      title: t('v2.panel.return_title', 'Mark {{id}} returned?', { id: order.order_number }), steps: ['returned'], icon: Undo2, danger: true,
      noteLabel: t('v2.panel.return_where', 'Where does the parcel go back to? (optional)'),
      confirm: t('v2.panel.mark_returned', 'Mark returned'), doneTitle: t('v2.panel.return_done', 'Marked returned'), failTitle: t('v2.panel.change_failed', 'Couldn’t update the order'),
      impact: t('v2.panel.return_impact', 'Returned is final: the order can’t be reopened. Nothing is collected at the door; the delivery price stays on the order.'),
    },
  } : {};

  const next = (() => {
    if (!order) return null;
    const s = order.status;
    if (s === 'pending' || s === 'confirmed') {
      return {
        title: t('v2.panel.next_assign', 'Next: assign a driver'),
        detail: t('v2.panel.next_assign_detail', 'It waits in To assign until a driver has it.'),
        primary: { label: t('v2.orders.assign', 'Assign'), icon: UserPlus, onClick: () => onAssign(order) },
      };
    }
    if (s === 'assigned' || s === 'accepted') {
      return {
        title: t('v2.panel.next_deliver', 'Next: mark it delivered'),
        detail: s === 'assigned'
          ? t('v2.panel.next_waiting_detail', '{{driver}} hasn’t accepted in the app yet. If they don’t use the app, update this order from here.', { driver: driverShort })
          : t('v2.panel.next_accepted_detail', '{{driver}} accepted it. Update it from here if they call it in.', { driver: driverShort }),
        primary: { label: t('v2.orders.mark_confirm', 'Mark delivered'), icon: BadgeCheck, onClick: () => setDelivering(true) },
        secondary: { label: t('v2.panel.mark_picked_up', 'Mark picked up'), icon: PackageCheck, onClick: () => setChange('picked_up') },
        tertiary: { label: t('v2.panel.reassign', 'Reassign'), icon: RefreshCw, onClick: () => onAssign(order) },
      };
    }
    // Its own pickup driver collects it first
    if (s === 'pickup_assigned') {
      return {
        title: t('v2.panel.next_pickup', 'Next: the pickup'),
        detail: t('v2.panel.next_pickup_detail', '{{driver}} collects it from the merchant.', { driver: order.pickup_driver_name || driverShort }),
        primary: { label: t('v2.panel.mark_picked_up', 'Mark picked up'), icon: PackageCheck, onClick: () => setChange('picked_up') },
        tertiary: { label: t('v2.panel.reassign', 'Reassign'), icon: RefreshCw, onClick: () => onAssign(order) },
      };
    }
    if (s === 'picked_up' || s === 'in_transit' || s === 'delivery_assigned' || s === 'out_for_delivery') {
      return {
        title: t('v2.panel.next_deliver', 'Next: mark it delivered'),
        detail: t('v2.panel.next_transit_detail', '{{driver}} has the parcel.', { driver: driverShort }),
        primary: { label: t('v2.orders.mark_confirm', 'Mark delivered'), icon: BadgeCheck, onClick: () => setDelivering(true) },
        secondary: s !== 'out_for_delivery'
          ? { label: t('v2.panel.mark_on_the_way', 'Mark on the way'), icon: Truck, onClick: () => setChange('in_transit') }
          : { label: t('v2.panel.mark_not_delivered', 'Mark not delivered'), icon: PackageX, onClick: () => setChange('failed') },
        // Kept in "More" so the row fits the drawer, like the design's three actions + More
        extra: s !== 'out_for_delivery' ? [{ label: t('v2.panel.mark_not_delivered', 'Mark not delivered'), icon: PackageX, onClick: () => setChange('failed') }] : [],
      };
    }
    if (s === 'failed') {
      return {
        title: t('v2.panel.next_failed', 'Not delivered: try again or return it'),
        detail: order.failure_reason || t('v2.panel.next_failed_detail', 'Reschedule puts it back in To assign.'),
        primary: { label: t('v2.home.na.reschedule', 'Reschedule'), icon: CalendarClock, onClick: () => setChange('reschedule') },
        secondary: { label: t('v2.panel.mark_returned', 'Mark returned'), icon: Undo2, onClick: () => setChange('returned') },
      };
    }
    return null;
  })();

  const lat = parseFloat(order?.recipient_lat);
  const lng = parseFloat(order?.recipient_lng);
  const pin = order && hasPin(order);
  const logs = order?.status_logs || [];

  return (
    <aside className="v2-portal v2-panel" role="dialog" aria-modal="false" aria-label={order ? order.order_number : t('v2.panel.order', 'Order')}>
      <div className="v2-panel__header">
        <div className="v2-panel__nav">
          <IconButton icon={ChevronUp} size="s" muted label={t('v2.panel.prev', 'Previous order')} disabled={pos <= 0} onClick={() => go(-1)} />
          <IconButton icon={ChevronDown} size="s" muted label={t('v2.panel.next', 'Next order')} disabled={pos < 0 || pos >= ids.length - 1} onClick={() => go(1)} />
          {pos >= 0 && <span className="v2-panel__pos">{t('v2.panel.position', '{{n}} of {{total}}', { n: pos + 1, total: ids.length })}</span>}
          <span className="v2-panel__spacer" />
          {order && <Button size="s" icon={Printer} onClick={() => onPrint(order)}>{t('v2.orders.print_label', 'Print label')}</Button>}
          <IconButton icon={SquareArrowOutUpRight} size="s" muted className="v2-flip-rtl" label={t('v2.panel.full_page', 'Open full page')} onClick={() => navigate(`/orders/${id}`)} />
          <IconButton ref={closeRef} icon={X} size="s" muted label={t('v2.panel.close', 'Close')} onClick={onClose} />
        </div>

        {!order ? (
          error ? <p className="v2-panel__error">{t('v2.panel.error', 'This order didn’t load.')} <button type="button" className="v2-linkbtn" onClick={() => setReload((n) => n + 1)}>{t('v2.common.try_again', 'Try again')}</button></p>
            : <><Skeleton width="60%" height={30} /><Skeleton width="80%" /></>
        ) : (
          <>
            <div className="v2-panel__title-row">
              <h2 className="v2-panel__title v2-num">{order.order_number}</h2>
              <IconButton icon={Copy} size="s" muted label={t('v2.panel.copy_id', 'Copy order ID')} onClick={() => copy(order.order_number, t('v2.panel.id_copied', 'Order ID copied'))} />
              <StatusChip status={order.status} size="m" t={t} />
              {order.order_type && order.order_type !== 'standard' && (
                <span className="v2-service">{order.order_type === 'express' && <Zap aria-hidden="true" strokeWidth={2} />}
                  {t(`v2.panel.service_${order.order_type}`, order.order_type.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()))}
                </span>
              )}
            </div>
            <p className="v2-panel__subtitle">{[order.recipient_name, orderArea(order), order.company_name || order.client_name].filter(Boolean).join(' · ')}</p>
            {next && (
              <div className="v2-nextstep">
                <div className="v2-nextstep__text">
                  <p className="v2-nextstep__title">{next.title}</p>
                  <p className="v2-nextstep__detail">{next.detail}</p>
                </div>
                <div className="v2-nextstep__actions">
                  <Button size="s" variant="primary" icon={next.primary.icon} onClick={next.primary.onClick}>{next.primary.label}</Button>
                  {next.secondary && <Button size="s" icon={next.secondary.icon} onClick={next.secondary.onClick}>{next.secondary.label}</Button>}
                  {next.tertiary && <Button size="s" variant="tertiary" icon={next.tertiary.icon} onClick={next.tertiary.onClick}>{next.tertiary.label}</Button>}
                  <span className="v2-panel__spacer" />
                  <IconButton ref={moreRef} icon={Ellipsis} size="s" muted label={t('v2.panel.more', 'More')} onClick={() => setMoreOpen((o) => !o)} />
                </div>
              </div>
            )}
            {!next && (
              <div className="v2-panel__more-row">
                <IconButton ref={moreRef} icon={Ellipsis} size="s" muted label={t('v2.panel.more', 'More')} onClick={() => setMoreOpen((o) => !o)} />
              </div>
            )}
            <Popover open={moreOpen} anchorRef={moreRef} onClose={() => setMoreOpen(false)} align="end" width={220} role="menu">
              {(next?.extra || []).map((x) => (
                <button key={x.label} type="button" role="menuitem" className="v2-menuitem" onClick={() => { setMoreOpen(false); x.onClick(); }}>
                  <x.icon aria-hidden="true" strokeWidth={2} />{x.label}
                </button>
              ))}
              <button type="button" role="menuitem" className="v2-menuitem" onClick={() => { setMoreOpen(false); navigate(`/orders/${id}`); }}>
                <SquareArrowOutUpRight aria-hidden="true" strokeWidth={2} />{t('v2.panel.edit', 'Edit on the full page')}
              </button>
              {order.tracking_token && (
                <button type="button" role="menuitem" className="v2-menuitem" onClick={() => { setMoreOpen(false); onCopyLink(order); }}>
                  <Link2 aria-hidden="true" strokeWidth={2} />{t('v2.orders.copy_link', 'Copy tracking link')}
                </button>
              )}
              {CANCELLABLE.includes(order.status) && (
                <>
                  <div className="v2-menu-sep" />
                  <button type="button" role="menuitem" className="v2-menuitem is-danger" onClick={() => { setMoreOpen(false); onCancel(order); }}>
                    <CircleSlash aria-hidden="true" strokeWidth={2} />{t('v2.orders.cancel_one', 'Cancel order')}
                  </button>
                </>
              )}
            </Popover>
          </>
        )}
      </div>

      {order && (
        <>
          <nav className="v2-anchors" aria-label={t('v2.panel.sections', 'Order sections')}>
            {SECTIONS.map((s) => (
              <button key={s.key} type="button" className={`v2-anchor${active === s.key ? ' is-active' : ''}`}
                aria-current={active === s.key ? 'true' : undefined} onClick={() => jump(s.key)}>
                {t(`v2.panel.s_${s.key}`, s.label)}
              </button>
            ))}
          </nav>

          <div className="v2-panel__body" ref={bodyRef}>
            {/* Live */}
            <section className="v2-psection" data-section="live" ref={(el) => { sectionRefs.current.live = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.s_live', 'Live')}</h3>
              <div className="v2-minimap">
                {pin ? (
                  <MapContainer center={[lat, lng]} zoom={14} zoomControl={false} dragging={false} scrollWheelZoom={false}
                    doubleClickZoom={false} keyboard={false} className="v2-minimap__map">
                    <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap" />
                    <CircleMarker center={[lat, lng]} radius={9} pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#cf3f26', fillOpacity: 1 }} />
                  </MapContainer>
                ) : (
                  <div className="v2-minimap__none"><MapPinOff aria-hidden="true" strokeWidth={2} />{t('v2.panel.no_pin_map', 'No pin for this address yet, so there’s no map.')}</div>
                )}
                <span className="v2-minimap__hint">
                  <MapPin aria-hidden="true" strokeWidth={2} />
                  {order.driver_id
                    ? t('v2.panel.destination_only', 'Destination only: the driver’s live location shows in Dispatch')
                    : t('v2.panel.destination', 'Destination')}
                </span>
              </div>
              {order.driver_id ? (
                <div className="v2-pdriver">
                  <Avatar name={order.driver_name} size={40} />
                  <div className="v2-pdriver__text">
                    <p className="v2-strong">{order.driver_name}</p>
                    <p className="v2-sub">{[order.vehicle_type, order.vehicle_plate].filter(Boolean).join(' · ') || t('v2.panel.driver', 'Driver')}</p>
                    <Contact phone={order.driver_phone} name={order.driver_name} t={t} onCopy={(p) => copy(p, t('v2.panel.phone_copied', 'Phone number copied'))} />
                  </div>
                </div>
              ) : (
                <p className="v2-sub">{t('v2.panel.no_driver', 'No driver yet.')}</p>
              )}
            </section>

            {/* Recipient */}
            <section className="v2-psection" data-section="recipient" ref={(el) => { sectionRefs.current.recipient = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.s_recipient', 'Recipient')}</h3>
              <p className="v2-strong">{order.recipient_name}</p>
              <Contact phone={order.recipient_phone} name={order.recipient_name} t={t} onCopy={(p) => copy(p, t('v2.panel.phone_copied', 'Phone number copied'))} />
              <p className="v2-panel__address">{order.recipient_address}</p>
              {(order.recipient_area || order.recipient_emirate) && <p className="v2-panel__address">{[order.recipient_area, order.recipient_emirate].filter(Boolean).join(' · ')}</p>}
              {order.delivery_notes && <p className="v2-sub">{t('v2.panel.notes', 'Notes')}: {order.delivery_notes}</p>}
              <span className={`v2-chip v2-chip--m ${pin ? 'v2-tone--done' : 'v2-tone--attention'}`}>
                {pin ? <MapPin aria-hidden="true" strokeWidth={2} /> : <MapPinOff aria-hidden="true" strokeWidth={2} />}
                {pin ? t('v2.panel.pin_set', 'Pin set') : t('v2.orders.no_pin', 'No pin')}
              </span>
            </section>

            {/* Money */}
            <section className="v2-psection" data-section="money" ref={(el) => { sectionRefs.current.money = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.s_money', 'Money')}</h3>
              <div className="v2-kv"><span>{t('v2.panel.payment', 'Payment')}</span><strong>{t(`v2.orders.pay_${order.payment_method}`, PAYMENT[order.payment_method] || order.payment_method || '—')}</strong></div>
              {order.payment_method === 'cod' && (
                <div className="v2-kv">
                  <span>{t('v2.panel.amount_to_collect', 'Amount to collect')}</span>
                  <span className="v2-kv__value">
                    <span className={`v2-chip ${isCollected(order) ? 'v2-tone--done' : 'v2-tone--todo'}`}>
                      {isCollected(order) ? <CircleCheck aria-hidden="true" strokeWidth={2} /> : <HandCoins aria-hidden="true" strokeWidth={2} />}
                      {isCollected(order) ? t('v2.orders.collected', 'Collected') : t('v2.panel.to_collect', 'To collect')}
                    </span>
                    <strong className="v2-num">{money(order.cod_amount)}</strong>
                  </span>
                </div>
              )}
              <div className="v2-kv"><span>{t('v2.orders.col_price', 'Delivery price')}</span><strong className="v2-num">{money(order.delivery_fee)}</strong></div>
              {Number(order.discount) > 0 && <div className="v2-kv"><span>{t('v2.panel.discount', 'Discount')}</span><strong className="v2-num">− {money(order.discount)}</strong></div>}
            </section>

            {/* Packages */}
            <section className="v2-psection" data-section="packages" ref={(el) => { sectionRefs.current.packages = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.s_packages', 'Packages')}</h3>
              {(order.packages || []).length ? (
                <>
                  <p className="v2-sub">{t('v2.panel.packages_count', '{{count}} packages', { count: order.packages.length })}</p>
                  <ul className="v2-plist">
                    {order.packages.map((p) => (
                      <li key={p.id}><span className="v2-num">{p.barcode || p.tracking_number || p.package_number || `#${p.sequence}`}</span>
                        {p.weight_kg ? <span className="v2-sub">{Number(p.weight_kg)} kg</span> : null}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="v2-sub">{order.weight_kg ? t('v2.panel.one_package_weight', 'One package · {{kg}} kg', { kg: Number(order.weight_kg) }) : t('v2.panel.one_package', 'One package')}</p>
              )}
            </section>

            {/* Proof */}
            <section className="v2-psection" data-section="proof" ref={(el) => { sectionRefs.current.proof = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.s_proof', 'Proof')}</h3>
              {(order.photos || []).length ? (
                <div className="v2-proof">
                  {order.photos.map((ph) => (
                    <a key={ph.id} href={fileUrl(ph.photo_url)} target="_blank" rel="noopener noreferrer" className="v2-proof__item">
                      <img src={fileUrl(ph.photo_url)} alt={ph.caption || t('v2.panel.proof_photo', 'Delivery photo')} loading="lazy" />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="v2-sub"><Camera className="v2-inline-icon" aria-hidden="true" strokeWidth={2} />
                  {t('v2.panel.no_proof', 'No photo yet. Photos the driver takes in the app show here; orders completed from the web say who completed them in the timeline.')}
                </p>
              )}
            </section>

            {/* Timeline */}
            <section className="v2-psection" data-section="timeline" ref={(el) => { sectionRefs.current.timeline = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.s_timeline', 'Timeline')}</h3>
              {logs.length === 0 ? <p className="v2-sub">{t('v2.panel.no_history', 'No history yet.')}</p> : (
                <ol className="v2-activity__feed">
                  {[...logs].reverse().map((l, i, arr) => {
                    const ls = orderStatus(l.status);
                    const automatic = !l.changed_by && !l.changed_by_name;
                    return (
                      <li key={l.id || i} className={`v2-timeline${i === arr.length - 1 ? ' is-last' : ''}`}>
                        <span className="v2-timeline__rail" aria-hidden="true">
                          <span className={`v2-timeline__marker v2-tone--${ls.tone}`}><ls.Icon strokeWidth={2} /></span>
                          <span className="v2-timeline__connector" />
                        </span>
                        <span className="v2-timeline__content">
                          <span className="v2-timeline__head">
                            <StatusChip status={l.status} t={t} />
                            <time className="v2-timeline__time v2-num">{at(l.created_at)}</time>
                          </span>
                          <span className="v2-timeline__detail">
                            {automatic ? <><Bot className="v2-inline-icon" aria-hidden="true" strokeWidth={2} />{t('v2.panel.by_system', 'Automatic or from the driver app')}</>
                              : t('v2.panel.by_person', 'By {{name}}', { name: l.changed_by_name })}
                          </span>
                          {l.note && <span className="v2-timeline__meta">{l.note}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            {/* Share */}
            <section className="v2-psection" data-section="share" ref={(el) => { sectionRefs.current.share = el; }}>
              <h3 className="v2-psection__title">{t('v2.panel.share_title', 'Share tracking with the recipient')}</h3>
              {order.tracking_token ? (
                <div className="v2-panel__share">
                  <Button size="s" icon={Link2} onClick={() => onCopyLink(order)}>{t('v2.panel.copy_link_short', 'Copy link')}</Button>
                  {order.recipient_phone && (
                    <a className="v2-btn v2-btn--secondary v2-btn--s" target="_blank" rel="noopener noreferrer"
                      href={`https://wa.me/${digits(order.recipient_phone)}?text=${encodeURIComponent(t('v2.panel.share_text', 'Track your delivery {{id}}: {{url}}', { id: order.order_number, url: `${window.location.origin}/track/${order.tracking_token}` }))}`}>
                      <MessageCircle aria-hidden="true" strokeWidth={2} />WhatsApp
                    </a>
                  )}
                  <a className="v2-btn v2-btn--tertiary v2-btn--s" href={`/track/${order.tracking_token}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden="true" strokeWidth={2} />{t('v2.panel.open_tracking', 'Open page')}
                  </a>
                </div>
              ) : <p className="v2-sub">{t('v2.panel.no_tracking', 'This order has no tracking link.')}</p>}
              <p className="v2-sub v2-panel__created">
                <Info className="v2-inline-icon" aria-hidden="true" strokeWidth={2} />
                {t('v2.panel.created_at', 'Created {{when}}', { when: at(order.created_at, true) })}
              </p>
            </section>
          </div>
        </>
      )}

      <StatusDialog open={!!change} order={order} change={change ? changes[change] : null} t={t}
        onClose={() => setChange(null)} onDone={changed} />
      <MarkDeliveredDialog open={delivering} orders={order ? [order] : []} user={user} t={t}
        onClose={() => setDelivering(false)} onDone={changed} />
    </aside>
  );
}
