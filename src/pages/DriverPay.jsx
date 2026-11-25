/**
 * DriverPay: Cashflow › Driver pay (/driver-earnings, release 2.1f-a; Figma "Simplify · Cashflow" C7 188:1497;
 * docs/simplify-2026-11/DRIVERPAY.md D108 to D117).
 *  - The week, Monday to Sunday, paid on the company's pay day (D108): the page opens on the latest week whose pay day
 *    has come; ‹ › moves between weeks. A week can be closed from its pay day on.
 *  - The number cards moved to Pulse (docs/pulse-2026-11); Claims (N) in the header opens the expense claims waiting
 *    (?claims=1 opens them once, from Pulse).
 *  - Pay rules: the company's rule (per delivery or % of the fee), per pickup, COD %, the pay day; Change (admins).
 *  - One row per driver: jobs, earned, added (bonus, expenses, credits), taken (shorts, fines, advances), to pay, or
 *    the week's closing. A row opens the Close the week panel: every line, the cash the driver holds (left to Driver
 *    cash unless taken from this pay, D109), earnings from before closings started (D117), how it is paid, Close and
 *    pay, Add bonus, fine, expense or advance (admins, D115), and after closing the PDF, WhatsApp and Undo.
 *  - Close the week (header): every driver with pay at once, one closing each.
 * Pay is paid only by closing a week (D110). The old tabs stay at /driver-earnings?view=old.
 * Release 2.1f-b (D111 to D114): the rules add a rate per km for each vehicle type and a weekly bonus; the panel shows the
 * rule each line was paid by; Claims (N) counts the claims waiting for an admin (with the receipt photo,
 * approved or rejected here; staff add claims, an admin's own is approved as made); an advance can be paid back over
 * weeks, and a cash advance names the hub whose cash it leaves.
 */
import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, EditPencil, Xmark, Page, NavArrowLeft, NavArrowRight, Plus, Check, Camera } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import HubPick, { useHubNeeded } from '../components/warehouses/HubPick';
import { download, closingPdfLabels } from '../components/driver-earnings/DriverClosing';
import { pdfLang } from '../components/reports/reportLabels';
import { CashflowHeader } from './CashflowOverview';
import useModalA11y from '../hooks/useModalA11y';
import './DriverPay.css';

