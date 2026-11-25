/**
 * Merchant cases, the team's side (release 1.8f-f, Figma Merchants M9 229:1748; docs/release-1.8f-2026-11/DESIGN-f.md R7, R27,
 * R33 and section 6; docs/release-1.8f-f-2026-11/CONTRACT.md 4.1 to 4.7). Kinds, titles (the server builds the same ones in
 * be/lib/merchant-case-strings.js), ages, the closed card's outcome line, money in the company's currency (blank stays blank,
 * never a guessed code), words for the server's error codes, the Send on WhatsApp link from the server's digits (never
 * lib/whatsapp.js cleanPhone, which gives a leading 0 one fixed country's code), the file picker's checks (photos and PDF only) and the case
 * file path. Literal t('merchantCases.<key>', 'English') calls only: the strings stage reads them.
 */
import i18n from '../i18n';
import { parseServerDate } from './dates';

export const KINDS = ['missing_cash', 'late_pickup', 'damaged', 'lost', 'wrong_price', 'other'];
export const MONEY_KINDS = ['missing_cash', 'damaged', 'lost', 'wrong_price'];
export const ORDER_REQUIRED = ['missing_cash', 'damaged', 'lost'];
export const ABOUT_KINDS = ['wrong_price', 'other'];
// The server's limits (GET /api/merchant-cases/meta answers the same numbers)
export const LIMITS = { files: 5, file_mb: 5, message: 4000, about: 60, reason: 300, note: 300, parcels: 999, amount: 10000000 };
export const CASE_FILE_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf';
const FILE_EXT = /\.(png|jpe?g|gif|webp|pdf)$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PACKAGE_N = /^Package #[0-9]+$/;

// An order number, amount or time inside a sentence reads left to right (left to right isolate); a name, reason or reference
// in another script keeps its own direction (first strong isolate)
export const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
export const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
// Counts and amounts with Western digits in every language
export const en = (n) => (Number(n) || 0).toLocaleString('en-US');
const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** money(currency)(v): "SAR 120", or "120" when the company has no currency; '' for null (a role without Cashflow) */
export const money = (currency) => (v) => (v == null || v === '' ? '' : `${currency || ''} ${amt(v)}`.trim());
export const isMoneyKind = (kind) => MONEY_KINDS.includes(kind);
/** A caption worth showing: not empty and not the app's "Package #N" (D183) */
export const captionOf = (c) => (c && !PACKAGE_N.test(String(c).trim()) ? String(c).trim() : '');

const validZone = (tz) => {
  if (!tz) return 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return 'UTC'; }
};
const asDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmt = (lang, opts) => {
  try { return new Intl.DateTimeFormat(`${lang || 'en'}-u-nu-latn`, opts); } catch { return new Intl.DateTimeFormat('en', opts); }
};

/**
 * Days and times on the company's calendar with Western digits: day('2026-11-05') "5 Nov" (a DATE is a day, never shifted),
 * dayOf(iso) the company's day of an instant, at(iso) "7 Nov 11:40", key(iso) its 'YYYY-MM-DD', today() the company's today.
 */
