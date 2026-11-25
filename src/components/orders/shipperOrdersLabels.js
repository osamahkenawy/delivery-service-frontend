/*
 * The words for Orders › By shipper (Nov 21 2026) that leave the page: the PDF sheet's words and the line saying which
 * orders a file holds ("Delivered 1 Nov 2026 to 21 Nov 2026"), in a chosen language. The server draws the PDF with them
 * (lib/shipper-orders.js), so it needs no translations. Placeholders stay as {{name}} for the server to fill.
 * Nov 24 2026: the Net amount column, its total and its note (col.net, col.vat, total_net, net_note).
 */
import i18n from '../../i18n';
import { pdfLang } from '../reports/reportLabels';

const STATUS_EN = {
  pending: 'Pending', confirmed: 'Confirmed', assigned: 'Assigned', accepted: 'Accepted', pickup_assigned: 'Pickup assigned',
  picked_up: 'Picked up', in_transit: 'In transit', delivery_assigned: 'Delivery assigned', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered', completed: 'Delivered', failed: 'Failed', returned: 'Returned', cancelled: 'Cancelled',
};
const CARD_EN = { no_driver: 'No driver yet', with_driver: 'With drivers', at_warehouse: 'At the warehouse', cash: 'Cash to collect' };

/** A day as people read it: "21 Nov 2026", day first in English too, Western digits in every language */
export function dayText(day, lang) {
  const l = String(lang || 'en').slice(0, 2);
  try {
    return new Intl.DateTimeFormat(`${l === 'en' ? 'en-GB' : l}-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${day}T12:00:00Z`));
  } catch { return day; }
}

/** The cash word for a tab: to collect on open orders, collected on Completed, not collected on Incomplete */
export function cashWordOf(tr, tab) {
  return {
    completed: tr('ordersPage.sum_cash_collected', 'Cash collected'),
    incomplete: tr('ordersPage.sum_cash_not_collected', 'Cash not collected'),
    history: tr('rpt.payment.cod', 'Cash on delivery'),
  }[tab] || tr('ordersPage.n_cash', 'Cash to collect');
}

/**
 * Which orders: the tab, its days and the number card. period: { from, to } or { all: true } (the server's, for dated tabs); today:
 * the company's day.
 */
export function scopeText(tr, lang, { tab, card, period, today }) {
  // A search without days picked looks at every day (Nov 24 2026)
  const days = period?.all ? tr('ordersPage.all_days', 'All days') : period?.from && period?.to
    ? (period.from === period.to ? dayText(period.from, lang)
      : tr('sendStatements.period_text', { from: dayText(period.from, lang), to: dayText(period.to, lang), defaultValue: '{{from}} to {{to}}' }))
    : '';
  const base = {
    current: tr('byShipper.scope.current', { day: dayText(today, lang), defaultValue: 'Open orders on {{day}}' }),
    scheduled: tr('byShipper.scope.scheduled', 'Orders planned for later days'),
    completed: tr('byShipper.scope.completed', { period: days, defaultValue: 'Delivered {{period}}' }),
    incomplete: tr('byShipper.scope.incomplete', { period: days, defaultValue: 'Failed, returned or cancelled {{period}}' }),
    history: tr('byShipper.scope.history', { period: days, defaultValue: 'Orders placed {{period}}' }),
  }[tab] || '';
  const cardWord = tab === 'current' && card ? tr(`ordersPage.n_${card}`, CARD_EN[card] || card) : '';
  return [base, cardWord].filter(Boolean).join(' · ');
}

/** Everything the PDF needs in `lang`, with the scope line for these orders */
export function shipperPdfLabels(lang, scope) {
  const l = pdfLang(lang);
  const tr = i18n.getFixedT(l);
  const ph = (n) => `{{${n}}}`;
  return {
    title: tr('ordersPage.title', 'Orders'),
    scope: scopeText(tr, l, scope),
    shipper_mobile: tr('byShipper.pdf.shipper_mobile', 'Shipper mobile'),
    order_1: tr('byShipper.pdf.order_1', '1 order'),
    orders_n: tr('byShipper.pdf.orders_n', { n: ph('n'), defaultValue: '{{n}} orders' }),
    delivered_n: tr('drivers.profile.pdf.delivered_n', { n: ph('n'), defaultValue: '{{n}} delivered' }),
    problems_n: tr('byShipper.pdf.problems_n', { n: ph('n'), defaultValue: '{{n}} failed, returned or cancelled' }),
    open_n: tr('byShipper.pdf.open_n', { n: ph('n'), defaultValue: '{{n}} still open' }),
    cash_n: tr('drivers.profile.pdf.cash_n', { amount: ph('amount'), defaultValue: '{{amount}} cash' }),
    total_cash: cashWordOf(tr, scope?.tab),
    total_fees: tr('byShipper.pdf.total_fees', 'Delivery fees'),
    vat: tr('orderDetail.fin.vat', 'VAT'),
    // the net amount (Nov 24 2026): the statement's own word, and what it means under the tables
    total_net: tr('merchantStatement.col.net', 'Net amount'),
    net_note: tr('byShipper.pdf.net_note', 'Net amount is the cash to collect less the delivery fee and its VAT. A failed, returned or cancelled order shows only what it is charged.'),
    empty: tr('byShipper.pdf.empty', 'No orders for this shipper here.'),
    page: tr('runSheet.pdf.page', { n: ph('n'), total: ph('total'), defaultValue: 'Page {{n}} of {{total}}' }),
    no_shipper: tr('orders.sheet.our_company', 'Our company (no shipper)'),
    zip_name: tr('byShipper.zip_name', 'Orders by shipper'),
    zip_name_status: tr('byStatus.zip_name', 'Orders by status'),
    status: Object.fromEntries(Object.entries(STATUS_EN).map(([k, v]) => [k, tr(`orders.status.${k}`, { defaultValue: v })])),
    col: {
      time: tr('drivers.profile.pdf.c_time', 'Time'), order: tr('drivers.profile.c_order', 'Order'),
      status: tr('drivers.profile.c_status', 'Status'), customer: tr('drivers.profile.c_customer', 'Customer'),
      mobile: tr('runSheet.pdf.col.mobile', 'Mobile'), area: tr('runSheet.pdf.col.area', 'Area'),
      driver: tr('ordersPage.c_driver', 'Driver'), packages: tr('runSheet.pdf.col.packages', 'Packages'),
      collect: tr('runSheet.pdf.col.collect', 'To collect'), fee: tr('drivers.profile.pdf.c_fee', 'Delivery fee'),
      vat: tr('orderDetail.fin.vat', 'VAT'), net: tr('merchantStatement.col.net', 'Net amount'),
      remarks: tr('runSheet.pdf.col.remarks', 'Remarks'), address: tr('runSheet.pdf.col.address', 'Address'),
      reference: tr('runSheet.pdf.col.reference', 'Ref'), shipper: tr('byShipper.c_shipper', 'Shipper'),
    },
  };
}