const METHODS = ['bank_transfer', 'cash', 'other'];
const CATEGORIES = ['fuel', 'toll', 'parking', 'maintenance', 'other'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const VEHICLES = ['motorcycle', 'bicycle', 'car', 'van', 'truck'];
const num = (v) => Number(String(v ?? '').replace(',', '.'));
const FIRST_ROWS = 12;
const ui = (lang) => (String(lang || 'en').split('-')[0] === 'en' ? 'en-GB' : String(lang || 'en').split('-')[0]);
const dayDate = (day) => new Date(`${day}T12:00:00Z`);
const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (v) => DAY_RE.test(String(v || '')) && addDays(String(v), 0) === String(v);
// The days the server is asked for: a week by one of its days, or any dates (Nov 18 2026) by from and to
const periodParams = (w) => (w.custom ? { from: w.from, to: w.to } : { week: w.from });

export default function DriverPay({ fallback = null }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = user?.role === 'admin';
  const cur = tenant?.currency || 'AED';
  const money = (v) => `${cur} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const short = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const { toasts, showToast } = useToast();

  const [week, setWeek] = useState(null);       // a day in the week shown (null: the page's default)
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [rules, setRules] = useState(null);
  const [savingRules, setSavingRules] = useState(false);
  const [closeAll, setCloseAll] = useState(false);
  const [claimsOpen, setClaimsOpen] = useState(false);
  // ?claims=1 (Pulse's Expense claims card) opens the claims once the week has loaded; the link is cleaned so it opens once
  const [params, setParams] = useSearchParams();
  const [claimsLink, setClaimsLink] = useState(false);
  // Any dates instead of a week (owner, Nov 18 2026): ?from=&to= keeps them on reload; null = by week. One day at a time (owner,
  // Nov 23 2026: "close daily"): ?day= is { from: day, to: day, day: true }, the same period on the server
  const [range, setRange] = useState(() => {
    const dy = params.get('day');
    if (realDay(dy)) return { from: dy, to: dy, day: true };
    const f = params.get('from'), to = params.get('to');
    return realDay(f) && realDay(to) && f <= to ? { from: f, to } : null;
  });
  const [draft, setDraft] = useState(range);
  useEffect(() => {
    if (params.get('claims') == null) return;
    if (params.get('claims') === '1') setClaimsLink(true);
    setParams(p => { const n = new URLSearchParams(p); n.delete('claims'); return n; }, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = useRef(false); // a driver chosen by a tap: on phones the panel is below the list, so it scrolls into view
  const pick = (id) => { picked.current = true; setSelected(id); };
  useEffect(() => {
    if (!picked.current || !selected) return;
    picked.current = false;
    if (window.innerWidth < 1100) setTimeout(() => document.querySelector('.dpy-panel')?.scrollIntoView({ block: 'start' }), 120);
  }, [selected]);

  const load = useCallback(async (w = week) => {
    try {
      const r = await api.get('/driver-settlements/week', { params: range ? { from: range.from, to: range.to } : { week: w || undefined } });
      if (r?.success) { setData(r.data); setFailed(false); }
      // A server without the week reads "week" as a closing number
      else if (r?.message === 'Closing not found') setMissing(true);
      else setFailed(true);
    } catch { setFailed(true); }
    setLoading(false);
  }, [week, range]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => data?.rows || [], [data]);
  const open = rows.filter(r => !r.closed);
  // The panel opens on the first driver with pay
  useEffect(() => {
    if (!data) return;
    if (selected && rows.some(r => r.driver_id === selected)) return;
    setSelected((open.find(r => r.to_pay > 0.004) || rows[0])?.driver_id || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  useEffect(() => {
    if (!claimsLink || !data) return;
    setClaimsLink(false);
    if (data.cards?.claims?.count > 0) setClaimsOpen(true);
  }, [claimsLink, data]);

  const [exporting, setExporting] = useState(false); // the Export is asking for the expenses

  if (missing && fallback) return fallback;

  const fmtDay = (day, o = { day: 'numeric', month: 'short' }) => { try { return new Intl.DateTimeFormat(`${ui(lang)}-u-nu-latn`, { ...o, timeZone: 'UTC' }).format(dayDate(day)); } catch { return day; } };
  const weekText = (w) => {
    if (!w) return '';
    // One day (driver_pay_cycle daily or on_handover): the day itself, not "X to X"
    if (w.daily || (w.custom && w.from === w.to)) return fmtDay(w.from, { weekday: 'long', day: 'numeric', month: 'short' });
    if (w.custom) {
      // Any dates: the year shows when the two days are in different years, or not this year
      const year = w.from.slice(0, 4) !== w.to.slice(0, 4) || w.to.slice(0, 4) !== String(new Date().getFullYear()) ? { year: 'numeric' } : {};
      return t('driverPay.week_range', { from: fmtDay(w.from, { day: 'numeric', month: 'short', ...year }), to: fmtDay(w.to, { day: 'numeric', month: 'short', ...year }), defaultValue: '{{from}} to {{to}}' });
    }
    return t('driverPay.week_range', { from: fmtDay(w.from, { weekday: 'short', day: 'numeric', ...(w.from.slice(5, 7) !== w.to.slice(5, 7) ? { month: 'short' } : {}) }),
      to: fmtDay(w.to, { weekday: 'short', day: 'numeric', month: 'short' }), defaultValue: '{{from}} to {{to}}' });
  };
  const payDayText = (w) => (w ? fmtDay(w.pay_day, { weekday: 'long', day: 'numeric', month: 'short' }) : '');
  const vehicleText = (v) => t(`drivers.vehicle.${v}`, v ? v.charAt(0).toUpperCase() + v.slice(1) : '');
  const ruleText = (r) => {
    if (!r) return '';
    if (r.type === 'km') return t('driverPay.rule_km', { amount: `${cur} ${short(r.rate)}`, vehicle: vehicleText(r.vehicle), defaultValue: '{{amount}} per km ({{vehicle}})' });
    const main = r.type === 'percentage' ? t('driverPay.rule_pct', { rate: short(r.rate), defaultValue: '{{rate}}% of the fee' })
      : t('driverPay.rule_fixed', { amount: `${cur} ${short(r.rate)}`, defaultValue: '{{amount}} per delivery' });
    return Number(r.rate) > 0 ? main : t('driverPay.rule_none', 'No pay rule');
  };
  const weekdayName = (n) => { try { return new Intl.DateTimeFormat(`${ui(lang)}-u-nu-latn`, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 1 + ((n + 7) % 7)))); } catch { return String(n); } };
  const c = data?.cards;
  const w = data?.week;
  const sel = rows.find(r => r.driver_id === selected) || null;
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);

  const kindText = (x) => (x.kind === 'bonus' && x.rule?.t === 'week_bonus'
    ? t('driverPay.kind.week_bonus', { count: x.rule.n, defaultValue: 'Weekly bonus, {{count}} deliveries' }) : {
    bonus: t('driverPay.kind.bonus', 'Bonus'), incentive: t('driverPay.kind.incentive', 'Incentive'), extra: t('driverPay.kind.extra', 'Extra pay'), tip: t('driverPay.kind.tip', 'Tip'),
    expense: x.category ? t(`driverClosing.category.${x.category}`, x.category) : t('driverPay.kind.expense', 'Expense'),
    credit: t('driverPay.kind.credit', 'Credit'), carried: t('driverPay.kind.carried', 'From the last closing'), fine: t('driverPay.kind.fine', 'Fine'),
    short: t('driverPay.kind.short', 'Short cash'), deduction: t('driverPay.kind.deduction', 'Deduction'), advance: t('driverPay.kind.advance', 'Advance'),
    cash: t('driverPay.kind.cash', 'Cash held'),
  }[x.kind] || x.kind);
  const cell = (part, sign) => (part.total > 0.004
    ? <><b className={sign === '+' ? 'pos' : 'neg'}>{sign}{short(part.total)}</b><div className="dpy-muted">{part.items.length > 1 ? t('driverPay.n_items', { label: kindText(part.main), count: part.items.length - 1, defaultValue: '{{label}} and {{count}} more' }) : kindText(part.main)}</div></>
    : <span className="dpy-muted">0</span>);

  const openRules = () => setRules({
    type: data.rules.type === 'percentage' ? 'percentage' : 'fixed', rate: String(data.rules.rate || ''), pickup: String(data.rules.pickup || ''), cod: String(data.rules.cod_pct || ''), payDay: data.rules.pay_day,
    km: Object.fromEntries(VEHICLES.map(v => [v, data.rules.km_rates?.[v] ? String(data.rules.km_rates[v]) : ''])),
    bonusAmount: data.rules.weekly_bonus ? String(data.rules.weekly_bonus.amount) : '', bonusCount: data.rules.weekly_bonus ? String(data.rules.weekly_bonus.deliveries) : '',
  });
  const saveRules = async () => {
    const rate = num(rules.rate), pickup = num(rules.pickup || 0), cod = num(rules.cod || 0);
    if (rulesProblem(rules)) return;
    // Per km for each vehicle type, and the weekly bonus (release 2.1f-b, D111): blank = none
    const km = Object.fromEntries(VEHICLES.filter(v => num(rules.km[v]) > 0).map(v => [v, num(rules.km[v])]));
    const bonus = num(rules.bonusAmount) > 0 && num(rules.bonusCount) >= 1 ? { amount: num(rules.bonusAmount), deliveries: num(rules.bonusCount) } : null;
    setSavingRules(true);
    try {
      const r = await api.put('/settings', { settings: { driver_earning_type: rules.type, driver_earning_rate: String(rate), driver_pickup_earning: String(pickup), driver_earning_cod_pct: String(cod), driver_pay_day: String(rules.payDay),
        driver_km_rates: km, driver_weekly_bonus: bonus } });
      if (r?.success) { setRules(null); showToast(t('driverPay.rules_saved', 'Pay rules saved'), 'success'); load(); }
      else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setSavingRules(false);
  };

  // The Export: a line per driver, then every expense spent on these days with its note (Velora, Nov 19 2026: "show the
  // expense notes in the export"), the ones the company paid too, and where each one stands; plus the open ones from earlier
  // days that a driver's pay here takes (D109), so the Added column adds up (exporting: above, a hook)
  const exportCsv = async () => {
    if (exporting || !w) return;
    setExporting(true);
    let exps = null;
    try {
      const [r, e] = await Promise.all([
        api.get('/driver-settlements/expenses', { params: { from: w.from, to: w.to, limit: 5000 } }),
        api.get('/driver-settlements/expenses', { params: { open: 1, from: '2000-01-01', to: addDays(w.from, -1), limit: 5000 } }),
      ]);
      if (r?.success && e?.success) {
        const openRows = new Set(rows.filter(x => !x.closed).map(x => Number(x.driver_id)));
        const earlier = (e.data || []).filter(x => x.paid_by === 'driver' && (x.status == null || x.status === 'approved') && openRows.has(Number(x.driver_id)))
          .map(x => ({ ...x, earlier: true }));
        exps = [...(r.data || []).filter(x => !x.voided_at), ...earlier];
      }
    } catch { exps = null; }
    setExporting(false);
    if (!exps) { showToast(t('driverClosing.export_failed', 'Couldn’t make the file. Please try again.'), 'error'); return; }
    const head = ['Driver', 'Rule', 'Jobs', 'Earned', 'Added', 'Taken', 'To pay', 'Driver owes', 'Cash held', 'Closing'];
    const lines = rows.map(r => [r.name, ruleText(r.rule), r.jobs, r.earned, r.added.total, r.taken.total, r.to_pay, r.owes, r.cash_held.total, r.closed?.number || '']);
    const CAT = { fuel: 'Fuel', toll: 'Toll', parking: 'Parking', maintenance: 'Maintenance', other: 'Other' };
    const where = (x) => (x.earlier ? 'In this pay, from an earlier day' : x.status === 'pending' ? 'Waiting for an admin'
      : x.paid_by === 'company' ? 'Paid by the company, not in the pay'
        : x.settlement_id ? `In closing DS-${x.settlement_id}` : 'Open, paid at the next closing');
    exps.sort((a, b) => String(a.driver_name || '').localeCompare(String(b.driver_name || '')) || String(a.spent_on).localeCompare(String(b.spent_on)) || a.id - b.id);
    const expLines = exps.map(x => [x.driver_name || '', String(x.spent_on || '').slice(0, 10), CAT[x.category] || x.category || '', x.paid_by === 'company' ? 'The company' : 'The driver',
      Math.round((Number(x.amount) || 0) * 100) / 100, x.notes || '', x.reference || '', where(x)]);
    const table = [head, ...lines, [], [`Expenses ${w.from} to ${w.to}`], ['Driver', 'Day', 'What for', 'Paid by', 'Amount', 'Note', 'Reference', 'Status'],
      ...(expLines.length ? expLines : [['No expenses on these days']])];
    // Every text is quoted; one a spreadsheet would run as a formula (= + - @) starts with '
    const cell = (v) => { if (typeof v === 'number') return String(v); const s = String(v ?? ''); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const csv = String.fromCharCode(0xFEFF) + table.map(l => l.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `driver-pay-${w?.from || 'week'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const toClose = open.filter(r => r.to_pay > 0.004 || r.owes > 0.004);
  const go = (n) => { setLoading(true); setSelected(null); setWeek(addDays(w.from, (w?.daily ? 1 : 7) * n)); };
  const today = data?.today || new Date().toISOString().slice(0, 10);
  // By week or any dates; the dates go in the link so a reload keeps them
  const applyRange = (next) => {
    setLoading(true); setSelected(null); setRange(next); setDraft(next);
    setParams(p => {
      const n = new URLSearchParams(p);
      ['from', 'to', 'day'].forEach(k => n.delete(k));
      if (next?.day) n.set('day', next.from); else if (next) { n.set('from', next.from); n.set('to', next.to); }
      return n;
    }, { replace: true });
  };
  const byDates = () => applyRange(range && !range.day ? range : { from: `${today.slice(0, 8)}01`, to: today });
  // By day: today first, then a day back or ahead (not past today); a company already paid every day has its days as the default
  const dayMode = !!range?.day;
  const cycleDay = !!data?.rules?.cycle && data.rules.cycle !== 'weekly';
  const byDay = () => applyRange(range?.day ? range : { from: today, to: today, day: true });
  const goDay = (n) => { const d = addDays(range.from, n); if (d <= today) applyRange({ from: d, to: d, day: true }); };
  const byWeek = () => applyRange(null);
  const draftBad = draft && (!realDay(draft.from) || !realDay(draft.to) || draft.from > draft.to);
  const setDay = (k, v) => {
    const next = { ...draft, [k]: v };
    setDraft(next);
    if (realDay(next.from) && realDay(next.to) && next.from <= next.to && (next.from !== range?.from || next.to !== range?.to)) applyRange(next);
  };
  const custom = !!w?.custom;
  const oneDay = !!w && w.from === w.to;

  return (
    <div className="cfo dpy">
      <Toast toasts={toasts} />
      <CashflowHeader current="/driver-earnings" actions={(<>
        {c?.claims?.count > 0 && (
          <button type="button" className="dpy-btn" onClick={() => setClaimsOpen(true)} aria-haspopup="dialog"
            title={t('driverPay.claims_btn_hint', { amount: money(c.claims.amount), defaultValue: '{{amount}} waiting for an admin' })}>
            {t('driverPay.claims_btn', { count: c.claims.count, defaultValue: 'Claims ({{count}})' })}
          </button>
        )}
        <button type="button" className="dpy-btn" onClick={exportCsv} disabled={!rows.length || exporting}><Download width={16} height={16} /> {t('cashflowOverview.export', 'Export')}</button>
        {isAdmin && <button type="button" className="dpy-btn primary" onClick={() => setCloseAll(true)} disabled={!w?.can_close || !toClose.length}>{oneDay ? t('driverPay.close_day', 'Close the day') : custom ? t('driverPay.close_period', 'Close these dates') : t('driverPay.close_week', 'Close the week')}</button>}
      </>)} />

      {w && (
        <div className="dpy-weekbar">
          <div className="dpy-seg" role="group" aria-label={t('driverPay.period_mode', 'Pay period')}>
            {!cycleDay && <button type="button" className={dayMode ? 'on' : ''} aria-pressed={dayMode} onClick={byDay}>{t('driverPay.mode_day', 'By day')}</button>}
            <button type="button" className={!range ? 'on' : ''} aria-pressed={!range} onClick={byWeek}>{cycleDay ? t('driverPay.mode_day', 'By day') : t('driverPay.mode_week', 'By week')}</button>
            <button type="button" className={range && !dayMode ? 'on' : ''} aria-pressed={!!range && !dayMode} onClick={byDates}>{t('driverPay.mode_dates', 'Choose dates')}</button>
          </div>
          {range && draft && !dayMode ? (<>
            <div className="dpy-dates">
              <label>{t('driverPay.from', 'From')}<input type="date" value={draft.from} max={today} onChange={e => setDay('from', e.target.value)} aria-invalid={!!draftBad} /></label>
              <label>{t('driverPay.to', 'To')}<input type="date" value={draft.to} max={today} onChange={e => setDay('to', e.target.value)} aria-invalid={!!draftBad} /></label>
            </div>
            <div className="dpy-when"><b>{weekText(w)}</b><span className={draftBad ? 'dpy-warn' : 'dpy-muted'}>{draftBad ? t('driverPay.range_bad', 'Choose a From day on or before the To day')
              : w.can_close ? t('driverPay.close_any', 'Can be closed now') : t('driverPay.closes_from', { date: payDayText(w), defaultValue: 'Can be closed from {{date}}' })}</span></div>
          </>) : (<>
            <button type="button" className="dpy-icon" onClick={() => (dayMode ? goDay(-1) : go(-1))} aria-label={oneDay ? t('driverPay.prev_day', 'The day before') : t('driverPay.prev_week', 'The week before')}><NavArrowLeft width={18} height={18} /></button>
            <div className="dpy-when"><b>{weekText(w)}</b><span className="dpy-muted">{w.can_close ? (dayMode || w.daily ? t('driverPay.close_any', 'Can be closed now') : t('driverPay.pay_day_on', { date: payDayText(w), defaultValue: 'Pay day {{date}}' })) : t('driverPay.closes_from', { date: payDayText(w), defaultValue: 'Can be closed from {{date}}' })}</span></div>
            <button type="button" className="dpy-icon" onClick={() => (dayMode ? goDay(1) : go(1))} disabled={dayMode && w.from >= today} aria-label={oneDay ? t('driverPay.next_day', 'The day after') : t('driverPay.next_week', 'The week after')}><NavArrowRight width={18} height={18} /></button>
          </>)}
        </div>
      )}

      {data && (
        <section className="dpy-rules" aria-label={t('driverPay.rules', 'Pay rules')}>
          <b>{t('driverPay.rules', 'Pay rules')}</b>
          <span className="dpy-chip">{ruleText(data.rules)}</span>
          {data.rules.pickup > 0 && <span className="dpy-chip">{t('driverPay.rule_pickup', { amount: `${cur} ${short(data.rules.pickup)}`, defaultValue: '{{amount}} per pickup' })}</span>}
          {data.rules.cod_pct > 0 && <span className="dpy-chip">{t('driverPay.rule_cod', { rate: short(data.rules.cod_pct), defaultValue: '{{rate}}% of the COD' })}</span>}
          {VEHICLES.filter(v => data.rules.km_rates?.[v] > 0).map(v => (
            <span key={v} className="dpy-chip">{t('driverPay.rule_km_chip', { vehicle: vehicleText(v), amount: `${cur} ${short(data.rules.km_rates[v])}`, defaultValue: '{{vehicle}}: {{amount}} per km' })}</span>
          ))}
          {data.rules.weekly_bonus && <span className="dpy-chip">{t('driverPay.rule_bonus', { amount: `${cur} ${short(data.rules.weekly_bonus.amount)}`, count: data.rules.weekly_bonus.deliveries, defaultValue: '{{amount}} bonus at {{count}} deliveries a week' })}</span>}
          {/* How this company settles pay (Settings › Cashflow rules): the pay day only matters on the weekly one */}
          <span className="dpy-chip">{data.rules.cycle === 'daily' ? t('driverPay.rule_daily', 'Paid every day')
            : data.rules.cycle === 'on_handover' ? t('driverPay.rule_handover', 'Paid at the hand in')
              : t('driverPay.rule_pay_day', { day: weekdayName(data.rules.pay_day), defaultValue: 'Paid every {{day}}' })}</span>
          {isAdmin && <button type="button" className="dpy-link" onClick={openRules}><EditPencil width={14} height={14} /> {t('payouts.change', 'Change')}</button>}
        </section>
      )}

      {failed && <div className="dpy-error" role="alert">{t('driverPay.load_failed', 'Couldn’t load driver pay.')} <button type="button" className="dpy-link" onClick={() => load()}>{t('common.retry', 'Retry')}</button></div>}

      <div className="dpy-main">
        <section className="dpy-card">
          {loading ? <div className="dpy-muted dpy-pad">{t('common.loading', 'Loading…')}</div>
            : !rows.length ? (
              <div className="dpy-empty"><b>{oneDay ? t('driverPay.none_title_day', 'No pay on this day') : custom ? t('driverPay.none_title_dates', 'No pay in these dates') : t('driverPay.none_title', 'No pay this week')}</b><p>{oneDay ? t('driverPay.none_sub_day', 'Deliveries, pickups, bonuses and expenses of the day show here, ready to close.') : custom ? t('driverPay.none_sub_dates', 'Deliveries, pickups, bonuses and expenses of these dates show here, ready to close.') : t('driverPay.none_sub', 'Deliveries, pickups, bonuses and expenses of the week show here, ready to close on the pay day.')}</p></div>
            ) : (<>
              <div className="dpy-scroll">
                <table className="dpy-table">
                  <thead>
                    <tr>
                      <th>{t('driverPay.col.driver', 'Driver')}</th>
                      <th className="num">{t('driverPay.col.jobs', 'Jobs')}</th>
                      <th className="num">{t('driverPay.col.earned', 'Earned')}</th>
                      <th>{t('driverPay.col.added', 'Added')}</th>
                      <th>{t('driverPay.col.taken', 'Taken')}</th>
                      <th className="num">{t('driverPay.col.to_pay', 'To pay')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(r => (
                      <tr key={r.driver_id} className={r.driver_id === selected ? 'on' : ''} onClick={() => pick(r.driver_id)}>
                        <td>
                          <div className="dpy-who">
                            <span className="dpy-avatar" aria-hidden="true">{String(r.name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase()}</span>
                            <div><button type="button" className="dpy-name" onClick={(e) => { e.stopPropagation(); pick(r.driver_id); }}>{r.name}</button>
                              <div className="dpy-muted">{ruleText(r.rule)}</div></div>
                          </div>
                        </td>
                        <td className="num">{r.jobs}</td>
                        <td className="num">{short(r.earned)}</td>
                        <td>{cell(r.added, '+')}</td>
                        <td>{cell(r.taken, '−')}</td>
                        <td className="num">{r.closed
                          ? <span className="dpy-status good">{t('driverPay.closed_short', { number: r.closed.number, defaultValue: 'Closed · {{number}}' })}</span>
                          : r.owes > 0.004 ? <span className="dpy-owes">{t('driverPay.owes', { amount: money(r.owes), defaultValue: 'Owes {{amount}}' })}</span>
                            : <b>{money(r.to_pay)}</b>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length > FIRST_ROWS && (
                <div className="dpy-more">
                  <span>{showAll ? '' : t('driverPay.more', { count: rows.length - FIRST_ROWS, amount: money(rows.slice(FIRST_ROWS).reduce((s, r) => s + (r.closed ? 0 : r.to_pay), 0)), defaultValue: '{{count}} more drivers · {{amount}}' })}</span>
                  <button type="button" className="dpy-link" onClick={() => setShowAll(v => !v)}>{showAll ? t('payouts.show_less', 'Show less') : t('payouts.show_all', 'Show all')}</button>
                </div>
              )}
            </>)}
        </section>

        {sel && w && (
          <WeekPanel key={`${sel.driver_id}-${w.from}-${w.to}`} onPickRange={applyRange} t={t} lang={lang} row={sel} week={w} weekText={weekText} payDayText={payDayText} money={money} short={short}
            kindText={kindText} ruleText={ruleText} fmtDay={fmtDay} isAdmin={isAdmin} cur={cur} showToast={showToast} onChanged={() => load()} />
        )}
      </div>

      <p className="dpy-foot">{t('driverPay.footer', 'Pay is paid by closing the week: each closing is a statement the driver gets, and its cash is in the hub’s cash.')}
        {' '}<Link className="dpy-inline" to="/driver-earnings?view=old">{t('driverPay.old_view', 'Earnings, statements and past closings')}</Link></p>

      {rules && <RulesDialog t={t} cur={cur} value={rules} setValue={setRules} saving={savingRules} weekdayName={weekdayName} vehicleText={vehicleText} onCancel={() => !savingRules && setRules(null)} onSave={saveRules} />}
      {claimsOpen && data && <ClaimsDialog t={t} list={data.claims || []} money={money} fmtDay={fmtDay} isAdmin={isAdmin} showToast={showToast} onClose={() => setClaimsOpen(false)} onChanged={() => load()} />}
      {closeAll && w && <CloseAllDialog t={t} list={toClose} week={w} weekText={weekText} money={money} onClose={() => setCloseAll(false)} showToast={showToast} onDone={() => { setCloseAll(false); load(); }} />}
    </div>
  );
}

/** One driver's week: every line, the cash held, the earlier earnings, how it is paid, closing; then its closing */
function WeekPanel({ onPickRange, t, lang, row, week, weekText, payDayText, money, short, kindText, ruleText, fmtDay, isAdmin, cur, showToast, onChanged }) {
  const [opts, setOpts] = useState({ takeCash: false, earlier: false });
  const [d, setD] = useState(null);
  const [form, setForm] = useState({ method: 'bank_transfer', reference: '', hub: '' });
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(null);
  const [closing, setClosing] = useState(null);
  const [undo, setUndo] = useState(null);       // the reason, while undoing
  const [dismiss, setDismiss] = useState(false);
  const hubNeeded = useHubNeeded();

  const load = useCallback(async () => {
    const r = await api.get(`/driver-settlements/week/${row.driver_id}`, { params: { ...periodParams(week), take_cash: opts.takeCash ? '1' : undefined, earlier: opts.earlier ? '1' : undefined } }).catch(() => null);
    if (r?.success) setD(r.data);
  }, [row.driver_id, week.from, week.to, week.custom, opts]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!row.closed) { setClosing(null); return; }
    api.get(`/driver-settlements/${row.closed.id}`).then(r => r?.success && setClosing(r.data)).catch(() => {});
  }, [row.closed]);

  const name = row.name;
  // Lines from before rules were kept: today's rule
  const rate = (k) => (row.rule?.type === 'fixed' && k === 'delivery' ? row.rule.rate : k === 'pickup' ? row.rule?.pickup : null);
  // Deliveries and pickups grouped by the rule each was paid by (release 2.1f-b, D111): per km, a fixed amount, % of the fee
  const jobs = useMemo(() => {
    const groups = new Map();
    const today = (k) => { const x = rate(k); return x == null ? null : { t: k === 'pickup' ? 'pickup' : 'fixed', r: x }; };
    for (const l of d?.lines || []) {
      if (l.kind !== 'delivery' && l.kind !== 'pickup') continue;
      // A line from before rules were kept counts at today's rule, with the lines paid the same way
      const r = l.rule ? (l.rule.t === 'fixed' && l.rule.nokm ? { t: 'fixed', r: l.rule.r } : l.rule) : today(l.kind);
      const key = `${l.kind}|${r?.t || ''}|${r?.r ?? ''}`;
      const g = groups.get(key) || { key, kind: l.kind, rule: r, n: 0, km: 0, est: false, amount: 0 };
      g.n += 1; g.amount += -Number(l.amount) || 0;
      if (r?.t === 'km') { g.km += Number(r.km) || 0; if (r.est) g.est = true; }
      groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'delivery' ? -1 : 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, row.rule]);
  const jobText = (g) => {
    const r = g.rule;
    const amt = (v) => `${cur} ${short(v)}`;
    if (r?.t === 'km') return t('driverPay.line_km', { count: g.n, km: short(Math.round(g.km * 100) / 100), rate: amt(r.r), defaultValue: '{{count}} deliveries · {{km}} km × {{rate}}' });
    if (r?.t === 'pct') return t('driverPay.line_delivery_pct', { count: g.n, rate: short(r.r), defaultValue: '{{count}} deliveries at {{rate}}% of the fee' });
    const k = g.kind;
    const each = r && (r.t === 'fixed' || r.t === 'pickup') ? r.r : rate(k);
    return each != null
      ? t(`driverPay.line_${k}_rate`, { count: g.n, rate: amt(each), defaultValue: k === 'delivery' ? '{{count}} deliveries × {{rate}}' : '{{count}} pickups × {{rate}}' })
      : t(`driverPay.line_${k}`, { count: g.n, defaultValue: k === 'delivery' ? '{{count}} deliveries' : '{{count}} pickups' });
  };
  const methodText = (m) => t(`driverClosing.method.${m}`, { bank_transfer: 'Bank transfer', cash: 'Cash', other: 'Other' }[m] || m);
  const net = d ? d.net : 0;
  const pay = Math.max(0, -net), owes = Math.max(0, net);
  const custom = !!week.custom;
  const oneDay = week.from === week.to; // By day, or a company paid every day
  const canClose = isAdmin && !row.closed && week.can_close && d && !d.overlap && !(form.method === 'cash' && hubNeeded && !form.hub && Math.abs(net) > 0.004);

  const close = async () => {
    if (!canClose) return;
    setBusy(true);
    try {
      const r = await api.post(`/driver-settlements/week/${row.driver_id}/close`, { ...periodParams(week), take_cash: opts.takeCash, earlier: opts.earlier, method: form.method,
        reference: form.reference.trim() || undefined, token: d.token, ...(form.method === 'cash' && form.hub ? { warehouse_id: Number(form.hub) } : {}) });
      if (r?.success) { showToast(oneDay ? t('driverPay.closed_toast_day', { name, number: r.data.number, defaultValue: 'Day closed for {{name}} · {{number}}' }) : custom ? t('driverPay.closed_toast_dates', { name, number: r.data.number, defaultValue: 'Dates closed for {{name}} · {{number}}' }) : t('driverPay.closed_toast', { name, number: r.data.number, defaultValue: 'Week closed for {{name}} · {{number}}' }), 'success'); onChanged(); }
      else { showToast(r?.code === 'CHANGED' ? t('driverPay.changed', 'Something changed since. The lines are updated: check them and close again.') : (r?.message || t('driverPay.close_failed', 'Couldn’t close the week.')), 'error'); load(); }
    } catch { showToast(t('driverPay.close_failed', 'Couldn’t close the week.'), 'error'); }
    setBusy(false);
  };
  const pdf = async () => {
    const ok = await download(`/driver-settlements/${row.closed.id}/pdf`, 'closing.pdf', 'application/pdf', { labels: closingPdfLabels(lang), lang: pdfLang(lang) }).catch(() => false);
    if (!ok) showToast(t('driverClosing.export_failed', 'Couldn’t make the file. Please try again.'), 'error');
  };
  const whatsapp = () => {
    const amt = closing ? Math.abs(Number(closing.amount_received) || 0) : 0;
    const text = t('driverPay.wa_text', { name, week: weekText(week), amount: money(amt), number: row.closed.number, defaultValue: 'Hello {{name}}, your pay for {{week}} is closed: {{amount}}. Statement {{number}}.' });
    const phone = String(row.phone || '').replace(/\D/g, '');
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  const doUndo = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/driver-settlements/${row.closed.id}/void`, { reason: undo.trim() || undefined });
      if (r?.success) { showToast(t('driverPay.undone', 'Closing undone: the week is open again'), 'success'); setUndo(null); onChanged(); }
      else showToast(r?.message || t('driverPay.undo_failed', 'Couldn’t undo it.'), 'error');
    } catch { showToast(t('driverPay.undo_failed', 'Couldn’t undo it.'), 'error'); }
    setBusy(false);
  };
  const doDismiss = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/driver-settlements/earlier/${row.driver_id}/dismiss`, {});
      if (r?.success) { setDismiss(false); showToast(t('driverPay.dismissed', 'Marked paid outside the system'), 'success'); onChanged(); load(); }
      else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setBusy(false);
  };

  return (
    <aside className="dpy-panel" aria-label={oneDay ? t('driverPay.close_for_day', { name, defaultValue: 'Close the day for {{name}}' }) : custom ? t('driverPay.close_for_dates', { name, defaultValue: 'Close these dates for {{name}}' }) : t('driverPay.close_for', { name, defaultValue: 'Close the week for {{name}}' })}>
      <h2>{row.closed ? (custom || oneDay ? t('driverPay.dates_of', { name, defaultValue: 'Pay of {{name}}' }) : t('driverPay.week_of', { name, defaultValue: 'The week of {{name}}' }))
        : oneDay ? t('driverPay.close_for_day', { name, defaultValue: 'Close the day for {{name}}' }) : custom ? t('driverPay.close_for_dates', { name, defaultValue: 'Close these dates for {{name}}' }) : t('driverPay.close_for', { name, defaultValue: 'Close the week for {{name}}' })}</h2>
      <p className="dpy-muted">{weekText(week)}{!row.closed && ` · ${t('driverPay.paid_by', { method: methodText(form.method).toLowerCase(), defaultValue: 'paid by {{method}}' })}`}
        {' · '}<Link className="dpy-inline small" to={`/drivers/${row.driver_id}/statement`}>{t('driverStatement.link', 'Statement of account')}</Link></p>

      {row.closed ? (<>
        <div className="dpy-box">
          <div className="dpy-kv"><span>{t('driverPay.closed_as', { number: row.closed.number, defaultValue: 'Closed · {{number}}' })}</span><b>{money(Math.abs(row.closed.amount_received))}</b></div>
          <p className="dpy-muted">{row.closed.amount_received < 0 ? t('driverPay.paid_with', { method: methodText(row.closed.method || 'other').toLowerCase(), defaultValue: 'Paid to the driver by {{method}}' })
            : row.closed.amount_received > 0 ? t('driverPay.received_with', { method: methodText(row.closed.method || 'other').toLowerCase(), defaultValue: 'Received from the driver by {{method}}' }) : t('driverPay.nothing_paid', 'Nothing to pay')}</p>
          {closing?.carried_forward ? <p className="dpy-muted">{t('driverPay.carried_next', { amount: money(Math.abs(closing.carried_forward)), defaultValue: '{{amount}} carried to the next week' })}</p> : null}
          {closing?.period && <p className="dpy-muted">{t('driverPay.period_line', { d: closing.period.deliveries, p: closing.period.pickups, f: closing.period.failed, cod: money(closing.period.cod.total),
            defaultValue: 'Deliveries {{d}} · Pickups {{p}} · Failed {{f}} · COD taken {{cod}}' })}</p>}
        </div>
        {closing?.company_expenses?.length > 0 && <CompanyPaid t={t} list={closing.company_expenses} money={money} fmtDay={fmtDay} />}
        <div className="dpy-actions">
          <button type="button" className="dpy-btn" onClick={pdf}><Page width={15} height={15} /> PDF</button>
          {row.phone && <button type="button" className="dpy-btn" onClick={whatsapp}>{t('payouts.send_whatsapp', 'Send on WhatsApp')}</button>}
          {isAdmin && closing?.can_void && undo == null && <button type="button" className="dpy-btn ghost" onClick={() => setUndo('')}>{t('driverPay.undo', 'Undo')}</button>}
        </div>
        {undo != null && (
          <div className="dpy-inlineform">
            <label>{t('driverPay.undo_reason', 'Why undo it?')}<input value={undo} onChange={e => setUndo(e.target.value)} maxLength={255} disabled={busy} autoFocus /></label>
            <div className="dpy-actions">
              <button type="button" className="dpy-btn" onClick={() => setUndo(null)} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
              <button type="button" className="dpy-btn primary" onClick={doUndo} disabled={busy}>{t('driverPay.undo_confirm', 'Undo the closing')}</button>
            </div>
          </div>
        )}
        <p className="dpy-note">{custom ? t('driverPay.lock_note_dates', { name, defaultValue: '{{name}} got a notice in the driver app. Closed dates are locked; only the latest closing can be undone by an admin.' }) : t('driverPay.lock_note', { name, defaultValue: '{{name}} got a notice in the driver app. A closed week is locked; only the latest closing can be undone by an admin.' })}</p>
      </>) : !d ? <p className="dpy-muted">{t('common.loading', 'Loading…')}</p> : (<>
        <div className="dpy-box">
          {jobs.map(g => (
            <div key={g.key} className="dpy-kv"><span>{jobText(g)}{g.est ? <small> · {t('driverPay.km_estimated', 'some distances estimated')}</small> : null}</span><b>{short(Math.round(g.amount * 100) / 100)}</b></div>
          ))}
          {d.added.items.map((x, i) => (
            <div key={`a${i}`} className="dpy-kv"><span>{kindText(x)}{x.order_number ? <small> · <bdi>{x.order_number}</bdi></small> : null}
              {x.note && x.rule?.t !== 'week_bonus' ? <small> · {x.note}</small> : null}
              {x.photo_url ? <> · <a className="dpy-inline small" href={x.photo_url} target="_blank" rel="noopener noreferrer">{t('driverPay.receipt', 'Receipt')}</a></> : null}</span>
              <b className="pos">+ {short(x.amount)}</b></div>
          ))}
          {d.taken.items.map((x, i) => (
            <div key={`t${i}`} className="dpy-kv"><span>{kindText(x)}{x.order_number ? <small> · <bdi>{x.order_number}</bdi></small> : null}
              {x.note ? <small> · {x.note}</small> : null}
              {x.repay ? <small className="dpy-sub">{t('driverPay.repay_part', { now: money(x.repay.now), total: money(x.repay.total), left: money(x.repay.left_after), defaultValue: '{{now}} of {{total}} this week, {{left}} left after' })}</small> : null}</span>
              <b className="neg">− {short(x.amount)}</b></div>
          ))}
          {d.empty && <p className="dpy-muted">{oneDay ? t('driverPay.nothing_open_day', 'Nothing open on this day') : custom ? t('driverPay.nothing_open_dates', 'Nothing open in these dates') : t('driverPay.nothing_open', 'Nothing open this week')}</p>}
          <div className="dpy-kv total"><span>{owes > 0.004 ? t('driverPay.driver_owes', 'The driver owes') : t('driverPay.to_pay', 'To pay')}</span><b>{money(owes > 0.004 ? owes : pay)}</b></div>
          {d.before_week > 0 && <p className="dpy-muted">{oneDay ? t('driverPay.before_day', { count: d.before_week, defaultValue: 'Includes {{count}} open lines from earlier days' }) : custom ? t('driverPay.before_dates', { count: d.before_week, defaultValue: 'Includes {{count}} open lines from before these dates' }) : t('driverPay.before_week', { count: d.before_week, defaultValue: 'Includes {{count}} open lines from earlier weeks' })}</p>}
        </div>

        {/* Some of these days are in another closing already: close from the day after it */}
        {d.overlap && (
          <div className="dpy-flag warn">
            <b>{t('driverPay.overlap', { from: fmtDay(d.overlap.from), to: fmtDay(d.overlap.to), number: d.overlap.number, defaultValue: '{{from}} to {{to}} is in closing {{number}} already' })}</b>
            {d.overlap.next_day <= week.to
              ? <button type="button" className="dpy-link" onClick={() => onPickRange({ from: d.overlap.next_day, to: week.to })}>{t('driverPay.overlap_pick', { from: fmtDay(d.overlap.next_day), to: fmtDay(week.to), defaultValue: 'Close {{from}} to {{to}} instead' })}</button>
              : <span className="dpy-muted">{t('driverPay.overlap_later', 'Choose dates after it.')}</span>}
          </div>
        )}

        {d.company_expenses?.length > 0 && <CompanyPaid t={t} list={d.company_expenses} money={money} fmtDay={fmtDay} />}

        {d.claims_waiting?.length > 0 && (
          <ClaimList t={t} list={d.claims_waiting} money={money} fmtDay={fmtDay} isAdmin={isAdmin} showToast={showToast} title={t('driverPay.claims_waiting', { count: d.claims_waiting.length, defaultValue: 'Claims waiting ({{count}})' })}
            onChanged={() => { onChanged(); load(); }} />
        )}

        {(d.earlier.count > 0 || opts.earlier) && (
          <div className="dpy-flag">
            <b>{t('driverPay.earlier', { amount: money(d.earlier.total), count: d.earlier.count, defaultValue: '{{amount}} earned in {{count}} jobs before closings started' })}</b>
            <label className="dpy-switch"><span>{t('driverPay.earlier_pay', 'Pay them in this closing')}</span>
              <input type="checkbox" role="switch" checked={opts.earlier} onChange={e => setOpts(o => ({ ...o, earlier: e.target.checked }))} disabled={busy} /></label>
            {isAdmin && !opts.earlier && (dismiss
              ? <span className="dpy-confirm">{t('driverPay.dismiss_q', 'Mark them paid outside the system?')} <button type="button" className="dpy-link" onClick={doDismiss} disabled={busy}>{t('driverPay.dismiss_yes', 'Yes, mark them')}</button> <button type="button" className="dpy-link" onClick={() => setDismiss(false)}>{t('cod.cancel', 'Cancel')}</button></span>
              : <button type="button" className="dpy-link" onClick={() => setDismiss(true)}>{t('driverPay.dismiss', 'They were paid outside the system')}</button>)}
          </div>
        )}

        {d.cash_held.total > 0.004 && (
          <div className="dpy-flag warn">
            <b>{t('driverPay.holds', { name, amount: money(d.cash_held.total), defaultValue: '{{name}} still holds {{amount}} in cash' })}</b>
            <label className="dpy-switch"><span>{t('driverPay.take_cash', 'Take it from this pay instead of collecting')}</span>
              <input type="checkbox" role="switch" checked={opts.takeCash} onChange={e => setOpts(o => ({ ...o, takeCash: e.target.checked }))} disabled={busy} /></label>
            <span className="dpy-muted">{t('driverPay.take_cash_hint', 'Best: collect it at the hub first, then pay in full.')} <Link className="dpy-inline" to="/cod">{t('driverPay.collect_cash', 'Collect cash')}</Link></span>
          </div>
        )}

        {isAdmin && (
          <div className="dpy-payform">
            <label>{t('cod.merchants.method', 'Paid by')}
              <select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))} disabled={busy}>
                {METHODS.map(m => <option key={m} value={m}>{methodText(m)}</option>)}
              </select>
            </label>
            <label>{t('cod.merchants.reference', 'Reference, optional')}
              <input value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} maxLength={100} disabled={busy} />
            </label>
            {form.method === 'cash' && <HubPick t={t} value={form.hub || ''} onChange={v => setForm(f => ({ ...f, hub: v }))} disabled={busy} />}
          </div>
        )}
        <div className="dpy-actions">
          {isAdmin ? (
            <button type="button" className="dpy-btn primary grow" onClick={close} disabled={busy || !canClose}>
              <Check width={15} height={15} /> {owes > 0.004 ? t('driverPay.close_collect', { amount: money(owes), defaultValue: 'Close and collect {{amount}}' })
                : pay > 0.004 ? t('driverPay.close_pay', { amount: money(pay), defaultValue: 'Close and pay {{amount}}' }) : oneDay ? t('driverPay.close_day', 'Close the day') : custom ? t('driverPay.close_period', 'Close these dates') : t('driverPay.close_only', 'Close the week')}
            </button>
          ) : <p className="dpy-muted">{oneDay ? t('driverPay.admins_close_day', 'An admin closes the day.') : custom ? t('driverPay.admins_close_dates', 'An admin closes these dates.') : t('driverPay.admins_close', 'An admin closes the week.')}</p>}
        </div>
        {!week.can_close && <p className="dpy-warn">{t('driverPay.closes_from', { date: payDayText(week), defaultValue: 'Can be closed from {{date}}' })}</p>}
        {/* Admins add anything; staff add an expense claim, which waits for an admin (D113, D115) */}
        <div className="dpy-add" role="group" aria-label={t('driverPay.add_label', 'Add to this week')}>
          {(isAdmin ? ['bonus', 'fine', 'expense', 'advance'] : ['expense']).map(k => (
            <button key={k} type="button" className="dpy-btn small" onClick={() => setAdding(k)} disabled={busy}><Plus width={14} height={14} /> {!isAdmin && k === 'expense' ? t('driverPay.add.claim', 'Expense claim') : t(`driverPay.add.${k}`, { bonus: 'Bonus', fine: 'Fine', expense: 'Expense', advance: 'Advance' }[k])}</button>
          ))}
        </div>
        <p className="dpy-note">{custom ? t('driverPay.close_note_dates', { name, defaultValue: '{{name}} gets a notice in the driver app. Closed dates are locked; only the latest closing can be undone by an admin.' }) : t('driverPay.close_note', { name, defaultValue: '{{name}} gets a notice in the driver app. A closed week is locked; only the latest closing can be undone by an admin.' })}</p>
      </>)}
      {adding && <AddDialog t={t} kind={adding} row={row} week={week} cur={cur} isAdmin={isAdmin} showToast={showToast} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); onChanged(); load(); }} />}
    </aside>
  );
}

