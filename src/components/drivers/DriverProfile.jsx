/**
 * DriverProfile — one driver's page at /drivers/:id (release 1.9b, D2; Figma RMbN "Simplify · Drivers" 235:365;
 * docs/drivers-1.9b-2026-11/SPEC.md). Header with WhatsApp, Open in Dispatch, Collect cash and Edit; tabs Overview, Jobs,
 * Performance, Cash and pay, Papers, Vehicle, Settings (Shifts with D4, incident notes with D48). Charts in the Reports look
 * (ReportChart), text stats in one strip, icons only (Iconoir), no number card grids.
 * Data: GET /drivers/:id (the driver), GET /drivers/:id/profile (lib/driver-profile.js), GET /orders?driver_id= (Jobs),
 * /driver-documents (Papers). Edit, Reset login, Move, Run sheet and Deactivate are the Drivers page's own dialogs (props).
 * Styles: DriverProfile.css (prefix dpf-) with pages/Home.css and pages/reports/Reports.css for the charts.
 */
import { useEffect, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  NavArrowLeft, Phone, ChatBubble, MapPin, EditPencil, Notes, Cash, Page, Upload, Trash, Check, Xmark, Key as KeyIcon,
  WarningTriangle, OpenNewWindow, Prohibition, Refresh, Download, Printer,
} from 'iconoir-react';
import api from '../../lib/api';
import i18nInstance from '../../i18n';
import { formatServerDate, parseServerDate } from '../../lib/dates';
import { companyDay } from '../assign/DayField';
import { pdfLang } from '../reports/reportLabels';
import Toast, { useToast } from '../Toast';
import ReportChart from '../reports/ReportChart';
import { ReportCard } from '../reports/ReportKit';
import DriverReviews from './DriverReviews';
import { DriverAvatar, VehicleIcon, RatingStars, useRowText, isActiveDriver, moneyOf, otherZoneNames } from './DriversList';
import '../../pages/Home.css';
import '../../pages/reports/Reports.css';
import './DriverProfile.css';

const TABS = ['overview', 'jobs', 'performance', 'cash', 'papers', 'vehicle', 'settings'];
const DOC_TYPES = ['license', 'national_id', 'registration', 'visa', 'insurance', 'other'];
const IN_HAND = 'assigned,accepted,pickup_assigned,picked_up,in_transit,delivery_assigned,out_for_delivery';
// 'completed' is the old name for delivered (six places in the backend still read it that way), so the
// chip and the two files list the same orders
const JOB_FILTERS = { all: '', hand: IN_HAND, delivered: 'delivered,completed', failed: 'failed,returned' };
// Collected (Velora, Nov 18 2026): what this driver picked up, as the pickup driver of someone else's delivery too
// (GET /orders?collected_by=, newest pickup first); not a status filter
const COLLECTED = 'collected';
const STATUS_TONE = { delivered: 'ok', failed: 'bad', returned: 'bad', cancelled: 'off', out_for_delivery: 'go', in_transit: 'go', picked_up: 'go', delivery_assigned: 'go' };
const STATUS_EN = {
  pending: 'Pending', confirmed: 'Confirmed', assigned: 'Assigned', accepted: 'Accepted', pickup_assigned: 'Pickup assigned',
  picked_up: 'Picked up', in_transit: 'In transit', delivery_assigned: 'Delivery assigned', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered', failed: 'Failed', returned: 'Returned', cancelled: 'Cancelled',
};
const waNumber = (phone) => String(phone || '').replace(/[^\d]/g, '');

/* ── Jobs: the days, the files ────────────────────────────────────────── */
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const addDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// When the driver worked a job, the same day the dates filter uses (backend lib/driver-jobs.js JOB_AT):
// when it closed, else when they picked it up, else when the order was made. Collected shows the pickup.
const jobWhen = (o, collected) => (collected
  ? o.picked_up_at || o.created_at
  : (['delivered', 'completed'].includes(o.status) ? o.delivered_at
    : o.status === 'failed' ? o.failed_at
      : o.status === 'returned' ? o.returned_at
        : o.status === 'cancelled' ? o.cancelled_at : null)
    || o.picked_up_at || o.created_at);

