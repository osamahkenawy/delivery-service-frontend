/**
 * ShipmentTimeline — status stepper used by the tracking pages
 * (ShipmentTracking quick-track + drawer, TrackingPublic).
 *
 * Renders an ordered list (Order placed → Confirmed → Driver assigned →
 * Picked up → On the way → Delivered) with a timestamp per reached step,
 * the current step marked with aria-current="step", and failed / returned /
 * cancelled shown as a branch after the last step the order reached.
 *
 * Props:
 *   status      current order status
 *   timeline    [{status, at, note?}] (C5 tracking contract, oldest first)
 *   statusLogs  fallback [{status, created_at, note}] when `timeline` is absent
 *   pickedUpAt  optional orders.picked_up_at (helps place failed/returned orders)
 *   variant     'vertical' (default) | 'horizontal' (falls back to vertical when narrow)
 *   theme       'light' (default) | 'dark' (for dark panels)
 *   showHistory render a collapsible "full history" list of every status event
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Clock, CheckCircle, User, Package, DeliveryTruck, Check, Xmark,
  NavArrowRight, Prohibition,
} from 'iconoir-react';
import './ShipmentTimeline.css';

const MAIN_STEPS = [
  { key: 'pending',    statuses: ['pending'],              Icon: Clock },
  { key: 'confirmed',  statuses: ['confirmed'],            Icon: CheckCircle },
  { key: 'assigned',   statuses: ['assigned', 'accepted', 'pickup_assigned'], Icon: User },
  { key: 'picked_up',  statuses: ['picked_up'],            Icon: Package },
  { key: 'in_transit', statuses: ['in_transit', 'delivery_assigned'], Icon: DeliveryTruck },
  { key: 'out_for_delivery', statuses: ['out_for_delivery'], Icon: DeliveryTruck },
  { key: 'delivered',  statuses: ['delivered'],            Icon: Check },
];

const EXCEPTIONS = {
  failed:    { Icon: Xmark,         tone: 'danger' },
  returned:  { Icon: NavArrowRight, tone: 'warning' },
  cancelled: { Icon: Prohibition,   tone: 'muted' },
};

/* English fallbacks for trackingPublic.status.* (keys already exist in every locale except "accepted") */
const STATUS_DEFAULTS = {
  pending: 'Order Placed', confirmed: 'Confirmed', assigned: 'Driver Assigned', accepted: 'Driver Accepted',
  picked_up: 'Picked Up', in_transit: 'In Transit', out_for_delivery: 'Out for Delivery', delivered: 'Delivered',
  pickup_assigned: 'Pickup Driver Assigned', delivery_assigned: 'Delivery Driver Assigned',
  failed: 'Delivery Failed', returned: 'Returned', cancelled: 'Cancelled',
};

/* Confirmed is a step only for orders that went through it: the usual flow (Pending → Assigned → …)
   never does, and the tracker showed it as completed, with no time, for orders never confirmed */
const visited = (key, status, events) => status === key || events.some(e => e.status === key);
const FINISHED = ['delivered', 'failed', 'returned', 'cancelled'];
/* In Transit (at a warehouse or hub) likewise shows only for orders that went through it: most go from
   Picked Up straight to Out for Delivery. Out for Delivery is ahead of every open order, and shows on a
   finished one only if it went through it (orders before the step existed never did). */
const stepsFor = (status, events) => MAIN_STEPS.filter(s => {
  // (In Transit counts Delivery Assigned: given its driver at the warehouse)
  if (s.key === 'confirmed' || s.key === 'in_transit') return s.statuses.some(st => visited(st, status, events));
  if (s.key === 'out_for_delivery') return !FINISHED.includes(status) || visited(s.key, status, events);
  return true;
});
const stepIndexIn = (steps, status) => steps.findIndex(s => s.statuses.includes(status));

/**
 * Server DATETIMEs come back as naive 'YYYY-MM-DD HH:mm:ss' strings in UTC
 * (see NotificationBell). Treat naive strings as UTC; keep explicit offsets as-is.
 */
