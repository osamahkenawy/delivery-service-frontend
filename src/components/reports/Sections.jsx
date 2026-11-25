/*
 * Report sections shared by the tabs (Figma "Reports" page). Each takes the slice of the
 * GET /reports/v2/:tab reply it shows plus `ctx` = { t, lang, currency, compare, linkTo }.
 */
import { useState } from 'react';
import {
  Package, CircleCheck, Clock, Activity, Banknote, TrendingUp, TrendingDown, TriangleAlert,
  Users, Wallet, FileText, Zap, ChartColumn, MapPin, Store,
} from 'lucide-react';
import { StatTile, Chip, Avatar, EmptyInline } from '../home/HomeKit';
import NumberCard, { NumberCards } from '../ui/NumberCard';
import ReportChart, { Heatmap } from './ReportChart';
import {
  ReportCard, InsightRow, RankList, ReportTable, NameCell, ShareBreakdown, StatementRow, Meter, ICON,
} from './ReportKit';
import {
  fmtNumber, fmtMoney, fmtMoneyShort, fmtDuration, fmtPct, fmtAxisMoney, deltaChip, weekdayName,
  reasonLabel, initialsOf, shortName, ltr,
} from './format';

const C = {
  navy: 'var(--ad-chart-1)', coral: 'var(--ad-chart-2)', sky: 'var(--ad-chart-3)', amber: 'var(--ad-chart-4)',
  violet: 'var(--ad-chart-5)', light: 'var(--ad-navy-200)', slate: 'var(--ad-slate-300)',
};
const TONE_ICON = { success: TrendingUp, warning: TriangleAlert, danger: TriangleAlert, info: Clock, brand: Users };

/* ── KPI rows ─────────────────────────────────────────────────────────── */
// The number cards' 3D icon for each line icon the KPI lists name (docs/number-cards-2026-11)
const KPI_ICON = new Map([
  [Package, 'parcel'], [CircleCheck, 'check'], [Clock, 'stopwatch'], [Activity, 'hourglass'], [Banknote, 'coins'],
  [TrendingUp, 'chart'], [TriangleAlert, 'warning'], [Users, 'rider'], [Wallet, 'wallet'], [MapPin, 'map-pin'], [Store, 'store'],
]);
export function KpiRow({ items }) {
  return (
    <NumberCards className="rp-kpis">
      {items.map(({ label, Icon, value, muted, chip, caption, title }) => (
        <NumberCard key={label} label={label} value={value} muted={muted} chip={chip} sub={caption} title={title} icon={KPI_ICON.get(Icon)} />
      ))}
    </NumberCards>
  );
}

const vsCaption = (ctx, alt) => (ctx.compare ? ctx.t('rpt.kpi.vs_last', 'vs last period') : alt);

/** Orders · Delivered · On time · Avg delivery · Revenue (Overview, Deliveries, Zones) */
export function deliveryKpis(kpis, ctx, { first } = {}) {
  const { t, currency } = ctx;
  const c = kpis.cur; const p = kpis.prev;
  return [
    first || { label: t('rpt.kpi.orders', 'Orders'), Icon: Package, value: fmtNumber(c.orders), chip: deltaChip(c.orders, p?.orders, 'pct', t), caption: vsCaption(ctx, t('rpt.kpi.created', 'created in the period')) },
    { label: t('rpt.kpi.delivered', 'Delivered'), Icon: CircleCheck, value: fmtNumber(c.delivered), chip: c.success_rate == null ? null : { tone: 'success', text: fmtPct(c.success_rate) }, caption: t('rpt.kpi.success_rate', 'success rate') },
    { label: t('rpt.kpi.on_time', 'On time'), Icon: Clock, value: fmtPct(c.on_time_rate), muted: c.on_time_rate == null, chip: deltaChip(c.on_time_rate, p?.on_time_rate, 'pts', t), caption: t('rpt.kpi.of_deliveries', 'of deliveries') },
    { label: t('rpt.kpi.avg_delivery', 'Avg delivery'), Icon: Activity, value: fmtDuration(c.avg_delivery_min), muted: c.avg_delivery_min == null, chip: deltaChip(c.avg_delivery_min, p?.avg_delivery_min, 'min', t), caption: t('rpt.kpi.pickup_to_drop', 'pickup to drop off') },
    { label: t('rpt.kpi.revenue', 'Revenue'), Icon: Banknote, value: fmtMoneyShort(c.revenue, currency), chip: deltaChip(c.revenue, p?.revenue, 'pct', t), caption: t('rpt.kpi.delivery_fees', 'delivery fees') },
  ];
}

/* ── Orders over time ─────────────────────────────────────────────────── */
export function OrdersChartCard({ series, meta, ctx }) {
  const { t } = ctx;
  const [weekly, setWeekly] = useState(series.length > 92);
  const forceWeekly = series.length > 92;
  const parts = [
    { key: 'delivered', label: t('rpt.chart.delivered', 'Delivered'), color: C.navy },
    { key: 'failed', label: t('rpt.chart.failed', 'Failed or returned'), color: C.coral },
    { key: 'other', label: t('rpt.chart.other', 'Cancelled or still open'), color: C.light },
  ];
  const total = series.reduce((s, d) => s + d.total, 0);
  return (
    <ReportCard id="rp-orders" title={t('rpt.chart.title', 'Orders over time')}
      subtitle={ctx.compare ? t('rpt.chart.sub_compare', 'Each day split by outcome, with the previous period for comparison') : t('rpt.chart.sub', 'Each day split by outcome')}
      control={<GrainSwitch weekly={weekly || forceWeekly} disabled={forceWeekly} onChange={setWeekly} ctx={ctx} />}>
      <div className="rp-chart-body">
        <Legend parts={parts} prev={ctx.compare && meta.compare !== 'none' ? t('rpt.chart.prev', 'Previous period') : null} />
        {total === 0 ? (
          <EmptyInline Icon={ChartColumn} title={t('rpt.empty.orders_title', 'No orders in this period')} hint={t('rpt.empty.orders_hint', 'Try a longer period, or clear the filters.')} />
        ) : (
          <ReportChart days={series} parts={parts} prevKey="prev_total" prevLabel={t('rpt.chart.prev', 'Previous period')}
            weekly={weekly || forceWeekly} todayLast={meta.to >= meta.generated_at - 1000 * 60 * 60 * 24 && meta.range !== 'custom'}
            valueFmt={fmtNumber} axisFmt={fmtNumber} caption={t('rpt.chart.title', 'Orders over time')} />
        )}
      </div>
    </ReportCard>
  );
}

