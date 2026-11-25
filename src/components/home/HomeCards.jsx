/*
 * The Home page's strips and cards (Figma "Traseallo Admin Dashboard — Redesign",
 * Dashboard page: populated, empty/new tenant and loading states).
 */
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Package, CircleCheck, Truck, Clock, Users, ArrowRight, Plus, MapPin,
} from 'lucide-react';
import { BarChartIcon } from '../shell/icons';
import { setupStepsFor } from '../onboarding/SetupChecklist';
import OrdersChart from './OrdersChart';
import { Card, CardHeader, Chip, HomeButton, StatTile, EmptyInline, ProgressBar, Avatar, Sk } from './HomeKit';
import {
  fmtNumber, fmtMoney, fmtDuration, fmtPercentDelta, fmtClock, dayKeyIn, fmtDayMonth,
  shortName, initialsOf, STATUS_TONES, ltr, hasRtlText,
} from './format';

export const NEW_ORDER_PATH = '/orders?new=1';

/* ── Finish setting up ───────────────────────────────────────────────── */
export function SetupStrip({ setup, hasOrders, businessType = null }) {
  const { t } = useTranslation();
  const steps = setupStepsFor(businessType).map(s => ({ ...s, done: (setup[s.countKey] || 0) > 0 }));
  const done = steps.filter(s => s.done).length;
  const next = steps.find(s => !s.done) || steps[0];
  return (
    <section className="hm-setup" aria-labelledby="hm-setup-title">
      <div className="hm-setup-left">
        <h2 className="hm-setup-title" id="hm-setup-title">{t('home.setup.title', 'Finish setting up')}</h2>
        <p className="hm-setup-progress">{t('home.setup.progress', '{{done}} of {{total}} done', { done, total: steps.length })}</p>
      </div>
      <ol className="hm-setup-steps">
        {steps.map(s => {
          const name = t(`home.setup.steps.${s.key}`, s.key);
          return (
            <li key={s.key}>
              <Link to={s.to} className="hm-setup-step"
                aria-label={s.done ? t('home.setup.step_done', '{{step}}: done', { step: name }) : t('home.setup.step_todo', '{{step}}: to do', { step: name })}>
                {s.done
                  ? <Chip tone="success" dot>{name}</Chip>
                  : <Chip tone="neutral" outline>{name}</Chip>}
              </Link>
            </li>
          );
        })}
      </ol>
      <HomeButton to={next.to} size="sm" variant={hasOrders ? 'secondary' : 'primary'} TrailingIcon={ArrowRight} className="hm-setup-cta">
        {hasOrders ? t('home.setup.resume', 'Resume setup') : t('home.setup.start', 'Start setup')}
      </HomeButton>
    </section>
  );
}

/* ── KPI row ─────────────────────────────────────────────────────────── */
const RANGE_SUFFIX = { today: 'today', '7d': '7d', '30d': '30d' };

