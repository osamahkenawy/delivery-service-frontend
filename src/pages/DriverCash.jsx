/**
 * Cashflow › Driver cash (release 2.1b, Figma C2 184:300; CASHFLOW.md F5, F6, decisions D16 and D21).
 *  - Its number cards moved to Pulse (docs/pulse-2026-11): with drivers, over the limit, oldest cash, handed in today.
 *  - Every driver holding cash (GET /cod/drivers-cash): the cash held and its orders, the oldest cash, the share of the
 *    company's cash limit (Settings › Order limits), the last hand in. The most first.
 *  - Collect cash, beside the list: the chosen driver's orders, planned and taken (GET /cod/drivers/:id/collect), the
 *    cash counted at the desk, each short at the door with the driver's note and "Take it from <name>'s pay at
 *    closing" (on unless waived, D16), the hub and who received it; Confirm (POST /cod/drivers/:id/collect) settles
 *    them through the one settle path, then the receipt: printed, or on WhatsApp with every order on it (the driver
 *    also gets it in the app).
 * /cod?driver=<id> opens that driver (the Overview's Needs you now, the bell). /cod?tab=orders keeps the old lists.
 * The city filter (Nov 16 2026, ?city=): only the drivers holding cash from an order in that city, each with all of their
 * cash (Collect cash takes all of it), and a line under the header says so.
 * Release 1.8f-f (R23): a short a merchant case decided shows its case with no switch and is never charged here; an order
 * whose lost parcel a case paid is left out of the list, the totals and what is sent, with a line saying why.
 */
import { useState, useEffect, useCallback, useContext, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Download, Check, Printer } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import { useWarehouses } from '../components/warehouses/WarehousePicker';
import { formatServerDate, fmtServerTime } from '../lib/dates';
import { CashflowHeader } from './CashflowOverview';
import CityFilter from '../components/CityFilter';
import { useOrderCities } from '../lib/orderCities';
import { payLabel } from '../lib/paymentMethods';
import './DriverCash.css';

// How the customer paid at the door (Velora, Nov 19 2026): only cash is counted at the desk and goes to the hub's cash
const DOOR_METHODS = ['cash', 'card', 'payment_link', 'bank_transfer'];

const FIRST_ORDERS = 5;
// A name in another script keeps its own direction inside the sentence (Unicode first strong isolate)
const iso = (v) => `${String.fromCharCode(0x2068)}${v ?? ''}${String.fromCharCode(0x2069)}`;
// An order number inside a sentence reads left to right (left to right isolate)
const ltrOf = (v) => `${String.fromCharCode(0x2066)}${v ?? ''}${String.fromCharCode(0x2069)}`;
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const waDigits = (phone) => String(phone || '').trim().replace(/^00/, '').replace(/\D/g, '');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default function DriverCash({ fallback = null }) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab');
  if (tab === 'orders' || tab === 'merchants') return fallback;
  return <DriverCashPage params={params} setParams={setParams} />;
}