export function GrainSwitch({ weekly, onChange, disabled, ctx }) {
  const { t } = ctx;
  return (
    <div className="hm-segmented rp-segmented-sm" role="group" aria-label={t('rpt.chart.grain', 'Group by')}>
      <button type="button" className={`hm-segment${!weekly ? ' is-active' : ''}`} aria-pressed={!weekly} disabled={disabled} onClick={() => onChange(false)}>{t('rpt.chart.daily', 'Daily')}</button>
      <button type="button" className={`hm-segment${weekly ? ' is-active' : ''}`} aria-pressed={weekly} onClick={() => onChange(true)}>{t('rpt.chart.weekly', 'Weekly')}</button>
    </div>
  );
}

export function Legend({ parts, prev }) {
  return (
    <div className="hm-legend rp-legend">
      {parts.map(p => <span key={p.key}><i className="hm-legend-dot" style={{ background: p.color }} />{p.label}</span>)}
      {prev && <span><i className="rp-legend-dash" aria-hidden="true" />{prev}</span>}
    </div>
  );
}

/* ── Highlights / follow ups / checks: rule ids worded here ───────────── */
function insightText(h, ctx) {
  const { t, currency, lang } = ctx;
  const p = h.params || {};
  const money = (v) => fmtMoney(v, currency);
  switch (h.id) {
    case 'cod_unsettled': return [
      t('rpt.hl.cod_unsettled.title', '{{amount}} cash not settled', { amount: money(p.amount) }),
      t('rpt.hl.cod_unsettled.body', '{{orders}} delivered cash orders are still with {{drivers}} drivers. The oldest is {{days}} days old.', { orders: fmtNumber(p.orders), drivers: fmtNumber(p.drivers), days: fmtNumber(p.oldest_days ?? 0), count: p.drivers })];
    case 'failure_rate_high':
    case 'failure_rate': return [
      t('rpt.hl.failure_rate.title', '{{pct}} of deliveries failed', { pct: fmtPct(p.pct) }),
      t('rpt.hl.failure_rate.body', '{{failed}} orders failed or came back this period.', { failed: fmtNumber(p.failed) })];
    case 'zone_failures_up': return [
      t('rpt.hl.zone_failures_up.title', 'More failures in {{zone}}', { zone: p.zone }),
      p.reason
        ? t('rpt.hl.zone_failures_up.body_reason', '{{failed}} failed deliveries, up from {{prev}}. Most often: {{reason}}.', { failed: fmtNumber(p.failed), prev: fmtNumber(p.prev), reason: reasonLabel(p.reason, t).toLowerCase() })
        : t('rpt.hl.zone_failures_up.body', '{{failed}} failed deliveries, up from {{prev}}.', { failed: fmtNumber(p.failed), prev: fmtNumber(p.prev) })];
    case 'orders_up': return [
      t('rpt.hl.orders_up.title', 'Orders up {{pct}}', { pct: fmtPct(Math.abs(p.pct)) }),
      t('rpt.hl.orders_vs.body', '{{orders}} orders against {{prev}} in the previous period.', { orders: fmtNumber(p.orders), prev: fmtNumber(p.prev) })];
    case 'orders_down': return [
      t('rpt.hl.orders_down.title', 'Orders down {{pct}}', { pct: fmtPct(Math.abs(p.pct)) }),
      t('rpt.hl.orders_vs.body', '{{orders}} orders against {{prev}} in the previous period.', { orders: fmtNumber(p.orders), prev: fmtNumber(p.prev) })];
    case 'on_time_down': return [
      t('rpt.hl.on_time_down.title', 'On time fell to {{rate}}', { rate: fmtPct(p.rate) }),
      t('rpt.hl.on_time_down.body', 'It was {{prev}} in the previous period.', { prev: fmtPct(p.prev) })];
    case 'revenue_up': return [
      t('rpt.hl.revenue_up.title', 'Revenue up {{pct}}', { pct: fmtPct(Math.abs(p.pct)) }),
      t('rpt.hl.revenue_vs.body', '{{revenue}} against {{prev}} in the previous period.', { revenue: money(p.revenue), prev: money(p.prev) })];
    case 'revenue_down': return [
      t('rpt.hl.revenue_down.title', 'Revenue down {{pct}}', { pct: fmtPct(Math.abs(p.pct)) }),
      t('rpt.hl.revenue_vs.body', '{{revenue}} against {{prev}} in the previous period.', { revenue: money(p.revenue), prev: money(p.prev) })];
    case 'slow_weekday': return [
      t('rpt.hl.slow_weekday.title', '{{day}} is the slowest day', { day: weekdayName(p.weekday, lang) }),
      t('rpt.hl.slow_weekday.body', 'Deliveries took {{avg}} on average, against {{overall}} overall.', { avg: fmtDuration(p.avg_min), overall: fmtDuration(p.overall_min) })];
    case 'concentration': return [
      t('rpt.hl.concentration.title', '{{merchant}} brings {{pct}} of revenue', { merchant: p.merchant, pct: fmtPct(p.pct, 0) }),
      t('rpt.hl.concentration.body', 'Most of your revenue depends on one merchant.')];
    case 'wallet_mismatch': return [
      t('rpt.check.wallet.title', 'Wallet balance is off by {{diff}}', { diff: money(Math.abs(p.diff)) }),
      t('rpt.check.wallet.body', 'It shows {{actual}} but its transactions add up to {{expected}}.', { actual: money(p.actual), expected: money(p.expected) })];
    case 'invoice_mismatch': return [
      t('rpt.check.invoice.title', 'Invoice total differs from its order'),
      t('rpt.check.invoice.body', '{{invoice}} says {{invoice_total}}. Order {{order}} is {{order_total}}.', { invoice: ltr(p.invoice), invoice_total: money(p.invoice_total), order: ltr(p.order), order_total: money(p.order_total) })];
    case 'negative_payout': return [
      t('rpt.check.negative.title', 'Payout below zero on {{order}}', { order: ltr(p.order) }),
      t('rpt.check.negative.body', 'Fees and commission came to more than the delivery fee ({{amount}}).', { amount: money(p.amount) })];
    case 'driver_low_success': return [
      t('rpt.fu.low_success.title', '{{driver}} failed {{failed}} of {{finished}}', { driver: shortName(p.driver), failed: fmtNumber(p.failed), finished: fmtNumber(p.finished) }),
      t('rpt.fu.low_success.body', 'Success rate {{rate}}. Worth checking that calls are made before an order is marked failed.', { rate: fmtPct(p.rate) })];
    case 'driver_most_failures': return [
      t('rpt.fu.most_failures.title', '{{driver}} has the most failures', { driver: shortName(p.driver) }),
      p.zone
        ? t('rpt.fu.most_failures.body_zone', '{{failed}} failed or returned, most of them in {{zone}}.', { failed: fmtNumber(p.failed), zone: p.zone })
        : t('rpt.fu.most_failures.body', '{{failed}} failed or returned this period.', { failed: fmtNumber(p.failed) })];
    case 'driver_slow': return [
      t('rpt.fu.slow.title', '{{driver}} is slower than the team', { driver: shortName(p.driver) }),
      t('rpt.fu.slow.body', '{{avg}} per delivery, against {{overall}} for everyone.', { avg: fmtDuration(p.avg_min), overall: fmtDuration(p.overall_min) })];
    case 'drivers_idle': return [
      t('rpt.fu.idle.title', '{{count}} drivers had no orders', { count: p.count }),
      t('rpt.fu.idle.body', '{{names}} did not deliver in this period.', { names: (p.names || []).map(shortName).join(', ') })];
    default: return [h.id, ''];
  }
}

