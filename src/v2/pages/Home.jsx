/*
 * HOME-2 · Home, daily (Figma 12 Home › "HOME-2 · Home — busy, web-first [Now]").
 * "What needs me now?": Needs attention first, then Fleet now; Today and
 * Activity on the side. No charts and no widget toggles (SPEC §6.1).
 *
 * Data: today's endpoints only (/stats, /orders/stats, /orders, /drivers,
 * /cod/summary). Needs attention follows SPEC §4.4 and the server's own delay
 * rules (lib/delivery-delay-checker.js); live-only rows stay hidden until
 * drivers report live state (B8), and one call for all counts is B36.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Upload, Plus, PackageX, ClockAlert, Clock, Banknote, Settings, ChevronRight, CircleCheck,
  Route as RouteIcon, User, Receipt, Timer, RefreshCw,
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';
import { fmtCurrency } from '../../utils/currency';
import usePlanUsage from '../../hooks/usePlanUsage';
import { Avatar, Banner, Button, Skeleton, StatusChip } from '../components/ui';
import { FUNNEL_STAGE, orderStatus } from '../lib/status';
import {
  ago, formatLongDate, formatTime, fromOrdersListShifted, fromServerUtc, hoursSince, partOfDay, timeZoneCity,
} from '../lib/time';
import './home.css';

const REFRESH_MS = 60_000;
const OPEN_STATUSES = ['assigned', 'accepted', 'pickup_assigned', 'picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'];
const WAITING_STATUSES = ['pending', 'confirmed'];
// Same thresholds as the server's delay checker
const LATE = { inTransitHours: 3, assignedHours: 6, staleHours: 48, waitingMinutes: 30 };

const list = async (query) => {
  const res = await api.get(`/orders?${query}`);
  return res?.success ? res.data || [] : [];
};

async function loadHome() {
  const settled = await Promise.allSettled([
    api.get('/stats'),
    api.get('/orders/stats'),
    api.get('/cod/summary'),
    api.get('/drivers?is_active=1&limit=200'),
    Promise.all(OPEN_STATUSES.map((s) => list(`status=${s}&limit=200`))).then((r) => r.flat()),
    Promise.all(WAITING_STATUSES.map((s) => list(`status=${s}&limit=200`))).then((r) => r.flat()),
    list('limit=6'),
  ]);
  const val = (i) => (settled[i].status === 'fulfilled' ? settled[i].value : null);
  const stats = val(0);
  if (!stats?.success) throw new Error(stats?.message || 'stats');
  return {
    kpis: stats.data?.kpis || {},
    counts: val(1)?.success ? val(1).data || {} : null,
    codDrivers: val(2)?.drivers || null,
    drivers: val(3)?.success ? val(3).data || [] : null,
    openOrders: val(4) || [],
    waitingOrders: val(5) || [],
    recent: val(6) || [],
  };
}

/* ── Needs attention (SPEC §4.4) ────────────────────────── */
function buildAttention(data, plan, { t, money }) {
  const now = new Date();
  const rows = [];

  const failed = Number(data.kpis.failed_today) || 0;
  if (failed > 0) {
    rows.push({
      key: 'not_delivered', severity: 'high', Icon: PackageX, count: failed,
      label: t('v2.home.na.not_delivered', 'Not delivered today'),
      detail: t('v2.home.na.not_delivered_detail', 'Reschedule or mark returned'),
      action: t('v2.home.na.reschedule', 'Reschedule'), to: '/orders?status=failed',
    });
  }

  // Late: the server's rules and words, until orders have a due time (B9)
  let transitLate = 0; let assignedLate = 0; let pastScheduled = 0;
  for (const o of data.openOrders) {
    const created = fromOrdersListShifted(o.created_at);
    if (created && hoursSince(created, now) > LATE.staleHours) continue; // "Stuck", not late
    const scheduled = fromServerUtc(o.scheduled_at) || fromServerUtc(o.estimated_delivery_at);
    if (scheduled && scheduled < now) { pastScheduled += 1; continue; }
    if (scheduled) continue;
    if (o.status === 'in_transit' && o.warehouse_id) continue; // waiting in a warehouse: not on its way
    if (o.status === 'picked_up' || o.status === 'in_transit' || o.status === 'out_for_delivery') {
      const since = (o.status === 'out_for_delivery' && fromServerUtc(o.out_for_delivery_at)) || fromServerUtc(o.picked_up_at) || created;
      if (since && hoursSince(since, now) >= LATE.inTransitHours) transitLate += 1;
    } else {
      const since = fromOrdersListShifted(o.assigned_at) || created;
      if (since && hoursSince(since, now) >= LATE.assignedHours) assignedLate += 1;
    }
  }
  const late = transitLate + assignedLate + pastScheduled;
  if (late > 0) {
    const top = Math.max(transitLate, assignedLate, pastScheduled);
    const detail = top === transitLate
      ? t('v2.home.na.late_transit', 'On the way for over 3 h')
      : top === assignedLate
        ? t('v2.home.na.late_assigned', 'Assigned for over 6 h, not picked up')
        : t('v2.home.na.late_scheduled', 'Past its scheduled time');
    rows.push({
      key: 'late', severity: 'high', Icon: ClockAlert, count: late,
      label: t('v2.home.na.late', 'Late'), detail,
      action: t('v2.home.na.open', 'Open'),
      to: top === assignedLate ? '/orders?status=assigned' : '/orders?status=in_transit',
    });
  }

  const waiting = data.waitingOrders.filter((o) => {
    const created = fromOrdersListShifted(o.created_at);
    return created && hoursSince(created, now) * 60 >= LATE.waitingMinutes;
  }).length;
  if (waiting > 0) {
    rows.push({
      key: 'waiting', severity: 'medium', Icon: Clock, count: waiting,
      label: t('v2.home.na.waiting', 'Waiting to be assigned'),
      detail: t('v2.home.na.waiting_detail', 'Created more than 30 min ago'),
      action: t('v2.home.na.assign', 'Assign'), to: '/dispatch',
    });
  }

  // Cash the drivers collected that hasn't been handed in yet
  const holders = (data.codDrivers || []).filter((d) => Number(d.collected) > 0);
  if (holders.length > 0) {
    const total = holders.reduce((sum, d) => sum + Number(d.collected || 0), 0);
    rows.push({
      key: 'cash', severity: 'low', Icon: Banknote, count: holders.length,
      label: t('v2.home.na.cash', 'Cash not handed in'),
      detail: holders.length === 1
        ? t('v2.home.na.cash_detail_one', '1 driver holds {{amount}}', { amount: money(total) })
        : t('v2.home.na.cash_detail', '{{count}} drivers hold {{amount}}', { count: holders.length, amount: money(total) }),
      action: t('v2.home.na.receive_cash', 'Receive cash'), to: '/cod',
    });
  }

  // Setup problems fold into one line (only what the company can fix)
  const setup = [];
  if (plan.isTrial && !plan.trialExpired && Number.isFinite(plan.trialDaysRemaining) && plan.trialDaysRemaining <= 1) {
    setup.push(t('v2.home.na.setup_trial', 'Trial ends soon: choose a plan to keep creating orders'));
  }
  if (plan.isPastDue) setup.push(t('v2.home.na.setup_payment', 'Payment due: update your payment method'));
  if (setup.length) {
    rows.push({
      key: 'setup', severity: 'setup', Icon: Settings, count: setup.length,
      label: setup.length === 1
        ? t('v2.home.na.setup_one', '1 setup problem')
        : t('v2.home.na.setup_many', '{{count}} setup problems', { count: setup.length }),
      detail: setup[0],
      action: t('v2.home.na.view', 'View'), onClick: () => window.dispatchEvent(new Event('v2-open-plans')),
    });
  }
  return rows;
}