const saveBlob = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** The words the jobs sheet needs, in the user's language (the server draws the PDF) */
function driverJobsLabels(lang) {
  const tr = i18nInstance.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  return {
    title: tr('drivers.profile.pdf.title', 'Driver jobs'),
    driver_mobile: tr('runSheet.pdf.driver_mobile', 'Driver Mobile'),
    dated: tr('runSheet.pdf.dated', 'Dated'),
    dated_range: tr('runSheet.pdf.dated_range', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    total_jobs: tr('drivers.profile.pdf.total_jobs', 'Total jobs'),
    total_collect: tr('runSheet.pdf.total_collect', 'Total to collect'),
    jobs_n: tr('drivers.profile.pdf.jobs_n', '{{n}} jobs', { n: ph('n') }),
    job_1: tr('drivers.profile.pdf.job_1', '1 job'),
    delivered_n: tr('drivers.profile.pdf.delivered_n', '{{n}} delivered', { n: ph('n') }),
    failed_n: tr('drivers.profile.pdf.failed_n', '{{n}} failed or returned', { n: ph('n') }),
    cash_n: tr('drivers.profile.pdf.cash_n', '{{amount}} cash', { amount: ph('amount') }),
    empty: tr('drivers.profile.pdf.empty', 'No jobs for this driver on this day.'),
    empty_range: tr('drivers.profile.pdf.empty_range', 'No jobs for this driver in these days.'),
    page: tr('runSheet.pdf.page', 'Page {{n}} of {{total}}', { n: ph('n'), total: ph('total') }),
    filter: {
      all: tr('drivers.profile.f_all', 'All'), hand: tr('drivers.profile.f_hand', 'In hand'),
      collected: tr('drivers.profile.f_collected', 'Collected'), delivered: tr('drivers.profile.f_delivered', 'Delivered'),
      failed: tr('drivers.profile.f_failed', 'Failed or returned'),
    },
    status: Object.fromEntries(Object.entries(STATUS_EN).map(([k, v]) => [k, tr(`orders.status.${k}`, { defaultValue: v })])),
    col: {
      time: tr('drivers.profile.pdf.c_time', 'Time'), order: tr('drivers.profile.c_order', 'Order'),
      status: tr('drivers.profile.c_status', 'Status'), customer: tr('drivers.profile.c_customer', 'Customer'),
      mobile: tr('runSheet.pdf.col.mobile', 'Mobile'), area: tr('runSheet.pdf.col.area', 'Area'),
      zone: tr('drivers.profile.pdf.c_zone', 'Zone'), shipper: tr('runSheet.pdf.col.shipper', 'Shipper'),
      packages: tr('runSheet.pdf.col.packages', 'Packages'), attempt: tr('runSheet.pdf.col.attempt', 'Attempt'),
      collect: tr('runSheet.pdf.col.collect', 'To collect'), fee: tr('drivers.profile.pdf.c_fee', 'Delivery fee'),
      remarks: tr('runSheet.pdf.col.remarks', 'Remarks'), address: tr('runSheet.pdf.col.address', 'Address'),
      reference: tr('runSheet.pdf.col.reference', 'Ref'),
    },
  };
}

export default function DriverProfile({ driverId, refreshKey = 0, onEdit, onResetLogin, onToggleActive, onMove, onRunSheet, onStatus, resettingId, currency: fallbackCur }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const x = useRowText();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'overview';
  const setTab = (k) => setParams(p => { const n = new URLSearchParams(p); if (k === 'overview') n.delete('tab'); else n.set('tab', k); return n; }, { replace: true });

  const [driver, setDriver] = useState(null);
  const [prof, setProf] = useState(null);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  // ?edit=1 (a driver's Edit in Settings › Team and roles) opens the edit sheet once the driver has loaded; the link is cleaned
  useEffect(() => {
    if (!driver || params.get('edit') !== '1') return;
    setParams(p => { const n = new URLSearchParams(p); n.delete('edit'); return n; }, { replace: true });
    onEdit?.(driver);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [a, b] = await Promise.all([api.get(`/drivers/${driverId}`), api.get(`/drivers/${driverId}/profile`)]);
      if (a?.success) setDriver(a.data); else if (a?.status === 404 || /not found/i.test(a?.message || '')) setNotFound(true);
      if (b?.success) setProf(b.data);
      if (!a?.success && !(a?.status === 404)) setError(t('drivers.profile.load_failed', 'This driver did not load. Check your connection and try again.'));
    } catch {
      setError(t('drivers.profile.load_failed', 'This driver did not load. Check your connection and try again.'));
    } finally { setLoading(false); }
  }, [driverId, t]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const cur = prof?.currency || fallbackCur;
  const money = (v) => moneyOf(v, cur);
  const day = (v, opts = { day: 'numeric', month: 'short' }) => (v ? formatServerDate(v, opts, lang) : '');
  const dayOnly = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => {
    if (!s) return '';
    try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { ...opts, timeZone: 'UTC' }).format(new Date(`${String(s).slice(0, 10)}T12:00:00Z`)); } catch { return String(s).slice(0, 10); }
  };
  const statusName = (s) => t(`orders.status.${s}`, { defaultValue: STATUS_EN[s] || s });
  const docName = x.docName;

  if (notFound) {
    return (
      <div className="dpf">
        <Link to="/drivers" className="dpf-back"><NavArrowLeft width={16} height={16} /> {t('drivers.title')}</Link>
        <div className="dpf-empty"><WarningTriangle width={22} height={22} /> {t('drivers.not_found', 'That driver could not be found.')}</div>
      </div>
    );
  }
  if (loading && !driver) {
    return (
      <div className="dpf" aria-busy="true">
        <div className="dpf-skel dpf-skel--head" /><div className="dpf-skel dpf-skel--tabs" /><div className="dpf-skel dpf-skel--body" />
      </div>
    );
  }
  if (!driver) {
    return (
      <div className="dpf">
        <Link to="/drivers" className="dpf-back"><NavArrowLeft width={16} height={16} /> {t('drivers.title')}</Link>
        <div className="dpf-empty" role="alert"><WarningTriangle width={22} height={22} /> {error}
          <button type="button" className="dpf-btn" onClick={load}><Refresh width={15} height={15} /> {t('common.retry', 'Retry')}</button></div>
      </div>
    );
  }

  const facts = prof?.facts || null;
  const active = isActiveDriver(driver);
  const held = facts?.cash?.held || 0;
  const nowSub = x.nowSub(driver, facts);
  const papersN = prof?.papers?.length || 0;
  const tabs = [
    ['overview', t('drivers.profile.tab_overview', 'Overview')],
    ['jobs', t('drivers.profile.tab_jobs', 'Jobs')],
    ['performance', t('drivers.profile.tab_performance', 'Performance')],
    ['cash', t('drivers.profile.tab_cash', 'Cash and pay')],
    ['papers', t('drivers.profile.tab_papers', 'Papers'), papersN],
    ['vehicle', t('drivers.profile.tab_vehicle', 'Vehicle')],
    ['settings', t('drivers.profile.tab_settings', 'Settings')],
  ];
  const subParts = [
    [x.vehicle(driver), driver.vehicle_plate].filter(Boolean).join(' '),
    driver.zone_name
      ? [t('drivers.profile.zone_of', { zone: driver.zone_name, defaultValue: '{{zone}} zone' }),
        otherZoneNames(driver).length ? t('zoneFilter.more', { count: otherZoneNames(driver).length, defaultValue: '+{{count}} more' }) : ''].filter(Boolean).join(' ')
      : t('drivers.zone_history.no_zone', 'No zone'),
    driver.joined_at ? t('drivers.profile.since', { date: dayOnly(driver.joined_at, { month: 'short', year: 'numeric' }), defaultValue: 'since {{date}}' }) : '',
  ].filter(Boolean);

  return (
    <div className="dpf hm-root rp-root">
      <Link to="/drivers" className="dpf-back"><NavArrowLeft width={16} height={16} /> {t('drivers.title')}</Link>

      {/* ── Header ── */}
      <header className="dpf-head">
        <div className="dpf-id">
          <DriverAvatar driver={driver} size={56} />
          <div className="dpf-id-text">
            <div className="dpf-name-row">
              <h1 className="dpf-name">{driver.full_name}</h1>
              <span className={`dpf-chip is-${!active ? 'off' : driver.status === 'offline' ? 'off' : driver.status === 'on_break' ? 'warn' : 'ok'}`}>
                {x.status(driver)}{active && facts?.in_hand > 0 ? ` · ${t('drivers.list.in_hand', { count: facts.in_hand, defaultValue: 'In hand: {{count}}' })}` : ''}
              </span>
              {facts?.rating && <RatingStars rating={facts.rating} size={12} />}
            </div>
            <p className="dpf-sub">{subParts.join(' · ')}{active && nowSub && !(facts?.in_hand > 0) ? ` · ${nowSub}` : ''}</p>
          </div>
        </div>
        <div className="dpf-actions">
          {driver.phone && (
            <a className="dpf-btn" href={`https://wa.me/${waNumber(driver.phone)}`} target="_blank" rel="noopener noreferrer">
              <ChatBubble width={16} height={16} /> {t('drivers.profile.whatsapp', 'WhatsApp')}
            </a>
          )}
          {driver.phone && (
            <a className="dpf-btn icon" href={`tel:${String(driver.phone).replace(/\s+/g, '')}`} title={t('drivers.profile.call', 'Call')} aria-label={t('drivers.profile.call', 'Call')}>
              <Phone width={16} height={16} />
            </a>
          )}
          <button type="button" className="dpf-btn" onClick={() => navigate(`/dispatch?driver_id=${driver.id}`)}>
            <OpenNewWindow width={16} height={16} /> {t('drivers.profile.open_dispatch', 'Open in Dispatch')}
          </button>
          {/* The driver's statement of account: every money move with the balance, any dates (Nov 19 2026) */}
          <button type="button" className="dpf-btn" onClick={() => navigate(`/drivers/${driver.id}/statement`)}>
            <Page width={16} height={16} /> {t('driverStatement.button', 'Statement')}
          </button>
          <button type="button" className="dpf-btn" onClick={() => onEdit(driver)}>
            <EditPencil width={16} height={16} /> {t('common.edit', 'Edit')}
          </button>
          {held > 0 && (
            <button type="button" className={`dpf-btn primary${facts?.cash?.over ? ' is-over' : ''}`} onClick={() => navigate(`/cod?driver=${driver.id}`)}>
              <Cash width={16} height={16} /> {t('drivers.profile.collect', { amount: money(held), defaultValue: 'Collect cash · {{amount}}' })}
            </button>
          )}
        </div>
      </header>

      {/* The licence ended: no new orders until a new one is added (release 1.9c-b, D43) */}
      {facts?.papers?.licence_ended && (
        <div className="dpf-stop" role="status">
          <WarningTriangle width={18} height={18} aria-hidden="true" />
          <span>
            <b>{t('drivers.profile.licence_stop', 'No new orders: the driving licence has ended')}</b>
            {t('drivers.profile.licence_stop_sub', { date: dayOnly(facts.papers.licence_ended), defaultValue: 'It ended on {{date}}. Add the new licence and orders can reach this driver again.' })}
          </span>
          {tab !== 'papers' && <button type="button" className="dpf-btn" onClick={() => setTab('papers')}>{t('drivers.profile.add_new_licence', 'Add the new licence')}</button>}
        </div>
      )}

      {/* ── Tabs ── */}
      <div className="dpf-tabs" role="tablist" aria-label={driver.full_name}>
        {tabs.map(([k, label, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {label}{n ? <span className="dpf-count">{n}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'overview' && <Overview prof={prof} driver={driver} money={money} dayOnly={dayOnly} day={day} statusName={statusName} docName={docName} setTab={setTab} navigate={navigate} />}
      {tab === 'jobs' && <Jobs driverId={driver.id} money={money} day={day} statusName={statusName} navigate={navigate} />}
      {tab === 'performance' && <Performance prof={prof} driverId={driver.id} />}
      {tab === 'cash' && <CashPay prof={prof} driver={driver} money={money} dayOnly={dayOnly} navigate={navigate} />}
      {tab === 'papers' && <Papers driverId={driver.id} papers={prof?.papers || []} docName={docName} dayOnly={dayOnly} onChanged={load} />}
      {tab === 'vehicle' && <Vehicle driver={driver} x={x} onEdit={onEdit} />}
      {tab === 'settings' && <Settings driver={driver} prof={prof} money={money} dayOnly={dayOnly} day={day} x={x} active={active}
        onEdit={onEdit} onResetLogin={onResetLogin} onToggleActive={onToggleActive} onMove={onMove} onRunSheet={onRunSheet} onStatus={onStatus} resettingId={resettingId} />}
    </div>
  );
}

/* ── Overview ─────────────────────────────────────────────────────────── */
function Strip({ items }) {
  return (
    <div className="dpf-strip">
      {items.map(it => (
        <div key={it.key} className="dpf-stat">
          <span className="dpf-stat-k"><i style={{ background: it.dot }} />{it.label}</span>
          <span className={`dpf-stat-v${it.tone ? ` is-${it.tone}` : ''}`}>{it.value}</span>
        </div>
      ))}
    </div>
  );
}

function Rows({ rows }) {
  return (
    <dl className="dpf-rows">
      {rows.filter(Boolean).map(([k, v, tone]) => (
        <div key={k} className="dpf-row"><dt>{k}</dt><dd className={tone ? `is-${tone}` : ''}>{v}</dd></div>
      ))}
    </dl>
  );
}

function useWeekday() {
  const { i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  return (date) => { try { return new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)); } catch { return date; } };
}

function ruleWords(t, r, money, x) {
  if (!r) return '—';
  if (r.type === 'km') return t('driverPay.rule_km', { amount: money(r.rate), vehicle: x.vehicle({ vehicle_type: r.vehicle }), defaultValue: '{{amount}} per km ({{vehicle}})' });
  if (!(Number(r.rate) > 0)) return t('driverPay.rule_none', 'No pay rule');
  return r.type === 'percentage' ? t('driverPay.rule_pct', { rate: Number(r.rate), defaultValue: '{{rate}}% of the fee' })
    : t('driverPay.rule_fixed', { amount: money(r.rate), defaultValue: '{{amount}} per delivery' });
}

function papersChip(t, p, docName, dayOnly) {
  if (p.state === 'rejected') return { text: t('drivers.profile.paper_rejected', 'Rejected'), tone: 'off' };
  if (!p.expiry_date) return { text: t('drivers.profile.paper_no_date', 'No end date'), tone: 'off' };
  if (p.days < 0) return { text: t('drivers.profile.paper_expired', { date: dayOnly(p.expiry_date, { month: 'short', year: 'numeric' }), defaultValue: 'Expired {{date}}' }), tone: 'bad' };
  if (p.days <= 30) return { text: t('drivers.profile.paper_days', { count: p.days, defaultValue: 'Ends in {{count}} days' }), tone: 'warn' };
  return { text: t('drivers.profile.paper_till', { date: dayOnly(p.expiry_date, { month: 'short', year: 'numeric' }), defaultValue: 'Till {{date}}' }), tone: 'ok' };
}

function Overview({ prof, driver, money, dayOnly, day, statusName, docName, setTab, navigate }) {
  const { t } = useTranslation();
  const x = useRowText();
  const weekday = useWeekday();
  if (!prof) return <div className="dpf-empty">{t('drivers.profile.facts_failed', 'Some facts did not load. Try Refresh.')}</div>;
  const m = prof.month;
  const f = prof.facts || {};
  const last30 = prof.days.slice(-30);
  const cashValue = f.cash?.held > 0
    ? (prof.cash_limit ? t('drivers.profile.cash_of', { amount: money(f.cash.held), limit: money(prof.cash_limit), defaultValue: '{{amount}} of {{limit}}' }) : money(f.cash.held))
    : t('drivers.list.cash_none', 'None');
  const strip = [
    { key: 'd', label: t('drivers.profile.s_delivered', 'Deliveries in 30 days'), value: m.delivered.toLocaleString('en-US'), dot: '#2563eb' },
    { key: 'o', label: t('drivers.profile.s_on_time', 'On time'), value: m.on_time_pct == null ? '—' : `${m.on_time_pct}%`, dot: '#16a34a', tone: m.on_time_pct != null && m.on_time_pct < 85 ? 'bad' : '' },
    { key: 'f', label: t('drivers.profile.s_first_try', 'First try'), value: m.first_try_pct == null ? '—' : `${m.first_try_pct}%`, dot: '#16a34a' },
    { key: 'r', label: t('drivers.profile.s_rating', 'Customer rating'), value: f.rating?.count ? t('drivers.profile.rating_from', { avg: Number(f.rating.avg).toFixed(1), count: f.rating.count, defaultValue: '{{avg}} from {{count}}' }) : t('drivers.list.new', 'New'), dot: '#f59e0b', tone: f.rating?.count && f.rating.avg < 4 ? 'bad' : '' },
    { key: 'c', label: t('drivers.profile.s_cash', 'Cash held'), value: cashValue, dot: '#ea580c', tone: f.cash?.over ? 'bad' : '' },
  ];
  const tc = prof.today_card;
  const pay = prof.pay;
  const bonus = pay?.bonus;
  const bonusPct = bonus && bonus.deliveries ? Math.min(100, Math.round(((bonus.done || 0) / bonus.deliveries) * 100)) : 0;
  const recentTone = (s) => STATUS_TONE[s] || 'go';
  return (
    <div className="dpf-overview">
      <Strip items={strip} />
      <div className="dpf-grid">
        <div className="dpf-main">
          <ReportCard title={t('drivers.profile.chart_title', 'Deliveries per day, last 30 days')}
            subtitle={m.best_day ? t('drivers.profile.best_day', { n: m.best_day.delivered, day: weekday(m.best_day.date), date: dayOnly(m.best_day.date, { day: 'numeric', month: 'short' }), defaultValue: 'Best: {{n}} on {{day}}, {{date}}' }) : t('drivers.profile.no_deliveries', 'No deliveries in the last 30 days')}>
            <div className="rp-card-body">
              <ReportChart days={last30} todayLast valueFmt={(v) => String(v)}
                parts={[{ key: 'on_time', label: t('drivers.profile.on_time', 'On time'), color: '#2563eb' }, { key: 'late', label: t('drivers.profile.late', 'Late'), color: '#f59e0b' }]}
                caption={t('drivers.profile.chart_title', 'Deliveries per day, last 30 days')} />
              <p className="dpf-note">{t('drivers.profile.chart_note', { n: m.active_days, defaultValue: 'Delivered on {{n}} of the last 30 days. Days without a bar had no deliveries.' })}</p>
            </div>
          </ReportCard>
          <div className="dpf-pair">
            <section className="dpf-card">
              <h3 className="dpf-over">{t('drivers.profile.where', 'Where they deliver')}</h3>
              {prof.areas.top.length ? (
                <ul className="dpf-list">
                  {prof.areas.top.map(a => <li key={a.name || '-'}><span>{a.name || t('drivers.profile.area_unknown', 'Area not set')}</span><b>{a.n}</b></li>)}
                  {prof.areas.other > 0 && <li><span>{t('drivers.profile.area_other', 'Other areas')}</span><b>{prof.areas.other}</b></li>}
                </ul>
              ) : <p className="dpf-muted">{t('drivers.profile.no_deliveries', 'No deliveries in the last 30 days')}</p>}
            </section>
            <section className="dpf-card">
              <div className="dpf-card-head">
                <h3 className="dpf-over">{t('drivers.profile.recent', 'Recent jobs')}</h3>
                <button type="button" className="dpf-link" onClick={() => setTab('jobs')}>{t('drivers.profile.all_jobs', 'All jobs')}</button>
              </div>
              {prof.recent.length ? (
                <ul className="dpf-list">
                  {prof.recent.map(r => (
                    <li key={r.id}>
                      <button type="button" className="dpf-rowbtn" onClick={() => navigate(`/orders/${r.id}`)}>
                        <span><bdi dir="ltr">{r.order_number}</bdi>{r.area ? ` · ${r.area}` : ''}</span>
                        <b className={`is-${recentTone(r.status)}`}>{statusName(r.status)}{r.status === 'delivered' && r.at ? ` ${day(r.at, { hour: '2-digit', minute: '2-digit' })}` : ''}</b>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="dpf-muted">{t('drivers.profile.no_jobs', 'No jobs yet')}</p>}
            </section>
          </div>
        </div>
        <aside className="dpf-side">
          <section className="dpf-card">
            <h3 className="dpf-over">{t('drivers.profile.today', 'Today')}</h3>
            <Rows rows={[
              [t('drivers.profile.done', 'Done'), tc.given ? t('drivers.list.of', { done: tc.done, given: tc.given, defaultValue: '{{done}} of {{given}}' }) : t('drivers.list.none_today', 'None yet')],
              [t('drivers.profile.in_hand', 'In hand'), String(tc.in_hand)],
              tc.km != null && [t('drivers.profile.driven', 'Driven'), t('drivers.profile.km', { km: tc.km, defaultValue: '{{km}} km' })],
              [t('drivers.profile.next_stop', 'Next stop'), tc.next ? [tc.next.area, tc.next.due ? day(tc.next.due, { hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(' · ') || tc.next.order_number : '—'],
            ]} />
          </section>
          {pay && (
            <section className="dpf-card">
              <h3 className="dpf-over">{t('drivers.profile.pay_week', 'Pay this week')}</h3>
              <Rows rows={[
                [t('drivers.profile.so_far', 'So far'), `${money(pay.earned)}${pay.jobs ? ` · ${t('drivers.profile.jobs_n', { n: pay.jobs, defaultValue: '{{n}} jobs' })}` : ''}`],
                [t('drivers.profile.rule', 'Rule'), ruleWords(t, pay.rule, money, x)],
              ]} />
              {bonus && (
                <div className="dpf-bonus">
                  <span>{t('drivers.profile.bonus', { done: bonus.done ?? 0, target: bonus.deliveries, amount: money(bonus.amount), defaultValue: 'Weekly bonus: {{done}} of {{target}} deliveries for {{amount}}' })}</span>
                  <span className="dpf-prog" aria-hidden="true"><span style={{ width: `${bonusPct}%` }} /></span>
                </div>
              )}
            </section>
          )}
          <section className="dpf-card">
            <div className="dpf-card-head">
              <h3 className="dpf-over">{t('drivers.profile.tab_papers', 'Papers')}</h3>
              <button type="button" className="dpf-link" onClick={() => setTab('papers')}>{prof.papers.length ? t('drivers.profile.manage', 'Manage') : t('drivers.profile.add_paper', 'Add a paper')}</button>
            </div>
            {prof.papers.length ? (
              <ul className="dpf-list">
                {prof.papers.map(p => { const c = papersChip(t, p, docName, dayOnly); return (
                  <li key={p.id}><span>{docName(p.doc_type)}</span><span className={`dpf-chip is-${c.tone}`}>{c.text}</span></li>
                ); })}
              </ul>
            ) : <p className="dpf-muted">{t('drivers.profile.no_papers', 'No papers yet. Add the licence, ID and vehicle papers to get reminders before they end.')}</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

/* ── Jobs ─────────────────────────────────────────────────────────────── */
/**
 * The driver's jobs: the chips (All, In hand, Collected, Delivered, Failed or returned), the days picked, and
 * the two files the team takes away (Nov 21 2026).
 *   dates   ?job_from / ?job_to on GET /orders: the day the driver worked the job on the company's calendar —
 *           when it closed, else when they picked it up, else when the order was made (lib/driver-jobs.js);
 *           Collected counts the pickup day. "Any date" keeps every job, as before.
 *   CSV     GET  /drivers/:id/jobs/export?from&to&filter   one row per job with the full address and the money
 *   PDF     POST /drivers/:id/jobs/pdf { from, to, filter, labels, lang }   a table per day, for printing
 */
function Jobs({ driverId, money, day, statusName, navigate }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const { toasts, showToast } = useToast();
  const [filter, setFilter] = useState('all');
  const [dates, setDates] = useState({ from: '', to: '' });
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState('');
  const today = companyDay(0);

  const fetchPage = useCallback(async (pg, f, d) => {
    setBusy(true); setFailed(false);
    const p = f === COLLECTED
      ? new URLSearchParams({ collected_by: String(driverId), limit: '25', page: String(pg), sort_by: 'picked_up_at', sort_dir: 'desc' })
      : new URLSearchParams({ driver_id: String(driverId), limit: '25', page: String(pg), sort_by: 'created_at', sort_dir: 'desc' });
    if (JOB_FILTERS[f]) p.set('status', JOB_FILTERS[f]);
    if (d?.from) p.set('job_from', d.from);
    if (d?.to) p.set('job_to', d.to);
    try {
      const r = await api.get(`/orders?${p}`);
      if (r?.success) { setRows(prev => (pg === 1 ? r.data || [] : [...prev, ...(r.data || [])])); setTotal(Number(r.pagination?.total) || 0); }
      else setFailed(true);
    } catch { setFailed(true); }
    setBusy(false);
  }, [driverId]);
  useEffect(() => { setPage(1); fetchPage(1, filter, dates); }, [filter, dates, fetchPage]);

  const chips = [['all', t('drivers.profile.f_all', 'All')], ['hand', t('drivers.profile.f_hand', 'In hand')], [COLLECTED, t('drivers.profile.f_collected', 'Collected')], ['delivered', t('drivers.profile.f_delivered', 'Delivered')], ['failed', t('drivers.profile.f_failed', 'Failed or returned')]];

  // The days: a shortcut, or two dates of your own. "Any date" keeps every job
  const RANGES = {
    today: [today, today], yesterday: [addDay(today, -1), addDay(today, -1)], d7: [addDay(today, -6), today],
    d30: [addDay(today, -29), today], month: [`${today.slice(0, 8)}01`, today],
  };
  const range = !dates.from && !dates.to ? '' : (Object.entries(RANGES).find(([, [a, b]]) => a === dates.from && b === dates.to)?.[0] || 'custom');
  const pickRange = (k) => setDates(RANGES[k] ? { from: RANGES[k][0], to: RANGES[k][1] } : { from: '', to: '' });
  const pickDay = (which, v) => setDates(d => {
    const next = { ...d, [which]: v };
    if (next.from && next.to && next.from > next.to) next[which === 'from' ? 'to' : 'from'] = v;
    return next;
  });

  // Both files cover the chip and the days on screen, so what you see is what you get
  const fileQuery = () => {
    const p = new URLSearchParams({ filter: filter === COLLECTED ? 'collected' : filter });
    if (dates.from) p.set('from', dates.from);
    if (dates.to) p.set('to', dates.to);
    return p;
  };
  const cappedText = (kind) => (kind === 'pdf'
    ? t('drivers.profile.jobs_pdf_capped', 'The sheet holds the newest 2,000 jobs. Narrow the days for the rest.')
    : t('drivers.profile.jobs_csv_capped', 'The file holds the newest 20,000 jobs. Narrow the days for the rest.'));

  const exportCsv = async () => {
    setSaving('csv');
    try {
      const r = await fetch(`${API_BASE_URL}/drivers/${driverId}/jobs/export?${fileQuery()}`, { headers: { Authorization: `Bearer ${localStorage.getItem('crm_token') || ''}` } });
      if (!r.ok) throw new Error('export');
      const blob = await r.blob();
      const n = Number(r.headers.get('X-Export-Total')) || 0;
      if (!n) { showToast(t('drivers.profile.jobs_export_empty', 'No jobs in these days, nothing to export'), 'warning'); return; }
      saveBlob(blob, /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'driver-jobs.csv');
      showToast(r.headers.get('X-Export-Capped') === '1' ? cappedText('csv')
        : t('drivers.profile.jobs_exported', { count: n, defaultValue: 'Exported {{count}} jobs' }));
    } catch { showToast(t('drivers.profile.jobs_export_failed', 'The file could not be made. Try again.'), 'error'); }
    finally { setSaving(''); }
  };

  const exportPdf = async () => {
    // A tab opened now, while the click still counts, so the browser doesn't block it; the sheet goes there
    const tab = window.open('', '_blank');
    setSaving('pdf');
    try {
      const body = {
        filter: filter === COLLECTED ? 'collected' : filter, from: dates.from || null, to: dates.to || null,
        labels: driverJobsLabels(lang), lang: pdfLang(lang),
      };
      const r = await fetch(`${API_BASE_URL}/drivers/${driverId}/jobs/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('crm_token') || ''}` },
        body: JSON.stringify(body),
      });
      if (!r.ok || !(r.headers.get('content-type') || '').includes('application/pdf')) throw new Error('pdf');
      const n = Number(r.headers.get('X-Export-Total')) || 0;
      if (!n) { if (tab && !tab.closed) tab.close(); showToast(t('drivers.profile.jobs_export_empty', 'No jobs in these days, nothing to export'), 'warning'); return; }
      const blob = await r.blob();
      const name = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'driver-jobs.pdf';
      const url = URL.createObjectURL(blob);
      if (tab && !tab.closed) { tab.location.href = url; setTimeout(() => URL.revokeObjectURL(url), 60000); }
      else saveBlob(blob, name); // the browser blocked the tab: save it instead
      if (r.headers.get('X-Export-Capped') === '1') showToast(cappedText('pdf'), 'warning');
    } catch {
      if (tab && !tab.closed) tab.close();
      showToast(t('drivers.profile.jobs_sheet_failed', 'The sheet could not be made. Try again.'), 'error');
    } finally { setSaving(''); }
  };

  return (
    <div className="dpf-section">
      <div className="dpf-chips" role="group">
        {chips.map(([k, label]) => <button key={k} type="button" className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
        <span className="dpf-muted">{t('drivers.profile.jobs_total', { n: total.toLocaleString('en-US'), defaultValue: '{{n}} jobs' })}</span>
      </div>

      {/* The days, and the two files for those days */}
      <div className="dpf-jobsbar">
        <div className="dpf-dates">
          <select value={range} onChange={e => pickRange(e.target.value)} aria-label={t('drivers.profile.jobs_dates', 'Days')}>
            <option value="">{t('drivers.profile.any_date', 'Any date')}</option>
            <option value="today">{t('dispatch.list.today', 'Today')}</option>
            <option value="yesterday">{t('ordersPage.yesterday', 'Yesterday')}</option>
            <option value="d7">{t('dispatch.list.d7', 'Last 7 days')}</option>
            <option value="d30">{t('dispatch.list.d30', 'Last 30 days')}</option>
            <option value="month">{t('dispatch.list.month', 'This month')}</option>
            {range === 'custom' && <option value="custom">{t('dispatch.list.custom', 'Chosen dates')}</option>}
          </select>
          <input type="date" value={dates.from} max={today} onChange={e => pickDay('from', e.target.value)} aria-label={t('dispatch.list.from', 'From')} />
          <input type="date" value={dates.to} max={today} onChange={e => pickDay('to', e.target.value)} aria-label={t('dispatch.list.to', 'To')} />
          {range && (
            <button type="button" className="dpf-link" onClick={() => setDates({ from: '', to: '' })}>{t('common.clear', 'Clear')}</button>
          )}
        </div>
        <div className="dpf-jobsacts">
          <button type="button" className="dpf-btn" disabled={!!saving} onClick={exportCsv}>
            <Download width={15} height={15} aria-hidden="true" /> {saving === 'csv' ? t('common.loading', 'Loading…') : t('drivers.profile.jobs_csv', 'Export CSV')}
          </button>
          <button type="button" className="dpf-btn" disabled={!!saving} onClick={exportPdf}>
            <Printer width={15} height={15} aria-hidden="true" /> {saving === 'pdf' ? t('common.loading', 'Loading…') : t('drivers.profile.jobs_pdf', 'PDF sheet')}
          </button>
        </div>
      </div>

      {failed && <div className="dpf-empty" role="alert">{t('drivers.profile.jobs_failed', 'Jobs did not load.')} <button type="button" className="dpf-link" onClick={() => fetchPage(1, filter, dates)}>{t('common.retry', 'Retry')}</button></div>}
      <div className="dpf-card dpf-table-card">
        <div className="dpf-scroll">
          <table className="dpf-table">
            <thead><tr>
              <th>{t('drivers.profile.c_order', 'Order')}</th><th>{t('drivers.profile.c_customer', 'Customer')}</th>
              <th>{t('drivers.profile.c_status', 'Status')}</th><th>{t('drivers.profile.c_when', 'When')}</th><th>{t('drivers.profile.c_cash', 'Cash')}</th>
            </tr></thead>
            <tbody>
              {rows.map(o => (
                <tr key={o.id} tabIndex={0} onClick={() => navigate(`/orders/${o.id}`)} onKeyDown={e => { if (e.key === 'Enter') navigate(`/orders/${o.id}`); }}>
                  <td><b><bdi dir="ltr">{o.order_number}</bdi></b>
                    {o.reference_id && <span className="dpf-cell-sub" dir="ltr">{t('orders.ref_of', { ref: o.reference_id, defaultValue: 'Ref {{ref}}' })}</span>}</td>
                  <td><span className="dpf-cell-main">{o.recipient_name || '—'}</span><span className="dpf-cell-sub">{o.recipient_area || ''}</span></td>
                  <td><span className={`dpf-chip is-${STATUS_TONE[o.status] || 'go'}`}>{statusName(o.status)}</span></td>
                  <td>{day(jobWhen(o, filter === COLLECTED), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{o.payment_method === 'cod' && Number(o.cod_amount) > 0 ? money(o.cod_amount) : <span className="dpf-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!busy && !rows.length && !failed && <p className="dpf-muted dpf-pad">{range ? t('drivers.profile.no_jobs_days', 'No jobs in these days.') : t('drivers.profile.no_jobs_here', 'No jobs here.')}</p>}
        {rows.length < total && (
          <div className="dpf-more">
            <span>{t('drivers.profile.more_jobs', { n: (total - rows.length).toLocaleString('en-US'), defaultValue: '{{n}} more' })}</span>
            <button type="button" className="dpf-btn" disabled={busy} onClick={() => { const n = page + 1; setPage(n); fetchPage(n, filter, dates); }}>{t('drivers.profile.show_more', 'Show more')}</button>
          </div>
        )}
      </div>
      <Toast toasts={toasts} />
    </div>
  );
}

/* ── Performance ──────────────────────────────────────────────────────── */
function Performance({ prof, driverId }) {
  const { t } = useTranslation();
  if (!prof) return <div className="dpf-empty">{t('drivers.profile.facts_failed', 'Some facts did not load. Try Refresh.')}</div>;
  const m = prof.month;
  const strip = [
    { key: 'o', label: t('drivers.profile.s_on_time', 'On time'), value: m.on_time_pct == null ? '—' : `${m.on_time_pct}%`, dot: '#16a34a', tone: m.on_time_pct != null && m.on_time_pct < 85 ? 'bad' : '' },
    { key: 'f', label: t('drivers.profile.s_first_try', 'First try'), value: m.first_try_pct == null ? '—' : `${m.first_try_pct}%`, dot: '#2563eb' },
    { key: 'x', label: t('drivers.profile.s_failed', 'Failed in 30 days'), value: String(m.failed), dot: '#e11d48', tone: m.failed > 0 ? 'bad' : '' },
    { key: 'r', label: t('drivers.profile.s_returned', 'Returned in 30 days'), value: String(m.returned), dot: '#94a3b8' },
  ];
  return (
    <div className="dpf-section">
      <Strip items={strip} />
      <p className="dpf-note">{t('drivers.profile.perf_note', 'On time: delivered by the time promised, else by the scheduled time, else within 3 hours of pick up (the Reports rule). First try: delivered without a failed attempt before.')}</p>
      <ReportCard title={t('drivers.profile.weekly_title', 'Deliveries per week, on time and late')} subtitle={t('drivers.profile.weekly_sub', 'Last 8 weeks')}>
        <div className="rp-card-body">
          <ReportChart days={prof.days} weekly todayLast valueFmt={(v) => String(v)}
            parts={[{ key: 'on_time', label: t('drivers.profile.on_time', 'On time'), color: '#2563eb' }, { key: 'late', label: t('drivers.profile.late', 'Late'), color: '#f59e0b' }, { key: 'failed', label: t('drivers.profile.failed', 'Failed'), color: '#e11d48' }]}
            caption={t('drivers.profile.weekly_title', 'Deliveries per week, on time and late')} />
        </div>
      </ReportCard>
      <section className="dpf-card">
        <h3 className="dpf-over">{t('drivers.profile.reviews', 'Customer reviews')}</h3>
        <DriverReviews driverId={driverId} />
      </section>
    </div>
  );
}

/* ── Cash and pay ─────────────────────────────────────────────────────── */
function CashPay({ prof, driver, money, dayOnly, navigate }) {
  const { t } = useTranslation();
  const x = useRowText();
  if (!prof) return <div className="dpf-empty">{t('drivers.profile.facts_failed', 'Some facts did not load. Try Refresh.')}</div>;
  const c = prof.facts?.cash || { held: 0 };
  const pay = prof.pay;
  const bonus = pay?.bonus;
  return (
    <div className="dpf-pair dpf-section">
      <section className="dpf-card">
        <h3 className="dpf-over">{t('drivers.profile.cash_now', 'Cash held now')}</h3>
        <p className={`dpf-big${c.over ? ' is-bad' : ''}`}>{c.held > 0 ? money(c.held) : t('drivers.list.cash_none', 'None')}</p>
        <Rows rows={[
          c.held > 0 && [t('drivers.profile.cash_orders', 'Orders'), String(c.orders || 0)],
          c.held > 0 && c.oldest_days != null && [t('drivers.profile.cash_oldest', 'Oldest'), c.oldest_days === 0 ? t('drivers.profile.today_word', 'today') : t('drivers.profile.days_ago', { count: c.oldest_days, defaultValue: '{{count}} days ago' })],
          [t('drivers.profile.cash_limit', 'Company limit'), prof.cash_limit ? money(prof.cash_limit) : t('drivers.profile.no_limit', 'No limit set')],
          c.over && [t('drivers.profile.cash_state', 'State'), t('drivers.list.over_limit', 'Over the limit'), 'bad'],
        ]} />
        <div className="dpf-card-acts">
          {c.held > 0 && <button type="button" className="dpf-btn primary" onClick={() => navigate(`/cod?driver=${driver.id}`)}><Cash width={16} height={16} /> {t('drivers.profile.collect_short', 'Collect cash')}</button>}
          <button type="button" className="dpf-btn" onClick={() => navigate(`/cod?driver=${driver.id}`)}>{t('drivers.profile.open_cash', 'Open Driver cash')}</button>
        </div>
      </section>
      <section className="dpf-card">
        <h3 className="dpf-over">{t('drivers.profile.pay_week', 'Pay this week')}</h3>
        {pay ? (
          <>
            <p className="dpf-muted">{pay.week ? t('drivers.profile.week_range', { from: dayOnly(pay.week.from, { day: 'numeric', month: 'short' }), to: dayOnly(pay.week.to, { day: 'numeric', month: 'short' }), pay: dayOnly(pay.week.pay_day, { weekday: 'long', day: 'numeric', month: 'short' }), defaultValue: '{{from}} to {{to}}, paid {{pay}}' }) : ''}</p>
            <Rows rows={[
              [t('drivers.profile.p_jobs', 'Jobs'), String(pay.jobs || 0)],
              [t('drivers.profile.p_earned', 'Earned'), money(pay.earned || 0)],
              [t('drivers.profile.p_added', 'Added'), money(pay.added || 0)],
              [t('drivers.profile.p_taken', 'Taken'), money(pay.taken || 0)],
              pay.owes > 0 ? [t('drivers.profile.p_owes', 'They owe'), money(pay.owes), 'bad'] : [t('drivers.profile.p_to_pay', 'To pay'), money(pay.to_pay || 0)],
              [t('drivers.profile.rule', 'Rule'), ruleWords(t, pay.rule, money, x)],
            ]} />
            {bonus && <p className="dpf-note">{t('drivers.profile.bonus', { done: bonus.done ?? 0, target: bonus.deliveries, amount: money(bonus.amount), defaultValue: 'Weekly bonus: {{done}} of {{target}} deliveries for {{amount}}' })}</p>}
            {pay.closed && <p className="dpf-note">{t('drivers.profile.week_closed', { number: pay.closed.number, defaultValue: 'This week is closed ({{number}}).' })}</p>}
          </>
        ) : <p className="dpf-muted">{t('drivers.profile.pay_failed', 'Pay did not load.')}</p>}
        <div className="dpf-card-acts">
          <button type="button" className="dpf-btn" onClick={() => navigate('/driver-earnings')}>{t('drivers.profile.open_pay', 'Open Driver pay')}</button>
        </div>
      </section>
    </div>
  );
}

/* ── Papers ───────────────────────────────────────────────────────────── */
function Papers({ driverId, papers, docName, dayOnly, onChanged }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState('license');
  const [ends, setEnds] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [askRemove, setAskRemove] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    if (!file) { setErr(t('drivers.profile.paper_need_file', 'Choose a photo or PDF of the paper.')); return; }
    if (file.size > 8 * 1024 * 1024) { setErr(t('drivers.profile.paper_too_big', 'The file is over 8 MB.')); return; }
    setBusy(true); setErr('');
    const r = await api.upload('/driver-documents', file, 'file', { driver_id: String(driverId), doc_type: type, ...(ends ? { expiry_date: ends } : {}) });
    if (r?.success && r.data?.id) {
      // Added by the team: approved straight away
      await api.patch(`/driver-documents/${r.data.id}`, { status: 'approved' }).catch(() => null);
      setAdding(false); setFile(null); setEnds(''); setType('license');
      onChanged();
    } else setErr(r?.message || t('drivers.profile.paper_failed', 'The paper was not saved. Try again.'));
    setBusy(false);
  };
  const review = async (id, status) => { await api.patch(`/driver-documents/${id}`, { status }).catch(() => null); onChanged(); };
  const remove = async (id) => { await api.delete(`/driver-documents/${id}`).catch(() => null); setAskRemove(null); onChanged(); };
  return (
    <div className="dpf-section">
      <div className="dpf-card">
        <div className="dpf-card-head">
          <h3 className="dpf-over">{t('drivers.profile.tab_papers', 'Papers')}</h3>
          {!adding && <button type="button" className="dpf-btn" onClick={() => setAdding(true)}><Upload width={15} height={15} /> {t('drivers.profile.add_paper', 'Add a paper')}</button>}
        </div>
        {adding && (
          <form className="dpf-form" onSubmit={save}>
            <label><span>{t('drivers.profile.paper_type', 'Paper')}</span>
              <select value={type} onChange={e => setType(e.target.value)}>
                {DOC_TYPES.map(k => <option key={k} value={k}>{docName(k)}</option>)}
              </select>
            </label>
            <label><span>{t('drivers.profile.paper_ends', 'Ends on (optional)')}</span>
              <input type="date" value={ends} onChange={e => setEnds(e.target.value)} />
            </label>
            <label className="dpf-file"><span>{t('drivers.profile.paper_file', 'Photo or PDF')}</span>
              <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf" onChange={e => setFile(e.target.files?.[0] || null)} />
            </label>
            {err && <p className="dpf-err" role="alert">{err}</p>}
            <div className="dpf-card-acts">
              <button type="submit" className="dpf-btn primary" disabled={busy}>{busy ? t('common.saving', 'Saving…') : t('drivers.profile.paper_save', 'Save paper')}</button>
              <button type="button" className="dpf-btn" onClick={() => { setAdding(false); setErr(''); }}>{t('common.cancel', 'Cancel')}</button>
            </div>
          </form>
        )}
        {papers.length ? (
          <ul className="dpf-papers">
            {papers.map(p => { const c = papersChip(t, p, docName, dayOnly); return (
              <li key={p.id}>
                <span className="dpf-paper-icon" aria-hidden="true"><Page width={18} height={18} /></span>
                <span className="dpf-paper-text">
                  <b>{docName(p.doc_type)}</b>
                  <span>{p.expiry_date ? t('drivers.profile.paper_ends_on', { date: dayOnly(p.expiry_date), defaultValue: 'Ends {{date}}' }) : t('drivers.profile.paper_no_date', 'No end date')}{p.status === 'pending' ? ` · ${t('drivers.profile.paper_pending', 'Waiting for your check')}` : ''}</span>
                </span>
                <span className={`dpf-chip is-${c.tone}`}>{c.text}</span>
                <span className="dpf-paper-acts">
                  {p.file_url && <a className="dpf-link" href={p.file_url} target="_blank" rel="noopener noreferrer">{t('drivers.profile.paper_view', 'View')}</a>}
                  {p.status === 'pending' && <button type="button" className="dpf-link" onClick={() => review(p.id, 'approved')}><Check width={14} height={14} /> {t('drivers.profile.paper_approve', 'Approve')}</button>}
                  {p.status === 'pending' && <button type="button" className="dpf-link is-bad" onClick={() => review(p.id, 'rejected')}><Xmark width={14} height={14} /> {t('drivers.profile.paper_reject', 'Reject')}</button>}
                  {askRemove === p.id ? (
                    <>
                      <button type="button" className="dpf-link is-bad" onClick={() => remove(p.id)}>{t('drivers.profile.paper_remove_yes', 'Yes, remove')}</button>
                      <button type="button" className="dpf-link" onClick={() => setAskRemove(null)}>{t('common.cancel', 'Cancel')}</button>
                    </>
                  ) : (
                    <button type="button" className="dpf-icon" title={t('drivers.profile.paper_remove', 'Remove')} aria-label={`${t('drivers.profile.paper_remove', 'Remove')}: ${docName(p.doc_type)}`} onClick={() => setAskRemove(p.id)}><Trash width={15} height={15} /></button>
                  )}
                </span>
              </li>
            ); })}
          </ul>
        ) : !adding && <p className="dpf-muted">{t('drivers.profile.no_papers', 'No papers yet. Add the licence, ID and vehicle papers to get reminders before they end.')}</p>}
        <p className="dpf-note">{t('drivers.profile.papers_note', 'Papers ending within 30 days, or ended, show in Needs attention on the Drivers list, and the team gets an email before they end.')}</p>
      </div>
    </div>
  );
}

/* ── Vehicle ──────────────────────────────────────────────────────────── */
function Vehicle({ driver, x, onEdit }) {
  const { t } = useTranslation();
  return (
    <div className="dpf-section">
      <section className="dpf-card dpf-vehicle">
        <VehicleIcon type={driver.vehicle_type} size="lg" />
        <div className="dpf-vehicle-main">
          <h3>{x.vehicle(driver)}</h3>
          {driver.vehicle_plate && <span className="dpf-plate"><bdi dir="ltr">{driver.vehicle_plate}</bdi></span>}
        </div>
        <button type="button" className="dpf-btn" onClick={() => onEdit(driver, 'vehicle')}><EditPencil width={15} height={15} /> {t('drivers.profile.edit_vehicle', 'Edit vehicle')}</button>
      </section>
      <section className="dpf-card">
        <Rows rows={[
          [t('drivers.profile.v_model', 'Model'), driver.vehicle_model || '—'],
          [t('drivers.profile.v_colour', 'Colour'), driver.vehicle_color || '—'],
          [t('drivers.profile.v_licence', 'Licence number'), driver.license_number ? <bdi dir="ltr">{driver.license_number}</bdi> : '—'],
          [t('drivers.profile.v_id', 'ID number'), driver.national_id ? <bdi dir="ltr">{driver.national_id}</bdi> : '—'],
        ]} />
      </section>
    </div>
  );
}

/* ── Settings ─────────────────────────────────────────────────────────── */
function Settings({ driver, prof, money, dayOnly, day, x, active, onEdit, onResetLogin, onToggleActive, onMove, onRunSheet, onStatus, resettingId }) {
  const { t } = useTranslation();
  const own = driver.pay_type && driver.pay_rate != null;
  const rule = prof?.pay?.rule;
  const cover = driver.return_at ? t('drivers.cover_until', { time: day(driver.return_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), defaultValue: 'On cover until {{time}}' }) : null;
  const statuses = ['available', 'busy', 'on_break', 'offline'];
  return (
    <div className="dpf-pair dpf-section">
      <section className="dpf-card">
        <div className="dpf-card-head">
          <h3 className="dpf-over">{t('drivers.profile.work', 'Work')}</h3>
          <button type="button" className="dpf-link" onClick={() => onEdit(driver, 'work')}><EditPencil width={14} height={14} /> {t('common.edit', 'Edit')}</button>
        </div>
        <Rows rows={[
          // Several zones (Nov 17 2026): the main one first, marked
          otherZoneNames(driver).length
            ? [t('drivers.sheet.zones', 'Zones'), [`${driver.zone_name} (${t('drivers.zones_pick.main', 'Main')})`, ...otherZoneNames(driver)].join(', ')]
            : [t('drivers.profile.zone', 'Zone'), driver.zone_name || t('drivers.zone_history.no_zone', 'No zone')],
          cover && [t('drivers.profile.cover', 'Cover'), cover],
          [t('drivers.profile.pay_rule', 'Pay'), `${ruleWords(t, rule, money, x)} · ${own ? t('drivers.profile.own_rule', 'their own rule') : t('drivers.profile.company_rule', 'the company rule')}`],
          [t('drivers.profile.joined', 'Joined'), driver.joined_at ? dayOnly(driver.joined_at) : '—'],
          active && [t('drivers.profile.status', 'Status'), (
            <select className="dpf-select" value={driver.status} onChange={e => onStatus(driver.id, e.target.value)} aria-label={t('drivers.list.change_status', { name: driver.full_name, defaultValue: 'Status of {{name}}' })}>
              {statuses.map(k => <option key={k} value={k}>{t(`drivers.status.${k}`, k)}</option>)}
            </select>
          )],
        ]} />
        <div className="dpf-card-acts">
          {active && <button type="button" className="dpf-btn" onClick={() => onMove(driver)}><MapPin width={15} height={15} /> {t('drivers.move.title', 'Move to zone')}</button>}
          {active && <button type="button" className="dpf-btn" onClick={() => onRunSheet(driver)}><Notes width={15} height={15} /> {t('runSheet.button', 'Run sheet')}</button>}
        </div>
      </section>
      <section className="dpf-card">
        <div className="dpf-card-head">
          <h3 className="dpf-over">{t('drivers.profile.login', 'Login')}</h3>
          <button type="button" className="dpf-link" onClick={() => onEdit(driver, 'contact')}><EditPencil width={14} height={14} /> {t('common.edit', 'Edit')}</button>
        </div>
        <Rows rows={[
          [t('drivers.credentials.username', 'Username'), driver.username ? <bdi dir="ltr" className="dpf-mono">{driver.username}</bdi> : '—'],
          [t('drivers.profile.phone', 'Phone'), driver.phone ? <bdi dir="ltr">{driver.phone}</bdi> : '—'],
          [t('drivers.profile.email', 'Email'), driver.email ? <bdi dir="ltr">{driver.email}</bdi> : '—'],
        ]} />
        <div className="dpf-card-acts">
          {active && (
            <button type="button" className="dpf-btn" disabled={resettingId === driver.id} onClick={() => onResetLogin(driver)}>
              <KeyIcon width={15} height={15} /> {driver.email ? t('drivers.reset_login.resend', 'Resend credentials') : t('drivers.reset_login.action', 'Reset login')}
            </button>
          )}
          <button type="button" className={`dpf-btn${active ? ' danger' : ''}`} onClick={() => onToggleActive(driver)}>
            <Prohibition width={15} height={15} /> {active ? t('drivers.profile.deactivate', 'Deactivate') : t('drivers.profile.reactivate', 'Switch back on')}
          </button>
        </div>
        {driver.notes && (
          <div className="dpf-notes">
            <h3 className="dpf-over">{t('drivers.profile.notes', 'Notes')}</h3>
            <p dir="auto">{driver.notes}</p>
          </div>
        )}
      </section>
    </div>
  );
}