const iconFor = (h) => ({ cod_unsettled: Banknote, orders_down: TrendingDown, revenue_down: TrendingDown, slow_weekday: Clock, concentration: Store, wallet_mismatch: Wallet, invoice_mismatch: FileText, drivers_idle: Users, driver_slow: Clock }[h.id] || TONE_ICON[h.tone] || Zap);

export function InsightList({ items, ctx, empty }) {
  if (!items?.length) return empty;
  return (
    <ul className="rp-insights">
      {items.map((h, i) => { const [title, body] = insightText(h, ctx); return <InsightRow key={`${h.id}-${i}`} tone={h.tone} Icon={iconFor(h)} title={title} body={body} />; })}
    </ul>
  );
}

export function HighlightsCard({ items, ctx, meta, empty }) {
  const { t } = ctx;
  return (
    <ReportCard id="rp-highlights" title={t('rpt.hl.title', 'Highlights')} subtitle={t('rpt.hl.sub', 'Worth a look this period')}>
      <InsightList items={items} ctx={ctx} empty={
        <EmptyInline Icon={Zap} title={t('rpt.hl.none_title', 'Nothing to flag')}
          hint={empty ? t('rpt.hl.none_hint_empty', 'Highlights appear once there are orders to compare.')
            : meta.compare === 'none' ? t('rpt.hl.none_hint_compare', 'Turn on the comparison to see what changed against the previous period.') : t('rpt.hl.none_hint', 'Numbers moved within their usual range this period.')} />
      } />
    </ReportCard>
  );
}

/* ── Outcomes, reasons, busiest hours ─────────────────────────────────── */
export function OutcomesCard({ kpis, ctx }) {
  const { t } = ctx;
  const c = kpis.cur;
  const part = (key, label, value, color) => ({ key, label, value, color, share: fmtPct(c.orders ? (value / c.orders) * 100 : 0) });
  const parts = [
    part('delivered', t('rpt.outcome.delivered', 'Delivered'), c.delivered, C.navy),
    part('failed', t('rpt.outcome.failed', 'Failed'), c.failed, C.coral),
    part('returned', t('rpt.outcome.returned', 'Returned to merchant'), c.returned, C.amber),
    part('cancelled', t('rpt.outcome.cancelled', 'Cancelled'), c.cancelled, C.slate),
    part('open', t('rpt.outcome.open', 'Still in progress'), c.in_progress, C.sky),
  ];
  return (
    <ReportCard id="rp-outcomes" title={t('rpt.outcome.title', 'Delivery outcomes')} subtitle={t('rpt.outcome.sub', '{{count}} orders in the period', { count: c.orders, n: fmtNumber(c.orders) })}>
      <div className="rp-card-body">
        <ShareBreakdown parts={parts} total={c.orders} valueFmt={fmtNumber} />
        <p className="rp-note">{t('rpt.outcome.note', 'Success rate counts delivered orders out of all orders that finished.')}</p>
      </div>
    </ReportCard>
  );
}

export function ReasonsCard({ reasons, kpis, ctx, limit = 5 }) {
  const { t } = ctx;
  const failed = kpis.cur.failed + kpis.cur.returned;
  const top = reasons.slice(0, limit);
  const rest = failed - top.reduce((s, r) => s + r.count, 0);
  const rows = [...top.map(r => ({ key: r.reason, label: reasonLabel(r.reason, t), count: r.count })), ...(rest > 0 ? [{ key: '_rest', label: t('rpt.reason_other', 'Other reasons'), count: rest }] : [])];
  const max = Math.max(1, ...rows.map(r => r.count));
  return (
    <ReportCard id="rp-reasons" title={t('rpt.reasons.title', 'Why deliveries failed')} subtitle={t('rpt.reasons.sub', '{{count}} failed or returned orders', { count: failed, n: fmtNumber(failed) })}>
      {rows.length ? (
        <RankList rows={rows.map(r => ({ key: r.key, label: r.label, value: fmtNumber(r.count), unit: fmtPct(failed ? (r.count / failed) * 100 : 0, 0), pct: (r.count / max) * 100 }))} />
      ) : (
        kpis.cur.finished === 0
          ? <EmptyInline Icon={ChartColumn} title={t('rpt.empty.orders_title', 'No orders in this period')} />
          : <EmptyInline Icon={CircleCheck} title={t('rpt.reasons.none_title', 'No failed deliveries')} hint={t('rpt.reasons.none_hint', 'Every finished order in this period was delivered.')} />
      )}
    </ReportCard>
  );
}

