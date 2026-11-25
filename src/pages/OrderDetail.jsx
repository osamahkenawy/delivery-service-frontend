import { useState, useEffect, useContext, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Package, DeliveryTruck, User, Phone, MapPin,
  Clock, Check, Xmark, Refresh, EditPencil, Hashtag,
  DollarCircle, Weight, Calendar, CreditCard, Box3dPoint,
  ArrowRight, Copy, WarningTriangle, Notes, Prohibition, Printer,
  Plus, NavArrowUp, NavArrowDown, Trash, ScanBarcode, Eye,
  OpenNewWindow, Globe, Building, ChatBubbleEmpty, NavArrowRight, CheckCircle
} from 'iconoir-react';
import { moneyOf } from '../components/dispatch/orderBits';
import ChatThread from '../components/whatsapp/ChatThread';
import { AuthContext } from '../context/AuthContext';
import api from '../lib/api';
import { shareViaWhatsApp, buildOrderMessage } from '../lib/whatsapp';
import MapView from '../components/MapView';
import LocationPicker from '../components/LocationPicker';
import './CRMPages.css';
import './OrderDetail.css';
import '../styles/sheetHead.css';
import FailureReasonModal from '../components/FailureReasonModal';
import WarehousePicker, { useWarehouses, reloadWarehouses } from '../components/warehouses/WarehousePicker';
import OrderStatusConfirm from '../components/OrderStatusConfirm';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import useStatusTransitions, { TERMINAL_STATUSES, orderAtWarehouse } from '../hooks/useStatusTransitions';
import { useTranslation } from 'react-i18next';
import { fmtCurrency } from '../utils/currency';
import { fmtServerDateTime, parseServerDate } from '../lib/dates';
import { getRegions, regionLabelFor, regionDisplayName, getCountryCode, getCountryCenter } from '../lib/regions';
import { companyDay, dayLabel } from '../components/assign/DayField';
import DriverPickerModal, { confirmDriverPick } from '../components/orders/DriverPickerModal';
import { useLabelPrint } from '../components/orders/LabelPrintDialog';
import OrderEditForm from '../components/orders/OrderEditForm';
import AssignmentHistory from '../components/orders/AssignmentHistory';
import OrderExtras from '../components/orders/OrderExtras';
import { payLabel } from '../lib/paymentMethods';
import { HoldBanner, holdErrorText } from '../components/merchants/MerchantCredit';
import { TriesBanner, triesErrorText } from '../components/merchants/DeliveryTries';

