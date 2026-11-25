/**
 * Payout days (release 1.6b, decision D20): the weekdays the company pays merchants, Settings › Cashflow rules
 * (settings key merchant_payout_days, 0 = Sunday), Tuesday and Thursday by default. Nothing pays by itself: the days
 * give Merchant payouts its "Next payout" card and rules.
 */
export const DEFAULT_PAYOUT_DAYS = [2, 4];
const SUNDAY = Date.UTC(2026, 10, 8, 12); // Sunday 8 Nov 2026

export function readPayoutDays(value) {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  const days = Array.isArray(v) ? [...new Set(v.map(Number).filter(d => d >= 0 && d <= 6))].sort() : [];
  return days.length ? days : DEFAULT_PAYOUT_DAYS;
}

/** "Tuesday" (style 'long') or "Tue" ('short') in the page language */
export const weekdayName = (d, lang, style = 'long') => {
  try { return new Intl.DateTimeFormat(lang, { weekday: style, timeZone: 'UTC' }).format(new Date(SUNDAY + d * 86400000)); }
  catch { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]; }
};

/** "Tuesday and Thursday" in the page language */
export const payoutDaysText = (days, lang) => {
  const names = days.map(d => weekdayName(d, lang));
  try { return new Intl.ListFormat(lang, { type: 'conjunction' }).format(names); } catch { return names.join(', '); }
};

/** The next payout day from today: { date, offset } (offset 0 = today) */
export function nextPayout(days, now = new Date()) {
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
    if (days.includes(d.getDay())) return { date: d, offset: i };
  }
  return null;
}