export function caseDates(lang, tz) {
  const zone = validZone(tz);
  const year = new Date().getUTCFullYear();
  const short = fmt(lang, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const long = fmt(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const inst = fmt(lang, { day: 'numeric', month: 'short', timeZone: zone });
  const instTime = fmt(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone });
  const keyF = fmt('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone });
  const day = (k) => (DAY.test(k || '') ? (Number(k.slice(0, 4)) === year ? short : long).format(asDate(k)) : '');
  const key = (v) => { const d = parseServerDate(v); return d ? keyF.format(d) : ''; };
  return {
    day,
    dayOf: (v) => { const d = parseServerDate(v); return d ? inst.format(d) : ''; },
    at: (v) => { const d = parseServerDate(v); return d ? instTime.format(d) : ''; },
    key,
    today: () => keyF.format(new Date()),
  };
}

const defaultDay = (k) => caseDates(i18n.resolvedLanguage || i18n.language || 'en', 'UTC').day(k);

/** The kind in words (the New case chips and the titles without a reference) */
export function kindLabel(t, kind) {
  switch (kind) {
    case 'missing_cash': return t('merchantCases.kind_missing_cash', 'Missing cash');
    case 'late_pickup': return t('merchantCases.kind_late_pickup', 'Late or missed pickup');
    case 'damaged': return t('merchantCases.kind_damaged', 'Damaged parcel');
    case 'lost': return t('merchantCases.kind_lost', 'Lost parcel');
    case 'wrong_price': return t('merchantCases.kind_wrong_price', 'Wrong price');
    default: return t('merchantCases.kind_other', 'Something else');
  }
}

/**
 * A case's title (R7), built from its kind and its order number, day or reference. c: a CaseItem ({ kind, title: { order_number,
 * day, about } }), a claim's oldest case ({ kind, order_number, happened_on, about }) or a statement or payout line
 * ({ case_kind, order_number }). dayFmt formats a 'YYYY-MM-DD' (the company calendar); by default the page's language.
 */
export function caseTitle(t, c, dayFmt = defaultDay) {
  const kind = c?.kind || c?.case_kind;
  const num = c?.title?.order_number ?? c?.order_number ?? null;
  const dayKey = c?.title?.day ?? c?.happened_on ?? null;
  const about = c?.title?.about ?? c?.about ?? null;
  const order = num ? ltr(num) : '';
  const ref = num ? ltr(num) : about ? iso(about) : '';
  if (kind === 'missing_cash' && order) return t('merchantCases.title_missing_cash', { order, defaultValue: 'Missing cash on {{order}}' });
  if (kind === 'late_pickup' && dayKey) return t('merchantCases.title_late_pickup', { day: dayFmt(dayKey), defaultValue: 'Late pickup on {{day}}' });
  if (kind === 'damaged' && order) return t('merchantCases.title_damaged', { order, defaultValue: 'Damaged parcel {{order}}' });
  if (kind === 'lost' && order) return t('merchantCases.title_lost', { order, defaultValue: 'Lost parcel {{order}}' });
  if (kind === 'wrong_price') return ref ? t('merchantCases.title_wrong_price', { ref, defaultValue: 'Wrong price on {{ref}}' }) : t('merchantCases.title_wrong_price_plain', 'Wrong price');
  if (kind === 'other') return ref ? t('merchantCases.title_other', { ref, defaultValue: 'Something else on {{ref}}' }) : t('merchantCases.title_other_plain', 'Something else');
  if (kind === 'late_pickup') return t('merchantCases.title_late_plain', 'Late pickup');
  return kindLabel(t, kind);
}

/** The case title words for the statement and payout PDFs, with the server's placeholders ({{order}}, {{day}}, {{ref}}) */
export function caseTitleLabels(t, ph) {
  return {
    missing_cash: t('merchantCases.title_missing_cash', 'Missing cash on {{order}}', { order: ph('order') }),
    late_pickup: t('merchantCases.title_late_pickup', 'Late pickup on {{day}}', { day: ph('day') }),
    damaged: t('merchantCases.title_damaged', 'Damaged parcel {{order}}', { order: ph('order') }),
    lost: t('merchantCases.title_lost', 'Lost parcel {{order}}', { order: ph('order') }),
    wrong_price: t('merchantCases.title_wrong_price', 'Wrong price on {{ref}}', { ref: ph('ref') }),
    wrong_price_plain: t('merchantCases.title_wrong_price_plain', 'Wrong price'),
    other: t('merchantCases.title_other', 'Something else on {{ref}}', { ref: ph('ref') }),
    other_plain: t('merchantCases.title_other_plain', 'Something else'),
  };
}

/** "Case 12: Missing cash on TRS-4688" for statement and payout lines; their English note when the case isn't named */
export function caseLine(t, l) {
  if (!l?.case_number) return l?.notes || '';
  return t('merchantCases.case_line', { number: en(l.case_number), title: caseTitle(t, l), defaultValue: 'Case {{number}}: {{title}}' });
}

/** "today", "1 day", "4 days" */
export function ageText(t, days) {
  const n = Math.max(0, Math.floor(Number(days) || 0));
  if (n === 0) return t('merchantCases.age_today', 'today');
  return t('merchantCases.age_days', { count: n, n: en(n), defaultValue: '{{n}} days' });
}

/** The thread's chip: "Open today", "Open 1 day", "Open 4 days" */
export function openFor(t, days) {
  const n = Math.max(0, Math.floor(Number(days) || 0));
  if (n === 0) return t('merchantCases.open_today', 'Open today');
  return t('merchantCases.open_days', { count: n, n: en(n), defaultValue: 'Open {{n}} days' });
}

/**
 * A closed case's line (section 6, case cards): what was paid and where, or the fixed and not owed words. c: a CaseItem;
 * m: money(currency); d: caseDates(...). Amounts are null for roles without Cashflow, who read the words without them.
 * cut: the most characters of a not owed reason (80 on the card).
 */
export function outcomeLine(t, c, m, d, cut = 0) {
  const o = c?.outcome_line;
  if (!o) return '';
  const day = o.day ? d.day(o.day) : '';
  const has = o.amount != null;
  const amount = has ? ltr(m(o.amount)) : '';
  switch (o.kind) {
    case 'credit_next': return has
      ? t('merchantCases.out_credit_next', { amount, defaultValue: '{{amount}} goes into the next payout' })
      : t('merchantCases.out_paid_next', 'Paid, in the next payout');
    case 'credit_paid': return has
      ? t('merchantCases.out_credit_paid', { amount, day, defaultValue: '{{amount}} added to the {{day}} payout' })
      : t('merchantCases.out_paid_in', { day, defaultValue: 'Paid in the {{day}} payout' });
    case 'cash_recorded': return has
      ? t('merchantCases.out_cash_recorded', { amount, defaultValue: '{{amount}} recorded as cash taken' })
      : t('merchantCases.out_paid_day', { day, defaultValue: 'Paid {{day}}' });
    case 'cash_paid': return has
      ? t('merchantCases.out_cash_paid', { amount, day, defaultValue: '{{amount}} paid in the {{day}} payout' })
      : t('merchantCases.out_paid_in', { day, defaultValue: 'Paid in the {{day}} payout' });
    case 'credit_note': return has
      ? t('merchantCases.out_credit_note', { amount, invoice: ltr(o.invoice_number || ''), defaultValue: '{{amount}} credited on {{invoice}}' })
      : t('merchantCases.out_paid_day', { day, defaultValue: 'Paid {{day}}' });
    case 'fixed': return o.note
      ? t('merchantCases.out_fixed_note', { note: iso(o.note), day, defaultValue: '{{note}} {{day}}' })
      : t('merchantCases.out_fixed', { day, defaultValue: 'Fixed {{day}}' });
    case 'not_owed': {
      const r = String(o.note || '');
      const reason = cut && r.length > cut ? `${r.slice(0, cut).trimEnd()}…` : r;
      return t('merchantCases.out_not_owed', { reason: iso(reason), defaultValue: 'Not owed: {{reason}}' });
    }
    default: return '';
  }
}

/** The Send on WhatsApp link: the merchant's digits from the server (company dial code), or WhatsApp's own picker */
export const waHref = (digits, text) => {
  const d = String(digits || '').replace(/\D/g, '');
  return `https://wa.me/${d}?text=${encodeURIComponent(String(text || ''))}`;
};

/** Files the server takes (photos and PDF, 5 MB each, 5 in all), checked before sending: { ok, error: code | null, name } */
export function pickCaseFiles(current, added) {
  const next = [...current];
  for (const f of added) {
    if (next.length >= LIMITS.files) return { ok: next, error: 'TOO_MANY_FILES' };
    if (!FILE_EXT.test(f.name)) return { ok: next, error: 'BAD_FILE_TYPE', name: f.name };
    if (f.size > LIMITS.file_mb * 1024 * 1024) return { ok: next, error: 'FILE_TOO_LARGE', name: f.name };
    if (!next.some(x => x.name === f.name && x.size === f.size)) next.push(f);
  }
  return { ok: next, error: null };
}

/** A case file's bytes (the session token goes with it): GET /api/merchant-cases/<case id>/files/<file id> */
export const caseFilePath = (caseId, fileId) => `/merchant-cases/${caseId}/files/${fileId}`;

/** One key per form or reply (8 to 40 letters, digits or dashes): a repeat after a retry answers the first row */
export function newClientKey() {
  try { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); } catch { /* below */ }
  const part = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${part()}${part()}${part()}`.slice(0, 32);
}

/** The words of a server code. where: 'create' | 'reply' | 'proof' | 'pay' | 'close' | 'undo' | 'load'. vars fill them */
export function errorText(t, code, vars = {}, where = '') {
  const max = (n) => t('merchantCases.err_too_long', { n: en(n), defaultValue: 'Keep it to {{n}} characters.' });
  switch (code) {
    case 'CASES_NOT_READY': return t('merchantCases.err_not_ready', 'Cases are getting ready. Try again in a minute.');
    case 'ROLE_PAGE_HIDDEN': return t('merchantCases.err_role', 'Your role doesn’t include cases. An admin can add Merchants or Cashflow to it in Settings › Team and roles.');
    case 'LOCKED': return t('merchantCases.err_locked', 'Someone changed this just now. Try again.');
    case 'RATE_LIMITED': return t('merchantCases.err_rate', 'That’s a lot in a short time. Wait a few minutes and try again.');
    case 'TOO_MANY_FILES': return t('merchantCases.err_files_many', 'Add up to 5 files.');
    case 'FILE_TOO_LARGE': return where === 'proof'
      ? t('merchantCases.err_photo_big', 'This photo is over 10 MB.')
      : t('merchantCases.err_file_big', 'Each file can be up to 5 MB.');
    case 'BAD_FILE_TYPE': return where === 'proof'
      ? t('merchantCases.err_not_photo', 'This file isn’t a photo.')
      : t('merchantCases.err_file_type', 'Use photos or PDF.');
    case 'PHOTO_NOT_LOCAL': return t('merchantCases.err_photo_remote', 'This photo is stored elsewhere and can’t be copied.');
    case 'PHOTO_GONE': return t('merchantCases.err_photo_gone', 'This photo’s file is missing.');
    case 'MESSAGE_REQUIRED': return where === 'reply'
      ? t('merchantCases.err_reply_empty', 'Write a reply or add a file.')
      : t('merchantCases.err_message', 'Write what happened.');
    case 'MESSAGE_TOO_LONG': return max(LIMITS.message);
    case 'ABOUT_TOO_LONG': return max(LIMITS.about);
    case 'REASON_TOO_LONG': case 'NOTE_TOO_LONG': return max(LIMITS.reason);
    case 'ORDER_REQUIRED': return t('merchantCases.err_order_required', 'Add the order number.');
    case 'ORDER_NOT_FOUND': return t('merchantCases.err_order_not_found', { order: ltr(vars.order), name: iso(vars.name), defaultValue: 'We couldn’t find {{order}} for {{name}}.' });
    case 'ORDER_CANCELLED': return t('merchantCases.err_order_cancelled', { order: ltr(vars.order), defaultValue: '{{order}} was cancelled.' });
    case 'NOT_CASH_ORDER': return t('merchantCases.err_not_cash', { order: ltr(vars.order), defaultValue: '{{order}} has no cash to collect.' });
    case 'NOT_DELIVERED': return where === 'create'
      ? t('merchantCases.err_not_delivered', { order: ltr(vars.order), defaultValue: '{{order}} isn’t delivered yet, so no cash was taken.' })
      : t('merchantCases.blk_not_delivered', { order: ltr(vars.order), defaultValue: '{{order}} isn’t delivered, so no cash was taken.' });
    case 'BAD_DAY': return t('merchantCases.err_day', 'Pick a day that isn’t in the future.');
    case 'BAD_PARCELS': return t('merchantCases.err_parcels', 'Parcels missed is a number from 1 to 999.');
    case 'BAD_AMOUNT': return t('merchantCases.err_amount', 'Type an amount above 0.');
    case 'MONEY_ROLE': return t('merchantCases.why_money', 'People with Cashflow settle the money on this case.');
    case 'NEEDS_WALLET': return t('merchantCases.why_wallet', 'Recording cash needs Wallet in your role.');
    case 'ADMINS_ONLY': return t('merchantCases.why_admins', 'An admin pays this case.');
    case 'MERCHANT_NOT_APPROVED': return t('merchantCases.need_ok', { name: iso(vars.name), defaultValue: 'OK {{name}} first to open a case.' });
    case 'CASE_OPEN': return t('merchantCases.err_case_open', { number: en(vars.number), order: ltr(vars.order), defaultValue: 'Case {{number}} is already open for {{order}}.' });
    case 'OVER_MAX': return t('merchantCases.err_over_max', { max: ltr(vars.max), defaultValue: 'That’s more than {{max}}.' });
    case 'ASK_NEEDED': return t('merchantCases.err_ask', 'Type the value they ask first.');
    case 'PLAN_CHANGED': return t('merchantCases.err_plan_changed', 'This case changed. Check the amounts again.');
    case 'ALREADY_CLOSED': return t('merchantCases.err_closed', 'This case is closed already.');
    case 'NOT_CLOSED': return t('merchantCases.err_open', 'This case is open already.');
    case 'REASON_REQUIRED': return t('merchantCases.err_reason', 'Write the reason.');
    case 'IN_PAYOUT': return t('merchantCases.undo_in_payout', { number: ltr(vars.number), day: vars.day || '', defaultValue: 'Paid out in {{number}} on {{day}}. Money already paid out never changes: open a new case for a later fix.' });
    case 'IN_CLOSING': return t('merchantCases.undo_in_closing', { driver: iso(vars.driver), closing: ltr(vars.closing), defaultValue: '{{driver}}’s charge is in closing {{closing}}. Undo that closing first.' });
    case 'CANT_UNDO_CASH': return t('merchantCases.undo_cash', 'Recorded cash stays on the order. Fix it in Wallet if needed.');
    case 'CANT_UNDO_FEE': return t('merchantCases.undo_fee', 'Credit notes stay in Invoices.');
    // Review Nov 13: these fell to "Couldn't save. Try again."
    case 'USE_UNDO': return t('merchantCases.err_use_undo', 'A paid case opens again with Undo the payment.');
    case 'ORDER_MOVED': return t('merchantCases.err_moved', 'This order moved to another merchant. Close this case as not owed.');
    case 'BAD_OUTCOME': return t('merchantCases.err_fixed_missing', 'Close it as fixed once nothing is missing.');
    case 'CASH_TAKEN': return t('merchantCases.blk_cash_taken', { order: ltr(vars.order || ''), defaultValue: 'Cash was taken for {{order}}, so the merchant gets it in their payout. Close it as not owed, or open a missing cash case.' });
    case 'NOT_MONEY_KIND': case 'NOT_OPEN': case 'NOT_PAID': case 'BAD_PATH':
      return t('merchantCases.err_changed', 'This case changed just now. Check it again.');
    default:
      if (where === 'reply' || where === 'create') return t('merchantCases.err_send', 'Couldn’t send. Try again.');
      if (where === 'load') return t('merchantCases.err_load', 'Couldn’t load the cases. Try again.');
      return t('merchantCases.err_save', 'Couldn’t save. Try again.');
  }
}

/**
 * Why there is no money action (actions.blocked), in words. vars: { order, name, number, taken, planned } (taken and planned
 * only for Cashflow roles: "Nothing is missing on TRS-1: 120 of 200 was taken.").
 */
export function blockedText(t, code, vars = {}) {
  const order = ltr(vars.order || '');
  switch (code) {
    case 'NOT_DELIVERED': return t('merchantCases.blk_not_delivered', { order, defaultValue: '{{order}} isn’t delivered, so no cash was taken.' });
    case 'NOTHING_MISSING': return vars.taken != null && vars.planned != null
      ? t('merchantCases.blk_nothing_money', { order, taken: ltr(vars.taken), planned: ltr(vars.planned), defaultValue: 'Nothing is missing on {{order}}: {{taken}} of {{planned}} was taken.' })
      : t('merchantCases.blk_nothing', { order, defaultValue: 'Nothing is missing on {{order}}.' });
    case 'NO_DRIVER': return t('merchantCases.blk_no_driver', { order, defaultValue: 'No driver on {{order}}. Record the cash in Wallet › COD Uncollected, then close this case as fixed.' });
    case 'CASH_UNCLEAR': return t('merchantCases.blk_unclear', { order, defaultValue: 'The ledger already holds cash for {{order}}. Check it in Wallet first.' });
    case 'NO_INVOICE': return vars.order
      ? t('merchantCases.blk_no_invoice', { order, defaultValue: '{{order}} has no fee invoice left to credit. Fix the price list, then close as fixed.' })
      : t('merchantCases.blk_no_invoice_plain', 'There is no fee invoice to credit. Fix the price list, then close as fixed.');
    case 'ALREADY_PAID': return t('merchantCases.blk_paid', { number: en(vars.number), name: iso(vars.name), defaultValue: 'Case {{number}} already paid {{name}} for this parcel.' });
    case 'CASE_CREDIT_PAID': return t('merchantCases.blk_lost_paid', 'A lost parcel credit keeps this order’s cash out. Ask an admin.');
    case 'CASH_TAKEN': return t('merchantCases.blk_cash_taken', { order, defaultValue: 'Cash was taken for {{order}}, so the merchant gets it in their payout. Close it as not owed, or open a missing cash case.' });
    default: return '';
  }
}