function NeedsAttention({ rows, loading, refreshedAt, t }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 10_000); return () => clearInterval(id); }, []);
  const secs = refreshedAt ? Math.max(0, Math.round((Date.now() - refreshedAt) / 1000)) : null;
  const shown = rows.slice(0, 5);
  return (
    <section className="v2-card v2-attention" aria-labelledby="v2-attention-title">
      <div className="v2-attention__header">
        <h2 id="v2-attention-title" className="v2-card__title">{t('v2.home.needs_attention', 'Needs attention')}</h2>
        {secs !== null && (
          <span className="v2-attention__fresh">
            {secs < 60
              ? t('v2.home.refreshed_s', 'Refreshed {{count}} s ago', { count: secs })
              : t('v2.home.refreshed_min', 'Refreshed {{count}} min ago', { count: Math.round(secs / 60) })}
          </span>
        )}
      </div>
      {loading ? (
        [0, 1, 2].map((i) => (
          <div key={i} className="v2-attention__row">
            <Skeleton width={32} height={32} />
            <div className="v2-attention__text"><Skeleton width="45%" /><Skeleton width="30%" height={12} style={{ marginTop: 6 }} /></div>
          </div>
        ))
      ) : shown.length === 0 ? (
        <div className="v2-attention__clear">
          <CircleCheck aria-hidden="true" strokeWidth={2} />
          <span>{t('v2.home.all_clear', 'Nothing needs you right now')}</span>
        </div>
      ) : (
        shown.map((row) => {
          const ActionEl = row.to ? Link : 'button';
          const actionProps = row.to ? { to: row.to } : { type: 'button', onClick: row.onClick };
          return (
            <div key={row.key} className="v2-attention__row">
              <span className={`v2-attention__severity is-${row.severity}`} aria-hidden="true">
                <row.Icon strokeWidth={2} />
              </span>
              <div className="v2-attention__text">
                <p className="v2-attention__label">{row.label}</p>
                <p className="v2-attention__detail">{row.detail}</p>
              </div>
              <span className="v2-attention__count v2-num">{row.count}</span>
              <ActionEl className="v2-btn v2-btn--secondary v2-btn--s v2-attention__action" {...actionProps}>{row.action}</ActionEl>
              {row.to ? (
                <Link to={row.to} className="v2-attention__chevron" aria-label={`${row.label}: ${row.count}`}>
                  <ChevronRight className="v2-flip-rtl" aria-hidden="true" strokeWidth={2} />
                </Link>
              ) : <span className="v2-attention__chevron" aria-hidden="true"><ChevronRight className="v2-flip-rtl" strokeWidth={2} /></span>}
            </div>
          );
        })
      )}
      {rows.length > 5 && (
        <div className="v2-attention__footer">
          <Link to="/orders" className="v2-btn v2-btn--tertiary v2-btn--s">{t('v2.home.show_all', 'Show all ({{count}})', { count: rows.length })}</Link>
        </div>
      )}
    </section>
  );
}