export function HeatmapCard({ heatmap, ctx }) {
  const { t, lang } = ctx;
  const any = heatmap.cells.some(r => r.some(v => v > 0));
  return (
    <ReportCard id="rp-heat" title={t('rpt.heat.title', 'Busiest hours')} subtitle={t('rpt.heat.sub', 'Orders created, by weekday and hour')}>
      <div className="rp-card-body">
        {any ? <Heatmap cells={heatmap.cells} peak={heatmap.peak} lang={lang} /> : <EmptyInline Icon={Clock} title={t('rpt.empty.orders_title', 'No orders in this period')} />}
      </div>
    </ReportCard>
  );
}

/* ── Tables ───────────────────────────────────────────────────────────── */
const noMerchant = (t) => t('rpt.no_merchant', 'No merchant');
const noZone = (t) => t('rpt.no_zone', 'No zone');

export function MerchantsCard({ merchants, ctx, compact }) {
  const { t, currency } = ctx;
  const cols = [
    { key: 'name', label: t('rpt.col.merchant', 'Merchant'), sortable: !compact, render: r => <NameCell name={r.name || noMerchant(t)} muted={!r.name} sub={t('rpt.share_of_orders', '{{pct}} of orders', { pct: fmtPct(r.share) })} /> },
    { key: 'orders', label: t('rpt.col.orders', 'Orders'), align: 'end', width: 92, sortable: !compact, render: r => fmtNumber(r.orders) },
    { key: 'success_rate', label: t('rpt.col.success', 'Success'), align: 'end', width: 84, sortable: !compact, render: r => fmtPct(r.success_rate) },
    { key: 'revenue', label: t('rpt.col.revenue', 'Revenue'), align: 'end', width: 116, sortable: !compact, render: r => fmtMoney(r.revenue, currency, { short: true }) },
    { key: 'cod_due', label: t('rpt.col.cod_due', 'COD due'), align: 'end', width: 104, sortable: !compact, render: r => <span className={r.cod_due ? '' : 'rp-muted'}>{fmtMoney(r.cod_due, currency, { short: true })}</span> },
  ];
  if (!compact) cols.splice(3, 0, { key: 'delivered', label: t('rpt.col.delivered', 'Delivered'), align: 'end', width: 92, sortable: true, render: r => fmtNumber(r.delivered) });
  return (
    <ReportCard id="rp-merchants" title={compact ? t('rpt.merchants.top', 'Top merchants') : t('rpt.merchants.all', 'Merchants')}
      subtitle={compact ? t('rpt.merchants.by_orders', 'By orders in the period') : t('rpt.merchants.count', '{{count}} merchants with orders', { count: merchants.total, n: fmtNumber(merchants.total) })}
      action={compact ? { to: ctx.linkTo('merchants'), label: t('rpt.merchants.report', 'Merchants report') } : null}>
      {merchants.rows.length ? (
        <ReportTable columns={cols} rows={merchants.rows} caption={t('rpt.merchants.all', 'Merchants')} rowKey={(r, i) => r.id ?? `none-${i}`}
          footer={!compact && merchants.total > merchants.rows.length ? t('rpt.table.showing', 'Showing {{shown}} of {{total}}', { shown: merchants.rows.length, total: merchants.total }) : null} />
      ) : <EmptyInline Icon={Store} title={t('rpt.empty.orders_title', 'No orders in this period')} />}
    </ReportCard>
  );
}

const gradeChip = (g, t) => (g ? <Chip tone={g === 'excellent' ? 'success' : g === 'good' ? 'info' : 'warning'}>{t(`rpt.grade.${g}`, g === 'excellent' ? 'Excellent' : g === 'good' ? 'Good' : 'Needs support')}</Chip> : <span className="rp-muted">—</span>);
const driverCell = (r) => (
  <span className="hm-driver"><Avatar text={initialsOf(r.name)} size={28} /><NameCell name={shortName(r.name)} sub={r.zones?.join(', ')} /></span>
);

export function DriversCard({ drivers, ctx }) {
  const { t } = ctx;
  const cols = [
    { key: 'name', label: t('rpt.col.driver', 'Driver'), render: driverCell },
    { key: 'delivered', label: t('rpt.col.delivered', 'Delivered'), align: 'end', width: 92, render: r => fmtNumber(r.delivered) },
    { key: 'success_rate', label: t('rpt.col.success', 'Success'), align: 'end', width: 80, render: r => fmtPct(r.success_rate) },
    { key: 'on_time_rate', label: t('rpt.col.on_time', 'On time'), align: 'end', width: 80, render: r => fmtPct(r.on_time_rate) },
    { key: 'grade', label: t('rpt.col.grade', 'Grade'), width: 112, render: r => gradeChip(r.grade, t) },
  ];
  return (
    <ReportCard id="rp-drivers" title={t('rpt.drivers.top', 'Top drivers')} subtitle={t('rpt.drivers.by_delivered', 'By completed deliveries')}
      action={{ to: ctx.linkTo('drivers'), label: t('rpt.drivers.report', 'Drivers report') }}>
      {drivers.rows.length ? <ReportTable columns={cols} rows={drivers.rows} caption={t('rpt.drivers.top', 'Top drivers')} />
        : <EmptyInline Icon={Users} title={t('rpt.drivers.none', 'No driver deliveries in this period')} />}
    </ReportCard>
  );
}

