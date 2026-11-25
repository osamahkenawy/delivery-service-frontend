/**
 * dates.js — server times on the dashboard, in the company's time zone.
 *
 * The API returns DATETIME / TIMESTAMP columns as plain "YYYY-MM-DD HH:MM:SS" strings on the
 * server's UTC clock. `new Date(thatString)` reads them as the browser's local time, so a Dubai
 * browser showed every one of them 4 hours early (a 01:41 pickup as "09:41 PM" the day before),
 * except the two fields the orders API used to shift by +4 h, which made one screen mix both.
 * Parse with parseServerDate() and format with the helpers below instead.
 *
 * The display zone is the company's (Settings › General › Time zone), set once by App from the
 * session; without one the browser's own zone is used.
 */
let displayTimeZone;

const validZone = (tz) => {
  if (!tz) return undefined;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return undefined; }
};

/** Called by App whenever the signed-in company changes */
export function setDisplayTimeZone(tz) {
  displayTimeZone = validZone(tz);
}

export const getDisplayTimeZone = () => displayTimeZone;

/** A Date from an API value: naive strings are UTC; explicit offsets, Dates and epoch numbers kept */
export function parseServerDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') return new Date(value);
  const s = String(value).trim();
  let d;
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(s)) d = new Date(s);
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(`${s}T00:00:00Z`);
  else d = new Date(`${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const localeFor = (lang) => (lang === 'ar' ? 'ar-AE' : lang || undefined);

/** Intl formatting of an API value in the company's time zone ('' when there is no date) */
export function formatServerDate(value, options = { dateStyle: 'medium', timeStyle: 'short' }, lang) {
  const d = parseServerDate(value);
  if (!d) return '';
  // A DATE column ("2026-11-01") is a calendar day, not an instant: never shifted by a zone
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  const opts = { ...options, timeZone: dateOnly ? 'UTC' : displayTimeZone };
  try { return new Intl.DateTimeFormat(localeFor(lang), opts).format(d); }
  catch { return d.toLocaleString(); }
}

/** "01 Nov 2026" */
export const fmtServerDay = (value, lang) => formatServerDate(value, { day: '2-digit', month: 'short', year: 'numeric' }, lang);

/** "01:41 AM" */
export const fmtServerTime = (value, lang) => formatServerDate(value, { hour: '2-digit', minute: '2-digit' }, lang);

/** "01 Nov 2026, 01:41 AM" */
export const fmtServerDateTime = (value, lang) => formatServerDate(value, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }, lang);
