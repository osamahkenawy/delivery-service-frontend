/*
 * Formatting and small helpers for the Reports page. Builds on the Home helpers so figures,
 * money and durations read the same on both pages (Latin digits, grouping, "AED 12,480").
 */
import { fmtNumber, fmtMoney, fmtDuration, ltr, fmtDayMonth, fmtWeekday } from '../home/format';

export { fmtNumber, fmtMoney, fmtDuration, ltr, fmtDayMonth, fmtWeekday };
export { initialsOf, shortName, niceAxis, hasRtlText } from '../home/format';

/** "93.8%" (one decimal), "—" when there is nothing to divide */
export const fmtPct = (v, digits = 1) => (v == null || Number.isNaN(Number(v)) ? '—' : ltr(`${Number(v).toFixed(digits)}%`));

/** Money that may be large: "AED 168.4K", "AED 1.2M", else the full amount */
export function fmtMoneyShort(value, currency) {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${currency} ${(n / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
  if (abs >= 1e5) return `${currency} ${(n / 1e3).toFixed(1)}K`;
  return fmtMoney(n, currency, { short: abs >= 1000 });
}

/** Axis label money: 6000 → "6K" */
export const fmtAxisMoney = (v) => (v >= 1e6 ? `${v / 1e6}M` : v >= 1000 ? `${v / 1000}K` : String(v));

/**
 * The chip under a KPI: change against the previous period.
 *   kind 'pct' (counts, money), 'pts' (rates), 'min' (durations, lower is better)
 * Returns null when there is nothing fair to compare.
 */
export function deltaChip(cur, prev, kind, t) {
  if (cur == null || prev == null) return null;
  if (kind === 'pts') {
    const d = Math.round((cur - prev) * 10) / 10;
    if (d === 0) return { tone: 'neutral', text: t('rpt.delta.same', 'Same as before') };
    // Only the signed number is kept left to right, so "نقطة" or "pts" reads in the sentence's own direction
    return { tone: d > 0 ? 'success' : 'danger', text: t('rpt.delta.pts', '{{sign}}{{value}} pts', { sign: '', value: ltr(`${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}`) }) };
  }
  if (kind === 'min') {
    const d = Math.round(cur - prev);
    if (d === 0) return { tone: 'neutral', text: t('rpt.delta.same', 'Same as before') };
    return d < 0
      ? { tone: 'success', text: t('rpt.delta.faster', '{{value}} faster', { value: fmtDuration(-d) }) }
      : { tone: 'warning', text: t('rpt.delta.slower', '{{value}} slower', { value: fmtDuration(d) }) };
  }
  if (!prev) return null;
  const p = Math.round(((cur - prev) / prev) * 1000) / 10;
  if (p === 0) return { tone: 'neutral', text: t('rpt.delta.same', 'Same as before') };
  return { tone: p > 0 ? 'success' : 'danger', text: ltr(`${p > 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}%`) };
}

/** Monday = 0 … Sunday = 6, in the user's language */
export function weekdayName(index, lang, style = 'long') {
  const day = new Date(Date.UTC(2026, 9, 26 + index, 12)); // 26 Oct 2026 is a Monday
  try { return new Intl.DateTimeFormat(lang || 'en', { weekday: style, timeZone: 'UTC' }).format(day); } catch { return day.toUTCString().slice(0, 3); }
}

/** Seven-day blocks of a daily series, keyed by their first day; numeric fields are summed */
export function groupWeekly(days) {
  const out = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    const row = { date: chunk[0].date, end: chunk[chunk.length - 1].date, partial: chunk.length < 7 };
    for (const d of chunk) {
      for (const [k, v] of Object.entries(d)) {
        if (typeof v === 'number') row[k] = (row[k] || 0) + v;
        else if (v === null && !(k in row)) row[k] = null;
      }
    }
    out.push(row);
  }
  return out;
}

/** Known failure reasons are stored as keys (driver app and dashboard); others are free text */
const REASON_KEYS = ['no_answer', 'wrong_address', 'refused', 'not_available', 'damaged', 'reschedule', 'incomplete_address', 'security_issue', 'other'];
/* The failure dialog stores its preset reasons as these English labels (FailureReasonModal) */
const REASON_LABEL_KEYS = {
  'no answer / unreachable': 'no_answer', 'wrong address': 'wrong_address', 'customer refused': 'refused',
  'customer not available': 'not_available', 'package damaged': 'damaged', 'requested reschedule': 'reschedule',
  'incomplete address': 'incomplete_address', 'security / access issue': 'security_issue',
};
export function reasonLabel(reason, t) {
  if (!reason || reason === 'unspecified') return t('rpt.reason_unspecified', 'No reason given');
  const key = REASON_KEYS.includes(reason) ? reason : REASON_LABEL_KEYS[String(reason).trim().toLowerCase()];
  if (key) return t(`failureReason.${key}`, key.replace(/_/g, ' '));
  return reason;
}

/** Sort helper for table headers */
export function sortRows(rows, key, dir) {
  const mul = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key]; const y = b[key];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    if (typeof x === 'string') return x.localeCompare(y) * mul;
    return (x - y) * mul;
  });
}