export function LeaderboardCard({ board, ctx }) {
  const { t, currency } = ctx;
  const cols = [
    { key: 'rank', label: '#', width: 52, render: r => <span className="hm-rank">{r.rank}</span> },
    { key: 'name', label: t('rpt.col.driver', 'Driver'), sortable: true, render: driverCell },
    { key: 'delivered', label: t('rpt.col.delivered', 'Delivered'), align: 'end', width: 96, sortable: true, render: r => fmtNumber(r.delivered) },
    { key: 'failed', label: t('rpt.col.failed', 'Failed'), align: 'end', width: 80, sortable: true, render: r => fmtNumber(r.failed) },
    { key: 'success_rate', label: t('rpt.col.success', 'Success'), align: 'end', width: 88, sortable: true, render: r => <span className={r.success_rate != null && r.success_rate < 85 ? 'rp-warn' : ''}>{fmtPct(r.success_rate)}</span> },
    { key: 'on_time_rate', label: t('rpt.col.on_time', 'On time'), align: 'end', width: 88, sortable: true, render: r => fmtPct(r.on_time_rate) },
    { key: 'avg_delivery_min', label: t('rpt.col.avg_time', 'Avg time'), align: 'end', width: 88, sortable: true, render: r => fmtDuration(r.avg_delivery_min) },
    { key: 'cod_held', label: t('rpt.col.cod_held', 'COD held'), align: 'end', width: 112, sortable: true, render: r => <span className={r.cod_held ? '' : 'rp-muted'}>{fmtMoney(r.cod_held, currency, { short: true })}</span> },
    { key: 'earnings', label: t('rpt.col.earnings', 'Earnings'), align: 'end', width: 112, sortable: true, render: r => (r.earnings == null ? <span className="rp-muted">—</span> : fmtMoney(r.earnings, currency, { short: true })) },
    { key: 'grade', label: t('rpt.col.grade', 'Grade'), width: 124, render: r => gradeChip(r.grade, t) },
  ];
  const rows = board.rows.map((r, i) => ({ ...r, rank: i + 1 }));
  return (
    <ReportCard id="rp-leaderboard" title={t('rpt.drivers.board', 'Driver leaderboard')} subtitle={t('rpt.drivers.board_sub', '{{count}} drivers completed deliveries in this period', { count: board.total, n: fmtNumber(board.total) })}>
      {rows.length ? (
        <ReportTable columns={cols} rows={rows} caption={t('rpt.drivers.board', 'Driver leaderboard')}
          footer={t('rpt.drivers.grades_note', 'Grades follow success rate: Excellent from 85%, Good from 60%, Needs support below that.')} />
      ) : <EmptyInline Icon={Users} title={t('rpt.drivers.none', 'No driver deliveries in this period')} />}
    </ReportCard>
  );
}

function zonesFooter(zones, compact, t) {
  const parts = [];
  if (compact && zones.hidden_zones > 0) parts.push(t('rpt.zones.more', '{{count}} more zones with {{orders}} orders between them', { count: zones.hidden_zones, orders: fmtNumber(zones.hidden_orders) }));
  if (zones.no_zone_orders > 0) parts.push(t('rpt.zones.no_zone_orders', '{{n}} orders had no zone', { count: zones.no_zone_orders, n: fmtNumber(zones.no_zone_orders) }));
  return parts.length ? parts.join(' · ') : null;
}

export function ZonesCard({ zones, ctx, compact }) {
  const { t } = ctx;
  const max = Math.max(1, ...zones.rows.map(z => z.orders));
  const cols = [
    { key: 'name', label: t('rpt.col.zone', 'Zone'), sortable: !compact, render: r => <NameCell name={r.name || noZone(t)} muted={!r.name} sub={r.area} /> },
    { key: 'orders', label: t('rpt.col.orders', 'Orders'), align: 'end', width: 92, sortable: !compact, render: r => fmtNumber(r.orders) },
    { key: 'success_rate', label: t('rpt.col.success', 'Success'), align: 'end', width: 84, sortable: !compact, render: r => fmtPct(r.success_rate) },
    { key: 'avg_delivery_min', label: t('rpt.col.avg_time', 'Avg time'), align: 'end', width: 88, sortable: !compact, render: r => fmtDuration(r.avg_delivery_min) },
    { key: 'failed', label: t('rpt.col.failed', 'Failed'), align: 'end', width: 72, sortable: !compact, render: r => fmtNumber(r.failed) },
    { key: 'share', label: t('rpt.col.share', 'Share of orders'), width: 164, render: r => <span className="rp-share-cell"><Meter value={(r.orders / max) * 100} /><span>{fmtPct(r.share, 0)}</span></span> },
  ];
  if (!compact) cols.splice(4, 0, { key: 'on_time_rate', label: t('rpt.col.on_time', 'On time'), align: 'end', width: 84, sortable: true, render: r => fmtPct(r.on_time_rate) });
  return (
    <ReportCard id="rp-zones" title={t('rpt.zones.title', 'Zones')} subtitle={t('rpt.zones.sub', 'Volume, success and speed by delivery zone')}
      action={compact ? { to: ctx.linkTo('zones'), label: t('rpt.zones.report', 'Zones report') } : null}>
      {zones.rows.length ? (
        <ReportTable columns={cols} rows={zones.rows} caption={t('rpt.zones.title', 'Zones')} rowKey={(r, i) => r.id ?? `none-${i}`}
          footer={zonesFooter(zones, compact, t)} />
      ) : <EmptyInline Icon={MapPin} title={t('rpt.empty.orders_title', 'No orders in this period')} />}
    </ReportCard>
  );
}

