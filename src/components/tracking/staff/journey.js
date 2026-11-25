/**
 * journey.js: where an order is, in steps and words, for the staff Tracking page (Nov 18 2026; docs/tracking-staff-2026-11,
 * Figma RMbN "Simplify · Tracking" 591:5). Pure helpers without React: the stages of Today's journey, an order's journey
 * bar with the time of each step and the time between steps, the headline, the money and the links. pages/Tracking.jsx
 * and components/tracking/staff/* use them; docs/tracking-staff-2026-11/unit-checks.mjs checks them.
 */
import { parseServerDate } from '../../../lib/dates';

// Today's journey (GET /api/tracking/board counts the same groups): five stages on the way, two that did not go well
export const STAGES = ['waiting', 'going_to_pickup', 'picked_up', 'out_for_delivery', 'delivered'];
export const PROBLEMS = ['failed', 'returned'];
export const OPEN_STAGES = ['waiting', 'going_to_pickup', 'picked_up', 'out_for_delivery'];
export const ALL_STAGES = [...STAGES, ...PROBLEMS];
const STAGE_STATUSES = {
  waiting: ['pending', 'confirmed'],
  going_to_pickup: ['assigned', 'accepted', 'pickup_assigned'],
  picked_up: ['picked_up', 'in_transit', 'delivery_assigned'],
  out_for_delivery: ['out_for_delivery'],
  delivered: ['delivered', 'completed'],
  failed: ['failed'],
  returned: ['returned'],
};
export const FINISHED = ['delivered', 'completed', 'failed', 'returned', 'cancelled'];
export const isFinished = (status) => FINISHED.includes(status);
export const stageOf = (status) => Object.keys(STAGE_STATUSES).find(k => STAGE_STATUSES[k].includes(status)) || null;
/** On the road with the parcel (the page refreshes every 15 s then) */
export const isMoving = (status) => ['picked_up', 'out_for_delivery'].includes(status);

/** The mini journey's place: 1 placed, 2 assigned, 3 picked up, 4 out for delivery, 5 delivered; 'failed' when it ended badly */
export function miniStep(status) {
  if (['failed', 'returned', 'cancelled'].includes(status)) return 'failed';
  const i = STAGES.indexOf(stageOf(status));
  return i < 0 ? 1 : i + 1;
}

/** Milliseconds from an API time (naive strings are UTC), NaN when there is none */
export const toMs = (v) => { const d = parseServerDate(v); return d ? d.getTime() : NaN; };

/** Minutes as short words: "11 min", "1 h 27 min", "2 d 3 h" */
export function durationText(t, minutes) {
  const m = Math.max(1, Math.round(Number(minutes) || 0));
  if (m < 60) return t('trackPage.dur_m', { m, defaultValue: '{{m}} min' });
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? t('trackPage.dur_hm', { h, m: mm, defaultValue: '{{h}} h {{m}} min' }) : t('trackPage.dur_h', { h, defaultValue: '{{h}} h' });
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? t('trackPage.dur_dh', { d, h: hh, defaultValue: '{{d}} d {{h}} h' }) : t('trackPage.dur_d', { d, defaultValue: '{{d}} d' });
}

/** "20 s ago", "4 min ago", "2 h 5 min ago" */
export function agoText(t, ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return t('trackPage.ago_s', { s: Math.max(1, s), defaultValue: '{{s}} s ago' });
  return t('trackPage.ago', { time: durationText(t, s / 60), defaultValue: '{{time}} ago' });
}

const STEP_DEFS = [
  { key: 'placed', statuses: ['pending', 'confirmed'], field: 'created_at' },
  // (its time is when the driver was given the order, not when they accepted it)
  { key: 'assigned', statuses: ['assigned', 'accepted', 'pickup_assigned'], timeStatuses: ['assigned', 'pickup_assigned'], field: 'assigned_at' },
  { key: 'picked_up', statuses: ['picked_up'], field: 'picked_up_at' },
  { key: 'at_hub', statuses: ['in_transit', 'delivery_assigned'], field: 'in_transit_at', optional: true },
  { key: 'out_for_delivery', statuses: ['out_for_delivery'], field: 'out_for_delivery_at' },
  { key: 'delivered', statuses: ['delivered', 'completed'], field: 'delivered_at' },
];
const END_FIELD = { failed: 'failed_at', returned: 'returned_at', cancelled: 'cancelled_at' };