/**
 * Add a bonus, a fine, an expense the driver paid, or an advance to the week (admins, D115). Staff add an expense claim
 * with its receipt photo, which waits for an admin (D113). An advance can be paid back over weeks; in cash, it names the
 * hub whose cash it leaves (D114).
 */
function AddDialog({ t, kind, row, week, cur, isAdmin, showToast, onClose, onSaved }) {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ amount: '', note: '', order: '', day: today >= week.from && today <= week.to ? today : week.to, category: 'fuel', method: 'cash', photo: '', repay: '', hub: '', paidBy: 'driver' });
  const [busy, setBusy] = useState(false);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });
  const hubNeeded = useHubNeeded();
  const amt = num(f.amount);
  const repay = f.repay === '' ? null : num(f.repay);
  const repayBad = kind === 'advance' && repay != null && !(repay > 0);
  // An expense keeps the day it was spent, an earlier one too (Velora, Nov 19 2026: "add an expense with an earlier date"):
  // open and dated before these days, it is paid in their closing (D109); the rest stay in the days shown
  const earliest = kind === 'expense' ? null : week.from;
  const earlier = kind === 'expense' && realDay(f.day) && f.day < week.from;
  const ok = amt > 0 && realDay(f.day) && (!earliest || f.day >= earliest) && f.day <= week.to && !repayBad && !(kind === 'advance' && f.method === 'cash' && hubNeeded && !f.hub);
  const title = { bonus: t('driverPay.add_title.bonus', { name: row.name, defaultValue: 'A bonus for {{name}}' }), fine: t('driverPay.add_title.fine', { name: row.name, defaultValue: 'A fine for {{name}}' }),
    expense: !isAdmin ? t('driverPay.add_title.claim', { name: row.name, defaultValue: 'An expense claim for {{name}}' })
      : f.paidBy === 'company' ? t('driverPay.add_title.expense_company', { name: row.name, defaultValue: 'An expense the company paid for {{name}}' })
        : t('driverPay.add_title.expense', { name: row.name, defaultValue: 'An expense {{name}} paid' }),
    advance: t('driverPay.add_title.advance', { name: row.name, defaultValue: 'An advance to {{name}}' }) }[kind];
  const weeks = kind === 'advance' && repay > 0 && amt > repay ? Math.ceil(amt / repay) : null;
  const save = async () => {
    if (!ok) return;
    setBusy(true);
    let r = null;
    try {
      if (kind === 'bonus' || kind === 'fine') {
        r = await api.post('/driver-earnings', { driver_id: row.driver_id, earning_type: kind === 'bonus' ? 'bonus' : 'penalty', base_amount: amt,
          order_number: f.order.trim() || undefined, notes: f.note.trim() || undefined, on: f.day });
      } else if (kind === 'expense') {
        r = await api.post('/driver-settlements/expenses', { driver_id: row.driver_id, category: f.category, amount: amt, spent_on: f.day, paid_by: isAdmin ? f.paidBy : 'driver', notes: f.note.trim() || undefined, photo_url: f.photo || undefined });
      } else {
        r = await api.post('/driver-settlements/adjustments', { driver_id: row.driver_id, kind: 'advance', amount: amt, happened_on: f.day, method: f.method, notes: f.note.trim() || undefined,
          ...(repay > 0 && repay < amt ? { repay_per_week: repay } : {}), ...(f.method === 'cash' && f.hub ? { warehouse_id: Number(f.hub) } : {}) });
      }
      if (r?.success) { showToast(r.data?.status === 'pending' ? t('driverPay.claim_sent', 'Claim sent: an admin approves it') : t('driverPay.added', 'Added to the week'), 'success'); onSaved(); }
      else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setBusy(false);
  };
  return (
    <div className="dpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className="dpy-dialog" role="dialog" aria-modal="true" aria-labelledby="dpy-add-title">
        <header><h2 id="dpy-add-title">{title}</h2><button type="button" className="dpy-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <div className="dpy-form">
          <label>{t('driverPay.amount', { currency: cur, defaultValue: 'Amount ({{currency}})' })}<input inputMode="decimal" value={f.amount} onChange={e => setF(v => ({ ...v, amount: e.target.value.replace(/[^\d.,]/g, '') }))} disabled={busy} autoFocus /></label>
          <label>{t('driverPay.day', 'Day')}<input type="date" value={f.day} min={earliest || undefined} max={week.to} onChange={e => setF(v => ({ ...v, day: e.target.value }))} disabled={busy} /></label>
          {/* The order a bonus or fine is for (owner, Nov 21 2026): the number as it is on the order; it then shows beside the amount */}
          {(kind === 'bonus' || kind === 'fine') && <label className="wide">{t('driverPay.order_number', 'Order number, optional')}
            <input value={f.order} onChange={e => setF(v => ({ ...v, order: e.target.value }))} maxLength={100} dir="ltr" disabled={busy}
              placeholder={t('driverPay.order_number_ph', 'For example ATH-20261120-3620')} /></label>}
          {kind === 'expense' && <label>{t('driverPay.category', 'What for')}<select value={f.category} onChange={e => setF(v => ({ ...v, category: e.target.value }))} disabled={busy}>
            {CATEGORIES.map(c => <option key={c} value={c}>{t(`driverClosing.category.${c}`, c)}</option>)}</select></label>}
          {kind === 'expense' && isAdmin && <label>{t('driverPay.expense_paid_by', 'Paid by')}<select value={f.paidBy} onChange={e => setF(v => ({ ...v, paidBy: e.target.value }))} disabled={busy}>
            <option value="driver">{t('driverPay.by_driver', 'The driver')}</option>
            <option value="company">{t('driverPay.by_company', 'The company')}</option></select></label>}
          {kind === 'advance' && <label>{t('driverPay.given_by', 'Given by')}<select value={f.method} onChange={e => setF(v => ({ ...v, method: e.target.value }))} disabled={busy}>
            {['cash', 'bank_transfer'].map(m => <option key={m} value={m}>{t(`driverClosing.method.${m}`, m === 'cash' ? 'Cash' : 'Bank transfer')}</option>)}</select></label>}
          {kind === 'advance' && <label>{t('driverPay.repay_each', { currency: cur, defaultValue: 'Pay back each week ({{currency}}), optional' })}
            <input inputMode="decimal" value={f.repay} onChange={e => setF(v => ({ ...v, repay: e.target.value.replace(/[^\d.,]/g, '') }))} placeholder={t('driverPay.repay_all', 'All at once')} disabled={busy} /></label>}
          {kind === 'advance' && f.method === 'cash' && <HubPick t={t} className="wide" value={f.hub} onChange={v => setF(x => ({ ...x, hub: v }))} disabled={busy} />}
          {kind === 'expense' && <div className="wide"><ReceiptField t={t} value={f.photo} onChange={url => setF(v => ({ ...v, photo: url }))} disabled={busy} /></div>}
          <label className="wide">{t('driverPay.note', 'Note, optional')}<input value={f.note} onChange={e => setF(v => ({ ...v, note: e.target.value }))} maxLength={200} disabled={busy} /></label>
        </div>
        {kind === 'advance' && <p className="dpy-note">{weeks
          ? t('driverPay.advance_plan_note', { count: weeks, defaultValue: 'The advance is paid now and comes off the next {{count}} weekly closings.' })
          : t('driverPay.advance_note', 'The advance is paid now and comes off the next closing.')}</p>}
        {kind === 'expense' && !isAdmin && <p className="dpy-note">{t('driverPay.claim_note', 'An admin approves the claim before it is added to the pay.')}</p>}
        {kind === 'expense' && isAdmin && f.paidBy === 'company' && <p className="dpy-note">{earlier
          ? t('driverPay.expense_earlier_company', 'An earlier day: recorded on that day and on the statement, not added to the pay.')
          : t('driverPay.company_note', 'Recorded with the week and on the statement, not added to the pay.')}</p>}
        {earlier && isAdmin && f.paidBy !== 'company' && <p className="dpy-note">{t('driverPay.expense_earlier', 'An earlier day: the expense keeps its day and is paid in this closing.')}</p>}
        <footer>
          <button type="button" className="dpy-btn" onClick={onClose} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="dpy-btn primary" onClick={save} disabled={busy || !ok} data-modal-primary>{t('driverPay.add_save', 'Add')}</button>
        </footer>
      </div>
    </div>
  );
}

