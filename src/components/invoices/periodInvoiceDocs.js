/**
 * Period invoices (release 2.1e-a, INVOICES.md D99 to D107; Figma Cashflow C6 188:1014): the words of the server's PDF
 * (lib/period-invoice-pdf.js) and email in the user's language, the PDF download, Send and Remind, and the texts the
 * page and the sheet share (period, status, merchant label). Hindi, Japanese and Chinese PDFs get English (no font).
 */
import i18n from '../../i18n';
import api from '../../lib/api';
import { pdfLang } from '../reports/reportLabels';

const API_URL = import.meta.env.VITE_API_URL || '/api';
export const INVOICE_PAY_METHODS = ['bank_transfer', 'cash', 'card', 'cheque', 'other'];

export const payMethodLabel = (t, m) => ({
  bank_transfer: t('periodInvoices.method.bank_transfer', 'Bank transfer'),
  cash: t('periodInvoices.method.cash', 'Cash'),
  card: t('periodInvoices.method.card', 'Card'),
  cheque: t('periodInvoices.method.cheque', 'Cheque'),
  other: t('periodInvoices.method.other', 'Other'),
  // Paid from the shipper's balance (Velora, Nov 19 2026): the next payout takes it from their cash
  balance: t('periodInvoices.method.balance', 'From the shipper’s balance'),
}[m] || (m ? String(m).replace(/_/g, ' ') : ''));

/** English dates day first ("8 Nov"), as the other Cashflow tabs; Western digits in every language */
export const uiLang = (lang) => (String(lang || 'en').split('-')[0] === 'en' ? 'en-GB' : String(lang || 'en').split('-')[0]);
const loc = (lang) => `${uiLang(lang)}-u-nu-latn`;
const dayDate = (day) => new Date(`${day}T12:00:00Z`);

