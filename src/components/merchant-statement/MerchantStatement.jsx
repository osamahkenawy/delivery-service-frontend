/*
 * A merchant's statement of account for a period (lib/merchant-statement.js on the server): the
 * opening balance, every line with the running balance, the closing balance and what makes it up
 * now, with CSV and PDF. Used by Clients › Statement (staff) and the merchant portal's Statement.
 * + = owed to the merchant.
 * Release 1.8f-f (R22): a case credit is its own line ("Case credit · Case 12: Missing cash on TRS-4688", the order linked),
 * a payout says "plus case credits" apart from the previous system's balance, and the balance now names case credits not
 * paid out yet. Amounts carry the company's currency, or none (never a guessed code).
 * Velora, Nov 19 2026 ("a filter by day in the customer's statement"): the Day chip shows one day, with the day before and
 * after a press away.
 * Owner, Nov 22 2026 ("رسوم التوصيل ورقم المرجع في كشف حساب التاجر"): a # serial, the order's reference next to its number,
 * its customer on every order line and a Delivery fee column (each order's fee, shown only: its debit is the invoice line).
 * Owner, Nov 24 2026 ("قيمة التحصيل ناقص رسوم التوصيل = المبلغ الصافي، والخانة الفاضية تبقى بصفر"): COD collected, Delivery fee and
 * Net amount side by side with their totals, and every money cell has a number (0.00, never blank). The table's numbers are
 * plain and the currency is said once above it.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavArrowLeft, NavArrowRight } from 'iconoir-react';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import i18n from '../../i18n';
import { formatServerDate, getDisplayTimeZone } from '../../lib/dates';
import { pdfLang } from '../reports/reportLabels';
import { caseLine, caseTitleLabels } from '../../lib/merchantCases';
import { nameOf } from '../../lib/downloadName';
import './MerchantStatement.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const PRESETS = ['day', 'month', 'last_month', 'year', 'custom'];
const PRESET_FALLBACK = { day: 'Day', month: 'This month', last_month: 'Last month', year: 'This year', custom: 'Custom' };
const KINDS = ['opening', 'cod', 'delivered', 'cod_outside', 'invoice', 'failed_charge', 'credit_note', 'void', 'payment', 'marked_paid', 'balance_pay', 'invoice_outside', 'refund', 'payout'];
const KIND_FALLBACK = {
  opening: 'Balance from the previous system', cod: 'COD collected', delivered: 'Delivered, no cash collected', cod_outside: 'COD paid out outside Traseallo', invoice: 'Delivery fee invoice', failed_charge: 'Failed delivery charge',
  credit_note: 'Credit note', void: 'Voided', payment: 'Payment', marked_paid: 'Marked paid', invoice_outside: 'Settled outside Traseallo',
  refund: 'Customer refund paid by the courier', payout: 'Payout',
  balance_pay: 'Taken from the balance', // an invoice paid from the shipper's balance (Velora, Nov 19 2026)
  part_payout: 'Part payment', // an amount paid ahead of the rest (Nov 22 2026); the next payout takes it off
};
// How a delivered order with no cash was paid (owner, Nov 22 2026: every delivered order shows, a bank transfer at 0)
const PAID = ['paid_to_shipper', 'no_cash', 'prepaid', 'bank_transfer', 'card', 'payment_link', 'credit', 'wallet'];
const PAID_FALLBACK = { paid_to_shipper: 'Paid to the shipper', no_cash: 'Nothing to collect', prepaid: 'Prepaid', bank_transfer: 'Bank transfer',
  card: 'Card', payment_link: 'Payment link', credit: 'Credit', wallet: 'Wallet' };
const METHODS = ['cash', 'bank_transfer', 'card', 'cheque', 'cod_netting', 'other', 'balance'];
const METHOD_FALLBACK = { cash: 'Cash', bank_transfer: 'Bank transfer', card: 'Card', cheque: 'Cheque', cod_netting: 'Netted from COD', other: 'Other', balance: 'From the balance' };

/* Days are the company's: "this month" is this month where the company is */
function todayIn(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}
const utcDay = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
/** The day n days after `day` (YYYY-MM-DD) */
export function shiftDay(day, n) { const [y, m, d] = day.split('-').map(Number); return utcDay(y, m, d + n); }
export function presetRange(preset, tz) {
  const today = todayIn(tz);
  const [y, m] = today.split('-').map(Number);
  if (preset === 'day') return { from: today, to: today };
  if (preset === 'last_month') return { from: utcDay(y, m - 1, 1), to: utcDay(y, m, 0) };
  if (preset === 'year') return { from: utcDay(y, 1, 1), to: today };
  return { from: utcDay(y, m, 1), to: today };
}

