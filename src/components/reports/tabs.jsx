/*
 * The report tabs, laid out as on the Figma "Reports" page. `d` is the GET /reports/v2/:tab reply.
 */
import { Users, Package, CircleCheck, Clock, Activity, Store, Banknote, Wallet, MapPin } from 'lucide-react';
import {
  KpiRow, deliveryKpis, financeKpis, OrdersChartCard, HighlightsCard, OutcomesCard, ReasonsCard, HeatmapCard,
  MerchantsCard, DriversCard, LeaderboardCard, ZonesCard, ProjectionCard, OrderTypesCard, DeliveryTimeCard,
  SpeedByZoneCard, FollowUpsCard, RevenueChartCard, StatementCard, CodCard, PaymentMethodsCard, ChecksCard,
  MerchantFinanceCard, RevenueByZoneCard,
} from './Sections';
import { fmtNumber, fmtMoneyShort, fmtPct, fmtDuration, deltaChip } from './format';

export function OverviewTab({ d, ctx }) {
  return (
    <>
      <KpiRow items={deliveryKpis(d.kpis, ctx)} />
      <div className="rp-row rp-row-8-4">
        <OrdersChartCard series={d.series} meta={d.meta} ctx={ctx} />
        <HighlightsCard items={d.highlights} meta={d.meta} ctx={ctx} empty={d.kpis.cur.orders === 0} />
      </div>
      <div className="rp-row rp-row-3">
        <OutcomesCard kpis={d.kpis} ctx={ctx} />
        <ReasonsCard reasons={d.reasons} kpis={d.kpis} ctx={ctx} />
        <HeatmapCard heatmap={d.heatmap} ctx={ctx} />
      </div>
      <div className="rp-row rp-row-2">
        <MerchantsCard merchants={d.merchants} ctx={ctx} compact />
        <DriversCard drivers={d.drivers} ctx={ctx} />
      </div>
      <div className="rp-row rp-row-8-4">
        <ZonesCard zones={d.zones} ctx={ctx} compact />
        <ProjectionCard projection={d.projection} ctx={ctx} />
      </div>
    </>
  );
}

export function DeliveriesTab({ d, ctx }) {
  return (
    <>
      <KpiRow items={deliveryKpis(d.kpis, ctx)} />
      <OrdersChartCard series={d.series} meta={d.meta} ctx={ctx} />
      <div className="rp-row rp-row-3">
        <OutcomesCard kpis={d.kpis} ctx={ctx} />
        <ReasonsCard reasons={d.reasons} kpis={d.kpis} ctx={ctx} limit={8} />
        <HeatmapCard heatmap={d.heatmap} ctx={ctx} />
      </div>
      <div className="rp-row rp-row-2">
        <DeliveryTimeCard time={d.delivery_time} ctx={ctx} />
        <OrderTypesCard types={d.order_types} ctx={ctx} />
      </div>
    </>
  );
}

export function DriversTab({ d, ctx }) {
  const { t } = ctx;
  const c = d.kpis.cur; const p = d.kpis.prev;
  const per = (k) => (k && k.drivers ? Math.round(k.delivered / k.drivers) : null);
  const items = [
    { label: t('rpt.kpi.active_drivers', 'Active drivers'), Icon: Users, value: fmtNumber(c.drivers), chip: { tone: 'neutral', text: t('rpt.kpi.of_team', 'of {{count}}', { count: d.team }) }, caption: t('rpt.kpi.worked', 'worked this period') },
    { label: t('rpt.kpi.per_driver', 'Per driver'), Icon: Package, value: per(c) == null ? '—' : fmtNumber(per(c)), muted: per(c) == null, chip: deltaChip(per(c), per(p), 'pct', t), caption: t('rpt.kpi.deliveries_each', 'deliveries each') },
    { label: t('rpt.kpi.success', 'Success rate'), Icon: CircleCheck, value: fmtPct(c.success_rate), muted: c.success_rate == null, chip: deltaChip(c.success_rate, p?.success_rate, 'pts', t), caption: ctx.compare ? t('rpt.kpi.vs_last', 'vs last period') : t('rpt.kpi.of_finished', 'of finished orders') },
    { label: t('rpt.kpi.on_time', 'On time'), Icon: Clock, value: fmtPct(c.on_time_rate), muted: c.on_time_rate == null, chip: deltaChip(c.on_time_rate, p?.on_time_rate, 'pts', t), caption: t('rpt.kpi.of_deliveries', 'of deliveries') },
    { label: t('rpt.kpi.avg_delivery', 'Avg delivery'), Icon: Activity, value: fmtDuration(c.avg_delivery_min), muted: c.avg_delivery_min == null, chip: deltaChip(c.avg_delivery_min, p?.avg_delivery_min, 'min', t), caption: t('rpt.kpi.per_order', 'per order') },
  ];
  return (
    <>
      <KpiRow items={items} />
      <LeaderboardCard board={d.leaderboard} ctx={ctx} />
      <div className="rp-row rp-row-3">
        <DeliveryTimeCard time={d.delivery_time} ctx={ctx} />
        <SpeedByZoneCard zones={d.speed_by_zone} ctx={ctx} />
        <FollowUpsCard items={d.follow_ups} ctx={ctx} />
      </div>
    </>
  );
}