/** A company day (YYYY-MM-DD): "24 Nov" (the year when it isn't this year) */
export function dayText(day, lang, { year = null } = {}) {
  if (!day) return '';
  const d = dayDate(day);
  const withYear = year ?? d.getUTCFullYear() !== new Date().getUTCFullYear();
  try { return new Intl.DateTimeFormat(loc(lang), { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(d); } catch { return day; }
}

/** "2 to 8 Nov", "27 Oct to 2 Nov", "October" (a whole month), one day alone */
export function periodLabel(t, r, lang) {
  const { period_from: from, period_to: to } = r;
  if (!from || !to) return '';
  const lastOfMonth = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).toISOString().slice(0, 10);
  if (r.period_kind === 'month' && from.endsWith('-01') && to === lastOfMonth) {
    const thisYear = from.slice(0, 4) === String(new Date().getUTCFullYear());
    try { return new Intl.DateTimeFormat(loc(lang), { month: 'long', ...(thisYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(dayDate(from)); } catch { return from.slice(0, 7); }
  }
  if (from === to) return dayText(from, lang);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  let a;
  try { a = sameMonth ? new Intl.DateTimeFormat(loc(lang), { day: 'numeric', timeZone: 'UTC' }).format(dayDate(from)) : dayText(from, lang); } catch { a = from; }
  return t('periodInvoices.period_range', { from: a, to: dayText(to, lang), defaultValue: '{{from}} to {{to}}' });
}

/** [tone, text] of a status (lib/period-invoices.js statusOf) */
export function statusText(t, r, money) {
  switch (r.status) {
    case 'overdue': return ['bad', t('periodInvoices.status.overdue', { count: r.overdue_days, defaultValue: 'Overdue {{count}} days' })];
    case 'part': return ['part', t('periodInvoices.status.part', { amount: money(r.left), defaultValue: 'Part paid · {{amount}} left' })];
    case 'cod_next': return ['next', t('periodInvoices.status.cod_next', 'Taken at the next payout')];
    case 'cod': return ['good', t('periodInvoices.status.cod', 'Taken from COD')];
    case 'paid': return ['good', r.paid_by === 'bank_transfer' ? t('periodInvoices.status.paid_bank', 'Paid by bank')
      : r.paid_by === 'cash' ? t('periodInvoices.status.paid_cash', 'Paid in cash')
        : r.paid_by === 'card' ? t('periodInvoices.status.paid_card', 'Paid by card')
          : r.paid_by === 'cheque' ? t('periodInvoices.status.paid_cheque', 'Paid by cheque') : t('periodInvoices.status.paid', 'Paid')];
    default: return ['issued', t('periodInvoices.status.issued', 'Issued')];
  }
}

/** The label under a merchant (D107) */
export const merchantLabel = (t, label) => (label === 'cod' ? t('periodInvoices.label.cod', 'COD merchant')
  : label === 'credit' ? t('periodInvoices.label.credit', 'Monthly credit') : t('periodInvoices.label.prepaid', 'Prepaid orders'));

/** The PDF's and email's words in `lang` (placeholders stay for the server to fill) */
export function periodInvoiceWords(lang) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  return {
    title: t('periodInvoices.pdf.title', 'Invoice'),
    bill_to: t('periodInvoices.pdf.bill_to', 'Bill to'),
    address: t('payouts.pdf.address', 'Address'),
    period_label: t('periodInvoices.pdf.period', 'Period'),
    period: t('periodInvoices.period_range', { from: ph('from'), to: ph('to'), defaultValue: '{{from}} to {{to}}' }),
    orders: t('payouts.pdf.orders', 'Orders'),
    issued: t('periodInvoices.pdf.issued', 'Issued'),
    due: t('periodInvoices.pdf.due', 'Due'),
    status_label: t('payouts.pdf.status', 'Status'),
    vat_number: t('periodInvoices.pdf.vat_number', 'VAT number'),
    status: {
      issued: t('periodInvoices.status.issued', 'Issued'),
      part: t('periodInvoices.pdf.part', 'Part paid'),
      overdue: t('periodInvoices.status.overdue', { count: ph('count'), defaultValue: 'Overdue {{count}} days' }),
      overdue_one: t('periodInvoices.status.overdue', { count: 1, defaultValue: 'Overdue 1 day' }),
      cod_next: t('periodInvoices.status.cod_next', 'Taken at the next payout'),
      cod: t('periodInvoices.status.cod', 'Taken from COD'),
      paid: t('periodInvoices.status.paid', 'Paid'),
    },
    // the merchant's own order number, printed next to ours (owner, Nov 21 2026)
    order_ref: t('orders.ref_of', { ref: '{{ref}}', defaultValue: 'Ref {{ref}}' }),
    lines: t('payouts.lines', 'Every line'),
    col: {
      day: t('payouts.col.day', 'Day'), order: t('payouts.col.order', 'Order'), customer: t('payouts.col.customer', 'Customer'),
      fee: t('payouts.col.fee', 'Fee'), vat: t('periodInvoices.pdf.vat', 'VAT'), total: t('periodInvoices.pdf.total', 'Total'),
    },
    kind: {
      failed: t('payouts.kind.failed', 'Failed delivery charge'),
      charge: t('periodInvoices.kind.charge', 'Charge'),
      credit: t('periodInvoices.kind.credit', 'Credit note'),
    },
    empty: t('periodInvoices.pdf.empty', 'No lines'),
    sum: {
      fees: t('periodInvoices.pdf.sum_fees', { count: ph('count'), defaultValue: 'Delivery fees · {{count}} orders' }),
      fees_one: t('periodInvoices.pdf.sum_fees', { count: 1, defaultValue: 'Delivery fees · 1 order' }),
      vat: t('periodInvoices.pdf.vat', 'VAT'),
      credits: t('periodInvoices.pdf.credits', 'Credit notes'),
      total: t('periodInvoices.pdf.invoice_total', 'Invoice total'),
      netted: t('periodInvoices.pdf.netted', 'Taken from COD at payouts'),
      paid: t('periodInvoices.pdf.paid', 'Paid'),
      left: t('periodInvoices.pdf.left', 'Left to pay'),
      next_payout: t('periodInvoices.status.cod_next', 'Taken at the next payout'),
      due_by: t('periodInvoices.pdf.due_by', { date: ph('date'), defaultValue: 'Please pay by {{date}}' }),
    },
    pay_to: t('periodInvoices.pdf.pay_to', 'Pay by bank transfer to'),
    pay_ref: t('periodInvoices.pdf.pay_ref', { number: ph('number'), defaultValue: 'Reference {{number}}' }),
    footer: t('merchantStatement.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }),
    email: {
      subject: t('periodInvoices.email.subject', { number: ph('number'), company: ph('company'), amount: ph('amount'), defaultValue: 'Invoice {{number}} from {{company}} · {{amount}}' }),
      subject_remind: t('periodInvoices.email.subject_remind', { number: ph('number'), left: ph('left'), date: ph('date'), defaultValue: 'Reminder: invoice {{number}} · {{left}} due {{date}}' }),
      subject_overdue: t('periodInvoices.email.subject_overdue', { number: ph('number'), left: ph('left'), defaultValue: 'Invoice {{number}} is overdue · {{left}}' }),
      title: t('periodInvoices.email.title', { number: ph('number'), defaultValue: 'Invoice {{number}}' }),
      title_remind: t('periodInvoices.email.title_remind', { number: ph('number'), defaultValue: 'A reminder about invoice {{number}}' }),
      hello: t('periodInvoices.email.hello', { name: ph('name'), defaultValue: 'Hello {{name}},' }),
      intro: t('periodInvoices.email.intro', { period: ph('period'), count: ph('count'), amount: ph('amount'), defaultValue: 'Here is your invoice for {{period}}: {{count}} orders, {{amount}}.' }),
      intro_one: t('periodInvoices.email.intro', { period: ph('period'), count: 1, amount: ph('amount'), defaultValue: 'Here is your invoice for {{period}}: 1 order, {{amount}}.' }),
      pay_by: t('periodInvoices.email.pay_by', { left: ph('left'), date: ph('date'), defaultValue: 'Please pay {{left}} by {{date}}.' }),
      due: t('periodInvoices.email.due', { left: ph('left'), date: ph('date'), defaultValue: '{{left}} is due on {{date}}.' }),
      overdue: t('periodInvoices.email.overdue', { left: ph('left'), date: ph('date'), days: ph('days'), count: ph('days'), defaultValue: '{{left}} was due on {{date}}, {{days}} days ago.' }),
      overdue_one: t('periodInvoices.email.overdue', { left: ph('left'), date: ph('date'), days: 1, count: 1, defaultValue: '{{left}} was due on {{date}}, 1 day ago.' }),
      paid: t('periodInvoices.email.paid', 'It is paid. Thank you.'),
      bank: t('periodInvoices.email.bank', { bank: ph('bank'), iban: ph('iban'), number: ph('number'), defaultValue: 'Pay by bank transfer to {{bank}}, IBAN {{iban}}, with the reference {{number}}.' }),
      attached: t('periodInvoices.email.attached', 'The invoice is attached as a PDF.'),
    },
  };
}

/** Downloads a period invoice's PDF; false when it failed */
export async function downloadPeriodInvoicePdf(id, lang) {
  const token = localStorage.getItem('crm_token');
  const res = await fetch(`${API_URL}/invoices/period/${id}/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ labels: periodInvoiceWords(lang), lang: pdfLang(lang) }),
  });
  if (!res.ok || !(res.headers.get('content-type') || '').includes('application/pdf')) return false;
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'invoice.pdf';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/** Send (or Remind) by email with the PDF: { success, data: { email } } or the server's error */
export function sendPeriodInvoice(id, { lang, email, remind = false }) {
  return api.post(`/invoices/period/${id}/send`, { labels: periodInvoiceWords(lang), lang: pdfLang(lang), email: email || undefined, remind });
}
