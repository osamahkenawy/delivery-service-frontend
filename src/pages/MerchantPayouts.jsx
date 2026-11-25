/**
 * MerchantPayouts: Cashflow › Merchant payouts (/payouts, release 1.6b; Figma "Simplify · Cashflow" C4 186:639,
 * COURIER-CLIENT-GAP C4, C5, C9). It replaces COD reconciliation's Merchants tab.
 *  - The number cards (owed, ready to pay, on hold, next payout) moved to Pulse (docs/pulse-2026-11); the next payout
 *    (the company's payout days, decision D20: Tuesday and Thursday unless changed here) is a chip in the rules.
 *  - Payout rules: the payout days (admins change them here, settings key merchant_payout_days) and the netting.
 *  - Every merchant with something open (GET /cod/merchants): cash collected and handed in, the fees, refunds and
 *    charges a payout takes, what it pays, what is still with drivers, a status. A row opens the statement sheet (C5);
 *    admins tick the ready ones and pay them in one go (one POST /cod/merchants/:id/payout each, in turn).
 *  - Senders, people who aren't merchants (GET /cod/senders, release 2.1s-b, Figma S3): the cash collected for them,
 *    paid back from here (components/payouts/SenderPaybacks.jsx); /payouts?payback=<order id> opens one's Pay back.
 *  - Payouts made (GET /cod/merchant-payouts): each opens its sheet, with the payout statement PDF (C9).
 * Paying records the payout; the transfer itself is the company's (as before).
 * Nov 22 2026: Payouts made marks part payments and undone payouts; a shipper's row says what was paid ahead of the rest.
 * Nov 23 2026: a Shipper filter beside Emirate and Dates (?client_id=): that shipper's row and the payouts made to them.
 * Release 2.1d (Figma C4 and C5, F9, D18): Cashflow's header and tabs; the cards Owed, Ready to pay (holds left out),
 * On hold, Next payout; the rules with "Above <amount> a second admin confirms" (Change: the payout days and that
 * amount, settings key payout_second_admin_above, 10,000 until set, 0 = off); a payout above it waits for another
 * admin ("Waiting for a second admin"); a merchant on hold ("On hold · claim open") can't be ticked or paid.
 * Nov 24 2026 (Athar: pay each shipper one day at a time, as their old system's statements by date): with the company's
 * "Pay shippers: day by day" (settings merchant_payout_by_day; Payout rules here, Settings › Cashflow rules) the page shows
 * By day (GET /cod/merchants/days): the days newest first, each with its totals and one row per shipper (orders, cash
 * collected, delivery fees, VAT, other, net amount, status). A row opens that day's sheet; Pay pays that day only; "Pay
 * this day" pays every ready shipper of the day, one payout each. A day the shipper owes is taken off their next day.
 * Payouts made tag each day's payout with its day. Off: the page is as before.
 */
import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Check, Page, EditPencil, Xmark, Download, Calendar, NavArrowDown } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import PayoutSheet from '../components/payouts/PayoutSheet';
import SenderPaybacks from '../components/payouts/SenderPaybacks';
import HubPick, { useHubNeeded } from '../components/warehouses/HubPick';
import { PAY_METHODS, methodLabel, downloadPayoutPdf } from '../components/payouts/payoutPdf';
import { readPayoutDays, weekdayName, payoutDaysText, nextPayout } from '../components/payouts/payoutDays';
import { CashflowHeader } from './CashflowOverview';
import CityFilter from '../components/CityFilter';
import ClientSearchSelect from '../components/ClientSearchSelect';
import { useOrderCities } from '../lib/orderCities';
import { formatServerDate, getDisplayTimeZone } from '../lib/dates';
import { presetRange, shiftDay } from '../components/merchant-statement/MerchantStatement';
import useModalA11y from '../hooks/useModalA11y';
import './MerchantPayouts.css';

const FIRST_ROWS = 8;
const WEEK = [1, 2, 3, 4, 5, 6, 0];
// The days (owner, Nov 22 2026: "فلتر التاريخ في الماليه لتحويلات التجار", then "add date filter range here next to emirates"):
// a Dates pill beside the Emirate one. 'latest' = all dates: every shipper, and the newest 30 payouts made. Days chosen: the
// shippers owed cash from orders delivered in them (each with the whole balance, as the Emirate does), and the payouts made in them
const HIST_DAYS = ['latest', 'today', 'last_7', 'month', 'last_month', 'custom'];
const HIST_FALLBACK = { latest: 'Latest 30', today: 'Today', last_7: 'Last 7 days', month: 'This month', last_month: 'Last month', custom: 'Choose days' };
const HIST_CAP = 200;
function histRangeOf(h, tz) {
  if (h.preset === 'latest') return null;
  if (h.preset === 'custom') return h.from && h.to && h.from <= h.to ? { from: h.from, to: h.to } : null;
  const today = presetRange('day', tz).to;
  if (h.preset === 'today') return { from: today, to: today };
  if (h.preset === 'last_7') return { from: shiftDay(today, -6), to: today };
  return presetRange(h.preset, tz);
}

