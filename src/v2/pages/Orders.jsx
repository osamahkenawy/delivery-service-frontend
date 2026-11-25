/*
 * ORD-1 · Orders list (Figma 13 Orders › "ORD-1 · Orders — Today, Collect at the
 * door filter, 3 selected [Now]"). One list with saved views, filter chips,
 * bulk actions; the order opens in the panel (ORD-2).
 *
 * Today's endpoints: GET /orders (status may be a comma list, see
 * routes/orders.js), /orders/stats, POST /dispatch/assign, PATCH
 * /orders/:id/status, POST /orders/labels. Saved views are fixed until views
 * are stored per user (B30); "Reprice" joins the bulk bar after B21.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Download, Upload, Plus, Search, ChevronDown, X, ListFilter, Columns3, SlidersHorizontal, ArrowDown, ArrowUp,
  ArrowUpDown, UserPlus, UserCheck, Printer, BadgeCheck, CircleSlash, EllipsisVertical, ClockAlert, MapPinOff,
  Link2, ExternalLink, Info, ChevronLeft, ChevronRight, RefreshCw, PackageOpen, SearchX, CircleAlert,
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';
import { fmtCurrency } from '../../utils/currency';
import { Avatar, Banner, Button, IconButton, Skeleton, StatusChip } from '../components/ui';
import { Checkbox, Dialog, Popover, useToast } from '../components/overlays';
import { orderStatus } from '../lib/status';
import { formatTime, fromOrdersListShifted } from '../lib/time';
import {
  VIEWS, STATUS_FILTERS, PAYMENT_FILTERS, CANCELLABLE, ASSIGNABLE, STEPS_TO_DELIVERED, delayInfo, shortName,
  orderArea, hasPin, isCollected, ordersToCsv, downloadText, todayIso,
} from '../lib/orders';
import OrderPanel from './OrderPanel';
import { AssignDialog, MarkDeliveredDialog, CancelDialog } from './orderDialogs';
import './orders.css';

const PAGE_SIZE = 50;
const API_BASE = import.meta.env.VITE_API_URL || '/api';
const DENSITY_KEY = 'v2_density';
const COLUMNS_KEY = 'v2_orders_columns';
const OPTIONAL_COLUMNS = [
  { key: 'customer', label: 'Customer' },
  { key: 'driver', label: 'Driver' },
  { key: 'collect', label: 'To collect' },
  { key: 'price', label: 'Delivery price' },
];
// Links from Home and the old UI use ?status=; map them onto views and filters
const STATUS_PARAM = {
  failed: { view: 'not_delivered' }, pending: { view: 'to_assign' }, confirmed: { view: 'to_assign' },
  in_transit: { view: 'on_the_way' }, out_for_delivery: { view: 'on_the_way' }, picked_up: { view: 'on_the_way' }, delivered: { view: 'delivered' },
  assigned: { view: 'all', status: ['waiting', 'accepted'] }, accepted: { view: 'all', status: ['accepted'] },
  pickup_assigned: { view: 'all', status: ['pickup_assigned'] }, delivery_assigned: { view: 'all', status: ['delivery_assigned'] },
  returned: { view: 'all', status: ['returned'] }, cancelled: { view: 'all', status: ['cancelled'] },
};

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* blocked */ } };

function useIsPhone() {
  const query = '(max-width: 767px)';
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/* ── Filter/Chip with its popover ───────────────────────── */
function FilterChip({ label, value, onClear, children, width = 260, clearLabel }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const active = !!value;
  return (
    <>
      <span className={`v2-filterchip${active ? ' is-active' : ''}${open ? ' is-open' : ''}`}>
        <button ref={ref} type="button" className="v2-filterchip__button" aria-haspopup="dialog" aria-expanded={open}
          onClick={() => setOpen((o) => !o)}>
          <span className={active ? 'v2-filterchip__name' : undefined}>{label}</span>
          {active && <span className="v2-filterchip__value">{value}</span>}
          {!active && <ChevronDown className="v2-filterchip__chevron" aria-hidden="true" strokeWidth={2} />}
        </button>
        {active && (
          <button type="button" className="v2-filterchip__clear" aria-label={clearLabel} onClick={onClear}>
            <X aria-hidden="true" strokeWidth={2} />
          </button>
        )}
      </span>
      <Popover open={open} anchorRef={ref} onClose={() => setOpen(false)} width={width} label={label}>
        {typeof children === 'function' ? children(() => setOpen(false)) : children}
      </Popover>
    </>
  );
}

/** A searchable single-choice list for Customer and Driver */
function ChoiceList({ items, selected, onPick, placeholder }) {
  const [q, setQ] = useState('');
  const shown = items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  return (
    <div>
      {items.length > 8 && (
        <input className="v2-popover__search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoFocus />
      )}
      {shown.map((i) => (
        <button key={i.id} type="button" className={`v2-menuitem${String(selected) === String(i.id) ? ' is-selected' : ''}`} onClick={() => onPick(i.id)}>
          {i.label}
        </button>
      ))}
      {shown.length === 0 && <p className="v2-popover__empty">—</p>}
    </div>
  );
}

/* ── Labels: POST /orders/labels returns a PDF ── */
async function openLabels(ids) {
  const win = window.open('', '_blank'); // open now, so the popup isn't blocked after the await
  const res = await fetch(`${API_BASE}/orders/labels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('crm_token')}` },
    body: JSON.stringify({ order_ids: ids }),
  });
  if (!res.ok || !(res.headers.get('content-type') || '').includes('pdf')) {
    win?.close();
    let message = '';
    try { message = (await res.json()).message; } catch { /* not JSON */ }
    throw new Error(message || `HTTP ${res.status}`);
  }
  const url = URL.createObjectURL(await res.blob());
  if (win) win.location.href = url; else window.location.href = url;
}

