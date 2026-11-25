/**
 * Payout statement PDF (release 1.6b, COURIER-CLIENT-GAP C9): the words in the user's language for the server's PDF
 * (lib/merchant-payout-pdf.js) and the download. Hindi, Japanese and Chinese get English, as the other PDFs (no font).
 * Release 1.8f-f (R22): case credit lines and their summary row (kind.case, case_line, case_titles, sum.cases).
 * Nov 22 2026: a part payment (part_title, part_row, sum.ready_before, sum.left), the part payments a payout took
 * (kind.part_paid, sum.part_paid) and an undone payout (undone_title, undone_on, undone_note).
 * Nov 24 2026 (pay shippers by day): a day's statement says its day (for_day), its last column is the Net amount (col.net, the
 * shipper statement's word) and a day the shipper owes says so (sum.owes); downloadPayoutPdf takes that day.
 */
import i18n from '../../i18n';
import { pdfLang } from '../reports/reportLabels';
import { caseTitleLabels } from '../../lib/merchantCases';
import { nameOf } from '../../lib/downloadName';

const API_URL = import.meta.env.VITE_API_URL || '/api';
export const PAY_METHODS = ['bank_transfer', 'cash', 'other'];
export const methodLabel = (t, m) => (m ? t(`cod.merchants.method_${m}`, m.replace(/_/g, ' ')) : '');

export function payoutPdfLabels(lang) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  return {
    title: t('payouts.pdf.title', 'Payout statement'),
    draft_title: t('payouts.pdf.draft_title', 'Payout statement, not paid yet'),
    draft: t('payouts.pdf.draft', 'Draft'),
    // A part payment and an undone payout (Nov 22 2026)
    part_title: t('payouts.pdf.part_title', 'Part payment'),
    undone_title: t('payouts.pdf.undone_title', 'Payout statement, undone'),
    undone_on: t('payouts.pdf.undone_on', 'Undone {{date}}', { date: ph('date') }),
    undone_note: t('payouts.pdf.undone_note', 'Undone: nothing of this payout counts any more.'),
    part_row: t('payouts.pdf.part_row', 'Part of the balance, paid ahead'),
    merchant: t('payouts.pdf.merchant', 'Merchant'),
    address: t('payouts.pdf.address', 'Address'),
    orders_from: t('payouts.pdf.orders', 'Orders'),
    period: t('merchantStatement.pdf.period', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    for_day: t('payouts.pdf.for_day', 'Day'),
    paid_on: t('payouts.pdf.paid_on', 'Paid on'),
    paid_by: t('payouts.pdf.paid_by', 'Paid by'),
    made_by: t('payouts.pdf.made_by', 'Made by'),
    status: t('payouts.pdf.status', 'Status'),
    not_paid: t('payouts.not_paid', 'Not paid yet'),
    lines: t('payouts.lines', 'Every line'),
    col: {
      order: t('payouts.col.order', 'Order'), customer: t('payouts.col.customer', 'Customer'), area: t('payouts.col.area', 'Area'),
      collected: t('payouts.col.collected', 'Collected'), fee: t('payouts.col.fee', 'Fee'), due: t('payouts.col.due', 'To the merchant'),
      net: t('merchantStatement.col.net', 'Net amount'),
    },
    planned: t('merchantStatement.memo.planned', 'planned {{amount}}', { amount: ph('amount') }),
    kind: {
      fee: t('payouts.kind.fee', 'Delivery fee'), failed: t('payouts.kind.failed', 'Failed delivery charge'), return: t('payouts.kind.return', 'Return trip'),
      refund: t('payouts.kind.refund', 'Refund we paid a customer'), credit: t('payouts.kind.credit', 'Credit paid back'),
      previous: t('payouts.kind.previous', 'Balance from the previous system'),
      case: t('merchantCases.kind_case_credit', 'Case credit'),
      balance_pay: t('payouts.kind.balance_pay', 'Invoice paid from the balance'),
      part_paid: t('payouts.kind.part_paid', 'Part payment made before'),
    },
    case_line: t('merchantCases.case_line', 'Case {{number}}: {{title}}', { number: ph('number'), title: ph('title') }),
    case_titles: caseTitleLabels(t, ph),
    empty: t('payouts.empty_lines', 'Nothing to pay'),
    sum: {
      cod: t('payouts.sum.cod', 'Cash collected · {{count}} orders', { count: ph('count') }),
      fees: t('payouts.sum.fees', 'Delivery fees · {{count}}', { count: ph('count') }),
      failed: t('payouts.sum.failed', 'Failed delivery charges · {{count}}', { count: ph('count') }),
      returns: t('payouts.sum.returns', 'Return trips · {{count}}', { count: ph('count') }),
      refunds: t('payouts.sum.refunds', 'Refunds we paid customers · {{count}}', { count: ph('count') }),
      credits: t('payouts.kind.credit', 'Credit paid back'),
      previous: t('payouts.kind.previous', 'Balance from the previous system'),
      cases: t('merchantCases.sum_cases', 'Case credits · {{count}}', { count: ph('count') }),
      balance_pay: t('payouts.sum.balance_pay', 'Invoices paid from the balance · {{count}}', { count: ph('count') }),
      part_paid: t('payouts.sum.part_paid', 'Part payments made before · {{count}}', { count: ph('count') }),
      ready_before: t('payouts.sum.ready_before', 'Ready to pay before this payment'),
      left: t('payouts.sum.left', 'Still owed, paid at the next payout'),
      paid: t('payouts.sum.paid', 'Paid to the merchant'),
      to_pay: t('payouts.sum.to_pay', 'To pay now'),
      owes: t('payouts.sum.owes', 'The shipper owes, taken off their next day'),
      with_drivers: t('payouts.sum.with_drivers', 'Still with drivers, paid next time · {{count}} orders', { count: ph('count') }),
    },
    sign: {
      merchant: t('payouts.pdf.sign_merchant', 'Received by the merchant'),
      company: t('payouts.pdf.sign_company', 'Paid by'),
      name_date: t('payouts.pdf.sign_note', 'name, signature and date'),
    },
    footer: t('merchantStatement.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }),
    method: Object.fromEntries(PAY_METHODS.map(m => [m, t(`cod.merchants.method_${m}`, m)])),
  };
}

/** Downloads a payout statement PDF: a payout made (payoutId) or the next one of a merchant (clientId, a draft; day: that day's) */
export async function downloadPayoutPdf({ payoutId = null, clientId = null, lang, day = null }) {
  const path = payoutId ? `/cod/merchant-payouts/${payoutId}/pdf` : `/cod/merchants/${clientId}/preview/pdf`;
  const token = localStorage.getItem('crm_token');
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ labels: payoutPdfLabels(lang), lang: pdfLang(lang), ...(day && !payoutId ? { day } : {}) }),
  });
  if (!res.ok || !(res.headers.get('content-type') || '').includes('application/pdf')) return false;
  const name = nameOf(res, 'payout.pdf');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
