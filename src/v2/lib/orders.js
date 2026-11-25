/*
 * Order helpers shared by Home, the Orders list and the order panel.
 */
import { fromOrdersListShifted, fromServerUtc, hoursSince } from './time';

const n = (v) => Number(v) || 0;

/** YYYY-MM-DD for "today" in the company's time zone (the API filters by DATE(created_at)). */
export function todayIso(timeZone) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); }
}

/** ORD-1 saved views (SPEC §6.1): what people filter for most. Counts come from /orders/stats. */
export const VIEWS = [
  { key: 'today',         label: 'Today',         today: true,                          count: (c) => n(c.today) },
  { key: 'to_assign',     label: 'To assign',     statuses: ['pending', 'confirmed'],   count: (c) => n(c.pending) + n(c.confirmed) },
  { key: 'on_the_way',    label: 'On the way',    statuses: ['picked_up', 'in_transit', 'out_for_delivery'], count: (c) => n(c.picked_up) + n(c.in_transit) + n(c.out_for_delivery) },
  { key: 'not_delivered', label: 'Not delivered', statuses: ['failed'],                 count: (c) => n(c.failed) },
  { key: 'delivered',     label: 'Delivered',     statuses: ['delivered'],              count: (c) => n(c.delivered) },
  { key: 'all',           label: 'All',                                                 count: (c) => n(c.total) },
];

/** Status filter choices (one per dashboard label; "To assign" covers pending and confirmed). */
export const STATUS_FILTERS = [
  { key: 'to_assign', label: 'To assign', statuses: ['pending', 'confirmed'] },
  { key: 'waiting', label: 'Waiting for driver', statuses: ['assigned'] },
  { key: 'accepted', label: 'Accepted', statuses: ['accepted'] },
  { key: 'pickup_assigned', label: 'Assigned pickup', statuses: ['pickup_assigned'] },
  { key: 'picked_up', label: 'Picked up', statuses: ['picked_up'] },
  { key: 'delivery_assigned', label: 'Assigned delivery', statuses: ['delivery_assigned'] },
  { key: 'on_the_way', label: 'On the way', statuses: ['in_transit', 'out_for_delivery'] },
  { key: 'delivered', label: 'Delivered', statuses: ['delivered'] },
  { key: 'not_delivered', label: 'Not delivered', statuses: ['failed'] },
  { key: 'returned', label: 'Returned', statuses: ['returned'] },
  { key: 'cancelled', label: 'Cancelled', statuses: ['cancelled'] },
];

export const PAYMENT_FILTERS = [
  { key: 'cod', label: 'Collect at the door' },
  { key: 'prepaid', label: 'Prepaid' },
  { key: 'credit', label: 'Customer account' },
  { key: 'wallet', label: 'Wallet' },
  { key: 'card', label: 'Credit card' },
  { key: 'payment_link', label: 'Payment link' },
  { key: 'bank_transfer', label: 'Bank transfer' },
];

export const CANCELLABLE = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted'];
export const ASSIGNABLE = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted'];
export const FINAL = ['delivered', 'returned', 'cancelled'];

/**
 * Steps to "delivered" from the web (the server only allows one move at a time:
 * picked_up → out_for_delivery → delivered; In transit, at a warehouse, goes straight to
 * delivered). Orders with no driver can't be completed.
 */
export const STEPS_TO_DELIVERED = {
  assigned: ['picked_up', 'out_for_delivery', 'delivered'],
  accepted: ['picked_up', 'out_for_delivery', 'delivered'],
  pickup_assigned: ['picked_up', 'out_for_delivery', 'delivered'],
  picked_up: ['out_for_delivery', 'delivered'],
  in_transit: ['delivered'],
  delivery_assigned: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
};

// The server's delay rules (lib/delivery-delay-checker.js), until orders have a due time (B9)
export const LATE = { inTransitHours: 3, assignedHours: 6, staleHours: 48, waitingMinutes: 30 };

/** { kind: 'transit' | 'assigned' | 'scheduled', hours } when the order is late, else null */
export function delayInfo(o, now = new Date()) {
  if (!['assigned', 'accepted', 'pickup_assigned', 'picked_up', 'in_transit', 'out_for_delivery'].includes(o.status)) return null;
  if (o.status === 'in_transit' && o.warehouse_id) return null; // waiting in a warehouse: not on its way
  const created = fromOrdersListShifted(o.created_at);
  if (created && hoursSince(created, now) > LATE.staleHours) return null; // "Stuck", not late
  const due = fromServerUtc(o.scheduled_at) || fromServerUtc(o.estimated_delivery_at);
  if (due) return due < now ? { kind: 'scheduled', hours: hoursSince(due, now) } : null;
  if (o.status === 'picked_up' || o.status === 'in_transit' || o.status === 'out_for_delivery') {
    const since = (o.status === 'out_for_delivery' && fromServerUtc(o.out_for_delivery_at)) || fromServerUtc(o.picked_up_at) || created;
    const h = hoursSince(since, now);
    return since && h >= LATE.inTransitHours ? { kind: 'transit', hours: h } : null;
  }
  const since = fromOrdersListShifted(o.assigned_at) || created;
  const h = hoursSince(since, now);
  return since && h >= LATE.assignedHours ? { kind: 'assigned', hours: h } : null;
}

/** "Ahmed Khan" → "Ahmed K." */
export function shortName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

/** Where the order goes, in a few words */
export function orderArea(o) {
  return o.recipient_area || o.zone_name || o.recipient_emirate || '';
}

export function hasPin(o) {
  return Number.isFinite(parseFloat(o.recipient_lat)) && Number.isFinite(parseFloat(o.recipient_lng))
    && !(parseFloat(o.recipient_lat) === 0 && parseFloat(o.recipient_lng) === 0);
}

export function isCollected(o) {
  return o.payment_method === 'cod' && n(o.cod_collected) >= 1;
}

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV text for a list of orders (same columns as the table, plus phone and address) */
export function ordersToCsv(rows, { statusLabel, created }) {
  const head = ['Order', 'Created', 'Status', 'Recipient', 'Phone', 'Area', 'Address', 'Customer', 'Driver', 'Payment', 'To collect', 'Delivery price'];
  const lines = rows.map((o) => [
    o.order_number, created(o), statusLabel(o.status), o.recipient_name, o.recipient_phone, orderArea(o), o.recipient_address,
    o.client_name, o.driver_name, o.payment_method, o.payment_method === 'cod' ? n(o.cod_amount).toFixed(2) : '', n(o.delivery_fee).toFixed(2),
  ].map(csvCell).join(','));
  return [head.join(','), ...lines].join('\r\n');
}

export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const blob = new Blob(['\ufeff', text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