/**
 * The order's journey bar: [{ key, state, at, gap }] where state is done, current, next or failed; at the time the step
 * was reached (ms, NaN for the next ones); gap the minutes to the next step ({ minutes, ongoing }: ongoing counts to now
 * while the order is open). logs: [{ status, created_at }] oldest first (GET /orders/:id). Placed is the order's
 * created_at, every other step its latest log, else the order's own column. At the hub shows only for an order that went
 * through one. A failed, returned or cancelled order ends with that step after the last one it reached.
 */
export function journeySteps(order, logs = [], now = Date.now()) {
  const status = order?.status;
  const list = Array.isArray(logs) ? logs : [];
  const lastLog = (statuses) => {
    let at = NaN;
    for (const l of list) if (statuses.includes(l?.status)) { const ms = toMs(l.created_at); if (Number.isFinite(ms)) at = ms; }
    return at;
  };
  // (assigned_at falls back to created_at in GET /orders/:id, so a driver on the order is what says it was assigned)
  const visited = (d) => d.statuses.includes(status) || list.some(l => d.statuses.includes(l?.status))
    || (d.key === 'assigned' ? !!(order?.driver_id || order?.pickup_driver_id) : Number.isFinite(toMs(order?.[d.field])));
  const defs = STEP_DEFS.filter(d => !d.optional || visited(d) || order?.warehouse_at);
  const timeOf = (d) => {
    if (d.key === 'placed') { const c = toMs(order?.created_at); return Number.isFinite(c) ? c : lastLog(d.statuses); }
    let fromLog = lastLog(d.timeStatuses || d.statuses);
    if (!Number.isFinite(fromLog) && d.timeStatuses) fromLog = lastLog(d.statuses);
    return Number.isFinite(fromLog) ? fromLog : toMs(order?.[d.field]);
  };
  const end = END_FIELD[status] ? status : null;
  let current = defs.findIndex(d => d.statuses.includes(status));
  if (end) {
    current = 0;
    defs.forEach((d, i) => { if (d.key !== 'delivered' && i > 0 && visited(d)) current = i; });
  }
  if (current < 0) current = 0;
  const steps = [];
  defs.forEach((d, i) => {
    if (end && i > current) return;
    let state = 'next';
    if (end || i < current) state = 'done';
    else if (i === current) state = d.key === 'delivered' ? 'done' : 'current';
    steps.push({ key: d.key, state, at: state === 'next' ? NaN : timeOf(d), gap: null });
  });
  if (end) {
    if (end === 'returned' && list.some(l => l?.status === 'failed')) steps.push({ key: 'failed', state: 'failed', at: lastLog(['failed']), gap: null });
    const at = lastLog([end]);
    steps.push({ key: end, state: 'failed', at: Number.isFinite(at) ? at : toMs(order?.[END_FIELD[end]]), gap: null });
  }
  const open = !isFinished(status);
  for (let i = 0; i < steps.length - 1; i++) {
    const a = steps[i], b = steps[i + 1];
    if (Number.isFinite(a.at) && Number.isFinite(b.at) && b.at >= a.at) a.gap = { minutes: (b.at - a.at) / 60000, ongoing: false };
    else if (open && a.state === 'current' && Number.isFinite(a.at)) a.gap = { minutes: Math.max(0, (now - a.at) / 60000), ongoing: true };
  }
  return steps;
}

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
/** Who brings it: the pickup driver while it waits to be collected by one, else the delivery driver */
export const driverOf = (o) => (o?.status === 'pickup_assigned' && o?.pickup_driver_name ? o.pickup_driver_name : o?.driver_name || o?.pickup_driver_name || '');
/** The shop or sender it comes from */
export const senderOf = (o) => String(o?.company_name || o?.client_company || o?.merchant || o?.client_name || o?.sender_name || '').trim();

