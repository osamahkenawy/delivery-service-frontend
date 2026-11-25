/**
 * The Orders page (owner, Nov 12 2026: "orders it should be different than the dispatch, make it nice and catchy same as
 * shipday"; Figma RMbNWDCmzpG8aAZkVjf0zA, page "Simplify · Orders": O1 347:6 desktop, O3 350:287 phone, Read me 350:499).
 * Orders is its own sidebar item and page again, apart from Dispatch (this reverses release 1.4a, where /orders opened
 * Dispatch's List view; Dispatch keeps its Map, Board and List for dispatching). Shipday's layout, in our design:
 *  - the header: Search orders, Upload (the Import window) and New order (the New order sheet), both on this page;
 *  - the tabs Current, Scheduled, Completed, Incomplete with their counts, and History (server: lib/orders-page.js);
 *  - on Current, four number cards that filter the list: No driver yet, With drivers, At the warehouse, Cash to collect;
 *  - the filters Merchant, Driver, Area and City (CityFilter, Nov 16 2026), and the days on Completed, Incomplete and History;
 *  - the table: the order and its merchant, the customer and phone, the address with its area and distance, the amount
 *    (the cash to collect, under it the order total: moneyOf), the time (placed, planned, delivered or ended, by tab),
 *    the driver or Assign (the shared driver picker), the
 *    status, Track (the customer's tracking page) and a row menu (Open, Print label, Cancel order). A row opens the order
 *    panel (pages/OrderDetail.jsx, as in Dispatch); the bulk bar works on the selection;
 *  - under the table, the totals of what the list shows: orders, cash, fees, VAT and the order total (owner, Nov 13 2026);
 *  - on phones, cards instead of the table, and New order floats at the bottom;
 *  - List or By shipper (Nov 21 2026, components/orders/ShipperGroups.jsx): the same tab and filters split per shipper,
 *    their orders under each, a file per shipper (PDF or CSV, several in one zip) and Send on WhatsApp;
 *  - (owner, Nov 21 2026) the reference number and the shipper have columns of their own, and the address shows its start
 *    in every language and opens in full (street, building, floor, flat) at a press;
 *  - (owner, Nov 24 2026) several emirates at once (CityMultiFilter, ?city=Dubai,Sharjah), and the search matches what it
 *    should (server lib/order-search.js): on Completed, Incomplete and History it looks at every day unless days are
 *    picked ("All days"), a tab without a match says which tabs have them, and a space typed before a pause stays.
 * Filters live in the address bar, so a filtered list can be shared. Old links still work: ?new=1 (with client_id) opens
 * the New order sheet, ?highlight=<id> opens that order, ?status= opens the matching tab, ?import= the Import window.
 */
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, Upload, Plus, Download, NavArrowLeft, NavArrowRight, Xmark, MoreHoriz, ArrowUpRight, Printer, Check, List, Shop, StatsReport, EditPencil } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import { parseServerDate, fmtServerTime, fmtServerDateTime, getDisplayTimeZone } from '../lib/dates';
import { isRtlLang } from '../lib/rtl';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import ClientSearchSelect from '../components/ClientSearchSelect';
import { CityMultiFilter } from '../components/CityFilter';
import ZoneFilter from '../components/ZoneFilter';
import DriverFilter from '../components/DriverFilter';
import BulkOrderBar from '../components/orders/BulkOrderBar';
import NewOrderSheet from '../components/orders/NewOrderSheet';
import { useLabelPrint } from '../components/orders/LabelPrintDialog';
import DriverPickerModal, { confirmDriverPick } from '../components/orders/DriverPickerModal';
import UploadOrdersWindow from '../components/imports/UploadOrdersWindow';
import { companyDay, dayLabel } from '../components/assign/DayField';
import { holdErrorText } from '../components/merchants/MerchantCredit';
import { triesErrorText } from '../components/merchants/DeliveryTries';
import { needsOf } from '../components/dispatch/DispatchList';
import ShipperGroups from '../components/orders/ShipperGroups';
import OrderDetail from './OrderDetail';
import './OrdersPage.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const TABS = ['current', 'scheduled', 'completed', 'incomplete', 'history'];
const DATED = ['completed', 'incomplete', 'history'];
const CARDS = ['no_driver', 'with_driver', 'at_warehouse', 'cash'];
const KEYS = ['tab', 'card', 'q', 'client_id', 'driver_id', 'zone_id', 'city', 'from', 'to', 'close', 'page', 'size', 'view'];
// Closed after Delivered (Velora, Nov 19 2026): finished orders the team closes; the tabs that show finished orders filter on it
const CLOSABLE = ['delivered', 'returned'];
const CLOSE_TABS = ['completed', 'incomplete'];
const SIZES = [25, 50, 100];
const CLOSED = ['delivered', 'completed', 'failed', 'returned', 'cancelled'];
const TONE = { pending: 'amber', confirmed: 'amber', assigned: 'blue', accepted: 'blue', pickup_assigned: 'blue', picked_up: 'blue',
  in_transit: 'blue', delivery_assigned: 'blue', out_for_delivery: 'blue', delivered: 'green', completed: 'green', failed: 'red',
  returned: 'grey', cancelled: 'grey' };
const num = (v) => (Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
const addDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const amt = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const round2 = (v) => Math.round(v * 100) / 100;

/**
 * An order's money from its own list row (GET /orders), added up as the New order sheet's "Order total" adds it
 * (owner, Nov 13 2026: "total cash with cash to collect as well in a nice way in the list"):
 *  - cash: what the driver collects, on cash on delivery orders (as the Cash to collect number card counts it);
 *  - fee: the delivery fee after the discount; vat: the VAT saved on the order, never worked out again from today's settings;
 *  - total: the cash plus the fee with its VAT. A person sender's cash (release 2.1s) already holds the fee and its VAT when
 *    the receiver pays it, so their total is the item price plus the fee with VAT, never the fee twice.
 */
const moneyOf = (o) => {
  const cash = o.payment_method === 'cod' ? Math.max(0, amt(o.cod_amount)) : 0;
  const fee = Math.max(0, round2(amt(o.delivery_fee) - amt(o.discount)));
  const vat = Math.max(0, amt(o.vat_amount));
  let goods = cash;
  // A merchant order where the customer pays the fee at the door (docs/fee-payer-2026-11): its cash holds the fee too
  if (o.sender_type === 'person' || o.fee_payer === 'receiver') {
    const item = o.item_price == null || o.item_price === '' ? NaN : parseFloat(o.item_price);
    goods = Number.isFinite(item) && item >= 0 ? item : o.fee_payer === 'receiver' ? Math.max(0, cash - fee - vat) : cash;
  }
  return { cash, fee, vat, total: round2(goods + fee + vat) };
};

/** The company's calendar day of an API time (UTC on the server) */
const localDay = (v) => {
  const d = parseServerDate(v);
  if (!d) return '';
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: getDisplayTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); }
  catch { return d.toISOString().slice(0, 10); }
};

