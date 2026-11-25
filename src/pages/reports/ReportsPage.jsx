/*
 * Reports — Figma "Reports" page (27 Oct 2026). One page, seven tabs; the tab, period, comparison and
 * filters live in the URL so a report can be bookmarked or shared. Data: GET /reports/v2/:tab
 * (routes/reports-v2.js). The old Performance page is the Drivers tab now (/performance redirects).
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AuthContext } from '../../context/AuthContext';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Download, ChevronDown, FileText, Sheet, Mail, Store, Users, MapPin, MapPinned, Package, Banknote, Info, RefreshCw, TriangleAlert,
} from 'lucide-react';
import api from '../../lib/api';
import { Sk, EmptyInline } from '../../components/home/HomeKit';
import { ReportTabs, FilterMenu, Toggle, usePopover, ICON } from '../../components/reports/ReportKit';
import { TAB_VIEWS } from '../../components/reports/tabs';
import ScheduledTab from '../../components/reports/ScheduledTab';
import { buildReportLabels, pdfLang } from '../../components/reports/reportLabels';
import UpgradeModal from '../../components/dashboard/UpgradeModal';
import { useOrderCities, NO_CITY } from '../../lib/orderCities';
import '../Home.css';
import './Reports.css';

const TABS = ['overview', 'deliveries', 'drivers', 'merchants', 'zones', 'finance', 'scheduled'];
const RANGES = ['7d', '30d', '90d', '12m'];
// Release 1.1 (P5): Reports counts cash with drivers and driver pay the way the COD and pay pages do.
// A note says so for 30 days from the release day, so changed numbers don't surprise anyone.
const NUMBERS_CORRECTED_ON = Date.parse('2026-11-09T00:00:00Z');
const NUMBERS_NOTE_UNTIL = NUMBERS_CORRECTED_ON + 30 * 86400000;
// city: the order's emirate or city (Nov 16 2026, the city filter every order list has; names, not ids)
const FILTER_KEYS = ['client_id', 'driver_id', 'zone_id', 'city', 'order_type', 'payment_method'];
const API_URL = import.meta.env.VITE_API_URL || '/api';

/** YYYY-MM-DD of `ms` on the company's calendar */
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
function tzLabel(timeZone) {
  const city = String(timeZone || '').split('/').pop().replace(/_/g, ' ');
  let offset = '';
  try { offset = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value || ''; } catch { /* keep the city */ }
  return { city, offset };
}