/** Expenses the company paid for the driver in the week: recorded and on the statement, never in the pay */
function CompanyPaid({ t, list, money, fmtDay }) {
  return (
    <div className="dpy-box dpy-company">
      <p className="dpy-muted"><b>{t('driverPay.company_paid', 'Paid by the company, not in the pay')}</b></p>
      {list.map(x => (
        <div key={x.id} className="dpy-kv"><span>{t(`driverClosing.category.${x.category}`, x.category)}{x.notes ? <small> · {x.notes}</small> : null} <small>· {fmtDay(x.spent_on)}</small>
          {x.photo_url ? <> · <a className="dpy-inline small" href={x.photo_url} target="_blank" rel="noopener noreferrer">{t('driverPay.receipt', 'Receipt')}</a></> : null}</span>
          <b>{money(x.amount)}</b></div>
      ))}
    </div>
  );
}

/** What is wrong with the pay rules typed, or null */
function rulesProblem(v) {
  const rate = num(v.rate), pickup = num(v.pickup || 0), cod = num(v.cod || 0);
  if (!(rate >= 0) || !(pickup >= 0) || !(cod >= 0 && cod <= 100) || (v.type === 'percentage' && rate > 100)) return 'rates';
  if (VEHICLES.some(k => v.km[k] !== '' && !(num(v.km[k]) >= 0 && num(v.km[k]) <= 10000))) return 'km';
  const a = v.bonusAmount, n = v.bonusCount;
  if ((a === '' || num(a) === 0) !== (n === '' || num(n) === 0)) return 'bonus';
  if (n !== '' && num(n) !== 0 && !(Number.isInteger(num(n)) && num(n) >= 1)) return 'bonus';
  if (a !== '' && !(num(a) >= 0)) return 'bonus';
  return null;
}