/** The status card's headline, in plain words */
export function headlineOf(t, o, { place, time } = {}) {
  const driver = firstName(driverOf(o));
  const customer = firstName(o?.recipient_name) || t('trackPage.the_customer', 'the customer');
  const merchant = senderOf(o);
  switch (o?.status) {
    case 'pending': case 'confirmed': return t('trackPage.head.waiting', 'Waiting for a driver');
    case 'assigned': case 'accepted': case 'pickup_assigned':
      return driver ? t('trackPage.head.going', { driver, defaultValue: '{{driver}} is going to pick it up' }) : t('trackPage.head.going_any', 'A driver is going to pick it up');
    case 'picked_up':
      return driver ? t('trackPage.head.picked', { driver, defaultValue: '{{driver}} has it' }) : t('trackPage.head.picked_any', 'Picked up');
    case 'in_transit':
      return place ? t('trackPage.head.at_hub', { place, defaultValue: 'Waiting at {{place}}' }) : t('trackPage.head.at_hub_any', 'Waiting at the warehouse');
    case 'delivery_assigned':
      return driver ? t('trackPage.head.ready', { driver, defaultValue: '{{driver}} takes it out next' }) : t('trackPage.head.at_hub_any', 'Waiting at the warehouse');
    case 'out_for_delivery':
      return driver ? t('trackPage.head.on_way', { driver, customer, defaultValue: '{{driver}} is on the way to {{customer}}' })
        : t('trackPage.head.on_way_any', { customer, defaultValue: 'On the way to {{customer}}' });
    case 'delivered': case 'completed':
      return time ? t('trackPage.head.delivered', { customer, time, defaultValue: 'Delivered to {{customer}} at {{time}}' })
        : t('trackPage.head.delivered_any', { customer, defaultValue: 'Delivered to {{customer}}' });
    case 'failed': return t('trackPage.head.failed', { customer, defaultValue: 'Could not deliver to {{customer}}' });
    case 'returned': return merchant ? t('trackPage.head.returned', { merchant, defaultValue: 'Returned to {{merchant}}' }) : t('trackPage.head.returned_any', 'Returned');
    case 'cancelled': return t('trackPage.head.cancelled', 'Cancelled');
    default: return t(`orders.status.${o?.status}`, String(o?.status || ''));
  }
}

const amount = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const round2 = (v) => Math.round(v * 100) / 100;
/**
 * The order's money, added up as the Orders page and the New order sheet do (pages/OrdersPage.jsx moneyOf): cash is what
 * the driver collects on a cash on delivery order; when the customer pays the fee at the door the cash holds it, so goods
 * are the item price (else the cash less the fee and VAT). cod_collected: 0 not yet, 1 with the driver, 2 handed in.
 */
export function moneyOf(o) {
  const cod = o?.payment_method === 'cod';
  const cash = cod ? Math.max(0, amount(o?.cod_amount)) : 0;
  const fee = Math.max(0, round2(amount(o?.delivery_fee) - amount(o?.discount)));
  const vat = Math.max(0, amount(o?.vat_amount));
  const customerPaysFee = o?.sender_type === 'person' || o?.fee_payer === 'receiver';
  let goods = cash;
  if (customerPaysFee) {
    const item = o?.item_price == null || o?.item_price === '' ? NaN : parseFloat(o.item_price);
    goods = Number.isFinite(item) && item >= 0 ? item : o?.fee_payer === 'receiver' ? Math.max(0, round2(cash - fee - vat)) : cash;
  }
  const collected = Number(o?.cod_collected) || 0;
  const collectedAmount = o?.cod_collected_amount != null && o?.cod_collected_amount !== '' ? amount(o.cod_collected_amount) : cash;
  return { cod, cash, fee, vat, goods: round2(goods), customerPaysFee, collected, collectedAmount };
}

/** Straight line distance in km between two { lat, lng } (null when either is missing) */
export function distanceKm(a, b) {
  const la1 = parseFloat(a?.lat), lo1 = parseFloat(a?.lng), la2 = parseFloat(b?.lat), lo2 = parseFloat(b?.lng);
  if (![la1, lo1, la2, lo2].every(Number.isFinite) || (la1 === 0 && lo1 === 0) || (la2 === 0 && lo2 === 0)) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLa = (la2 - la1) * rad, dLo = (lo2 - lo1) * rad;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * rad) * Math.cos(la2 * rad) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** "850 m" under a kilometre (rounded to 10 m), else "3.1 km" */