export function parseServerDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') return new Date(v);
  const s = String(v).trim();
  let d;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) d = new Date(s);
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(`${s}T00:00:00Z`);
  else d = new Date(s.replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(date, lang, opts = { dateStyle: 'medium', timeStyle: 'short' }) {
  if (!date) return '';
  try { return new Intl.DateTimeFormat(lang || undefined, opts).format(date); }
  catch { return date.toLocaleString(); }
}

/**
 * Normalise the ETA field of the tracking contract. Accepts an ISO/naive
 * datetime, a number of minutes, or an object like {at, minutes}.
 * Returns {at: Date|null, minutes: number|null} or null.
 */
export function normalizeEta(eta) {
  if (eta === null || eta === undefined || eta === '' || eta === false) return null;
  let at = null;
  let minutes = null;
  if (typeof eta === 'object' && !(eta instanceof Date)) {
    at = parseServerDate(eta.at ?? eta.estimated_at ?? eta.estimated_delivery_at ?? eta.arrival ?? eta.time ?? null);
    const m = Number(eta.minutes ?? eta.eta_minutes ?? eta.duration_minutes);
    minutes = Number.isFinite(m) && m >= 0 ? Math.round(m) : null;
  } else if (typeof eta === 'number' || /^\d+(\.\d+)?$/.test(String(eta).trim())) {
    const n = Number(eta);
    if (n < 100000) minutes = Math.round(n);   // a duration in minutes
    else at = new Date(n);                      // an epoch timestamp
  } else {
    at = parseServerDate(eta);
  }
  if (!at && minutes !== null) at = new Date(Date.now() + minutes * 60000);
  if (at && minutes === null) {
    const diff = Math.round((at.getTime() - Date.now()) / 60000);
    if (diff >= 0 && diff <= 24 * 60) minutes = diff;
  }
  if (!at) return null;
  return { at, minutes };
}

/** "Estimated arrival" chip. Renders nothing when no usable ETA. */
export function EtaNotice({ eta, theme = 'light', className = '' }) {
  const { t, i18n } = useTranslation();
  const info = normalizeEta(eta);
  if (!info) return null;
  const sameDay = info.at.toDateString() === new Date().toDateString();
  const when = formatDateTime(info.at, i18n.language, sameDay ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className={`stl-eta stl-eta--${theme} ${className}`.trim()}>
      <Clock width={14} height={14} aria-hidden="true" />
      <span>{t('trackingTimeline.eta', 'Estimated arrival')}:</span>
      <strong><time dateTime={info.at.toISOString()}>{when}</time></strong>
      {info.minutes !== null && info.minutes > 0 && (
        <span className="stl-eta-mins">({t('trackingTimeline.eta_minutes', 'about {{count}} min', { count: info.minutes })})</span>
      )}
    </div>
  );
}

function normalizeEvents(timeline, statusLogs) {
  const src = Array.isArray(timeline) && timeline.length ? timeline : (Array.isArray(statusLogs) ? statusLogs : []);
  return src
    .filter(e => e && e.status)
    .map(e => ({ status: e.status, at: parseServerDate(e.at ?? e.created_at), note: e.note || e.notes || '' }));
}

const lastEventOf = (events, statuses) => {
  for (let i = events.length - 1; i >= 0; i--) if (statuses.includes(events[i].status)) return events[i];
  return null;
};

function buildItems(status, events, pickedUpAt) {
  const exception = EXCEPTIONS[status] ? status : null;
  const steps = stepsFor(status, events);
  const pickedUpIdx = stepIndexIn(steps, 'picked_up');
  let reached;
  if (!exception) {
    reached = Math.max(0, stepIndexIn(steps, status));
  } else {
    reached = events.reduce((max, e) => Math.max(max, stepIndexIn(steps, e.status)), 0);
    if (pickedUpAt && reached < pickedUpIdx && status !== 'cancelled') reached = pickedUpIdx;
    reached = Math.min(reached, steps.length - 2); // never "delivered" on an exception branch
  }

  const items = [];
  steps.forEach((step, idx) => {
    if (exception && idx > reached) return; // the order left the happy path — hide unreachable steps
    let state;
    if (exception) state = 'done';
    else if (idx < reached) state = 'done';
    else if (idx === reached) state = 'current';
    else state = 'upcoming';
    const ev = state === 'upcoming' ? null : lastEventOf(events, step.statuses);
    items.push({
      key: step.key,
      labelStatus: step.key === 'assigned' && status === 'accepted' ? 'accepted' : step.key,
      state,
      tone: step.key === 'delivered' && state === 'current' ? 'success' : 'default',
      Icon: step.Icon,
      at: ev?.at || null,
      note: '',
      number: idx + 1,
    });
  });

  if (exception) {
    // a returned order that failed first shows both branch steps
    if (exception === 'returned' && events.some(e => e.status === 'failed')) {
      const ev = lastEventOf(events, ['failed']);
      items.push({ key: 'failed', labelStatus: 'failed', state: 'done', tone: 'danger', Icon: EXCEPTIONS.failed.Icon, at: ev?.at || null, note: ev?.note || '' });
    }
    const ev = lastEventOf(events, [exception]);
    items.push({
      key: exception, labelStatus: exception, state: 'current', tone: EXCEPTIONS[exception].tone,
      Icon: EXCEPTIONS[exception].Icon, at: ev?.at || null, note: ev?.note || '',
    });
  }
  return items;
}

/** The same steps for pages that draw their own journey (TrackingPublic): { events, items } */
export function buildJourney(status, timeline, statusLogs, pickedUpAt) {
  const events = normalizeEvents(timeline, statusLogs);
  return { events, items: status ? buildItems(status, events, pickedUpAt) : [] };
}

export default function ShipmentTimeline({
  status, timeline, statusLogs, pickedUpAt,
  variant = 'vertical', theme = 'light', showHistory = false, className = '',
}) {
  const { t, i18n } = useTranslation();
  const events = useMemo(() => normalizeEvents(timeline, statusLogs), [timeline, statusLogs]);
  const items = useMemo(() => buildItems(status, events, pickedUpAt), [status, events, pickedUpAt]);
  if (!status) return null;

  const label = (s) => t('trackingPublic.status.' + s, STATUS_DEFAULTS[s] || s);
  const stateText = {
    done: t('trackingTimeline.state_done', 'Completed'),
    current: t('trackingTimeline.state_current', 'Current status'),
    upcoming: t('trackingTimeline.state_upcoming', 'Upcoming'),
  };
  const outcome = status === 'delivered' ? 'delivered' : EXCEPTIONS[status] ? 'exception' : 'active';

  return (
    <div className={`stl-wrap stl--${theme} ${className}`.trim()}>
      <ol
        className={`stl-list stl-list--${variant}`}
        data-outcome={outcome}
        aria-label={t('trackingTimeline.aria_label', 'Shipment progress')}
      >
        {items.map((it, i) => {
          const next = items[i + 1];
          const lineDone = next && next.state !== 'upcoming';
          const { Icon } = it;
          return (
            <li
              key={it.key}
              className={`stl-item is-${it.state} tone-${it.tone}`}
              data-line={next ? (lineDone ? 'done' : 'todo') : undefined}
              aria-current={it.state === 'current' ? 'step' : undefined}
            >
              <span className="stl-marker" aria-hidden="true">
                {it.state === 'upcoming'
                  ? <span className="stl-num">{it.number}</span>
                  : it.state === 'current' || it.tone !== 'default'
                    ? <Icon width={15} height={15} />
                    : <Check width={15} height={15} />}
              </span>
              <span className="stl-body">
                <span className="stl-label">{label(it.labelStatus)}</span>
                <span className="stl-sr"> — {stateText[it.state]}</span>
                {it.at && (
                  <time className="stl-time" dateTime={it.at.toISOString()}>
                    {formatDateTime(it.at, i18n.language)}
                  </time>
                )}
                {it.note && <span className="stl-note">{it.note}</span>}
              </span>
            </li>
          );
        })}
      </ol>

      {showHistory && events.length > 0 && (
        <details className="stl-history">
          <summary>{t('trackingTimeline.full_history', 'Full history ({{count}} updates)', { count: events.length })}</summary>
          <ol className="stl-history-list">
            {events.map((e, i) => (
              <li key={i}>
                <span className="stl-history-status">{label(e.status)}</span>
                {e.at && <time dateTime={e.at.toISOString()}>{formatDateTime(e.at, i18n.language)}</time>}
                {e.note && <span className="stl-note">{e.note}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