/** The pay rules (admins): per delivery or % of the fee, per pickup, COD %, the pay day; per km for each vehicle and the weekly bonus (D111) */
function RulesDialog({ t, cur, value, setValue, saving, weekdayName, vehicleText, onCancel, onSave }) {
  const ref = useModalA11y(true, onCancel, { closeOnEsc: !saving });
  const num = (k) => (e) => setValue(v => ({ ...v, [k]: e.target.value.replace(/[^\d.,]/g, '') }));
  const problem = rulesProblem(value);
  return (
    <div className="dpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={ref} className="dpy-dialog" role="dialog" aria-modal="true" aria-labelledby="dpy-rules-title">
        <header><h2 id="dpy-rules-title">{t('driverPay.rules', 'Pay rules')}</h2><button type="button" className="dpy-x" onClick={onCancel} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <div className="dpy-form">
          <label>{t('driverPay.rules_type', 'Pay per delivery')}<select value={value.type} onChange={e => setValue(v => ({ ...v, type: e.target.value }))} disabled={saving}>
            <option value="fixed">{t('driverPay.rules_fixed', { currency: cur, defaultValue: 'A fixed amount ({{currency}})' })}</option>
            <option value="percentage">{t('driverPay.rules_pct', '% of the delivery fee')}</option></select></label>
          <label>{value.type === 'percentage' ? t('driverPay.rules_rate_pct', 'Percent') : t('driverPay.rules_rate', { currency: cur, defaultValue: 'Amount ({{currency}})' })}<input inputMode="decimal" value={value.rate} onChange={num('rate')} disabled={saving} /></label>
          <label>{t('driverPay.rules_pickup', { currency: cur, defaultValue: 'Per pickup ({{currency}})' })}<input inputMode="decimal" value={value.pickup} onChange={num('pickup')} disabled={saving} /></label>
          <label>{t('driverPay.rules_cod', '% of the COD')}<input inputMode="decimal" value={value.cod} onChange={num('cod')} disabled={saving} /></label>
          <label className="wide">{t('driverPay.rules_pay_day', 'Pay day')}<select value={value.payDay} onChange={e => setValue(v => ({ ...v, payDay: Number(e.target.value) }))} disabled={saving}>
            {WEEKDAYS.map(n => <option key={n} value={n}>{weekdayName(n)}</option>)}</select></label>
        </div>
        <h3 className="dpy-h3">{t('driverPay.rules_km', 'Per km, by vehicle')}</h3>
        <p className="dpy-muted">{t('driverPay.rules_km_hint', { currency: cur, defaultValue: 'In {{currency}} for each km of road from pickup to drop off. Blank: paid per delivery.' })}</p>
        <div className="dpy-form three">
          {VEHICLES.map(k => (
            <label key={k}>{vehicleText(k)}<input inputMode="decimal" value={value.km[k]} disabled={saving} aria-invalid={problem === 'km' && value.km[k] !== '' ? true : undefined}
              onChange={e => { const x = e.target.value.replace(/[^\d.,]/g, ''); setValue(v => ({ ...v, km: { ...v.km, [k]: x } })); }} /></label>
          ))}
        </div>
        <h3 className="dpy-h3">{t('driverPay.rules_bonus', 'Weekly bonus')}</h3>
        <div className="dpy-form">
          <label>{t('driverPay.rules_bonus_amount', { currency: cur, defaultValue: 'Bonus ({{currency}})' })}<input inputMode="decimal" value={value.bonusAmount} onChange={num('bonusAmount')} disabled={saving} aria-invalid={problem === 'bonus' || undefined} /></label>
          <label>{t('driverPay.rules_bonus_count', 'At deliveries in the week')}<input inputMode="numeric" value={value.bonusCount} onChange={e => setValue(v => ({ ...v, bonusCount: e.target.value.replace(/\D/g, '') }))} disabled={saving} aria-invalid={problem === 'bonus' || undefined} /></label>
        </div>
        {problem === 'bonus' && <p className="dpy-warn">{t('driverPay.rules_bonus_both', 'Type the bonus and the number of deliveries, or leave both blank.')}</p>}
        <p className="dpy-note">{t('driverPay.rules_note', 'A week runs Monday to Sunday and can be closed from its pay day. A driver with their own rate keeps it (Drivers › the driver).')}</p>
        <footer>
          <button type="button" className="dpy-btn" onClick={onCancel} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="dpy-btn primary" onClick={onSave} disabled={saving || !!problem} data-modal-primary>{t('payouts.rules_save', 'Save')}</button>
        </footer>
      </div>
    </div>
  );
}

