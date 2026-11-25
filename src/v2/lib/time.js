/*
 * Times from the API, shown in the company's time zone.
 *
 * The database returns DATETIME columns as plain "YYYY-MM-DD HH:MM:SS"
 * strings on the server's UTC clock. The orders list used to shift
 * created_at and assigned_at by a fixed +4 h (Dubai); the server dropped that
 * shift (SPEC B37, 2026-11-01), so fromOrdersListShifted() is now plain UTC.
 */
const API_SHIFT_HOURS = 0;

export function fromServerUtc(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const s = String(value).trim().replace(' ', 'T');
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  const d = new Date(hasZone ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fromOrdersListShifted(value) {
  const d = fromServerUtc(value);
  return d ? new Date(d.getTime() - API_SHIFT_HOURS * 3600e3) : null;
}

const safeZone = (timeZone) => {
  try { new Intl.DateTimeFormat('en', { timeZone }); return timeZone; } catch { return 'UTC'; }
};

export function formatTime(date, { timeZone, locale = 'en-GB' } = {}) {
  if (!date) return '';
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: safeZone(timeZone) }).format(date);
}

/** "Thursday 8 October 2026" (the design drops the comma Intl puts after the weekday in English) */
export function formatLongDate(date, { timeZone, locale = 'en-GB' } = {}) {
  const text = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: safeZone(timeZone) }).format(date);
  return locale.startsWith('en') ? text.replace(',', '') : text;
}

/** "Asia/Dubai" → "Dubai" */
export function timeZoneCity(timeZone) {
  return (timeZone || 'UTC').split('/').pop().replace(/_/g, ' ');
}

/** 'morning' | 'afternoon' | 'evening' in the company's time zone */
export function partOfDay(date, timeZone) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: safeZone(timeZone) }).format(date));
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

/** Hours between two dates (positive when `date` is in the past) */
export function hoursSince(date, now = new Date()) {
  return date ? (now.getTime() - date.getTime()) / 3600e3 : 0;
}

/** { value, unit } for "7 min ago", "3 h ago", "2 d ago"; null when unknown */
export function ago(date, now = new Date()) {
  if (!date) return null;
  const min = Math.max(0, Math.round((now.getTime() - date.getTime()) / 60e3));
  if (min < 60) return { value: min, unit: 'min' };
  const h = Math.round(min / 60);
  if (h < 48) return { value: h, unit: 'h' };
  return { value: Math.round(h / 24), unit: 'd' };
}