/* ── Projection ───────────────────────────────────────────────────────── */
export function ProjectionCard({ projection, ctx }) {
  const { t, currency } = ctx;
  const p = projection;
  const max = p.enough ? Math.max(1, ...p.past, ...p.next) : 1;
  return (
    <ReportCard id="rp-projection" title={t('rpt.proj.title', 'Revenue projection')} subtitle={t('rpt.proj.sub', 'Next 30 days, based on the last 90')}>
      {p.enough ? (
        <div className="rp-card-body rp-proj">
          <div>
            <span className="hm-overline">{t('rpt.proj.expected', 'Expected revenue')}</span>
            <div className="rp-proj-value">
              <span className="rp-figure">{fmtMoney(p.total, currency, { short: true })}</span>
              {p.change_pct != null && <Chip tone="info">{t('rpt.proj.vs_last', '{{pct}} on last 30 days', { pct: ltr(`${p.change_pct >= 0 ? '+' : '−'}${Math.abs(p.change_pct).toFixed(1)}%`) })}</Chip>}
            </div>
          </div>
          <div className="rp-proj-chart" aria-hidden="true">
            {[...p.past.map(v => ['past', v]), ...p.next.map(v => ['next', v])].map(([k, v], i) => (
              <span key={i} className={`rp-proj-bar is-${k}`} style={{ height: `${Math.max(2, (v / max) * 100)}%` }} />
            ))}
            <i className="rp-proj-today" />
          </div>
          <div className="rp-proj-axis" aria-hidden="true"><span>{t('rpt.proj.last30', 'Last 30 days')}</span><span>{t('rpt.proj.next30', 'Next 30 days')}</span></div>
          <p className="rp-note">{t('rpt.proj.note', 'A straight line drawn through your daily revenue. It does not know about holidays or promotions.')}</p>
        </div>
      ) : (
        <EmptyInline Icon={TrendingUp} title={t('rpt.proj.need_title', 'Not enough history yet')} hint={t('rpt.proj.need_hint', 'The projection starts after 7 days with delivered orders. So far: {{count}}.', { count: p.days_with_orders || 0 })} />
      )}
    </ReportCard>
  );
}

/* ── Deliveries ───────────────────────────────────────────────────────── */
export function OrderTypesCard({ types, ctx }) {
  const { t } = ctx;
  const max = Math.max(1, ...types.map(x => x.orders));
  return (
    <ReportCard id="rp-types" title={t('rpt.types.title', 'Order types')} subtitle={t('rpt.types.sub', 'Volume and success for each type')}>
      {types.length ? (
        <RankList rows={types.map(x => ({ key: x.type, label: t(`rpt.order_type.${x.type}`, x.type), value: fmtNumber(x.orders), unit: t('rpt.types.success', '{{pct}} success', { pct: fmtPct(x.success_rate, 0) }), pct: (x.orders / max) * 100 }))} />
      ) : <EmptyInline Icon={Package} title={t('rpt.empty.orders_title', 'No orders in this period')} />}
    </ReportCard>
  );
}

