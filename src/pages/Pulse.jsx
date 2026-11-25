/**
 * Pulse v2: the whole business on one page, as charts (owner, Nov 13 2026: "i dont want cards only i want charts ... and
 * also i dont want those icons again"). Spec: docs/pulse-2026-11/V2.md; data: CONTRACT.md §1 (GET /stats/pulse) and §2
 * (where each number opens). Built in the Reports visual language: the Reports cards themselves (components/reports/*)
 * and their CSS (pages/Home.css, pages/reports/Reports.css). No NumberCard and no 3D icon anywhere on this page.
 *
 * Top to bottom: header with the company's day · a stat strip (one bordered row of text numbers, each a link) · Orders
 * over time (Reports) beside Right now (open orders and drivers as share bars) · Money (statement lines) beside Delivery
 * outcomes (Reports) · Why deliveries failed beside Busiest hours (Reports) · Top merchants beside Top drivers (Reports) ·
 * Returns beside Setup.
 *
 * Live map (owner, Nov 13 2026: "can you put same map or something here"): for roles that can open Dispatch (the answer
 * has right_now and the sidebar opens /dispatch) the row under the strip is the Live map card (the Live map's own canvas
 * and hooks, read only) beside Right now, and Orders over time takes its own full width row below. Without it the page
 * keeps the layout above. See PulseMap at the end of this file.
 *
 * Live numbers: GET /stats/pulse every 60 s while the tab is visible. A section the role can't open is left out of the
 * answer (not drawn); one that failed is null and named in `failed` (one quiet line with Retry). Charts: GET
 * /reports/v2/overview for 30 days with the comparison, the same call and the same `ctx` Reports builds
 * (pages/reports/ReportsPage.jsx), only for roles that can open Reports (the answer has `last_30`); refreshed every
 * 5 minutes. Without them the live cards take the full width. Coral only on attention numbers (unassigned, over the
 * limit, overdue invoices, above 0). Money in the company's currency, never a default.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Plus, Truck } from 'lucide-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import { getDisplayTimeZone } from '../lib/dates';
import { classifyDriver } from '../lib/driverAvailability';
import { Sk } from '../components/home/HomeKit';
import { ReportCard, ShareBreakdown, LinkAction, ICON } from '../components/reports/ReportKit';
import { OrdersChartCard, OutcomesCard, ReasonsCard, HeatmapCard, MerchantsCard, DriversCard } from '../components/reports/Sections';
import { fmtNumber, fmtMoney, fmtMoneyShort, fmtPct, ltr } from '../components/reports/format';
import { allNavItems, canOpen } from '../components/shell/legacyNav';
import { shellNavFor } from '../components/shell/navConfig';
import { usePickupPlaces } from '../components/warehouses/pickupPlaces';
import useLiveDrivers from '../components/livemap/useLiveDrivers';
import useMapOrders from '../components/livemap/useMapOrders';
import { validGPS, num, orderPoint, startView } from '../components/livemap/geo';
import MapCanvas from '../components/livemap/MapCanvas';
import './Home.css';
import './reports/Reports.css';
import './Pulse.css';
import { DEFAULT_STYLE, knownStyle } from '../lib/mapTiles'; // Light by default; Light and Dark only with CARTO's key

const LIVE_MS = 60000;
const CHARTS_MS = 5 * 60000;
// The Reports palette (components/reports/Sections.jsx `C`, which it does not export): the same chart tokens
const C = {
  navy: 'var(--ad-chart-1)', coral: 'var(--ad-chart-2)', sky: 'var(--ad-chart-3)', amber: 'var(--ad-chart-4)',
  violet: 'var(--ad-chart-5)', light: 'var(--ad-navy-200)', slate: 'var(--ad-slate-300)',
};

const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);
const MINUS = String.fromCharCode(0x2212);
const NBSP = String.fromCharCode(0xa0);
// A name in another script keeps its own direction inside the sentence (first strong isolate)
const iso = (s) => `${FSI}${s ?? ''}${PDI}`;
const n0 = (v) => Number(v) || 0;
const shareOf = (v, total) => fmtPct(total ? (n0(v) / total) * 100 : 0);

/** The company's day before the server answers (the display time zone App sets from the company) */
function companyToday() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: getDisplayTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch { return new Date().toISOString().slice(0, 10); }
}