export function KpiRow({ data, range }) {
  const { t } = useTranslation();
  const k = data.kpis;
  const vsKey = range === 'today' ? 'vs_yesterday' : range === '7d' ? 'vs_prev_7d' : 'vs_prev_30d';
  const vs = t(`home.kpi.${vsKey}`, range === 'today' ? 'vs yesterday' : range === '7d' ? 'vs prior 7 days' : 'vs prior 30 days');

  // Orders: % change on the same window before (absolute when there was nothing to compare)
  let ordersChip = { tone: 'neutral', text: '—' };
  if (k.orders > 0 || k.orders_prev > 0) {
    ordersChip = k.orders_prev > 0
      ? { tone: k.orders >= k.orders_prev ? 'success' : 'danger', text: fmtPercentDelta(((k.orders - k.orders_prev) / k.orders_prev) * 100) }
      : { tone: 'success', text: ltr(`+${fmtNumber(k.orders)}`) };
  }

  const rate = k.orders > 0 ? (k.created_delivered / k.orders) * 100 : null;

  let transitChip = { tone: 'neutral', text: '—' };
  if (k.in_transit > 0) {
    transitChip = k.late > 0
      ? { tone: 'info', text: t('home.kpi.late', '{{count}} late', { count: k.late }) }
      : { tone: 'success', text: t('home.kpi.on_time', 'on time') };
  }

  const avg = k.avg_delivery_min;
  const prevAvg = k.avg_delivery_prev_min;
  let avgChip = { tone: 'neutral', text: '—' };
  const avgCaption = avg == null ? t('home.kpi.no_data', 'no data yet')
    : prevAvg == null ? t('home.kpi.no_earlier', 'no earlier data')
      : (range === 'today' ? t('home.kpi.vs_7day_avg', 'vs weekly avg') : vs);
  if (avg != null && prevAvg != null) {
    const diff = avg - prevAvg;
    avgChip = diff === 0
      ? { tone: 'neutral', text: '±0m' }
      : { tone: diff > 0 ? 'danger' : 'success', text: ltr(`${diff > 0 ? '+' : '−'}${fmtDuration(Math.abs(diff))}`) };
  }

  const zones = data.counts?.zones || 0;
  const ordersLabel = t(`home.kpi.orders_${RANGE_SUFFIX[range]}`, range === 'today' ? 'Orders today' : range === '7d' ? 'Orders · 7 days' : 'Orders · 30 days');

  return (
    <div className="hm-kpis">
      <StatTile
        label={ordersLabel} Icon={Package}
        value={fmtNumber(k.orders)} muted={k.orders === 0}
        chip={ordersChip}
        caption={k.orders === 0 && k.orders_prev === 0 ? t('home.kpi.no_orders', 'no orders yet') : vs}
      />
      <StatTile
        label={t('home.kpi.delivered', 'Delivered')} Icon={CircleCheck}
        value={fmtNumber(k.delivered)} muted={k.delivered === 0}
        chip={rate == null ? { tone: 'neutral', text: '—' } : { tone: 'success', text: ltr(`${(Math.round(rate * 10) / 10).toFixed(1)}%`) }}
        caption={rate == null && k.delivered === 0 ? t('home.kpi.nothing_delivered', 'nothing delivered') : t('home.kpi.completion_rate', 'completion rate')}
      />
      <StatTile
        label={t('home.kpi.in_transit', 'In transit')} Icon={Truck}
        value={fmtNumber(k.in_transit)} muted={k.in_transit === 0}
        chip={transitChip}
        caption={k.in_transit === 0 ? t('home.kpi.nothing_moving', 'nothing moving') : t('home.kpi.right_now', 'right now')}
      />
      <StatTile
        label={t('home.kpi.avg_delivery', 'Avg delivery')} Icon={Clock}
        value={fmtDuration(avg)} muted={avg == null}
        chip={avgChip}
        caption={avgCaption}
        title={t('home.kpi.avg_delivery_hint', 'From order created to delivered')}
      />
      <StatTile
        label={t('home.kpi.drivers_on_duty', 'Drivers on duty')} Icon={Users}
        value={`${fmtNumber(k.drivers_on_duty)}/${fmtNumber(k.drivers_total)}`} muted={k.drivers_on_duty === 0}
        chip={k.drivers_on_duty > 0 ? { tone: 'neutral', text: t('home.kpi.idle', '{{count}} idle', { count: k.drivers_idle }) } : { tone: 'neutral', text: '—' }}
        caption={k.drivers_total === 0 ? t('home.kpi.no_drivers', 'no drivers added')
          : k.drivers_on_duty === 0 ? t('home.kpi.none_on_duty', 'none on duty')
            : t('home.kpi.across_zones', 'across {{count}} zones', { count: zones })}
      />
    </div>
  );
}

/* ── Orders chart card ───────────────────────────────────────────────── */
export function ChartCard({ data, range, timeZone, neverOrdered, canReports }) {
  const { t } = useTranslation();
  const days = data.chart || [];
  const empty = !days.some(d => d.created > 0);
  return (
    <Card className="hm-chart-card" aria-labelledby="hm-chart-title">
      <CardHeader
        id="hm-chart-title"
        title={range === '30d' ? t('home.chart.title_30', 'Orders · last 30 days') : t('home.chart.title_7', 'Orders · last 7 days')}
        subtitle={t('home.chart.subtitle', 'Created vs delivered · updated {{time}}', { time: fmtClock(data.generated_at, timeZone) })}
        action={canReports ? { to: '/reports', label: t('home.chart.open_report', 'Open report') } : null}
      />
      {empty ? (
        <EmptyInline
          Icon={BarChartIcon}
          title={neverOrdered ? t('home.chart.empty_title', 'No order history yet') : t('home.chart.empty_title_period', 'No orders in this period')}
          hint={neverOrdered
            ? t('home.chart.empty_hint', 'Your created vs delivered trend appears here once orders start flowing.')
            : t('home.chart.empty_hint_period', 'Orders created in this period will be charted here.')}
          action={neverOrdered ? { to: NEW_ORDER_PATH, label: t('home.chart.create_first', 'Create your first order'), Icon: Plus } : null}
        />
      ) : (
        <div className="hm-chart-body">
          <div className="hm-legend">
            <span><i className="hm-legend-dot is-done" />{t('home.chart.delivered', 'Delivered')}</span>
            <span><i className="hm-legend-dot" />{t('home.chart.created_not_delivered', 'Created, not delivered')}</span>
          </div>
          <OrdersChart days={days} />
        </div>
      )}
    </Card>
  );
}