function DriverCashPage({ params, setParams }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { user, tenant } = useContext(AuthContext) || {};
  const { toasts, showToast } = useToast();
  const cur = tenant?.currency || '';
  const fmt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const money = (v) => `${cur} ${fmt(v)}`.trim();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(null); // driver id
  const [keep, setKeep] = useState(null);     // { row } of the driver just collected: the receipt stays until closed
  const panelRef = useRef(null);

  const city = params.get('city') || '';
  const { nameOf: cityName } = useOrderCities();
  const pickCity = (v) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set('city', v); else n.delete('city'); return n; }, { replace: true });
  const load = useCallback(async () => {
    try {
      const r = await api.get(city ? `/cod/drivers-cash?city=${encodeURIComponent(city)}` : '/cod/drivers-cash');
      if (r?.success) { setData(r.data); setFailed(false); } else setFailed(true);
    } catch { setFailed(true); }
  }, [city]);
  useEffect(() => { load(); }, [load]);
  // Traseallo AI (AI-7b): cash taken in from a confirm card in the panel → the list shows it at once
  useEffect(() => {
    const on = (e) => { if (e.detail?.kind === 'collect_cash') load(); };
    window.addEventListener('tr:ai-action-done', on);
    return () => window.removeEventListener('tr:ai-action-done', on);
  }, [load]);

  // The driver to show: ?driver=<id>, else the one chosen, else the first (the most cash)
  const wanted = params.get('driver');
  useEffect(() => {
    if (!data) return;
    if (wanted) {
      const id = Number(wanted);
      if (data.rows.some(r => r.driver_id === id)) setPicked(id);
      setParams(p => { const n = new URLSearchParams(p); n.delete('driver'); return n; }, { replace: true });
      setTimeout(() => panelRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 50);
    } else if (!data.rows.some(r => r.driver_id === picked) && keep?.row.driver_id !== picked) setPicked(data.rows[0]?.driver_id ?? null);
  }, [data, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = (n) => (n == null ? '' : n === 0 ? t('driverCash.today', 'Today') : t('driverCash.days', { count: n, defaultValue: '{{count}} days' }));
  const dayOf = (v) => formatServerDate(v, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
  const when = (iso8601) => {
    if (!iso8601) return t('driverCash.never', 'Not yet');
    const d = dayOf(iso8601), time = fmtServerTime(iso8601, lang);
    if (d === dayOf(new Date())) return t('driverCash.today_at', { time, defaultValue: 'Today {{time}}' });
    if (d === dayOf(new Date(Date.now() - 86400000))) return t('driverCash.yesterday_at', { time, defaultValue: 'Yesterday {{time}}' });
    return `${formatServerDate(iso8601, { day: 'numeric', month: 'short' }, lang)} ${time}`;
  };
  const rows = data?.rows || [];
  const chosen = rows.find(r => r.driver_id === picked) || (keep?.row.driver_id === picked ? keep.row : null);

  const exportCsv = () => {
    if (!data) return;
    const head = ['Driver', 'Zone', 'Phone', 'Cash held', 'Orders', 'Oldest cash (days)', 'Limit', 'Share of the limit (%)', 'Last handed in'];
    const lines = rows.map(r => [r.name, r.zone || '', r.phone || '', r.held, r.orders, r.oldest_days ?? '', r.limit ?? '', r.pct ?? '', r.last_handed_in_at || '']);
    const csv = String.fromCharCode(0xFEFF) + [head, ...lines].map(l => l.map(v => (typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`)).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `driver-cash-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const collectTop = () => {
    const top = rows.find(r => r.over) || rows[0];
    if (top) setPicked(top.driver_id);
    setTimeout(() => panelRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 50);
  };

  const actions = (
    <>
      <CityFilter value={city} onChange={pickCity} />
      <button type="button" className="dcs-btn" onClick={exportCsv} disabled={!rows.length}><Download width={16} height={16} /> {t('cashflowOverview.export', 'Export')}</button>
      <button type="button" className="dcs-btn primary" onClick={collectTop} disabled={!rows.length}>{t('driverCash.collect_cash', 'Collect cash')}</button>
    </>
  );

  return (
    <div className="cfo dcs">
      <Toast toasts={toasts} />
      <CashflowHeader actions={actions} current="/cod" />
      {city && <p className="cityf-note" role="status">{t('cityFilter.drivers_note', { city: cityName(city), defaultValue: 'Drivers holding cash from orders in {{city}}. Each amount is all the cash that driver holds.' })}</p>}
      {failed && <div className="dcs-error" role="alert">{t('driverCash.load_failed', 'Couldn’t load the drivers’ cash.')} <button type="button" className="dcs-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>}

      <div className="dcs-grid">
        <section className="dcs-card dcs-list" aria-label={t('driverCash.list', 'Drivers holding cash')}>
          {!data ? <p className="dcs-muted dcs-pad">{t('common.loading', 'Loading…')}</p> : !rows.length ? (
            <div className="dcs-empty">
              <b>{t('driverCash.none_title', 'No cash with drivers')}</b>
              <p>{t('driverCash.none_sub', 'When a driver delivers a cash order, the cash shows here until it is handed in.')}</p>
            </div>
          ) : (
            <table className="dcs-table">
              <thead>
                <tr>
                  <th>{t('driverCash.col_driver', 'Driver')}</th>
                  <th>{t('driverCash.col_held', 'Cash held')}</th>
                  <th>{t('driverCash.col_oldest', 'Oldest')}</th>
                  <th>{t('driverCash.col_limit', 'Limit')}</th>
                  <th>{t('driverCash.col_last', 'Last handed in')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const tone = r.pct == null ? '' : r.pct > 100 ? 'over' : r.pct >= 75 ? 'near' : 'ok';
                  return (
                    <tr key={r.driver_id} className={r.driver_id === picked ? 'on' : ''} onClick={() => setPicked(r.driver_id)}
                      tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(r.driver_id); } }}
                      aria-selected={r.driver_id === picked}>
                      <td className="dcs-c-driver">
                        <span className="dcs-avatar" aria-hidden="true">{initials(r.name)}</span>
                        <span><b>{r.name}</b><small>{r.zone ? t('driverCash.based_at', { place: r.zone, defaultValue: 'Based at {{place}}' }) : (r.phone ? <bdi dir="ltr">{r.phone}</bdi> : '')}</small></span>
                      </td>
                      <td className="dcs-c-held"><b>{money(r.held)}</b><small>{t('driverCash.n_orders', { count: r.orders, defaultValue: '{{count}} orders' })}</small>
                        {/* Paid by card or bank transfer at the door (driver app): not cash, still confirmed at the hand in */}
                        {r.other_way > 0 && <small className="dcs-other">{t('driverCash.other_way', { amount: money(r.other_way), defaultValue: '+ {{amount}} by card or transfer' })}</small>}</td>
                      <td className={`dcs-c-oldest${r.oldest_days > 0 ? ' late' : ''}`}><span className="dcs-ph">{t('driverCash.col_oldest', 'Oldest')} </span>{days(r.oldest_days)}</td>
                      <td className="dcs-c-limit">
                        {r.pct == null ? <small className="dcs-muted">{t('driverCash.no_limit', 'No limit set')}</small> : (<>
                          <span className={`dcs-bar ${tone}`} aria-hidden="true"><i style={{ width: `${Math.min(100, r.pct)}%` }} /></span>
                          <small className={tone === 'over' ? 'dcs-red' : ''}>{t('driverCash.pct_of', { pct: r.pct, amount: money(r.limit), defaultValue: '{{pct}}% of {{amount}}' })}</small>
                        </>)}
                      </td>
                      <td className="dcs-c-last"><span className="dcs-ph">{t('driverCash.col_last', 'Last handed in')} </span>{when(r.last_handed_in_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <aside className="dcs-card dcs-panel" ref={panelRef} aria-live="polite">
          {chosen ? (
            <CollectPanel key={chosen.driver_id} t={t} lang={lang} driverRow={chosen} money={money} fmt={fmt} user={user} tenant={tenant}
              showToast={showToast} onDone={() => { setKeep({ row: chosen }); load(); }}
              onClose={() => { setKeep(null); setPicked(rows[0]?.driver_id ?? null); }} />
          ) : (
            <p className="dcs-muted dcs-pad">{data ? t('driverCash.nothing_to_collect', 'Nothing to collect now.') : ''}</p>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Collect cash from one driver (F5): the orders, the count, the shorts (D16), confirm, then the receipt */
function CollectPanel({ t, lang, driverRow, money, fmt, user, tenant, showToast, onDone, onClose }) {
  const hubs = useWarehouses();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [counted, setCounted] = useState('');
  const [waived, setWaived] = useState(() => new Set()); // order ids whose short isn't taken from pay; 'handover'
  const [hub, setHub] = useState('');
  const [all, setAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [paidBy, setPaidBy] = useState({}); // order id → cash | card | payment_link | bank_transfer
  const [countTouched, setCountTouched] = useState(false);
  const name = firstName(driverRow.name);

  useEffect(() => {
    let live = true;
    api.get(`/cod/drivers/${driverRow.driver_id}/collect`).then((r) => {
      if (!live) return;
      if (r?.success) {
        setData(r.data);
        const map = Object.fromEntries((r.data.orders || []).map(o => [o.id, o.paid_by || 'cash']));
        setPaidBy(map);
        // The box starts at what should be on the desk: the cash, less the pay the driver keeps at the hand in
        const cash = Math.round((r.data.orders || []).filter(o => (map[o.id] || 'cash') === 'cash').reduce((s, o) => s + o.taken, 0) * 100) / 100;
        const keep = Math.min(Math.round(Number(r.data.settle?.pay_now || 0) * 100) / 100, cash);
        setCounted(String(Math.round((cash - keep) * 100) / 100));
      } else setFailed(true);
    }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [driverRow.driver_id]);
  useEffect(() => { if (hubs?.length === 1) setHub(String(hubs[0].id)); }, [hubs]);

  const methodOf = (o) => paidBy[o.id] || o.paid_by || 'cash';
  const methodLabel = (m) => (!m || m === 'cash' ? t('driverCash.method_cash', 'Cash') : payLabel(t, m));
  const sentOrders = (data?.orders || []);
  const cashTotal = Math.round(sentOrders.filter(o => methodOf(o) === 'cash').reduce((s, o) => s + o.taken, 0) * 100) / 100;
  // Pay settled at the hand in: the driver keeps it, so the desk counts the rest and the count is judged against that
  const payNow = Math.min(Math.round(Number(data?.settle?.pay_now || 0) * 100) / 100, cashTotal);
  const expected = Math.round((cashTotal - payNow) * 100) / 100;
  const methodTotals = DOOR_METHODS.map(m => [m, Math.round(sentOrders.filter(o => methodOf(o) === m).reduce((s, o) => s + o.taken, 0) * 100) / 100]).filter(([, v]) => v > 0.004);
  const setMethod = (o, m) => {
    const next = { ...paidBy, [o.id]: m };
    setPaidBy(next);
    // The count follows the cash until someone types it
    if (!countTouched) {
      const cash = Math.round(sentOrders.filter(x => (next[x.id] || x.paid_by || 'cash') === 'cash').reduce((s, x) => s + x.taken, 0) * 100) / 100;
      setCounted(String(Math.round((cash - Math.min(payNow, cash)) * 100) / 100));
    }
  };
  const count = Number(String(counted).replace(',', '.'));
  // Only the cash is counted: nothing to count when every order was paid another way
  const countOk = Number.isFinite(count) && count >= 0 && (count > 0 || expected <= 0.004);
  const diff = data && countOk ? Math.round((count - expected) * 100) / 100 : 0;
  const hubName = hubs?.find(h => String(h.id) === hub)?.name || '';
  const flip = (k) => setWaived(w => { const n = new Set(w); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  // Decided by a merchant case (release 1.8f-f): never charged here; left out: never sent
  const decided = new Set((data?.case_decided || []).map(x => Number(x.order_id)));
  const leftOut = new Set((data?.left_out || []).map(x => Number(x.order_id)));
  const orders = (data?.orders || []).filter(o => !leftOut.has(Number(o.id)));
  const confirm = async () => {
    if (!data || !countOk) return;
    setSaving(true);
    try {
      const r = await api.post(`/cod/drivers/${driverRow.driver_id}/collect`, {
        order_ids: data.orders.filter(o => !leftOut.has(Number(o.id))).map(o => o.id), counted: count,
        charge_shorts: data.shorts.filter(x => !waived.has(x.order_id) && !decided.has(Number(x.order_id))).map(x => x.order_id),
        charge_handover: !waived.has('handover'), warehouse_id: hub ? Number(hub) : undefined,
        paid_by: Object.fromEntries(sentOrders.filter(o => !leftOut.has(Number(o.id))).map(o => [o.id, methodOf(o)])),
      });
      if (r?.success) { setReceipt(r.data); onDone(); }
      else showToast(r?.message || t('driverCash.collect_failed', 'Couldn’t record the cash. Try again.'), 'error');
    } catch (err) { showToast(err?.message || t('driverCash.collect_failed', 'Couldn’t record the cash. Try again.'), 'error'); }
    setSaving(false);
  };

  // The receipt, printed: the orders, planned and taken, the count, who received it and where
  const print = () => {
    const rec = receipt || (data && { driver: data.driver, orders: orders.map(o => ({ ...o, paid_by: methodOf(o) })), planned_total: data.planned_total, taken_total: data.taken_total,
      by_method: Object.fromEntries(methodTotals), cash_taken: cashTotal,
      counted: countOk ? count : cashTotal, hub: hubName ? { name: hubName } : null, received_by: user?.full_name, at: new Date().toISOString(), reference: null });
    if (!rec) return;
    const rtl = (document.documentElement.dir || '') === 'rtl';
    const html = `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(rec.reference || t('driverCash.print_title', 'Cash handover'))}</title>
<style>body{font-family:system-ui,sans-serif;color:#0b1533;margin:28px}h1{font-size:20px;margin:0 0 4px}p{margin:2px 0;color:#334155;font-size:13px}
table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px}th,td{padding:6px 8px;border-bottom:1px solid #e3e8ef;text-align:start}th{font-size:11px;text-transform:uppercase;color:#64748b}
td.n,th.n{text-align:end}tfoot td{font-weight:700}tfoot tr.m td{font-weight:400;color:#475569}.draft{color:#b45309;font-weight:600}.sign{margin-top:40px;display:flex;gap:40px}.sign div{flex:1;border-top:1px solid #94a3b8;padding-top:6px;font-size:12px;color:#64748b}</style></head><body>
<h1>${esc(tenant?.name || '')} · ${esc(t('driverCash.print_title', 'Cash handover'))}</h1>
<p>${esc(t('driverCash.print_driver', 'Driver'))}: <b>${esc(rec.driver?.name)}</b></p>
<p>${esc(formatServerDate(rec.at, { dateStyle: 'medium', timeStyle: 'short' }, lang))}${rec.hub?.name ? ` · ${esc(rec.hub.name)}` : ''}${rec.received_by ? ` · ${esc(t('driverCash.print_by', { name: rec.received_by, defaultValue: 'Received by {{name}}' }))}` : ''}</p>
<p>${rec.reference ? `${esc(t('driverCash.print_ref', 'Receipt'))}: <b>${esc(rec.reference)}</b>` : `<span class="draft">${esc(t('driverCash.print_draft', 'Not confirmed yet'))}</span>`}</p>
<table><thead><tr><th>${esc(t('driverCash.col_order', 'Order'))}</th><th class="n">${esc(t('driverCash.col_planned', 'Planned'))}</th><th class="n">${esc(t('driverCash.col_taken', 'Taken'))}</th><th>${esc(t('driverCash.col_paid_by', 'Paid by'))}</th></tr></thead><tbody>
${rec.orders.map(o => `<tr><td>${esc(o.order_number)}${o.area ? ` · ${esc(o.area)}` : ''}</td><td class="n">${esc(fmt(o.planned))}</td><td class="n">${esc(fmt(o.taken))}</td><td>${esc(methodLabel(o.paid_by))}</td></tr>`).join('')}
</tbody><tfoot><tr><td>${esc(t('driverCash.total', 'Total'))}</td><td class="n">${esc(fmt(rec.planned_total))}</td><td class="n">${esc(fmt(rec.taken_total))}</td><td></td></tr>
${Object.keys(rec.by_method || {}).some(m => m !== 'cash') ? DOOR_METHODS.filter(m => (rec.by_method || {})[m] > 0).map(m => `<tr class="m"><td>${esc(methodLabel(m))}</td><td></td><td class="n">${esc(money(rec.by_method[m]))}</td><td></td></tr>`).join('') : ''}
<tr><td>${esc(t('driverCash.counted', 'Counted at the desk'))}</td><td></td><td class="n">${esc(money(rec.counted))}</td><td></td></tr></tfoot></table>
<div class="sign"><div>${esc(t('driverCash.print_sign_driver', 'Driver'))}</div><div>${esc(t('driverCash.print_sign_cashier', 'Received by'))}</div></div>
<script>window.onload=function(){window.print()}</script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { showToast(t('driverCash.print_blocked', 'Allow pop ups to print the receipt.'), 'error'); return; }
    w.document.write(html);
    w.document.close();
  };

  const sendReceipt = () => {
    if (!receipt) return;
    const text = t('driverCash.receipt_text', {
      amount: money(receipt.counted), count: receipt.orders.length, orders: receipt.orders.map(o => o.order_number).join(', '),
      by: receipt.received_by || '', number: receipt.reference, company: tenant?.name || '',
      defaultValue: 'Cash handed in: {{amount}} for {{count}} orders ({{orders}}), received by {{by}}. Receipt {{number}}. {{company}}',
    });
    const others = DOOR_METHODS.filter(m => m !== 'cash' && (receipt.by_method || {})[m] > 0).map(m => `${methodLabel(m)} ${money(receipt.by_method[m])}`);
    const full = others.length ? `${text}\n${t('driverCash.receipt_others', { list: others.join(', '), defaultValue: 'Paid another way, not in the cash: {{list}}.' })}` : text;
    window.open(`https://wa.me/${waDigits(receipt.driver?.phone || driverRow.phone)}?text=${encodeURIComponent(full)}`, '_blank', 'noopener,noreferrer');
  };

  if (receipt) {
    return (
      <div className="dcs-collect">
        <h2>{t('driverCash.received_title', { name: iso(name), defaultValue: 'Cash received from {{name}}' })}</h2>
        <p className="dcs-done"><Check width={18} height={18} aria-hidden="true" />{t('driverCash.received_line', { amount: money(receipt.counted), count: receipt.orders.length, defaultValue: '{{amount}} for {{count}} orders' })}</p>
        <ul className="dcs-kv">
          <li><span>{t('driverCash.print_ref', 'Receipt')}</span><b>{receipt.reference}</b></li>
          {Object.keys(receipt.by_method || {}).some(m => m !== 'cash') && DOOR_METHODS.filter(m => (receipt.by_method || {})[m] > 0).map(m => (
            <li key={`m-${m}`}><span>{methodLabel(m)}</span><b>{money(receipt.by_method[m])}</b></li>
          ))}
          {/* A short the server couldn't charge after 3 tries (review Nov 13): said, so someone adds it by hand */}
          {(receipt.not_charged || []).map((c, i) => (
            <li key={`n${i}`} style={{ color: "#b45309" }}><span>{t('merchantCases.short_not_charged', { order: c.order_number, defaultValue: 'Short on {{order}} wasn’t charged. Add it as a fine for the driver.' })}</span><b>{money(c.amount)}</b></li>
          ))}
          {receipt.charged.map((c, i) => (
            <li key={i}><span>{c.kind === 'door' ? t('driverCash.charged_door', { order: c.order_number, defaultValue: 'Short on {{order}}, from pay at closing' }) : t('driverCash.charged_handover', 'Short at the handover, from pay at closing')}</span><b>{money(c.amount)}</b></li>
          ))}
        </ul>
        <div className="dcs-actions is-receipt">
          <button type="button" className="dcs-btn primary" onClick={sendReceipt}>{t('driverCash.send_receipt', 'Send the receipt on WhatsApp')}</button>
          <button type="button" className="dcs-btn" onClick={print}><Printer width={16} height={16} /> {t('driverCash.print', 'Print')}</button>
          <button type="button" className="dcs-btn" onClick={onClose}>{t('senders.done', 'Done')}</button>
        </div>
        <p className="dcs-muted small">{t('driverCash.in_app_sent', { name: iso(name), defaultValue: '{{name}} has the receipt in the app too.' })}</p>
      </div>
    );
  }

  const shown = all ? orders : orders.slice(0, FIRST_ORDERS);
  const rest = orders.slice(FIRST_ORDERS);
  return (
    <div className="dcs-collect">
      <h2>{t('driverCash.collect_title', { name: iso(name), defaultValue: 'Collect cash from {{name}}' })}</h2>
      <p className="dcs-sub">
        {hubs?.length > 0 && (<>
          <label className="dcs-hub">{t('driverCash.at', 'At')}{' '}
            <select value={hub} onChange={e => setHub(e.target.value)} aria-label={t('driverCash.hub', 'The hub that receives it')}>
              {hubs.length > 1 && <option value="">{t('driverCash.choose_hub', 'Choose the hub')}</option>}
              {hubs.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>{' · '}
        </>)}
        {t('driverCash.received_by', { name: iso(user?.full_name || ''), defaultValue: 'received by {{name}}' })} · {t('driverCash.now', 'now')}
      </p>
      {failed ? <p className="dcs-error">{t('driverCash.load_failed', 'Couldn’t load the drivers’ cash.')}</p> : !data ? <p className="dcs-muted">{t('common.loading', 'Loading…')}</p> : (<>
        {/* Fits its panel (owner, Nov 19 2026: "paid by shows outside the screen"): when the four columns don't fit, Paid by
            goes on its own line under each order (DriverCash.css). The roles keep it a table for screen readers there. */}
        <table className="dcs-orders" role="table">
          <thead role="rowgroup"><tr role="row"><th role="columnheader">{t('driverCash.col_order', 'Order')}</th><th role="columnheader" className="n">{t('driverCash.col_planned', 'Planned')}</th><th role="columnheader" className="n">{t('driverCash.col_taken', 'Taken')}</th><th role="columnheader" className="dcs-pb">{t('driverCash.col_paid_by', 'Paid by')}</th></tr></thead>
          <tbody role="rowgroup">
            {shown.map(o => (
              <tr key={o.id} role="row"><td role="cell" className="dcs-ord"><span className="no">{o.order_number}</span>{o.area ? <span className="ar">{o.area}</span> : null}</td><td role="cell" className="n">{fmt(o.planned)}</td><td role="cell" className={`n${o.short > 0 ? ' dcs-red' : ''}`}><b>{fmt(o.taken)}</b></td>
                <td role="cell" className="dcs-pb"><span className="dcs-pb-l" aria-hidden="true">{t('driverCash.col_paid_by', 'Paid by')}</span><select className="dcs-paid" value={methodOf(o)} onChange={e => setMethod(o, e.target.value)} disabled={saving}
                  aria-label={t('driverCash.paid_by_of', { number: o.order_number, defaultValue: 'How {{number}} was paid' })}>
                  {DOOR_METHODS.map(m => <option key={m} value={m}>{methodLabel(m)}</option>)}
                </select>
                  {/* The photo the driver took of the transfer or the card receipt at the door, to check before confirming */}
                  {o.proof_url ? <a className="dcs-proof" href={o.proof_url} target="_blank" rel="noopener noreferrer">{t('driverCash.proof_photo', 'Photo')}</a> : null}</td></tr>
            ))}
            {!all && rest.length > 0 && (
              <tr className="more" role="row" onClick={() => setAll(true)}><td role="cell"><button type="button" className="dcs-link">{t('driverCash.more_orders', { count: rest.length, defaultValue: '{{count}} more orders' })}</button></td>
                <td role="cell" className="n">{fmt(rest.reduce((a, o) => a + o.planned, 0))}</td><td role="cell" className="n"><b>{fmt(rest.reduce((a, o) => a + o.taken, 0))}</b></td><td role="cell" className="dcs-pb dcs-pb-empty" /></tr>
            )}
          </tbody>
          <tfoot role="rowgroup"><tr role="row"><td role="cell">{t('driverCash.total', 'Total')}</td><td role="cell" className="n">{fmt(data.planned_total)}</td><td role="cell" className="n">{fmt(data.taken_total)}</td><td role="cell" className="dcs-pb dcs-pb-empty" /></tr></tfoot>
        </table>
        {/* Totals per way of paying: only the cash is counted at the desk */}
        {methodTotals.length > 0 && (
          <ul className="dcs-methods" aria-label={t('driverCash.by_method', 'Per way of paying')}>
            {methodTotals.map(([m, v]) => (
              <li key={m} className={m === 'cash' ? 'cash' : ''}><span>{methodLabel(m)}</span><b>{money(v)}</b></li>
            ))}
          </ul>
        )}
        {methodTotals.some(([m]) => m !== 'cash') && <p className="dcs-muted small dcs-methods-note">{t('driverCash.others_note', 'Card, payment link and bank transfer are settled with the cash but not counted: they go to the company’s bank, not the hub.')}</p>}

        {/* The driver's own pay (owner, Nov 21 2026). On the weekly and daily cycles it is only said here and settled
            in Driver pay; when the company settles at the hand in, he keeps it and the desk counts the rest. */}
        {payNow > 0.004 ? (
          <p className="dcs-commission is-settling">
            <b>{t('driverCash.pay_now', { name: iso(name), amount: money(payNow), defaultValue: '{{name}} keeps his pay now: {{amount}}' })}</b>
            <small>{t('driverCash.pay_now_note', { cash: money(data.taken_total), pay: money(payNow), expected: money(expected),
              defaultValue: 'Collected {{cash}} · pay {{pay}} · to count {{expected}}. The cash box still takes the cash in whole and the pay out as its own line.' })}</small>
          </p>
        ) : data.commission?.total > 0.004 && (
          <p className="dcs-commission">
            <b>{t('driverCash.commission', { amount: money(data.commission.total), count: data.commission.orders,
              defaultValue: 'Commission on {{count}} of these orders: {{amount}}' })}</b>
            <small>{t('driverCash.commission_note', { name: iso(name), defaultValue: 'The cash is the customers’ money in full. {{name}}’s pay is settled in Cashflow › Driver pay, not here.' })}</small>
          </p>
        )}

        <label className="dcs-count">{t('driverCash.counted', 'Counted at the desk')}
          <span className="dcs-input"><span>{tenant?.currency || ''}</span>
            <input inputMode="decimal" value={counted} onChange={e => { setCountTouched(true); setCounted(e.target.value); }} disabled={saving} aria-invalid={!countOk} /></span>
        </label>
        {countOk && diff > 0.004 && <p className="dcs-note">{t('driverCash.over_count', { amount: money(diff), defaultValue: '{{amount}} more than the cash taken: the cash box gets what was counted.' })}</p>}

        {data.shorts.filter(x => !decided.has(Number(x.order_id))).map(x => (
          <div key={x.order_id} className="dcs-short">
            <b>{t('driverCash.short_on', { amount: money(x.amount), order: x.order_number, defaultValue: '{{amount}} short on {{order}}' })}</b>
            <p>{x.reason ? t('driverCash.reason', { reason: x.reason, defaultValue: 'Reason: {{reason}}' }) : t('driverCash.no_reason', 'The driver gave no reason.')}</p>
            <label className="dcs-switch"><span>{t('driverCash.take_from_pay', { name: iso(name), defaultValue: 'Take it from {{name}}’s pay at closing' })}</span>
              <input type="checkbox" role="switch" checked={!waived.has(x.order_id)} onChange={() => flip(x.order_id)} disabled={saving} /></label>
          </div>
        ))}
        {/* A short a merchant case decided: no switch, nothing charged here (release 1.8f-f) */}
        {(data.case_decided || []).map(x => (
          <p key={`case-${x.order_id}`} className="dcs-note">{t('merchantCases.dc_decided', { order: ltrOf(x.order_number), number: Number(x.case_number || 0).toLocaleString('en-US'), defaultValue: 'The short on {{order}} is handled in case {{number}}.' })}</p>
        ))}
        {/* An order whose lost parcel a case paid: out of the list and the totals (R23) */}
        {(data.left_out || []).map(x => (
          <p key={`out-${x.order_id}`} className="dcs-note">{t('merchantCases.dc_left_out', { order: ltrOf(x.order_number), number: Number(x.case_number || 0).toLocaleString('en-US'), defaultValue: '{{order}} is left out: case {{number}} paid the merchant for this parcel. Ask an admin.' })}</p>
        ))}
        {countOk && diff < -0.004 && (
          <div className="dcs-short">
            <b>{t('driverCash.short_handover', { amount: money(-diff), defaultValue: '{{amount}} short at the handover' })}</b>
            <p>{t('driverCash.short_handover_sub', 'Counted at the desk is less than the cash the driver took.')}</p>
            <label className="dcs-switch"><span>{t('driverCash.take_from_pay', { name: iso(name), defaultValue: 'Take it from {{name}}’s pay at closing' })}</span>
              <input type="checkbox" role="switch" checked={!waived.has('handover')} onChange={() => flip('handover')} disabled={saving} /></label>
          </div>
        )}

        <div className="dcs-actions">
          <button type="button" className="dcs-btn primary" onClick={confirm} disabled={saving || !countOk || (hubs?.length > 1 && !hub)}>
            {countOk && count <= 0.004 && expected <= 0.004 ? t('driverCash.confirm_no_cash', 'Confirm, no cash to hand in')
              : t('driverCash.confirm', { amount: money(countOk ? count : 0), defaultValue: 'Confirm {{amount}} received' })}
          </button>
          <button type="button" className="dcs-btn" onClick={print} disabled={saving}>{t('driverCash.print', 'Print')}</button>
        </div>
        {hubs?.length > 1 && !hub && <p className="dcs-note">{t('driverCash.choose_hub_first', 'Choose the hub that receives the cash.')}</p>}
        <p className="dcs-muted small">{t('driverCash.receipt_note', { name: iso(name), defaultValue: '{{name}} gets a receipt in the app and on WhatsApp with every order on it.' })}</p>
      </>)}
    </div>
  );
}