/** A claim's receipt photo: uploads at once (JPG, PNG or WEBP up to 8 MB), gives back its address (D113) */
function ReceiptField({ t, value, onChange, disabled }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);
  const pick = async (file) => {
    if (!file) return;
    setBusy(true); setError('');
    const r = await api.upload('/driver-settlements/expenses/photo', file).catch(() => null);
    setBusy(false);
    if (r?.success && r.url) onChange(r.url);
    else setError(t('driverPay.photo_bad', 'Only a JPG, PNG or WEBP photo up to 8 MB'));
  };
  return (
    <div className="dpy-photo">
      <span>{t('driverPay.receipt_photo', 'Receipt photo')}</span>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {value ? (
        <div><a className="dpy-inline" href={value} target="_blank" rel="noopener noreferrer">{t('driverPay.photo_added', 'Photo added')}</a>
          <button type="button" className="dpy-link" onClick={() => onChange('')} disabled={disabled}>{t('driverPay.photo_remove', 'Remove')}</button></div>
      ) : (
        <button type="button" className="dpy-photo-btn" onClick={() => input.current?.click()} disabled={busy || disabled}>
          <Camera width={15} height={15} aria-hidden="true" /> {busy ? t('common.saving', 'Saving…') : t('driverPay.photo_add', 'Add a photo')}
        </button>
      )}
      {error && <small className="dpy-warn">{error}</small>}
    </div>
  );
}