/* ── Recent orders ───────────────────────────────────────────────────── */
export function RecentOrdersCard({ data, range, timeZone, currency, neverOrdered }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const rows = data.recent?.orders || [];
  const total = data.recent?.total || 0;
  const r = RANGE_SUFFIX[range];
  const subtitle = total === 0
    ? t(`home.recent.nothing_${r}`, range === 'today' ? 'Nothing created today' : `Nothing created in the last ${range === '7d' ? 7 : 30} days`)
    : t(`home.recent.subtitle_${r}`, 'Last {{shown}} of {{total}}', { shown: rows.length, total: fmtNumber(total) });
  return (
    <Card className="hm-recent-card" aria-labelledby="hm-recent-title">
      <CardHeader id="hm-recent-title" title={t('home.recent.title', 'Recent orders')} subtitle={subtitle}
        action={{ to: '/orders', label: t('home.recent.view_all', 'View all') }} />
      {rows.length === 0 ? (
        <EmptyInline
          Icon={Package}
          title={neverOrdered ? t('home.recent.empty_title', 'No orders yet') : t('home.recent.empty_title_period', 'No orders in this period')}
          hint={neverOrdered
            ? t('home.recent.empty_hint', 'New orders show up here the moment they are created, whether by you, a merchant or the API.')
            : t('home.recent.empty_hint_period', 'New orders show up here the moment they are created.')}
          action={{ to: NEW_ORDER_PATH, label: t('home.new_order', 'New order'), Icon: Plus }}
        />
      ) : (
        <div className="hm-table-wrap">
          <table className="hm-table">
            <colgroup>
              <col className="hm-c-order" />
              <col />
              <col className="hm-c-driver hm-col-driver" />
              <col className="hm-c-status" />
              <col className="hm-c-amount" />
              <col className="hm-c-time hm-col-time" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t('home.recent.col_order', 'Order')}</th>
                <th scope="col">{t('home.recent.col_merchant', 'Merchant & route')}</th>
                <th scope="col" className="hm-col-driver">{t('home.recent.col_driver', 'Driver')}</th>
                <th scope="col">{t('home.recent.col_status', 'Status')}</th>
                <th scope="col" className="hm-num">{t('home.recent.col_amount', 'Amount')}</th>
                <th scope="col" className="hm-num hm-col-time">{t('home.recent.col_time', 'Time')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(o => {
                // The arrow follows the place names' own direction (Latin names read left to right in any UI)
                const stops = [o.from, o.to].filter(Boolean);
                const rtlRoute = hasRtlText(stops.join(' '));
                const route = stops.join(rtlRoute ? ' ← ' : ' → ');
                return (
                  <tr key={o.id} className="hm-row" onClick={() => navigate(`/orders/${o.id}`)}>
                    <td className="hm-cell-order">
                      <Link to={`/orders/${o.id}`} onClick={e => e.stopPropagation()} dir="ltr">#{o.order_number}</Link>
                    </td>
                    <td className="hm-cell-merchant">
                      <span className={`hm-merchant${o.merchant ? '' : ' is-none'}`}><bdi>{o.merchant || t('home.recent.no_merchant', 'No merchant')}</bdi></span>
                      {route && <span className="hm-route"><bdi dir={rtlRoute ? 'rtl' : 'ltr'}>{route}</bdi></span>}
                    </td>
                    <td className="hm-col-driver">
                      <span className="hm-driver">
                        {o.driver_name
                          ? <Avatar text={initialsOf(o.driver_name)} />
                          : <Avatar text="—" tone="none" />}
                        <span className="hm-driver-name"><bdi>{o.driver_name ? shortName(o.driver_name) : t('home.recent.unassigned', 'Unassigned')}</bdi></span>
                      </span>
                    </td>
                    <td className="hm-cell-status">
                      <Chip tone={STATUS_TONES[o.status] || 'neutral'}>
                        {t(`home.status.${o.status}`, t(`statuses.${o.status}`, o.status))}
                      </Chip>
                    </td>
                    <td className="hm-num hm-amount">{fmtMoney(o.amount, currency, { short: false })}</td>
                    <td className="hm-num hm-col-time hm-time">{fmtClock(o.created_at, timeZone)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/* ── Fleet right now ─────────────────────────────────────────────────── */
export function FleetCard({ data, timeZone, canLiveMap }) {
  const { t, i18n } = useTranslation();
  const f = data.fleet;
  const zones = data.counts?.zones || 0;
  const segments = [
    { key: 'duty', count: f.on_duty, cls: 'is-duty' },
    { key: 'break', count: f.on_break, cls: 'is-break' },
    { key: 'off', count: f.offline, cls: 'is-off' },
  ].filter(s => s.count > 0);
  const lastSeen = f.last_seen
    ? (dayKeyIn(f.last_seen, timeZone) === dayKeyIn(Date.now(), timeZone)
      ? fmtClock(f.last_seen, timeZone)
      : fmtDayMonth(dayKeyIn(f.last_seen, timeZone), i18n.resolvedLanguage || i18n.language))
    : null;
  const subtitle = f.total === 0
    ? t('home.fleet.no_drivers_sub', 'No drivers added')
    : `${t('home.counts.drivers', '{{count}} drivers', { count: f.total })} · ${t('home.counts.zones', '{{count}} zones', { count: zones })}`;
  return (
    <Card aria-labelledby="hm-fleet-title">
      <CardHeader id="hm-fleet-title" title={t('home.fleet.title', 'Fleet right now')} subtitle={subtitle}
        action={canLiveMap ? { to: '/live-map', label: t('home.fleet.live_map', 'Live map') } : null} />
      {f.total === 0 ? (
        <EmptyInline
          Icon={Truck}
          title={t('home.fleet.empty_title', 'No drivers yet')}
          hint={t('home.fleet.empty_hint', 'Add a driver and they get app login details. You will see who is on duty right here.')}
          action={{ to: '/drivers', label: t('home.fleet.add_driver', 'Add driver'), Icon: Plus }}
        />
      ) : (
        <div className="hm-fleet">
          <div className="hm-stack" role="img"
            aria-label={`${t('home.fleet.on_duty', 'On duty')} ${f.on_duty}, ${t('home.fleet.on_break', 'On break')} ${f.on_break}, ${t('home.fleet.offline', 'Offline')} ${f.offline}`}>
            {segments.map(s => <span key={s.key} className={`hm-stack-seg ${s.cls}`} style={{ flexGrow: s.count }} />)}
          </div>
          <FleetRow cls="is-duty" title={t('home.fleet.on_duty', 'On duty')} value={f.on_duty}
            sub={f.on_duty > 0
              ? t('home.fleet.carrying', '{{carrying}} carrying orders · {{idle}} idle', { carrying: f.carrying, idle: f.idle })
              : t('home.fleet.nobody_on_duty', 'nobody on duty')} />
          <FleetRow cls="is-break" title={t('home.fleet.on_break', 'On break')} value={f.on_break}
            sub={f.on_break > 0 && f.break_avg_min != null
              ? t('home.fleet.break_avg', 'avg {{count}} min', { count: f.break_avg_min })
              : t('home.fleet.nobody_on_break', 'nobody on a break')} />
          <FleetRow cls="is-off" title={t('home.fleet.offline', 'Offline')} value={f.offline}
            sub={f.offline > 0
              ? (lastSeen ? t('home.fleet.last_seen', 'last seen {{time}}', { time: lastSeen }) : '—')
              : t('home.fleet.all_online', 'everyone is online')} />
        </div>
      )}
    </Card>
  );
}

function FleetRow({ cls, title, sub, value }) {
  return (
    <div className="hm-fleet-row">
      <span className={`hm-fleet-dot ${cls}`} aria-hidden="true" />
      <span className="hm-fleet-text">
        <span className="hm-fleet-title">{title}</span>
        <span className="hm-fleet-sub">{sub}</span>
      </span>
      <span className="hm-fleet-value">{fmtNumber(value)}</span>
    </div>
  );
}

/* ── Cash & revenue ──────────────────────────────────────────────────── */
export function CashCard({ data, range, currency, canReconcile }) {
  const { t } = useTranslation();
  const c = data.cash;
  const r = RANGE_SUFFIX[range];

  let revenueSub = { tone: 'muted', text: t('home.cash.no_revenue', 'no revenue yet') };
  if (c.revenue > 0 || c.revenue_prev > 0) {
    if (c.revenue_prev > 0) {
      const pct = ((c.revenue - c.revenue_prev) / c.revenue_prev) * 100;
      revenueSub = {
        tone: pct >= 0 ? 'success' : 'danger',
        text: t(`home.cash.delta_${r}`, '{{delta}} vs yesterday', { delta: fmtPercentDelta(pct) }),
      };
    } else {
      revenueSub = { tone: 'muted', text: t(`home.cash.nothing_before_${r}`, 'nothing yesterday to compare') };
    }
  }

  const days = c.month_days_with_orders || 0;
  let mtdSub = t('home.cash.mtd_days', '{{count}} days with orders', { count: days });
  if (c.revenue_prev_mtd > 0 && days > 0) {
    mtdSub = c.revenue_mtd >= c.revenue_prev_mtd * 0.95
      ? t('home.cash.mtd_on_track', '{{count}} days · on track', { count: days })
      : t('home.cash.mtd_behind', '{{count}} days · behind last month', { count: days });
  }

  const outstanding = c.cod_outstanding > 0;
  return (
    <Card aria-labelledby="hm-cash-title">
      <CardHeader id="hm-cash-title" title={t('home.cash.title', 'Cash & revenue')}
        subtitle={t(`home.cash.sub_${r}`, 'Today · {{currency}}', { currency })}
        action={canReconcile ? { to: '/cod', label: t('home.cash.reconcile', 'Reconcile') } : null} />
      <div className="hm-cash">
        <CashCell label={t(`home.cash.revenue_${r}`, 'Revenue today')} value={fmtMoney(c.revenue, currency)}
          muted={c.revenue === 0} sub={revenueSub.text} subTone={revenueSub.tone} />
        <CashCell label={t('home.cash.revenue_mtd', 'Revenue · MTD')} value={fmtMoney(c.revenue_mtd, currency)}
          muted={c.revenue_mtd === 0} sub={mtdSub} />
        <CashCell label={t('home.cash.cod_outstanding', 'COD outstanding')} value={fmtMoney(c.cod_outstanding, currency)}
          tone={outstanding ? 'warning' : null} muted={!outstanding}
          sub={outstanding
            ? t('home.cash.not_settled', '{{count}} orders not settled', { count: c.cod_outstanding_count })
            : t('home.cash.nothing_outstanding', 'nothing outstanding')} />
        <CashCell label={t('home.cash.cod_settled', 'COD settled')} value={fmtMoney(c.cod_settled, currency)}
          muted={c.cod_settled === 0}
          sub={c.cod_settled > 0
            ? t(`home.cash.settled_${r}`, '{{count}} orders today', { count: c.cod_settled_count })
            : t('home.cash.nothing_settled', 'nothing settled')} />
      </div>
    </Card>
  );
}

function CashCell({ label, value, sub, subTone, tone, muted }) {
  return (
    <div className={`hm-cash-cell${tone ? ` is-${tone}` : ''}`}>
      <span className="hm-overline">{label}</span>
      <span className={`hm-cash-value${muted ? ' is-muted' : ''}`}>{value}</span>
      <span className={`hm-cash-sub${subTone ? ` is-${subTone}` : ''}`} title={sub}>{sub}</span>
    </div>
  );
}

/* ── Top zones ───────────────────────────────────────────────────────── */
export function TopZonesCard({ data, range, canZones, canConfigure }) {
  const { t } = useTranslation();
  const zones = (data.top_zones || []).slice(0, 3);
  const configured = data.counts?.zones || 0;
  const max = Math.max(1, ...zones.map(z => z.delivered));
  const r = RANGE_SUFFIX[range];
  const noZones = configured === 0;
  const subtitle = zones.length
    ? t('home.zones.subtitle', 'By delivered volume')
    : noZones ? t('home.zones.none', 'No zones yet') : t('home.zones.configured', '{{count}} zones configured', { count: configured });
  return (
    <Card aria-labelledby="hm-zones-title">
      <CardHeader id="hm-zones-title"
        title={t(`home.zones.title_${r}`, range === 'today' ? 'Top zones today' : 'Top zones')}
        subtitle={subtitle}
        action={canZones ? { to: '/zones', label: t('home.zones.view_all', 'View all') } : null} />
      {zones.length === 0 ? (
        noZones && canConfigure ? (
          <EmptyInline Icon={MapPin}
            title={t('home.zones.no_zones_title', 'No zones yet')}
            hint={t('home.zones.no_zones_hint', 'Create a delivery zone so orders can be routed and priced.')}
            action={{ to: '/zones', label: t('home.zones.create_zone', 'Create zone'), Icon: Plus }} />
        ) : (
          <EmptyInline Icon={MapPin}
            title={t('home.zones.empty_title', 'No deliveries to rank yet')}
            hint={t('home.zones.empty_hint', 'Once orders are delivered, your busiest zones are ranked here by volume.')} />
        )
      ) : (
        <ol className="hm-zones">
          {zones.map((z, i) => (
            <li key={z.id} className="hm-zone">
              <span className="hm-rank" aria-hidden="true">{i + 1}</span>
              <span className="hm-zone-text">
                <span className="hm-zone-name"><bdi>{z.area ? `${z.name}, ${z.area}` : z.name}</bdi></span>
                <ProgressBar value={(z.delivered / max) * 100} />
              </span>
              <span className="hm-zone-value">
                <span className="hm-zone-count">{fmtNumber(z.delivered)}</span>
                <span className="hm-zone-unit">{t('home.zones.orders_unit', 'orders', { count: z.delivered })}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/* ── Loading skeleton (the design's "loading" frame) ─────────────────── */
export function HomeSkeleton() {
  const rows = (count, render) => Array.from({ length: count }, (_, i) => render(i));
  return (
    <div className="hm-skeleton" aria-hidden="true">
      <div className="hm-head">
        <div className="hm-head-titles">
          <Sk w={268} h={26} r={8} />
          <Sk w={380} h={14} style={{ marginTop: 8, maxWidth: '100%' }} />
        </div>
        <div className="hm-head-actions">
          <Sk w={228} h={38} r={12} />
          <Sk w={124} h={40} r={12} />
          <Sk w={138} h={40} r={12} className="is-accent" />
        </div>
      </div>
      <div className="hm-kpis">
        {rows(5, i => (
          <div className="hm-tile" key={i}>
            <div className="hm-tile-top"><Sk w={84} h={10} /><Sk w={18} h={18} r={5} /></div>
            <Sk w={92} h={28} r={8} />
            <div className="hm-tile-bottom"><Sk w={58} h={20} r={10} /><Sk w={78} h={10} /></div>
          </div>
        ))}
      </div>
      <div className="hm-grid">
        <div className="hm-col-main">
          <div className="hm-card hm-sk-card">
            <div className="hm-sk-head"><div><Sk w={160} h={14} /><Sk w={110} h={10} style={{ marginTop: 8 }} /></div><Sk w={72} h={12} /></div>
            <div className="hm-sk-bars">{rows(7, i => <Sk key={i} w={46} h={[122, 140, 128, 158, 166, 146, 132][i]} r={4} />)}</div>
          </div>
          <div className="hm-card hm-sk-card">
            <div className="hm-sk-head"><div><Sk w={160} h={14} /><Sk w={110} h={10} style={{ marginTop: 8 }} /></div><Sk w={72} h={12} /></div>
            {rows(6, i => (
              <div className="hm-sk-row" key={i}>
                <Sk w={78} h={12} /><span className="hm-sk-stack"><Sk w={130} h={11} /><Sk w={168} h={9} /></span>
                <Sk w={24} h={24} r={12} /><Sk w={74} h={11} /><Sk w={84} h={22} r={11} /><Sk w={76} h={11} /><Sk w={38} h={11} />
              </div>
            ))}
          </div>
        </div>
        <div className="hm-col-side">
          {[0, 1, 2].map(card => (
            <div className="hm-card hm-sk-card" key={card}>
              <div className="hm-sk-head"><div><Sk w={160} h={14} /><Sk w={110} h={10} style={{ marginTop: 8 }} /></div><Sk w={72} h={12} /></div>
              {card === 1 ? (
                <div className="hm-cash">{rows(4, i => <div className="hm-cash-cell" key={i}><Sk w={78} h={9} /><Sk w={104} h={20} r={6} /><Sk w={88} h={9} /></div>)}</div>
              ) : (
                <div className="hm-sk-list">
                  {card === 0 && <Sk w="100%" h={10} r={5} />}
                  {rows(3, i => <div className="hm-sk-li" key={i}><Sk w={24} h={24} r={12} /><span className="hm-sk-stack"><Sk w={150} h={11} /><Sk w={200} h={8} /></span><Sk w={34} h={18} r={6} /></div>)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
