/*
 * The words the server needs for a report PDF and the scheduled report email, in the user's
 * language. Sent with each PDF export and saved with each schedule (lib/report-pdf.js reads them),
 * so the server needs no translations. Placeholders stay as {{name}} for the server to fill.
 * PDFs draw with Helvetica and Amiri, which cover Latin and Arabic script only, so Hindi,
 * Japanese and Chinese PDFs use English words.
 */
import i18n from '../../i18n';

const NO_PDF_FONT = ['hi', 'ja', 'zh'];
const REASONS = ['no_answer', 'wrong_address', 'refused', 'not_available', 'damaged', 'reschedule', 'incomplete_address', 'security_issue', 'other'];

export function pdfLang(lang) {
  const base = String(lang || 'en').slice(0, 2);
  return NO_PDF_FONT.includes(base) ? 'en' : base;
}

export function buildReportLabels(lang) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (name) => `{{${name}}}`;
  const pick = (keys, prefix, fallback = (k) => k) => Object.fromEntries(keys.map(k => [k, t(`${prefix}.${k}`, fallback(k))]));
  return {
    title: t('rpt.title', 'Reports'),
    tabs: pick(['overview', 'deliveries', 'drivers', 'merchants', 'zones', 'finance'], 'rpt.tabs', k => k.charAt(0).toUpperCase() + k.slice(1)),
    range_text: t('rpt.range_text', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    compared_with: t('rpt.compared_with', 'Compared with {{range}}', { range: ph('range') }),
    not_compared: t('rpt.not_compared', 'Not compared'),
    export: { filtered: t('rpt.export.filtered', 'with your filters') },
    pts: t('rpt.pdf.pts', 'pts'),
    delta: { faster: t('rpt.delta.faster', '{{value}} faster', { value: ph('value') }), slower: t('rpt.delta.slower', '{{value}} slower', { value: ph('value') }) },
    reason_unspecified: t('rpt.reason_unspecified', 'No reason given'),
    reasons: { ...Object.fromEntries(REASONS.map(k => [k, t(`failureReason.${k}`, k.replace(/_/g, ' '))])), title: t('rpt.reasons.title', 'Why deliveries failed'), none_title: t('rpt.reasons.none_title', 'No failed deliveries') },
    grade: { excellent: t('rpt.grade.excellent', 'Excellent'), good: t('rpt.grade.good', 'Good'), poor: t('rpt.grade.poor', 'Needs support') },
    kpi: {
      orders: t('rpt.kpi.orders', 'Orders'), delivered: t('rpt.kpi.delivered', 'Delivered'), success_rate: t('rpt.kpi.success_rate', 'success rate'),
      on_time: t('rpt.kpi.on_time', 'On time'), avg_delivery: t('rpt.kpi.avg_delivery', 'Avg delivery'), revenue: t('rpt.kpi.revenue', 'Revenue'),
      active_drivers: t('rpt.kpi.active_drivers', 'Active drivers'), of_team: t('rpt.kpi.of_team', 'of {{count}}', { count: ph('count') }),
      success: t('rpt.kpi.success', 'Success rate'), driver_earnings: t('rpt.kpi.driver_earnings', 'Driver earnings'), margin: t('rpt.kpi.margin', 'Margin'),
      cod_collected: t('rpt.kpi.cod_collected', 'COD collected'), cod_open: t('rpt.kpi.cod_open', 'COD not settled'),
    },
    col: {
      merchant: t('rpt.col.merchant', 'Merchant'), orders: t('rpt.col.orders', 'Orders'), success: t('rpt.col.success', 'Success'), revenue: t('rpt.col.revenue', 'Revenue'),
      cod_due: t('rpt.col.cod_due', 'COD due'), driver: t('rpt.col.driver', 'Driver'), delivered: t('rpt.col.delivered', 'Delivered'), failed: t('rpt.col.failed', 'Failed'),
      on_time: t('rpt.col.on_time', 'On time'), avg_time: t('rpt.col.avg_time', 'Avg time'), cod_held: t('rpt.col.cod_held', 'COD held'), earnings: t('rpt.col.earnings', 'Earnings'),
      grade: t('rpt.col.grade', 'Grade'), zone: t('rpt.col.zone', 'Zone'), share: t('rpt.col.share_short', 'Share'), reason: t('rpt.col.reason', 'Reason'),
      outcome: t('rpt.col.outcome', 'Outcome'), type: t('rpt.col.type', 'Type'), time: t('rpt.col.time', 'Time'), line: t('rpt.col.line', 'Line'),
      amount: t('rpt.col.amount', 'Amount'), stage: t('rpt.col.stage', 'Stage'), oldest: t('rpt.cod.oldest', 'Oldest'), fees: t('rpt.col.fees', 'Fees'),
      discounts: t('rpt.col.discounts', 'Discounts'), cod_collected: t('rpt.col.cod_collected', 'COD collected'), method: t('rpt.col.method', 'Method'),
    },
    no_merchant: t('rpt.no_merchant', 'No merchant'),
    no_zone: t('rpt.no_zone', 'No zone'),
    chart: { title: t('rpt.chart.title', 'Orders over time') },
    outcome: {
      title: t('rpt.outcome.title', 'Delivery outcomes'), delivered: t('rpt.outcome.delivered', 'Delivered'), failed: t('rpt.outcome.failed', 'Failed'),
      returned: t('rpt.outcome.returned', 'Returned to merchant'), cancelled: t('rpt.outcome.cancelled', 'Cancelled'), open: t('rpt.outcome.open', 'Still in progress'),
    },
    merchants: { top: t('rpt.merchants.top', 'Top merchants'), all: t('rpt.merchants.all', 'Merchants') },
    drivers: { top: t('rpt.drivers.top', 'Top drivers'), board: t('rpt.drivers.board', 'Driver leaderboard') },
    zones: { title: t('rpt.zones.title', 'Zones') },
    types: { title: t('rpt.types.title', 'Order types') },
    order_type: pick(['standard', 'express', 'same_day', 'scheduled', 'return'], 'rpt.order_type'),
    time: {
      title: t('rpt.time.title', 'Delivery time'), under_30: t('rpt.time.under_30', 'Under 30m'), '30_60': t('rpt.time.30_60', '30 to 60m'),
      '60_120': t('rpt.time.60_120', '1 to 2h'), '120_240': t('rpt.time.120_240', '2 to 4h'), over_240: t('rpt.time.over_240', 'Over 4h'),
    },
    fin: {
      chart_title: t('rpt.fin.chart_title', 'Revenue and driver pay'), pl: t('rpt.fin.pl', 'Profit and loss'), fees: t('rpt.fin.fees', 'Delivery fees charged'),
      less_discounts: t('rpt.fin.less_discounts', 'Less discounts given'), revenue: t('rpt.fin.revenue', 'Revenue'), less_drivers: t('rpt.fin.less_drivers', 'Less driver earnings'),
      kept: t('rpt.fin.kept', 'Kept after driver pay'), vat_line: t('rpt.fin.vat_line', 'VAT collected ({{rate}}%)', { rate: ph('rate') }), by_merchant: t('rpt.fin.by_merchant', 'Revenue by merchant'),
    },
    cod: {
      title: t('rpt.cod.title', 'Cash on delivery'), collected: t('rpt.cod.collected', 'Collected from customers'), settled: t('rpt.cod.settled', 'Handed in to the office'),
      with_drivers: t('rpt.cod.with_drivers', 'Still with drivers'), days: t('rpt.pdf.days', '{{count}} days', { count: ph('count') }),
    },
    payment: { title: t('rpt.payment.title', 'Payment methods'), ...pick(['cod', 'prepaid', 'credit', 'wallet'], 'rpt.payment') },
    pdf: { footer: t('rpt.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }) },
    email: {
      attached_pdf: t('rpt.email.attached_pdf', 'The full report is attached as a PDF.'),
      attached_csv: t('rpt.email.attached_csv', 'The orders are attached as a CSV file.'),
      attached_both: t('rpt.email.attached_both', 'The full report is attached as a PDF, with the orders as a CSV file.'),
      open: t('rpt.email.open', 'Open Reports'),
      test: t('rpt.email.test', 'Test'),
    },
  };
}