/* ── Page ─────────────────────────────────────────────── */
export default function Orders() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { showToast } = useToast();
  const isPhone = useIsPhone();
  const timeZone = tenant?.timezone || user?.tenant?.timezone || 'Asia/Dubai';
  const currency = tenant?.currency || 'AED';
  const money = useCallback((v) => fmtCurrency(v, currency), [currency]);

  // ?new=1 (Home, command palette): New order is today's wizard until ORD-3 is built
  useEffect(() => {
    if (params.get('new') === '1') navigate('/orders/classic?new=1', { replace: true });
  }, [params, navigate]);

  const initial = useMemo(() => {
    const fromStatus = STATUS_PARAM[params.get('status')];
    return {
      view: VIEWS.some((v) => v.key === params.get('view')) ? params.get('view') : (fromStatus?.view || 'today'),
      status: fromStatus?.status || [],
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [view, setView] = useState(initial.view);
  const [statusFilter, setStatusFilter] = useState(initial.status);
  const [clientId, setClientId] = useState(params.get('client_id') || '');
  const [driverId, setDriverId] = useState(params.get('driver_id') || '');
  const [payment, setPayment] = useState(params.get('payment') || '');
  const [searchText, setSearchText] = useState('');
  const [dates, setDates] = useState({ from: '', to: '' });
  const moreRef = useRef(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ by: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [density, setDensity] = useState(() => read(DENSITY_KEY, 'comfortable'));
  const [columns, setColumns] = useState(() => read(COLUMNS_KEY, { customer: true, driver: true, collect: true, price: true }));

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [drivers, setDrivers] = useState([]);
  const [clients, setClients] = useState([]);
  const [reload, setReload] = useState(0);

  const [selected, setSelected] = useState(() => new Set());
  const [selectAll, setSelectAll] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind, orders }
  const [panelId, setPanelId] = useState(() => params.get('order') || null);
  const [menuFor, setMenuFor] = useState(null);
  const menuAnchor = useRef(null);
  const colsRef = useRef(null);
  const [colsOpen, setColsOpen] = useState(false);

  // Compact density lives on <body> (the token scope) while this page is open
  useEffect(() => {
    if (density === 'compact') document.body.setAttribute('data-density', 'compact');
    else document.body.removeAttribute('data-density');
    write(DENSITY_KEY, density);
    return () => document.body.removeAttribute('data-density');
  }, [density]);
  useEffect(() => { write(COLUMNS_KEY, columns); }, [columns]);
  useEffect(() => { const id = setTimeout(() => setSearch(searchText.trim()), 300); return () => clearTimeout(id); }, [searchText]);
  // Any change of what's listed starts again at page 1 with nothing selected
  useEffect(() => { setPage(1); }, [view, statusFilter, clientId, driverId, payment, search, sort, dates]);
  useEffect(() => { setSelected(new Set()); setSelectAll(false); }, [view, statusFilter, clientId, driverId, payment, search, sort, page, dates]);

  // Keep the shareable bits in the URL
  useEffect(() => {
    const next = new URLSearchParams();
    if (view !== 'today') next.set('view', view);
    if (clientId) next.set('client_id', clientId);
    if (driverId) next.set('driver_id', driverId);
    if (payment) next.set('payment', payment);
    if (panelId) next.set('order', panelId);
    setParams(next, { replace: true });
  }, [view, clientId, driverId, payment, panelId, setParams]);

  const query = useCallback((p, limit) => {
    const q = new URLSearchParams();
    const v = VIEWS.find((x) => x.key === view);
    const picked = STATUS_FILTERS.filter((s) => statusFilter.includes(s.key)).flatMap((s) => s.statuses);
    const statuses = picked.length
      ? (v.statuses ? picked.filter((s) => v.statuses.includes(s)) : picked)
      : (v.statuses || []);
    if (picked.length && !statuses.length) return null; // the view and the filter exclude each other
    if (statuses.length) q.set('status', statuses.join(','));
    // A created-date range from More filters replaces the Today view's own date
    if (dates.from || dates.to) {
      if (dates.from) q.set('date_from', dates.from);
      if (dates.to) q.set('date_to', dates.to);
    } else if (v.today) { const d = todayIso(timeZone); q.set('date_from', d); q.set('date_to', d); }
    if (clientId) q.set('client_id', clientId);
    if (driverId) q.set('driver_id', driverId);
    if (payment) q.set('payment_method', payment);
    if (search) q.set('search', search);
    if (sort.by) { q.set('sort_by', sort.by); q.set('sort_dir', sort.dir); }
    q.set('page', String(p));
    q.set('limit', String(limit));
    return q.toString();
  }, [view, statusFilter, clientId, driverId, payment, search, sort, timeZone, dates]);

  useEffect(() => {
    let alive = true;
    const qs = query(page, PAGE_SIZE);
    setLoading(true);
    if (qs === null) { setRows([]); setTotal(0); setLoading(false); return undefined; }
    api.get(`/orders?${qs}`).then((res) => {
      if (!alive) return;
      if (res?.success) { setRows(res.data || []); setTotal(Number(res.pagination?.total) || 0); setError(null); }
      else setError(res?.message || 'error');
    }).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [query, page, reload]);

  useEffect(() => {
    api.get('/orders/stats').then((r) => r?.success && setCounts(r.data)).catch(() => {});
  }, [reload]);
  useEffect(() => {
    api.get('/drivers?is_active=1&limit=200').then((r) => r?.success && setDrivers(r.data || [])).catch(() => {});
    api.get('/clients?limit=200').then((r) => r?.success && setClients(r.data || [])).catch(() => {});
  }, []);

  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const busyIds = useMemo(() => new Set(rows.filter((o) => o.driver_id && !['delivered', 'cancelled', 'returned', 'failed'].includes(o.status)).map((o) => o.driver_id)), [rows]);
  const label = (s) => t(`v2.status.${orderStatus(s).key}`, orderStatus(s).label);
  const created = (o) => {
    const d = fromOrdersListShifted(o.created_at);
    if (!d) return '';
    const sameDay = todayIso(timeZone) === new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
    const day = sameDay ? t('v2.orders.today', 'Today')
      : new Intl.DateTimeFormat(i18n.language?.startsWith('en') ? 'en-GB' : i18n.language, { day: 'numeric', month: 'short', timeZone }).format(d);
    return `${day} ${formatTime(d, { timeZone })}`;
  };
  const delayText = (o) => {
    const d = delayInfo(o);
    if (!d) return null;
    return d.kind === 'transit' ? t('v2.orders.delay_transit', 'On the way {{count}} h+', { count: Math.floor(d.hours) })
      : d.kind === 'assigned' ? t('v2.orders.delay_assigned', 'Assigned {{count}} h+, not picked up', { count: Math.floor(d.hours) })
        : t('v2.orders.delay_scheduled', 'Past scheduled time');
  };

  // Selection
  const pageIds = rows.map((o) => o.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someOnPage = pageIds.some((id) => selected.has(id));
  const selectedCount = selectAll ? total : selected.size;
  const togglePage = (on) => { setSelectAll(false); setSelected(on ? new Set(pageIds) : new Set()); };
  const toggleRow = (id, on) => {
    setSelectAll(false);
    setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  };
  const clearSelection = () => { setSelected(new Set()); setSelectAll(false); };
  useEffect(() => {
    if (!selectedCount) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !dialog && !menuFor) clearSelection(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedCount, dialog, menuFor]);

  /** The orders a bulk action applies to: the selected rows, or the whole result (capped at 500) */
  const selectedOrders = async () => {
    if (!selectAll) return rows.filter((o) => selected.has(o.id));
    const qs = query(1, Math.min(total, 500));
    const res = qs ? await api.get(`/orders?${qs}`) : null;
    return res?.success ? res.data || [] : [];
  };
  const openBulk = async (kind) => {
    const list = await selectedOrders();
    if (!list.length) return;
    if (kind === 'export') { exportRows(list); return; }
    if (kind === 'print') { printLabels(list.map((o) => o.id)); return; }
    setDialog({ kind, orders: list });
  };
  const afterAction = () => { clearSelection(); refresh(); };

  const exportRows = (list) => {
    downloadText(`orders-${todayIso(timeZone)}.csv`, ordersToCsv(list, { statusLabel: label, created }));
    showToast({ title: t('v2.orders.exported', '{{count}} orders exported', { count: list.length }) });
  };
  const exportAll = async () => {
    const qs = query(1, Math.min(Math.max(total, 1), 2000));
    const res = qs ? await api.get(`/orders?${qs}`) : null;
    if (!res?.success) { showToast({ tone: 'error', title: t('v2.orders.export_failed', 'Couldn’t export') }); return; }
    exportRows(res.data || []);
  };
  const printLabels = async (ids) => {
    try {
      await openLabels(ids.slice(0, 200));
      if (ids.length > 200) showToast({ tone: 'info', title: t('v2.orders.labels_cap', 'Labels open for the first 200 orders') });
    } catch (e) {
      showToast({ tone: 'error', title: t('v2.orders.labels_failed', 'Couldn’t create labels'), message: e.message });
    }
  };
  const copyTracking = async (o) => {
    const url = `${window.location.origin}/track/${o.tracking_token}`;
    try { await navigator.clipboard.writeText(url); showToast({ title: t('v2.orders.link_copied', 'Tracking link copied') }); }
    catch { showToast({ tone: 'error', title: url }); }
  };

  const filtersActive = statusFilter.length || clientId || driverId || payment || search || dates.from || dates.to;
  const clearFilters = () => { setStatusFilter([]); setClientId(''); setDriverId(''); setPayment(''); setSearchText(''); setDates({ from: '', to: '' }); };
  const clientName = (id) => { const c = clients.find((x) => String(x.id) === String(id)); return c ? (c.company_name || c.full_name) : ''; };
  const driverName = (id) => shortName(drivers.find((x) => String(x.id) === String(id))?.full_name);
  const firstRun = counts && Number(counts.total) === 0;
  const sortHeader = (key, text, align, cls = '') => {
    const active = sort.by === key;
    const Icon = !active ? ArrowUpDown : sort.dir === 'desc' ? ArrowDown : ArrowUp;
    return (
      <th scope="col" className={`v2-th${align === 'end' ? ' is-end' : ''}${active ? ' is-sorted' : ''} ${cls}`}
        aria-sort={active ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'}>
        <button type="button" className="v2-th__sort" onClick={() => setSort((s) => ({ by: key, dir: s.by === key && s.dir === 'desc' ? 'asc' : 'desc' }))}>
          {text}<Icon aria-hidden="true" strokeWidth={2} />
        </button>
      </th>
    );
  };
  const show = (key) => columns[key] !== false;
  const openOrder = (o) => setPanelId(String(o.id));
  const rowClick = (e, o) => {
    if (e.target.closest('button, a, input, label, select')) return;
    openOrder(o);
  };

  const pager = total > PAGE_SIZE ? (
    <div className="v2-pager">
      <span className="v2-pager__text">
        {t('v2.orders.range', '{{from}}–{{to}} of {{total}}', { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, total), total })}
      </span>
      <IconButton icon={ChevronLeft} size="s" muted className="v2-flip-rtl" label={t('v2.orders.prev', 'Previous page')} disabled={page === 1} onClick={() => setPage((p) => p - 1)} />
      <IconButton icon={ChevronRight} size="s" muted className="v2-flip-rtl" label={t('v2.orders.next', 'Next page')} disabled={page * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)} />
    </div>
  ) : null;

  const DriverCell = ({ o }) => (o.driver_id ? (
    <span className="v2-driver"><Avatar name={o.driver_name} size={24} /><span className="v2-ellipsis">{shortName(o.driver_name)}</span></span>
  ) : ASSIGNABLE.includes(o.status) ? (
    <Button size="s" icon={UserPlus} onClick={() => setDialog({ kind: 'assign', orders: [o] })}>{t('v2.orders.assign', 'Assign')}</Button>
  ) : <span className="v2-muted">—</span>);

  const MoneyCell = ({ o }) => (o.payment_method === 'cod' ? (
    <>
      <span className="v2-num">{money(o.cod_amount)}</span>
      {isCollected(o) && <span className="v2-money__note is-collected">{t('v2.orders.collected', 'Collected')}</span>}
    </>
  ) : <span className="v2-muted">{t(`v2.orders.pay_${o.payment_method}`, PAYMENT_FILTERS.find((p) => p.key === o.payment_method)?.label || '—')}</span>);

  return (
    <div className="v2-orders">
      <header className="v2-pageheader v2-orders__header">
        <div className="v2-pageheader__titles"><h2 className="v2-pageheader__title">{t('v2.nav.orders', 'Orders')}</h2></div>
        <div className="v2-pageheader__actions">
          <Button icon={Download} onClick={exportAll} disabled={!total}>{t('v2.orders.export', 'Export')}</Button>
          <Button icon={Upload} to="/bulk-import">{t('v2.home.import', 'Import')}</Button>
          <Button variant="primary" icon={Plus} to="/orders/classic?new=1">{t('v2.home.new_order', 'New order')}</Button>
        </div>
      </header>

      {/* Table/SavedViews */}
      <div className="v2-views" role="tablist" aria-label={t('v2.orders.views', 'Saved views')}>
        {VIEWS.map((v) => (
          <button key={v.key} type="button" role="tab" aria-selected={view === v.key}
            className={`v2-view${view === v.key ? ' is-active' : ''}`} onClick={() => setView(v.key)}>
            {t(`v2.orders.view_${v.key}`, v.label)}
            {counts && <span className="v2-view__count v2-num">{v.count(counts).toLocaleString('en-US')}</span>}
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <div className="v2-toolbar">
        <div className="v2-toolbar__filters">
          <label className="v2-tsearch">
            <Search aria-hidden="true" strokeWidth={2} />
            <input type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)}
              placeholder={t('v2.orders.search', 'Search orders, recipients')} aria-label={t('v2.orders.search', 'Search orders, recipients')} />
          </label>
          <FilterChip label={t('v2.orders.f_status', 'Status')} clearLabel={t('v2.orders.clear_filter', 'Clear filter')}
            value={statusFilter.length ? STATUS_FILTERS.filter((s) => statusFilter.includes(s.key)).map((s) => t(`v2.status.${s.key}`, s.label)).join(', ') : ''}
            onClear={() => setStatusFilter([])}>
            {STATUS_FILTERS.map((s) => (
              <div key={s.key} className="v2-menuitem">
                <Checkbox checked={statusFilter.includes(s.key)} label={t(`v2.status.${s.key}`, s.label)}
                  onChange={(on) => setStatusFilter((list) => (on ? [...list, s.key] : list.filter((k) => k !== s.key)))} />
              </div>
            ))}
          </FilterChip>
          <FilterChip label={t('v2.orders.f_customer', 'Customer')} clearLabel={t('v2.orders.clear_filter', 'Clear filter')}
            value={clientId ? clientName(clientId) || '…' : ''} onClear={() => setClientId('')}>
            {(close) => (
              <ChoiceList placeholder={t('v2.orders.find_customer', 'Find a customer')} selected={clientId}
                items={clients.map((c) => ({ id: c.id, label: c.company_name || c.full_name }))}
                onPick={(id) => { setClientId(String(id)); close(); }} />
            )}
          </FilterChip>
          <FilterChip label={t('v2.orders.f_driver', 'Driver')} clearLabel={t('v2.orders.clear_filter', 'Clear filter')}
            value={driverId ? driverName(driverId) || '…' : ''} onClear={() => setDriverId('')}>
            {(close) => (
              <ChoiceList placeholder={t('v2.orders.find_driver', 'Find a driver')} selected={driverId}
                items={drivers.map((d) => ({ id: d.id, label: d.full_name }))}
                onPick={(id) => { setDriverId(String(id)); close(); }} />
            )}
          </FilterChip>
          <FilterChip label={t('v2.orders.f_payment', 'Payment')} clearLabel={t('v2.orders.clear_filter', 'Clear filter')}
            value={payment ? t(`v2.orders.pay_${payment}`, PAYMENT_FILTERS.find((p) => p.key === payment)?.label) : ''} onClear={() => setPayment('')}>
            {(close) => PAYMENT_FILTERS.map((p) => (
              <button key={p.key} type="button" className={`v2-menuitem${payment === p.key ? ' is-selected' : ''}`}
                onClick={() => { setPayment(p.key); close(); }}>
                {t(`v2.orders.pay_${p.key}`, p.label)}
              </button>
            ))}
          </FilterChip>
          {(dates.from || dates.to) && (
            <span className="v2-filterchip is-active">
              <button type="button" className="v2-filterchip__button" onClick={() => setMoreOpen(true)}>
                <span className="v2-filterchip__name">{t('v2.orders.f_created', 'Created')}</span>
                <span className="v2-filterchip__value">{[dates.from, dates.to].filter(Boolean).join(' – ')}</span>
              </button>
              <button type="button" className="v2-filterchip__clear" aria-label={t('v2.orders.clear_filter', 'Clear filter')} onClick={() => setDates({ from: '', to: '' })}>
                <X aria-hidden="true" strokeWidth={2} />
              </button>
            </span>
          )}
          <Button ref={moreRef} variant="tertiary" icon={ListFilter} aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
            {t('v2.orders.more_filters', 'More filters')}
          </Button>
          <Popover open={moreOpen} anchorRef={moreRef} onClose={() => setMoreOpen(false)} width={280} label={t('v2.orders.more_filters', 'More filters')}>
            <div className="v2-morefilters">
              <label className="v2-field">
                <span className="v2-field__label">{t('v2.orders.created_from', 'Created from')}</span>
                <input type="date" className="v2-input" value={dates.from} max={dates.to || undefined}
                  onChange={(e) => setDates((d) => ({ ...d, from: e.target.value }))} />
              </label>
              <label className="v2-field">
                <span className="v2-field__label">{t('v2.orders.created_to', 'Created to')}</span>
                <input type="date" className="v2-input" value={dates.to} min={dates.from || undefined}
                  onChange={(e) => setDates((d) => ({ ...d, to: e.target.value }))} />
              </label>
              {filtersActive ? <Button variant="tertiary" icon={X} onClick={() => { clearFilters(); setMoreOpen(false); }}>{t('v2.orders.clear_filters', 'Clear filters')}</Button> : null}
            </div>
          </Popover>
        </div>
        <div className="v2-toolbar__view">
          <span className="v2-toolbar__count">{loading ? '…' : t('v2.orders.count', '{{count}} orders', { count: total })}</span>
          <IconButton ref={colsRef} icon={Columns3} label={t('v2.orders.columns', 'Columns')} className="v2-iconbtn--outline" onClick={() => setColsOpen((o) => !o)} />
          <Popover open={colsOpen} anchorRef={colsRef} onClose={() => setColsOpen(false)} align="end" width={220} label={t('v2.orders.columns', 'Columns')}>
            {OPTIONAL_COLUMNS.map((c) => (
              <div key={c.key} className="v2-menuitem">
                <Checkbox checked={show(c.key)} label={t(`v2.orders.col_${c.key}`, c.label)}
                  onChange={(on) => setColumns((cols) => ({ ...cols, [c.key]: on }))} />
              </div>
            ))}
          </Popover>
          <IconButton icon={SlidersHorizontal} className="v2-iconbtn--outline"
            label={density === 'compact' ? t('v2.orders.density_comfortable', 'Comfortable rows') : t('v2.orders.density_compact', 'Compact rows (fit more)')}
            aria-pressed={density === 'compact'} onClick={() => setDensity((d) => (d === 'compact' ? 'comfortable' : 'compact'))} />
        </div>
      </div>

      {error && (
        <div className="v2-orders__error">
          <Banner tone="danger" icon={CircleAlert} title={t('v2.orders.error', 'Orders didn’t load')}
            action={<Button size="s" icon={RefreshCw} onClick={refresh}>{t('v2.common.try_again', 'Try again')}</Button>}>
            {t('v2.home.error_msg', 'Check your connection, then try again.')}
          </Banner>
        </div>
      )}

      {/* Empty: first run · no results */}
      {!loading && !error && rows.length === 0 ? (
        <div className="v2-card v2-empty">
          {firstRun ? (
            <>
              <PackageOpen className="v2-empty__icon" aria-hidden="true" strokeWidth={1.75} />
              <h3 className="v2-empty__title">{t('v2.orders.empty_title', 'No orders yet')}</h3>
              <p className="v2-empty__text">{t('v2.orders.empty_text', 'Create your first order, or import a file of orders.')}</p>
              <div className="v2-empty__actions">
                <Button variant="primary" icon={Plus} to="/orders/classic?new=1">{t('v2.orders.create', 'Create order')}</Button>
                <Button icon={Upload} to="/bulk-import">{t('v2.orders.import_file', 'Import a file')}</Button>
              </div>
            </>
          ) : (
            <>
              <SearchX className="v2-empty__icon" aria-hidden="true" strokeWidth={1.75} />
              <h3 className="v2-empty__title">{t('v2.orders.none_title', 'No orders match')}</h3>
              <p className="v2-empty__text">{t('v2.orders.none_text', 'Search by order ID, recipient name or phone, or clear the filters.')}</p>
              {filtersActive ? <Button icon={X} onClick={clearFilters}>{t('v2.orders.clear_filters', 'Clear filters')}</Button>
                : view !== 'all' && <Button onClick={() => setView('all')}>{t('v2.orders.see_all', 'See all orders')}</Button>}
            </>
          )}
        </div>
      ) : isPhone ? (
        /* ORD-1m: cards on phones */
        <ul className="v2-ocards">
          {(loading ? Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, skeleton: true })) : rows).map((o) => (o.skeleton ? (
            <li key={o.id} className="v2-card v2-ocard"><Skeleton height={64} /></li>
          ) : (
            <li key={o.id} className="v2-card v2-ocard" onClick={(e) => rowClick(e, o)}>
              <div className="v2-ocard__top">
                <button type="button" className="v2-oid" onClick={() => openOrder(o)}>{o.order_number}</button>
                <StatusChip status={o.status} t={t} />
              </div>
              <p className="v2-ocard__name">{o.recipient_name}</p>
              <p className="v2-ocard__sub">{[orderArea(o), created(o)].filter(Boolean).join(' · ')}</p>
              <div className="v2-ocard__bottom">
                <span className="v2-ocard__money">{o.payment_method === 'cod' ? money(o.cod_amount) : ''}</span>
                {!o.driver_id && ASSIGNABLE.includes(o.status)
                  ? <Button size="s" icon={UserPlus} onClick={() => setDialog({ kind: 'assign', orders: [o] })}>{t('v2.orders.assign', 'Assign')}</Button>
                  : <Button size="s" onClick={() => openOrder(o)}>{t('v2.home.na.open', 'Open')}</Button>}
              </div>
            </li>
          )))}
          {!loading && pager && <li className="v2-card">{pager}</li>}
        </ul>
      ) : (
        <div className="v2-tablewrap">
          <table className="v2-table">
            <thead>
              <tr>
                <th scope="col" className="v2-th v2-th--select">
                  <Checkbox checked={allOnPage} indeterminate={!allOnPage && someOnPage} onChange={togglePage}
                    label={t('v2.orders.select_page', 'Select all on this page')} hideLabel />
                </th>
                {sortHeader('date', t('v2.orders.col_order', 'Order'))}
                <th scope="col" className="v2-th">{t('v2.orders.col_recipient', 'Recipient')}</th>
                {show('customer') && <th scope="col" className="v2-th v2-col-customer">{t('v2.orders.col_customer', 'Customer')}</th>}
                {sortHeader('status', t('v2.orders.col_status', 'Status'), null, 'v2-col-status')}
                {show('driver') && <th scope="col" className="v2-th v2-col-driver">{t('v2.orders.col_driver', 'Driver')}</th>}
                {show('collect') && sortHeader('cod', t('v2.orders.col_collect', 'To collect'), 'end', 'v2-col-collect')}
                {show('price') && <th scope="col" className="v2-th is-end v2-col-price">{t('v2.orders.col_price', 'Delivery price')}</th>}
                <th scope="col" className="v2-th v2-th--actions"><span className="v2-visually-hidden">{t('v2.orders.actions', 'Actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {loading ? Array.from({ length: 8 }, (_, i) => (
                <tr key={i} className="v2-tr"><td colSpan={9} className="v2-td"><Skeleton height={20} /></td></tr>
              )) : rows.map((o) => {
                const isSel = selectAll || selected.has(o.id);
                const delay = delayText(o);
                return (
                  <tr key={o.id} className={`v2-tr${isSel ? ' is-selected' : ''}`} onClick={(e) => rowClick(e, o)}>
                    <td className="v2-td v2-td--select">
                      <Checkbox checked={isSel} onChange={(on) => toggleRow(o.id, on)} label={t('v2.orders.select_row', 'Select {{id}}', { id: o.order_number })} hideLabel />
                    </td>
                    <td className="v2-td v2-td--order">
                      <button type="button" className="v2-oid" onClick={() => openOrder(o)}>{o.order_number}</button>
                      <span className="v2-sub">{created(o)}</span>
                      {delay && <span className="v2-delay"><ClockAlert aria-hidden="true" strokeWidth={2} />{delay}</span>}
                    </td>
                    <td className="v2-td v2-td--recipient">
                      <span className="v2-strong v2-ellipsis">{o.recipient_name}</span>
                      <span className="v2-recipient__line">
                        {orderArea(o) && <span className="v2-sub v2-ellipsis">{orderArea(o)}</span>}
                        {!hasPin(o) && !['delivered', 'cancelled', 'returned'].includes(o.status) && (
                          <span className="v2-chip v2-tone--attention"><MapPinOff aria-hidden="true" strokeWidth={2} />{t('v2.orders.no_pin', 'No pin')}</span>
                        )}
                      </span>
                    </td>
                    {show('customer') && <td className="v2-td v2-col-customer"><span className="v2-ellipsis">{o.client_name || '—'}</span></td>}
                    <td className="v2-td"><StatusChip status={o.status} size="m" t={t} /></td>
                    {show('driver') && <td className="v2-td"><DriverCell o={o} /></td>}
                    {show('collect') && <td className="v2-td is-end v2-money"><MoneyCell o={o} /></td>}
                    {show('price') && <td className="v2-td is-end v2-col-price"><span className="v2-num v2-muted-strong">{money(o.delivery_fee)}</span></td>}
                    <td className="v2-td v2-td--actions">
                      <IconButton icon={EllipsisVertical} size="s" muted label={t('v2.orders.more_actions', 'More actions for {{id}}', { id: o.order_number })}
                        onClick={(e) => { menuAnchor.current = e.currentTarget; setMenuFor(o); }} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {selectedCount > 0 ? (
            /* Table/BulkActionBar */
            <div className="v2-bulkbar" role="region" aria-label={t('v2.orders.bulk', 'Bulk actions')}>
              <span className="v2-bulkbar__count">{t('v2.orders.selected', '{{count}} selected', { count: selectedCount })}</span>
              {!selectAll && allOnPage && total > rows.length && (
                <button type="button" className="v2-bulkbar__all" onClick={() => setSelectAll(true)}>
                  {t('v2.orders.select_all', 'Select all {{count}}', { count: total })}
                </button>
              )}
              <span className="v2-bulkbar__spacer" />
              <Button size="s" icon={UserCheck} onClick={() => openBulk('assign')}>{t('v2.orders.assign_driver', 'Assign driver')}</Button>
              <Button size="s" icon={Printer} onClick={() => openBulk('print')}>{t('v2.orders.print_labels', 'Print labels')}</Button>
              <Button size="s" icon={BadgeCheck} onClick={() => openBulk('deliver')}>{t('v2.orders.mark_delivered', 'Mark delivered…')}</Button>
              <Button size="s" icon={Download} onClick={() => openBulk('export')}>{t('v2.orders.export', 'Export')}</Button>
              <Button size="s" variant="destructive" icon={CircleSlash} onClick={() => openBulk('cancel')}>{t('v2.orders.cancel_many', 'Cancel orders')}</Button>
              <button type="button" className="v2-bulkbar__clear" onClick={clearSelection}><X aria-hidden="true" strokeWidth={2} />{t('v2.orders.clear', 'Clear')}</button>
            </div>
          ) : pager}
        </div>
      )}

      {/* Row menu */}
      <Popover open={!!menuFor} anchorRef={menuAnchor} onClose={() => setMenuFor(null)} align="end" width={220} role="menu" label={t('v2.orders.actions', 'Actions')}>
        {menuFor && (
          <>
            <button type="button" role="menuitem" className="v2-menuitem" onClick={() => { openOrder(menuFor); setMenuFor(null); }}>
              <ExternalLink aria-hidden="true" strokeWidth={2} />{t('v2.orders.open', 'Open order')}
            </button>
            {menuFor.tracking_token && (
              <button type="button" role="menuitem" className="v2-menuitem" onClick={() => { copyTracking(menuFor); setMenuFor(null); }}>
                <Link2 aria-hidden="true" strokeWidth={2} />{t('v2.orders.copy_link', 'Copy tracking link')}
              </button>
            )}
            <button type="button" role="menuitem" className="v2-menuitem" onClick={() => { printLabels([menuFor.id]); setMenuFor(null); }}>
              <Printer aria-hidden="true" strokeWidth={2} />{t('v2.orders.print_label', 'Print label')}
            </button>
            {CANCELLABLE.includes(menuFor.status) && (
              <>
                <div className="v2-menu-sep" />
                <button type="button" role="menuitem" className="v2-menuitem is-danger" onClick={() => { setDialog({ kind: 'cancel', orders: [menuFor] }); setMenuFor(null); }}>
                  <CircleSlash aria-hidden="true" strokeWidth={2} />{t('v2.orders.cancel_one', 'Cancel order')}
                </button>
              </>
            )}
          </>
        )}
      </Popover>

      <AssignDialog open={dialog?.kind === 'assign'} orders={dialog?.orders || []} drivers={drivers} busyIds={busyIds}
        onClose={() => setDialog(null)} onDone={afterAction} t={t} />
      <MarkDeliveredDialog open={dialog?.kind === 'deliver'} orders={dialog?.orders || []} user={user}
        onClose={() => setDialog(null)} onDone={afterAction} t={t} />
      <CancelDialog open={dialog?.kind === 'cancel'} orders={dialog?.orders || []}
        onClose={() => setDialog(null)} onDone={afterAction} t={t} />

      {panelId && (
        <OrderPanel
          id={panelId}
          ids={rows.map((o) => String(o.id))}
          onNavigate={setPanelId}
          onClose={() => setPanelId(null)}
          onChanged={refresh}
          onAssign={(o) => setDialog({ kind: 'assign', orders: [o] })}
          onCancel={(o) => setDialog({ kind: 'cancel', orders: [o] })}
          onPrint={(o) => printLabels([o.id])}
          onCopyLink={copyTracking}
        />
      )}
    </div>
  );
}