/* ── WhatsApp SVG Icon ── */
const WhatsAppIcon = ({ width = 16, height = 16, color = 'currentColor' }) => (
  <svg width={width} height={height} viewBox="0 0 24 24" fill={color}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

/* ── Status metadata ──────────────────────────────────────── */
const STATUS_META = {
  pending:    { label: 'Pending',    bg: '#fef3c7', color: '#d97706', icon: Clock },
  confirmed:  { label: 'Confirmed',  bg: '#dbeafe', color: '#2563eb', icon: Check },
  pickup_assigned: { label: 'Assigned Pickup', bg: '#f3e8ff', color: '#7e22ce', icon: User },
  assigned:   { label: 'Assigned',   bg: '#ede9fe', color: '#7c3aed', icon: User },
  accepted:   { label: 'Accepted',   bg: '#e0e7ff', color: '#1565C0', icon: Check },
  picked_up:  { label: 'Picked Up',  bg: '#fce7f3', color: '#be185d', icon: Package },
  in_transit: { label: 'In Transit', bg: '#e0f2fe', color: '#0369a1', icon: DeliveryTruck },
  delivery_assigned: { label: 'Assigned Delivery', bg: '#e0e7ff', color: '#4338ca', icon: User },
  out_for_delivery: { label: 'Out for Delivery', bg: '#ffedd5', color: '#c2410c', icon: DeliveryTruck },
  delivered:  { label: 'Delivered',  bg: '#dcfce7', color: '#16a34a', icon: Check },
  failed:     { label: 'Failed',     bg: '#fee2e2', color: '#dc2626', icon: Xmark },
  returned:   { label: 'Returned',   bg: '#fff7ed', color: '#ea580c', icon: ArrowLeft },
  cancelled:  { label: 'Cancelled',  bg: '#f1f5f9', color: '#64748b', icon: Prohibition },
};

/* The steps shown for an order: its own pickup driver (Pickup Assigned) or one driver for both
   (Assigned, Accepted); Delivery Assigned when a delivery driver is given after the pickup */
const flowFor = (order) => {
  const split = order?.status === 'pickup_assigned' || Number(order?.pickup_driver_explicit) === 1;
  return ['pending', 'confirmed', ...(split ? ['pickup_assigned'] : ['assigned', 'accepted']), 'picked_up', 'in_transit',
    ...(split || order?.status === 'delivery_assigned' ? ['delivery_assigned'] : []), 'out_for_delivery', 'delivered'];
};

/* Fallback only — the live state machine comes from GET /orders/meta/status-transitions. The team's moves are next
   step only (routes/orders.js VALID_TRANSITIONS, docs/status-next-2026-11/RULES.md); kept the same here. */
const NEXT_STATUSES = {
  pending:    ['confirmed', 'cancelled'],
  confirmed:  ['assigned', 'pickup_assigned', 'picked_up', 'cancelled'],
  assigned:   ['accepted', 'picked_up', 'pickup_assigned', 'cancelled', 'confirmed'],
  accepted:   ['picked_up', 'pickup_assigned', 'cancelled', 'assigned'],
  pickup_assigned: ['picked_up', 'confirmed', 'cancelled'],
  picked_up:  ['in_transit', 'delivery_assigned', 'out_for_delivery', 'failed', 'returned'],
  in_transit: ['delivery_assigned', 'out_for_delivery', 'delivered', 'failed', 'returned'],
  delivery_assigned: ['out_for_delivery', 'failed', 'returned', 'in_transit'],
  out_for_delivery: ['delivered', 'failed', 'returned', 'in_transit'],
  delivered:  [],
  failed:     ['returned', 'confirmed'],
  returned:   [],
  cancelled:  ['pending'],
};
// …and in a warehouse, In Transit goes out before it is delivered
const fallbackNext = (order) => (NEXT_STATUSES[order?.status] || [])
  .filter(s => !(s === 'delivered' && order?.status === 'in_transit' && orderAtWarehouse(order)));

const PKG_STATUS = {
  created:          { label: 'Created',          bg: '#f1f5f9', color: '#64748b' },
  warehouse_in:     { label: 'Warehouse In',     bg: '#fef3c7', color: '#d97706' },
  assigned:         { label: 'Assigned',         bg: '#ede9fe', color: '#7c3aed' },
  picked_up:        { label: 'Picked Up',        bg: '#fce7f3', color: '#be185d' },
  in_transit:       { label: 'In Transit',       bg: '#e0f2fe', color: '#0369a1' },
  out_for_delivery: { label: 'Out for Delivery', bg: '#dbeafe', color: '#2563eb' },
  delivered:        { label: 'Delivered',         bg: '#dcfce7', color: '#16a34a' },
  failed:           { label: 'Failed',            bg: '#fee2e2', color: '#dc2626' },
  returned:         { label: 'Returned',          bg: '#fff7ed', color: '#ea580c' },
  cancelled:        { label: 'Cancelled',         bg: '#f1f5f9', color: '#94a3b8' },
};

const PKG_NEXT = {
  created: ['warehouse_in','cancelled'],
  warehouse_in: ['assigned','cancelled'],
  assigned: ['picked_up','cancelled'],
  picked_up: ['in_transit'],
  in_transit: ['out_for_delivery','failed','returned'],
  out_for_delivery: ['delivered','failed','returned'],
  delivered: [], failed: ['returned'], returned: [], cancelled: [],
};

// EMIRATES removed — now using getRegions(tenant.country) from lib/regions.js

/* ── Helpers ────────────────────────────────────────────────── */
/* Server timestamps are UTC: shown in the company's time zone */
const fmtDatetime = d => (d && fmtServerDateTime(d, 'en-AE')) || '—';
/* scheduled_at is the wall-clock time typed in the wizard, shown as is */
const fmtWallDatetime = d => d ? new Date(String(d).replace(' ', 'T')).toLocaleString('en-AE', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '—';

const fmtType = t => t ? t.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '—';
const timeSince = d => {
  if (!d) return '';
  const sec = Math.floor((Date.now() - (parseServerDate(d)?.getTime() ?? Date.now())) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec/60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec/3600)}h ago`;
  return `${Math.floor(sec/86400)}d ago`;
};

/* ── StatusBadge ────────────────────────────────────────────── */
const StatusBadge = ({ status, size = 'md' }) => {
  const { t } = useTranslation();
  const m = STATUS_META[status] || STATUS_META.pending;
  const Icon = m.icon;
  return (
    <span className={`ord-status-badge ${size === 'lg' ? 'lg' : ''}`} style={{ background: m.bg, color: m.color }}>
      <Icon width={size === 'lg' ? 14 : 12} height={size === 'lg' ? 14 : 12} /> {t(`orderDetail.status.${status}`)}
    </span>
  );
};

/* ── StatusProgress ─────────────────────────────────────────── */
const StatusProgress = ({ order }) => {
  const { t } = useTranslation();
  const status = order?.status;
  const flow = flowFor(order);
  const isTerminal = ['failed','returned','cancelled'].includes(status);
  const currentIdx = isTerminal ? -1 : flow.indexOf(status);
  const next = !isTerminal && currentIdx >= 0 ? flow[currentIdx + 1] : null;
  return (<>
    {/* A closed order (cancelled, failed, returned): its status on its own line above the steps, so the steps keep their room */}
    {isTerminal && (
      <div className="od-terminal-badge" style={{ background: STATUS_META[status]?.bg, color: STATUS_META[status]?.color }}>
        {t(`orderDetail.status.${status}`)}
      </div>
    )}
    <div className="od-progress-wrap">
      {flow.map((s, i) => {
        const m = STATUS_META[s];
        const Icon = m.icon;
        const done = !isTerminal && i < currentIdx;
        const active = s === status;
        return (
          <div key={s} className={`od-progress-step ${done ? 'done' : ''} ${active ? 'active' : ''}`}>
            <div className="od-progress-dot"><Icon width={12} height={12} /></div>
            {i < flow.length - 1 && <div className={`od-progress-line ${done ? 'done' : ''}`} />}
            <span className="od-progress-label">{t(`orderDetail.status.${s}`)}</span>
          </div>
        );
      })}
    </div>
    {/* Narrow panels (phones): the step labels can't fit side by side, so the dots stay and this one line says where it is */}
    {!isTerminal && currentIdx >= 0 && (
      <div className="od-progress-now">
        <b>{t(`orderDetail.status.${status}`)}</b>
        <span>{t('orderDetail.progress_step', { n: currentIdx + 1, total: flow.length, defaultValue: 'Step {{n}} of {{total}}' })}</span>
        {next && <span>{t('orderDetail.progress_next', { status: t(`orderDetail.status.${next}`), defaultValue: 'Next: {{status}}' })}</span>}
      </div>
    )}
  </>);
};

/* ── QuickStat ──────────────────────────────────────────────── */
const QuickStat = ({ icon: Icon, label, value, color, bg }) => (
  <div className="od-quick-stat" style={{ '--qs-color': color, '--qs-bg': bg }}>
    <div className="od-quick-stat-icon"><Icon width={18} height={18} /></div>
    <div className="od-quick-stat-body">
      <span className="od-quick-stat-value">{value}</span>
      <span className="od-quick-stat-label">{label}</span>
    </div>
  </div>
);

/* ── InfoRow ────────────────────────────────────────────────── */
const InfoRow = ({ icon: Icon, label, value, mono, accent }) => (
  <div className="od-info-row">
    <Icon width={15} height={15} className="od-info-icon" style={accent ? { color: accent } : undefined} />
    <span className="od-info-label">{label}</span>
    <span className={`od-info-value${mono ? ' mono' : ''}`}>{value || '—'}</span>
  </div>
);

/* ══════════════════════════════════════════════════════════════
   Main Component
   ══════════════════════════════════════════════════════════════ */
/* Also the Dispatch order panel (release 1.2): <OrderDetail orderId={…} embedded onClose onChanged />. Every
   action of the full page works in the panel; onChanged tells Dispatch to reload after a change.
   `wide` (Orders page, Nov 17 2026, owner: "the edit and show orders should show in whole page"): the panel's toolbar
   and close button, laid out on the whole screen with the page's columns (od-wide in OrderDetail.css). */
export default function OrderDetail({ orderId = null, embedded = false, wide = false, onClose, onChanged, initialTab = null, startEditing = false } = {}) {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const id = orderId != null ? String(orderId) : params.id;
  const navigate = useNavigate();
  const { user, tenant } = useContext(AuthContext);
  const { openLabelPrint, labelPrintDialog } = useLabelPrint();

  const cur = tenant?.currency || 'AED';
  const fmtAED = (v) => fmtCurrency(v, cur);

  const [order, setOrder] = useState(null);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusNote, setStatusNote] = useState('');
  const [newStatus, setNewStatus] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  // The shared driver picker, open for the delivery driver (showReassign) or the order's own pickup driver
  const [showReassign, setShowReassign] = useState(false);
  const [reassigning, setReassigning] = useState(false);
  const [showPickupPick, setShowPickupPick] = useState(false);
  const [pickingId, setPickingId] = useState(null);              // the driver being assigned
  const [zoneRule, setZoneRule] = useState(null);                // the company's zone rule (in-zone drivers first)
  // The day of the delivery / pickup the driver is given for (run sheets): the order's own when later, else today
  const [deliveryDay, setDeliveryDay] = useState(() => companyDay(0));
  const [pickupDay, setPickupDay] = useState(() => companyDay(0));
  const [pickupSaving, setPickupSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState(initialTab || 'overview'); // 'chat' when opened from Dispatch › Chats (release A)
  const [editing, setEditing] = useState(false);
  const [assignCount, setAssignCount] = useState(null);
  const loadedRef = useRef(false);
  const changed = () => { try { onChanged?.(); } catch { /* the panel's host only */ } };

  /* ── Multi-stop state ── */
  const [stops, setStops] = useState([]);
  const [stopsLoading, setStopsLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingStop, setEditingStop] = useState(null);
  const [stopSaving, setStopSaving] = useState(false);
  const emptyStop = { address:'', contact_name:'', contact_phone:'', stop_type:'delivery', cod_amount:'0', special_instructions:'', lat:'', lng:'' };
  const [newStop, setNewStop] = useState({...emptyStop});

  /* ── Packages state ── */
  const [packages, setPackages] = useState([]);
  const [pkgSummary, setPkgSummary] = useState({ total: 0, delivered: 0, failed: 0, in_progress: 0 });
  const [pkgLoading, setPkgLoading] = useState(false);
  const [showAddPkg, setShowAddPkg] = useState(false);
  const [pkgSaving, setPkgSaving] = useState(false);
  const [pkgError, setPkgError] = useState('');
  const [expandedPkg, setExpandedPkg] = useState(null);
  const [pkgScanLogs, setPkgScanLogs] = useState({});
  const emptyPkg = { recipient_name:'', recipient_phone:'', recipient_address:'', recipient_area:'', recipient_emirate:'', recipient_lat:'', recipient_lng:'', zone_id:'', weight_kg:'', cod_amount:'0', description:'', special_instructions:'', _expanded: false };
  const [newPkgRows, setNewPkgRows] = useState([{...emptyPkg}]);
  // A new box starts as the order's own drop off (owner, Nov 24 2026: "the data should fetch automatically"): the
  // customer, phone, address, area, region, zone and pin are filled in, so only the weight is typed. Any of it can still
  // change for a box going to someone else. Its cash starts at 0: the order's cash is collected once, on its first box,
  // and the server puts a box for the same customer and address in that box's drop off (routes/packages.js).
  const pkgFromOrder = () => (!order ? { ...emptyPkg } : {
    ...emptyPkg,
    recipient_name: order.recipient_name || '', recipient_phone: order.recipient_phone || '',
    recipient_address: order.recipient_address || '', recipient_area: order.recipient_area || '',
    recipient_emirate: order.recipient_emirate || '',
    recipient_lat: order.recipient_lat != null ? String(order.recipient_lat) : '', recipient_lng: order.recipient_lng != null ? String(order.recipient_lng) : '',
    zone_id: order.zone_id ? String(order.zone_id) : '',
    _loc: order.recipient_lat != null && order.recipient_lng != null ? 'order' : '',
  });
  const pkgReady = (r) => !!(String(r.recipient_name || '').trim() && String(r.recipient_phone || '').trim() && String(r.recipient_address || '').trim());
  const [zones, setZones] = useState([]);
  const autoStopsTriggered = useRef(false);
  const [failModal, setFailModal] = useState({ open: false, onConfirm: null, title: '', subtitle: '' });
  // In Transit at one of the company's warehouses (asked once it has one)
  const warehouses = useWarehouses();
  const hasWarehouses = (warehouses || []).length > 0;
  const [whPick, setWhPick] = useState(false);
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const { nextFor, isFinal } = useStatusTransitions();
  const [statusError, setStatusError] = useState('');
  const [statusConfirm, setStatusConfirm] = useState(null); // terminal status awaiting confirmation
  const [reassignError, setReassignError] = useState('');

  useEffect(() => { loadedRef.current = false; setEditing(false); setActiveTab(initialTab || 'overview'); setAssignCount(null); fetchOrder(); fetchDrivers(); fetchStops(); fetchPackages(); fetchZones(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The same order opened again from Dispatch › Chats: its Chat tab
  useEffect(() => { if (initialTab) setActiveTab(initialTab); }, [initialTab]);
  // Opened from the Orders list's ⋯ › Edit order (owner, Nov 22 2026: "modify the order even after delivered"): the edit
  // form opens as soon as this order is loaded, delivered or not (a delivered order's money follows lib/delivered-edit.js)
  const editAsked = useRef(false);
  useEffect(() => { editAsked.current = !!startEditing; }, [id, startEditing]);
  useEffect(() => {
    if (!editAsked.current || !order || String(order.id) !== String(id)) return;
    editAsked.current = false;
    setEditing(true);
    setTimeout(() => document.getElementById('od-edit-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }, [order, id]);

  // Re-check stops auto-generation when packages load and stops are empty
  useEffect(() => {
    if (packages.length > 0 && stops.length === 0 && !autoStopsTriggered.current) {
      fetchStops();
    }
  }, [packages]);

  const fetchZones = async () => { try { const r = await api.get('/zones'); if (r.success) setZones(r.data || []); } catch {} };
  const fetchOrder = async () => {
    // Only the first load shows the skeleton; refreshes after an action keep the panel on screen
    if (!loadedRef.current) setLoading(true);
    try { const r = await api.get(`/orders/${id}`); if (r.success) { setOrder(r.data); loadedRef.current = true; } }
    catch { showToast(t('common.load_error'), 'error'); }
    setLoading(false);
  };

  // Closed after Delivered (Velora, Nov 19 2026): POST /orders/close for this order
  const [closingOrder, setClosingOrder] = useState(false);
  const closeThisOrder = async () => {
    setClosingOrder(true);
    const r = await api.post('/orders/close', { ids: [order.id] }).catch(() => null);
    if (r?.success && r.data?.closed?.length) {
      showToast(r.data.invoiced?.length
        ? t('orderDetail.closed.toast_invoiced', { number: r.data.invoiced[0].invoice_number || '', defaultValue: 'Order closed · invoice {{number}} made' })
        : t('orderDetail.closed.toast', 'Order closed'));
      await fetchOrder(); changed();
    } else showToast(r?.message || t('orderDetail.closed.failed', 'Couldn’t close the order. Try again.'), 'error');
    setClosingOrder(false);
  };
  const fetchDrivers = async () => { const r = await api.get('/drivers?limit=500'); if (r.success) setDrivers((r.data || []).filter(d => d.is_active)); };
  useEffect(() => { api.get('/dispatch/zone-rule').then(r => { if (r?.success) setZoneRule(r.data); }).catch(() => {}); }, []);

  const fetchPackages = async () => {
    setPkgLoading(true);
    try { const r = await api.get(`/packages/order/${id}`); if (r.success) { setPackages(r.data?.packages || []); setPkgSummary(r.data?.summary || { total:0, delivered:0, failed:0, in_progress:0 }); } } catch {}
    setPkgLoading(false);
  };

  const handleAddPackages = async () => {
    const valid = newPkgRows.filter(pkgReady).map(({ _expanded, _loc, ...rest }) => rest);
    if (!valid.length) { setPkgError(t('orders.packages.error_required')); return; }
    setPkgSaving(true); setPkgError('');
    try {
      const r = await api.post('/packages', { order_id: Number(id), packages: valid });
      if (r.success) {
        setShowAddPkg(false); setNewPkgRows([pkgFromOrder()]); fetchPackages(); fetchOrder(); changed();
        showToast(t('orderDetail.toast.packages_added', '{{count}} package(s) added', { count: valid.length }));
      } else setPkgError(r.message || t('orderDetail.toast.packages_add_failed', 'Could not add the packages. Please try again.'));
    } catch { setPkgError(t('orders.toast.network_error')); }
    setPkgSaving(false);
  };

  const handlePkgStatus = async (pkgId, status, extra = {}) => {
    try {
      const r = await api.patch(`/packages/${pkgId}/status`, { status, ...extra });
      if (r.success) { fetchPackages(); fetchOrder(); changed(); showToast(t('orderDetail.toast.package_status', 'Package marked as {{status}}', { status: PKG_STATUS[status]?.label || status })); }
      else showToast(r.message || t('orderDetail.toast.package_status_failed', 'Could not update the package status'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
  };
  const handleDeletePkg = async (pkgId) => {
    if (!(await confirm({ message: t('orderDetail.confirm_delete_package', 'Delete this package? This cannot be undone.'), confirmLabel: t('common.delete', 'Delete'), tone: 'danger' }))) return;
    try {
      const r = await api.delete(`/packages/${pkgId}`);
      if (r.success) { fetchPackages(); fetchOrder(); changed(); showToast(t('orderDetail.toast.package_deleted', 'Package deleted')); }
      else showToast(r.message || t('orderDetail.toast.package_delete_failed', 'Could not delete the package'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
  };
  const fetchPkgScanLogs = async (pkgId) => { try { const r = await api.get(`/packages/${pkgId}`); if (r.success) setPkgScanLogs(prev => ({ ...prev, [pkgId]: r.data?.scan_logs || [] })); } catch {} };

  // Labels: the format window first (owner Nov 13 2026), for one package or the whole order (a label per package)
  const printPkgLabel = (pkgId) => openLabelPrint([pkgId], { endpoint: '/packages/labels', labelCount: 1 });
  const printSingleLabel = () => openLabelPrint([Number(id) || id], { labelCount: (Array.isArray(packages) && packages.length) || 1 });

  const handleAutoStops = async () => {
    try {
      const r = await api.post(`/packages/order/${id}/auto-stops`);
      if (r.success) { fetchStops(true); showToast(t('orderDetail.toast.stops_generated', 'Stops generated from packages')); }
      else showToast(r.message || t('orderDetail.toast.stops_generate_failed', 'Could not generate stops'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
  };

  /* ── Multi-stop API calls ── */
  const fetchStops = async (skipAutoGen) => {
    setStopsLoading(true);
    try {
      const r = await api.get(`/multi-stop/orders/${id}/stops`);
      const fetchedStops = r.success ? (r.data?.stops || []) : [];
      setStops(fetchedStops);
      // Auto-generate stops from packages if stops are empty and packages exist
      if (!skipAutoGen && !autoStopsTriggered.current && fetchedStops.length === 0 && packages.length > 0) {
        autoStopsTriggered.current = true;
        try {
          const ar = await api.post(`/packages/order/${id}/auto-stops`);
          if (ar.success) {
            const r2 = await api.get(`/multi-stop/orders/${id}/stops`);
            if (r2.success) setStops(r2.data?.stops || []);
          }
        } catch {}
      }
    } catch {}
    setStopsLoading(false);
  };
  const handleAddStop = async () => {
    if (!newStop.address) { showToast(t('orderDetail.toast.stop_address_required', 'Pick an address for the stop first'), 'error'); return; }
    setStopSaving(true);
    try {
      const r = await api.post(`/multi-stop/orders/${id}/stops`, { stops: [{ ...newStop, cod_amount: parseFloat(newStop.cod_amount) || 0, lat: newStop.lat || null, lng: newStop.lng || null }] });
      if (r.success) { setNewStop({...emptyStop}); setShowAddForm(false); fetchStops(); showToast(t('orderDetail.toast.stop_added', 'Stop added')); }
      else showToast(r.message || t('orderDetail.toast.stop_add_failed', 'Could not add the stop'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
    setStopSaving(false);
  };
  const handleEditStop = async (stopId) => {
    const s = editingStop; if (!s) return;
    setStopSaving(true);
    try {
      const r = await api.put(`/multi-stop/orders/${id}/stops/${stopId}`, { address:s.address, contact_name:s.contact_name, contact_phone:s.contact_phone, stop_type:s.stop_type, cod_amount:parseFloat(s.cod_amount)||0, special_instructions:s.special_instructions, lat:s.lat||null, lng:s.lng||null });
      if (r.success) { setEditingStop(null); fetchStops(); showToast(t('orderDetail.toast.stop_updated', 'Stop updated')); }
      else showToast(r.message || t('orderDetail.toast.stop_update_failed', 'Could not update the stop'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
    setStopSaving(false);
  };
  const handleDeleteStop = async (stopId) => {
    if (!(await confirm({ message: t('orderDetail.confirm_delete_stop', 'Delete this stop? This cannot be undone.'), confirmLabel: t('common.delete', 'Delete'), tone: 'danger' }))) return;
    try {
      const r = await api.delete(`/multi-stop/orders/${id}/stops/${stopId}`);
      if (r.success) showToast(t('orderDetail.toast.stop_deleted', 'Stop deleted'));
      else showToast(r.message || t('orderDetail.toast.stop_delete_failed', 'Could not delete the stop'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
    fetchStops();
  };
  const handleStopStatus = async (stopId, status, extra = {}) => {
    try {
      const r = await api.patch(`/multi-stop/orders/${id}/stops/${stopId}/status`, { status, ...extra });
      if (r.success) showToast(t('orderDetail.toast.stop_status', 'Stop marked as {{status}}', { status: ({ arrived: t('orderDetail.arrived'), completed: t('common.completed'), failed: t('common.failed') })[status] || status }));
      else showToast(r.message || t('orderDetail.toast.stop_status_failed', 'Could not update the stop'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
    fetchStops();
  };
  const handleReorderStop = async (stopId, direction) => {
    try {
      const r = await api.patch(`/multi-stop/orders/${id}/stops/${stopId}/reorder`, { direction });
      if (r.success) showToast(t('orderDetail.toast.stop_moved', 'Stop order updated'));
      else showToast(r.message || t('orderDetail.toast.stop_move_failed', 'Could not move the stop'), 'error');
    } catch { showToast(t('orders.toast.network_error'), 'error'); }
    fetchStops();
  };
  const updateStopField = (field, value) => { if (editingStop) setEditingStop(prev => ({ ...prev, [field]: value })); else setNewStop(prev => ({ ...prev, [field]: value })); };

  /* Apply a status change. Rejections (400 INVALID_TRANSITION etc.) are explained, never silently dropped. */
  const applyStatus = async (status, note, extra = {}) => {
    setSavingStatus(true); setStatusError('');
    try {
      const r = await api.patch(`/orders/${id}/status`, { status, note, ...extra });
      if (r.success) {
        setNewStatus(''); setStatusNote(''); fetchOrder(); changed();
        showToast(t('orders.toast.status_updated', { status: t(`orderDetail.status.${status}`) }));
        return true;
      }
      // Build known rejections from the machine-readable fields so the whole message is translated
      let msg = r.message || t('orders.toast.status_failed');
      if (r.code === 'INVALID_TRANSITION' && r.next) {
        // Next step only: the step to take first ("Next step is Out for Delivery")
        msg = t('orders.transition.next_is', 'Next step is {{status}}', { status: t(`orderDetail.status.${r.next}`) });
      } else if (r.code === 'INVALID_TRANSITION' && r.from && r.to) {
        msg = t('orders.transition.cannot', 'Cannot change status from {{from}} to {{to}}', { from: t(`orderDetail.status.${r.from}`), to: t(`orderDetail.status.${r.to}`) });
      } else if (r.code === 'SAME_STATUS' && r.from) {
        msg = t('orders.bulk.skip_same', 'It is {{from}} already', { from: t(`orderDetail.status.${r.from}`) });
      } else if (r.code === 'ORDER_CHANGED') {
        msg = t('orders.bulk.skip_changed', 'The order changed meanwhile. Reload and try again.');
      } else if (r.code === 'DRIVER_REQUIRED') {
        msg = t('orders.transition.need_driver', 'Assign a driver first');
      } else if (r.code === 'PICKUP_DRIVER_REQUIRED') {
        msg = t('orders.transition.need_pickup_driver', 'Assign a pickup driver first');
      } else if (r.code === 'NOT_READY') {
        msg = t('orders.transition.not_ready', 'This step is not available yet. Try again in a minute.');
      } else if (r.code === 'WAREHOUSE_REQUIRED') {
        msg = t('warehouses.required', 'Choose the warehouse the order is in');
      } else if (r.code === 'WAREHOUSE_NOT_FOUND') {
        msg = t('warehouses.not_found', 'That warehouse is no longer available. Choose another one.');
      }
      if (r.code === 'INVALID_TRANSITION' && !r.next && Array.isArray(r.allowed)) {
        msg += ' \u2014 ' + (r.allowed.length
          ? t('orders.transition.allowed_next', 'Allowed next: {{list}}', { list: r.allowed.map(x => t(`orderDetail.status.${x}`)).join(', ') })
          : t('orders.transition.final_status', 'This order is in a final status.'));
      }
      if (r.code === 'TRIES_USED_UP') { msg = triesErrorText(t, r); fetchOrder(); } // release 1.8d-c: it goes back to the merchant
      setStatusError(msg); showToast(msg, 'error');
      if (['INVALID_TRANSITION', 'ORDER_CHANGED', 'SAME_STATUS'].includes(r.code)) { setNewStatus(''); fetchOrder(); } // our copy was stale — resync
      else if (r.code === 'DRIVER_REQUIRED') { setNewStatus(''); openReassign(); }
      else if (r.code === 'PICKUP_DRIVER_REQUIRED') { setNewStatus(''); openPickupPick(); }
      else if (r.code === 'WAREHOUSE_REQUIRED' || r.code === 'WAREHOUSE_NOT_FOUND') { reloadWarehouses(); setWhPick(true); }
    } catch {
      setStatusError(t('orders.toast.status_network_error')); showToast(t('orders.toast.status_network_error'), 'error');
    } finally { setSavingStatus(false); }
    return false;
  };
  const handleStatusUpdate = async (to = newStatus) => {
    if (!to) return;
    setStatusError('');
    // Pickup Assigned / Delivery Assigned come with a driver and the day: they open its chooser in the driver card
    if (to === 'pickup_assigned' || to === 'delivery_assigned') {
      setNewStatus(''); setActiveTab('overview');
      if (to === 'pickup_assigned') openPickupPick(); else openReassign();
      showToast(t('orders.transition.pick_driver_day', 'Choose the driver and the day'), 'warning');
      setTimeout(() => document.getElementById('od-driver-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      return;
    }
    if (to === 'assigned' && !order?.driver_id) {
      setActiveTab('overview'); openAssignForStatus();
      setTimeout(() => document.getElementById('od-driver-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      return;
    }
    if (to === 'failed') {
      setFailModal({ open: true, title: t('orders.status_confirm.title', 'Mark order as {{status}}?', { status: t('orderDetail.status.failed') }), subtitle: order?.order_number,
        onConfirm: (reason) => { if (reason) applyStatus('failed', [reason, statusNote].filter(Boolean).join(' \u2014 ')); } });
      return;
    }
    if (TERMINAL_STATUSES.includes(to)) { setStatusConfirm(to); return; }
    if (to === 'in_transit' && hasWarehouses) { setWhPick(true); return; }
    await applyStatus(to, statusNote);
  };
  /* "Assigned" needs a driver — open the assign panel instead of letting the API reject it */
  const openAssignForStatus = () => {
    setNewStatus(''); openReassign();
    showToast(t('orders.transition.need_driver', 'Assign a driver first'), 'warning');
  };
  // The choosers start on the order's own day when it is later than today, else today
  const laterDay = (v) => { const d = String(v || '').slice(0, 10); const today = companyDay(0); return d && d > today ? d : today; };
  const openReassign = () => { setDeliveryDay(laterDay(order?.delivery_date)); setReassignError(''); setShowReassign(true); };
  const openPickupPick = () => { setPickupDay(laterDay(order?.pickup_date)); setReassignError(''); setShowPickupPick(true); };
  const closePicker = () => { setShowReassign(false); setShowPickupPick(false); setReassignError(''); };
  const dayError = (r) => (r?.code === 'BAD_DATE' ? t('assignDay.bad_date', 'Choose a day within a year from today') : null);
  // The delivery driver picked in the picker (the same assign Dispatch uses)
  const handleReassign = async (driverId) => {
    const driver = drivers.find(d => String(d.id) === String(driverId));
    if (!driver || !(await confirmDriverPick(driver, t, confirm))) return;
    setReassigning(true); setPickingId(driver.id); setReassignError('');
    try {
      const r = await api.post('/dispatch/assign', { order_id: Number(id), driver_id: Number(driver.id), delivery_date: deliveryDay });
      if (r.success) {
        setShowReassign(false); fetchOrder(); fetchDrivers(); changed();
        showToast(`${t('orders.toast.driver_assigned', { name: driver?.full_name || '' })} · ${dayLabel(deliveryDay, t, i18n.language)}`);
      } else {
        const msg = dayError(r) || holdErrorText(t, r) || r.message || t('orders.toast.assign_failed');
        setReassignError(msg); showToast(msg, 'error');
      }
    } catch { setReassignError(t('orders.toast.network_error')); showToast(t('orders.toast.network_error'), 'error'); }
    setReassigning(false); setPickingId(null);
  };
  // The order's own pickup driver (null = none: the delivery driver collects it)
  const handlePickupDriver = async (value) => {
    const driver = value ? drivers.find(d => String(d.id) === String(value)) : null;
    if (driver && !(await confirmDriverPick(driver, t, confirm))) return;
    setPickupSaving(true); setPickingId(value || null); setReassignError('');
    try {
      const r = await api.post(`/pickup/${id}/assign-driver`, { driver_id: value ? Number(value) : null, ...(value ? { pickup_date: pickupDay } : {}) });
      if (r.success) {
        setShowPickupPick(false); fetchOrder(); changed();
        const name = drivers.find(d => String(d.id) === String(value))?.full_name || '';
        showToast(value
          ? `${t('orders.toast.pickup_driver_assigned', '{{name}} collects this order', { name })} · ${dayLabel(pickupDay, t, i18n.language)}`
          : t('orders.toast.pickup_driver_cleared', 'The delivery driver collects this order'));
      } else {
        const msg = dayError(r) || holdErrorText(t, r) || r.message || t('orders.toast.assign_failed');
        setReassignError(msg); showToast(msg, 'error');
      }
    } catch { setReassignError(t('orders.toast.network_error')); showToast(t('orders.toast.network_error'), 'error'); }
    setPickupSaving(false); setPickingId(null);
  };
  const copyToken = () => {
    if (!navigator.clipboard) { showToast(t('orders.toast.copy_failed', 'Could not copy \u2014 please copy it manually'), 'error'); return; }
    navigator.clipboard.writeText(order.tracking_token)
      .then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })
      .catch(() => showToast(t('orders.toast.copy_failed', 'Could not copy \u2014 please copy it manually'), 'error'));
  };

  const mapMarkers = useMemo(() => {
    const m = [];
    // Pickup / Sender location
    if (order?.sender_lat && order?.sender_lng) m.push({ lat: parseFloat(order.sender_lat), lng: parseFloat(order.sender_lng), type: 'pickup', label: t('orderDetail.pickup'), popup: order.sender_address || order.sender_name || '' });

    // All stops from order_stops
    if (stops.length > 0) {
      stops.forEach((stop, idx) => {
        if (stop.lat && stop.lng) {
          m.push({ lat: parseFloat(stop.lat), lng: parseFloat(stop.lng), type: 'delivery', label: `${t('orderDetail.delivery_label')} #${idx+1}: ${stop.contact_name || ''}`, popup: stop.address || '' });
        }
      });
    }

    // Also add package recipient locations (unique by lat/lng)
    const addedCoords = new Set(m.map(mk => `${mk.lat},${mk.lng}`));
    packages.forEach((pkg, idx) => {
      const lat = parseFloat(pkg.recipient_lat || pkg.lat);
      const lng = parseFloat(pkg.recipient_lng || pkg.lng);
      if (lat && lng && !addedCoords.has(`${lat},${lng}`)) {
        addedCoords.add(`${lat},${lng}`);
        m.push({ lat, lng, type: 'delivery', label: `${pkg.recipient_name || `Package ${idx+1}`}`, popup: pkg.address || pkg.recipient_address || '' });
      }
    });

    // Fallback: single recipient from order if no stops/packages have coords
    if (m.length <= 1 && order?.recipient_lat && order?.recipient_lng) {
      const key = `${parseFloat(order.recipient_lat)},${parseFloat(order.recipient_lng)}`;
      if (!addedCoords.has(key)) {
        m.push({ lat: parseFloat(order.recipient_lat), lng: parseFloat(order.recipient_lng), type: 'delivery', label: t('orderDetail.delivery_label'), popup: order.recipient_address || '' });
      }
    }

    return m;
  }, [order, stops, packages, t]);

  // Live state machine from the API; the local map is only a fallback when it can't be loaded
  // A failed order that goes back to the merchant gets no "try again" (release 1.8d-c, D138, D139)
  const nextStatuses = ((order && nextFor(order)) || fallbackNext(order))
    .filter(s => !(s === 'confirmed' && order?.status === 'failed' && order?.tries?.state === 'to_return'));
  const totalCOD = useMemo(() => packages.reduce((s, p) => s + (parseFloat(p.cod_amount) || 0), 0), [packages]);
  // The order's cash to collect (Add Packages says it is collected once, so a new box keeps 0)
  const orderCash = order?.payment_method === 'cod' ? (parseFloat(order.cod_amount) || 0) : 0;
  const totalWeight = useMemo(() => packages.reduce((s, p) => s + (parseFloat(p.weight_kg) || 0), 0), [packages]);
  // WhatsApp from the order panel (Nov 12 2026, docs/order-sheet-packages-2026-11 F1), in the company currency (orders carry
  // none). The customer and the driver only see the cash at the door: the fee is the merchant's bill, and a person's
  // receiver paid fee is already inside that cash. The sender (the merchant billed) keeps the fee line.
  const waMessage = (to) => buildOrderMessage(order, t, window.location.origin, { showFee: to === 'sender', currency: cur });

  // The money summary (owner, Nov 15 2026), by the Dispatch card's rule (components/dispatch/orderBits.js moneyOf): the cash
  // to collect, the fee after its discount, the VAT and the total (a customer paid fee is inside the cash, never added twice)
  // COD and fee as plain numbers, the total with the currency (as on the card), so the three fit side by side in the panel
  const num2 = (v) => (parseFloat(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = order ? moneyOf(order) : { cash: 0, fee: 0, vat: 0, total: 0 };
  const payWord = order ? t(`orderDetail.payment_labels.${order.payment_method || 'prepaid'}`, { defaultValue: fmtType(order.payment_method || 'prepaid') }) : '';
  // Open orders can be given (or moved to) a delivery driver here; a collected one moves to Delivery Assigned
  const canAssignDriver = !!order && ['pending','confirmed','pickup_assigned','assigned','picked_up','in_transit','delivery_assigned'].includes(order.status);
  const feeUnpriced = !!order && !(parseFloat(order.delivery_fee) > 0) && order.order_type !== 'return';
  const heroFrom = order ? (order.client_company || order.client_name || order.sender_name || '') : '';
  const heroTo = order ? (order.recipient_area || order.zone_name || order.recipient_emirate || '') : '';
  // One quiet line under the money with only what this order has: who pays the fee (a merchant's order), packages, weight, stops
  const facts = [];
  if (order && order.client_id && order.sender_type !== 'person' && order.order_type !== 'return') {
    facts.push({ key: 'payer', icon: User, title: t('orderDetail.delivery_fee', 'Delivery fee'),
      text: order.fee_payer === 'receiver' ? t('feePayer.customer', 'The customer, at the door') : t('feePayer.merchant', 'The merchant, from their cash') });
  }
  if (pkgSummary.total > 0) facts.push({ key: 'pkg', icon: Package, title: t('orderDetail.tab_packages', 'Packages'), text: `${t('orderDetail.tab_packages', 'Packages')} ${pkgSummary.delivered}/${pkgSummary.total}` });
  if (parseFloat(order?.weight_kg) > 0) facts.push({ key: 'kg', icon: Weight, title: t('orderDetail.weight', 'Weight'), text: `${parseFloat(order.weight_kg)} kg` });
  if (stops.length > 0) facts.push({ key: 'stops', icon: MapPin, title: t('orderDetail.tab_stops', 'Stops'), text: `${t('orderDetail.tab_stops', 'Stops')} ${stops.filter(s => s.status === 'completed').length}/${stops.length}` });

  const panelClass = `od-embedded${wide ? ' od-wide' : ''}`;
  /* ══ LOADING ══ */
  if (loading) return (
    <div className={embedded ? panelClass : 'page-container'}>
      <div className="od-loading">
        <div className="skeleton-pulse" style={{ height: 40, width: 200, borderRadius: 8 }} />
        <div className="skeleton-pulse" style={{ height: 300, borderRadius: 12, marginTop: 20 }} />
      </div>
    </div>
  );

  if (!order) return (
    <div className={embedded ? panelClass : 'page-container'}>
      <div className="ord-empty">
        <Package width={48} height={48} />
        <h3>{t("orderDetail.order_not_found")}</h3>
        {embedded
          ? <button className="module-btn module-btn-primary" onClick={onClose}><Xmark width={15} height={15} /> {t('orderDetail.close', 'Close')}</button>
          : <button className="module-btn module-btn-primary" onClick={() => navigate('/dispatch')}><ArrowLeft width={15} height={15} /> {t('orderDetail.back_to_orders')}</button>}
      </div>
    </div>
  );

  return (
    <div className={embedded ? `od-modern ${panelClass}` : 'page-container od-modern'}>

      {/* ════════════════ TOOLBAR (owner, Nov 15: the panel's top was untidy, WhatsApp fell to a line of its own) ════════════════
          One row that stays at the top while the panel scrolls: Edit order and the actions at the start, close at the end
          (the Driver panel's ×). The back link is for the old full page only. */}
      <div className={`od-hero-top${embedded ? ' od-bar sheet-head' : ''}`}>
          {!embedded && <button className="od-back-btn" onClick={() => navigate('/dispatch')}><ArrowLeft width={16} height={16} /> {t('orderDetail.orders_back')}</button>}
          <div className="od-hero-actions">
            {/* Owner, Nov 12: Edit was a bare pencil among the icons; now it says what it does */}
            <button type="button" className={`od-edit-btn${editing ? ' on' : ''}`} aria-pressed={editing} title={t('orderDetail.edit_order', 'Edit order')}
              onClick={() => { const next = !editing; setEditing(next); if (next) setTimeout(() => document.getElementById('od-edit-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }}>
              <EditPencil width={15} height={15} aria-hidden="true" /> <span>{t('orderDetail.edit_order', 'Edit order')}</span>
            </button>
            <button className="od-icon-action" onClick={fetchOrder} title={t('orderDetail.refresh')} aria-label={t('orderDetail.refresh')}><Refresh width={16} height={16} /></button>
            <button className="od-icon-action" onClick={copyToken} title={t('orderDetail.copy_tracking_link')} aria-label={t('orderDetail.copy_tracking_link')}>
              <Copy width={16} height={16} />
              {copied && <span className="od-copied-toast">{t('orderDetail.copied')}</span>}
            </button>
            <a href={`/track/${order.tracking_token}`} target="_blank" rel="noreferrer" className="od-icon-action" title={t('orders.actions.track_live')} aria-label={t('orders.actions.track_live')}><OpenNewWindow width={16} height={16} /></a>
            <button className="od-icon-action" onClick={printSingleLabel} title={t('orderDetail.print_label', 'Print Label')} aria-label={t('orderDetail.print_label', 'Print Label')}><Printer width={16} height={16} /></button>
            <button className="od-icon-action wa" onClick={() => shareViaWhatsApp(order.recipient_phone, waMessage('customer'))} title={t('orders.actions.whatsapp_recipient')} aria-label={t('orders.actions.whatsapp_recipient')}>
              <WhatsAppIcon width={16} height={16} color="#fff" />
            </button>
          </div>
          {embedded && <button type="button" className="od-bar-x" onClick={onClose} title={t('orderDetail.close', 'Close')} aria-label={t('orderDetail.close', 'Close')}><Xmark width={18} height={18} /></button>}
      </div>

      {/* ════════════════ HERO HEADER ════════════════ */}
      <div className="od-hero">
        <div className="od-hero-identity">
          <div className="od-hero-left">
            <div className="od-hero-number-row">
              <h1 className="od-hero-number" dir="ltr" style={{ unicodeBidi:'isolate' }}>{order.order_number}</h1>
              <StatusBadge status={order.status} size="lg" />
            </div>
            {/* Who sends it and where it goes, as on its Dispatch card */}
            {(heroFrom || heroTo) && (
              <div className="od-hero-route">
                {heroFrom && <span className="od-hero-route-part">{heroFrom}</span>}
                {heroFrom && heroTo && <NavArrowRight className="od-flip" width={14} height={14} aria-hidden="true" />}
                {heroTo && <span className="od-hero-route-part">{heroTo}</span>}
              </div>
            )}
            <div className="od-hero-meta">
              {order.status === 'in_transit' && (order.warehouse_name || hasWarehouses) && (
                <button type="button" className="od-meta-chip" disabled={!hasWarehouses || savingStatus}
                  onClick={() => hasWarehouses && setWhPick(true)}
                  title={hasWarehouses ? (order.warehouse_name ? t('warehouses.move', 'Move to another warehouse') : t('warehouses.choose', 'Choose its warehouse')) : undefined}
                  style={{ cursor: hasWarehouses ? 'pointer' : 'default', border:'1px solid #bae6fd', background:'#f0f9ff', color:'#0369a1', fontWeight:700, display:'inline-flex', alignItems:'center', gap:5, textTransform:'none' }}>
                  <Building width={13} height={13} aria-hidden="true" />
                  {order.warehouse_name
                    ? t('warehouses.in_warehouse_since', 'At {{name}} since {{when}}', { name: order.warehouse_name, when: order.warehouse_at ? fmtServerDateTime(order.warehouse_at, i18n.language) : '' })
                    : t('warehouses.choose', 'Choose its warehouse')}
                </button>
              )}
              {/* A customer return of this delivered order (it still reads Delivered), or the return this order picks up */}
              {order.customer_return && (
                <button type="button" className="od-meta-chip" onClick={() => navigate('/returns')}
                  style={{ cursor:'pointer', border:'1px solid #fed7aa', background:'#fff7ed', color:'#c2410c', fontWeight:700 }}>
                  {order.status === 'returned'
                    ? t('orders.list.sender_return', { status: t(`returns.status_labels.${order.customer_return.status}`), defaultValue: 'Return · {{status}}' })
                    : t('orders.list.customer_return', { status: t(`returns.status_labels.${order.customer_return.status}`), defaultValue: 'Customer return · {{status}}' })}
                  {order.customer_return.refund_amount > 0 && ` · ${t('orderDetail.refunded_amount', { amount: fmtAED(order.customer_return.refund_amount), defaultValue: 'refunded {{amount}}' })}`}
                </button>
              )}
              {order.return_for && (
                <span className="od-meta-chip" style={{ border:'1px solid #ddd6fe', background:'#f5f3ff', color:'#7c3aed', fontWeight:700 }}>
                  {t('orders.list.pickup_for_return', { order: order.return_for.order_number, ret: `RET-${String(order.return_for.id).padStart(4, '0')}`, defaultValue: 'Return pickup for {{order}} ({{ret}})' })}
                </span>
              )}
              <span className="od-meta-chip type">{fmtType(order.order_type)}</span>
              {order.zone_name && <span className="od-meta-chip zone">{order.zone_name}</span>}
              {order.awb_number && <span className="od-meta-chip awb">AWB {order.awb_number}</span>}
              {order.reference_id && <span className="od-meta-chip awb" title={t('orders.sheet.reference', 'Reference number')}><Hashtag width={11} height={11} aria-hidden="true" /> {order.reference_id}</span>}
              <button type="button" className="od-meta-chip token" onClick={copyToken} style={{ cursor:'pointer', border:'none' }}
                title={t('orders.tooltip.copy_tracking_token', 'Copy tracking token')} aria-label={`${t('orders.tooltip.copy_tracking_token', 'Copy tracking token')} ${order.tracking_token}`}><Copy width={11} height={11} /> {order.tracking_token}</button>
            </div>
          </div>
          {/* The old full page only: inside Dispatch these went to the page it is already on */}
          {!embedded && (
            <div className="od-hero-right">
              <button className="od-hero-btn dispatch" onClick={() => navigate('/dispatch')}><DeliveryTruck width={15} height={15} /> {t('orderDetail.dispatch')}</button>
              <button className="od-hero-btn track" onClick={() => navigate(`/tracking/${order.id}`)}><MapPin width={15} height={15} /> {t('orderDetail.all_tracking')}</button>
            </div>
          )}
        </div>

        {/* The money at a glance (owner, Nov 15: it was six coloured tiles, with weight and stops as "—"): the cash to collect
            (or how it is paid), the delivery fee after its discount with the VAT under it, and the order total, the same
            three as the order's Dispatch card. Then one quiet line with only what this order has. */}
        <div className="od-sum">
          <div className="od-sum-cell">
            {money.cash > 0 ? (<>
              <span className="od-sum-label">{t('payouts.col.cod', 'COD')}</span>
              <bdi dir="ltr" className="od-sum-value">{num2(money.cash)}</bdi>
            </>) : (<>
              <span className="od-sum-label">{t('orderDetail.payment', 'Payment')}</span>
              <span className="od-sum-value is-muted">{payWord}</span>
            </>)}
          </div>
          <div className="od-sum-cell">
            <span className="od-sum-label">{t('orderDetail.delivery_fee', 'Delivery fee')}</span>
            {feeUnpriced
              ? <span className="od-sum-value is-warn">{t('dispatch.stats_unpriced', 'Unpriced')}</span>
              : <bdi dir="ltr" className="od-sum-value">{num2(money.fee)}</bdi>}
            {parseFloat(order.discount) > 0 && <span className="od-sum-sub">{t('orderDetail.fin.discount', 'Discount')} <bdi dir="ltr">{num2(order.discount)}</bdi></span>}
            {money.vat > 0 && <span className="od-sum-sub">{t('orderDetail.fin.vat', 'VAT')} <bdi dir="ltr">{num2(money.vat)}</bdi></span>}
          </div>
          <div className="od-sum-cell is-total">
            <span className="od-sum-label">{t('common.total', 'Total')}</span>
            <bdi dir="ltr" className="od-sum-value">{fmtAED(money.total)}</bdi>
          </div>
        </div>
        {facts.length > 0 && (
          <div className="od-facts">
            {facts.map(f => <span key={f.key} className="od-fact" title={f.title}><f.icon width={14} height={14} aria-hidden="true" />{f.text}</span>)}
          </div>
        )}
      </div>

      {/* Waiting for an OK over the merchant's credit limit (release 1.8d-b2, D133 and D134) */}
      <HoldBanner order={order} currency={cur} onToast={showToast} onCancel={() => handleStatusUpdate('cancelled')}
        onDone={() => { fetchOrder(); changed(); }} />
      {/* Tries and days after a failed try (release 1.8d-c, D138 to D140) */}
      <TriesBanner order={order} isAdmin={user?.role === 'admin'} onToast={showToast} onReturn={() => handleStatusUpdate('returned')}
        onDone={() => { fetchOrder(); changed(); }} />

      {/* ════════════════ CLOSED (Velora, Nov 19 2026): a finished order the team closes after checking it; with the
           company's "Finance waits for Closed" on (Settings › Finance rules), its invoice is made then ════════════════ */}
      {['delivered', 'returned'].includes(order.status) && (
        <section className="od-next od-close" aria-labelledby="od-close-title">
          <div className="od-next-head">
            <h2 id="od-close-title">{order.closed_at ? t('orderDetail.closed.done', 'Closed') : t('orderDetail.closed.title', 'Close the order')}</h2>
            {order.closed_at && <span className="od-next-now">{fmtServerDateTime(order.closed_at, i18n.language)}</span>}
          </div>
          {order.closed_at
            ? <p className="od-close-note">{t('orderDetail.closed.locked', 'This order is closed: its delivery and its money were checked.')}</p>
            : (<>
              <div className="od-next-row">
                <button type="button" className="od-next-main" disabled={closingOrder} onClick={closeThisOrder}>
                  <CheckCircle width={16} height={16} aria-hidden="true" /> {closingOrder ? t('orderDetail.saving') : t('orderDetail.closed.button', 'Close order')}
                </button>
              </div>
              <p className="od-close-note">{t('orderDetail.closed.hint', 'Close it once the delivery and its cash are checked. When Finance waits for Closed (Settings › Finance rules), its invoice is made now.')}</p>
            </>)}
        </section>
      )}

      {/* ════════════════ NEXT STEP (owner, Nov 12: the status change was at the bottom of the panel) ════════════════ */}
      {(nextStatuses.length > 0 || statusError) && (() => {
        const flow = flowFor(order);
        const at = flow.indexOf(order.status);
        const STOPS = ['failed', 'returned', 'cancelled'];
        const ahead = nextStatuses.filter(s => STATUS_META[s] && !STOPS.includes(s) && s !== 'accepted' && flow.indexOf(s) > at)
          .sort((a, b) => flow.indexOf(a) - flow.indexOf(b));
        const main = ahead[0] || null;
        const others = nextStatuses.filter(s => STATUS_META[s] && s !== main && !STOPS.includes(s));
        const stops = nextStatuses.filter(s => STATUS_META[s] && STOPS.includes(s));
        const label = (s) => (s === 'confirmed' && ['assigned', 'failed'].includes(order.status)
          ? `${t(`orderDetail.status.${s}`)} (${order.status === 'failed'
              ? t('orders.transition.retry_queue', 'try again: back to {{queue}}', { queue: t('dispatch.col.unassigned', 'Unassigned') })
              : t('orders.transition.unassign_queue', 'remove driver: back to {{queue}}', { queue: t('dispatch.col.unassigned', 'Unassigned') })})`
          : t(`orderDetail.status.${s}`));
        return (
          <section className="od-next" aria-labelledby="od-next-title">
            <div className="od-next-head">
              <h2 id="od-next-title">{t('orderDetail.next.title', 'Next step')}</h2>
              <span className="od-next-now">{t('orderDetail.next.now', 'Now')} <StatusBadge status={order.status} /></span>
            </div>
            {nextStatuses.length > 0 && (
              <div className="od-next-row" role="group" aria-label={t('orderDetail.update_status')}>
                {main && (() => { const M = STATUS_META[main].icon; return (
                  <button type="button" className="od-next-main" disabled={savingStatus} onClick={() => handleStatusUpdate(main)}>
                    <M width={16} height={16} aria-hidden="true" /> {savingStatus ? t('orderDetail.saving') : t('orderDetail.next.mark', { status: t(`orderDetail.status.${main}`), defaultValue: 'Mark as {{status}}' })}
                  </button>
                ); })()}
                {others.map(s => { const M = STATUS_META[s].icon; return (
                  <button key={s} type="button" className="od-next-alt" disabled={savingStatus} onClick={() => handleStatusUpdate(s)}
                    style={{ '--s-color': STATUS_META[s].color }}>
                    <M width={14} height={14} aria-hidden="true" /> {label(s)}
                  </button>
                ); })}
              </div>
            )}
            {(stops.length > 0 || nextStatuses.length > 0) && (
              <div className="od-next-foot">
                {stops.length > 0 && (
                  <div className="od-next-stops" role="group" aria-label={t('orderDetail.next.problem', 'A problem?')}>
                    <span>{t('orderDetail.next.problem', 'A problem?')}</span>
                    {stops.map(s => (
                      <button key={s} type="button" className="od-next-stop" disabled={savingStatus} onClick={() => handleStatusUpdate(s)}
                        style={{ '--s-color': STATUS_META[s].color }}>{t(`orderDetail.status.${s}`)}</button>
                    ))}
                  </div>
                )}
                <input type="text" className="od-next-note" placeholder={t('orderDetail.add_note')} aria-label={t('orderDetail.add_note')}
                  value={statusNote} onChange={e => setStatusNote(e.target.value)} maxLength={500} />
              </div>
            )}
            {statusError && <div className="od-status-error" role="alert"><WarningTriangle width={14} height={14} /> {statusError}</div>}
          </section>
        );
      })()}

      {/* ════════════════ PROGRESS ════════════════ */}
      <div className="od-progress-card">
        <StatusProgress order={order} />
        <div className="od-timestamps">
          {/* The dates are written in English, so they read left to right in Arabic too ("12 Nov 2026, 01:02 PM", not "Nov 2026 … 12") */}
          <span><Clock width={13} height={13} /> {t('orderDetail.created')} <bdi dir="ltr">{fmtDatetime(order.created_at)}</bdi></span>
          {order.scheduled_at && <span><Calendar width={13} height={13} /> {t('orderDetail.scheduled')} <bdi dir="ltr">{fmtWallDatetime(order.scheduled_at)}</bdi></span>}
          {order.picked_up_at && <span><Package width={13} height={13} /> {t('orderDetail.picked_up')} <bdi dir="ltr">{fmtDatetime(order.picked_up_at)}</bdi></span>}
          {order.delivered_at && <span><Check width={13} height={13} /> {t('orderDetail.delivered')} <bdi dir="ltr">{fmtDatetime(order.delivered_at)}</bdi></span>}
        </div>
      </div>

      {/* ════════════════ TABS ════════════════ */}
      {editing && (<div id="od-edit-form">
        <OrderEditForm order={order} zones={zones} currency={cur}
          onCancel={() => setEditing(false)}
          onSaved={() => { setEditing(false); fetchOrder(); changed(); showToast(t('orderDetail.toast.saved', 'Order saved')); }} />
      </div>)}

      <div className="od-tabs">
        {[
          { key:'overview', label:t('orderDetail.tab_details'), icon:Eye },
          // The customer's WhatsApp conversation (release A, Figma W3 479:9137)
          { key:'chat', label:t('orderDetail.tab_chat', 'Chat'), icon:ChatBubbleEmpty },
          { key:'packages', label:t('orderDetail.tab_packages', 'Packages'), icon:Package, badge:pkgSummary.total||null, badgeColor:pkgSummary.delivered>=pkgSummary.total&&pkgSummary.total>0?'#16a34a':pkgSummary.delivered>0?'#d97706':undefined },
          { key:'timeline', label:t('orderDetail.tab_timeline'), icon:Clock, badge:order.status_logs?.length||null },
          { key:'assignments', label:t('orderDetail.tab_assignments', 'Assignment history'), icon:User, badge:assignCount||null },
          { key:'items', label:t('orderDetail.tab_items'), icon:Box3dPoint, badge:order.items?.length||null },
          { key:'stops', label:t('orderDetail.tab_stops', 'Stops'), icon:MapPin, badge:stops.length||null },
        ].map(tab => (
          <button key={tab.key} className={`od-tab ${activeTab===tab.key?'active':''}`} onClick={() => setActiveTab(tab.key)}>
            <tab.icon width={14} height={14} />
            {tab.label}
            {tab.badge && <span className="od-tab-badge" style={tab.badgeColor?{background:tab.badgeColor}:undefined}>{tab.badge}</span>}
          </button>
        ))}
      </div>

      <div className={`od-body${activeTab === 'overview' ? ' is-overview' : ''}`}>

        {/* ════════════════ OVERVIEW ════════════════ */}
        {activeTab === 'overview' && (
          <>
            {/* The driver first: in Dispatch the panel is opened to assign and follow the order */}
            <div className="od-overview-grid">
              <div className="od-card" id="od-driver-card">
                <div className="od-card-header">
                  <div className="od-card-icon driver"><DeliveryTruck width={16} height={16} /></div>
                  <h4>{t('orderDetail.section.driver')}</h4>
                  {/* Open orders: the delivery driver and its day (a collected one moves to Delivery Assigned) */}
                  {canAssignDriver && order.driver_name && (
                    <button className="od-card-action" onClick={() => (showReassign ? setShowReassign(false) : openReassign())}><EditPencil width={12} height={12} /> {order.driver_id ? t('orderDetail.reassign') : t('orderDetail.assign_driver')}</button>
                  )}
                </div>
                <div className="od-card-body">
                  {order.driver_name ? (
                    <>
                      <div className="od-driver-hero">
                        <div className="od-driver-avatar">{order.driver_name.charAt(0).toUpperCase()}</div>
                        <div><div className="od-driver-name">{order.driver_name}</div><div className="od-driver-vehicle">{fmtType(order.vehicle_type)} {order.vehicle_plate && `\u2022 ${order.vehicle_plate}`}</div></div>
                      </div>
                      {order.delivery_date && !TERMINAL_STATUSES.includes(order.status) && (
                        <InfoRow icon={Calendar} label={t('assignDay.delivery', 'Delivery day')} value={dayLabel(order.delivery_date, t, i18n.language)} />
                      )}
                      <InfoRow icon={Phone} label={t('orderDetail.phone')} value={<span className="od-phone-row"><span className="mono" dir="ltr">{order.driver_phone}</span>{order.driver_phone && <button className="wa-share-inline sm" title={t('orderDetail.whatsapp_driver', 'WhatsApp the driver')} aria-label={t('orderDetail.whatsapp_driver', 'WhatsApp the driver')} onClick={() => shareViaWhatsApp(order.driver_phone, waMessage('driver'))}><WhatsAppIcon width={14} height={14} color="#fff" /></button>}</span>} />
                    </>
                  ) : (
                    // No driver yet: the way to give one is a real button here, not a small link in the corner (owner, Nov 15 2026)
                    <div className="od-no-driver-box"><DeliveryTruck width={24} height={24} /><span>{t("orderDetail.no_driver")}</span>
                      {canAssignDriver && <button type="button" className="od-assign-cta" onClick={() => (showReassign ? setShowReassign(false) : openReassign())}><User width={15} height={15} aria-hidden="true" /> {t('orderDetail.assign_driver')}</button>}
                    </div>
                  )}
                  {/* Pickup: the order's own pickup driver (Dispatch › Pickups), else the delivery driver */}
                  {(() => {
                    const own = Number(order.pickup_driver_explicit) === 1 && order.pickup_driver_name;
                    const done = order.pickup_status === 'picked_up';
                    const open = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted'].includes(order.status) && !done;
                    const canChoose = open && Number(order.is_multi_stop) !== 1;
                    if (!own && !done && !canChoose) return null;
                    return (
                      <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #f1f5f9' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <Package width={14} height={14} color="#b45309" />
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: '#1e293b', flex: 1, minWidth: 0 }}>
                            {done
                              ? (order.pickup_driver_name
                                  ? t('orders.drawer.picked_up_by', 'Picked up by {{name}}', { name: order.pickup_driver_name })
                                  : t('orders.drawer.pickup_done', 'Picked up'))
                              : own
                                ? t('orderDetail.awaiting_pickup_by', 'Awaiting pickup by {{name}}', { name: order.pickup_driver_name })
                                : t('orders.drawer.collected_by_delivery', 'The delivery driver collects it')}
                            {!done && own && order.pickup_date && <span style={{ color: '#64748b' }}> · {dayLabel(order.pickup_date, t, i18n.language)}</span>}
                          </span>
                          {canChoose && !showPickupPick && (
                            <button className="od-card-action" onClick={openPickupPick}>
                              <EditPencil width={12} height={12} /> {own ? t('orderDetail.change_pickup', 'Change pickup driver') : t('orders.drawer.choose_pickup', 'Choose a pickup driver')}
                            </button>
                          )}
                        </div>
                        {own && !done && order.driver_name && (
                          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
                            {t('orderDetail.delivery_after_pickup', '{{name}} gets the order after the pickup', { name: order.driver_name })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* The route (owner, Nov 15 2026): the sender and the recipient in one card, from and to, instead of two cards and an
                Order info card that repeated the header. The recipient's second phone sits with the recipient now. */}
            <div className="od-overview-grid">
              <div className="od-card od-route">
                <div className="od-card-header"><div className="od-card-icon recipient"><MapPin width={16} height={16} /></div><h4>{t('liveMap.legend_route', 'Route')}</h4></div>
                <ol className="od-route-list">
                  <li className="od-route-stop is-from">
                    <span className="od-route-dot" aria-hidden="true" />
                    <div className="od-route-body">
                      <span className="od-route-kind">{t('orderDetail.section.sender')}</span>
                      <div className="od-route-name">
                        <b>{order.sender_name || heroFrom || '\u00a0'}</b>
                        {order.sender_phone && <button className="wa-share-inline sm" title={t('orderDetail.whatsapp_sender', 'WhatsApp the sender')} aria-label={t('orderDetail.whatsapp_sender', 'WhatsApp the sender')} onClick={() => shareViaWhatsApp(order.sender_phone, waMessage('sender'))}><WhatsAppIcon width={14} height={14} color="#fff" /></button>}
                      </div>
                      {order.sender_phone && <a className="od-route-phone" href={`tel:${order.sender_phone}`}><Phone width={13} height={13} aria-hidden="true" /><bdi dir="ltr">{order.sender_phone}</bdi></a>}
                      {order.sender_address && <p className="od-route-addr">{order.sender_address}</p>}
                      {order.client_name && order.client_name !== order.sender_name && <p className="od-route-meta">{t('orderDetail.client')}: {order.client_name}</p>}
                    </div>
                  </li>
                  <li className="od-route-stop is-to">
                    <span className="od-route-dot" aria-hidden="true" />
                    <div className="od-route-body">
                      <span className="od-route-kind">{t('orderDetail.section.recipient')}</span>
                      <div className="od-route-name">
                        <b>{order.recipient_name || '\u00a0'}</b>
                        {order.recipient_phone && <button className="wa-share-inline sm" title={t('orders.actions.whatsapp_recipient')} aria-label={t('orders.actions.whatsapp_recipient')} onClick={() => shareViaWhatsApp(order.recipient_phone, waMessage('customer'))}><WhatsAppIcon width={14} height={14} color="#fff" /></button>}
                      </div>
                      {order.recipient_phone && <a className="od-route-phone" href={`tel:${order.recipient_phone}`}><Phone width={13} height={13} aria-hidden="true" /><bdi dir="ltr">{order.recipient_phone}</bdi></a>}
                      {order.recipient_phone_alt && <a className="od-route-phone" href={`tel:${order.recipient_phone_alt}`} title={t('orders.sheet.phone_alt', 'Second phone')}><Phone width={13} height={13} aria-hidden="true" /><bdi dir="ltr">{order.recipient_phone_alt}</bdi></a>}
                      {order.recipient_address && <p className="od-route-addr">{order.recipient_address}</p>}
                      {(order.recipient_area || order.recipient_emirate) && <p className="od-route-meta">{[order.recipient_area, order.recipient_emirate].filter(Boolean).join(' · ')}</p>}
                    </div>
                  </li>
                </ol>
              </div>
            </div>

            {/* Notes (the status change is the Next step at the top) */}
            <div className="od-overview-grid">
              {(order.notes || order.description || order.special_instructions) && (
                <div className="od-card">
                  <div className="od-card-header"><div className="od-card-icon notes"><Notes width={16} height={16} /></div><h4>{t('orderDetail.section.notes')}</h4></div>
                  <div className="od-card-body">
                    {order.notes && <p className="od-note-text">{order.notes}</p>}
                    {order.description && <p className="od-note-text">{order.description}</p>}
                    {order.special_instructions && <div className="od-note-warn"><WarningTriangle width={14} height={14} /> {order.special_instructions}</div>}
                  </div>
                </div>
              )}
            </div>

            {/* The money in full: fee, extra charges, discount, VAT and the order total */}
            <div className="od-overview-grid">
              <div className="od-card od-card-financial">
                <div className="od-card-header"><div className="od-card-icon financial"><DollarCircle width={16} height={16} /></div><h4>{t('orderDetail.section.financial')}</h4></div>
                <div className="od-card-body">
                  <div className="od-fin-rows">
                    {/* The cash to collect and the fee apart, with no line adding them: the driver collects only the cash
                        (a person's receiver paid fee is inside it), and the fee is billed. No "Net Payable to Merchant" either
                        (F2, Nov 12 2026): it showed the fee, and a payout nets invoices, credits and shorts, so no one order
                        tells what the merchant gets */}
                    <div className="od-fin-row"><span>{t('orderDetail.fin.collect_cod')}</span><span className="od-fin-amount cod">{fmtAED(order.cod_amount)}</span></div>
                    {/* Paid at the door another way than cash (the driver app's choice, or Collect cash): no cash with the
                        driver; the office confirms it at the hand in. The photo is the transfer or receipt the driver took */}
                    {order.payment_method === 'cod' && ['card', 'payment_link', 'bank_transfer'].includes(order.cod_paid_by) && (
                      <div className="od-fin-row"><span>{t('orderDetail.fin.paid_at_door', 'Paid at the door')}</span>
                        <span>{payLabel(t, order.cod_paid_by)}{order.cod_paid_proof_url ? <>{' · '}<a href={order.cod_paid_proof_url} target="_blank" rel="noopener noreferrer">{t('orderDetail.fin.paid_photo', 'Photo')}</a></> : null}</span></div>
                    )}
                    {/* The customer pays the fee at the door (docs/fee-payer-2026-11): the cash holds the merchant's goods price,
                        the fee and its VAT; the merchant's part is shown under it */}
                    {order.fee_payer === 'receiver' && order.sender_type !== 'person' && order.item_price != null && (
                      <div className="od-fin-row"><span>{t('feePayer.in_cash', 'For the merchant (the customer pays the fee and VAT)')}</span>
                        <span>{fmtAED(order.item_price)}</span></div>
                    )}
                    {/* The fee and its extra charges, which admins and dispatchers add here (release 1.6c) */}
                    <OrderExtras order={order} money={fmtAED} canEdit={['admin', 'dispatcher'].includes(user?.role) || !!user?.permissions?.platform_owner}
                      onChanged={() => { fetchOrder(); changed(); }} />
                    {parseFloat(order.discount) > 0 && <div className="od-fin-row discount"><span>{t('orderDetail.fin.discount')}</span><span>- {fmtAED(order.discount)}</span></div>}
                    {parseFloat(order.commission_amount) > 0 && <div className="od-fin-row commission"><span>{t('orderDetail.fin.commission')} ({order.commission_rate}%)</span><span>- {fmtAED(order.commission_amount)}</span></div>}
                    {parseFloat(order.vat_amount) > 0 && <div className="od-fin-row vat"><span>{t('orderDetail.fin.vat')} ({order.vat_rate}%)</span><span>{fmtAED(order.vat_amount)}</span></div>}
                    {parseFloat(order.platform_fee) > 0 && <div className="od-fin-row platform"><span>{t('orderDetail.fin.platform_fee')}</span><span>- {fmtAED(order.platform_fee)}</span></div>}
                    {/* The order total (owner, Nov 15 2026: the fee and the total on the card and in the panel), by the card's rule */}
                    <div className="od-fin-row od-fin-total"><span>{t('orders.sheet.order_total', 'Order total')}</span><span>{fmtAED(money.total)}</span></div>
                  </div>
                </div>
              </div>

            </div>

            {/* Proof & Evidence */}
            {(order.proof_of_delivery_url || order.signature_url || order.pickup_proof_url || order.pickup_signature_url || (order.photos && order.photos.length > 0) || (stops && stops.some(s => s.proof_photo_url || s.signature_url)) || (packages && packages.some(p => p.proof_photo_url || p.signature_url))) && (
              <div className="od-card">
                <div className="od-card-header"><div className="od-card-icon notes"><Eye width={16} height={16} /></div><h4>{t('orderDetail.section.proof', { defaultValue: 'Proof & Evidence' })}</h4></div>
                <div className="od-card-body">
                  {/* Multi-photo gallery */}
                  {order.photos && order.photos.length > 0 && (
                    <div style={{ marginBottom: order.signature_url ? 16 : 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 8 }}>
                        {t('orderDetail.delivery_photos', { defaultValue: 'Delivery Photos' })}
                        <span style={{ fontWeight: 400, marginInlineStart: 6, color: '#94a3b8' }}>({order.photos.length})</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        {order.photos.map((p) => (
                          <div key={p.id} style={{ position: 'relative' }}>
                            <a href={p.photo_url} target="_blank" rel="noopener noreferrer">
                              <img src={p.photo_url} alt={p.photo_type || 'Delivery photo'} style={{ width: 140, height: 110, objectFit: 'cover', borderRadius: 8, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                            </a>
                            {p.caption && <div style={{ fontSize: 11, color: '#64748b', marginTop: 2, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.caption}</div>}
                            {p.stop_id && <div style={{ position: 'absolute', top: 4, left: 4, background: '#0d9488', color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 4 }}>{t('orderDetail.stop_label', { defaultValue: 'Stop' })}</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {/* Pickup proof */}
                  {order.pickup_proof_url && (
                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>{t('orderDetail.pickup_proof', { defaultValue: 'Pickup Proof Photo' })}</div>
                      <a href={order.pickup_proof_url} target="_blank" rel="noopener noreferrer">
                        <img src={order.pickup_proof_url} alt="Pickup proof" style={{ width: 180, height: 140, objectFit: 'cover', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                      </a>
                    </div>
                  )}
                  {order.pickup_signature_url && (
                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>{t('orderDetail.pickup_signature', { defaultValue: 'Pickup Signature' })}</div>
                      <a href={order.pickup_signature_url} target="_blank" rel="noopener noreferrer">
                        <img src={order.pickup_signature_url} alt="Pickup signature" style={{ width: 180, height: 140, objectFit: 'contain', background: '#fff', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                      </a>
                    </div>
                  )}
                  {/* Additional proof media */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                    {(!order.photos || order.photos.length === 0) && order.proof_of_delivery_url && (
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>{t('orderDetail.proof_of_delivery', { defaultValue: 'Proof of Delivery' })}</div>
                        <a href={order.proof_of_delivery_url} target="_blank" rel="noopener noreferrer">
                          <img src={order.proof_of_delivery_url} alt="Proof of delivery" style={{ width: 180, height: 140, objectFit: 'cover', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                        </a>
                      </div>
                    )}
                    {stops && stops.filter(s => s.proof_photo_url).map((s, i) => (
                      <div key={`stop-proof-${s.id || i}`}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>
                          {t('orderDetail.stop_proof', { defaultValue: 'Stop {{num}} Proof', num: s.sequence_number || s.stop_order || (i + 1) })}
                        </div>
                        <a href={s.proof_photo_url} target="_blank" rel="noopener noreferrer">
                          <img src={s.proof_photo_url} alt={`Stop ${s.sequence_number || s.stop_order || i+1} proof`} style={{ width: 180, height: 140, objectFit: 'cover', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                        </a>
                      </div>
                    ))}
                    {packages && packages.filter(p => p.proof_photo_url).map((p, i) => (
                      <div key={`pkg-proof-${p.id || i}`}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>
                          {t('orderDetail.package_proof', { defaultValue: 'Package {{num}} Proof', num: p.sequence || (i + 1) })}
                        </div>
                        <a href={p.proof_photo_url} target="_blank" rel="noopener noreferrer">
                          <img src={p.proof_photo_url} alt={`Package ${p.sequence || i+1} proof`} style={{ width: 180, height: 140, objectFit: 'cover', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                        </a>
                      </div>
                    ))}
                  </div>
                  {/* Signatures */}
                  {(order.signature_url || (stops && stops.some(s => s.signature_url && s.signature_url !== order.signature_url)) || (packages && packages.some(p => p.signature_url && p.signature_url !== order.signature_url))) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: (order.photos?.length > 0 || order.proof_of_delivery_url || (stops && stops.some(s => s.proof_photo_url)) || (packages && packages.some(p => p.proof_photo_url))) ? 16 : 0 }}>
                      {order.signature_url && (
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>{t('orderDetail.signature', { defaultValue: 'Recipient Signature' })}</div>
                          <a href={order.signature_url} target="_blank" rel="noopener noreferrer">
                            <img src={order.signature_url} alt="Signature" style={{ width: 180, height: 140, objectFit: 'contain', background: '#fff', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                          </a>
                        </div>
                      )}
                      {stops && stops.filter(s => s.signature_url && s.signature_url !== order.signature_url).map((s, i) => (
                        <div key={`stop-signature-${s.id || i}`}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>
                            {t('orderDetail.stop_signature', { defaultValue: 'Stop {{num}} Signature', num: s.sequence_number || s.stop_order || (i + 1) })}
                          </div>
                          <a href={s.signature_url} target="_blank" rel="noopener noreferrer">
                            <img src={s.signature_url} alt={`Stop ${s.sequence_number || s.stop_order || i+1} signature`} style={{ width: 180, height: 140, objectFit: 'contain', background: '#fff', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                          </a>
                        </div>
                      ))}
                      {packages && packages.filter(p => p.signature_url && p.signature_url !== order.signature_url).map((p, i) => (
                        <div key={`pkg-signature-${p.id || i}`}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>
                            {t('orderDetail.package_signature', { defaultValue: 'Package {{num}} Signature', num: p.sequence || (i + 1) })}
                          </div>
                          <a href={p.signature_url} target="_blank" rel="noopener noreferrer">
                            <img src={p.signature_url} alt={`Package ${p.sequence || i+1} signature`} style={{ width: 180, height: 140, objectFit: 'contain', background: '#fff', borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer' }} />
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Map */}
            {mapMarkers.length > 0 && (
              <div className="od-card od-card-map">
                <div className="od-card-header"><div className="od-card-icon map"><MapPin width={16} height={16} /></div><h4>{t('orderDetail.section.location')}</h4></div>
                <div className="od-map-body">
                  <MapView markers={mapMarkers} height={280} zoom={12} center={mapMarkers[mapMarkers.length-1] ? [mapMarkers[mapMarkers.length-1].lat, mapMarkers[mapMarkers.length-1].lng] : undefined} />
                </div>
              </div>
            )}
          </>
        )}

        {/* ════════════════ PACKAGES ════════════════ */}
        {activeTab === 'packages' && (
          <div className="od-packages-section">
            <div className="od-pkg-header">
              <div className="od-pkg-header-left">
                <h3><Package width={18} height={18} /> {t('orders.packages.add_packages', 'Packages')}</h3>
                {pkgSummary.total > 0 && (
                  <div className="od-pkg-stats-row">
                    <span className="od-pkg-stat delivered">{pkgSummary.delivered} {t('orderDetail.status.delivered')}</span>
                    {pkgSummary.failed > 0 && <span className="od-pkg-stat failed">{pkgSummary.failed} {t('orderDetail.status.failed')}</span>}
                    <span className="od-pkg-stat total">{pkgSummary.total} {t('orderDetail.total_count', { count: pkgSummary.total }).replace(String(pkgSummary.total), '').trim()}</span>
                    {totalCOD > 0 && <span className="od-pkg-stat cod">{t('orderDetail.cod_label')} {fmtAED(totalCOD)}</span>}
                    {totalWeight > 0 && <span className="od-pkg-stat weight">{totalWeight.toFixed(1)} kg</span>}
                  </div>
                )}
              </div>
              <div className="od-pkg-header-actions">
                {packages.length > 0 && <button className="module-btn module-btn-outline on-light sm" onClick={handleAutoStops}><MapPin width={13} height={13} /> {t('orders.packages.auto_stops')}</button>}
                <button className="module-btn module-btn-primary sm" onClick={() => { if (!showAddPkg) { setNewPkgRows([pkgFromOrder()]); setPkgError(''); } setShowAddPkg(true); }}><Plus width={13} height={13} /> {t('orders.packages.add_packages')}</button>
              </div>
            </div>

            {pkgSummary.total > 0 && (
              <div className="od-pkg-progress">
                <div className="od-pkg-progress-bar">
                  <div className="od-pkg-progress-fill delivered" style={{ width: `${(pkgSummary.delivered/pkgSummary.total)*100}%` }} />
                  <div className="od-pkg-progress-fill failed" style={{ width: `${(pkgSummary.failed/pkgSummary.total)*100}%` }} />
                </div>
                <span className="od-pkg-progress-text">{pkgSummary.delivered+pkgSummary.failed}/{pkgSummary.total} {t('orderDetail.complete', 'completed')}</span>
              </div>
            )}

            {/* Add packages form */}
            {showAddPkg && (
              <div className="od-pkg-add-form">
                <div className="od-pkg-add-header"><h5><Package width={15} height={15} /> {t('orders.packages.new_packages')}</h5><span className="od-pkg-add-count">{newPkgRows.filter(pkgReady).length} {t('orderDetail.tab_packages', 'packages')}</span></div>
                {pkgError && <div className="od-pkg-error"><WarningTriangle width={14} height={14} /> {pkgError}</div>}
                <div className="od-pkg-hint"><Package width={13} height={13} /> {t('orders.packages.prefill_hint', 'Filled in with the order’s customer and address. Change them only for a box going to someone else.')}</div>
                {newPkgRows.map((row, idx) => {
                  const isExpanded = row._expanded;
                  // Several fields at once from the latest rows (the map pin sets lat, lng and address together)
                  const patchRow = (patch) => setNewPkgRows(prev => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
                  const updateRow = (field, value) => patchRow({ [field]: value });
                  const handleZoneChange = (zoneId) => { const z = zones.find(z => String(z.id) === String(zoneId)); patchRow(z ? { zone_id: zoneId, recipient_area: z.name || '', recipient_emirate: z.emirate || '', recipient_lat: z.center_lat || '', recipient_lng: z.center_lng || '', _loc: 'zone' } : { zone_id: zoneId }); };
                  const boxNo = packages.length + idx + 1; // after the order's boxes: the label prints it as box/total
                  return (
                    <div key={idx} className="od-pkg-form-card">
                      <div className="od-pkg-form-card-header">
                        <div className="od-pkg-form-num">{boxNo}</div>
                        <span className="od-pkg-form-title">{t('orders.packages.package_num', { num: boxNo })}</span>
                        {row.recipient_name && <span className="od-pkg-form-preview">— {row.recipient_name}</span>}
                        <div className="od-pkg-form-controls">
                          <button className="od-pkg-form-toggle" onClick={() => updateRow('_expanded', !isExpanded)}>{isExpanded ? t('orders.packages.collapse_details') : t('orders.packages.expand_details')}</button>
                          <button className="od-pkg-form-delete" title={t('orders.packages.remove_row')} aria-label={t('orders.packages.remove_row')} onClick={() => { const r = newPkgRows.filter((_,i)=>i!==idx); setNewPkgRows(r.length?r:[pkgFromOrder()]); }}><Trash width={13} height={13} /></button>
                        </div>
                      </div>
                      <div className="od-pkg-form-grid">
                        <div className="od-field"><label>{t('orders.packages.name')} *</label><input value={row.recipient_name} placeholder={t('orders.packages.name')} onChange={e => updateRow('recipient_name', e.target.value)} /></div>
                        <div className="od-field"><label>{t('orders.packages.phone')} *</label><input dir="ltr" value={row.recipient_phone} placeholder="+971..." onChange={e => updateRow('recipient_phone', e.target.value)} /></div>
                        <div className="od-field"><label>{t('orders.packages.zone')}</label><select value={row.zone_id||''} onChange={e => handleZoneChange(e.target.value)}><option value="">{t('orders.packages.select_zone')}</option>{zones.filter(z => z.is_active || String(z.id) === String(row.zone_id)).map(z => <option key={z.id} value={z.id}>{z.emirate ? `${z.name} · ${regionDisplayName(z.emirate, i18n.language) || z.emirate}` : z.name}</option>)}</select></div>
                      </div>
                      <div className="od-pkg-form-grid wide">
                        <div className="od-field span-2"><label>{t('orders.packages.address')} *</label><input value={row.recipient_address} placeholder={t('orders.packages.address')} onChange={e => updateRow('recipient_address', e.target.value)} /></div>
                        <div className="od-field"><label>{t('orders.packages.area')}</label><input value={row.recipient_area||''} placeholder={t('orders.packages.area')} onChange={e => updateRow('recipient_area', e.target.value)} /></div>
                        <div className="od-field"><label>{regionLabelFor(tenant?.country, t, i18n.language)}</label>{getRegions(tenant?.country).length > 0 ? <select value={row.recipient_emirate||''} onChange={e => updateRow('recipient_emirate', e.target.value)}><option value="">—</option>{row.recipient_emirate && !getRegions(tenant?.country).includes(row.recipient_emirate) && <option value={row.recipient_emirate}>{row.recipient_emirate}</option>}{getRegions(tenant?.country).map(em => <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>)}</select> : <input value={row.recipient_emirate||''} onChange={e => updateRow('recipient_emirate', e.target.value)} placeholder={regionLabelFor(tenant?.country, t, i18n.language)} />}</div>
                      </div>
                      <div className="od-pkg-form-grid"><div className="od-field"><label>{t('orders.packages.weight')}</label><input type="number" step="0.1" value={row.weight_kg} placeholder="0.0" onChange={e => updateRow('weight_kg', e.target.value)} /></div><div className="od-field"><label>{t('orders.packages.cod')}</label><input type="number" step="0.01" value={row.cod_amount} placeholder="0.00" onChange={e => updateRow('cod_amount', e.target.value)} />{orderCash > 0 && <span className="od-pkg-field-hint">{t('orders.packages.cod_once', { amount: `\u2068${fmtAED(orderCash)}\u2069`, defaultValue: 'The order’s cash ({{amount}}) is collected once. Leave 0 unless this box has its own.' })}</span>}</div></div>
                      {(row.recipient_lat && row.recipient_lng) && <div className="od-pkg-location-badge"><MapPin width={12} height={12} /> <bdi dir="ltr">{parseFloat(row.recipient_lat).toFixed(5)}, {parseFloat(row.recipient_lng).toFixed(5)}</bdi>{row._loc === 'zone' && <span className="od-pkg-auto-tag">{t('orders.packages.location_auto')}</span>}{row._loc === 'order' && <span className="od-pkg-auto-tag">{t('orders.packages.location_order', 'The order’s pin')}</span>}</div>}
                      {isExpanded && (
                        <div className="od-pkg-form-expanded">
                          <LocationPicker lat={row.recipient_lat||''} lng={row.recipient_lng||''} address={row.recipient_address||''} height={200} markerType="delivery" countryCode={getCountryCode(tenant?.country)} defaultCenter={getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng)} onChange={({ lat, lng, address }) => patchRow({ recipient_lat: lat, recipient_lng: lng, ...(address ? { recipient_address: address } : {}), _loc: '' })} />
                          <div className="od-pkg-form-grid"><div className="od-field"><label>{t('orders.packages.description')}</label><textarea rows={2} value={row.description||''} onChange={e => updateRow('description', e.target.value)} /></div><div className="od-field"><label>{t('orders.packages.special_instructions')}</label><textarea rows={2} value={row.special_instructions||''} onChange={e => updateRow('special_instructions', e.target.value)} /></div></div>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="od-pkg-form-actions">
                  <button className="od-pkg-add-row-btn" onClick={() => setNewPkgRows(prev => [...prev, pkgFromOrder()])}><Plus width={14} height={14} /> {t('orders.packages.add_row')}</button>
                  <button className="module-btn module-btn-outline on-light sm" onClick={() => { setShowAddPkg(false); setPkgError(''); setNewPkgRows([pkgFromOrder()]); }}>{t('orders.form.cancel', 'Cancel')}</button>
                  <button className="module-btn module-btn-primary sm" onClick={handleAddPackages} disabled={pkgSaving}>{pkgSaving ? t('orders.packages.creating') : t('orders.packages.create_btn', { count: newPkgRows.filter(pkgReady).length })}</button>
                </div>
              </div>
            )}

            {/* Package list */}
            <div className="od-pkg-list">
              {pkgLoading ? (
                <div className="od-loading"><div className="skeleton-pulse" style={{ height:90, borderRadius:12 }} /><div className="skeleton-pulse" style={{ height:90, borderRadius:12, marginTop:8 }} /></div>
              ) : packages.length === 0 ? (
                <div className="od-pkg-empty"><Package width={40} height={40} /><div className="od-pkg-empty-title">{t('orders.packages.no_packages')}</div><div className="od-pkg-empty-hint">{t('orders.packages.no_packages_hint')}</div></div>
              ) : packages.map(pkg => {
                const ps = PKG_STATUS[pkg.status] || PKG_STATUS.created;
                const isOpen = expandedPkg === pkg.id;
                const nextSteps = PKG_NEXT[pkg.status] || [];
                return (
                  <div key={pkg.id} className={`od-pkg-card ${isOpen ? 'expanded' : ''}`}>
                    <div className="od-pkg-card-main" onClick={() => { setExpandedPkg(isOpen ? null : pkg.id); if (!isOpen && !pkgScanLogs[pkg.id]) fetchPkgScanLogs(pkg.id); }}>
                      <div className="od-pkg-seq">{pkg.sequence || pkg.sequence_number || '#'}</div>
                      <div className="od-pkg-card-info">
                        <div className="od-pkg-card-top"><span className="od-pkg-name">{pkg.recipient_name}</span><span className="od-pkg-barcode" dir="ltr">{pkg.barcode}</span></div>
                        {(() => { const addr = pkg.address || pkg.recipient_address || ''; return <div className="od-pkg-card-addr">{addr.length > 70 ? addr.slice(0,70)+'...' : addr}</div>; })()}
                      </div>
                      <div className="od-pkg-card-badges">
                        {parseFloat(pkg.cod_amount) > 0 && <span className="od-pkg-badge cod">COD {fmtAED(pkg.cod_amount)}</span>}
                        {pkg.weight_kg > 0 && <span className="od-pkg-badge weight">{pkg.weight_kg} kg</span>}
                        <span className="od-pkg-badge status" style={{ background:ps.bg, color:ps.color }}>{ps.label}</span>
                      </div>
                    </div>
                    {isOpen && (
                      <div className="od-pkg-card-expanded">
                        <div className="od-pkg-detail-grid">
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">{t('orders.packages.phone')}</span><div className="mono"><bdi dir="ltr">{pkg.recipient_phone || '—'}</bdi></div></div>
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">{t('orders.packages.area')}</span><div>{pkg.area || pkg.recipient_area || pkg.recipient_city || '—'}</div></div>
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">{regionLabelFor(tenant?.country, t, i18n.language)}</span><div>{regionDisplayName(pkg.emirate || pkg.recipient_emirate, i18n.language) || '—'}</div></div>
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">{t('orders.packages.description')}</span><div>{pkg.description || '—'}</div></div>
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">{t('orders.packages.special_instructions')}</span><div>{pkg.special_instructions || '—'}</div></div>
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">Tracking #</span><div className="mono">{pkg.tracking_number || '—'}</div></div>
                          {(pkg.lat||pkg.lng||pkg.recipient_lat||pkg.recipient_lng) && <div className="od-pkg-detail"><span className="od-pkg-detail-label">Coordinates</span><div className="mono" style={{fontSize:12}}><bdi dir="ltr">{pkg.lat ?? pkg.recipient_lat}, {pkg.lng ?? pkg.recipient_lng}</bdi></div></div>}
                          <div className="od-pkg-detail"><span className="od-pkg-detail-label">Created</span><div>{fmtDatetime(pkg.created_at)}</div></div>
                          {pkg.delivered_at && <div className="od-pkg-detail"><span className="od-pkg-detail-label">Delivered</span><div style={{color:'#16a34a',fontWeight:600}}>{fmtDatetime(pkg.delivered_at)}</div></div>}
                          {pkg.failed_reason && <div className="od-pkg-detail"><span className="od-pkg-detail-label">Failure</span><div style={{color:'#dc2626',fontWeight:600}}>{pkg.failed_reason}</div></div>}
                        </div>
                        <div className="od-pkg-actions">
                          {nextSteps.map(ns => { const nsMeta = PKG_STATUS[ns]||PKG_STATUS.created; return (
                            <button key={ns} className="od-pkg-action-btn" style={{'--pa-bg':nsMeta.bg,'--pa-color':nsMeta.color}} onClick={() => { if(ns==='failed'){setFailModal({open:true,title:'Package Failed',subtitle:`#${pkg.tracking_number||pkg.id}`,onConfirm:(reason)=>{if(reason)handlePkgStatus(pkg.id,ns,{failure_reason:reason});}});}else handlePkgStatus(pkg.id,ns); }}><ArrowRight width={11} height={11} /> {nsMeta.label}</button>
                          ); })}
                          <button className="od-pkg-action-btn label" onClick={() => printPkgLabel(pkg.id)}><Printer width={11} height={11} /> {t('orders.drawer.label')}</button>
                          {['created','warehouse_in'].includes(pkg.status) && <button className="od-pkg-action-btn delete" onClick={() => handleDeletePkg(pkg.id)}><Trash width={11} height={11} /> {t('orderDetail.delete')}</button>}
                        </div>
                        {pkgScanLogs[pkg.id]?.length > 0 && (
                          <div className="od-pkg-scan-history"><h5><ScanBarcode width={13} height={13} /> Scan History</h5><div className="od-pkg-scan-list">{pkgScanLogs[pkg.id].map((log,i) => (<div key={i} className="od-pkg-scan-item"><span className="od-pkg-scan-time">{fmtDatetime(log.scanned_at||log.created_at)}</span><span className="od-pkg-scan-type">{(log.scan_type||log.event_type||'').replace(/_/g,' ')}</span>{log.location && <span className="od-pkg-scan-loc">@ {log.location}</span>}</div>))}</div></div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ════════════════ TIMELINE ════════════════ */}
        {activeTab === 'assignments' && <AssignmentHistory orderId={id} onCount={setAssignCount} />}
        {activeTab === 'chat' && <ChatThread orderId={order.id} onChanged={() => { fetchOrder(); changed(); }} />}

        {/* The shared driver picker: the delivery driver, or the order's own pickup driver */}
        <DriverPickerModal
          open={showReassign || showPickupPick}
          onClose={closePicker}
          drivers={drivers}
          pickup={showPickupPick}
          showNoPickup={showPickupPick && Number(order.pickup_driver_explicit) === 1 && !!order.pickup_driver_name}
          day={showPickupPick ? pickupDay : deliveryDay}
          onDayChange={showPickupPick ? setPickupDay : setDeliveryDay}
          onPick={showPickupPick ? handlePickupDriver : handleReassign}
          assigningId={pickingId}
          busy={reassigning || pickupSaving}
          error={reassignError}
          order={showPickupPick ? null : order}
          zoneRule={zoneRule}
        />

        {activeTab === 'timeline' && (
          <div className="od-timeline-wrap">
            {!order.status_logs?.length ? <p className="od-empty-tab">{t("orderDetail.no_history")}</p> : (
              <div className="od-timeline">
                {order.status_logs.map((log, i) => {
                  const m = STATUS_META[log.status]||STATUS_META.pending; const Icon = m.icon; const isLast = i===order.status_logs.length-1;
                  return (
                    <div key={log.id} className={`od-tl-item ${isLast?'latest':''}`}>
                      <div className="od-tl-dot" style={{background:m.color}}><Icon width={11} height={11} color="#fff" /></div>
                      {!isLast && <div className="od-tl-line" />}
                      <div className="od-tl-content">
                        <div className="od-tl-header"><span className="od-tl-status" style={{color:m.color}}>{t(`orderDetail.status.${log.status}`)}</span><span className="od-tl-time">{fmtDatetime(log.created_at)}</span></div>
                        {log.note && <p className="od-tl-note">{log.note}</p>}
                        {log.changed_by_name && <span className="od-tl-by">{t('orderDetail.by')} {log.changed_by_name}</span>}
                        {(log.lat&&log.lng) && <span className="od-tl-gps"><MapPin width={11} height={11} /> {parseFloat(log.lat).toFixed(5)}, {parseFloat(log.lng).toFixed(5)}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ════════════════ ITEMS ════════════════ */}
        {activeTab === 'items' && (
          <div className="od-items-wrap">
            {!order.items?.length ? <p className="od-empty-tab">{t('orderDetail.no_items')}</p> : (
              <table className="od-items-table">
                <thead><tr><th>{t('orderDetail.item')}</th><th>{t('orderDetail.qty')}</th><th>{t('orderDetail.weight')}</th><th>{t('orderDetail.unit_price')}</th><th>{t('orderDetail.notes')}</th></tr></thead>
                <tbody>{order.items.map(item => (<tr key={item.id}><td className="od-item-name">{item.name}</td><td>{item.quantity}</td><td>{item.weight_kg?`${item.weight_kg} kg`:'—'}</td><td>{fmtAED(item.unit_price)}</td><td className="od-item-notes">{item.notes||'—'}</td></tr>))}</tbody>
              </table>
            )}
          </div>
        )}

        {/* ════════════════ STOPS ════════════════ */}
        {activeTab === 'stops' && (
          <div className="od-grid" style={{ gridTemplateColumns:'1fr' }}>
            <div className="od-card ms-panel">
              <div className="ms-header">
                <div className="ms-header-left"><h4>{t('orderDetail.multi_stop_deliveries')}</h4>{stops.length > 0 && <span className="ms-stop-count">{stops.length}</span>}</div>
                <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                  {stops.length > 0 && <div className="ms-progress-mini"><div className="ms-progress-bar"><div className="ms-progress-fill" style={{ width:`${(stops.filter(s=>s.status==='completed').length/stops.length)*100}%` }} /></div><span>{stops.filter(s=>s.status==='completed').length}/{stops.length} {t('orderDetail.done_count', { done: stops.filter(s=>s.status==='completed').length, total: stops.length }).replace(`${stops.filter(s=>s.status==='completed').length}/${stops.length}`, '').trim()}</span></div>}
                  <button className="ms-add-btn" onClick={() => { setShowAddForm(v=>!v); setEditingStop(null); }}><Plus width={14} height={14} /> {t('orderDetail.add_stop')}</button>
                </div>
              </div>
              {(showAddForm||editingStop) && (
                <div className="ms-add-form">
                  <h5>{editingStop ? t('orderDetail.edit_stop') : t('orderDetail.new_stop')}</h5>
                  <div className="ms-form-grid">
                    <div className="ms-form-group full"><label className="ms-form-label">{t('orderDetail.address_required')} *</label><LocationPicker lat={editingStop?editingStop.lat:newStop.lat} lng={editingStop?editingStop.lng:newStop.lng} address={editingStop?editingStop.address:newStop.address} onChange={({lat,lng,address})=>{if(editingStop)setEditingStop(p=>({...p,lat,lng,address}));else setNewStop(p=>({...p,lat,lng,address}));}} height={220} markerType="delivery" countryCode={getCountryCode(tenant?.country)} defaultCenter={getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng)} /></div>
                    <div className="ms-form-group"><label className="ms-form-label">{t('orderDetail.contact_name')}</label><input className="ms-form-input" placeholder={t('orderDetail.recipient_name_placeholder')} value={editingStop?editingStop.contact_name||'':newStop.contact_name} onChange={e=>updateStopField('contact_name',e.target.value)} /></div>
                    <div className="ms-form-group"><label className="ms-form-label">{t('orderDetail.phone')}</label><input className="ms-form-input" placeholder={t('orderDetail.phone_placeholder')} value={editingStop?editingStop.contact_phone||'':newStop.contact_phone} onChange={e=>updateStopField('contact_phone',e.target.value)} /></div>
                    <div className="ms-form-group"><label className="ms-form-label">{t('orderDetail.stop_type')}</label><select className="ms-form-select" value={editingStop?editingStop.stop_type:newStop.stop_type} onChange={e=>updateStopField('stop_type',e.target.value)}><option value="delivery">{t('orderDetail.stop_type_delivery')}</option><option value="pickup">{t('orderDetail.stop_type_pickup')}</option><option value="return">{t('orderDetail.stop_type_return')}</option></select></div>
                    <div className="ms-form-group"><label className="ms-form-label">{t('orderDetail.cod_amount_label')}</label><input className="ms-form-input" type="number" step="0.01" placeholder="0.00" value={editingStop?editingStop.cod_amount||'':newStop.cod_amount} onChange={e=>updateStopField('cod_amount',e.target.value)} /></div>
                    <div className="ms-form-group full"><label className="ms-form-label">{t('orderDetail.special_instructions')}</label><input className="ms-form-input" placeholder={t('orderDetail.special_instructions_placeholder')} value={editingStop?editingStop.special_instructions||'':newStop.special_instructions} onChange={e=>updateStopField('special_instructions',e.target.value)} /></div>
                    <div className="ms-form-actions">
                      {editingStop ? (<><button className="module-btn module-btn-primary" onClick={()=>handleEditStop(editingStop.id)} disabled={stopSaving}>{stopSaving ? t('orderDetail.saving_ellipsis') : t('orderDetail.save_changes')}</button><button className="module-btn module-btn-outline on-light" onClick={()=>setEditingStop(null)}>{t('common.cancel', 'Cancel')}</button></>) : (<><button className="module-btn module-btn-primary" onClick={handleAddStop} disabled={stopSaving||!newStop.address}>{stopSaving ? t('orderDetail.adding_ellipsis') : t('orderDetail.add_stop')}</button><button className="module-btn module-btn-outline on-light" onClick={()=>setShowAddForm(false)}>{t('common.cancel', 'Cancel')}</button></>)}
                    </div>
                  </div>
                </div>
              )}
              {stopsLoading ? (<div className="od-loading"><div className="skeleton-pulse" style={{height:80,borderRadius:12}} /><div className="skeleton-pulse" style={{height:80,borderRadius:12,marginTop:8}} /></div>
              ) : stops.length === 0 ? (<div className="od-empty-tab" style={{padding:'40px 0'}}><MapPin width={32} height={32} style={{color:'var(--gray-300)',marginBottom:8}} /><div>{t('orderDetail.no_stops')}</div><div style={{fontSize:12,color:'var(--gray-400)',marginTop:4}}>{t('orderDetail.no_stops_hint')}</div></div>
              ) : (
                <div className="ms-stops-list">
                  {stops.map((stop, i) => {
                    const statusColors={pending:'#d97706',arrived:'#8b5cf6',completed:'#16a34a',failed:'#dc2626',skipped:'#94a3b8'};
                    const statusBg={pending:'#fef3c7',arrived:'#f3e8ff',completed:'#dcfce7',failed:'#fee2e2',skipped:'#f1f5f9'};
                    const typeBg={pickup:'#e0f2fe',delivery:'#ede9fe',return:'#fff7ed'};
                    const typeColor={pickup:'#0369a1',delivery:'#7c3aed',return:'#ea580c'};
                    return (
                      <div key={stop.id} className="ms-stop-item">
                        <div className="ms-stop-timeline"><div className={`ms-stop-dot ${stop.status==='completed'?'completed':stop.status==='failed'?'failed':stop.stop_type}`}>{stop.sequence_number||i+1}</div>{i<stops.length-1&&<div className={`ms-stop-connector ${stop.status==='completed'?'done':''}`} />}</div>
                        <div className={`ms-stop-card ${stop.status}`}>
                          <div className="ms-stop-top"><div style={{display:'flex',gap:6,alignItems:'center'}}><span className={`ms-stop-type ${stop.stop_type}`} style={{background:typeBg[stop.stop_type],color:typeColor[stop.stop_type]}}>{stop.stop_type}</span><span className={`ms-stop-status ${stop.status}`} style={{background:statusBg[stop.status],color:statusColors[stop.status]}}>{stop.status}</span></div><div style={{display:'flex',gap:4}}><button className="ms-action" onClick={()=>handleReorderStop(stop.id,'up')} title={t('orderDetail.move_up', 'Move up')} aria-label={t('orderDetail.move_up', 'Move up')}><NavArrowUp width={13} height={13} /></button><button className="ms-action" onClick={()=>handleReorderStop(stop.id,'down')} title={t('orderDetail.move_down', 'Move down')} aria-label={t('orderDetail.move_down', 'Move down')}><NavArrowDown width={13} height={13} /></button></div></div>
                          {stop.contact_name && <div className="ms-stop-contact">{stop.contact_name}</div>}
                          {stop.contact_phone && <div className="ms-stop-phone"><bdi dir="ltr">{stop.contact_phone}</bdi></div>}
                          <div className="ms-stop-address"><MapPin width={13} height={13} /><span>{stop.address || t('orderDetail.no_address')}</span></div>
                          {stop.lat&&stop.lng&&<div style={{fontSize:11,color:'var(--gray-400)',marginTop:4,display:'flex',alignItems:'center',gap:4}}><MapPin width={11} height={11} /> {parseFloat(stop.lat).toFixed(5)}, {parseFloat(stop.lng).toFixed(5)}</div>}
                          {parseFloat(stop.cod_amount)>0&&<div className={`ms-stop-cod ${stop.cod_collected?'collected':''}`}><DollarCircle width={12} height={12} /> {cur} {parseFloat(stop.cod_amount).toFixed(2)}{stop.cod_collected&&<><Check width={11} height={11} /> {t('orderDetail.collected')}</>}</div>}
                          {stop.failure_reason&&<div className="ms-stop-failure"><WarningTriangle width={12} height={12} /> {stop.failure_reason}</div>}
                          {stop.special_instructions&&<div className="ms-stop-instructions">{stop.special_instructions}</div>}
                          <div className="ms-stop-actions">
                            {stop.status==='pending'&&<button className="ms-action primary" onClick={()=>handleStopStatus(stop.id,'arrived')}><MapPin width={12} height={12} /> {t('orderDetail.arrived')}</button>}
                            {stop.status==='arrived'&&<button className="ms-action success" onClick={()=>handleStopStatus(stop.id,'completed')}><Check width={12} height={12} /> {t('orderDetail.complete')}</button>}
                            {['pending','arrived'].includes(stop.status)&&<button className="ms-action warning" onClick={()=>{setFailModal({open:true,title:t('orderDetail.stop_failed_title'),subtitle:stop.contact_name||`Stop #${stop.sequence}`,onConfirm:(reason)=>{if(reason)handleStopStatus(stop.id,'failed',{failure_reason:reason});}});}}><Xmark width={12} height={12} /> {t('orderDetail.fail')}</button>}
                            <button className="ms-action" onClick={()=>{setEditingStop({...stop});setShowAddForm(false);}}><EditPencil width={12} height={12} /> {t('orderDetail.edit')}</button>
                            <button className="ms-action danger" onClick={()=>handleDeleteStop(stop.id)}><Trash width={12} height={12} /> {t('orderDetail.delete')}</button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
      <OrderStatusConfirm
        open={!!statusConfirm}
        status={statusConfirm}
        orderNumber={order.order_number}
        isFinal={statusConfirm ? isFinal(statusConfirm) === true : false}
        showNote={false}
        busy={savingStatus}
        onClose={() => setStatusConfirm(null)}
        onConfirm={async (_note, pod = {}) => {
          // Delivered from the dashboard: the photo goes up first (it becomes the proof of delivery)
          if (statusConfirm === 'delivered' && pod.photo) {
            const up = await api.upload(`/uploads/orders/${id}/proof`, pod.photo);
            if (!up?.success) { showToast(up?.message || t('orders.toast.photo_upload_failed', 'The photo could not be uploaded. Try again, or confirm without it.'), 'error'); return; }
          }
          await applyStatus(statusConfirm, statusNote, statusConfirm === 'delivered' && pod.receivedBy ? { received_by: pod.receivedBy } : {});
          setStatusConfirm(null);
        }}
      />
      {labelPrintDialog}
      {confirmDialog}
      <Toast toasts={toasts} />
      <WarehousePicker
        open={whPick}
        current={order?.status === 'in_transit' ? order?.warehouse_id : null}
        isAdmin={user?.role === 'admin'}
        busy={savingStatus}
        onClose={() => setWhPick(false)}
        onPick={async (w) => {
          setWhPick(false);
          await applyStatus('in_transit', statusNote, { warehouse_id: w.id });
          reloadWarehouses();
        }}
      />
      <FailureReasonModal
        open={failModal.open}
        title={failModal.title}
        subtitle={failModal.subtitle}
        onClose={() => setFailModal(p => ({ ...p, open: false }))}
        onConfirm={(reason) => {
          failModal.onConfirm?.(reason);
          setFailModal(p => ({ ...p, open: false }));
        }}
      />
    </div>
  );
}