/* ── Fleet now (web-first: Has jobs today · Free today, SPEC §4.12) ── */
function FleetNow({ data, loading, t, timeZone }) {
  const groups = useMemo(() => {
    if (!data?.drivers) return null;
    const busy = new Set(data.openOrders.map((o) => o.driver_id).filter(Boolean));
    const has = []; const free = [];
    for (const d of data.drivers) ((busy.has(d.id) || Number(d.orders_today) > 0) ? has : free).push(d);
    return { has, free };
  }, [data]);

  const lastSeen = useMemo(() => {
    if (!data?.drivers?.length) return [];
    return data.drivers
      .map((d) => ({ name: d.full_name, at: fromServerUtc(d.last_ping) }))
      .sort((a, b) => (b.at?.getTime() || 0) - (a.at?.getTime() || 0))
      .slice(0, 4)
      .map(({ name, at }) => {
        const short = String(name || '').trim().replace(/^(\S+)\s+(\S).*$/, '$1 $2.');
        const a = ago(at);
        if (!a) return t('v2.home.fleet.seen_never', '{{name}} not yet', { name: short });
        return t(`v2.home.fleet.seen_${a.unit}`, `{{name}} {{count}} ${a.unit} ago`, { name: short, count: a.value });
      });
  }, [data, t]);

  const Segment = ({ Icon, label, drivers, to }) => (
    <Link to={to} className="v2-fleet__segment">
      <span className="v2-fleet__label"><Icon aria-hidden="true" strokeWidth={2} />{label}</span>
      <span className="v2-fleet__count-row">
        <span className="v2-fleet__count v2-num">{drivers.length}</span>
        <span className="v2-fleet__avatars">
          {drivers.slice(0, 3).map((d) => <Avatar key={d.id} name={d.full_name} size={24} title={d.full_name} />)}
          {drivers.length > 3 && <span className="v2-fleet__more v2-num">+{drivers.length - 3}</span>}
        </span>
      </span>
    </Link>
  );

  return (
    <section className="v2-card v2-fleet" aria-labelledby="v2-fleet-title">
      <h2 id="v2-fleet-title" className="v2-card__title">{t('v2.home.fleet_now', 'Fleet now')}</h2>
      {loading || !groups ? (
        <div className="v2-fleet__segments"><Skeleton height={76} /><Skeleton height={76} /></div>
      ) : data.drivers.length === 0 ? (
        <div className="v2-fleet__empty">
          <span>{t('v2.home.fleet.none', 'No drivers yet.')}</span>
          <Button size="s" to="/drivers">{t('v2.home.fleet.add_driver', 'Add driver')}</Button>
        </div>
      ) : (
        <>
          <div className="v2-fleet__segments">
            <Segment Icon={RouteIcon} label={t('v2.home.fleet.has_jobs', 'Has jobs today')} drivers={groups.has} to="/drivers" />
            <Segment Icon={User} label={t('v2.home.fleet.free', 'Free today')} drivers={groups.free} to="/drivers" />
          </div>
          <p className="v2-fleet__note">
            {lastSeen.length > 0 && <>{t('v2.home.fleet.last_seen', 'Last seen')}: {lastSeen.join(' · ')}<br /></>}
            {t('v2.home.fleet.note', 'Last seen comes from the location the driver app sends. Times are {{city}} time.', { city: timeZoneCity(timeZone) })}
          </p>
        </>
      )}
    </section>
  );
}