export function MerchantsTab({ d, ctx }) {
  const { t, currency } = ctx;
  const c = d.kpis.cur; const p = d.kpis.prev;
  const per = (k) => (k && k.merchants ? Math.round(k.orders / k.merchants) : null);
  const items = [
    { label: t('rpt.kpi.merchants', 'Merchants'), Icon: Store, value: fmtNumber(c.merchants), chip: deltaChip(c.merchants, p?.merchants, 'pct', t), caption: t('rpt.kpi.with_orders', 'with orders') },
    { label: t('rpt.kpi.per_merchant', 'Per merchant'), Icon: Package, value: per(c) == null ? '—' : fmtNumber(per(c)), muted: per(c) == null, chip: deltaChip(per(c), per(p), 'pct', t), caption: t('rpt.kpi.orders_each', 'orders each') },
    { label: t('rpt.kpi.success', 'Success rate'), Icon: CircleCheck, value: fmtPct(c.success_rate), muted: c.success_rate == null, chip: deltaChip(c.success_rate, p?.success_rate, 'pts', t), caption: t('rpt.kpi.of_finished', 'of finished orders') },
    { label: t('rpt.kpi.revenue', 'Revenue'), Icon: Banknote, value: fmtMoneyShort(c.revenue, currency), chip: deltaChip(c.revenue, p?.revenue, 'pct', t), caption: t('rpt.kpi.delivery_fees', 'delivery fees') },
    { label: t('rpt.kpi.cod_due', 'COD due'), Icon: Wallet, value: fmtMoneyShort(c.cod.with_drivers, currency), chip: { tone: c.cod.with_drivers ? 'warning' : 'neutral', text: t('rpt.kpi.n_orders', '{{count}} orders', { count: c.cod.with_drivers_count, n: fmtNumber(c.cod.with_drivers_count) }) }, caption: t('rpt.kpi.not_settled', 'not settled yet') },
  ];
  return (
    <>
      <KpiRow items={items} />
      <MerchantsCard merchants={d.merchants} ctx={ctx} />
    </>
  );
}

export function ZonesTab({ d, ctx }) {
  const { t } = ctx;
  const first = { label: t('rpt.kpi.zones', 'Zones served'), Icon: MapPin, value: fmtNumber(d.zones.rows.filter(z => z.id != null).length), chip: deltaChip(d.kpis.cur.zones, d.kpis.prev?.zones, 'pct', t), caption: t('rpt.kpi.with_orders', 'with orders') };
  const items = deliveryKpis(d.kpis, ctx);
  items[0] = first;
  return (
    <>
      <KpiRow items={items} />
      <ZonesCard zones={d.zones} ctx={ctx} />
    </>
  );
}

export function FinanceTab({ d, ctx, onExportCsv }) {
  return (
    <>
      <KpiRow items={financeKpis(d, ctx)} />
      <div className="rp-row rp-row-8-4">
        <RevenueChartCard series={d.series} meta={d.meta} ctx={ctx} />
        <StatementCard statement={d.statement} meta={d.meta} ctx={ctx} onExport={onExportCsv} />
      </div>
      <div className="rp-row rp-row-8-4">
        <CodCard cod={d.cod} ctx={ctx} />
        <div className="rp-col">
          <PaymentMethodsCard methods={d.payment_methods} ctx={ctx} />
          <ChecksCard checks={d.checks} ctx={ctx} />
        </div>
      </div>
      <div className="rp-row rp-row-8-4">
        <MerchantFinanceCard merchants={d.merchants} ctx={ctx} />
        <RevenueByZoneCard zones={d.revenue_by_zone} ctx={ctx} />
      </div>
    </>
  );
}

export const TAB_VIEWS = {
  overview: OverviewTab, deliveries: DeliveriesTab, drivers: DriversTab, merchants: MerchantsTab, zones: ZonesTab, finance: FinanceTab,
};