async function download(path, fallbackName, expectType, body) {
  const token = localStorage.getItem('crm_token');
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await fetch(`${API_URL}${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes(expectType)) return false;
  const name = nameOf(res, fallbackName);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/* The PDF's words, in the user's language (Hindi, Japanese, Chinese use English: no font) */
export function pdfLabels(lang, portal) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  const pick = (keys, prefix, fallback) => Object.fromEntries(keys.map(k => [k, t(`${prefix}.${k}`, fallback(k))]));
  return {
    title: t('merchantStatement.title', 'Statement of account'),
    period: t('merchantStatement.pdf.period', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    lines: t('merchantStatement.pdf.lines', 'Transactions'),
    opening_row: t('merchantStatement.opening_row', 'Opening balance'),
    closing_row: t('merchantStatement.closing_row', 'Closing balance'),
    empty: t('merchantStatement.empty', 'Nothing in this period'),
    for_invoice: t('merchantStatement.for_invoice', 'for {{number}}', { number: ph('number') }),
    sign_note: portal ? t('merchantStatement.portal.sign_note', 'A positive balance is owed to you; a negative balance is what you owe.')
      : t('merchantStatement.sign_note', 'A positive balance is owed to the merchant; a negative balance is owed by the merchant.'),
    footer: t('merchantStatement.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }),
    box: pick(['opening', 'credit', 'debit', 'closing'], 'merchantStatement.box',
      k => ({ opening: 'Opening balance', credit: 'Credits', debit: 'Debits', closing: 'Closing balance' }[k])),
    col: { ...pick(['date', 'details', 'credit', 'debit', 'balance', 'cod', 'net'], 'merchantStatement.col',
      k => ({ date: 'Date', details: 'Details', credit: 'Credit', debit: 'Debit', balance: 'Balance', cod: 'COD collected', net: 'Net amount' }[k])),
      fee: t('orderDetail.delivery_fee', 'Delivery fee'), serial: '#' },
    // the currency the table's numbers are in, and what the net amount is (Nov 24 2026)
    amounts_in: t('merchantStatement.amounts_in', 'Amounts in {{currency}}', { currency: ph('currency') }),
    net_note: t('merchantStatement.net_note', 'Net amount is the cash collected less the delivery fee.'),
    sign: portal
      ? { owed_to_merchant: t('merchantStatement.portal.owed_to_you', 'Owed to you'), merchant_owes: t('merchantStatement.portal.you_owe', 'You owe'), settled: t('merchantStatement.settled', 'Settled') }
      : { owed_to_merchant: t('merchantStatement.owed_to_merchant', 'Owed to the merchant'), merchant_owes: t('merchantStatement.merchant_owes', 'The merchant owes'), settled: t('merchantStatement.settled', 'Settled') },
    kind: { ...pick(KINDS, 'merchantStatement.kind', k => KIND_FALLBACK[k]), case_credit: t('merchantCases.kind_case_credit', 'Case credit'),
      part_payout: t('merchantStatement.kind.part_payout', KIND_FALLBACK.part_payout) },
    // Case credits (release 1.8f-f): the server fills number, title, order, day and ref
    case_line: t('merchantCases.case_line', 'Case {{number}}: {{title}}', { number: ph('number'), title: ph('title') }),
    case_titles: caseTitleLabels(t, ph),
    method: pick(METHODS, 'merchantStatement.method', k => METHOD_FALLBACK[k]),
    paid: pick(PAID, 'merchantStatement.paid', k => PAID_FALLBACK[k]),
    // the merchant's own order number, printed next to ours (owner, Nov 21 2026)
    order_ref: t('orders.ref_of', { ref: '{{ref}}', defaultValue: 'Ref {{ref}}' }),
    memo: {
      cod: t('merchantStatement.memo.cod', 'COD {{amount}}', { amount: ph('amount') }),
      planned: t('merchantStatement.memo.planned', 'planned {{amount}}', { amount: ph('amount') }),
      fees: t('merchantStatement.memo.fees', 'less fees {{amount}}', { amount: ph('amount') }),
      refunds: t('merchantStatement.memo.refunds', 'less refunds {{amount}}', { amount: ph('amount') }),
      credits: t('merchantStatement.memo.credits', 'plus credit {{amount}}', { amount: ph('amount') }),
      previous_plus: t('merchantStatement.memo.previous_plus', 'plus balance from the previous system {{amount}}', { amount: ph('amount') }),
      previous_less: t('merchantStatement.memo.previous_less', 'less balance from the previous system {{amount}}', { amount: ph('amount') }),
      cases_plus: t('merchantCases.memo_cases_plus', 'plus case credits {{amount}}', { amount: ph('amount') }),
      balance_paid: t('merchantStatement.memo.balance_paid', 'less invoices paid from the balance {{amount}}', { amount: ph('amount') }),
      // part payments (Nov 22 2026): what one paid of what was ready, and what a payout took off for them
      part_of: t('merchantStatement.memo.part_of', 'of {{amount}} ready', { amount: ph('amount') }),
      part_paid: t('merchantStatement.memo.part_paid', 'less part payments made before {{amount}}', { amount: ph('amount') }),
    },
    now: {
      title: t('merchantStatement.now.title', 'What makes up the balance now'),
      previous_balance: t('merchantStatement.now.previous_balance', 'Balance from the previous system'),
      cod_handed_in: t('merchantStatement.now.cod_handed_in', 'COD handed in, not paid out yet'),
      cod_with_drivers: t('merchantStatement.now.cod_with_drivers', 'COD still with drivers'),
      invoices_due: t('merchantStatement.now.invoices_due', 'Invoices and charges not paid'),
      credits_due: t('merchantStatement.now.credits_due', 'Credit to pay back'),
      refunds_due: t('merchantStatement.now.refunds_due', 'Refunds to recover'),
      balance: t('merchantStatement.now.balance', 'Balance now'),
      case_credits: t('merchantCases.now_case_credits', 'Case credits not paid out yet'),
      balance_paid: t('merchantStatement.now.balance_paid', 'Invoices paid from the balance, taken at the next payout'),
      part_paid: t('merchantStatement.now.part_paid', 'Part payments made, taken off the next payout'),
    },
  };
}

/** base: '/clients/<id>' (staff) or '/client-portal' (the merchant's own) */
export default function MerchantStatement({ base, portal = false }) {
  const { t, i18n: inst } = useTranslation();
  const lang = inst.resolvedLanguage || inst.language;
  const tz = getDisplayTimeZone();
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(() => presetRange('month', tz));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const seq = useRef(0);

  const badRange = !range.from || !range.to || range.from > range.to;
  const load = useCallback(async () => {
    if (badRange) return;
    const mine = ++seq.current; // a slower, older answer must not replace a newer one
    setLoading(true); setError('');
    const res = await api.get(`${base}/statement`, { params: { from: range.from, to: range.to } }).catch(() => null);
    if (mine !== seq.current) return;
    if (res?.success) setData(res.data);
    else { setData(null); setError(res?.message || t('merchantStatement.load_failed', 'Couldn’t load the statement. Please try again.')); }
    setLoading(false);
  }, [base, range.from, range.to, badRange, t]);
  useEffect(() => { load(); }, [load]);

  const choosePreset = (p) => { setPreset(p); if (p !== 'custom') setRange(presetRange(p, tz)); };
  // The Day filter: one day, a step back or on (never past today)
  const today = todayIn(tz);
  const dayId = useId();
  const setDay = (v) => { if (/^\d{4}-\d{2}-\d{2}$/.test(v || '')) setRange({ from: v, to: v }); };
  const stepDay = (n) => { const v = shiftDay(range.from || today, n); if (v <= today) setDay(v); };
  // The company's currency, or none (release 1.8f-f, D189 bug 8: never a guessed code)
  const currency = data?.currency || '';
  const money = (v) => `${currency} ${Math.abs(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  // the left to right mark keeps the minus in front of the amount on right to left pages
  const signed = (v) => (Number(v) < -0.004 ? `\u200e- ${money(v)}` : money(v));
  // A table cell: the number alone, 0.00 when there is nothing (Nov 24 2026); the currency is said above the table
  const num = (v) => Math.abs(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const signedNum = (v) => (Number(v) < -0.004 ? `\u200e- ${num(v)}` : num(v));
  const zero = (v) => Math.abs(Number(v) || 0) < 0.005;
  const day = (iso) => (iso ? formatServerDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }, lang) : '');
  const kindLabel = (k) => (k === 'case_credit' ? t('merchantCases.kind_case_credit', 'Case credit') : t(`merchantStatement.kind.${k}`, KIND_FALLBACK[k] || k));
  const methodLabel = (m) => (m ? t(`merchantStatement.method.${m}`, METHOD_FALLBACK[m] || String(m).replace(/_/g, ' ')) : '');
  const side = (v) => (v > 0.004
    ? (portal ? t('merchantStatement.portal.owed_to_you', 'Owed to you') : t('merchantStatement.owed_to_merchant', 'Owed to the merchant'))
    : v < -0.004 ? (portal ? t('merchantStatement.portal.you_owe', 'You owe') : t('merchantStatement.merchant_owes', 'The merchant owes'))
      : t('merchantStatement.settled', 'Settled'));
  const orderLink = (l) => {
    const num = l.order_id && l.order_number
      ? <Link className="mst-link" to={portal ? `/merchant/orders/${l.order_id}` : `/orders/${l.order_id}`}>{l.order_number}</Link> : (l.order_number || null);
    if (!num || !l.order_reference) return num;
    // the shipper's own order number next to ours (owner, Nov 22 2026)
    return <>{num} · <bdi className="mst-ref">{t('orders.ref_of', { ref: l.order_reference, defaultValue: 'Ref {{ref}}' })}</bdi></>;
  };

  /* ── Exports ── */
  const query = () => new URLSearchParams({ from: range.from, to: range.to }).toString();
  const exportFailed = () => setError(t('merchantStatement.export_failed', 'Couldn’t make the file. Please try again.'));
  const exportCsv = async () => {
    setExporting('csv');
    const ok = await download(`${base}/statement?${query()}&format=csv`, 'statement.csv', 'text/csv').catch(() => false);
    if (!ok) exportFailed();
    setExporting('');
  };
  const exportPdf = async () => {
    setExporting('pdf');
    const ok = await download(`${base}/statement/pdf?${query()}`, 'statement.pdf', 'application/pdf', { labels: pdfLabels(lang, portal), lang: pdfLang(lang) }).catch(() => false);
    if (!ok) exportFailed();
    setExporting('');
  };

  /* ── One line's details ── */
  const details = (l) => {
    const kind = l.kind === 'payment' && l.source === 'status' ? 'marked_paid' : l.kind;
    const bits = [];
    if (l.kind === 'payout' && l.part) {
      // A part payment (Nov 22 2026): what it paid of what was ready; the next payout takes it off
      bits.push(l.reference_number, l.balance_before != null ? t('merchantStatement.memo.part_of', { amount: money(l.balance_before), defaultValue: 'of {{amount}} ready' }) : '',
        methodLabel(l.method), l.reference);
    } else if (l.kind === 'payout') {
      const cases = Number(l.case_credits_applied) || 0;
      const fromBalance = Number(l.balance_paid_applied) || 0; // invoices paid from the balance it took (Nov 19 2026)
      const partPaid = Number(l.part_paid_applied) || 0; // part payments made before it, taken off (Nov 22 2026)
      const previous = (Number(l.adjustments_applied) || 0) - cases + fromBalance + partPaid;
      bits.push(l.reference_number);
      const memo = [t('merchantStatement.memo.cod', { amount: money(l.cod_total), defaultValue: 'COD {{amount}}' }),
        l.fees_applied > 0 ? t('merchantStatement.memo.fees', { amount: money(l.fees_applied), defaultValue: 'less fees {{amount}}' }) : '',
        l.refunds_applied > 0 ? t('merchantStatement.memo.refunds', { amount: money(l.refunds_applied), defaultValue: 'less refunds {{amount}}' }) : '',
        l.credits_applied > 0 ? t('merchantStatement.memo.credits', { amount: money(l.credits_applied), defaultValue: 'plus credit {{amount}}' }) : '',
        // Case credits apart from the previous system's balance (release 1.8f-f)
        cases > 0.004 ? t('merchantCases.memo_cases_plus', { amount: money(cases), defaultValue: 'plus case credits {{amount}}' }) : '',
        fromBalance > 0.004 ? t('merchantStatement.memo.balance_paid', { amount: money(fromBalance), defaultValue: 'less invoices paid from the balance {{amount}}' }) : '',
        partPaid > 0.004 ? t('merchantStatement.memo.part_paid', { amount: money(partPaid), defaultValue: 'less part payments made before {{amount}}' }) : '',
        previous > 0.004 ? t('merchantStatement.memo.previous_plus', { amount: money(previous), defaultValue: 'plus balance from the previous system {{amount}}' }) : '',
        previous < -0.004 ? t('merchantStatement.memo.previous_less', { amount: money(-previous), defaultValue: 'less balance from the previous system {{amount}}' }) : ''].filter(Boolean).join(', ');
      bits.push(memo, methodLabel(l.method), l.reference);
    } else if (l.kind === 'opening') {
      bits.push(l.notes);
    } else if (l.kind === 'delivered') {
      // how it was paid: a bank transfer, prepaid, the customer paid the shipper, nothing to collect
      if (l.paid) bits.push(t(`merchantStatement.paid.${l.paid}`, PAID_FALLBACK[l.paid] || l.paid));
    } else if (l.kind === 'case_credit') {
      // "Case 12: Missing cash on TRS-4688", or its English note while the case isn't named
      bits.push(caseLine(t, l));
    } else if (l.kind === 'payment') {
      bits.push(l.invoice_number, methodLabel(l.method), l.reference);
    } else if (l.kind === 'balance_pay') {
      // what an invoice paid from the balance takes from it: the next payout takes it from their cash
      bits.push(l.invoice_number ? t('merchantStatement.for_invoice', { number: l.invoice_number, defaultValue: 'for {{number}}' }) : '');
    } else if (l.kind === 'credit_note') {
      bits.push(l.invoice_number, l.original_number ? t('merchantStatement.for_invoice', { number: l.original_number, defaultValue: 'for {{number}}' }) : '');
    } else if (l.kind !== 'cod' && l.kind !== 'cod_outside' && l.kind !== 'refund') {
      bits.push(l.invoice_number);
    }
    const order = ['cod', 'delivered', 'cod_outside', 'refund', 'invoice', 'failed_charge', 'invoice_outside', 'void', 'case_credit'].includes(l.kind) ? orderLink(l) : null;
    return (
      <>
        <b>{l.kind === 'payout' && l.part ? kindLabel('part_payout') : kindLabel(kind)}</b>
        {bits.filter(Boolean).map((b, i) => <span key={i} className="mst-muted"> · {b}</span>)}
        {order ? <span className="mst-muted"> · {order}</span> : null}
        {/* every order line names its customer (Nov 22 2026: fee invoices too) */}
        {order && l.recipient_name ? <span className="mst-muted"> · <bdi>{l.recipient_name}</bdi></span> : null}
        {/* Less cash was taken than planned: the line is what was taken (D17, release 1.6a) */}
        {l.kind === 'cod' && l.planned ? <span className="mst-muted"> · {t('merchantStatement.memo.planned', { amount: money(l.planned), defaultValue: 'planned {{amount}}' })}</span> : null}
        {/* A fee invoice names its order's extra charges (release 1.6c) */}
        {l.extras?.length ? <span className="mst-muted"> · {l.extras.map(x => `${x.name} + ${money(x.amount)}`).join(' · ')}</span> : null}
      </>
    );
  };

  const now = data?.balance_now;
  const nowItems = now ? [
    ['previous_balance', now.previous_balance || 0, t('merchantStatement.now.previous_balance', 'Balance from the previous system')],
    ['case_credits', now.case_credits || 0, t('merchantCases.now_case_credits', 'Case credits not paid out yet')],
    ['balance_paid', -(now.balance_paid || 0), t('merchantStatement.now.balance_paid', 'Invoices paid from the balance, taken at the next payout')],
    ['part_paid', -(now.part_paid || 0), t('merchantStatement.now.part_paid', 'Part payments made, taken off the next payout')],
    ['cod_handed_in', now.cod_handed_in, t('merchantStatement.now.cod_handed_in', 'COD handed in, not paid out yet')],
    ['cod_with_drivers', now.cod_with_drivers, t('merchantStatement.now.cod_with_drivers', 'COD still with drivers')],
    ['invoices_due', -now.invoices_due, t('merchantStatement.now.invoices_due', 'Invoices and charges not paid')],
    ['credits_due', now.credits_due, t('merchantStatement.now.credits_due', 'Credit to pay back')],
    ['refunds_due', -now.refunds_due, t('merchantStatement.now.refunds_due', 'Refunds to recover')],
  ].filter(([, v]) => Math.abs(v) > 0.004) : [];

  return (
    <div className="mst">
      <div className="mst-card">
        <div className="mst-bar">
          <div className="mst-presets" role="group" aria-label={t('merchantStatement.period', 'Period')}>
            {PRESETS.map(p => (
              <button key={p} type="button" className={`mst-chip ${preset === p ? 'on' : ''}`} aria-pressed={preset === p} onClick={() => choosePreset(p)}>
                {t(`merchantStatement.preset.${p}`, PRESET_FALLBACK[p])}
              </button>
            ))}
          </div>
          {preset === 'day' && (
            <div className="mst-range">
              <div className="mst-dayf">
                <span id={dayId}>{t('merchantStatement.preset.day', 'Day')}</span>
                <div className="mst-step">
                  <button type="button" onClick={() => stepDay(-1)} aria-label={t('merchantStatement.day_before', 'The day before')} title={t('merchantStatement.day_before', 'The day before')}>
                    <NavArrowLeft width={16} height={16} aria-hidden="true" />
                  </button>
                  <input type="date" value={range.from} max={today} aria-labelledby={dayId} onChange={e => setDay(e.target.value)} />
                  <button type="button" onClick={() => stepDay(1)} disabled={!range.from || range.from >= today} aria-label={t('merchantStatement.day_after', 'The day after')} title={t('merchantStatement.day_after', 'The day after')}>
                    <NavArrowRight width={16} height={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}
          {preset === 'custom' && (
            <div className="mst-range">
              <label><span>{t('merchantStatement.from', 'From')}</span>
                <input type="date" value={range.from} max={range.to || undefined} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
              <label><span>{t('merchantStatement.to', 'To')}</span>
                <input type="date" value={range.to} min={range.from || undefined} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
            </div>
          )}
          <div className="mst-actions">
            <button type="button" className="mst-btn" onClick={exportCsv} disabled={!data || !!exporting}>
              {exporting === 'csv' ? t('merchantStatement.exporting', 'Preparing…') : t('merchantStatement.export_csv', 'Export CSV')}
            </button>
            <button type="button" className="mst-btn mst-btn-dark" onClick={exportPdf} disabled={!data || !!exporting}>
              {exporting === 'pdf' ? t('merchantStatement.exporting', 'Preparing…') : t('merchantStatement.download_pdf', 'Download PDF')}
            </button>
          </div>
        </div>
        {badRange && <div className="mst-error" role="alert">{t('merchantStatement.bad_range', 'Choose a start date on or before the end date.')}</div>}
        {error && <div className="mst-error" role="alert">{error}</div>}
      </div>

      {loading && !data ? (
        <div className="mst-loading"><div className="de-spinner" /></div>
      ) : data ? (
        <>
          <div className="mst-boxes">
            <div className="mst-box"><span>{t('merchantStatement.box.opening', 'Opening balance')}</span><b>{signed(data.opening_balance)}</b><small>{side(data.opening_balance)}</small></div>
            <div className="mst-box in"><span>{t('merchantStatement.box.credit', 'Credits')}</span><b>{money(data.totals.credit)}</b><small>{t('merchantStatement.credit_hint', 'COD collected, credit notes, payments')}</small></div>
            <div className="mst-box out"><span>{t('merchantStatement.box.debit', 'Debits')}</span><b>{money(data.totals.debit)}</b><small>{t('merchantStatement.debit_hint', 'Fees, charges, refunds, payouts')}</small></div>
            <div className={`mst-box total ${data.closing_balance < -0.004 ? 'neg' : ''}`}><span>{t('merchantStatement.box.closing', 'Closing balance')}</span><b>{signed(data.closing_balance)}</b><small>{side(data.closing_balance)}</small></div>
          </div>

          <div className="mst-card">
            {currency && <div className="mst-cur">{t('merchantStatement.amounts_in', { currency, defaultValue: 'Amounts in {{currency}}' })}</div>}
            <div className="mst-scroll">
              <table className="mst-table">
                <thead>
                  <tr>
                    <th className="serial">#</th>
                    <th>{t('merchantStatement.col.date', 'Date')}</th>
                    <th>{t('merchantStatement.col.details', 'Details')}</th>
                    {/* COD collected less the delivery fee = the net amount (owner, Nov 24 2026) */}
                    <th className="num">{t('merchantStatement.col.cod', 'COD collected')}</th>
                    <th className="num fee">{t('orderDetail.delivery_fee', 'Delivery fee')}</th>
                    <th className="num net">{t('merchantStatement.col.net', 'Net amount')}</th>
                    <th className="num">{t('merchantStatement.col.credit', 'Credit')}</th>
                    <th className="num">{t('merchantStatement.col.debit', 'Debit')}</th>
                    <th className="num">{t('merchantStatement.col.balance', 'Balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="edge">
                    <td />
                    <td className="nowrap">{day(`${data.period.from}T12:00:00Z`)}</td>
                    <td><b>{t('merchantStatement.opening_row', 'Opening balance')}</b></td>
                    <td className="num zero">{num(0)}</td><td className="num zero">{num(0)}</td><td className="num zero">{num(0)}</td>
                    <td className="num zero">{num(0)}</td><td className="num zero">{num(0)}</td>
                    <td className={`num ${data.opening_balance < -0.004 ? 'neg' : ''}`}>{signedNum(data.opening_balance)}</td>
                  </tr>
                  {data.lines.map((l, i) => {
                    const credit = l.amount > 0 ? l.amount : 0;
                    const debit = l.amount < 0 ? l.amount : 0;
                    return (
                      <tr key={`${l.kind}-${l.id}-${i}`}>
                        <td className="serial">{i + 1}</td>
                        <td className="nowrap">{day(l.date)}</td>
                        <td>{details(l)}</td>
                        {/* every money cell a number, 0.00 when there is nothing (Nov 24 2026); the fee and the net are shown only,
                            the money itself is the credit and the debit */}
                        <td className={`num ${zero(l.cod) ? 'zero' : ''}`}>{num(l.cod)}</td>
                        <td className={`num fee ${zero(l.fee) ? 'zero' : ''}`}>{num(l.fee)}</td>
                        <td className={`num net ${zero(l.net) ? 'zero' : Number(l.net) < 0 ? 'minus' : ''}`}>{signedNum(l.net)}</td>
                        <td className={`num in ${zero(credit) ? 'zero' : ''}`}>{num(credit)}</td>
                        <td className={`num out ${zero(debit) ? 'zero' : ''}`}>{num(debit)}</td>
                        <td className={`num ${l.balance < -0.004 ? 'neg' : ''}`}>{signedNum(l.balance)}</td>
                      </tr>
                    );
                  })}
                  {data.lines.length === 0 && (
                    <tr><td colSpan={9} className="mst-empty">{t('merchantStatement.empty', 'Nothing in this period')}</td></tr>
                  )}
                  <tr className="edge total">
                    <td />
                    <td className="nowrap">{day(`${data.period.to}T12:00:00Z`)}</td>
                    <td><b>{t('merchantStatement.closing_row', 'Closing balance')}</b></td>
                    <td className="num">{num(data.totals.cod)}</td>
                    <td className="num fee">{num(data.totals.fee)}</td>
                    <td className={`num net ${Number(data.totals.net) < -0.004 ? 'minus' : ''}`}>{signedNum(data.totals.net)}</td>
                    <td className="num in">{num(data.totals.credit)}</td>
                    <td className="num out">{num(data.totals.debit)}</td>
                    <td className={`num ${data.closing_balance < -0.004 ? 'neg' : ''}`}>{signedNum(data.closing_balance)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mst-note">{t('merchantStatement.net_note', 'Net amount is the cash collected less the delivery fee.')}{' '}
              {portal
                ? t('merchantStatement.portal.sign_note', 'A positive balance is owed to you; a negative balance is what you owe.')
                : t('merchantStatement.sign_note', 'A positive balance is owed to the merchant; a negative balance is owed by the merchant.')}</p>
          </div>

          {now && (
            <div className="mst-card mst-now">
              <h3>{t('merchantStatement.now.title', 'What makes up the balance now')}</h3>
              {nowItems.length === 0 ? <p className="mst-muted">{t('merchantStatement.now.nothing', 'Nothing is open.')}</p> : (
                <dl>
                  {nowItems.map(([k, v, label]) => (
                    <div key={k} className={v < 0 ? 'neg' : ''}><dt>{label}</dt><dd>{signed(v)}</dd></div>
                  ))}
                </dl>
              )}
              <div className={`mst-now-total ${now.balance < -0.004 ? 'neg' : ''}`}>
                <span>{t('merchantStatement.now.balance', 'Balance now')}</span><b>{signed(now.balance)}</b>
              </div>
              {!portal && now.cod_handed_in + now.credits_due > 0.004 && (
                <p className="mst-muted small">{t('merchantStatement.now.payout_hint', 'Pay it out from COD Reconciliation › Merchants.')}</p>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
