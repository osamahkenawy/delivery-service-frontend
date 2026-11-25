/**
 * Small shared rules for Dispatch v2 (docs/dispatch-v2-2026-11/SPEC.md): due time and late, at a warehouse now,
 * what a card says (merchant, area, money, service) and initials. Pure functions, no React.
 *
 * Due time: scheduled_at holds the wall clock typed for the company (backend lib/auto-assign.js), so it is read as
 * typed (its first 19 characters) and compared with the company's own clock now. The same "past its due time" rule as
 * the board's pins and the backend's late alerts (lib/delivery-delay-checker.js), read in the company's time zone.
 */
import { parseServerDate, getDisplayTimeZone } from '../../lib/dates';

/** The wall clock of a scheduled_at as milliseconds (read as if it were UTC), NaN when there is none */
export const wallMs = (s) => (s ? Date.parse(`${String(s).slice(0, 19).replace(' ', 'T')}Z`) : NaN);

/** The company's wall clock now, in the same form as wallMs */
export function companyNowWallMs(now = Date.now()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: getDisplayTimeZone() || undefined, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(now));
    const g = (k) => parts.find(p => p.type === k)?.value || '00';
    const ms = Date.parse(`${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}Z`);
    return Number.isFinite(ms) ? ms : now;
  } catch {
    return now;
  }
}

/** Minutes an open order is past its due time (0 when not late or no due time). nowWall: companyNowWallMs() */
export function lateMinutes(o, nowWall) {
  const due = wallMs(o?.scheduled_at);
  if (!Number.isFinite(due) || !Number.isFinite(nowWall)) return 0;
  const m = Math.floor((nowWall - due) / 60000);
  return m > 0 ? m : 0;
}

/** "13:30": the due time as typed (Western digits, the page's language) */
export function dueText(o, lang = 'en') {
  const ms = wallMs(o?.scheduled_at);
  if (!Number.isFinite(ms)) return '';
  try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(ms)); } catch { return ''; }
}

/** "25 min" or "2h 5m": how late (the existing Avg delivery time words) */
export function lateText(min, t) {
  if (min >= 60) return t('dispatch.stats_avg_hm', { h: Math.floor(min / 60), m: min % 60, defaultValue: '{{h}}h {{m}}m' });
  return t('dispatch.stats_avg_m', { m: min, defaultValue: '{{m}} min' });
}

/** Waiting at a warehouse now: the backend's atWarehouseSql (lib/warehouses.js) on a board order */
export function atWarehouse(o) {
  if (!o || o.warehouse_id == null || o.warehouse_id === '') return false;
  if (o.status === 'in_transit') return true;
  if (o.status !== 'delivery_assigned') return false;
  if (!o.out_for_delivery_at) return true;
  const inAt = parseServerDate(o.warehouse_at)?.getTime() || 0;
  const outAt = parseServerDate(o.out_for_delivery_at)?.getTime() || 0;
  return inAt > outAt;
}

const CLOSED_STOP = ['completed', 'delivered', 'failed', 'returned', 'cancelled'];
/** Where it goes: the next open stop's area, else the recipient's area, the zone or the region */
export function areaOf(o) {
  const stops = Array.isArray(o?.stops) ? o.stops : [];
  const next = stops.find(s => !CLOSED_STOP.includes(s.status)) || stops[0];
  return (next && (next.area || next.emirate)) || o?.recipient_area || o?.zone_name || o?.recipient_emirate || '';
}

/** Who sends it: the merchant, else the sender; '' for the company's own order */
export const merchantOf = (o) => o?.client_company || o?.client_name || o?.sender_name || '';

/** "AB" from a name */
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';

/** Cash to collect: the order's COD, or the sum of its stops' cash */
export function cashOf(o) {
  const stops = Array.isArray(o?.stops) ? o.stops : [];
  const stopCash = stops.reduce((a, s) => a + (Number(s.cod_amount) || 0), 0);
  if (stopCash > 0) return stopCash;
  return o?.payment_method === 'cod' ? (Number(o.cod_amount) || 0) : 0;
}

const amt = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const round2 = (v) => Math.round(v * 100) / 100;

/**
 * A card's money strip (owner, Nov 15 2026: the delivery fee and the total on the Dispatch card): the cash to collect
 * (cashOf), the delivery fee after the discount, the VAT saved on the order and the order total. The same total as the
 * Orders list's Amount column (pages/OrdersPage.jsx moneyOf, keep the two in step): the cash plus the fee with its VAT;
 * when the customer pays the fee at the door (fee_payer receiver) or a person sends it, the cash already holds the fee
 * and VAT, so the total is the item price plus the fee with VAT, never the fee twice.
 */
export function moneyOf(o) {
  const cash = cashOf(o);
  const fee = Math.max(0, round2(amt(o?.delivery_fee) - amt(o?.discount)));
  const vat = Math.max(0, amt(o?.vat_amount));
  let goods = cash;
  if (o?.sender_type === 'person' || o?.fee_payer === 'receiver') {
    const item = o.item_price == null || o.item_price === '' ? NaN : parseFloat(o.item_price);
    goods = Number.isFinite(item) && item >= 0 ? item : o.fee_payer === 'receiver' ? Math.max(0, cash - fee - vat) : cash;
  }
  return { cash, fee, vat, total: round2(goods + fee + vat) };
}

/** 1,250 or 1,250.50 */
export const fmtMoney = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