export function DeliveryTimeCard({ time, ctx }) {
  const { t } = ctx;
  const labels = { under_30: t('rpt.time.under_30', 'Under 30m'), '30_60': t('rpt.time.30_60', '30 to 60m'), '60_120': t('rpt.time.60_120', '1 to 2h'), '120_240': t('rpt.time.120_240', '2 to 4h'), over_240: t('rpt.time.over_240', 'Over 4h') };
  const max = Math.max(1, ...time.buckets.map(b => b.count));
  return (
    <ReportCard id="rp-time" title={t('rpt.time.title', 'Delivery time')} subtitle={t('rpt.time.sub', 'Pickup to drop off, {{count}} delivered orders', { count: time.delivered, n: fmtNumber(time.delivered) })}>
      {time.delivered ? (
        <div className="rp-card-body">
          <p className="rp-headline"><span className="rp-figure">{fmtPct(time.within_hour, 0)}</span> {t('rpt.time.within_hour', 'delivered within an hour')}</p>
          <div className="rp-hist">
            {time.buckets.map((b, i) => (
              <div key={b.key} className="rp-hist-col">
                <span className="rp-hist-pct">{fmtPct(b.share, 0)}</span>
                <span className={`rp-hist-bar${i >= 3 ? ' is-slow' : ''}`} style={{ height: `${Math.max(3, (b.count / max) * 160)}px` }} />
                <span className="rp-hist-label">{labels[b.key]}</span>
                <span className="rp-hist-count">{fmtNumber(b.count)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : <EmptyInline Icon={Clock} title={t('rpt.time.none', 'No deliveries in this period')} />}
    </ReportCard>
  );
}

export function SpeedByZoneCard({ zones, ctx }) {
  const { t } = ctx;
  const max = Math.max(1, ...zones.map(z => z.avg_delivery_min || 0));
  return (
    <ReportCard id="rp-speed" title={t('rpt.speed.title', 'Speed by zone')} subtitle={t('rpt.speed.sub', 'Average time from pickup to drop off')}
      action={{ to: ctx.linkTo('zones'), label: t('rpt.zones.title', 'Zones') }}>
      {zones.length ? (
        <RankList rows={zones.map(z => ({ key: z.id, label: z.name, value: fmtDuration(z.avg_delivery_min), unit: t('rpt.speed.avg', 'average'), pct: (z.avg_delivery_min / max) * 100 }))} />
      ) : <EmptyInline Icon={MapPin} title={t('rpt.speed.none', 'Not enough deliveries per zone yet')} />}
    </ReportCard>
  );
}

export function FollowUpsCard({ items, ctx }) {
  const { t } = ctx;
  return (
    <ReportCard id="rp-followups" title={t('rpt.fu.title', 'Follow ups')} subtitle={t('rpt.fu.sub', 'Drivers worth a word')}>
      <InsightList items={items} ctx={ctx} empty={<EmptyInline Icon={CircleCheck} title={t('rpt.fu.none_title', 'Nothing to follow up')} hint={t('rpt.fu.none_hint', 'No driver stands out for failures, speed or missed shifts.')} />} />
    </ReportCard>
  );
}

/* ── Finance ──────────────────────────────────────────────────────────── */
export function financeKpis(d, ctx) {
  const { t, currency } = ctx;
  const c = d.kpis.cur; const p = d.kpis.prev;
  const share = d.earnings.cur && c.revenue ? (d.earnings.cur.amount / c.revenue) * 100 : null;
  const cod = c.cod;
  return [
    { label: t('rpt.kpi.revenue', 'Revenue'), Icon: Banknote, value: fmtMoneyShort(c.revenue, currency), chip: deltaChip(c.revenue, p?.revenue, 'pct', t), caption: t('rpt.kpi.after_discounts', 'after discounts') },
    { label: t('rpt.kpi.driver_earnings', 'Driver earnings'), Icon: Users, value: fmtMoneyShort(d.earnings.cur.amount, currency), chip: share == null ? null : { tone: 'neutral', text: fmtPct(share) }, caption: t('rpt.kpi.of_revenue', 'of revenue') },
    { label: t('rpt.kpi.margin', 'Margin'), Icon: TrendingUp, value: fmtMoneyShort(d.margin.cur, currency), chip: d.margin.cur_pct == null ? null : { tone: 'success', text: fmtPct(d.margin.cur_pct) }, caption: t('rpt.kpi.after_driver_pay', 'after driver pay') },
    { label: t('rpt.kpi.cod_collected', 'COD collected'), Icon: Wallet, value: fmtMoneyShort(cod.collected, currency), chip: { tone: 'neutral', text: fmtNumber(cod.collected_count) }, caption: t('rpt.kpi.orders_word', 'orders') },
    { label: t('rpt.kpi.cod_open', 'COD not settled'), Icon: TriangleAlert, value: <span className={cod.with_drivers ? 'rp-warn' : ''}>{fmtMoneyShort(cod.with_drivers, currency)}</span>, chip: { tone: cod.with_drivers ? 'warning' : 'neutral', text: t('rpt.kpi.n_orders', '{{count}} orders', { count: cod.with_drivers_count, n: fmtNumber(cod.with_drivers_count) }) }, caption: t('rpt.kpi.with_drivers', 'with {{count}} drivers', { count: cod.drivers }) },
  ];
}

export function RevenueChartCard({ series, meta, ctx }) {
  const { t, currency } = ctx;
  const [weekly, setWeekly] = useState(series.length > 92);
  const forceWeekly = series.length > 92;
  const rows = series.map(s => ({ ...s, kept: Math.max(0, s.revenue - s.driver_earnings), driver: Math.min(s.revenue, s.driver_earnings) }));
  const parts = [
    { key: 'kept', label: t('rpt.fin.kept', 'Kept after driver pay'), color: C.navy },
    { key: 'driver', label: t('rpt.fin.driver_earnings', 'Driver earnings'), color: C.light },
  ];
  const money = (v) => fmtMoney(v, currency, { short: true });
  return (
    <ReportCard id="rp-revenue" title={t('rpt.fin.chart_title', 'Revenue and driver pay')} subtitle={t('rpt.fin.chart_sub', 'Each day: what drivers earned and what you kept')}
      control={<GrainSwitch weekly={weekly || forceWeekly} disabled={forceWeekly} onChange={setWeekly} ctx={ctx} />}>
      <div className="rp-chart-body">
        <Legend parts={parts} prev={ctx.compare && meta.compare !== 'none' ? t('rpt.fin.prev_revenue', 'Revenue, previous period') : null} />
        {rows.some(r => r.revenue > 0) ? (
          <ReportChart days={rows} parts={parts} prevKey="prev_revenue" prevLabel={t('rpt.fin.prev_revenue', 'Revenue, previous period')}
            weekly={weekly || forceWeekly} todayLast={meta.range !== 'custom'} valueFmt={money} axisFmt={fmtAxisMoney} caption={t('rpt.fin.chart_title', 'Revenue and driver pay')} />
        ) : <EmptyInline Icon={Banknote} title={t('rpt.fin.no_revenue', 'No delivered orders in this period')} />}
      </div>
    </ReportCard>
  );
}

export function StatementCard({ statement, meta, ctx, onExport }) {
  const { t, currency } = ctx;
  const m = (v) => fmtMoney(v, currency, { short: true });
  return (
    <ReportCard id="rp-pl" title={t('rpt.fin.pl', 'Profit and loss')} subtitle={ctx.periodLabel}>
      <div className="rp-stmt-list">
        <StatementRow label={t('rpt.fin.fees', 'Delivery fees charged')} value={m(statement.fees)} />
        <StatementRow label={t('rpt.fin.less_discounts', 'Less discounts given')} value={m(statement.discounts)} />
        <StatementRow kind="subtotal" label={t('rpt.fin.revenue', 'Revenue')} value={m(statement.revenue)} />
        <StatementRow label={t('rpt.fin.less_drivers', 'Less driver earnings')} value={m(statement.driver_earnings)} />
        <StatementRow kind="total" label={t('rpt.fin.kept', 'Kept after driver pay')} value={m(statement.kept)} />
      </div>
      <div className="rp-card-body rp-stmt-extras">
        {statement.vat?.enabled && (
          <p className="rp-note">{t('rpt.fin.vat', 'VAT collected at {{rate}}%: {{amount}}. Kept apart from the figures above.', { rate: statement.vat.rate, amount: m(statement.vat.amount) })}</p>
        )}
        {onExport && (
          <button type="button" className="hm-btn hm-btn--secondary hm-btn--sm rp-self-start" onClick={onExport}>
            <FileText size={16} {...ICON} /><span>{t('rpt.fin.export_accountant', 'Export for accountant')}</span>
          </button>
        )}
      </div>
      {meta.filtered && <p className="rp-note rp-pad">{t('rpt.fin.filtered_note', 'Filters are on, so these figures cover part of the business.')}</p>}
    </ReportCard>
  );
}

export function CodCard({ cod, ctx }) {
  const { t, currency } = ctx;
  const m = (v) => fmtMoney(v, currency, { short: true });
  const stages = [
    { key: 'in', label: t('rpt.cod.collected', 'Collected from customers'), value: m(cod.collected), sub: t('rpt.kpi.n_orders', '{{count}} orders', { count: cod.collected_count, n: fmtNumber(cod.collected_count) }) },
    { key: 'office', label: t('rpt.cod.settled', 'Handed in to the office'), value: m(cod.settled), sub: t('rpt.kpi.n_orders', '{{count}} orders', { count: cod.settled_count, n: fmtNumber(cod.settled_count) }) },
    { key: 'drivers', label: t('rpt.cod.with_drivers', 'Still with drivers'), value: m(cod.with_drivers), sub: t('rpt.cod.orders_drivers', '{{orders}} orders, {{count}} drivers', { orders: fmtNumber(cod.with_drivers_count), count: cod.drivers }), warn: cod.with_drivers > 0 },
  ];
  const h = cod.holders;
  const cols = [
    { key: 'name', label: t('rpt.cod.holder', 'Driver holding cash'), render: r => <span className="hm-driver"><Avatar text={initialsOf(r.name)} size={28} /><NameCell name={shortName(r.name) || '—'} sub={t('rpt.kpi.n_orders', '{{count}} orders', { count: r.orders, n: fmtNumber(r.orders) })} /></span> },
    { key: 'amount', label: t('rpt.col.amount', 'Amount'), align: 'end', width: 120, render: r => m(r.amount) },
    { key: 'oldest_days', label: t('rpt.cod.oldest', 'Oldest'), width: 112, render: r => <Chip tone={r.oldest_days >= 3 ? 'warning' : 'neutral'}>{t('rpt.cod.days', '{{count}} days', { count: r.oldest_days })}</Chip> },
  ];
  return (
    <ReportCard id="rp-cod" title={t('rpt.cod.title', 'Cash on delivery')} subtitle={t('rpt.cod.sub', 'Cash drivers collected and how much reached the office')} action={{ to: '/cod', label: t('rpt.cod.open', 'Open COD') }}>
      <div className="rp-cod-flow">
        {stages.map((s, i) => (
          <div key={s.key} className="rp-cod-step-wrap">
            <div className={`rp-cod-step${s.warn ? ' is-warn' : ''}`}>
              <span className="hm-overline">{s.label}</span>
              <span className="rp-cod-value">{s.value}</span>
              <span className="hm-caption">{s.sub}</span>
            </div>
            {i < stages.length - 1 && <span className="rp-cod-arrow" aria-hidden="true">›</span>}
          </div>
        ))}
      </div>
      {h.rows.length > 0 && (
        <ReportTable columns={cols} rows={h.rows} caption={t('rpt.cod.holder', 'Driver holding cash')}
          footer={h.rest.drivers > 0 ? t('rpt.cod.rest', '{{count}} more drivers hold {{amount}} between them', { count: h.rest.drivers, amount: m(h.rest.amount) }) : null} />
      )}
    </ReportCard>
  );
}

export function PaymentMethodsCard({ methods, ctx }) {
  const { t } = ctx;
  const total = methods.reduce((s, m) => s + m.orders, 0);
  const colors = { cod: C.navy, prepaid: C.sky, credit: C.amber, wallet: C.violet, card: C.coral, payment_link: C.light, bank_transfer: C.slate };
  const parts = methods.map(m => ({ key: m.method, label: t(`rpt.payment.${m.method}`, m.method), value: m.orders, share: fmtPct(m.share), color: colors[m.method] || C.slate }));
  return (
    <ReportCard id="rp-payments" title={t('rpt.payment.title', 'Payment methods')} subtitle={t('rpt.payment.sub', 'Share of orders by how the customer pays')}>
      <div className="rp-card-body">
        {total ? <ShareBreakdown parts={parts} total={total} valueFmt={fmtNumber} /> : <EmptyInline Icon={Wallet} title={t('rpt.empty.orders_title', 'No orders in this period')} />}
      </div>
    </ReportCard>
  );
}

export function ChecksCard({ checks, ctx }) {
  const { t } = ctx;
  return (
    <ReportCard id="rp-checks" title={t('rpt.check.title', 'Things to check')} subtitle={t('rpt.check.sub', 'Checked each time this report loads')}>
      <InsightList items={checks} ctx={ctx} empty={<EmptyInline Icon={CircleCheck} title={t('rpt.check.none_title', 'Everything adds up')} hint={t('rpt.check.none_hint', 'Wallet, invoices and payouts match their orders.')} />} />
    </ReportCard>
  );
}

export function MerchantFinanceCard({ merchants, ctx }) {
  const { t, currency } = ctx;
  const m = (v) => fmtMoney(v, currency, { short: true });
  const cols = [
    { key: 'name', label: t('rpt.col.merchant', 'Merchant'), render: r => <NameCell name={r.name || noMerchant(t)} muted={!r.name} sub={t('rpt.kpi.n_orders', '{{count}} orders', { count: r.orders, n: fmtNumber(r.orders) })} /> },
    { key: 'fees', label: t('rpt.col.fees', 'Fees'), align: 'end', width: 112, render: r => m(r.fees) },
    { key: 'discounts', label: t('rpt.col.discounts', 'Discounts'), align: 'end', width: 104, render: r => m(r.discounts) },
    { key: 'cod_collected', label: t('rpt.col.cod_collected', 'COD collected'), align: 'end', width: 132, render: r => m(r.cod_collected) },
    { key: 'cod_due', label: t('rpt.col.cod_due', 'COD due'), align: 'end', width: 112, render: r => <span className={r.cod_due ? '' : 'rp-muted'}>{m(r.cod_due)}</span> },
  ];
  return (
    <ReportCard id="rp-merchant-fin" title={t('rpt.fin.by_merchant', 'Revenue by merchant')} subtitle={t('rpt.fin.by_merchant_sub', 'Fees, discounts and cash for each merchant')}
      action={{ to: ctx.linkTo('merchants'), label: t('rpt.merchants.report', 'Merchants report') }}>
      {merchants.rows.length ? <ReportTable columns={cols} rows={merchants.rows} rowKey={(r, i) => r.id ?? `none-${i}`} caption={t('rpt.fin.by_merchant', 'Revenue by merchant')} />
        : <EmptyInline Icon={Store} title={t('rpt.empty.orders_title', 'No orders in this period')} />}
    </ReportCard>
  );
}

export function RevenueByZoneCard({ zones, ctx }) {
  const { t, currency } = ctx;
  const max = Math.max(1, ...zones.map(z => z.revenue));
  return (
    <ReportCard id="rp-zone-rev" title={t('rpt.fin.by_zone', 'Revenue by zone')} subtitle={t('rpt.fin.by_zone_sub', 'Delivery fees earned in each zone')}
      action={{ to: ctx.linkTo('zones'), label: t('rpt.zones.title', 'Zones') }}>
      {zones.length ? (
        <RankList rows={zones.map(z => ({ key: z.id ?? 'none', label: z.name || noZone(t), value: fmtMoneyShort(z.revenue, currency), unit: fmtPct(z.share), pct: (z.revenue / max) * 100 }))} />
      ) : <EmptyInline Icon={MapPin} title={t('rpt.fin.no_revenue', 'No delivered orders in this period')} />}
    </ReportCard>
  );
}
