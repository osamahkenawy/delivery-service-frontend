/**
 * DispatchList: Dispatch's List view (release 1.4a, Figma "Simplify · Dispatch hub" 03, decision D2: the Orders page
 * becomes this view). Every order, paged on the server (GET /orders), with tabs and their counts
 * (GET /orders/list-counts), filters kept in the address bar so a filtered list can be shared, and the CSV export
 * made on the server (GET /orders/export, at most 50,000 orders, it says when the file was cut).
 * Courier first (owner, Nov 9): the reference number has its own column and the search covers it, and
 * "Needs you" shows what waits on the team: no price, failed, cash still with the driver.
 * A row opens the order panel; open orders without a driver have Assign; the bar works on the selection.
 *
 * Props: onOpen(order), onAssign(order), selectedIds, setSelectedIds, drivers, showToast, isAdmin, reloadKey,
 * warehouseId (the Dispatch warehouse switcher, release 1.4b: the list, counts and export follow it), city (Dispatch's
 * city filter, Nov 16 2026: the same).
 */
import { useState, useEffect, useMemo, useContext, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, Download, Plus, NavArrowLeft, NavArrowRight, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import { fmtServerDay, fmtServerTime } from '../../lib/dates';
import { fmtCurrency } from '../../utils/currency';
import ClientSearchSelect from '../ClientSearchSelect';
import BulkOrderBar from '../orders/BulkOrderBar';
import './DispatchList.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const CLOSED = ['delivered', 'completed', 'failed', 'returned', 'cancelled'];
const STATUSES = ['pending', 'confirmed', 'assigned', 'accepted', 'pickup_assigned', 'picked_up', 'in_transit', 'delivery_assigned',
  'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled'];
const TONE = { pending: 'amber', confirmed: 'amber', assigned: 'blue', accepted: 'blue', pickup_assigned: 'blue', picked_up: 'blue',
  in_transit: 'blue', delivery_assigned: 'blue', out_for_delivery: 'blue', delivered: 'green', completed: 'green', failed: 'red',
  returned: 'grey', cancelled: 'grey' };
const KEYS = ['lq', 'tab', 'kind', 'status', 'client_id', 'driver_id', 'source', 'needs', 'from', 'to', 'page', 'size'];
const SIZES = [25, 50, 100];

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const RANGES = {
  today: () => { const d = new Date(); return [isoDay(d), isoDay(d)]; },
  d7: () => { const d = new Date(); const f = new Date(); f.setDate(d.getDate() - 6); return [isoDay(f), isoDay(d)]; },
  d30: () => { const d = new Date(); const f = new Date(); f.setDate(d.getDate() - 29); return [isoDay(f), isoDay(d)]; },
  month: () => { const d = new Date(); return [isoDay(new Date(d.getFullYear(), d.getMonth(), 1)), isoDay(d)]; },
};
/** What waits on the team for this order (the same rules as the server's `needs` filter) */
export const needsOf = (o) => {
  const out = [];
  if (!CLOSED.includes(o.status) && o.order_type !== 'return' && !(parseFloat(o.delivery_fee) > 0)) out.push('unpriced');
  if (o.status === 'failed') out.push('failed');
  if (o.status === 'delivered' && o.payment_method === 'cod' && parseFloat(o.cod_amount) > 0 && Number(o.cod_collected || 0) < 2) out.push('cash');
  // Waiting for an OK over the merchant's credit limit (release 1.8d-b2): a chip on the row
  if (o.hold?.waiting) out.push('held');
  // Tries and days (release 1.8d-c)
  if (o.tries?.state === 'to_return') out.push('to_return');
  else if (o.tries?.state === 'used_up') out.push('used_up');
  else if (o.tries?.state === 'on_try' && o.tries.last_try) out.push('last_try');
  return out;
};

export default function DispatchList({ onOpen, onAssign, selectedIds, setSelectedIds, drivers = [], showToast, isAdmin = false, reloadKey, warehouseId = '', city = '' }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const money = (v) => fmtCurrency(v, tenant?.currency || 'AED');
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(KEYS.map(k => [k, params.get(k) || '']));
  const page = Math.max(1, parseInt(f.page, 10) || 1);
  const size = SIZES.includes(Number(f.size)) ? Number(f.size) : 50;
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [merchant, setMerchant] = useState(null);
  const [typed, setTyped] = useState(f.lq);
  const [bump, setBump] = useState(0); // a bulk action changed orders: load the page again
  const seq = useRef(0);

  // Filters live in the address bar; Dispatch's own (view, order) stay
  const setF = (patch, keepPage = false) => setParams(prev => {
    const next = new URLSearchParams(prev);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, String(v)) : next.delete(k)));
    if (!keepPage) next.delete('page');
    return next;
  }, { replace: true });
  useEffect(() => { setTyped(f.lq); }, [f.lq]);
  useEffect(() => {
    if (typed === f.lq) return undefined;
    const timer = setTimeout(() => setF({ lq: typed.trim() }), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const query = (withKind = true) => {
    const p = new URLSearchParams();
    if (f.lq) p.set('search', f.lq);
    if (withKind && f.tab) p.set('tab', f.tab);
    if (f.kind) p.set('kind', f.kind); // the State filter applies to the counts too (release 1.5a)
    ['status', 'client_id', 'driver_id', 'source'].forEach(k => f[k] && p.set(k, f[k]));
    if (withKind && f.needs) p.set('needs', f.needs);
    if (f.from) p.set('date_from', f.from);
    if (f.to) p.set('date_to', f.to);
    if (warehouseId) p.set('warehouse_id', warehouseId);
    if (city) p.set('city', city);
    return p;
  };
  const filterKey = `${KEYS.map(k => f[k]).join('|')}|${warehouseId}|${city}`;

  useEffect(() => {
    const id = ++seq.current;
    setLoading(true); setFailed(false);
    const p = query(); p.set('page', page); p.set('limit', size);
    Promise.all([api.get(`/orders?${p}`), api.get(`/orders/list-counts?${query(false)}`)])
      .then(([r, c]) => {
        if (id !== seq.current) return;
        if (!r?.success) { setFailed(true); return; }
        setRows(r.data || []); setTotal(r.pagination?.total || 0);
        if (c?.success) setCounts(c.data);
      })
      .catch(() => { if (id === seq.current) setFailed(true); })
      .finally(() => { if (id === seq.current) setLoading(false); });
  }, [filterKey, reloadKey, bump]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const r = await fetch(`${API_BASE_URL}/orders/export?${query()}`, { headers: { Authorization: `Bearer ${localStorage.getItem('crm_token') || ''}` } });
      if (!r.ok) throw new Error('export');
      const blob = await r.blob();
      const n = Number(r.headers.get('X-Export-Total')) || 0;
      if (!n) { showToast?.(t('orders.toast.export_empty', 'No orders match the current filters, nothing to export'), 'warning'); return; }
      const name = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'orders.csv';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast?.(r.headers.get('X-Export-Capped') === '1'
        ? t('dispatch.list.export_capped', { total: n.toLocaleString(), defaultValue: 'The file has the newest 50,000 of {{total}} orders. Narrow the dates for the rest.' })
        : t('orders.toast.exported', { count: n, defaultValue: 'Exported {{count}} orders' }));
    } catch { showToast?.(t('orders.toast.export_failed', 'Export failed. Please try again.'), 'error'); }
    finally { setExporting(false); }
  };

  const allOnPage = rows.length > 0 && rows.every(o => selectedIds.has(o.id));
  const toggle = (id) => setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelectedIds(prev => {
    const n = new Set(prev);
    if (allOnPage) rows.forEach(o => n.delete(o.id)); else rows.forEach(o => n.add(o.id));
    return n;
  });
  const range = Object.entries(RANGES).find(([, fn]) => { const [a, b] = fn(); return f.from === a && f.to === b; })?.[0] || (f.from || f.to ? 'custom' : '');
  // The same tabs as Dispatch's (release 1.5a, ALIGN.md A3); open, delivered, failed are the State filter now
  const tabs = [
    { key: '', label: t('dispatch.list.tab_all', 'All'), n: counts?.all },
    { key: 'deliveries', label: t('dispatch.tab_deliveries', 'Deliveries'), n: counts?.deliveries },
    { key: 'pickups', label: t('dispatch.tab_pickups', 'Pickups'), n: counts?.pickups },
    { key: 'returns', label: t('dispatch.tabs.returns', 'Returns'), n: counts?.returns },
    { key: 'at_warehouse', label: t('dispatch.tabs.at_warehouse', 'At warehouse'), n: counts?.at_warehouse },
  ];
  const needLabel = { unpriced: t('dispatch.stats_unpriced', 'Unpriced'), failed: t('dispatch.list.need_failed', 'Failed'), cash: t('dispatch.list.need_cash', 'Cash with driver'),
    held: t('merchantCredit.chip', 'Waiting for your OK'), to_return: t('deliveryTries.chip_to_return', 'To return'),
    used_up: t('deliveryTries.chip_used_up', 'Tries used up'), last_try: t('deliveryTries.chip_last_try', 'Last try') };
  const hasFilters = KEYS.some(k => !['page', 'size'].includes(k) && f[k]);
  const from = total ? (page - 1) * size + 1 : 0, to = Math.min(total, page * size);
  const lang = i18n.language === 'ar' ? 'ar' : 'en-AE';
  const dayOf = (v) => fmtServerDay(v, lang), timeOf = (v) => fmtServerTime(v, lang);
  const selectedRows = useMemo(() => rows.filter(o => selectedIds.has(o.id)), [rows, selectedIds]);

  return (
    <div className="dl">
      <div className="dl-tabs" role="tablist">
        {tabs.map(x => (
          <button key={x.key || 'all'} type="button" role="tab" aria-selected={f.tab === x.key} className={f.tab === x.key ? 'on' : ''}
            onClick={() => setF({ tab: x.key })}>
            {x.label}{x.n != null && <span>{x.n.toLocaleString()}</span>}
          </button>
        ))}
        <button type="button" className="dl-export" onClick={exportCsv} disabled={exporting}>
          <Download width={15} height={15} /> {exporting ? t('orders.actions.exporting', 'Exporting…') : t('orders.actions.export', 'Export')}
        </button>
      </div>

      <div className="dl-filters">
        <label className="dl-search">
          <Search width={15} height={15} />
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder={t('dispatch.list.search', 'Order number, reference, phone or name')}
            aria-label={t('dispatch.list.search', 'Order number, reference, phone or name')} />
          {typed && <button type="button" onClick={() => setTyped('')} aria-label={t('common.clear', 'Clear')}><Xmark width={13} height={13} /></button>}
        </label>
        <select value={range} onChange={e => { const v = e.target.value; if (RANGES[v]) { const [a, b] = RANGES[v](); setF({ from: a, to: b }); } else if (!v) setF({ from: '', to: '' }); }}
          aria-label={t('dispatch.list.date', 'Date')}>
          <option value="">{t('dispatch.list.any_date', 'Any date')}</option>
          <option value="today">{t('dispatch.list.today', 'Today')}</option>
          <option value="d7">{t('dispatch.list.d7', 'Last 7 days')}</option>
          <option value="d30">{t('dispatch.list.d30', 'Last 30 days')}</option>
          <option value="month">{t('dispatch.list.month', 'This month')}</option>
          {range === 'custom' && <option value="custom">{t('dispatch.list.custom', 'Chosen dates')}</option>}
        </select>
        <input type="date" value={f.from} onChange={e => setF({ from: e.target.value })} aria-label={t('dispatch.list.from', 'From')} />
        <input type="date" value={f.to} onChange={e => setF({ to: e.target.value })} aria-label={t('dispatch.list.to', 'To')} />
        <select value={f.kind} onChange={e => setF({ kind: e.target.value })} aria-label={t('dispatch.list.state', 'State')}>
          <option value="">{t('dispatch.list.any_state', 'Open and closed')}</option>
          <option value="open">{t('dispatch.list.tab_open', 'Open')}</option>
          <option value="delivered">{t('dispatch.list.tab_delivered', 'Delivered')}</option>
          <option value="problems">{t('dispatch.list.tab_problems', 'Failed and returned')}</option>
        </select>
        <select value={f.status} onChange={e => setF({ status: e.target.value })} aria-label={t('dispatch.list.status', 'Status')}>
          <option value="">{t('dispatch.list.any_status', 'Any status')}</option>
          {STATUSES.map(s => <option key={s} value={s}>{t(`dispatch.status.${s}`, s)}</option>)}
        </select>
        <div className="dl-merchant">
          <ClientSearchSelect value={f.client_id} selected={merchant} size="sm" onChange={(id, c) => { setMerchant(c || null); setF({ client_id: id }); }}
            emptyLabel={t('dispatch.list.any_merchant', 'Any merchant')} ariaLabel={t('orders.sheet.merchant', 'Merchant')} />
        </div>
        <select value={f.driver_id} onChange={e => setF({ driver_id: e.target.value })} aria-label={t('dispatch.list.driver', 'Driver')}>
          <option value="">{t('dispatch.list.any_driver', 'Any driver')}</option>
          {drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
        </select>
        <select value={f.source} onChange={e => setF({ source: e.target.value })} aria-label={t('dispatch.list.source', 'Source')}>
          <option value="">{t('dispatch.list.any_source', 'Any source')}</option>
          <option value="typed">{t('dispatch.list.src_typed', 'Typed in Traseallo')}</option>
          <option value="import">{t('dispatch.list.src_import', 'Uploaded')}</option>
          <option value="api">{t('dispatch.list.src_api', 'API')}</option>
          <option value="history">{t('dispatch.list.src_history', 'Past orders imported')}</option>
        </select>
        <select value={f.needs} onChange={e => setF({ needs: e.target.value })} aria-label={t('dispatch.list.needs', 'Needs you')}>
          <option value="">{t('dispatch.list.needs_any', 'Needs you: all')}</option>
          {['unpriced', 'failed', 'cash'].map(k => <option key={k} value={k}>{needLabel[k]}{counts ? ` (${counts[k]})` : ''}</option>)}
        </select>
        {hasFilters && <button type="button" className="dl-clear" onClick={() => { setTyped(''); setMerchant(null); setF(Object.fromEntries(KEYS.filter(k => k !== 'size').map(k => [k, '']))); }}>
          {t('dispatch.list.clear', 'Clear filters')}</button>}
      </div>

      {/* Selected orders: the bar sits above the table, as on the Orders page */}
      <BulkOrderBar selectedIds={selectedIds} setSelectedIds={setSelectedIds} orders={selectedRows.length ? selectedRows : rows}
        drivers={drivers} onChanged={() => setBump(b => b + 1)} showToast={showToast} isAdmin={isAdmin} />

      <div className="dl-wrap" aria-busy={loading}>
        <table className="dl-table">
          <thead><tr>
            <th className="ck"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label={t('dispatch.select_all', 'Select All')} /></th>
            <th>{t('dispatch.list.col_order', 'Order')}</th>
            <th>{t('orders.sheet.col_reference', 'Reference')}</th>
            <th>{t('orders.sheet.col_name', 'Customer')}</th>
            <th>{t('orders.sheet.merchant', 'Merchant')}</th>
            <th>{t('dispatch.list.driver', 'Driver')}</th>
            <th>{t('dispatch.list.status', 'Status')}</th>
            <th className="num">{t('orders.sheet.col_cod', 'Cash')}</th>
            <th className="num">{t('dispatch.list.col_fee', 'Fee')}</th>
            <th>{t('dispatch.list.needs', 'Needs you')}</th>
          </tr></thead>
          <tbody>
            {rows.map(o => {
              const needs = needsOf(o);
              const open = !CLOSED.includes(o.status);
              return (
                <tr key={o.id} className={selectedIds.has(o.id) ? 'sel' : ''} onClick={() => onOpen?.(o)}>
                  <td className="ck" onClick={e => e.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.has(o.id)} onChange={() => toggle(o.id)}
                      aria-label={t('orders.table.select_order', 'Select {{number}}', { number: o.order_number })} />
                  </td>
                  <td><b dir="ltr">{o.order_number}</b><div className="sub">{dayOf(o.created_at)} {timeOf(o.created_at)}</div></td>
                  <td dir="ltr" className="ref">{o.reference_id || <span className="sub">—</span>}</td>
                  <td>{o.recipient_name}<div className="sub">{[o.recipient_area, o.zone_name].filter(Boolean).join(' · ')}</div></td>
                  <td>{o.client_company || o.client_name || <span className="sub">{t('orders.sheet.our_company', 'Our company (no merchant)')}</span>}</td>
                  <td onClick={e => o.driver_name || !open ? undefined : e.stopPropagation()}>
                    {o.driver_name ? o.driver_name : open ? (
                      <button type="button" className="dl-assign" onClick={() => onAssign?.(o)}><Plus width={13} height={13} /> {t('dispatch.assign', 'Assign')}</button>
                    ) : <span className="sub">—</span>}
                  </td>
                  <td><span className={`dl-chip ${TONE[o.status] || 'grey'}`}>{t(`dispatch.status.${o.status}`, o.status)}</span></td>
                  <td className="num">{o.payment_method === 'cod' ? money(o.cod_amount) : <span className="sub">{t(`orders.payment.${o.payment_method}`, o.payment_method)}</span>}</td>
                  <td className="num">{parseFloat(o.delivery_fee) > 0 ? money(o.delivery_fee) : <span className="sub">0</span>}</td>
                  <td>{needs.map(k => <span key={k} className={`dl-chip ${k === 'failed' || k === 'to_return' ? 'red' : 'amber'}`}>{needLabel[k]}</span>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!loading && !rows.length && !failed && <p className="dl-empty">{hasFilters ? t('dispatch.list.none_filtered', 'No orders match these filters.') : t('dispatch.list.none', 'No orders yet.')}</p>}
        {failed && <p className="dl-empty bad">{t('dispatch.list.failed', 'The list did not load. Try again.')}</p>}
      </div>

      <div className="dl-foot">
        <span>{t('dispatch.list.showing', { from: from.toLocaleString(), to: to.toLocaleString(), total: total.toLocaleString(), defaultValue: 'Showing {{from}} to {{to}} of {{total}}' })}</span>
        <select value={size} onChange={e => setF({ size: e.target.value })} aria-label={t('dispatch.list.page_size', 'Rows per page')}>
          {SIZES.map(n => <option key={n} value={n}>{t('dispatch.list.per_page', { count: n, defaultValue: '{{count}} per page' })}</option>)}
        </select>
        <button type="button" onClick={() => setF({ page: page - 1 }, true)} disabled={page <= 1}><NavArrowLeft width={14} height={14} /> {t('dispatch.list.previous', 'Previous')}</button>
        <button type="button" onClick={() => setF({ page: page + 1 }, true)} disabled={to >= total}>{t('dispatch.list.next', 'Next')} <NavArrowRight width={14} height={14} /></button>
      </div>
    </div>
  );
}