/**
 * The row menu (Open, Print label, Cancel order): one for the page, drawn in document.body. Inside the table it was cut
 * off by the frame's overflow, and anything fixed inside a transformed ancestor is placed from that ancestor, not the
 * screen (on Nov 12 2026 the old order grid's hover lift, on the same class name as the table's frame, sent the menu out
 * of sight). Here it is fixed to the screen at its button: under it, or above it when there is no room below, on the
 * inline end side, kept on screen and under the top bar.
 * Opening trusts the press: the menu always shows, and a button whose middle is hidden (keyboard focus under the top bar,
 * a tap on the visible edge of a button under the selection bar or the phone's New order button) is first brought to the
 * middle of the screen. Afterwards it follows the button when the page or the table scrolls, the window resizes or the list
 * refreshes, and closes once no part of the button shows (it scrolled away or under a bar, or the 720 px switch between table
 * and cards hid it). It also closes on a press anywhere else, when focus moves elsewhere, on Escape and on Tab; whenever it
 * closes holding focus, focus goes back to its button. It opens with focus on its first item; arrow keys, Home and End move
 * between the items. Give it a key per order, so each opening starts fresh.
 */
function RowMenu({ anchor, label, onClose, children }) {
  const ref = useRef(null);
  const settled = useRef(false); // set once the menu has shown; from then on a hidden button closes it
  const [pos, setPos] = useState(null);

  const place = useCallback(() => {
    const m = ref.current;
    if (!m) return;
    if (!anchor || !anchor.isConnected) { onClose(); return; }
    let r = anchor.getBoundingClientRect();
    if (!r.width && !r.height) { onClose(); return; } // hidden: phones and computers show different buttons
    // The screen that fixed elements use: innerHeight grows when a phone's toolbar hides, clientHeight does not
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    // Does the button show at this point of it: on screen and not under the top bar, the selection bar, the phone's New order
    // button or a dialog. Nothing at a point inside the screen (a phone's toolbar strip) counts as showing.
    const shows = (fx, fy) => {
      const x = r.left + r.width * fx;
      const y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x >= vw || y >= vh) return false;
      const hit = document.elementFromPoint(x, y);
      return !hit || anchor.contains(hit) || m.contains(hit);
    };
    if (!settled.current) {
      if (!shows(0.5, 0.5)) { anchor.scrollIntoView({ block: 'center', inline: 'nearest' }); r = anchor.getBoundingClientRect(); }
    } else if (![[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]].some(([fx, fy]) => shows(fx, fy))) {
      onClose();
      return;
    }
    const topBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ad-topbar-h')) || 0;
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const gap = 4;
    const edge = 8;
    const below = vh - edge - (r.bottom + gap);
    const above = r.top - gap - (topBar + edge);
    const up = h > below && above > below;
    const top = Math.round(Math.max(topBar + edge, Math.min(up ? r.top - gap - h : r.bottom + gap, vh - edge - h)));
    const start = getComputedStyle(anchor).direction === 'rtl' ? r.left : r.right - w;
    const left = Math.round(Math.max(edge, Math.min(start, vw - edge - w)));
    setPos(p => (p && p.top === top && p.left === left ? p : { top, left }));
  }, [anchor, onClose]);

  // Before the first paint, and after every render: the list refreshes every 30 seconds and can move the button
  useLayoutEffect(() => { place(); });

  // Closing while it holds focus (Print label, the order left the list, its button scrolled away): focus goes back to the
  // button instead of falling to the end of the page. Runs before React removes the menu, while it still holds focus.
  useLayoutEffect(() => () => {
    if (ref.current?.contains(document.activeElement) && anchor?.isConnected) anchor.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    let frame = 0;
    const follow = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    const outside = (e) => !ref.current?.contains(e.target) && !anchor?.contains(e.target);
    // A press elsewhere (mousedown too: screen reader clicks come without a pointerdown), or focus moving elsewhere
    const press = (e) => { if (outside(e)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { anchor?.focus({ preventScroll: true }); onClose(); } };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('mousedown', press, true);
    document.addEventListener('focusin', press);
    document.addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('mousedown', press, true);
      document.removeEventListener('focusin', press);
      document.removeEventListener('keydown', key);
    };
  }, [place, anchor, onClose]);

  // The menu sits at the end of the page, not after its button, so focus moves into it once it shows. From then on a
  // button that no longer shows closes it (not before: the press that opened it is trusted).
  const shown = !!pos;
  useEffect(() => {
    if (!shown) return;
    settled.current = true;
    ref.current?.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [shown]);

  const onKeyDown = (e) => {
    const items = [...ref.current.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    const go = (n) => { e.preventDefault(); items[(n + items.length) % items.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i < 0 ? 0 : i + 1);
    else if (e.key === 'ArrowUp') go(i < 0 ? items.length - 1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Tab') { anchor?.focus({ preventScroll: true }); onClose(); } // the browser then moves on from the button
  };

  return createPortal(
    <div ref={ref} id="ord-row-menu" className="ord-menu" role="menu" aria-label={label} onKeyDown={onKeyDown}
      style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}>
      {children}
    </div>,
    document.body,
  );
}

export default function OrdersPage() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = user?.role === 'admin';
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const isRTL = isRtlLang(lang);
  const fmtLang = lang === 'ar' ? 'ar' : 'en-AE';
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(KEYS.map(k => [k, params.get(k) || '']));
  const tab = TABS.includes(f.tab) ? f.tab : 'current';
  const card = tab === 'current' && CARDS.includes(f.card) ? f.card : '';
  const page = Math.max(1, parseInt(f.page, 10) || 1);
  const size = SIZES.includes(Number(f.size)) ? Number(f.size) : 50;
  // List, By shipper (?view=shippers) or By status (?view=statuses): the same tab and filters split per shipper or per
  // status (ShipperGroups)
  const groupBy = f.view === 'shippers' ? 'shipper' : f.view === 'statuses' ? 'status' : '';
  const byShipper = !!groupBy;
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const { openLabelPrint, labelPrintDialog } = useLabelPrint();

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [period, setPeriod] = useState(null);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState(f.q);
  const [drivers, setDrivers] = useState([]);
  const [merchant, setMerchant] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [drawer, setDrawer] = useState(null);
  const [newOrder, setNewOrder] = useState(null);
  const [newOrderClient, setNewOrderClient] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTab, setUploadTab] = useState('orders');
  const [picker, setPicker] = useState(null);
  const [pickDay, setPickDay] = useState(() => companyDay(0));
  const [assigningId, setAssigningId] = useState(null);
  const [pickError, setPickError] = useState('');
  const [menu, setMenu] = useState(null); // the open row menu: { id, anchor } (anchor: the ... button that opened it)
  const [openAddr, setOpenAddr] = useState(() => new Set()); // orders whose whole address shows (a press on the address)
  const [exporting, setExporting] = useState(false);
  const [bump, setBump] = useState(0);
  const seq = useRef(0);
  const reload = useCallback(() => setBump(b => b + 1), []);

  // Filters live in the address bar. A new tab starts on its first page without a number card or days.
  const setF = (patch, keepPage = false) => setParams(prev => {
    const next = new URLSearchParams(prev);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, String(v)) : next.delete(k)));
    if (!keepPage) next.delete('page');
    return next;
  }, { replace: true });
  const pickTab = (k) => { setSelectedIds(new Set()); setF({ tab: k === 'current' ? '' : k, card: '', from: '', to: '', close: '' }); };

  // Old links into /orders (the command palette, notifications, Home and the v2 pages)
  useEffect(() => {
    const p = new URLSearchParams(params);
    let changed = false;
    if (p.get('new')) { setNewOrderClient(p.get('client_id') || p.get('merchant') || ''); setNewOrder('one'); ['new', 'client_id', 'merchant'].forEach(k => p.delete(k)); changed = true; }
    if (p.get('highlight')) { setDrawer({ id: p.get('highlight') }); p.delete('highlight'); changed = true; }
    if (p.get('import')) { setUploadTab(p.get('import')); setUploadOpen(true); p.delete('import'); changed = true; }
    const st = p.get('status');
    if (st) {
      p.delete('status');
      const to = ['delivered', 'completed'].includes(st) ? 'completed' : ['failed', 'returned', 'cancelled'].includes(st) ? 'incomplete' : '';
      if (to) p.set('tab', to); else p.delete('tab');
      changed = true;
    }
    if (changed) setParams(p, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The box follows the link (back, Clear filters), but never takes back what is being typed: "محمد " waiting for its
  // next word is "محمد" in the link, and putting that back ate the space (Nov 24 2026)
  useEffect(() => { setTyped(prev => (prev.trim() === f.q ? prev : f.q)); }, [f.q]);
  useEffect(() => {
    if (typed === f.q) return undefined;
    const timer = setTimeout(() => setF({ q: typed.trim() }), 350);
    return () => clearTimeout(timer);
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.get('/drivers?limit=500').then(r => { if (r?.success) setDrivers((r.data || []).filter(d => d.is_active)); }).catch(() => {});
    // The zones are ZoneFilter's own (one request, shared with Dispatch)
  }, []);

  const query = () => {
    const p = new URLSearchParams();
    if (f.q) p.set('search', f.q);
    ['client_id', 'driver_id', 'zone_id', 'city'].forEach(k => f[k] && p.set(k, f[k]));
    if (DATED.includes(tab)) { if (f.from) p.set('from', f.from); if (f.to) p.set('to', f.to); }
    if (CLOSE_TABS.includes(tab) && f.close) p.set('close', f.close);
    return p;
  };
  const filterKey = KEYS.map(k => f[k]).join('|');

  useEffect(() => {
    const id = ++seq.current;
    setLoading(true); setFailed(false);
    const p = query(); p.set('stage', tab); if (card) p.set('card', card); p.set('page', byShipper ? 1 : page); p.set('limit', byShipper ? 1 : size);
    // Completed and Incomplete count the days picked on those tabs, else today
    const c = query(); if (!['completed', 'incomplete'].includes(tab)) { c.delete('from'); c.delete('to'); }
    Promise.all([api.get(`/orders?${p}`), api.get(`/orders/page-counts?${c}`)])
      .then(([r, k]) => {
        if (id !== seq.current) return;
        if (!r?.success) { setFailed(true); return; }
        setRows(r.data || []); setTotal(r.pagination?.total || 0); setPeriod(r.period || null);
        if (k?.success) setCounts(k.data);
      })
      .catch(() => { if (id === seq.current) setFailed(true); })
      .finally(() => { if (id === seq.current) setLoading(false); });
  }, [filterKey, bump]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fresh every 30 seconds while the page is in front (Shipday keeps its list live)
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && !picker && !drawer && !newOrder && !uploadOpen) reload(); }, 30000);
    return () => clearInterval(timer);
  }, [picker, drawer, newOrder, uploadOpen, reload]);

  // The row menu (RowMenu): its button opens and closes it; its order comes fresh from the list, and closes it when gone
  const closeMenu = useCallback(() => setMenu(null), []);
  const toggleMenu = (id, anchor) => setMenu(m => (m && m.id === id ? null : { id, anchor }));
  const menuOrder = menu ? rows.find(o => o.id === menu.id) || null : null;
  useEffect(() => { if (menu && !menuOrder) setMenu(null); }, [menu, menuOrder]);

  const cur = counts?.currency || tenant?.currency || '';
  const money = (v) => `${cur} ${num(v)}`.trim();
  const timeOf = (v) => fmtServerTime(v, fmtLang);
  const today = counts?.today || companyDay(0);
  const dayWord = (v) => {
    const day = localDay(v);
    if (!day) return '';
    if (day === addDay(today, -1)) return t('ordersPage.yesterday', 'Yesterday');
    return dayLabel(day, t, fmtLang);
  };
  // When (scheduled_at) is the company's wall clock, typed in the New order sheet: shown as typed
  const wallTime = (s) => {
    const d = new Date(`${String(s).slice(0, 19).replace(' ', 'T')}Z`);
    if (Number.isNaN(d.getTime())) return '';
    try { return new Intl.DateTimeFormat(fmtLang === 'ar' ? 'ar-AE' : fmtLang, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(d); } catch { return ''; }
  };

  const timeHead = { current: t('ordersPage.c_placed', 'Placed'), scheduled: t('ordersPage.c_planned', 'Planned for'), completed: t('ordersPage.c_delivered', 'Delivered'),
    incomplete: t('ordersPage.c_ended', 'Ended'), history: t('ordersPage.c_placed', 'Placed') }[tab];
  const timeCell = (o) => {
    if (tab === 'scheduled') {
      const day = o.scheduled_at ? String(o.scheduled_at).slice(0, 10) : String(o.delivery_date || '').slice(0, 10);
      return [dayLabel(day, t, fmtLang), o.scheduled_at ? wallTime(o.scheduled_at) : t('ordersPage.any_time', 'Any time')];
    }
    if (tab === 'completed') { const v = o.delivered_at || o.updated_at; return [timeOf(v), dayWord(v)]; }
    if (tab === 'incomplete') {
      const v = (o.status === 'failed' ? o.failed_at : o.status === 'returned' ? o.returned_at : o.cancelled_at) || o.updated_at;
      return [timeOf(v), o.status === 'failed' && o.failure_reason ? o.failure_reason : dayWord(v)];
    }
    if (tab === 'history') return [dayWord(o.created_at), timeOf(o.created_at)];
    return [timeOf(o.created_at), o.scheduled_at ? t('ordersPage.by_time', { time: wallTime(o.scheduled_at), defaultValue: 'By {{time}}' }) : dayWord(o.created_at)];
  };
  // The Amount column (moneyOf): the cash to collect as the main number (or how it is paid, muted, when there is none),
  // under it the order total. Hover: the cash's state, and the fee and VAT in the total. Numbers stay LTR in Arabic.
  const amountCell = (o) => {
    const m = moneyOf(o);
    const pm = o.payment_method || 'prepaid';
    const state = !CLOSED.includes(o.status) ? t('ordersPage.cash_to_collect', 'Cash to collect')
      : ['delivered', 'completed'].includes(o.status) ? t('ordersPage.collected', 'Collected') : t('ordersPage.not_collected', 'Not collected');
    const parts = [`${t('common.fee', 'Fee')} ${money(m.fee)}`, m.vat > 0 ? `${t('orderDetail.fin.vat', 'VAT')} ${money(m.vat)}` : ''].filter(Boolean).join(' · ');
    return [
      m.cash > 0
        ? <b className="ord-cash" title={state}><bdi dir="ltr">{money(m.cash)}</bdi></b>
        : <b className="ord-cash none">{pm === 'cod' ? t('ordersPage.no_cash', 'No cash to collect') : t(`orders.payment.${pm}`, pm === 'prepaid' ? 'Prepaid' : pm)}</b>,
      <span className="ord-sub ord-total-line" title={parts}>{t('orders.sheet.order_total', 'Order total')} <bdi dir="ltr">{money(m.total)}</bdi></span>,
    ];
  };
  // The cash under the list, in the tab's words: to collect on open orders, collected on Completed, not on Incomplete
  const cashWord = {
    completed: t('ordersPage.sum_cash_collected', 'Cash collected'),
    incomplete: t('ordersPage.sum_cash_not_collected', 'Cash not collected'),
    history: t('rpt.payment.cod', 'Cash on delivery'),
  }[tab] || t('ordersPage.n_cash', 'Cash to collect');
  const whereOf = (o) => [o.recipient_area || o.zone_name, parseFloat(o.calculated_distance_km) > 0 ? t('ordersPage.km', { km: num(o.calculated_distance_km), defaultValue: '{{km}} km' }) : '']
    .filter(Boolean).join(' · ');
  const merchantOf = (o) => o.client_company || o.client_name || t('orders.sheet.our_company', 'Our company (no merchant)');
  // The whole address, as the PDFs print it: the street, then the building, floor and flat
  const fullAddressOf = (o) => {
    const one = (v) => String(v || '').replace(/\s*[\r\n]+\s*/g, ', ').replace(/\s{2,}/g, ' ').trim();
    const addr = one(o.recipient_address);
    const parts = [addr];
    const building = one(o.building_name);
    if (building && !addr.toLowerCase().includes(building.toLowerCase())) parts.push(building);
    const floor = one(o.floor_number);
    if (floor) parts.push(/floor|flr|طابق|دور/i.test(floor) ? floor : t('runSheet.pdf.floor', { n: floor, defaultValue: 'Floor {{n}}' }));
    const flat = one(o.flat_number);
    if (flat) parts.push(/flat|apt|apartment|unit|villa|office|شق|فيلا|مكتب/i.test(flat) ? flat : t('runSheet.pdf.flat', { n: flat, defaultValue: 'Flat {{n}}' }));
    return parts.filter(Boolean).join(' · ');
  };
  const toggleAddr = (id) => setOpenAddr(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const needLabel = { unpriced: t('dispatch.stats_unpriced', 'Unpriced'), failed: '', cash: t('dispatch.list.need_cash', 'Cash with driver'),
    held: t('merchantCredit.chip', 'Waiting for your OK'), to_return: t('deliveryTries.chip_to_return', 'To return'),
    used_up: t('deliveryTries.chip_used_up', 'Tries used up'), last_try: t('deliveryTries.chip_last_try', 'Last try') };

  /* Assign one order: the shared driver picker, then the same call as Dispatch */
  const openPicker = (o) => { setPickError(''); setPickDay(companyDay(0)); setPicker({ order: o }); };
  const closePicker = useCallback(() => { setPicker(null); setPickError(''); }, []);
  const pickDriver = async (driverId) => {
    if (!picker) return;
    const driver = drivers.find(d => String(d.id) === String(driverId));
    if (!driver || !(await confirmDriverPick(driver, t, confirm))) return;
    const o = picker.order;
    setAssigningId(driver.id); setPickError('');
    try {
      const r = await api.post('/dispatch/assign', { order_id: o.id, driver_id: driver.id, ...(pickDay ? { delivery_date: pickDay } : {}) });
      if (r?.success) {
        const onDay = pickDay && pickDay !== companyDay(0) ? ` · ${dayLabel(pickDay, t, fmtLang)}` : '';
        showToast((r.waits_for_pickup
          ? t('dispatch.assign_success_waits', { order: o.order_number, driver: driver.full_name, defaultValue: 'Order #{{order}} assigned to {{driver}}. They are told once it is picked up.' })
          : t('dispatch.assign_success', { order: o.order_number, driver: driver.full_name, defaultValue: 'Order #{{order}} assigned to {{driver}}' })) + onDay);
        setPicker(null); reload();
        return;
      }
      const msg = r?.code === 'BAD_DATE' ? t('assignDay.bad_date', 'Choose a day within a year from today')
        : holdErrorText(t, r) || r?.message || t('dispatch.error.assignment_failed', 'Assignment failed');
      setPickError(msg); showToast(msg, 'error');
    } catch {
      setPickError(t('dispatch.error.assign_failed', 'Assignment failed')); showToast(t('dispatch.error.assign_failed', 'Assignment failed'), 'error');
    } finally { setAssigningId(null); }
  };

  /* The row menu */
  // Print label: the same format window as Dispatch and the order page (4x6, 4x4, A6, A5, A4 sheets), then print or download
  const printLabel = (o) => {
    setMenu(null);
    openLabelPrint([o.id], { labelCount: Math.max(1, Number(o.total_packages) || 0) });
  };
  // Close finished orders (one from the row menu, or the selection): POST /orders/close; with the company's "Finance waits
  // for Closed" on, each gets its invoice now
  const closeOrders = async (list) => {
    setMenu(null);
    const ids = list.filter(o => CLOSABLE.includes(o.status) && !o.closed_at).map(o => o.id);
    if (!ids.length) return;
    const r = await api.post('/orders/close', { ids }).catch(() => null);
    if (r?.success) {
      const n = r.data?.closed?.length || 0;
      showToast(n === 1 ? t('ordersPage.closed_one', { number: list.find(o => Number(o.id) === Number(r.data.closed[0]))?.order_number || '', defaultValue: 'Order {{number}} closed' })
        : t('ordersPage.closed_n', { n, defaultValue: '{{n}} orders closed' }));
      setSelectedIds(new Set());
      reload();
    } else showToast(r?.message || t('ordersPage.err_close', 'Couldn’t close the orders. Try again.'), 'error');
  };

  const cancelOrder = async (o) => {
    setMenu(null);
    const ok = await confirm({
      message: t('ordersPage.cancel_confirm', { number: o.order_number, defaultValue: 'Cancel order {{number}}?' }),
      confirmLabel: t('ordersPage.m_cancel', 'Cancel order'), cancelLabel: t('ordersPage.keep', 'Keep it'), tone: 'danger',
    });
    if (!ok) return;
    const r = await api.patch(`/orders/${o.id}/status`, { status: 'cancelled', note: t('ordersPage.cancel_note', 'Cancelled from the Orders page') }).catch(() => null);
    if (r?.success) { showToast(t('ordersPage.cancelled', { number: o.order_number, defaultValue: 'Order {{number}} cancelled' })); reload(); }
    else showToast(triesErrorText(t, r) || holdErrorText(t, r) || r?.message || t('ordersPage.err_cancel', 'Couldn’t cancel the order. Try again.'), 'error');
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const p = query(); p.set('stage', tab); if (card) p.set('card', card);
      const r = await fetch(`${API_BASE_URL}/orders/export?${p}`, { headers: { Authorization: `Bearer ${localStorage.getItem('crm_token') || ''}` } });
      if (!r.ok) throw new Error('export');
      const blob = await r.blob();
      const n = Number(r.headers.get('X-Export-Total')) || 0;
      if (!n) { showToast(t('orders.toast.export_empty', 'No orders match the current filters, nothing to export'), 'warning'); return; }
      const name = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'orders.csv';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(r.headers.get('X-Export-Capped') === '1'
        ? t('dispatch.list.export_capped', { total: n.toLocaleString(), defaultValue: 'The file has the newest 50,000 of {{total}} orders. Narrow the dates for the rest.' })
        : t('orders.toast.exported', { count: n, defaultValue: 'Exported {{count}} orders' }));
    } catch { showToast(t('orders.toast.export_failed', 'Export failed. Please try again.'), 'error'); }
    finally { setExporting(false); }
  };

  /* The days on Completed, Incomplete and History */
  const shown = period || (DATED.includes(tab) ? { from: tab === 'history' ? addDay(today, -29) : today, to: today } : null);
  const RANGES = {
    today: [today, today], yesterday: [addDay(today, -1), addDay(today, -1)], d7: [addDay(today, -6), today],
    d30: [addDay(today, -29), today], month: [`${today.slice(0, 8)}01`, today],
  };
  // A search without days picked looks at every day (the server's period says all)
  const range = shown ? (shown.all ? 'all' : Object.entries(RANGES).find(([, [a, b]]) => a === shown.from && b === shown.to)?.[0] || 'custom') : '';
  const pickRange = (k) => {
    // All days: a search's own (no days in the link)
    if (k === 'all') { setF({ from: '', to: '' }); return; }
    if (!RANGES[k]) return;
    const [a, b] = RANGES[k];
    const dflt = tab === 'history' ? 'd30' : 'today';
    // While searching, no days means every day, so the tab's usual days go in the link too
    setF(k === dflt && !f.q ? { from: '', to: '' } : { from: a, to: b });
  };

  const tabs = [
    { key: 'current', label: t('ordersPage.tab_current', 'Current'), n: counts?.current },
    { key: 'scheduled', label: t('ordersPage.tab_scheduled', 'Scheduled'), n: counts?.scheduled },
    { key: 'completed', label: t('ordersPage.tab_completed', 'Completed'), n: counts?.completed },
    { key: 'incomplete', label: t('ordersPage.tab_incomplete', 'Incomplete'), n: counts?.incomplete },
    { key: 'history', label: t('ordersPage.tab_history', 'History') },
  ];
  const elsewhere = tabs.filter(x => x.key !== tab && x.n > 0);
  const hasFilters = !!(f.q || f.client_id || f.driver_id || f.zone_id || f.city || card || f.from || f.to || f.close);
  const allOnPage = rows.length > 0 && rows.every(o => selectedIds.has(o.id));
  const toggle = (id) => setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setSelectedIds(prev => {
    const n = new Set(prev);
    if (allOnPage) rows.forEach(o => n.delete(o.id)); else rows.forEach(o => n.add(o.id));
    return n;
  });
  const selectedRows = useMemo(() => rows.filter(o => selectedIds.has(o.id)), [rows, selectedIds]);
  const from = total ? (page - 1) * size + 1 : 0, to = Math.min(total, page * size);
  // The totals under the list (moneyOf on each row). With more pages they are this page's, and say so; the list API has
  // no money totals, but on Current (no number card, or Cash to collect) /orders/page-counts has the cash of every page.
  const paged = total > rows.length;
  const sums = useMemo(() => {
    const s = rows.reduce((a, o) => { const m = moneyOf(o); a.cash += m.cash; a.fee += m.fee; a.vat += m.vat; a.total += m.total; return a; },
      { cash: 0, fee: 0, vat: 0, total: 0 });
    return { cash: round2(s.cash), fee: round2(s.fee), vat: round2(s.vat), total: round2(s.total) };
  }, [rows]);
  const allCash = paged && tab === 'current' && (!card || card === 'cash') && counts?.cash ? amt(counts.cash.amount) : null;
  const empty = hasFilters ? t('ordersPage.empty_filtered', 'No orders match these filters.') : {
    current: t('ordersPage.empty_current', 'No open orders right now. New ones show up here.'),
    scheduled: t('ordersPage.empty_scheduled', 'Nothing is planned for a later day.'),
    completed: t('ordersPage.empty_completed', 'Nothing delivered on these days yet.'),
    incomplete: t('ordersPage.empty_incomplete', 'Nothing failed, came back or was cancelled on these days.'),
    history: t('ordersPage.empty_history', 'No orders on these days.'),
  }[tab];

  // By shipper: the list's filters as GET /orders takes them, and a shipper's orders in the List view
  const shipperFilters = useMemo(() => {
    const q = Object.fromEntries(query());
    return { ...q, stage: tab, ...(card ? { card } : {}) };
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const showShipperInList = (g) => {
    setMerchant(g.client_id != null
      ? { id: g.client_id, full_name: g.contact || g.name, company_name: g.name }
      : { id: 'none', full_name: t('orders.sheet.our_company', 'Our company (no shipper)') });
    setF({ view: '', client_id: g.key });
  };

  // The address: its start shows in every language (dir auto), and a press opens it in full; a second press closes it.
  // Its own button, so the press does not open the order.
  const addressBox = (o) => {
    const full = fullAddressOf(o) || o.recipient_area || '';
    const isOpen = openAddr.has(o.id);
    if (!full) return <span className="ord-sub">—</span>;
    return (
      <button type="button" className={`ord-addr${isOpen ? ' open' : ''}`} aria-expanded={isOpen} onClick={() => toggleAddr(o.id)}
        title={isOpen ? t('ordersPage.addr_less', 'Show less') : full}
        aria-label={isOpen ? `${full}, ${t('ordersPage.addr_less', 'Show less')}` : `${full}, ${t('ordersPage.addr_more', 'Show the whole address')}`}>
        <b dir="auto">{full}</b>
        <span className="ord-sub" dir="auto">{whereOf(o)}</span>
      </button>
    );
  };

  const driverBox = (o) => {
    const open = !CLOSED.includes(o.status);
    const name = o.driver_name || o.pickup_driver_name;
    if (name) {
      return (
        <span className="ord-driver">
          <span className="ord-avatar" aria-hidden="true">{initials(name)}</span>
          <span className="ord-driver-name"><bdi>{name}</bdi>{!o.driver_name && <small>{t('ordersPage.pickup', 'Pickup')}</small>}</span>
        </span>
      );
    }
    if (!open) return <span className="ord-sub">{t('ordersPage.no_driver', 'No driver')}</span>;
    return (
      <button type="button" className="ord-assign" onClick={(e) => { e.stopPropagation(); openPicker(o); }}>
        <Plus width={14} height={14} aria-hidden="true" /> {t('dispatch.assign', 'Assign')}
      </button>
    );
  };
  const statusBox = (o) => (
    <span className="ord-chips">
      {/* A closed delivery shows Closed; a closed return keeps Returned with Closed beside it */}
      {!(o.closed_at && o.status === 'delivered') && <span className={`ord-chip ${TONE[o.status] || 'grey'}`}>{t(`dispatch.status.${o.status}`, o.status)}</span>}
      {o.closed_at && <span className="ord-chip navy" title={t('ordersPage.closed_on', { date: fmtServerDateTime(o.closed_at), defaultValue: 'Closed {{date}}' })}>{t('ordersPage.closed', 'Closed')}</span>}
      {needsOf(o).filter(k => needLabel[k]).map(k => <span key={k} className={`ord-chip small ${k === 'to_return' ? 'red' : 'amber'}`}>{needLabel[k]}</span>)}
    </span>
  );
  const actions = (o) => (
    <span className="ord-acts" onClick={e => e.stopPropagation()}>
      {o.tracking_token
        ? <a className="ord-track" href={`/track/${o.tracking_token}`} target="_blank" rel="noreferrer" title={t('ordersPage.track', 'Open the tracking page')}
            aria-label={t('ordersPage.track_of', { number: o.order_number, defaultValue: 'Open the tracking page of {{number}}' })}><ArrowUpRight width={15} height={15} /></a>
        : <span className="ord-track off" aria-hidden="true" />}
      <button type="button" className="ord-more" aria-haspopup="menu" aria-expanded={menu?.id === o.id}
        aria-controls={menu?.id === o.id ? 'ord-row-menu' : undefined} onClick={e => toggleMenu(o.id, e.currentTarget)}
        aria-label={t('ordersPage.menu_of', { number: o.order_number, defaultValue: 'More for {{number}}' })}><MoreHoriz width={18} height={18} /></button>
    </span>
  );

  return (
    <div className="page-container ord">
      <div className="ord-head">
        <div className="ord-title">
          <h1>{t('ordersPage.title', 'Orders')}</h1>
          <p>{t('ordersPage.sub', 'Every order in one place: give it a driver and follow it to the door')}</p>
        </div>
        <div className="ord-head-actions">
          <label className="ord-search">
            <Search width={16} height={16} aria-hidden="true" />
            <input value={typed} onChange={e => setTyped(e.target.value)} placeholder={t('ordersPage.search', 'Search orders')}
              aria-label={t('ordersPage.search_hint', 'Order number, reference, AWB, customer, phone, shipper or area')}
              title={t('ordersPage.search_hint', 'Order number, reference, AWB, customer, phone, shipper or area')} />
            {typed && <button type="button" onClick={() => setTyped('')} aria-label={t('common.clear', 'Clear')}><Xmark width={13} height={13} /></button>}
          </label>
          <button type="button" className="ord-btn ord-upload" onClick={() => { setUploadTab('orders'); setUploadOpen(true); }}
            aria-label={t('ordersPage.upload', 'Upload')}>
            <Upload width={16} height={16} aria-hidden="true" /> <span>{t('ordersPage.upload', 'Upload')}</span>
          </button>
          <button type="button" className="ord-btn primary ord-new" onClick={() => { setNewOrderClient(''); setNewOrder('one'); }}>
            <Plus width={17} height={17} aria-hidden="true" /> {t('ordersPage.new_order', 'New order')}
          </button>
        </div>
      </div>

      <div className="ord-bar">
        <div className="ord-tabs" role="tablist" aria-label={t('ordersPage.title', 'Orders')}>
          {tabs.map(x => (
            <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'on' : ''} onClick={() => pickTab(x.key)}>
              {x.label}{x.n != null && <span className="ord-count">{x.n.toLocaleString('en-US')}</span>}
            </button>
          ))}
        </div>
        <div className="ord-filters">
          <div className="ord-mode" role="group" aria-label={t('byShipper.view_label', 'Show the orders as')}>
            <button type="button" aria-pressed={!byShipper} onClick={() => setF({ view: '' })}>
              <List width={15} height={15} aria-hidden="true" /> {t('byShipper.view_list', 'List')}
            </button>
            <button type="button" aria-pressed={groupBy === 'shipper'} onClick={() => { setSelectedIds(new Set()); setF({ view: 'shippers' }); }}>
              <Shop width={15} height={15} aria-hidden="true" /> {t('byShipper.view_shippers', 'By shipper')}
            </button>
            <button type="button" aria-pressed={groupBy === 'status'} onClick={() => { setSelectedIds(new Set()); setF({ view: 'statuses' }); }}>
              <StatsReport width={15} height={15} aria-hidden="true" /> {t('byStatus.view_statuses', 'By status')}
            </button>
          </div>
          <div className="ord-merchant">
            <ClientSearchSelect value={f.client_id} selected={merchant} size="sm" onChange={(id, c) => { setMerchant(c || null); setF({ client_id: id }); }}
              emptyLabel={t('dispatch.list.any_merchant', 'Any merchant')} ariaLabel={t('orders.sheet.merchant', 'Merchant')} />
          </div>
          {/* Drivers with a search: name, status, phone, plate (DriverFilter, Nov 17 2026) */}
          <DriverFilter drivers={drivers} value={f.driver_id} onChange={id => setF({ driver_id: id })} />
          {/* Zones: search, grouped by emirate, several at once (ZoneFilter, Nov 17 2026); ?zone_id= takes a comma list */}
          <ZoneFilter value={f.zone_id ? String(f.zone_id).split(',').filter(Boolean) : []} onChange={ids => setF({ zone_id: ids.join(',') })} />
          {/* The emirate or city the order goes to (Nov 16 2026), several at once (Nov 24 2026): ?city= takes a comma list */}
          <CityMultiFilter value={f.city ? String(f.city).split(',').filter(Boolean) : []} onChange={list => setF({ city: list.join(',') })} />
          {/* Finished orders: all, waiting to close, closed (Nov 19 2026) */}
          {CLOSE_TABS.includes(tab) && (
            <select value={f.close || ''} onChange={e => setF({ close: e.target.value })} aria-label={t('ordersPage.close_filter', 'Closed or not')}>
              <option value="">{t('ordersPage.close_any', 'Closed or not')}</option>
              <option value="open">{t('ordersPage.close_open', 'Waiting to close')}</option>
              <option value="closed">{t('ordersPage.close_done', 'Closed')}</option>
            </select>
          )}
          {DATED.includes(tab) && (<>
            <select value={range} onChange={e => pickRange(e.target.value)} aria-label={t('dispatch.list.date', 'Date')}>
              <option value="today">{t('dispatch.list.today', 'Today')}</option>
              <option value="yesterday">{t('ordersPage.yesterday', 'Yesterday')}</option>
              <option value="d7">{t('dispatch.list.d7', 'Last 7 days')}</option>
              <option value="d30">{t('dispatch.list.d30', 'Last 30 days')}</option>
              <option value="month">{t('dispatch.list.month', 'This month')}</option>
              {range === 'custom' && <option value="custom">{t('dispatch.list.custom', 'Chosen dates')}</option>}
              {(range === 'all' || f.q) && <option value="all">{t('ordersPage.all_days', 'All days')}</option>}
            </select>
            <input type="date" value={shown?.from || ''} max={today} onChange={e => setF({ from: e.target.value, to: shown?.to || '' })} aria-label={t('dispatch.list.from', 'From')} />
            <input type="date" value={shown?.to || ''} max={today} onChange={e => setF({ to: e.target.value, from: shown?.from || '' })} aria-label={t('dispatch.list.to', 'To')} />
          </>)}
          {/* The number card filter has no card on the page any more (Pulse links here with ?card=): shown as a chip to clear */}
          {card && (
            <button type="button" className="ord-chip blue" onClick={() => setF({ card: '' })} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, border: 0, cursor: 'pointer' }}
              aria-label={`${t(`ordersPage.n_${card}`, card)}, ${t('common.clear', 'Clear')}`}>
              {t(`ordersPage.n_${card}`, { no_driver: 'No driver yet', with_driver: 'With drivers', at_warehouse: 'At the warehouse', cash: 'Cash to collect' }[card])}
              <Xmark width={12} height={12} aria-hidden="true" />
            </button>
          )}
          {hasFilters && (
            <button type="button" className="ord-clear" onClick={() => { setTyped(''); setMerchant(null); setF({ q: '', client_id: '', driver_id: '', zone_id: '', city: '', card: '', from: '', to: '', close: '' }); }}>
              {t('dispatch.list.clear', 'Clear filters')}
            </button>
          )}
        </div>
      </div>

      {/* By shipper: the same tab and filters, a line per shipper with their orders under it */}
      {byShipper && (
        <div className="ord-frame">
          <ShipperGroups key={groupBy} by={groupBy}
            filters={shipperFilters} filterKey={filterKey} bump={bump} scope={{ tab, card, today }} money={money} showToast={showToast}
            onOpenOrder={(id) => setDrawer({ id })} onShowInList={showShipperInList}
            amountCell={amountCell} timeCell={timeCell} statusBox={statusBox} whereOf={whereOf} emptyText={empty}
            shipperOf={merchantOf} fullAddressOf={fullAddressOf} />
        </div>
      )}

      {!byShipper && (<>
      {/* Selected orders: the bar sits above the table and stays at the top while the list scrolls */}
      <BulkOrderBar selectedIds={selectedIds} setSelectedIds={setSelectedIds} orders={selectedRows.length ? selectedRows : rows}
        drivers={drivers} onChanged={reload} showToast={showToast} isAdmin={isAdmin} stickyTop="calc(var(--ad-topbar-h, 64px) + 8px)"
        extraActions={({ busy, BULK_BTN }) => {
          const closable = selectedRows.filter(o => CLOSABLE.includes(o.status) && !o.closed_at);
          return closable.length > 0 ? (
            <button type="button" disabled={busy} onClick={() => closeOrders(closable)} style={BULK_BTN}>
              <Check width={15} height={15} aria-hidden="true" /> {closable.length === 1 ? t('ordersPage.m_close', 'Close order') : t('ordersPage.close_n', { n: closable.length, defaultValue: 'Close {{n}} orders' })}
            </button>
          ) : null;
        }} />

      <div className="ord-frame" aria-busy={loading}>
        <div className="ord-scroll">
          <table className="ord-table">
            <thead><tr>
              <th className="ck"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label={t('dispatch.select_all', 'Select All')} /></th>
              <th className="c-order">{t('ordersPage.c_order', 'Order')}</th>
              <th className="c-ref">{t('driverStatements.col.reference', 'Reference')}</th>
              <th className="c-ship">{t('byShipper.c_shipper', 'Shipper')}</th>
              <th className="c-cust">{t('ordersPage.c_customer', 'Customer')}</th>
              <th className="c-addr">{t('ordersPage.c_address', 'Address')}</th>
              <th className="c-amt">{t('ordersPage.c_amount', 'Amount')}</th>
              <th className="c-time">{timeHead}</th>
              <th className="c-drv">{t('ordersPage.c_driver', 'Driver')}</th>
              <th className="c-st">{t('ordersPage.c_status', 'Status')}</th>
              <th className="act">{t('ordersPage.c_track', 'Track')}</th>
            </tr></thead>
            <tbody>
              {rows.map(o => {
                const [amtMain, amtSub] = amountCell(o);
                const [tm, tmSub] = timeCell(o);
                return (
                  <tr key={o.id} className={selectedIds.has(o.id) ? 'sel' : ''} tabIndex={0} onClick={() => setDrawer({ id: o.id })}
                    onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) setDrawer({ id: o.id }); }}>
                    <td className="ck" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={selectedIds.has(o.id)} onChange={() => toggle(o.id)}
                        aria-label={t('orders.table.select_order', 'Select {{number}}', { number: o.order_number })} />
                    </td>
                    <td><b dir="ltr" className="ord-num">{o.order_number}</b>
                      {o.reference_id && <span className="ord-sub ord-ref-under"><bdi>{t('orders.ref_of', { ref: o.reference_id, defaultValue: 'Ref {{ref}}' })}</bdi></span>}
                      {o.stop_count > 1 && <span className="ord-sub">{t('ordersPage.stops', { count: o.stop_count, defaultValue: '{{count}} stops' })}</span>}</td>
                    <td className="ref">{o.reference_id
                      ? <b dir="ltr" className="ord-ref" title={o.reference_id}>{o.reference_id}</b>
                      : <span className="ord-sub" aria-hidden="true">—</span>}</td>
                    <td><b className={`ord-ship${o.client_id ? '' : ' us'}`} title={merchantOf(o)}><bdi>{merchantOf(o)}</bdi></b></td>
                    <td><b><bdi>{o.recipient_name}</bdi></b><span className="ord-sub" dir="ltr">{o.recipient_phone}</span></td>
                    <td onClick={e => e.stopPropagation()}>{addressBox(o)}</td>
                    <td>{amtMain}{amtSub}</td>
                    <td><b>{tm}</b><span className="ord-sub" title={tmSub}><bdi>{tmSub}</bdi></span></td>
                    <td onClick={e => e.stopPropagation()}>{driverBox(o)}</td>
                    <td>{statusBox(o)}</td>
                    <td className="act">{actions(o)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Phones: one card per order (Figma O3) */}
        <ul className="ord-cards">
          {rows.map(o => {
            const [amtMain, amtSub] = amountCell(o);
            return (
              <li key={o.id} className={selectedIds.has(o.id) ? 'sel' : ''}>
                <div className="ord-c-top" role="button" tabIndex={0} onClick={() => setDrawer({ id: o.id })} onKeyDown={e => { if (e.key === 'Enter') setDrawer({ id: o.id }); }}>
                  <div className="ord-c-row">
                    <b dir="ltr" className="ord-num">{o.order_number}</b>
                    {statusBox(o)}
                  </div>
                  <div className="ord-c-row">
                    <span className="ord-c-who"><b><bdi>{o.recipient_name}</bdi></b><span className="ord-sub" dir="ltr">{o.recipient_phone}</span></span>
                    <span className="ord-c-amt">{amtMain}{amtSub}</span>
                  </div>
                  <span className="ord-sub ord-c-addr" dir="auto">{[fullAddressOf(o), whereOf(o)].filter(Boolean).join(' · ')}</span>
                  <span className="ord-c-meta">
                    <b className={`ord-ship${o.client_id ? '' : ' us'}`}><bdi>{merchantOf(o)}</bdi></b>
                    {o.reference_id ? <span className="ord-ref-chip"><bdi>{t('orders.ref_of', { ref: o.reference_id, defaultValue: 'Ref {{ref}}' })}</bdi></span> : null}
                  </span>
                </div>
                <div className="ord-c-foot">
                  {driverBox(o)}
                  {actions(o)}
                </div>
              </li>
            );
          })}
        </ul>

        {!loading && !rows.length && !failed && <p className="ord-note">{empty}</p>}
        {/* A search with no match on this tab: the tabs that have some (their counts follow the search) */}
        {!loading && !rows.length && !failed && f.q && elsewhere.length > 0 && (
          <p className="ord-note ord-elsewhere">
            <span>{t('ordersPage.found_in', 'Not on this tab. Found in:')}</span>
            {elsewhere.map(x => (
              <button key={x.key} type="button" className="ord-chip blue" onClick={() => pickTab(x.key)}>
                {x.label} <bdi dir="ltr">{x.n.toLocaleString('en-US')}</bdi>
              </button>
            ))}
          </p>
        )}
        {failed && <p className="ord-note bad" role="alert">{t('dispatch.list.failed', 'The list did not load. Try again.')}</p>}

        <div className="ord-foot">
          {/* The totals of what the list shows (tab and filters): small muted labels, bold numbers. With more pages,
              "On this page", and on Current the cash of every page from the server */}
          <div className="ord-sum" role="group" aria-label={t('ordersPage.sum_label', 'Totals')}>
            <dl>
              <div>
                <dt>{paged ? t('ordersPage.sum_on_page', 'On this page') : t('ordersPage.title', 'Orders')}</dt>
                <dd>{paged
                  ? t('ordersPage.sum_page_count', { shown: rows.length.toLocaleString('en-US'), total: total.toLocaleString('en-US'), defaultValue: '{{shown}} of {{total}} orders' })
                  : <bdi dir="ltr">{total.toLocaleString('en-US')}</bdi>}</dd>
              </div>
              {rows.length > 0 && !failed && (<>
                <div><dt>{cashWord}</dt><dd><bdi dir="ltr">{money(sums.cash)}</bdi></dd></div>
                <div><dt>{t('rpt.col.fees', 'Fees')}</dt><dd><bdi dir="ltr">{money(sums.fee)}</bdi></dd></div>
                {sums.vat > 0 && <div><dt>{t('orderDetail.fin.vat', 'VAT')}</dt><dd><bdi dir="ltr">{money(sums.vat)}</bdi></dd></div>}
                <div className="grand"><dt>{t('orders.sheet.order_total', 'Order total')}</dt><dd><bdi dir="ltr">{money(sums.total)}</bdi></dd></div>
              </>)}
              {allCash != null && !failed && (
                <div className="all"><dt>{t('ordersPage.sum_cash_all', 'Cash to collect on all pages')}</dt><dd><bdi dir="ltr">{money(allCash)}</bdi></dd></div>
              )}
            </dl>
          </div>
          {total > size && (
            <span className="ord-pager">
              <span>{t('dispatch.list.showing', { from: from.toLocaleString('en-US'), to: to.toLocaleString('en-US'), total: total.toLocaleString('en-US'), defaultValue: 'Showing {{from}} to {{to}} of {{total}}' })}</span>
              <button type="button" onClick={() => setF({ page: page - 1 }, true)} disabled={page <= 1} aria-label={t('dispatch.list.previous', 'Previous')}>
                {isRTL ? <NavArrowRight width={15} height={15} /> : <NavArrowLeft width={15} height={15} />}
              </button>
              <button type="button" onClick={() => setF({ page: page + 1 }, true)} disabled={to >= total} aria-label={t('dispatch.list.next', 'Next')}>
                {isRTL ? <NavArrowLeft width={15} height={15} /> : <NavArrowRight width={15} height={15} />}
              </button>
              <select value={size} onChange={e => setF({ size: e.target.value })} aria-label={t('dispatch.list.page_size', 'Rows per page')}>
                {SIZES.map(n => <option key={n} value={n}>{t('dispatch.list.per_page', { count: n, defaultValue: '{{count}} per page' })}</option>)}
              </select>
            </span>
          )}
          <button type="button" className="ord-export" onClick={exportCsv} disabled={exporting || !total}>
            <Download width={15} height={15} aria-hidden="true" /> {exporting ? t('orders.actions.exporting', 'Exporting…') : t('ordersPage.export', 'Export CSV')}
          </button>
        </div>
      </div>
      </>)}

      {/* The order on the whole page, view and Edit order (owner, Nov 17 2026: "the edit and show orders should show in
          whole page"); it was a 600px panel at the inline end, as in Dispatch, which keeps its panel */}
      {drawer && (
        <>
          <div className="ord-scrim" onClick={() => setDrawer(null)} />
          <div className="ord-panel is-full" role="dialog" aria-modal="true" aria-label={t('ordersPage.panel', 'Order')}>
            <OrderDetail orderId={drawer.id} embedded wide startEditing={!!drawer.edit} onClose={() => setDrawer(null)} onChanged={reload} />
          </div>
        </>
      )}

      <NewOrderSheet open={!!newOrder} initialMode={newOrder || 'one'} initialClientId={newOrderClient} onClose={() => { setNewOrder(null); setNewOrderClient(''); }}
        onCreated={(made, { assign } = {}) => {
          reload();
          if (!made?.length) return;
          showToast(made.length === 1
            ? t('dispatch.created_one', { number: made[0].order_number, defaultValue: 'Order {{number}} created' })
            : t('dispatch.created_many', { count: made.length, defaultValue: '{{count}} orders created' }));
          if (!assign) return;
          if (made.length === 1) openPicker(made[0]);
          else setSelectedIds(new Set(made.map(o => o.id)));
        }} />
      <UploadOrdersWindow open={uploadOpen} initialTab={uploadTab} onClose={() => setUploadOpen(false)} isAdmin={isAdmin}
        onDone={(made) => {
          reload();
          if (made?.length) {
            setSelectedIds(new Set(made.map(o => o.id)));
            showToast(t('dispatch.uploaded_selected', { count: made.length, defaultValue: '{{count}} new orders selected: assign, print or message them from the bar' }));
          }
        }} />
      <DriverPickerModal open={!!picker} onClose={closePicker} drivers={drivers} order={picker?.order || null}
        day={pickDay} onDayChange={setPickDay} onPick={pickDriver} assigningId={assigningId} busy={assigningId != null} error={pickError} />
      {menuOrder && (
        <RowMenu key={menuOrder.id} anchor={menu.anchor} onClose={closeMenu}
          label={t('ordersPage.menu_of', { number: menuOrder.order_number, defaultValue: 'More for {{number}}' })}>
          {/* The order panel does not take focus: focus is let go here, not handed back to the ... button behind the panel,
              where Enter would open its menu under the panel */}
          <button type="button" role="menuitem" onClick={() => { document.activeElement?.blur?.(); setMenu(null); setDrawer({ id: menuOrder.id }); }}>{t('ordersPage.m_open', 'Open')}</button>
          {/* Edit, for every order, delivered ones too (owner, Nov 22 2026): the panel opens with its edit form open */}
          <button type="button" role="menuitem" onClick={() => { document.activeElement?.blur?.(); setMenu(null); setDrawer({ id: menuOrder.id, edit: true }); }}>
            <EditPencil width={14} height={14} aria-hidden="true" /> {t('orderDetail.edit_order', 'Edit order')}</button>
          <button type="button" role="menuitem" onClick={() => printLabel(menuOrder)}><Printer width={14} height={14} aria-hidden="true" /> {t('ordersPage.m_print', 'Print label')}</button>
          {CLOSABLE.includes(menuOrder.status) && !menuOrder.closed_at && (
            <button type="button" role="menuitem" onClick={() => closeOrders([menuOrder])}><Check width={14} height={14} aria-hidden="true" /> {t('ordersPage.m_close', 'Close order')}</button>
          )}
          {!CLOSED.includes(menuOrder.status) && <button type="button" role="menuitem" className="bad" onClick={() => cancelOrder(menuOrder)}>{t('ordersPage.m_cancel', 'Cancel order')}</button>}
        </RowMenu>
      )}
      {confirmDialog}
      {labelPrintDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