/** "Friday 13 Nov" in the UI language, Western digits */
function dayText(day, lang) {
  const d = new Date(`${String(day || '').slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const opts = { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' };
  // English as the design ("Friday 13 Nov"); Tagalog's dates under its Intl name
  const base = !lang || lang.startsWith('en') ? 'en-GB' : lang === 'tl' ? 'fil' : lang;
  let out;
  try { out = new Intl.DateTimeFormat(`${base}-u-nu-latn`, opts).format(d); } catch { out = new Intl.DateTimeFormat('en-GB', opts).format(d); }
  // No hyphenated words: Portuguese weekdays read "sexta" as people say it
  if (base.startsWith('pt')) return out.replace(/-feira/g, '');
  // "اليوم، الجمعة 13 نوفمبر": one comma, after Today (the sentence gives it)
  const comma = String.fromCharCode(0x060C);
  if (base === 'ar' || base === 'ur') return out.replace(`${comma} `, ' ');
  return out;
}

/* The period line Reports shows ("14 Oct to 13 Nov 2026"), ReportsPage.jsx's own helpers */
function isoDay(ms, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  } catch { return new Date(ms).toISOString().slice(0, 10); }
}
const localeFor = (lang) => (!lang || lang.startsWith('en') ? 'en-GB' : lang);
function fmtDay(ms, timeZone, lang, withYear) {
  try {
    return new Intl.DateTimeFormat(localeFor(lang), { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone }).format(new Date(ms));
  } catch { return isoDay(ms, timeZone); }
}
function rangeText(fromMs, toMs, timeZone, lang, t) {
  const sameYear = isoDay(fromMs, timeZone).slice(0, 4) === isoDay(toMs, timeZone).slice(0, 4);
  return t('rpt.range_text', '{{from}} to {{to}}', { from: fmtDay(fromMs, timeZone, lang, !sameYear), to: fmtDay(toMs, timeZone, lang, true) });
}

/** Runs `fn` now, then every `ms` while the tab is visible, and at once when the tab comes back after `ms` or more */
function useEvery(fn, ms, enabled = true) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    let last = 0;
    const run = () => { last = Date.now(); saved.current(); };
    run();
    const id = setInterval(() => { if (document.visibilityState === 'visible') run(); }, ms);
    const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - last >= ms) run(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [ms, enabled]);
}

/** The whole page */
export default function Pulse() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext) || {};
  const lang = i18n.resolvedLanguage || i18n.language || 'en';

  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /* ── Live numbers: GET /stats/pulse ── */
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    let r = null;
    try { r = await api.get('/stats/pulse'); } catch { r = null; }
    inFlight.current = false;
    if (!alive.current) return;
    setBusy(false);
    // A failed refresh keeps the numbers on screen; only a first load that fails shows the error line
    if (r?.success && r.data) { setData(r.data); setError(false); } else setError(true);
  }, []);
  useEvery(load, LIVE_MS);

  // Which pages this person may open (the sidebar's own rule): every link is drawn only when its page opens
  const role = user?.role || 'admin';
  const permitted = user?.permitted_modules;
  const can = useCallback((path) => {
    const item = allNavItems.find(i => i.path === path);
    return !!item && canOpen(item, role, permitted);
  }, [role, permitted]);
  const to = (path, full = path) => (can(path) ? full : null);
  const cashflowTo = useMemo(() => shellNavFor(user).flatMap(g => g.items).find(i => i.key === 'cashflow')?.to || null, [user]);

  const failed = Array.isArray(data?.failed) ? data.failed : [];
  const hidden = Array.isArray(data?.hidden) ? data.hidden : [];
  /** 'ok' | 'failed' | 'none' (left out: not drawn) */
  const stateOf = (key) => {
    if (!data) return 'none';
    if (data[key] != null) return 'ok';
    return failed.includes(key) ? 'failed' : 'none';
  };

  /* ── Charts: the Reports overview for 30 days with the comparison (ReportsPage.jsx's call and ctx) ── */
  // Only for roles that can open Reports: the answer has last_30 (or names it as failed); before it, the sidebar's rule
  const chartsOk = data ? !hidden.includes('last_30') && ('last_30' in data || failed.includes('last_30')) : can('/reports');
  const [ov, setOv] = useState({ data: null, error: false });
  const ovReq = useRef(0);
  const loadCharts = useCallback(async () => {
    const id = ++ovReq.current;
    let r = null;
    try { r = await api.get('/reports/v2/overview?range=30d&compare=1'); } catch { r = null; }
    if (!alive.current || id !== ovReq.current) return;
    // A failed refresh keeps the charts on screen; only a first load that fails shows the quiet line
    if (r?.success && r.data?.meta) setOv({ data: r.data, error: false });
    else setOv(s => ({ data: s.data, error: true }));
  }, []);
  useEvery(loadCharts, CHARTS_MS, chartsOk);
  const ovd = chartsOk ? ov.data : null;
  const chartsState = !chartsOk ? 'none' : ovd ? 'ok' : ov.error ? 'failed' : 'loading';

  const meta = ovd?.meta;
  const currency = data?.currency ?? meta?.currency ?? tenant?.currency ?? '';
  const seeMoney = user?.role === 'admin' || !!user?.permissions?.platform_owner;
  const linkTo = useCallback((target) => (target === 'overview' ? '/reports' : `/reports?tab=${target}`), []);
  const periodLabel = meta ? rangeText(meta.from, meta.to - 1, meta.timezone || data?.timezone || 'UTC', lang, t) : '';
  const ctx = useMemo(() => ({ t, lang, currency, compare: true, linkTo, periodLabel, seeMoney }), [t, lang, currency, linkTo, periodLabel, seeMoney]);

  // Reports' money ("SAR 12,480", "SAR 245.50"); a whole amount keeps no decimals, so a calm zero reads "SAR 0"
  const money = (v) => fmtMoney(v, currency, Number.isInteger(n0(v)) ? { short: true } : undefined).trim();
  const moneyShort = (v) => (Math.abs(n0(v)) >= 1e5 ? fmtMoneyShort(v, currency).trim() : money(v));
  const today = dayText(data?.today || companyToday(), lang);
  const retry = t('common.retry', 'Retry');
  const quiet = (text, onRetry, key) => (
    <p key={key} className="pulse-failed" role="status">
      <span>{text}</span>
      <button type="button" className="rp-link" onClick={onRetry} disabled={onRetry === load && busy}>{retry}</button>
    </p>
  );
  const partFailed = t('pulse.failed', 'Couldn’t load these numbers.');

  const rn = data?.right_now;
  const l30 = data?.last_30;
  // Empty first day: nothing open, nothing closed today and no order in the last 30 days
  const isEmpty = !!rn && ['open', 'unassigned', 'in_progress', 'unpriced', 'closed_today', 'delivered_today'].every(k => !n0(rn[k]))
    && (!l30 || !n0(l30.orders));

  /* ── 1. The stat strip: text numbers in one bordered row, each a link ── */
  const strip = [];
  if (rn) {
    strip.push(
      { key: 'open', label: t('dispatch.stats_open', 'Open orders'), value: fmtNumber(rn.open), sub: t('pulse.open_sub', 'for today and earlier'), to: to('/dispatch') },
      { key: 'unassigned', label: t('pulse.unassigned', 'Unassigned'), value: fmtNumber(rn.unassigned), attention: n0(rn.unassigned) > 0,
        sub: t('pulse.unassigned_sub', 'need a driver'), to: to('/dispatch', '/dispatch?kpi=unassigned') },
      { key: 'active', label: t('dispatch.stats_active', 'In progress'), value: fmtNumber(rn.in_progress), sub: t('pulse.in_progress_sub', 'with drivers now'),
        to: to('/dispatch', '/dispatch?kpi=active') },
      { key: 'delivered', label: t('pulse.delivered_today', 'Delivered today'), value: fmtNumber(rn.delivered_today),
        sub: n0(rn.closed_today) > 0 ? t('pulse.of_n_closed', 'of {{count}} done', { count: n0(rn.closed_today) }) : t('pulse.none_closed_yet', 'nothing done yet today'),
        to: to('/reports', '/reports?tab=deliveries') },
    );
  }
  if (l30) {
    let sub = t('rpt.kpi.of_deliveries', 'of deliveries');
    if (l30.on_time_pct == null) sub = t('pulse.after_first_delivery', 'after your first delivery');
    else if (l30.on_time_prev != null) {
      const d = Math.round((n0(l30.on_time_pct) - n0(l30.on_time_prev)) * 10) / 10;
      sub = d === 0 ? t('rpt.delta.same', 'Same as before') : (
        <span className={d > 0 ? 'pulse-up' : 'pulse-down'}>
          {t('pulse.pts_vs_before', '{{value}} points vs before', { value: ltr(`${d > 0 ? '+' : MINUS}${Math.abs(d).toFixed(1)}`) })}
        </span>
      );
    }
    // Nothing delivered yet: a calm 0% on the first day, else "None" (never a dash)
    const none = l30.on_time_pct == null;
    strip.push({ key: 'on_time', label: t('pulse.on_time_30', 'On time, 30 days'), sub, to: to('/reports'), muted: none && !isEmpty,
      value: !none ? fmtPct(l30.on_time_pct) : isEmpty ? ltr('0%') : t('hubCash.none', 'None') });
  }
  const wd = data?.money?.with_drivers;
  const owedM = data?.money?.owed_merchants;
  if (wd) {
    strip.push({ key: 'cash', label: t('payouts.status.with_drivers', 'Cash with drivers'), value: moneyShort(wd.amount),
      sub: n0(wd.drivers) > 0 ? t('pulse.n_drivers', { count: n0(wd.drivers), defaultValue: n0(wd.drivers) === 1 ? '{{count}} driver' : '{{count}} drivers' }) : null,
      to: to('/cod') });
  }
  if (owedM) {
    strip.push({ key: 'owed', label: t('payouts.card.owed', 'Owed to merchants'), value: moneyShort(owedM.amount),
      sub: n0(owedM.amount) > 0 ? t('pulse.ready_to_pay', { amount: moneyShort(owedM.ready), defaultValue: '{{amount}} ready to pay' }) : null,
      to: to('/payouts') });
  }

  /* ── 3 (right). Right now: open orders and drivers as share bars, the lines that need a look, the two pages ── */
  const nowState = stateOf('right_now');
  const drvState = stateOf('drivers');
  const nowCard = () => {
    if (nowState === 'none' && drvState === 'none') return null;
    const blocks = [];
    if (nowState === 'failed') blocks.push(quiet(partFailed, load, 'now-failed'));
    if (rn) {
      const open = n0(rn.open);
      const unpriced = n0(rn.unpriced);
      const waiting = n0(rn.waiting_ok);
      blocks.push(
        <div key="open" className="pulse-block">
          <BlockHead title={t('dispatch.stats_open', 'Open orders')} sub={t('pulse.open_sub', 'for today and earlier')} value={fmtNumber(open)} />
          <ShareLinks total={open} parts={[
            { key: 'unassigned', label: t('pulse.unassigned', 'Unassigned'), value: n0(rn.unassigned), share: shareOf(rn.unassigned, open), color: C.coral,
              attention: n0(rn.unassigned) > 0, to: to('/dispatch', '/dispatch?kpi=unassigned') },
            { key: 'active', label: t('dispatch.stats_active', 'In progress'), value: n0(rn.in_progress), share: shareOf(rn.in_progress, open), color: C.navy,
              to: to('/dispatch', '/dispatch?kpi=active') },
          ]} />
          {(unpriced > 0 || waiting > 0) && (
            <div className="pulse-lines">
              {unpriced > 0 && <Line to={to('/dispatch', '/dispatch?kpi=unpriced')} label={t('dispatch.stats_unpriced', 'Unpriced')}
                sub={t('pulse.unpriced_sub', 'delivery fee 0')} value={fmtNumber(unpriced)} attention />}
              {waiting > 0 && <Line to={to('/dispatch', '/dispatch?kpi=held')} label={t('merchantCredit.stats_waiting', 'Waiting for your OK')}
                value={fmtNumber(waiting)} attention />}
            </div>
          )}
        </div>,
      );
    }
    if (drvState === 'failed') blocks.push(quiet(partFailed, load, 'drv-failed'));
    if (drvState === 'ok') {
      const d = data.drivers;
      const total = n0(d.available) + n0(d.busy) + n0(d.on_break) + n0(d.offline);
      const active = n0(d.available) + n0(d.busy) + n0(d.on_break);
      const part = (key, label, color) => ({ key, label, value: n0(d[key]), share: shareOf(d[key], total), color, to: to('/drivers', `/drivers?status=${key}`) });
      blocks.push(
        <div key="drivers" className="pulse-block">
          <BlockHead title={t('pulse.s_drivers', 'Drivers')} value={fmtNumber(total)}
            sub={total === 0 ? t('pulse.add_first_driver', 'add your first driver') : t('pulse.n_active_today', { count: active, defaultValue: '{{count}} active today' })} />
          <ShareLinks total={total} parts={[
            part('available', t('drivers.status.available', 'Available'), C.navy),
            part('busy', t('drivers.status.busy', 'Busy'), C.sky),
            part('on_break', t('drivers.status.on_break', 'On break'), C.amber),
            part('offline', t('drivers.status.offline', 'Offline'), C.slate),
          ]} />
        </div>,
      );
    }
    const dispatchTo = to('/dispatch');
    const driversTo = to('/drivers');
    return (
      <ReportCard key="now" id="pulse-now" className="pulse-now" title={t('pulse.s_right_now', 'Right now')} subtitle={t('pulse.right_now_note', 'Live, changes as orders move')}>
        <div className="rp-card-body pulse-now-body">
          <div className={`pulse-now-blocks${blocks.length > 1 ? ' is-two' : ''}`}>{blocks}</div>
          {(dispatchTo || driversTo) && (
            <div className="pulse-card-links">
              {dispatchTo && <LinkAction to={dispatchTo}>{t('pulse.open_dispatch', 'Open Dispatch')}</LinkAction>}
              {driversTo && <LinkAction to={driversTo}>{t('pulse.open_drivers', 'Open Drivers')}</LinkAction>}
            </div>
          )}
        </div>
      </ReportCard>
    );
  };

  /* ── 4 (left). Money: statement lines, each a link; lines the role can't see or that failed are left out ── */
  const moneyState = stateOf('money');
  const moneyCard = () => {
    if (moneyState === 'none') return null;
    const m = data.money || {};
    const cod = m.cod_to_collect, ol = m.over_limit, old = m.oldest_cash, ht = m.handed_today, hubs = m.in_hubs;
    const unpaid = m.unpaid_invoices, overdue = m.overdue_invoices, pay = m.driver_pay, claims = m.expense_claims;
    const noLimit = !ol || ol.limit == null; // limit null = "No limit" (then drivers 0)
    const overN = n0(ol?.drivers);
    const notClosed = n0(m.hubs_not_closed);
    const plural = (key, count, one, other) => t(key, { count, defaultValue: count === 1 ? one : other });
    const cash = [
      cod && <Line key="cod" to={to('/orders', '/orders?card=cash')} label={t('pulse.cod_to_collect', 'COD to collect')} value={money(cod.amount)}
        sub={n0(cod.orders) > 0 ? plural('pulse.on_n_orders', n0(cod.orders), 'on {{count}} order', 'on {{count}} orders') : null} />,
      wd && <Line key="wd" to={to('/cod')} label={t('driverCash.with_drivers', 'With drivers')} value={money(wd.amount)}
        sub={n0(wd.drivers) > 0 ? plural('pulse.n_drivers', n0(wd.drivers), '{{count}} driver', '{{count}} drivers') : null} />,
      ol && <Line key="ol" to={to('/cod')} label={t('driverCash.over_limit', 'Over the limit')}
        value={noLimit ? t('driverCash.no_limit_short', 'No limit') : fmtNumber(overN)} muted={noLimit} attention={!noLimit && overN > 0}
        sub={noLimit ? null : overN > 0 ? plural('pulse.over_limit_sub', overN, 'driver above their limit', 'drivers above their limit')
          : t('driverCash.limit_of', { amount: money(ol.limit), defaultValue: 'Limit {{amount}}' })} />,
      // With its own part only (the server sends null for a hidden or failed part, so "None" would show wrongly)
      wd && <Line key="old" to={to('/cod')} label={t('driverCash.oldest', 'Oldest cash')} muted={!old}
        value={!old ? t('hubCash.none', 'None') : n0(old.days) === 0 ? t('driverCash.today', 'Today') : t('driverCash.days', { count: n0(old.days), defaultValue: '{{count}} days' })}
        sub={old ? t('pulse.oldest_sub', { name: iso(old.driver), amount: money(old.amount), defaultValue: '{{name}}, {{amount}}' }) : null} />,
      ht && <Line key="ht" to={to('/cod')} label={t('driverCash.handed_today', 'Handed in today')} value={money(ht.amount)}
        sub={n0(ht.drivers) > 0 ? plural('pulse.from_n_drivers', n0(ht.drivers), 'from {{count}} driver', 'from {{count}} drivers') : null} />,
      // The cash box not started yet: no hub lines (in_hubs null)
      hubs && <Line key="hubs" to={to('/wallet')} label={t('hubCash.in_hubs', 'In your hubs')} value={money(hubs.amount)}
        sub={n0(hubs.hubs) > 0 ? plural('pulse.in_n_hubs', n0(hubs.hubs), 'in {{count}} hub', 'in {{count}} hubs') : null} />,
      hubs && m.hubs_not_closed != null && <Line key="nc" to={to('/wallet')} label={t('hubCash.not_closed', 'Not closed')} value={fmtNumber(notClosed)}
        sub={notClosed > 0 ? plural('pulse.not_closed_sub', notClosed, 'hub day still open', 'hub days still open') : null} />,
    ].filter(Boolean);
    const billed = [
      owedM && <Line key="owed" to={to('/payouts')} label={t('payouts.card.owed', 'Owed to merchants')} value={money(owedM.amount)}
        sub={n0(owedM.amount) > 0 ? t('pulse.ready_to_pay', { amount: money(owedM.ready), defaultValue: '{{amount}} ready to pay' }) : null} />,
      unpaid && <Line key="unpaid" to={to('/invoices')} label={t('pulse.unpaid_invoices', 'Unpaid invoices')} value={money(unpaid.amount)}
        sub={n0(unpaid.count) > 0 ? plural('pulse.n_invoices', n0(unpaid.count), '{{count}} invoice', '{{count}} invoices') : null} />,
      overdue && <Line key="overdue" to={to('/invoices')} label={t('pulse.overdue_invoices', 'Overdue invoices')} value={money(overdue.amount)}
        attention={n0(overdue.count) > 0 || n0(overdue.amount) > 0}
        sub={n0(overdue.count) > 0 ? plural('pulse.n_invoices', n0(overdue.count), '{{count}} invoice', '{{count}} invoices') : null} />,
      // Admins only (the server leaves both out for everyone else)
      pay && <Line key="pay" to={to('/driver-earnings')} label={t('cashflowOverview.driver_pay', 'Driver pay')} value={money(pay.amount)}
        sub={t('pulse.driver_pay_sub', 'to pay this week')} />,
      claims && <Line key="claims" to={to('/driver-earnings', '/driver-earnings?claims=1')} label={t('driverPay.card.claims', 'Expense claims')}
        value={fmtNumber(claims.count)} sub={n0(claims.count) > 0 ? t('pulse.claims_waiting', 'waiting for your OK') : null} />,
    ].filter(Boolean);
    // A money part that failed ('money.in_hubs' and the like) or the whole section: one quiet line with Retry
    const anyFailed = moneyState === 'failed' || failed.some(k => typeof k === 'string' && k.startsWith('money.'));
    const groups = [
      cash.length > 0 && <Group key="cash" title={t('pulse.row_cash', 'Cash with drivers and in hubs')}>{cash}</Group>,
      billed.length > 0 && <Group key="billed" title={t('pulse.row_owed', 'Owed and billed')}>{billed}</Group>,
    ].filter(Boolean);
    return (
      <ReportCard key="money" id="pulse-money" className="pulse-money" title={t('pulse.s_money', 'Money')}
        subtitle={currency ? t('pulse.money_note', { currency, defaultValue: 'All amounts in {{currency}}' }) : null}
        action={cashflowTo ? { to: cashflowTo, label: t('pulse.open_cashflow', 'Open Cashflow') } : null}>
        <div className="rp-card-body">
          {anyFailed && quiet(partFailed, load)}
          {groups.length > 0 && <div className={`pulse-groups${groups.length > 1 ? ' is-two' : ''}`}>{groups}</div>}
        </div>
      </ReportCard>
    );
  };

  /* ── 7. Returns (one share bar) and Setup (admins) ── */
  const returnsState = stateOf('returns');
  const returnsCard = () => {
    if (returnsState === 'none') return null;
    const r = data.returns;
    const action = can('/dispatch') ? { to: '/dispatch?dtab=returns', label: t('pulse.open_returns', 'Open Returns') } : null;
    if (!r) {
      return (
        <ReportCard key="returns" id="pulse-returns" title={t('shell.nav.returns', 'Returns')} action={action}>
          <div className="rp-card-body">{quiet(partFailed, load)}</div>
        </ReportCard>
      );
    }
    const sum = n0(r.requested) + n0(r.in_progress) + n0(r.completed) + n0(r.rejected);
    const total = Math.max(n0(r.total), sum);
    const part = (key, label, color) => ({ key, label, value: n0(r[key]), share: shareOf(r[key], total), color });
    return (
      <ReportCard key="returns" id="pulse-returns" title={t('shell.nav.returns', 'Returns')}
        subtitle={`${t('returns.stats.total_returns', 'Total returns')} · ${fmtNumber(r.total)}`} action={action}>
        <div className="rp-card-body">
          <ShareBreakdown total={total} valueFmt={fmtNumber} parts={[
            part('requested', t('returns.status_labels.requested', 'Requested'), C.amber),
            part('in_progress', t('returns.stats.in_progress', 'In progress'), C.sky),
            part('completed', t('returns.stats.completed', 'Completed'), C.navy),
            part('rejected', t('returns.stats.rejected', 'Rejected'), C.slate),
          ]} />
        </div>
      </ReportCard>
    );
  };
  const setupState = stateOf('setup');
  const setupCard = () => {
    if (setupState === 'none') return null;
    const s = data.setup;
    const addOne = t('pulse.add_in_settings', 'add one in Settings');
    const activeN = (n) => t('pulse.n_active', { count: n0(n), defaultValue: '{{count}} active' });
    return (
      <ReportCard key="setup" id="pulse-setup" className="pulse-setup" title={t('pulse.s_setup', 'Setup')}
        action={can('/settings') ? { to: '/settings', label: t('pulse.open_settings', 'Open Settings') } : null}>
        <div className="rp-card-body">
          {!s ? quiet(partFailed, load) : (
            <div className="pulse-lines">
              <Line to={to('/zones')} label={t('shell.nav.zones', 'Zones')} value={fmtNumber(s.zones)} sub={n0(s.zones) === 0 ? addOne : activeN(s.zones_active)} />
              <Line to={to('/pricing')} label={t('pulse.pricing_rules', 'Pricing rules')} value={fmtNumber(s.rules)} sub={n0(s.rules) === 0 ? addOne : activeN(s.rules_active)} />
            </div>
          )}
        </div>
      </ReportCard>
    );
  };

  /* ── The Reports cards, or their skeletons while the overview loads ── */
  const showCharts = chartsState === 'ok' || chartsState === 'loading';
  const chart = (key, render, sk) => (ovd ? render() : <SkCard key={key} kind={sk} />);
  const ordersChart = showCharts && chart('orders', () => <OrdersChartCard key="orders" series={ovd.series} meta={ovd.meta} ctx={ctx} />, 'chart');
  const outcomes = showCharts && chart('outcomes', () => <OutcomesCard key="outcomes" kpis={ovd.kpis} ctx={ctx} />, 'list');
  const reasons = showCharts && chart('reasons', () => <ReasonsCard key="reasons" reasons={ovd.reasons} kpis={ovd.kpis} ctx={ctx} limit={5} />, 'list');
  const heat = showCharts && chart('heat', () => <HeatmapCard key="heat" heatmap={ovd.heatmap} ctx={ctx} />, 'list');
  const merchants = showCharts && chart('merchants', () => <MerchantsCard key="merchants" merchants={ovd.merchants} ctx={ctx} compact />, 'list');
  const drivers = showCharts && chart('drivers', () => <DriversCard key="drivers" drivers={ovd.drivers} ctx={ctx} />, 'list');

  /** A row of the Reports grid: two cards side by side when both are there, else the one takes the width */
  const row = (key, cls, items) => {
    const kids = items.filter(Boolean);
    if (!kids.length) return null;
    return <div key={key} className={`rp-row${kids.length > 1 && cls ? ` ${cls}` : ''}`}>{kids}</div>;
  };

  /* ── 3 (left, roles that can open Dispatch). The Live map card; Orders over time then gets its own row ── */
  // Like the charts: the answer has right_now (or names it as failed) and the sidebar opens Dispatch (GET /dispatch is
  // admins and dispatchers only). The card mounts the map's hooks, so they run only for these roles.
  const mapOk = !!data && !hidden.includes('right_now') && ('right_now' in data || failed.includes('right_now')) && can('/dispatch');

  const loading = !data && !error;
  return (
    <div className="hm-root rp-root pulse">
      <header className="hm-head pulse-head">
        <div className="hm-head-titles">
          <h1 className="hm-title">{t('pulse.title', 'Pulse')}</h1>
          <p className="hm-sub">{t('pulse.sub', 'Your whole business at a glance')}</p>
        </div>
        {today && <span className="pulse-day">{t('pulse.today_is', { date: today, defaultValue: 'Today, {{date}}' })}</span>}
      </header>

      {!data && error && quiet(t('pulse.failed_all', 'Couldn’t load your numbers.'), load)}

      {isEmpty && (
        <div className="pulse-empty">
          <span>{t('pulse.empty_line', 'Your numbers fill in as orders come in')}</span>
          {can('/dispatch') && (
            <Link to="/dispatch?new=1" className="hm-btn hm-btn--primary hm-btn--sm">
              <Plus size={16} {...ICON} /><span>{t('home.chart.create_first', 'Create your first order')}</span>
            </Link>
          )}
        </div>
      )}

      {loading ? <SkStrip /> : strip.length > 0 && (
        <div className="pulse-strip">
          {strip.map(({ key, ...s }) => <Stat key={key} {...s} />)}
        </div>
      )}

      {chartsState === 'failed' && quiet(t('pulse.charts_failed', 'Couldn’t load the charts.'), loadCharts)}

      {loading ? (
        <>
          <div className="rp-row rp-row-8-4">
            {can('/reports') ? <SkCard kind="chart" /> : <SkCard kind="list" />}
            <SkCard kind="list" />
          </div>
          <div className="rp-row rp-row-2"><SkCard kind="list" /><SkCard kind="list" /></div>
        </>
      ) : (
        <>
          {mapOk ? (
            <>
              {row('r3', 'rp-row-8-4', [<PulseMap key="map" canLive={can('/dispatch')} />, nowCard()])}
              {row('r3b', null, [ordersChart])}
            </>
          ) : row('r3', 'rp-row-8-4', [ordersChart, nowCard()])}
          {row('r4', 'rp-row-2', [moneyCard(), outcomes])}
          {row('r5', 'rp-row-2', [reasons, heat])}
          {row('r6', 'rp-row-2', [merchants, drivers])}
          {row('r7', 'rp-row-8-4', [returnsCard(), setupCard()])}
        </>
      )}
    </div>
  );
}

/** One number of the strip: small label, big number, one muted line; the whole item is the link */
function Stat({ label, value, sub, to, attention, muted }) {
  const inner = (
    <>
      <span className="pulse-stat-label">{label}</span>
      <span className={`pulse-stat-value${attention ? ' is-attention' : ''}${muted ? ' is-muted' : ''}`}>{value}</span>
      <span className="pulse-stat-sub">{sub ?? NBSP}</span>
    </>
  );
  return to ? <Link to={to} className="pulse-stat is-link">{inner}</Link> : <div className="pulse-stat">{inner}</div>;
}

/** A block title with a muted line under it, its total on the other side */
function BlockHead({ title, sub, value }) {
  return (
    <div className="pulse-block-head">
      <span className="pulse-block-titles">
        <span className="pulse-block-title">{title}</span>
        {sub && <span className="pulse-block-sub">{sub}</span>}
      </span>
      <span className="pulse-block-num">{value}</span>
    </div>
  );
}

/**
 * Reports' ShareBreakdown look (components/reports/ReportKit.jsx, same classes) with each legend line a link to its
 * filtered page, which ShareBreakdown has no prop for. parts: [{ key, label, value, share, color, to, attention }]
 */
function ShareLinks({ parts, total }) {
  return (
    <div className="rp-share">
      <div className="rp-share-bar" role="presentation">
        {parts.filter(p => p.value > 0).map(p => (
          <span key={p.key} style={{ flexGrow: Math.max(p.value / Math.max(total, 1), 0.006), background: p.color }} title={`${p.label}: ${p.share}`} />
        ))}
      </div>
      <ul className="rp-share-legend">
        {parts.map(p => {
          const cells = (
            <>
              <i style={{ background: p.color }} aria-hidden="true" />
              <span className="rp-share-name">{p.label}</span>
              <span className={`rp-share-count${p.attention ? ' is-attention' : ''}`}>{fmtNumber(p.value)}</span>
              <span className="rp-share-pct">{p.share}</span>
            </>
          );
          return <li key={p.key}>{p.to ? <Link to={p.to} className="pulse-share-link">{cells}</Link> : cells}</li>;
        })}
      </ul>
    </div>
  );
}

/** A labelled group of statement lines */
function Group({ title, children }) {
  return (
    <div className="pulse-group">
      <h3 className="hm-overline pulse-group-title">{title}</h3>
      <div className="pulse-lines">{children}</div>
    </div>
  );
}

/** Reports' StatementRow look (rp-stmt) with a muted line under the label, the whole line a link */
function Line({ to, label, sub, value, attention, muted }) {
  const inner = (
    <>
      <span className="pulse-line-text">
        <span className="rp-stmt-label">{label}</span>
        {sub && <span className="pulse-line-sub">{sub}</span>}
      </span>
      <span className={`rp-stmt-value${attention ? ' is-attention' : ''}${muted ? ' is-muted' : ''}`}>{value}</span>
      {to ? <ChevronRight className="hm-flip pulse-line-go" size={16} {...ICON} /> : <span className="pulse-line-go" aria-hidden="true" />}
    </>
  );
  return to ? <Link to={to} className="rp-stmt pulse-line">{inner}</Link> : <div className="rp-stmt pulse-line">{inner}</div>;
}

/** The strip while the first answer loads */
function SkStrip() {
  return (
    <div className="pulse-strip" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="pulse-stat">
          <Sk w={84} h={12} />
          <Sk w={72} h={24} r={8} />
          <Sk w={96} h={10} />
        </div>
      ))}
    </div>
  );
}

/** A Reports card skeleton (ReportsPage.jsx's own shapes): bars for a chart, lines for a list */
function SkCard({ kind }) {
  return (
    <div className="hm-card rp-sk-card" aria-hidden="true">
      <Sk w={160} h={14} />
      <Sk w={240} h={10} />
      {kind === 'chart' ? (
        <div className="rp-sk-bars">{Array.from({ length: 30 }, (_, i) => <Sk key={i} w="100%" h={150 + ((i * 37) % 90)} r={4} />)}</div>
      ) : Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="rp-sk-line"><Sk w={24} h={24} r={12} /><div><Sk w={140} h={12} /><Sk w="100%" h={6} r={3} /></div></div>
      ))}
    </div>
  );
}

/* ── The Live map card ───────────────────────────────────────────────────────────────────────────────────────────────
   The Live map's own canvas (components/livemap/MapCanvas.jsx) and data hooks, read only: drivers, waiting orders
   (coral numbered pins, numbered as the Live map numbers them), orders on the way (navy dots), the main address and the
   pickup places. No lasso, panels, setup card, first run popup, sample orders or route lines. Any marker opens the Live
   map (when the role may open it; else the map's own tooltip only). Mounted only for roles that can open Dispatch, so
   GET /dispatch (every 30 s), GET /drivers/live-locations (every 15 s) and the socket listeners run only here, and the
   hooks' own cleanups stop them when the card leaves. */

// pages/LiveMap.jsx's map style memory (MAP_STYLES, readStore, writeStore), so both maps open in the person's style
const readStore = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const writeStore = (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage blocked */ } };
const ONE_POINT_ZOOM = 13;

function PulseMap({ canLive }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, tenant } = useContext(AuthContext) || {};
  const role = user?.role;
  // pages/LiveMap.jsx: the pickup places are asked for by admins and dispatchers only
  const canAssign = role === 'admin' || role === 'super_admin' || role === 'dispatcher';

  /* Data: the Live map's hooks, as pages/LiveMap.jsx calls them */
  const orders = useMapOrders(true);
  const live = useLiveDrivers(tenant?.id, { onOrdersChanged: orders.refresh });
  const pickup = usePickupPlaces(canAssign);
  const pickupPlaces = useMemo(() => pickup?.places || [], [pickup]);
  const mainPlace = pickup?.main || null;
  const placesReady = !canAssign || pickup != null || (tenant?.id ?? user?.tenant_id) == null;

  // Where the map opens (pages/LiveMap.jsx `start`): the company's own location, else its country's main city
  const start = useMemo(
    () => startView(tenant?.country, tenant?.company_lat, tenant?.company_lng),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenant?.id],
  );

  /* Drivers (pages/LiveMap.jsx `allDrivers` and `shownDrivers` with no filter): the availability the markers read */
  const drivers = useMemo(() => Object.values(live.byId)
    .map(d => ({ ...d, _av: classifyDriver(d, t) }))
    .sort((a, b) => (a.status === 'offline') - (b.status === 'offline') || String(a.full_name || '').localeCompare(String(b.full_name || ''))),
  [live.byId, t]);

  /* Order pins (pages/LiveMap.jsx `pins`): every waiting order numbered in the Live map's order, and every order on
     the way, both at once here (the Live map shows one list at a time) */
  const pins = useMemo(() => {
    const pin = (o, kind, number) => {
      const p = orderPoint(o);
      if (!p) return null;
      return {
        id: o.id, kind, number, lat: p[0], lng: p[1],
        label: o.order_number || `#${o.id}`,
        sub: [o.recipient_name, o.zone_name || o.recipient_area].filter(Boolean).join(' · '),
        selected: false, focused: false,
      };
    };
    return [
      ...orders.moving.map(o => pin(o, 'moving', null)),
      ...orders.waiting.map((o, i) => pin(o, 'waiting', i + 1)),
    ].filter(Boolean);
  }, [orders.waiting, orders.moving]);

  /* Where orders leave from (pages/LiveMap.jsx `mapPlaces`) */
  const places = useMemo(() => {
    const list = [];
    if (mainPlace && validGPS(mainPlace.lat, mainPlace.lng)) {
      list.push({ id: 'main', main: true, name: mainPlace.name || '', address: mainPlace.address || '', lat: num(mainPlace.lat), lng: num(mainPlace.lng) });
    }
    pickupPlaces.forEach((p) => {
      if (!validGPS(p.lat, p.lng)) return;
      list.push({ id: p.id, main: false, name: p.name || '', address: p.full_address || p.address || '', lat: num(p.lat), lng: num(p.lng) });
    });
    return list;
  }, [mainPlace, pickupPlaces]);

  // pages/LiveMap.jsx `fitPoints`: empty until drivers, orders and places have all loaded, so the first fit frames them
  const ready = live.loaded && orders.loaded && placesReady;
  const driverPoints = useMemo(() => drivers.filter(d => validGPS(d.last_lat, d.last_lng)).map(d => [num(d.last_lat), num(d.last_lng)]), [drivers]);
  const fitPoints = useMemo(() => (ready ? [
    ...driverPoints,
    ...pins.map(p => [p.lat, p.lng]),
    ...places.map(p => [p.lat, p.lng]),
  ] : []), [ready, driverPoints, pins, places]);

  // The map mounts once everything has loaded, so it opens in the right place without a jump: MapCanvas fits two or more
  // points itself; one point opens on it; nothing opens on the company's own location (MapCanvas reads its view once)
  const view = useRef(null);
  if (ready && !view.current) {
    view.current = fitPoints.length === 1 ? { center: fitPoints[0], zoom: ONE_POINT_ZOOM } : { center: start.center, zoom: start.zoom };
  }

  /* The map's style (shared with the Live map) */
  const [mapStyle, setMapStyleState] = useState(() => knownStyle(readStore('lv_map_style', DEFAULT_STYLE)));
  const setMapStyle = useCallback((s) => { setMapStyleState(s); writeStore('lv_map_style', s); }, []);

  /* Full screen on the map box (pages/LiveMap.jsx's toggle, on this card's stage) */
  const stageRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!stageRef.current && document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else stageRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  // A long page scrolls over the map: the wheel zooms only with Ctrl or Cmd (a trackpad pinch) or in full screen.
  // Stopped on the way down to Leaflet, never prevented, so the page itself scrolls.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey || document.fullscreenElement === el) return;
      e.stopPropagation();
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => el.removeEventListener('wheel', onWheel, { capture: true });
  }, []);

  // Read only: a driver, an order pin or a place opens the Live map
  // Dispatch has the Live map now (owner Nov 13: "it should be both"): the Dashboard's map opens Dispatch's map view
  const openLive = useCallback(() => navigate('/dispatch'), [navigate]);
  const onPick = canLive ? openLive : undefined;
  const retry = () => { orders.refresh(); live.refresh(); };

  // One calm line over the map when nothing is drawn: the orders failed (with Retry), or there is nothing yet
  let note = null;
  if (ready && !driverPoints.length && !pins.length) {
    note = orders.error ? (
      <>
        <span>{t('liveMap.room.load_failed', 'Could not load orders.')}</span>
        <button type="button" className="rp-link" onClick={retry}>{t('common.retry', 'Retry')}</button>
      </>
    ) : <span>{t('pulse.map_empty', 'No drivers or orders on the map yet')}</span>;
  }

  return (
    <ReportCard id="pulse-map" className="pulse-map" title={t('shell.nav.live_map', 'Live map')}
      subtitle={t('pulse.map_sub', 'Drivers and open orders')}
      action={canLive ? { to: '/dispatch', label: t('pulse.open_live_map', 'Open Live map') } : null}>
      <div className="rp-card-body pulse-map-body">
        <ul className="pulse-map-legend">
          <li><i className="pulse-map-key is-waiting" aria-hidden="true">1</i><span>{t('hub.waiting_driver', 'Waiting for a driver')}</span></li>
          <li><i className="pulse-map-key is-moving" aria-hidden="true" /><span>{t('liveMap.room.orders.tab_moving', 'On the way')}</span></li>
          <li><i className="pulse-map-key is-driver" aria-hidden="true"><Truck size={10} {...ICON} /></i><span>{t('pulse.s_drivers', 'Drivers')}</span></li>
        </ul>
        <div ref={stageRef} className="pulse-map-stage">
          {view.current ? (
            <MapCanvas
              center={view.current.center} zoom={view.current.zoom}
              mapStyle={mapStyle} onMapStyle={setMapStyle}
              drivers={drivers} onSelectDriver={onPick}
              pins={pins} onPinClick={onPick}
              places={places} onPlaceClick={onPick}
              showRoutes={false}
              fitPoints={fitPoints}
              isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
              controlsTop={12}
            />
          ) : <span className="hm-sk pulse-map-sk" aria-hidden="true" />}
          <div className="pulse-map-note" role="status">{note && <p>{note}</p>}</div>
        </div>
      </div>
    </ReportCard>
  );
}