export default function MerchantPayouts() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = user?.role === 'admin';
  // The company's currency, or none (release 1.8f-f, D189 bug 8)
  const cur = tenant?.currency || '';
  const money = (v) => `${cur} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  const num = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const date = (iso) => formatServerDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }, lang) || '';
  const { toasts, showToast } = useToast();

  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [history, setHistory] = useState([]);
  const tz = getDisplayTimeZone();
  const [params, setParams] = useSearchParams();
  // ?days=today|last_7|month|last_month|custom (&from=&to= for custom): kept in the address like ?city=
  const hist = { preset: HIST_DAYS.includes(params.get('days')) ? params.get('days') : 'latest', from: params.get('from') || '', to: params.get('to') || '' };
  const setHist = (fn) => {
    const next = typeof fn === 'function' ? fn(hist) : fn;
    setSelected(new Set());
    setParams(p => {
      const n = new URLSearchParams(p);
      ['days', 'from', 'to'].forEach(k => n.delete(k));
      if (next.preset !== 'latest') n.set('days', next.preset);
      if (next.preset === 'custom') { if (next.from) n.set('from', next.from); if (next.to) n.set('to', next.to); }
      return n;
    }, { replace: true });
  };
  const [histDays, setHistDays] = useState(null); // { count, amount, undone } for the days chosen
  const [histLoading, setHistLoading] = useState(false);
  const histRange = histRangeOf(hist, tz);
  const histBad = hist.preset === 'custom' && !!hist.from && !!hist.to && hist.from > hist.to;
  const histKey = histRange ? `${histRange.from}|${histRange.to}` : (histBad || hist.preset === 'custom' ? 'wait' : 'latest');
  const loadHistoryRef = useRef(null); // load() reads the days chosen now, not those of its first render
  const [senders, setSenders] = useState(null);
  const [payBack, setPayBack] = useState(null);   // the sender row while paying back
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [showAll, setShowAll] = useState(false);
  const [sheet, setSheet] = useState(null);       // { clientId } | { payoutId }
  const [payMany, setPayMany] = useState(null);   // { method, reference } while confirming
  const [progress, setProgress] = useState(null); // { done, total }
  const [daysEdit, setDaysEdit] = useState(null); // { days, above, byDay } while changing the payout rules
  // Pay shippers by day (Nov 24 2026): the day rows, and whether the company pays that way (from the summary)
  const [dayRows, setDayRows] = useState([]);
  const byDayRef = useRef(false);
  const [payDayList, setPayDayList] = useState(null); // { day, list } while paying every ready shipper of a day
  const [savingDays, setSavingDays] = useState(false);

  // The city filter (Nov 16 2026, ?city=): only the merchants owed cash from an order in that city, each with all of
  // their balance (a payout pays all of it); the summary stays the company's
  const city = params.get('city') || '';
  const { nameOf: cityName } = useOrderCities();
  const pickCity = (v) => { setSelected(new Set()); setParams(p => { const n = new URLSearchParams(p); if (v) n.set('city', v); else n.delete('city'); return n; }, { replace: true }); };
  // One shipper (owner, Nov 23 2026: "add filter with shipper filter here", ?client_id= like ?city=): their row and the payouts
  // made to them; Export and Pay merchants follow it. The senders' card (people, not shippers) steps aside meanwhile
  const shipper = /^\d+$/.test(params.get('client_id') || '') ? params.get('client_id') : '';
  const [shipperSel, setShipperSel] = useState(null);
  const pickShipper = (id, c) => {
    setSelected(new Set()); setShowAll(false); setShipperSel(c || null);
    setParams(p => { const n = new URLSearchParams(p); if (id) n.set('client_id', String(id)); else n.delete('client_id'); return n; }, { replace: true });
  };
  const load = useCallback(async () => {
    try {
      if (histKey === 'wait') { setLoading(false); return; } // Choose days with an end before its start: nothing to load
      const q = new URLSearchParams();
      if (city) q.set('city', city);
      if (histRange) { q.set('from', histRange.from); q.set('to', histRange.to); }
      // By day (Nov 24 2026): the day rows, for one shipper when one is chosen; the whole balances only when the company
      // doesn't pay by day (or its setting isn't known yet)
      const dq = new URLSearchParams(q); if (shipper) dq.set('client_id', shipper);
      const wantDays = () => api.get(`/cod/merchants/days${dq.toString() ? `?${dq}` : ''}`);
      const wantWhole = () => api.get(`/cod/merchants${q.toString() ? `?${q}` : ''}`);
      const knownByDay = byDayRef.current;
      const [s, b0, p, , d0] = await Promise.all([api.get('/cod/merchants/summary'), knownByDay ? null : wantWhole(),
        api.get('/cod/senders').catch(() => null), loadHistoryRef.current?.(), knownByDay ? wantDays() : null]);
      if (s?.success) setSummary(s.data);
      const byDay = !!s?.data?.pay_by_day;
      byDayRef.current = byDay;
      // The setting changed since the last load (Payout rules here, or another admin): fetch the list it needs now
      const b = byDay ? b0 : (b0 || await wantWhole());
      if (b?.success) setRows((b.data || []).filter(r => !shipper || String(r.client_id) === shipper));
      const d = byDay ? (d0 || await wantDays()) : null;
      if (d?.success) setDayRows(d.data || []);
      if (p?.success) setSenders(p.data);
      setFailed(!(s?.success && (byDay ? d?.success : b?.success)));
    } catch { setFailed(true); }
    setLoading(false);
  }, [city, histKey, shipper]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  // Payouts made for the days chosen (the newest 30 when none); load() runs it with the shippers
  const histSeq = useRef(0);
  async function loadHistory() {
    if (histKey === 'wait') return null;
    const mine = ++histSeq.current;
    setHistLoading(true);
    const who = shipper ? `&client_id=${shipper}` : '';
    const h = await api.get(histRange ? `/cod/merchant-payouts?limit=${HIST_CAP}&from=${histRange.from}&to=${histRange.to}${who}` : `/cod/merchant-payouts?limit=30${who}`).catch(() => null);
    if (mine !== histSeq.current) return h;
    if (h?.success) { setHistory(h.data || []); setHistDays(h.days || null); }
    setHistLoading(false);
    return h;
  }
  loadHistoryRef.current = loadHistory;
  // One day reads as that day; more as "Nov 1, 2026 to Nov 22, 2026"
  const rangeText = !histRange ? '' : histRange.from === histRange.to ? date(`${histRange.from}T12:00:00Z`)
    : t('merchantStatement.pdf.period', { from: date(`${histRange.from}T12:00:00Z`), to: date(`${histRange.to}T12:00:00Z`), defaultValue: '{{from}} to {{to}}' });
  const pickHist = (preset) => setHist(h => (preset === 'custom'
    ? { preset, from: h.from || histRange?.from || presetRange('month', tz).from, to: h.to || histRange?.to || presetRange('day', tz).to }
    : { ...h, preset }));
  // From the Overview's "Pay back": open that sender's Pay back once the list is here
  const wanted = params.get('payback');
  useEffect(() => {
    if (!wanted || !senders) return;
    const row = senders.rows?.find(r => String(r.order_id) === wanted && r.status === 'ready');
    if (row && isAdmin) setPayBack(row);
    setParams(p => { const n = new URLSearchParams(p); n.delete('payback'); return n; }, { replace: true });
  }, [wanted, senders, isAdmin, setParams]);

  const days = readPayoutDays(summary?.payout_days);
  const byDay = !!summary?.pay_by_day;
  // A day key (YYYY-MM-DD) in words: "Mon, 24 Nov 2026" for a day's heading, "24 Nov" in notes
  const dayLong = (k) => formatServerDate(`${k}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, lang) || k;
  const dayShort = (k) => (k ? formatServerDate(`${k}T12:00:00Z`, { day: 'numeric', month: 'short' }, lang) || k : '');
  const dayGroups = useMemo(() => {
    const by = new Map();
    for (const r of dayRows) {
      if (!by.has(r.day)) by.set(r.day, { day: r.day, rows: [], cash: 0, fees: 0, vat: 0, other: 0, net: 0, orders: 0 });
      const g = by.get(r.day);
      g.rows.push(r);
      for (const k of ['cash', 'fees', 'vat', 'other', 'net', 'orders']) g[k] = Math.round((g[k] + (Number(r[k]) || 0)) * 100) / 100;
    }
    return [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
  }, [dayRows]);
  const dayReady = (r) => r.status === 'ready' && Number(r.pay) > 0.004 && !r.hold && !r.waiting;
  const hasVat = dayRows.some(r => Number(r.vat) > 0.004);
  const hasOther = dayRows.some(r => Math.abs(Number(r.other) || 0) > 0.004);
  const next = nextPayout(days);
  const nextText = !next ? '' : next.offset === 0 ? t('payouts.today', 'Today')
    : new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(next.date);
  const nameOf = (r) => r.company_name || r.name || `#${r.client_id}`;
  // Ready: something to pay, not on hold and not waiting for a second admin (release 2.1d)
  const ready = useMemo(() => rows.filter(r => r.payable > 0.004 && !r.hold && !r.waiting), [rows]);
  const rule = summary?.second_admin || null;
  const fmt0 = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const chosen = rows.filter(r => selected.has(r.client_id));
  const chosenTotal = chosen.reduce((a, r) => a + (Number(r.payable) || 0), 0);
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const hidden = rows.slice(FIRST_ROWS);

  const statusOf = (r) => (r.waiting ? ['waiting', t('payouts.status.waiting', 'Waiting for a second admin')]
    : r.hold ? ['hold', t('payouts.status.hold', { reason: r.hold.reason, defaultValue: 'On hold · {{reason}}' })]
    : r.payable > 0.004 ? ['ready', t('payouts.status.ready', 'Ready')]
    : r.owes > 0.004 ? ['owes', t('payouts.status.owes', { amount: money(r.owes), defaultValue: 'Owes you {{amount}}' })]
      : r.cod_with_drivers > 0.004 ? ['drivers', t('payouts.status.with_drivers', 'Cash with drivers')]
        : ['none', t('payouts.status.nothing', 'Nothing to pay')]);

  const toggle = (id) => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allReady = ready.length > 0 && ready.every(r => selected.has(r.client_id));
  const toggleAll = () => setSelected(allReady ? new Set() : new Set(ready.map(r => r.client_id)));

  // Pay the ticked merchants, one payout each, in turn; by day (Nov 24 2026): every ready shipper of one day, that day each
  const payAll = async () => {
    const list = (payDayList ? payDayList.list : chosen).filter(r => r.payable > 0.004);
    if (!list.length) return;
    const made = [], bad = [], waits = [];
    for (let i = 0; i < list.length; i++) {
      setProgress({ done: i, total: list.length });
      try {
        const r = await api.post(`/cod/merchants/${list[i].client_id}/payout`, { method: payMany.method, reference: payMany.reference.trim() || undefined,
          ...(list[i].day ? { day: list[i].day, expect: (Math.round(Number(list[i].payable) * 100) / 100).toFixed(2) } : {}),
          ...(payMany.method === 'cash' && payMany.hub ? { warehouse_id: Number(payMany.hub) } : {}) });
        if (r?.success && r.waiting) waits.push(r.data); else if (r?.success) made.push(r.data); else bad.push(`${nameOf(list[i])}: ${r?.message || t('cod.merchants.pay_failed', 'The payout could not be recorded.')}`);
      } catch { bad.push(`${nameOf(list[i])}: ${t('cod.merchants.pay_failed', 'The payout could not be recorded.')}`); }
    }
    setProgress(null);
    setPayMany(null);
    setPayDayList(null);
    setSelected(new Set());
    if (waits.length) showToast(t('payouts.waits_many', { count: waits.length, defaultValue: '{{count}} payouts wait for a second admin' }), 'success');
    if (made.length) showToast(t('payouts.paid_many', { count: made.length, amount: money(made.reduce((a, p) => a + (Number(p.amount) || 0), 0)), defaultValue: 'Recorded {{count}} payouts · {{amount}}' }), 'success');
    if (bad.length) showToast(bad.join(' · '), 'error');
    load();
  };

  const saveDays = async () => {
    if (!daysEdit?.days?.length) return;
    const above = String(daysEdit.above ?? '').replace(',', '.').trim();
    if (above !== '' && !(Number(above) >= 0)) return;
    setSavingDays(true);
    try {
      const r = await api.put('/settings', { settings: { merchant_payout_days: [...daysEdit.days].sort(), payout_second_admin_above: above === '' ? '0' : above,
        merchant_payout_by_day: !!daysEdit.byDay } });
      if (r?.success) { setDaysEdit(null); showToast(t('payouts.rules_saved', 'Payout rules saved'), 'success'); load(); }
      else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setSavingDays(false);
  };

  const exportCsv = () => {
    if (byDay) {
      // By day: one line per shipper and day, as the page shows them
      const headD = ['Day', 'Shipper', 'Orders', 'Cash collected', 'Delivery fees', 'VAT', 'Other', 'Net amount', 'To pay', 'Still with drivers', 'Status'];
      const linesD = dayRows.map(r => [r.day, nameOf(r), r.orders, r.cash, r.fees, r.vat, r.other, r.net, r.status === 'ready' ? r.pay : 0, r.with_drivers || 0, dayStatusOf(r)[1]]);
      const csvD = String.fromCharCode(0xFEFF) + [headD, ...linesD].map(l => l.map(v => (typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`)).join(',')).join('\r\n');
      const ad = document.createElement('a');
      ad.href = URL.createObjectURL(new Blob([csvD], { type: 'text/csv;charset=utf-8' }));
      ad.download = `shipper-payouts-by-day-${new Date().toISOString().slice(0, 10)}.csv`;
      ad.click();
      setTimeout(() => URL.revokeObjectURL(ad.href), 2000);
      return;
    }
    const head = ['Shipper', 'COD in', 'Fees', 'Refunds', 'To pay', 'Still with drivers', 'Status', 'Last paid'];
    const lines = rows.map(r => [nameOf(r), r.cod_received, r.fees_settled, r.refunds_applied, r.payable, r.cod_with_drivers, statusOf(r)[1], r.last_payout_at || '']);
    const csv = String.fromCharCode(0xFEFF) + [head, ...lines].map(l => l.map(v => (typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`)).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `merchant-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // A day row's status (pay shippers by day): ready, owes (taken off the next day), nothing to pay, cash with drivers, held, waiting
  const dayStatusOf = (r) => (r.hold ? ['hold', t('payouts.status.hold', { reason: r.hold.reason, defaultValue: 'On hold · {{reason}}' })]
    : r.waiting ? ['waiting', r.waiting.day && r.waiting.day !== r.day
      ? t('payouts.byday.waiting_other', { day: dayShort(r.waiting.day), defaultValue: 'The payout of {{day}} waits for a second admin' })
      : t('payouts.status.waiting', 'Waiting for a second admin')]
    : r.status === 'ready' ? ['ready', t('payouts.status.ready', 'Ready')]
    : r.status === 'owes' ? ['owes', r.carried_to
      ? t('payouts.byday.owes_to', { amount: money(-r.pay), day: dayShort(r.carried_to), defaultValue: 'Owes you {{amount}} · taken off {{day}}' })
      : t('payouts.byday.owes_next', { amount: money(-r.pay), defaultValue: 'Owes you {{amount}} · taken off their next day' })]
    : r.status === 'zero' ? ['none', r.carried_to
      ? t('payouts.byday.zero_to', { day: dayShort(r.carried_to), defaultValue: 'Nothing to pay · settles with {{day}}' })
      : t('payouts.status.nothing', 'Nothing to pay')]
    : ['drivers', t('payouts.status.with_drivers', 'Cash with drivers')]);
  // The parts of "Other" under it: returns, refunds, credit, balances, paid ahead
  // the signed amount kept left to right inside Arabic words (an isolate), so its minus never reads as a dash
  const iso = (x) => `\u2066${x}\u2069`;
  const otherParts = (r) => [
    Number(r.failed) > 0.004 ? t('payouts.byday.part_failed', { amount: iso(`− ${num(r.failed)}`), defaultValue: 'Returns {{amount}}' }) : null,
    Number(r.refunds) > 0.004 ? t('payouts.byday.part_refunds', { amount: iso(`− ${num(r.refunds)}`), defaultValue: 'Refunds {{amount}}' }) : null,
    Number(r.part_paid) > 0.004 ? t('payouts.byday.part_paid', { amount: iso(`− ${num(r.part_paid)}`), defaultValue: 'Paid ahead {{amount}}' }) : null,
    Number(r.debts) - Number(r.part_paid) > 0.004 ? t('payouts.byday.part_debts', { amount: iso(`− ${num(Number(r.debts) - Number(r.part_paid))}`), defaultValue: 'Owed before {{amount}}' }) : null,
    Number(r.credits) + Number(r.owed) > 0.004 ? t('payouts.byday.part_credit', { amount: iso(`+ ${num(Number(r.credits) + Number(r.owed))}`), defaultValue: 'Credit {{amount}}' }) : null,
  ].filter(Boolean);
  const signedNum = (v) => (Number(v) < -0.004 ? `− ${num(-v)}` : Number(v) > 0.004 ? `+ ${num(v)}` : '0');
  const openPayDay = (g) => {
    const list = g.rows.filter(dayReady).map(r => ({ ...r, payable: Number(r.pay) }));
    if (!list.length) return;
    setPayDayList({ day: g.day, list });
    setPayMany({ method: 'bank_transfer', reference: '' });
  };

  const pdf = async (id) => {
    const ok = await downloadPayoutPdf({ payoutId: id, lang }).catch(() => false);
    if (!ok) showToast(t('payouts.pdf_failed', 'Couldn’t make the PDF. Try again.'), 'error');
  };

  return (
    <div className="cfo mpy">
      <Toast toasts={toasts} />
      <CashflowHeader current="/payouts" actions={(<>
        <CityFilter value={city} onChange={pickCity} />
        {/* The shipper, the Orders page's "Any shipper" search (Nov 23 2026) */}
        <div className={`mpy-shipf${shipper ? ' is-set' : ''}`}>
          <ClientSearchSelect value={shipper} selected={shipperSel} size="sm" onChange={pickShipper}
            emptyLabel={t('dispatch.list.any_merchant', 'Any shipper')} ariaLabel={t('orders.sheet.merchant', 'Shipper')} />
        </div>
        {/* The days, beside the Emirate (owner, Nov 22 2026): the shippers and the payouts made follow them */}
        <label className={`cityf mpy-dayf${histRange || hist.preset === 'custom' ? ' is-set' : ''}`}>
          <Calendar width={15} height={15} aria-hidden="true" />
          <span className="cityf-label">{t('payouts.days.dates', 'Dates')}</span>
          <select value={hist.preset} onChange={e => pickHist(e.target.value)} aria-label={t('payouts.days.dates', 'Dates')}>
            {HIST_DAYS.map(p => <option key={p} value={p}>{p === 'latest' ? t('payouts.days.all', 'All dates') : t(`payouts.days.${p}`, HIST_FALLBACK[p])}</option>)}
          </select>
          <NavArrowDown width={14} height={14} aria-hidden="true" />
        </label>
        {hist.preset === 'custom' && (
          <span className="mpy-hdays" role="group" aria-label={t('payouts.days.dates', 'Dates')}>
            <label><span>{t('merchantStatement.from', 'From')}</span>
              <input type="date" value={hist.from} max={hist.to || undefined} onChange={e => setHist(h => ({ ...h, from: e.target.value }))} /></label>
            <label><span>{t('merchantStatement.to', 'To')}</span>
              <input type="date" value={hist.to} min={hist.from || undefined} onChange={e => setHist(h => ({ ...h, to: e.target.value }))} /></label>
          </span>
        )}
        <button type="button" className="mpy-btn" onClick={exportCsv} disabled={!rows.length}><Download width={16} height={16} /> {t('cashflowOverview.export', 'Export')}</button>
        {isAdmin && !byDay && ready.length > 0 && (
          <button type="button" className="mpy-btn primary" onClick={() => { setSelected(new Set(ready.map(r => r.client_id))); setPayMany({ method: 'bank_transfer', reference: '' }); }}>
            {t('cashflowOverview.pay_merchants', 'Pay merchants')}
          </button>
        )}
      </>)} />
      {city && <p className="cityf-note" role="status">{byDay
        ? t('payouts.byday.city_note', { city: cityName(city), defaultValue: 'Shippers owed cash from orders in {{city}}, day by day.' })
        : t('cityFilter.merchants_note', { city: cityName(city), defaultValue: 'Merchants owed cash from orders in {{city}}. Each amount is the whole balance for that merchant.' })}</p>}
      {histBad && <p className="cityf-note bad" role="alert">{t('merchantStatement.bad_range', 'Choose a start date on or before the end date.')}</p>}
      {histRange && <p className="cityf-note" role="status">{byDay
        ? t('payouts.byday.dates_note', { range: rangeText, defaultValue: 'The days {{range}}, and the payouts made in them.' })
        : t('payouts.days.note', { range: rangeText,
          defaultValue: 'Shippers owed cash from orders delivered in these days ({{range}}), and the payouts made in them. Each amount is the whole balance.' })}</p>}

      <section className="mpy-rules" aria-label={t('payouts.rules', 'Payout rules')}>
        <b>{t('payouts.rules', 'Payout rules')}</b>
        <span className="mpy-chip">{payoutDaysText(days, lang)}</span>
        {/* The Next payout card went to Pulse (docs/pulse-2026-11); the date stays here, as the payout rules dialog promises */}
        {nextText && <span className="mpy-chip">{t('payouts.next_chip', { date: nextText, defaultValue: 'Next payout {{date}}' })}</span>}
        <span className="mpy-chip">{t('payouts.rule_netting', 'Fees, return trips and refunds come out first')}</span>
        {byDay && <span className="mpy-chip blue">{t('payouts.byday.chip', 'Paid day by day')}</span>}
        {rule?.above ? <span className="mpy-chip amber">{t('payouts.rule_second', { amount: `${cur} ${fmt0(rule.above)}`, defaultValue: 'Above {{amount}} a second admin confirms' })}</span>
          : <span className="mpy-chip muted">{t('payouts.rule_record', 'Paying records it: the transfer is yours')}</span>}
        {isAdmin && <button type="button" className="mpy-link" onClick={() => setDaysEdit({ days: [...days], above: rule?.above == null ? '0' : String(rule.above), byDay })}><EditPencil width={14} height={14} /> {t('payouts.change', 'Change')}</button>}
      </section>

      {failed && <div className="mpy-error" role="alert">{t('cod.merchants.load_failed', 'Couldn’t load merchant balances.')} <button type="button" className="mpy-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>}

      {byDay ? (
        <section className="mpy-card mpy-bydays" aria-label={t('payouts.byday.title', 'By day')}>
          {loading ? <div className="mpy-muted mpy-pad">{t('common.loading', 'Loading…')}</div>
            : !dayGroups.length ? (
              <div className="mpy-empty">
                <b>{shipper ? t('payouts.shipper.none_title', 'Nothing open for this shipper') : t('cod.merchants.none_title', 'Nothing owed to merchants')}</b>
                <p>{t('payouts.byday.none_sub', 'When drivers hand in cash for a shipper’s orders, the day shows here ready to pay.')}</p>
              </div>
            ) : dayGroups.map(g => {
              const readyRows = g.rows.filter(dayReady);
              const readyTotal = readyRows.reduce((a, r) => a + (Number(r.pay) || 0), 0);
              return (
                <div key={g.day} className="mpy-dgroup">
                  <div className="mpy-dhead">
                    <div className="mpy-dtitle"><b>{dayLong(g.day)}</b>
                      <span className="mpy-muted">{t('payouts.byday.n_shippers', { n: g.rows.length, defaultValue: 'Shippers: {{n}}' })}</span></div>
                    <div className="mpy-dtot">
                      <span>{t('payouts.byday.cash', 'Cash collected')} <b><bdi dir="ltr">{num(g.cash)}</bdi></b></span>
                      <span>{t('payouts.byday.fees', 'Delivery fees')} <b><bdi dir="ltr">{g.fees > 0.004 ? `− ${num(g.fees)}` : '0'}</bdi></b></span>
                      {g.vat > 0.004 && <span>{t('payouts.byday.vat', 'VAT')} <b><bdi dir="ltr">− {num(g.vat)}</bdi></b></span>}
                      {Math.abs(g.other) > 0.004 && <span>{t('payouts.byday.other', 'Other')} <b><bdi dir="ltr">{signedNum(g.other)}</bdi></b></span>}
                      <span className="net">{t('payouts.byday.net', 'Net amount')} <b className={g.net < -0.004 ? 'neg' : ''}><bdi dir="ltr">{g.net < -0.004 ? `− ${money(-g.net)}` : money(g.net)}</bdi></b></span>
                    </div>
                    {isAdmin && readyRows.length > 0 && (
                      <button type="button" className="mpy-btn small primary" onClick={() => openPayDay(g)}>
                        {t('payouts.byday.pay_day', { n: readyRows.length, amount: money(readyTotal), defaultValue: 'Pay this day · {{n}} · {{amount}}' })}
                      </button>
                    )}
                  </div>
                  <div className="mpy-scroll">
                    <table className="mpy-table mpy-dtable">
                      <thead>
                        <tr>
                          <th>{t('orders.sheet.merchant', 'Shipper')}</th>
                          <th className="num mpy-dwide">{t('payouts.byday.orders', 'Orders')}</th>
                          <th className="num mpy-dwide">{t('payouts.byday.cash', 'Cash collected')}</th>
                          <th className="num mpy-dwide">{t('payouts.byday.fees', 'Delivery fees')}</th>
                          {hasVat && <th className="num mpy-dwide">{t('payouts.byday.vat', 'VAT')}</th>}
                          {hasOther && <th className="num mpy-dwide">{t('payouts.byday.other', 'Other')}</th>}
                          <th className="num">{t('payouts.byday.net', 'Net amount')}</th>
                          <th className="mpy-dwide">{t('payouts.col.status', 'Status')}</th>
                          {isAdmin && <th aria-label={t('payouts.byday.pay', 'Pay')} />}
                        </tr>
                      </thead>
                      <tbody>
                        {g.rows.map(r => {
                          const [tone, label] = dayStatusOf(r);
                          const parts = otherParts(r);
                          return (
                            <tr key={`${r.client_id}-${r.day}`} onClick={() => setSheet({ clientId: r.client_id, day: r.day })}>
                              <td>
                                <button type="button" className="mpy-name" onClick={(e) => { e.stopPropagation(); setSheet({ clientId: r.client_id, day: r.day }); }}>{nameOf(r)}</button>
                                <div className="mpy-muted">{r.phone || ' '}</div>
                                {/* A phone shows the shipper, the net and Pay: the day's cash and the status come under the name */}
                                <div className="mpy-dphone">
                                  <span className="mpy-muted">{t('payouts.byday.cash', 'Cash collected')} <bdi dir="ltr">{num(r.cash)}</bdi> · {t('payouts.byday.fees', 'Delivery fees')} <bdi dir="ltr">{r.fees + r.vat > 0.004 ? `− ${num(Number(r.fees) + Number(r.vat))}` : '0'}</bdi></span>
                                  {r.with_drivers > 0.004 && <span className="mpy-warn">{t('payouts.still_with_drivers', { amount: money(r.with_drivers), defaultValue: '{{amount}} still with drivers' })}</span>}
                                  <span className={`mpy-status ${tone}`}>{label}</span>
                                </div>
                              </td>
                              <td className="num mpy-dwide">{r.orders}</td>
                              <td className="num mpy-dwide">{num(r.cash)}
                                {r.with_drivers > 0.004 && <div className="mpy-warn">{t('payouts.still_with_drivers', { amount: money(r.with_drivers), defaultValue: '{{amount}} still with drivers' })}</div>}
                                {r.waiting_close > 0.004 && <div className="mpy-warn">{t('payouts.waiting_close', { amount: money(r.waiting_close), n: r.waiting_close_orders, defaultValue: '{{amount}} waits for {{n}} orders to be closed' })}</div>}
                              </td>
                              <td className="num mpy-dwide"><bdi dir="ltr">{r.fees > 0.004 ? `− ${num(r.fees)}` : '0'}</bdi></td>
                              {hasVat && <td className="num mpy-dwide"><bdi dir="ltr">{r.vat > 0.004 ? `− ${num(r.vat)}` : '0'}</bdi></td>}
                              {hasOther && <td className="num mpy-dwide"><bdi dir="ltr">{signedNum(r.other)}</bdi>{parts.map(x => <div key={x} className="mpy-muted">{x}</div>)}</td>}
                              <td className="num"><b className={r.net < -0.004 ? 'neg' : ''}><bdi dir="ltr">{r.net < -0.004 ? `− ${money(-r.net)}` : money(r.net)}</bdi></b>
                                {r.carried < -0.004 && r.status === 'ready' && <div className="mpy-muted">{t('payouts.byday.with_carried', { amount: money(-r.carried), day: dayShort(r.from), defaultValue: '{{amount}} owed from {{day}} comes off' })}</div>}
                              </td>
                              <td className="mpy-dwide"><span className={`mpy-status ${tone}`}>{label}</span></td>
                              {isAdmin && (
                                <td onClick={e => e.stopPropagation()}>
                                  {dayReady(r) && <button type="button" className="mpy-btn small" onClick={() => setSheet({ clientId: r.client_id, day: r.day, pay: true })}
                                    aria-label={t('payouts.pay_amount', { amount: money(r.pay), defaultValue: 'Pay {{amount}}' })}>
                                    <span className="mpy-dlong">{t('payouts.pay_amount', { amount: money(r.pay), defaultValue: 'Pay {{amount}}' })}</span>
                                    <span className="mpy-dshort">{t('payouts.byday.pay', 'Pay')}</span></button>}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
        </section>
      ) : (
      <section className="mpy-card">
        {loading ? <div className="mpy-muted mpy-pad">{t('common.loading', 'Loading…')}</div>
          : !rows.length ? (
            <div className="mpy-empty">
              {shipper ? (<>
                <b>{t('payouts.shipper.none_title', 'Nothing open for this shipper')}</b>
                <p>{t('payouts.shipper.none_sub', 'Nothing waits to be paid with the filters chosen. Their payouts made are below.')}</p>
              </>) : (<>
                <b>{t('cod.merchants.none_title', 'Nothing owed to merchants')}</b>
                <p>{t('cod.merchants.none_sub', 'When drivers hand in cash for a merchant’s orders, it shows here ready to pay out.')}</p>
              </>)}
            </div>
          ) : (<>
            <div className="mpy-scroll">
              <table className="mpy-table">
                <thead>
                  <tr>
                    {isAdmin && <th className="mpy-check"><input type="checkbox" checked={allReady} onChange={toggleAll} disabled={!ready.length} aria-label={t('payouts.select_ready', 'Select every ready merchant')} /></th>}
                    <th>{t('cod.merchants.col_merchant', 'Merchant')}</th>
                    <th className="num">{t('payouts.col.cod_in', 'COD in')}</th>
                    <th className="num">{t('payouts.col.fees', 'Fees')}</th>
                    <th className="num">{t('payouts.col.refunds', 'Refunds')}</th>
                    <th className="num">{t('cod.merchants.col_payable', 'To pay')}</th>
                    <th>{t('payouts.col.status', 'Status')}</th>
                    <th>{t('payouts.col.last', 'Last paid')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(r => {
                    const [tone, label] = statusOf(r);
                    const canTick = isAdmin && r.payable > 0.004 && !r.hold && !r.waiting;
                    return (
                      <tr key={r.client_id} className={selected.has(r.client_id) ? 'on' : ''} onClick={() => setSheet({ clientId: r.client_id })}>
                        {isAdmin && (
                          <td className="mpy-check" onClick={e => e.stopPropagation()}>
                            {canTick && <input type="checkbox" checked={selected.has(r.client_id)} onChange={() => toggle(r.client_id)} aria-label={t('payouts.select_one', { name: nameOf(r), defaultValue: 'Select {{name}}' })} />}
                          </td>
                        )}
                        <td>
                          <button type="button" className="mpy-name" onClick={(e) => { e.stopPropagation(); setSheet({ clientId: r.client_id }); }}>{nameOf(r)}</button>
                          <div className="mpy-muted">{[r.company_name && r.name ? r.name : null, r.phone].filter(Boolean).join(' · ') || ' '}</div>
                        </td>
                        <td className="num">{num(r.cod_received)}<div className="mpy-muted">{t('cod.merchants.n_orders', { count: r.received_orders, defaultValue: '{{count}} orders' })}</div></td>
                        <td className="num">{r.fees_settled > 0 ? `− ${num(r.fees_settled)}` : '0'}</td>
                        <td className="num">{r.refunds_applied > 0 ? `− ${num(r.refunds_applied)}` : '0'}</td>
                        <td className="num"><b>{money(r.payable)}</b>
                          {r.cod_with_drivers > 0.004 && <div className="mpy-warn">{t('payouts.still_with_drivers', { amount: money(r.cod_with_drivers), defaultValue: '{{amount}} still with drivers' })}</div>}
                          {/* Part payments made since the last payout (Nov 22 2026): already off what is shown */}
                          {r.part_paid_due > 0.004 && <div className="mpy-muted">{t('payouts.paid_ahead', { amount: money(r.part_paid_due), defaultValue: '{{amount}} paid ahead, taken off' })}</div>}
                          {/* Finance waits for Closed (Nov 19 2026): handed in cash of orders not closed yet waits */}
                          {r.cod_waiting_close > 0.004 && <div className="mpy-warn">{t('payouts.waiting_close', { amount: money(r.cod_waiting_close), n: r.waiting_close_orders, defaultValue: '{{amount}} waits for {{n}} orders to be closed' })}</div>}
                        </td>
                        <td><span className={`mpy-status ${tone}`}>{label}</span></td>
                        <td className="mpy-muted">{r.last_payout_at ? date(r.last_payout_at) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {hidden.length > 0 && (
              <div className="mpy-more">
                <span>{showAll ? '' : t('payouts.more_merchants', { count: hidden.length, amount: money(hidden.reduce((a, r) => a + (Number(r.payable) || 0), 0)), defaultValue: '{{count}} more merchants · {{amount}}' })}</span>
                <button type="button" className="mpy-link" onClick={() => setShowAll(v => !v)}>{showAll ? t('payouts.show_less', 'Show less') : t('payouts.show_all', 'Show all')}</button>
              </div>
            )}
          </>)}
      </section>
      )}

      {!shipper && <SenderPaybacks t={t} lang={lang} data={senders} money={money} isAdmin={isAdmin} company={tenant?.name || ''} showToast={showToast}
        open={payBack} setOpen={setPayBack} onPaid={load} />}

      <section className="mpy-card">
        <div className="mpy-hhead">
          <h2 className="mpy-h2">{t('payouts.history', 'Payouts made')}
            {!histRange && !shipper && summary?.paid_30d?.count > 0 && <small>{t('payouts.paid_30d', { count: summary.paid_30d.count, amount: money(summary.paid_30d.amount), defaultValue: 'Last 30 days: {{count}} payouts · {{amount}}' })}</small>}
            {histRange && <small><bdi>{rangeText}</bdi></small>}
          </h2>
        </div>
        {histRange && histDays && (
          <p className="mpy-hnote" role="status" aria-live="polite">
            <b>{t('payouts.days.total', { n: histDays.count, amount: money(histDays.amount), defaultValue: 'Payouts: {{n}} · {{amount}}' })}</b>
            {histDays.undone > 0 && <span> · {t('payouts.days.undone', { n: histDays.undone, defaultValue: 'Undone and not counted: {{n}}' })}</span>}
            {history.length >= HIST_CAP && <span> · {t('payouts.days.capped', { n: HIST_CAP, defaultValue: 'the newest {{n}} are listed' })}</span>}
          </p>
        )}
        {history.length ? (<div className={histLoading ? 'mpy-hbusy' : ''}>
          <div className="mpy-scroll">
            <table className="mpy-table">
              <thead>
                <tr>
                  <th>{t('cod.merchants.col_date', 'Date')}</th>
                  <th>{t('cod.merchants.col_merchant', 'Merchant')}</th>
                  <th>{t('payouts.col.number', 'Number')}</th>
                  <th className="num">{t('payouts.col.cod_in', 'COD in')}</th>
                  <th className="num">{t('payouts.col.fees', 'Fees')}</th>
                  <th className="num">{t('cod.merchants.col_paid', 'Paid')}</th>
                  <th>{t('cod.merchants.method', 'Paid by')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {history.map(p => (
                  <tr key={p.id} className={p.voided_at ? 'undone' : ''} onClick={() => setSheet({ payoutId: p.id })}>
                    <td className="mpy-muted">{date(p.created_at)}</td>
                    <td><b>{p.company_name || p.full_name || '—'}</b>{p.created_by_name && <div className="mpy-muted">{t('payouts.sheet.by', { name: p.created_by_name, defaultValue: 'By {{name}}' })}</div>}</td>
                    {/* A part payment and an undone payout say so (Nov 22 2026) */}
                    <td>MPAY-{p.id}{p.pay_day && <span className="mpy-tag day">{t('payouts.byday.for_day', { day: p.pay_from && p.pay_from < p.pay_day ? t('merchantStatement.pdf.period', { from: dayShort(p.pay_from), to: dayShort(p.pay_day), defaultValue: '{{from}} to {{to}}' }) : dayShort(p.pay_day), defaultValue: 'For {{day}}' })}</span>}
                      {p.part && <span className="mpy-tag part">{t('payouts.chip_part', 'Part payment')}</span>}
                      {p.voided_at && <span className="mpy-tag undone" title={p.void_reason || ''}>{t('payouts.chip_undone', 'Undone')}</span>}</td>
                    <td className="num">{p.part ? '' : num(p.cod_total)}</td>
                    <td className="num">{p.part ? '' : Number(p.fees_applied) > 0 ? `− ${num(p.fees_applied)}` : '0'}</td>
                    <td className="num"><b>{money(p.amount)}</b></td>
                    <td className="mpy-muted">{[methodLabel(t, p.method), p.reference].filter(Boolean).join(' · ') || '—'}</td>
                    <td onClick={e => e.stopPropagation()}>
                      <button type="button" className="mpy-btn small" onClick={() => pdf(p.id)} aria-label={t('payouts.pdf_of', { number: `MPAY-${p.id}`, defaultValue: 'PDF of {{number}}' })}><Page width={14} height={14} /> PDF</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>) : <p className="mpy-muted mpy-pad">{histRange ? t('payouts.days.none', 'No payouts in these days') : t('payouts.no_history', 'No payouts made yet')}</p>}
      </section>

      {isAdmin && !byDay && chosen.length > 0 && !payMany && (
        <div className="mpy-bar" role="region" aria-label={t('payouts.selected_label', 'Selected merchants')}>
          <div>
            <b>{t('payouts.selected', { count: chosen.length, amount: money(chosenTotal), defaultValue: '{{count}} merchants selected · {{amount}}' })}</b>
            <small>{chosen.some(r => rule?.applies && r.payable > rule.above + 0.004)
              ? t('payouts.bar_second', { amount: `${cur} ${fmt0(rule.above)}`, defaultValue: 'Above {{amount}}, so a second admin confirms' })
              : t('cod.merchants.confirm_text', 'This records the payout; it doesn’t send money. Make the transfer yourself.')}</small>
          </div>
          <button type="button" className="mpy-btn ghost-light" onClick={() => setSelected(new Set())}>{t('payouts.clear', 'Clear')}</button>
          <button type="button" className="mpy-btn primary" onClick={() => setPayMany({ method: 'bank_transfer', reference: '' })}>
            {t('payouts.pay_n', { count: chosen.length, defaultValue: 'Pay {{count}} merchants' })}
          </button>
        </div>
      )}

      {payMany && (
        <PayManyDialog t={t} money={money} list={payDayList ? payDayList.list : chosen}
          total={payDayList ? payDayList.list.reduce((a, r) => a + (Number(r.payable) || 0), 0) : chosenTotal} form={payMany} setForm={setPayMany} progress={progress}
          dayText={payDayList ? dayLong(payDayList.day) : null}
          onCancel={() => { if (!progress) { setPayMany(null); setPayDayList(null); } }} onConfirm={payAll} nameOf={nameOf} />
      )}

      {daysEdit && (
        <DaysDialog t={t} lang={lang} value={daysEdit} setValue={setDaysEdit} saving={savingDays} cur={cur} admins={rule?.admins || 0}
          onCancel={() => !savingDays && setDaysEdit(null)} onSave={saveDays} />
      )}

      {sheet && (
        <PayoutSheet key={sheet.clientId ? `c${sheet.clientId}-${sheet.day || ''}` : `p${sheet.payoutId}`} clientId={sheet.clientId || null} payoutId={sheet.payoutId || null}
          day={sheet.day || null} startPay={!!sheet.pay}
          canPay={isAdmin} currency={cur} showToast={showToast} onClose={() => setSheet(null)} onPaid={() => load()} />
      )}
    </div>
  );
}

/** Confirm paying the ticked merchants: one method and reference for all, then each payout in turn */
function PayManyDialog({ t, money, list, total, form, setForm, progress, onCancel, onConfirm, nameOf, dayText = null }) {
  const ref = useModalA11y(true, onCancel, { closeOnEsc: !progress });
  const hubNeeded = useHubNeeded();
  const hubMissing = form.method === 'cash' && hubNeeded && !form.hub; // cash leaves a hub (release 2.1c, D93)
  return (
    <div className="mpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={ref} className="mpy-dialog" role="dialog" aria-modal="true" aria-labelledby="mpy-pay-title">
        <header><h2 id="mpy-pay-title">{dayText ? t('payouts.byday.pay_n_day', { n: list.length, day: dayText, defaultValue: 'Pay {{n}} shippers for {{day}}' })
          : t('payouts.pay_n', { count: list.length, defaultValue: 'Pay {{count}} merchants' })}</h2>
          <button type="button" className="mpy-x" onClick={onCancel} disabled={!!progress} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        {/* Each one is paid their whole balance (owner, Nov 22 2026) */}
        <p className="mpy-whole">{dayText ? t('payouts.byday.pays_day_each', 'Each shipper is paid this day only. Their other days stay open.')
          : t('payouts.pays_whole_each', 'Each shipper is paid their whole balance')}</p>
        <ul className="mpy-paylist">
          {list.map(r => <li key={r.client_id}><span>{nameOf(r)}</span><b>{money(r.payable)}</b></li>)}
          <li className="total"><span>{t('payouts.total', 'Total')}</span><b>{money(total)}</b></li>
        </ul>
        <div className="mpy-payform">
          <label>{t('cod.merchants.method', 'Paid by')}
            <select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))} disabled={!!progress}>
              {PAY_METHODS.map(m => <option key={m} value={m}>{methodLabel(t, m)}</option>)}
            </select>
          </label>
          <label>{t('payouts.ref_label', 'Note or transfer number, optional')}
            <input value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} maxLength={100} disabled={!!progress}
              placeholder={t('payouts.ref_ph', 'For example FT26112201')} aria-describedby="mpy-many-ref-hint" />
            <small id="mpy-many-ref-hint" className="mpy-hint">{t('payouts.ref_hint', 'A note only, never an amount')}</small>
          </label>
          {form.method === 'cash' && <HubPick t={t} value={form.hub || ''} onChange={v => setForm(f => ({ ...f, hub: v }))} disabled={!!progress} />}
        </div>
        <p className="mpy-note">{t('cod.merchants.confirm_text', 'This records the payout; it doesn’t send money. Make the transfer yourself.')}</p>
        <footer>
          <button type="button" className="mpy-btn" onClick={onCancel} disabled={!!progress}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="mpy-btn primary" onClick={onConfirm} disabled={!!progress || hubMissing} data-modal-primary>
            {progress ? t('payouts.paying_n', { done: progress.done + 1, total: progress.total, defaultValue: 'Recording {{done}} of {{total}}…' })
              : <><Check width={15} height={15} /> {t('payouts.record_n', { count: list.length, amount: money(total), defaultValue: 'Record {{count}} payouts · {{amount}}' })}</>}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** The payout rules: the company's payout days (D20), weekday chips, at least one; and the amount above which a second
 *  admin confirms a payout (D18, release 2.1d; 0 = off) */
function DaysDialog({ t, lang, value, setValue, saving, cur, admins, onCancel, onSave }) {
  const ref = useModalA11y(true, onCancel, { closeOnEsc: !saving });
  const days = value.days;
  const flip = (d) => setValue(v => ({ ...v, days: v.days.includes(d) ? v.days.filter(x => x !== d) : [...v.days, d] }));
  const aboveOk = String(value.above ?? '').trim() === '' || Number(String(value.above).replace(',', '.')) >= 0;
  return (
    <div className="mpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={ref} className="mpy-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="mpy-days-title">
        <header><h2 id="mpy-days-title">{t('payouts.rules_title', 'Payout rules')}</h2>
          <button type="button" className="mpy-x" onClick={onCancel} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <p className="mpy-note">{t('payouts.days_sub', 'The days you pay merchants. They set the next payout on this page; nothing is paid by itself.')}</p>
        <div className="mpy-days" role="group" aria-label={t('payouts.days_title', 'Payout days')}>
          {WEEK.map(d => (
            <button key={d} type="button" className={days.includes(d) ? 'on' : ''} aria-pressed={days.includes(d)} onClick={() => flip(d)} disabled={saving}>
              {weekdayName(d, lang, 'short')}
            </button>
          ))}
        </div>
        {!days.length && <p className="mpy-warn">{t('payouts.days_none', 'Choose at least one day')}</p>}
        {/* Pay shippers: everything open, or one day at a time (Nov 24 2026) */}
        <div className="mpy-paymode" role="radiogroup" aria-label={t('payouts.byday.setting', 'Pay shippers')}>
          <b>{t('payouts.byday.setting', 'Pay shippers')}</b>
          <label><input type="radio" name="mpy-paymode" checked={!value.byDay} onChange={() => setValue(v => ({ ...v, byDay: false }))} disabled={saving} />
            <span><b>{t('payouts.byday.mode_all', 'Everything open')}</b><small>{t('payouts.byday.mode_all_sub', 'One payout pays all the shipper is owed.')}</small></span></label>
          <label><input type="radio" name="mpy-paymode" checked={!!value.byDay} onChange={() => setValue(v => ({ ...v, byDay: true }))} disabled={saving} />
            <span><b>{t('payouts.byday.mode_day', 'Day by day')}</b><small>{t('payouts.byday.mode_day_sub', 'Each day’s orders are paid on their own. Other days stay open.')}</small></span></label>
        </div>
        <div className="mpy-payform one">
          <label>{t('payouts.second_label', { currency: cur, defaultValue: 'A second admin confirms payouts above ({{currency}})' })}
            <input inputMode="decimal" value={value.above} onChange={e => setValue(v => ({ ...v, above: e.target.value.replace(/[^\d.,]/g, '') }))} disabled={saving} aria-invalid={!aboveOk} />
          </label>
        </div>
        <p className="mpy-note">{admins < 2 ? t('payouts.second_one_admin', 'You have one admin: payouts go through and are kept in the audit log until there is a second.')
          : t('payouts.second_hint', '0 turns it off. The admin who pays can’t confirm it.')}</p>
        <footer>
          <button type="button" className="mpy-btn" onClick={onCancel} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="mpy-btn primary" onClick={onSave} disabled={saving || !days.length || !aboveOk} data-modal-primary>{t('payouts.rules_save', 'Save')}</button>
        </footer>
      </div>
    </div>
  );
}