/* ── Today ─────────────────────────────────────────────── */
function Today({ data, loading, t, money }) {
  const c = data?.counts;
  const k = data?.kpis || {};
  const n = (v) => Number(v) || 0;
  const stages = [
    { key: 'to_assign', count: c ? n(c.pending) + n(c.confirmed) : null, to: '/orders?status=pending' },
    { key: 'assigned', count: c ? n(c.assigned) + n(c.accepted) : null, to: '/orders?status=assigned' },
    { key: 'on_the_way', count: c ? n(c.picked_up) + n(c.in_transit) + n(c.out_for_delivery) : null, to: '/orders?status=in_transit' },
    { key: 'delivered', count: n(k.delivered_today), to: '/orders?status=delivered' },
    { key: 'not_delivered', count: n(k.failed_today), to: '/orders?status=failed' },
  ];
  return (
    <section className="v2-card v2-today" aria-labelledby="v2-today-title">
      <h2 id="v2-today-title" className="v2-card__title">{t('v2.home.today', 'Today')}</h2>
      <ul className="v2-today__funnel">
        {stages.map((s) => {
          const stage = FUNNEL_STAGE[s.key];
          return (
            <li key={s.key}>
              <Link to={s.to} className="v2-today__stage">
                <StatusChip tone={stage.tone} icon={stage.Icon} label={t(`v2.status.${s.key}`, stage.label)} />
                <span className="v2-today__spacer" />
                {loading || s.count === null ? <Skeleton width={16} /> : <span className="v2-today__num v2-num">{s.count}</span>}
                <ChevronRight className="v2-today__chevron v2-flip-rtl" aria-hidden="true" strokeWidth={2} />
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="v2-today__note">{t('v2.home.ontime_note', 'On-time % shows once orders have a due time.')}</p>
      <div className="v2-today__divider" />
      <Link to="/cod" className="v2-card v2-tile">
        <span className="v2-tile__head"><Banknote aria-hidden="true" strokeWidth={2} />{t('v2.home.cash_today', 'Cash collected today')}<ChevronRight className="v2-tile__chevron v2-flip-rtl" aria-hidden="true" strokeWidth={2} /></span>
        {loading ? <Skeleton width="70%" height={36} /> : <span className="v2-tile__value v2-num">{money(k.cod_settled_today)}</span>}
        <span className="v2-tile__sub">
          {t('v2.home.cash_today_sub', 'From {{count}} deliveries · Money › Cash', { count: n(k.cod_settled_today_count) })}
        </span>
      </Link>
      <Link to="/reports" className="v2-card v2-tile">
        <span className="v2-tile__head"><Receipt aria-hidden="true" strokeWidth={2} />{t('v2.home.revenue_today', 'Your delivery revenue today')}<ChevronRight className="v2-tile__chevron v2-flip-rtl" aria-hidden="true" strokeWidth={2} /></span>
        {loading ? <Skeleton width="60%" height={36} /> : <span className="v2-tile__value v2-num">{money(k.revenue_today)}</span>}
        <span className="v2-tile__sub">{t('v2.home.revenue_today_sub', '{{count}} delivered', { count: n(k.delivered_today) })}</span>
      </Link>
    </section>
  );
}

/* ── Activity ─────────────────────────────────────────── */
function activityEntry(o, { t, money }) {
  const st = orderStatus(o.status);
  let at; let title; let detail;
  const driver = o.driver_name;
  switch (st.key) {
    case 'delivered':
      at = fromServerUtc(o.delivered_at);
      title = t('v2.home.act.delivered', '{{id}} delivered', { id: o.order_number });
      detail = driver ? t('v2.home.act.by_driver', 'By {{driver}}', { driver }) : o.recipient_name;
      break;
    case 'not_delivered':
      at = fromServerUtc(o.failed_at);
      title = t('v2.home.act.failed', '{{id}} not delivered', { id: o.order_number });
      detail = [driver, o.failure_reason].filter(Boolean).join(' · ') || o.recipient_name;
      break;
    case 'to_assign':
      at = fromOrdersListShifted(o.created_at);
      title = t('v2.home.act.created', '{{id}} created', { id: o.order_number });
      detail = [o.recipient_name, o.zone_name].filter(Boolean).join(' · ');
      break;
    default:
      at = fromOrdersListShifted(o.assigned_at) || fromOrdersListShifted(o.created_at);
      title = `${o.order_number} · ${t(`v2.status.${st.key}`, st.label)}`;
      detail = [driver, o.recipient_name].filter(Boolean).join(' · ');
  }
  const collected = st.key === 'delivered' && o.payment_method === 'cod' && Number(o.cod_amount) > 0
    ? t('v2.home.act.collected', 'Collected {{amount}}', { amount: money(o.cod_amount) }) : null;
  return { id: o.id, st, at, title, detail, collected, status: o.status };
}

function Activity({ data, loading, t, money, timeZone }) {
  const entries = (data?.recent || []).map((o) => activityEntry(o, { t, money }));
  return (
    <section className="v2-card v2-activity" aria-labelledby="v2-activity-title">
      <div className="v2-activity__header">
        <h2 id="v2-activity-title" className="v2-card__title">{t('v2.home.activity', 'Activity')}</h2>
        <Link to="/orders" className="v2-btn v2-btn--tertiary v2-btn--s">{t('v2.home.view_all', 'View all')}</Link>
      </div>
      {loading ? (
        <div className="v2-activity__feed"><Skeleton height={56} /><Skeleton height={56} /></div>
      ) : entries.length === 0 ? (
        <p className="v2-activity__empty">{t('v2.home.act.empty', 'Order updates show here as they happen.')}</p>
      ) : (
        <ol className="v2-activity__feed">
          {entries.map((e, i) => (
            <li key={e.id} className={`v2-timeline${i === entries.length - 1 ? ' is-last' : ''}`}>
              <span className="v2-timeline__rail" aria-hidden="true">
                <span className={`v2-timeline__marker v2-tone--${e.st.tone}`}><e.st.Icon strokeWidth={2} /></span>
                <span className="v2-timeline__connector" />
              </span>
              <span className="v2-timeline__content">
                <span className="v2-timeline__head">
                  <StatusChip status={e.status} t={t} />
                  {e.at && <time className="v2-timeline__time v2-num" dateTime={e.at.toISOString()}>{formatTime(e.at, { timeZone })}</time>}
                </span>
                <span className="v2-timeline__title">{e.title}</span>
                {e.detail && <span className="v2-timeline__detail">{e.detail}</span>}
                {e.collected && <span className="v2-timeline__meta">{e.collected}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ── Page ─────────────────────────────────────────────── */
export default function Home() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const plan = usePlanUsage();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const dateLocale = lang.startsWith('en') ? 'en-GB' : lang;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshedAt, setRefreshedAt] = useState(null);
  const alive = useRef(true);

  const timeZone = tenant?.timezone || user?.tenant?.timezone || 'Asia/Dubai';
  const currency = tenant?.currency || plan.currency || 'AED';
  const money = useCallback((v) => fmtCurrency(v, currency), [currency]);

  const refresh = useCallback(async () => {
    try {
      const next = await loadHome();
      if (!alive.current) return;
      setData(next); setError(null); setRefreshedAt(Date.now());
    } catch (e) {
      if (alive.current) setError(e);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const id = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
    return () => { alive.current = false; clearInterval(id); };
  }, [refresh]);

  const now = new Date();
  const firstName = String(user?.full_name || user?.username || '').trim().split(/\s+/)[0];
  const greeting = {
    morning: t('v2.home.greeting_morning', 'Good morning, {{name}}', { name: firstName }),
    afternoon: t('v2.home.greeting_afternoon', 'Good afternoon, {{name}}', { name: firstName }),
    evening: t('v2.home.greeting_evening', 'Good evening, {{name}}', { name: firstName }),
  }[partOfDay(now, timeZone)];
  const attention = data ? buildAttention(data, plan, { t, money }) : [];

  return (
    <div className="v2-home">
      <header className="v2-pageheader">
        <div className="v2-pageheader__titles">
          <h2 className="v2-pageheader__title">{greeting}</h2>
          <p className="v2-pageheader__sub">
            {formatLongDate(now, { timeZone, locale: dateLocale })} · {t('v2.home.tz_time', '{{city}} time', { city: timeZoneCity(timeZone) })}
          </p>
        </div>
        <div className="v2-pageheader__actions">
          <Button icon={Upload} to="/bulk-import">{t('v2.home.import', 'Import')}</Button>
          <Button variant="primary" icon={Plus} to="/orders?new=1">{t('v2.home.new_order', 'New order')}</Button>
        </div>
      </header>

      {error && !data && (
        <div className="v2-home__error">
          <Banner tone="danger" icon={Timer} title={t('v2.home.error_title', 'Home didn’t load')}
            action={<Button size="s" icon={RefreshCw} onClick={() => { setLoading(true); refresh(); }}>{t('v2.common.try_again', 'Try again')}</Button>}>
            {t('v2.home.error_msg', 'Check your connection, then try again.')}
          </Banner>
        </div>
      )}

      {/* Without data, the cards would claim "Nothing needs you"; show them only while loading or loaded */}
      {(data || loading) && (
      <div className="v2-home__columns">
        <div className="v2-home__main">
          <NeedsAttention rows={attention} loading={loading && !data} refreshedAt={refreshedAt} t={t} />
          <FleetNow data={data} loading={loading && !data} t={t} timeZone={timeZone} />
        </div>
        <div className="v2-home__side">
          <Today data={data} loading={loading && !data} t={t} money={money} />
          <Activity data={data} loading={loading && !data} t={t} money={money} timeZone={timeZone} />
        </div>
      </div>
      )}
    </div>
  );
}