/** Claims waiting for an admin: what for, the day, who added it, the photo; admins approve or reject with a reason (D113) */
function ClaimList({ t, list, money, fmtDay, isAdmin, showToast, onChanged, title, showDriver = false }) {
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null); // { id, reason }
  const decide = async (id, approve, reason) => {
    setBusy(id);
    try {
      const r = await api.post(`/driver-settlements/expenses/${id}/${approve ? 'approve' : 'reject'}`, approve ? {} : { reason: reason?.trim() || undefined });
      if (r?.success) { showToast(approve ? t('driverPay.claim_approved', 'Claim approved: added to the pay') : t('driverPay.claim_rejected', 'Claim rejected'), 'success'); setRejecting(null); onChanged(); }
      else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setBusy(null);
  };
  return (
    <div className="dpy-claims">
      {title && <b>{title}</b>}
      <ul>
        {list.map(c => (
          <li key={c.id}>
            <div className="dpy-claim-top">
              <span>{showDriver ? <b>{c.driver_name}</b> : null}{showDriver ? ' · ' : ''}{t(`driverClosing.category.${c.category}`, c.category)}{c.notes ? <small> · {c.notes}</small> : null}</span>
              <b className="amt">{money(c.amount)}</b>
            </div>
            <div className="dpy-muted">{[fmtDay(String(c.spent_on).slice(0, 10)), c.created_by_name ? t('driverPay.claim_by', { name: c.created_by_name, defaultValue: 'added by {{name}}' }) : null].filter(Boolean).join(' · ')}
              {c.photo_url ? <> · <a className="dpy-inline" href={c.photo_url} target="_blank" rel="noopener noreferrer">{t('driverPay.receipt', 'Receipt')}</a></> : <> · {t('driverPay.no_photo', 'no photo')}</>}</div>
            {isAdmin ? (rejecting?.id === c.id ? (
              <div className="dpy-inlineform">
                <label>{t('driverPay.reject_reason', 'Why reject it? (optional)')}<input value={rejecting.reason} onChange={e => setRejecting({ id: c.id, reason: e.target.value })} maxLength={255} disabled={busy === c.id} autoFocus /></label>
                <div className="dpy-actions">
                  <button type="button" className="dpy-btn small" onClick={() => setRejecting(null)} disabled={busy === c.id}>{t('cod.cancel', 'Cancel')}</button>
                  <button type="button" className="dpy-btn small danger" onClick={() => decide(c.id, false, rejecting.reason)} disabled={busy === c.id}>{t('driverPay.reject_confirm', 'Reject the claim')}</button>
                </div>
              </div>
            ) : (
              <div className="dpy-actions">
                <button type="button" className="dpy-btn small primary" onClick={() => decide(c.id, true)} disabled={!!busy}><Check width={14} height={14} /> {t('driverPay.approve', 'Approve')}</button>
                <button type="button" className="dpy-btn small" onClick={() => setRejecting({ id: c.id, reason: '' })} disabled={!!busy}>{t('driverPay.reject', 'Reject')}</button>
              </div>
            )) : <div className="dpy-muted">{t('driverPay.claim_waits', 'Waiting for an admin')}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Every claim waiting (the Expense claims card) */
function ClaimsDialog({ t, list, money, fmtDay, isAdmin, showToast, onClose, onChanged }) {
  const ref = useModalA11y(true, onClose);
  const [rows, setRows] = useState(list);
  const reload = async () => {
    const r = await api.get('/driver-settlements/claims').catch(() => null);
    if (r?.success) { setRows(r.data); if (!r.data.length) onClose(); }
    onChanged();
  };
  return (
    <div className="dpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="dpy-dialog" role="dialog" aria-modal="true" aria-labelledby="dpy-claims-title">
        <header><h2 id="dpy-claims-title">{t('driverPay.claims_title', { count: rows.length, defaultValue: 'Expense claims waiting ({{count}})' })}</h2>
          <button type="button" className="dpy-x" onClick={onClose} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <ClaimList t={t} list={rows} money={money} fmtDay={fmtDay} isAdmin={isAdmin} showToast={showToast} onChanged={reload} showDriver />
        <p className="dpy-note">{t('driverPay.claims_note', 'An approved claim is added to the pay of the week it was spent in.')}</p>
      </div>
    </div>
  );
}

/** Close the week for every driver with pay: one closing each, the cash they hold left to Driver cash */
function CloseAllDialog({ t, list, week, weekText, money, onClose, showToast, onDone }) {
  const [method, setMethod] = useState('bank_transfer');
  const [hub, setHub] = useState('');
  const [progress, setProgress] = useState(null);
  const ref = useModalA11y(true, () => !progress && onClose(), { closeOnEsc: !progress });
  const hubNeeded = useHubNeeded();
  const total = list.reduce((s, r) => s + r.to_pay - r.owes, 0);
  const run = async () => {
    const done = [], bad = [];
    for (let i = 0; i < list.length; i++) {
      setProgress({ done: i, total: list.length });
      const r = list[i];
      try {
        const p = await api.get(`/driver-settlements/week/${r.driver_id}`, { params: periodParams(week) });
        const res = p?.success ? await api.post(`/driver-settlements/week/${r.driver_id}/close`, { ...periodParams(week), method, token: p.data.token, ...(method === 'cash' && hub ? { warehouse_id: Number(hub) } : {}) }) : p;
        if (res?.success) done.push(r); else bad.push(`${r.name}: ${res?.message || t('driverPay.close_failed', 'Couldn’t close the week.')}`);
      } catch { bad.push(`${r.name}: ${t('driverPay.close_failed', 'Couldn’t close the week.')}`); }
    }
    setProgress(null);
    if (done.length) showToast(week.from === week.to ? t('driverPay.closed_many_day', { count: done.length, defaultValue: 'Day closed for {{count}} drivers' }) : week.custom ? t('driverPay.closed_many_dates', { count: done.length, defaultValue: 'Dates closed for {{count}} drivers' }) : t('driverPay.closed_many', { count: done.length, defaultValue: 'Week closed for {{count}} drivers' }), 'success');
    if (bad.length) showToast(bad.join(' · '), 'error');
    onDone();
  };
  return (
    <div className="dpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget && !progress) onClose(); }}>
      <div ref={ref} className="dpy-dialog" role="dialog" aria-modal="true" aria-labelledby="dpy-all-title">
        <header><h2 id="dpy-all-title">{t('driverPay.close_all_title', { week: weekText(week), defaultValue: 'Close {{week}}' })}</h2><button type="button" className="dpy-x" onClick={onClose} disabled={!!progress} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <ul className="dpy-list">
          {list.map(r => <li key={r.driver_id}><span>{r.name}</span><b>{r.owes > 0.004 ? t('driverPay.owes', { amount: money(r.owes), defaultValue: 'Owes {{amount}}' }) : money(r.to_pay)}</b></li>)}
          <li className="total"><span>{t('payouts.total', 'Total')}</span><b>{money(total)}</b></li>
        </ul>
        <div className="dpy-form">
          <label>{t('cod.merchants.method', 'Paid by')}<select value={method} onChange={e => setMethod(e.target.value)} disabled={!!progress}>
            {METHODS.map(m => <option key={m} value={m}>{t(`driverClosing.method.${m}`, { bank_transfer: 'Bank transfer', cash: 'Cash', other: 'Other' }[m])}</option>)}</select></label>
          {method === 'cash' && <HubPick t={t} value={hub} onChange={setHub} disabled={!!progress} />}
        </div>
        <p className="dpy-note">{t('driverPay.close_all_note', 'Each driver gets their own closing and notice. The cash drivers hold stays to collect in Driver cash.')}</p>
        <footer>
          <button type="button" className="dpy-btn" onClick={onClose} disabled={!!progress}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="dpy-btn primary" onClick={run} disabled={!!progress || (method === 'cash' && hubNeeded && !hub)} data-modal-primary>
            {progress ? t('driverPay.closing_n', { done: progress.done + 1, total: progress.total, defaultValue: 'Closing {{done}} of {{total}}…' }) : t('driverPay.close_n', { count: list.length, defaultValue: 'Close for {{count}} drivers' })}
          </button>
        </footer>
      </div>
    </div>
  );
}
