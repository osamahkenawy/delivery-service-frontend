/*
 * Formatting for the Home page. Times arrive as epoch ms and are shown on the
 * company's clock (GET /stats/home returns its time zone); figures use Latin
 * digits with grouping, like the rest of the dashboard.
 */
const numberFmt = new Intl.NumberFormat('en-US');

export const fmtNumber = (n) => numberFmt.format(Math.round(Number(n) || 0));

/** "AED 12,480" from 1,000 up, "AED 245.00" below (the design's tiles and table) */
export function fmtMoney(value, currency, { short } = {}) {
  const n = Number(value) || 0;
  const compact = short ?? Math.abs(n) >= 1000;
  const text = n.toLocaleString('en-US', compact
    ? { maximumFractionDigits: 0 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency} ${text}`;
}

/** 32 → "32m", 72 → "1h 12m", 1500 → "1d 1h" */
export function fmtDuration(minutes) {
  if (minutes == null || Number.isNaN(Number(minutes))) return '—';
  const m = Math.max(0, Math.round(Number(minutes)));
  if (m < 60) return `${m}m`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h}h ${r}m` : `${h}h`;
  }
  const d = Math.floor(m / 1440);
  const h = Math.round((m % 1440) / 60);
  return h ? `${d}d ${h}h` : `${d}d`;
}

// Left-to-right isolate: keeps "+12.4%" or "+4m" in reading order inside Arabic/Urdu text
const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);
export const ltr = (text) => `${LRI}${text}${PDI}`;

const RTL_CHARS = new RegExp(`[${String.fromCharCode(0x590)}-${String.fromCharCode(0x8ff)}]`);
/** True when the text contains Hebrew/Arabic-script letters (it then reads right to left) */
export const hasRtlText = (text) => RTL_CHARS.test(String(text || ''));

/** "+12.4%" / "−3.0%" — one decimal, a real minus sign */
export function fmtPercentDelta(pct) {
  const v = Math.round(pct * 10) / 10;
  return ltr(`${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`);
}

export const safeZone = (timeZone) => {
  try { new Intl.DateTimeFormat('en-US', { timeZone }); return timeZone; } catch { return 'UTC'; }
};

/** "09:24" on the company's clock */
export const fmtClock = (ms, timeZone) => new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', minute: '2-digit', hour12: false, timeZone: safeZone(timeZone),
}).format(new Date(ms));

/** Hour of the day (0–23) on the company's clock */
export const hourIn = (ms, timeZone) => Number(new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', hour12: false, timeZone: safeZone(timeZone),
}).format(new Date(ms))) % 24;

/** "YYYY-MM-DD" of an instant on the company's calendar */
export function dayKeyIn(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: safeZone(timeZone),
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find(p => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const localeFor = (lang = 'en') => (lang.startsWith('en') ? 'en-GB' : lang);

/** "Tuesday, 27 October" (English per the design; other languages in their own order) */
export function fmtLongDate(ms, timeZone, lang) {
  const locale = localeFor(lang);
  const opts = { weekday: 'long', day: 'numeric', month: 'long', timeZone: safeZone(timeZone) };
  if (locale !== 'en-GB') return new Intl.DateTimeFormat(locale, opts).format(new Date(ms));
  const parts = new Intl.DateTimeFormat('en-GB', opts).formatToParts(new Date(ms));
  const get = (type) => parts.find(p => p.type === type)?.value;
  return `${get('weekday')}, ${get('day')} ${get('month')}`;
}

/** Labels for a "YYYY-MM-DD" day key: "Wed" / "27 Oct" */
function dayFromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}
export const fmtWeekday = (key, lang) => new Intl.DateTimeFormat(localeFor(lang), { weekday: 'short', timeZone: 'UTC' }).format(dayFromKey(key));
export const fmtDayMonth = (key, lang) => new Intl.DateTimeFormat(localeFor(lang), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(dayFromKey(key));

/** "Fatima A." */
/* A name that fits a table cell: in full when short ("TEST Driver One" became "TEST O."),
   else first name + last initial ("Mohammed Abdulrahman Al Hashimi" → "Mohammed H.") */
const SHORT_NAME_MAX = 22;
export function shortName(full) {
  const name = String(full || '').trim().replace(/\s+/g, ' ');
  if (name.length <= SHORT_NAME_MAX) return name;
  const words = name.split(' ');
  if (words.length < 2) return name;
  return `${words[0]} ${words[words.length - 1].charAt(0)}.`;
}

export const firstName = (full) => String(full || '').trim().split(/\s+/)[0] || '';

export const initialsOf = (full) => String(full || '').trim().split(/\s+/).filter(Boolean)
  .slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase();

/** Chip tone per order status (design: In transit = info, Picked up = brand, Pending = warning …) */
export const STATUS_TONES = {
  pending: 'warning',
  confirmed: 'neutral',
  pickup_assigned: 'brand',
  assigned: 'brand',
  accepted: 'brand',
  picked_up: 'brand',
  in_transit: 'info',
  delivery_assigned: 'info',
  out_for_delivery: 'info',
  delivered: 'success',
  failed: 'danger',
  returned: 'accent',
  cancelled: 'neutral',
};

/** Axis top and step for `max`: four equal whole-number steps (…, 60, 80, 100, 150 …) */
export function niceAxis(max) {
  const raw = Math.max(1, Number(max) || 0) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
    .map(f => Math.round(f * pow * 1000) / 1000)
    .find(s => s >= raw && Number.isInteger(s)) || Math.ceil(raw);
  return { top: step * 4, step };
}