/** Saves a file the API generates (CSV/PDF); returns false when the reply is not that file */
async function download(path, fallbackName, expectType, body) {
  const token = localStorage.getItem('crm_token');
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await fetch(`${API_URL}${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes(expectType)) return false;
  const truncated = !!res.headers.get('X-Truncated'); // the server stopped at its row cap
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return truncated ? 'truncated' : true;
}

export default function ReportsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const [params, setParams] = useSearchParams();
  const paramsKey = params.toString();
  // Finance (margin and driver pay) is for admins only; the server refuses it too (release 1.0, Q13)
  const { user } = useContext(AuthContext) || {};
  const seeMoney = user?.role === 'admin' || !!user?.permissions?.platform_owner;
  const visibleTabs = seeMoney ? TABS : TABS.filter(k => k !== 'finance');

  const tab = visibleTabs.includes(params.get('tab')) ? params.get('tab') : 'overview';
  const range = [...RANGES, 'custom'].includes(params.get('range')) ? params.get('range') : '30d';
  const compare = params.get('compare') !== '0';
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map(k => [k, (params.get(k) || '').split(',').filter(Boolean)])), [paramsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = useCallback((changes, { push = false } = {}) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) next.delete(k);
      else next.set(k, Array.isArray(v) ? v.join(',') : String(v));
    }
    if (next.get('tab') === 'overview') next.delete('tab');
    if (next.get('range') === '30d') next.delete('range');
    if (next.get('range') !== 'custom') { next.delete('from'); next.delete('to'); }
    setParams(next, { replace: !push });
  }, [params, setParams]);

  const apiQuery = useMemo(() => {
    const q = new URLSearchParams();
    q.set('range', range);
    if (range === 'custom') { q.set('from', params.get('from') || ''); q.set('to', params.get('to') || ''); }
    if (!compare) q.set('compare', '0');
    for (const k of FILTER_KEYS) if (filters[k].length) q.set(k, filters[k].join(','));
    return q.toString();
  }, [range, compare, filters, paramsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Data per tab; replies are kept for a minute so switching back is instant
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const [reload, setReload] = useState(0);
  const cache = useRef(new Map());
  const reqId = useRef(0);
  useEffect(() => {
    if (tab === 'scheduled') return;
    const key = `${tab}?${apiQuery}`;
    const hit = cache.current.get(key);
    if (hit && Date.now() - hit.at < 60000 && !reload) { setState({ data: hit.data, loading: false, error: null }); return; }
    const id = ++reqId.current;
    setState(s => ({ ...s, loading: true, error: null }));
    api.get(`/reports/v2/${tab}?${apiQuery}`).then((res) => {
      if (id !== reqId.current) return;
      if (res?.success) { cache.current.set(key, { at: Date.now(), data: res.data }); setState({ data: res.data, loading: false, error: null }); }
      else setState(s => ({ ...s, loading: false, error: res?.message || 'error' }));
    }).catch(() => { if (id === reqId.current) setState(s => ({ ...s, loading: false, error: 'network' })); });
  }, [tab, apiQuery, reload]);

  const [options, setOptions] = useState(null);
  const cities = useOrderCities();
  useEffect(() => {
    api.get('/reports/v2/options').then(res => { if (res?.success) setOptions(res.data); }).catch(() => {});
  }, []);

  const data = state.data && state.data.meta?.tab === tab ? state.data : null;
  const meta = data?.meta || state.data?.meta || null;
  const timeZone = meta?.timezone || 'Asia/Dubai';
  const currency = meta?.currency || 'AED';
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [notice, setNotice] = useState(null);

  const linkTo = useCallback((target) => {
    const next = new URLSearchParams(params);
    if (target === 'overview') next.delete('tab'); else next.set('tab', target);
    return `/reports?${next.toString()}`;
  }, [params]);

  const periodLabel = meta ? rangeText(meta.from, meta.to - 1, timeZone, lang, t) : '';
  const ctx = useMemo(() => ({ t, lang, currency, compare, linkTo, periodLabel, seeMoney }), [t, lang, currency, compare, linkTo, periodLabel, seeMoney]);

  const exportCsv = useCallback(async () => {
    setNotice(null);
    const ok = await download(`/reports/v2/export/csv?${apiQuery}`, 'orders.csv', 'text/csv');
    if (!ok) setNotice({ tone: 'danger', text: t('rpt.export.failed', 'The export could not be made. Please try again.') });
    // The file stopped at the server's cap: say so, so nobody takes it for the whole period (Q14)
    else if (ok === 'truncated') setNotice({ tone: 'warning', text: t('rpt.export.truncated', 'This file has the first 50,000 orders only. Pick a shorter period to get the rest.') });
  }, [apiQuery, t]);
  const exportPdf = useCallback(async () => {
    setNotice(null);
    const ok = await download(`/reports/v2/export/pdf?tab=${tab === 'scheduled' ? 'overview' : tab}&${apiQuery}`, 'report.pdf', 'application/pdf',
      { lang: pdfLang(lang), labels: buildReportLabels(lang) });
    if (!ok) setNotice({ tone: 'danger', text: t('rpt.export.failed', 'The export could not be made. Please try again.') });
  }, [apiQuery, tab, lang, t]);

  const [scheduleDraft, setScheduleDraft] = useState(null);
  const scheduleThis = () => { setScheduleDraft({ sections: [tab === 'scheduled' ? 'overview' : tab], filters }); update({ tab: 'scheduled' }, { push: true }); };

  const optionList = (key) => {
    if (!options) return [];
    switch (key) {
      case 'client_id': return options.merchants.map(m => ({ value: String(m.id), label: m.name || '—' }));
      case 'driver_id': return options.drivers.map(d => ({ value: String(d.id), label: d.name, hint: d.active ? null : t('rpt.filters.inactive', 'inactive') }));
      case 'zone_id': return options.zones.map(z => ({ value: String(z.id), label: z.name, hint: z.area }));
      case 'order_type': return options.order_types.map(v => ({ value: v, label: t(`rpt.order_type.${v}`, v) }));
      case 'payment_method': return options.payment_methods.map(v => ({ value: v, label: t(`rpt.payment.${v}`, v) }));
      case 'city': return [...cities.options, ...(cities.hasNone ? [{ value: NO_CITY, label: cities.noneLabel }] : [])];
      default: return [];
    }
  };
  const FILTERS = [
    ['client_id', t('rpt.filters.merchant', 'Merchant'), Store],
    ['driver_id', t('rpt.filters.driver', 'Driver'), Users],
    ['zone_id', t('rpt.filters.zone', 'Zone'), MapPin],
    ['city', cities.label, MapPinned],
    ['order_type', t('rpt.filters.order_type', 'Order type'), Package],
    ['payment_method', t('rpt.filters.payment', 'Payment'), Banknote],
  ];
  const anyFilter = FILTER_KEYS.some(k => filters[k].length);
  const View = TAB_VIEWS[tab];
  const { city, offset } = tzLabel(timeZone);
  const tabs = visibleTabs.map(k => ({ key: k, label: t(`rpt.tabs.${k}`, k.charAt(0).toUpperCase() + k.slice(1)) }));

  return (
    <div className="hm-root rp-root">
      <header className="hm-head rp-head">
        <div className="hm-head-titles">
          <h1 className="hm-title">{t('rpt.title', 'Reports')}</h1>
          <p className="hm-sub">
            {tab === 'scheduled' ? <span>{t('rpt.sched.page_sub', 'Reports emailed to your team on a schedule')}</span> : meta ? (
              <>
                <span className="hm-sub-date">{periodLabel}</span>
                <span className="hm-sub-sep" aria-hidden="true">·</span>
                <span>{meta.compare !== 'none'
                  ? t('rpt.compared_with', 'Compared with {{range}}', { range: rangeText(meta.prev_from, meta.prev_to - 1, timeZone, lang, t) })
                  : t('rpt.not_compared', 'Not compared')}</span>
              </>
            ) : <Sk w={320} h={14} />}
          </p>
        </div>
        {tab !== 'scheduled' && <div className="hm-head-actions">
          <div className="hm-segmented" role="group" aria-label={t('rpt.period', 'Period')}>
            {RANGES.map(r => (
              <button key={r} type="button" className={`hm-segment${range === r ? ' is-active' : ''}`} aria-pressed={range === r} onClick={() => update({ range: r })}>
                {t(`rpt.ranges.${r}`, { '7d': '7 days', '30d': '30 days', '90d': '90 days', '12m': '12 months' }[r])}
              </button>
            ))}
            <CustomRange active={range === 'custom'} meta={meta} timeZone={timeZone} onApply={(from, to) => update({ range: 'custom', from, to })} onPlans={() => setUpgradeOpen(true)} />
          </div>
          <ExportMenu onCsv={exportCsv} onPdf={exportPdf} onSchedule={scheduleThis} tabLabel={tabs.find(x => x.key === tab)?.label} periodLabel={periodLabel} anyFilter={anyFilter} />
        </div>}
      </header>

      {tab !== 'scheduled' && <div className="rp-filters">
        {FILTERS.map(([key, label, Icon]) => (
          <FilterMenu key={key} label={label} Icon={Icon} options={optionList(key)} selected={filters[key]} onApply={(v) => update({ [key]: v })} />
        ))}
        {anyFilter && <button type="button" className="rp-link" onClick={() => update(Object.fromEntries(FILTER_KEYS.map(k => [k, null])))}>{t('rpt.filters.reset', 'Reset filters')}</button>}
        <span className="rp-flex" />
        <Toggle id="rp-compare" checked={compare} onChange={(v) => update({ compare: v ? null : '0' })} label={t('rpt.compare', 'Compare with previous period')} />
      </div>}

      <ReportTabs tabs={tabs} active={tab} onChange={(k) => update({ tab: k }, { push: true })}
        aside={meta ? t('rpt.tz_note', '{{city}} time ({{offset}}) · data up to {{time}}', { city, offset, time: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(new Date(meta.generated_at)) }) : null} />

      {tab !== 'scheduled' && Date.now() < NUMBERS_NOTE_UNTIL && (
        <div className="rp-notice rp-notice--info" role="status">
          <Info size={16} {...ICON} />
          <span>{t('rpt.notice.numbers_corrected', 'Since {{date}}, cash with drivers counts every delivered cash order not settled yet, whatever the period, and driver pay counts on the day it was earned, like the COD and pay pages. Some numbers changed.', { date: fmtDay(NUMBERS_CORRECTED_ON, timeZone, lang, true) })}</span>
        </div>
      )}
      {meta?.clamped && tab !== 'scheduled' && (
        <div className="rp-notice rp-notice--info" role="status">
          <Info size={16} {...ICON} />
          <span>{t('rpt.notice.clamped', 'Your plan keeps {{days}} days of report history, so this report starts on {{date}}.', { days: meta.history_days, date: fmtDay(meta.from, timeZone, lang, true) })}</span>
          <button type="button" className="rp-link" onClick={() => setUpgradeOpen(true)}>{t('rpt.notice.see_plans', 'See plans')}</button>
        </div>
      )}
      {meta?.compare === 'partial' && compare && tab !== 'scheduled' && (
        <div className="rp-notice rp-notice--info" role="status">
          <Info size={16} {...ICON} />
          <span>{t('rpt.notice.partial', 'Part of the previous period is older than your plan keeps, so the comparison covers less time.')}</span>
        </div>
      )}
      {notice && (
        <div className={`rp-notice rp-notice--${notice.tone}`} role="alert"><TriangleAlert size={16} {...ICON} /><span>{notice.text}</span></div>
      )}

      {tab === 'scheduled' ? (
        <ScheduledTab ctx={ctx} options={options} draft={scheduleDraft} onDraftUsed={() => setScheduleDraft(null)} />
      ) : state.error && !data ? (
        <div className="hm-card rp-error">
          <EmptyInline Icon={TriangleAlert} title={t('rpt.error.title', 'This report did not load')} hint={t('rpt.error.hint', 'Check your connection and try again.')} />
          <button type="button" className="hm-btn hm-btn--secondary hm-btn--sm rp-self-center" onClick={() => setReload(x => x + 1)}><RefreshCw size={16} {...ICON} /><span>{t('rpt.error.retry', 'Try again')}</span></button>
        </div>
      ) : !data ? (
        <ReportSkeleton />
      ) : (
        <div className={`hm-body rp-body${state.loading ? ' is-busy' : ''}`} aria-busy={state.loading}>
          <View d={data} ctx={ctx} onExportCsv={exportCsv} />
          {tab === 'overview' && data.kpis.cur.orders === 0 && !anyFilter && range !== 'custom' && <StartRow ctx={ctx} onSchedule={scheduleThis} />}
        </div>
      )}

      {upgradeOpen && <UpgradeModal onClose={() => setUpgradeOpen(false)} reason={null} />}
    </div>
  );
}

function CustomRange({ active, meta, timeZone, onApply, onPlans }) {
  const { t } = useTranslation();
  const { open, setOpen, ref } = usePopover();
  const today = isoDay(Date.now(), timeZone);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(today);
  useEffect(() => {
    if (!open) return;
    setFrom(meta ? isoDay(meta.from, timeZone) : today);
    setTo(meta ? isoDay(meta.to - 1, timeZone) : today);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [y, m] = today.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const prevM = m === 1 ? 12 : m - 1; const prevY = m === 1 ? y - 1 : y;
  const back3 = new Date(Date.UTC(y, m - 1, Number(today.slice(8)) - 89)).toISOString().slice(0, 10);
  const picks = [
    ['this_month', t('rpt.custom.this_month', 'This month'), `${y}-${pad(m)}-01`, today],
    ['last_month', t('rpt.custom.last_month', 'Last month'), `${prevY}-${pad(prevM)}-01`, `${prevY}-${pad(prevM)}-${pad(lastDay(prevY, prevM))}`],
    ['last_3', t('rpt.custom.last_3_months', 'Last 3 months'), back3, today],
    ['this_year', t('rpt.custom.this_year', 'This year'), `${y}-01-01`, today],
  ];
  const valid = from && to && from <= to && to <= today;
  const keeps = meta?.history_days;
  return (
    <div className="rp-pop-anchor" ref={ref}>
      <button type="button" data-trigger className={`hm-segment${active ? ' is-active' : ''}`} aria-pressed={active} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {t('rpt.ranges.custom', 'Custom')}
      </button>
      {open && (
        <div className="rp-pop rp-pop--range" role="dialog" aria-label={t('rpt.custom.title', 'Custom range')}>
          <p className="rp-pop-title">{t('rpt.custom.title', 'Custom range')}</p>
          <div className="rp-picks">
            {picks.map(([k, label, f, tt]) => (
              <button key={k} type="button" className={`rp-pick${from === f && to === tt ? ' is-active' : ''}`} onClick={() => { setFrom(f); setTo(tt); }}>{label}</button>
            ))}
          </div>
          <div className="rp-dates">
            <label><span>{t('rpt.custom.from', 'From')}</span><input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} /></label>
            <label><span>{t('rpt.custom.to', 'To')}</span><input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          {keeps && keeps < 3650 && (
            <div className="rp-plan-note">
              <Info size={16} {...ICON} />
              <span>
                {t('rpt.custom.history', 'Your plan keeps {{days}} days of report history.', { days: keeps })}{' '}
                <button type="button" className="rp-link" onClick={() => { setOpen(false); onPlans(); }}>{t('rpt.notice.see_plans', 'See plans')}</button>
              </span>
            </div>
          )}
          <div className="rp-pop-foot">
            <button type="button" className="hm-btn hm-btn--secondary hm-btn--sm" onClick={() => setOpen(false)}>{t('rpt.custom.cancel', 'Cancel')}</button>
            <button type="button" className="hm-btn hm-btn--primary hm-btn--sm" disabled={!valid} onClick={() => { onApply(from, to); setOpen(false); }}>{t('rpt.custom.apply', 'Apply')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ExportMenu({ onCsv, onPdf, onSchedule, tabLabel, periodLabel, anyFilter, disabled }) {
  const { t } = useTranslation();
  const { open, setOpen, ref } = usePopover();
  const [busy, setBusy] = useState(null);
  const run = (key, fn) => async () => { setBusy(key); try { await fn(); } finally { setBusy(null); setOpen(false); } };
  return (
    <div className="rp-pop-anchor" ref={ref}>
      <button type="button" data-trigger className="hm-btn hm-btn--primary hm-btn--md" disabled={disabled} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <Download size={18} {...ICON} /><span>{t('rpt.export.button', 'Export')}</span><ChevronDown size={18} {...ICON} />
      </button>
      {open && (
        <div className="rp-pop rp-pop--menu rp-pop--end" role="menu">
          <div className="rp-pop-head">
            <span className="rp-pop-title">{t('rpt.export.title', 'Export {{tab}}', { tab: tabLabel })}</span>
            <span className="hm-caption">{periodLabel} · {anyFilter ? t('rpt.export.filtered', 'with your filters') : t('rpt.export.no_filters', 'no filters')}</span>
          </div>
          <button type="button" role="menuitem" className="rp-menu-item" onClick={run('pdf', onPdf)} disabled={!!busy}>
            <span className="rp-menu-tile"><FileText size={16} {...ICON} /></span>
            <span className="rp-menu-text"><strong>{t('rpt.export.pdf', 'PDF report')}</strong><span>{busy === 'pdf' ? t('rpt.export.making', 'Making the file…') : t('rpt.export.pdf_hint', 'Charts and tables, ready to share')}</span></span>
          </button>
          <button type="button" role="menuitem" className="rp-menu-item" onClick={run('csv', onCsv)} disabled={!!busy}>
            <span className="rp-menu-tile"><Sheet size={16} {...ICON} /></span>
            <span className="rp-menu-text"><strong>{t('rpt.export.csv', 'CSV data')}</strong><span>{busy === 'csv' ? t('rpt.export.making', 'Making the file…') : t('rpt.export.csv_hint', 'One row per order, opens in Excel')}</span></span>
          </button>
          <span className="rp-menu-sep" />
          <button type="button" role="menuitem" className="rp-menu-item" onClick={() => { setOpen(false); onSchedule(); }}>
            <span className="rp-menu-tile"><Mail size={16} {...ICON} /></span>
            <span className="rp-menu-text"><strong>{t('rpt.export.schedule', 'Email this on a schedule')}</strong><span>{t('rpt.export.schedule_hint', 'Daily, weekly or monthly')}</span></span>
          </button>
        </div>
      )}
    </div>
  );
}

function StartRow({ ctx, onSchedule }) {
  const { t } = ctx;
  const items = [
    [Package, t('rpt.tabs.deliveries', 'Deliveries'), t('rpt.start.deliveries', 'Outcomes, reasons for failed deliveries and your busiest hours')],
    [Users, t('rpt.tabs.drivers', 'Drivers'), t('rpt.start.drivers', 'Leaderboard, grades, speed and the cash each driver holds')],
    [Store, t('rpt.tabs.merchants', 'Merchants'), t('rpt.start.merchants', 'Volume, success rate and revenue for each merchant')],
    [MapPin, t('rpt.tabs.zones', 'Zones'), t('rpt.start.zones', 'Where you deliver most, and how fast')],
    [Banknote, t('rpt.tabs.finance', 'Finance'), t('rpt.start.finance', 'Revenue, driver pay, cash on delivery and things to check')],
  ].filter(([Icon]) => Icon !== Banknote || ctx.seeMoney);
  return (
    <div className="rp-row rp-row-8-4">
      <section className="hm-card rp-card">
        <div className="hm-card-head"><div className="hm-card-titles"><h2 className="hm-card-title">{t('rpt.start.title', 'What each report shows')}</h2><p className="hm-card-sub">{t('rpt.start.sub', 'Every tab fills in from your orders, no setup needed')}</p></div></div>
        <ul className="rp-start-list">
          {items.map(([Icon, title, body]) => (
            <li key={title}><span className="rp-insight-tile rp-tone--brand"><Icon size={16} {...ICON} /></span><span className="rp-insight-text"><span className="rp-insight-title">{title}</span><span className="rp-insight-body">{body}</span></span></li>
          ))}
        </ul>
      </section>
      <section className="hm-card rp-card">
        <div className="hm-card-head"><div className="hm-card-titles"><h2 className="hm-card-title">{t('rpt.start.email_title', 'Get this report by email')}</h2><p className="hm-card-sub">{t('rpt.start.email_sub', 'Ready before your first order')}</p></div></div>
        <div className="rp-card-body rp-start-email">
          <span className="rp-insight-tile rp-tone--brand rp-tile-lg"><Mail size={20} {...ICON} /></span>
          <p className="rp-start-email-title">{t('rpt.start.email_head', 'Start each day with a summary')}</p>
          <p className="rp-note">{t('rpt.start.email_body', 'We can email this overview to you and your team every morning. Emails begin once orders come in.')}</p>
          <button type="button" className="hm-btn hm-btn--secondary hm-btn--sm rp-self-start" onClick={onSchedule}><Mail size={16} {...ICON} /><span>{t('rpt.start.email_cta', 'Set up a daily email')}</span></button>
        </div>
      </section>
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="hm-body rp-body rp-skeleton" aria-hidden="true">
      <div className="hm-kpis rp-kpis">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="hm-tile"><div className="hm-tile-top"><Sk w={84} h={10} /><Sk w={18} h={18} r={4} /></div><Sk w={92} h={26} r={8} /><div className="hm-tile-bottom"><Sk w={56} h={20} r={10} /><Sk w={76} h={10} /></div></div>
        ))}
      </div>
      <div className="rp-row rp-row-8-4">
        <div className="hm-card rp-sk-card"><Sk w={160} h={14} /><Sk w={260} h={10} /><div className="rp-sk-bars">{Array.from({ length: 30 }, (_, i) => <Sk key={i} w="100%" h={150 + ((i * 37) % 90)} r={4} />)}</div></div>
        <div className="hm-card rp-sk-card">{Array.from({ length: 4 }, (_, i) => <div key={i} className="rp-sk-line"><Sk w={32} h={32} r={8} /><div><Sk w={150} h={12} /><Sk w="100%" h={10} /></div></div>)}</div>
      </div>
      <div className="rp-row rp-row-3">
        {Array.from({ length: 3 }, (_, k) => <div key={k} className="hm-card rp-sk-card"><Sk w={140} h={14} />{Array.from({ length: 5 }, (_, i) => <div key={i} className="rp-sk-line"><Sk w={24} h={24} r={12} /><div><Sk w={140} h={12} /><Sk w="100%" h={6} r={3} /></div></div>)}</div>)}
      </div>
    </div>
  );
}