export function distanceText(t, km) {
  if (km == null || !Number.isFinite(Number(km))) return '';
  const k = Number(km);
  return k < 1
    ? t('trackPage.m', { m: Math.max(10, Math.round((k * 1000) / 10) * 10), defaultValue: '{{m}} m' })
    : t('trackPage.km', { km: k.toFixed(1), defaultValue: '{{km}} km' });
}

/** A { lat, lng } point when both are real numbers */
export function pointOf(lat, lng) {
  const a = parseFloat(lat), b = parseFloat(lng);
  return Number.isFinite(a) && Number.isFinite(b) && !(a === 0 && b === 0) ? { lat: a, lng: b } : null;
}

/** tel: and WhatsApp links from a stored phone (digits only; a leading 00 dropped) */
export function telHref(phone) {
  const p = String(phone || '').replace(/[^\d+]/g, '');
  return p.replace(/\D/g, '').length >= 6 ? `tel:${p}` : null;
}
export function waHref(phone, text) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  return d.length >= 8 ? `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}` : null;
}
/** The customer's tracking page for an order */
export const customerLink = (token, origin = (typeof window !== 'undefined' ? window.location.origin : '')) => (token ? `${origin}/track/${encodeURIComponent(token)}` : '');

/**
 * A history line's note in the page's language when the server wrote one of its standard notes (order created, assigned,
 * auto assigned, a driver saying no, taken back automatically, received by); a note that only repeats the step goes;
 * anything else (the team's and drivers' own words) stays as written.
 */
export function noteText(t, log, { shop } = {}) {
  const note = String(log?.note || '').trim();
  if (!note) return '';
  let m;
  if (/^order created/i.test(note)) {
    if (/\bapi\b/i.test(note)) return t('trackPage.placed_api', 'from a connected store or the API');
    if (/bulk import/i.test(note)) return t('trackPage.placed_import', 'from an uploaded file');
    if (/merchant/i.test(note)) return t('trackPage.placed_portal', { shop: shop || t('trackPage.the_shop', 'the shop'), defaultValue: 'by {{shop}} in their portal' });
    return '';
  }
  if ((m = note.match(/^assigned to(?: driver)?:?\s*(.+?)(?:\s*\([^)]*\))?$/i))) return t('trackPage.note_assigned', { name: m[1], defaultValue: 'To {{name}}' });
  if ((m = note.match(/^auto[ -]?assigned to\s+(.+)$/i))) return t('trackPage.note_auto', { name: m[1], defaultValue: 'Automatically to {{name}}' });
  if ((m = note.match(/^driver rejected:\s*(.*)$/i))) {
    return m[1] ? t('trackPage.note_rejected', { reason: m[1], defaultValue: 'The driver said no: {{reason}}' }) : t('trackPage.note_rejected_any', 'The driver said no');
  }
  if ((m = note.match(/^auto[ -]?unassigned:\s*(.*)$/i))) return t('trackPage.note_unassigned', { reason: m[1], defaultValue: 'Taken back automatically: {{reason}}' });
  if ((m = note.match(/^received by:\s*(.+)$/i))) {
    const [name, ...rest] = m[1].split(' · ');
    return [t('trackPage.note_received', { name: name.trim(), defaultValue: 'Received by {{name}}' }), ...rest].join(' · ');
  }
  if (note.toLowerCase() === String(log?.status || '').replace(/_/g, ' ').toLowerCase()) return '';
  return note;
}

/* Orders opened lately, on this computer only (per company) */
const RECENT_MAX = 6;
const recentKey = (company) => `trk_recent_${company || 'x'}`;
export function readRecent(company) {
  try {
    const v = JSON.parse(localStorage.getItem(recentKey(company)) || '[]');
    return Array.isArray(v) ? v.filter(x => x && x.id != null && x.number).slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
export function pushRecent(company, item) {
  const list = [item, ...readRecent(company).filter(x => String(x.id) !== String(item.id))].slice(0, RECENT_MAX);
  try { localStorage.setItem(recentKey(company), JSON.stringify(list)); } catch { /* storage off */ }
  return list;
}
