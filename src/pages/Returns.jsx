import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshDouble, Search, Plus, Eye, Check, Xmark,
  Package, Clock, WarningCircle, DeliveryTruck,
  ArrowDown, User, Phone, Calendar, EditPencil, MapPin, HandCash
} from 'iconoir-react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api } from '../lib/api';
import Toast, { useToast } from '../components/Toast';
import useModalA11y from '../hooks/useModalA11y';
import { useConfirm } from '../components/ConfirmDialog';
import './Returns.css';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { formatServerDate } from '../lib/dates';

/* Fix leaflet marker icon paths (Vite) */
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const RETURN_REASON_KEYS = {
  'Damaged item': 'damaged_item',
  'Wrong item delivered': 'wrong_item',
  'Item not as described': 'not_as_described',
  'Customer changed mind': 'changed_mind',
  'Defective product': 'defective',
  'Missing parts': 'missing_parts',
  'Duplicate order': 'duplicate_order',
  'Late delivery': 'late_delivery',
  'Other': 'other'
};

const RETURN_REASONS = [
  'Damaged item', 'Wrong item delivered', 'Item not as described',
  'Customer changed mind', 'Defective product', 'Missing parts',
  'Duplicate order', 'Late delivery', 'Other'
];

// Server timestamps are UTC: shown in the company's time zone
function formatDate(d) {
  return formatServerDate(d, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }, 'en-US') || '—';
}

const emptyForm = {
  order_id: '', reason: '', notes: '', pickup_address: '', pickup_date: '',
  pickup_lat: null, pickup_lng: null
};

/* ── Map click handler ── */
function ClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick(e.latlng) });
  return null;
}
function FlyTo({ center }) {
  const map = useMap();
  useEffect(() => { if (center) map.flyTo(center, Math.max(map.getZoom(), 15), { duration: 0.6 }); }, [center]);
  return null;
}

// embedded: inside Dispatch's Returns tab (release 1.5b, ALIGN.md step 2): no page title, the New return button kept
export default function Returns({ embedded = false }) {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const [returns, setReturns] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [showDetail, setShowDetail] = useState(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderDropdownOpen, setOrderDropdownOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [lookupResults, setLookupResults] = useState([]);   // server-side order search (any order, any age)
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [actionBusy, setActionBusy] = useState(null);       // return id whose status is being changed
  const [refundFor, setRefundFor] = useState(null);         // the return the Refund dialog is for
  const [refundForm, setRefundForm] = useState({ amount: '', by: 'merchant' });
  const [refundError, setRefundError] = useState('');
  const navigate = useNavigate();
  const lookupTimer = useRef(null);
  const lookupSeq = useRef(0);
  const orderDropRef = useRef(null);
  const { toasts, showToast } = useToast();

  /* Close order dropdown on outside click */
  useEffect(() => {
    const h = (e) => { if (orderDropRef.current && !orderDropRef.current.contains(e.target)) setOrderDropdownOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // A customer return is for a delivered order. A parcel that wasn't delivered comes here by
      // itself when its order is marked Returned (the courier already has it, so no pickup).
      const [returnsRes, deliveredRes] = await Promise.all([
        api.get(`/returns${statusFilter ? `?status=${statusFilter}` : ''}`),
        api.get('/orders?status=delivered&limit=200'),
      ]);
      setReturns(returnsRes?.returns || returnsRes?.data || []);
      setOrders(deliveredRes?.data || []);
      if (returnsRes && returnsRes.success === false) {
        showToast(returnsRes.message || t('returns.load_failed', 'Could not load returns — please refresh'), 'error');
      }
    } catch (err) {
      console.error(err);
      showToast(t('returns.load_failed', 'Could not load returns — please refresh'), 'error');
    }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => { loadData(); }, [loadData]);

  const stats = useMemo(() => {
    const s = { total: returns.length, requested: 0, approved: 0, in_progress: 0, completed: 0, rejected: 0 };
    returns.forEach(r => {
      if (r.status === 'requested') s.requested++;
      else if (r.status === 'approved' || r.status === 'pickup_scheduled') s.approved++;
      else if (r.status === 'picked_up') s.in_progress++;
      else if (r.status === 'received' || r.status === 'refunded') s.completed++;
      else if (r.status === 'rejected' || r.status === 'cancelled') s.rejected++;
    });
    return s;
  }, [returns]);

  const filtered = useMemo(() => {
    let list = returns;
    if (activeTab === 'pending') list = list.filter(r => r.status === 'requested');
    else if (activeTab === 'active') list = list.filter(r => ['approved','pickup_scheduled','picked_up'].includes(r.status));
    else if (activeTab === 'completed') list = list.filter(r => ['received','refunded'].includes(r.status));
    else if (activeTab === 'rejected') list = list.filter(r => ['rejected','cancelled'].includes(r.status));
    if (search) {
      const s = search.toLowerCase();
      list = list.filter(r =>
        r.order_number?.toLowerCase().includes(s) ||
        r.recipient_name?.toLowerCase().includes(s) ||
        r.reason?.toLowerCase().includes(s)
      );
    }
    return list;
  }, [returns, activeTab, search]);

  const closeNewModal = () => {
    setShowModal(false); setSelectedOrder(null); setOrderSearch('');
    setFormErrors({}); setSubmitError('');
    setLookupResults([]); setLookupError(''); setLookupLoading(false);
    clearTimeout(lookupTimer.current);
    lookupSeq.current++; // ignore a search still in flight
  };

  // Esc closes the top-most modal, focus is trapped and returned; Enter in a field submits
  const newModalRef = useModalA11y(showModal, closeNewModal, { closeOnEsc: !saving });
  const detailModalRef = useModalA11y(!!showDetail, () => setShowDetail(null));
  const { confirm, confirmDialog } = useConfirm();

  const handleSubmit = async () => {
    // Explain what's missing instead of silently ignoring the click
    const errs = {};
    if (!form.order_id) errs.order_id = t('returns.validation.order_required', 'Select the order to return');
    if (!form.reason) errs.reason = t('returns.validation.reason_required', 'Select a return reason');
    setFormErrors(errs);
    setSubmitError('');
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const payload = { ...form };
      if (payload.pickup_lat) payload.pickup_lat = parseFloat(payload.pickup_lat);
      if (payload.pickup_lng) payload.pickup_lng = parseFloat(payload.pickup_lng);
      const res = await api.post('/returns', payload);
      if (res?.success) {
        closeNewModal();
        setForm({ ...emptyForm });
        showToast(t('returns.toast_created', 'Return request created'));
        loadData();
      } else {
        console.error('Return creation failed:', res?.message);
        setSubmitError(
          res?.code === 'NOT_DELIVERED' ? t('returns.not_delivered', 'Only a delivered order can be returned by its customer. A parcel that wasn’t delivered comes to Returns by itself when you mark its order Returned.')
          : res?.code === 'RETURN_EXISTS' ? t('returns.return_exists', { ret: `RET-${String(res.return_id || '').padStart(4, '0')}`, defaultValue: 'This order already has an open return ({{ret}}).' })
          : res?.message || t('returns.create_failed', 'Failed to create return — please try again'));
      }
    } catch (err) {
      console.error(err);
      setSubmitError(t('returns.create_failed', 'Failed to create return — please try again'));
    }
    finally { setSaving(false); }
  };

  /* Recent delivered / failed orders matching the search (instant, client-side) */
  const localMatches = useMemo(() => {
    if (!orderSearch) return orders;
    const s = orderSearch.toLowerCase();
    const digits = orderSearch.replace(/\D/g, '');
    return orders.filter(o =>
      o.order_number?.toLowerCase().includes(s) ||
      o.tracking_token?.toLowerCase().includes(s) ||
      o.recipient_name?.toLowerCase().includes(s) ||
      o.recipient_phone?.includes(s) ||
      (digits.length >= 4 && o.recipient_phone?.replace(/\D/g, '').includes(digits))
    );
  }, [orders, orderSearch]);

  /* …plus any other order of this tenant found by the server (order number, tracking token,
     customer name or phone), so a return can start without knowing the order number */
  const filteredOrders = useMemo(() => {
    const seen = new Set(localMatches.map(o => o.id));
    return [...localMatches, ...lookupResults.filter(o => !seen.has(o.id)).map(o => ({ ...o, _lookup: true }))];
  }, [localMatches, lookupResults]);

  const runLookup = (q) => {
    clearTimeout(lookupTimer.current);
    const query = q.trim();
    setLookupError('');
    if (query.length < 2) { setLookupResults([]); setLookupLoading(false); return; }
    setLookupLoading(true);
    const seq = ++lookupSeq.current;
    lookupTimer.current = setTimeout(async () => {
      try {
        const res = await api.get(`/returns/order-lookup?q=${encodeURIComponent(query)}`);
        if (seq !== lookupSeq.current) return; // a newer search is running
        if (res?.success) setLookupResults(res.data || res.orders || []);
        else { setLookupResults([]); setLookupError(res?.message || t('returns.lookup_failed', 'Order search failed — please try again')); }
      } catch {
        if (seq !== lookupSeq.current) return;
        setLookupResults([]);
        setLookupError(t('returns.lookup_failed', 'Order search failed — please try again'));
      } finally {
        if (seq === lookupSeq.current) setLookupLoading(false);
      }
    }, 300);
  };
  useEffect(() => () => clearTimeout(lookupTimer.current), []);

  /* Select an order from dropdown — auto-fill contact details */
  const selectOrder = async (order) => {
    setSelectedOrder(order);
    setForm(f => ({
      ...f,
      order_id: order.id,
      pickup_address: order.recipient_address || '',
      pickup_lat: order.recipient_lat || null,
      pickup_lng: order.recipient_lng || null,
      ...(order._returnSource === 'failed' && order.failure_reason ? { reason: order.failure_reason } : {}),
    }));
    setOrderSearch(order.order_number + ' — ' + (order.recipient_name || '') + (order._returnSource === 'failed' ? ' (Failed)' : ''));
    setOrderDropdownOpen(false);
    setFormErrors(e => ({ ...e, order_id: '', ...(order._returnSource === 'failed' && order.failure_reason ? { reason: '' } : {}) }));

    // Search results only carry the basics — load the full order for the address / contact card
    if (order._lookup) {
      try {
        const res = await api.get(`/orders/${order.id}`);
        const full = res?.success ? res.data : null;
        if (!full) return;
        setSelectedOrder(cur => (cur && cur.id === order.id ? { ...full, _lookup: true } : cur));
        setForm(f => (f.order_id !== order.id ? f : {
          ...f,
          pickup_address: f.pickup_address || full.recipient_address || '',
          pickup_lat: f.pickup_lat || full.recipient_lat || null,
          pickup_lng: f.pickup_lng || full.recipient_lng || null,
        }));
      } catch { /* keep the basic details */ }
    }
  };

  /* Map pin click for pickup address */
  const handleMapPick = async (lat, lng) => {
    setForm(f => ({ ...f, pickup_lat: lat, pickup_lng: lng }));
    // Reverse geocode
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
      const data = await r.json();
      if (data?.display_name) {
        setForm(f => ({ ...f, pickup_address: data.display_name }));
      }
    } catch { /* ignore */ }
  };

  /* Address search for pickup location */
  const addressTimer = useRef(null);
  const addressDropRef = useRef(null);
  const [addressResults, setAddressResults] = useState([]);
  const [addressDropOpen, setAddressDropOpen] = useState(false);

  useEffect(() => {
    const h = (e) => { if (addressDropRef.current && !addressDropRef.current.contains(e.target)) setAddressDropOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const searchAddress = (val) => {
    setForm(f => ({ ...f, pickup_address: val }));
    clearTimeout(addressTimer.current);
    if (val.length < 3) { setAddressResults([]); return; }
    addressTimer.current = setTimeout(async () => {
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(val)}&countrycodes=ae&limit=5`);
        const data = await r.json();
        setAddressResults(data);
        setAddressDropOpen(true);
      } catch { setAddressResults([]); }
    }, 400);
  };

  const ACTION_TOASTS = {
    approved: ['returns.toast_approved', 'Return approved'],
    rejected: ['returns.toast_rejected', 'Return rejected'],
    pickup_scheduled: ['returns.toast_pickup_scheduled', 'Pickup scheduled'],
    picked_up: ['returns.toast_picked_up', 'Marked as picked up'],
    received: ['returns.toast_received', 'Marked as received'],
    refunded: ['returns.toast_refunded', 'Refund recorded'],
  };
  // A pickup order (lib/return-orders.js) that is still on: the driver's steps move the return
  const pickupLive = (ret) => !!ret.return_order_number && ret.return_order_status !== 'cancelled';
  const openRefund = (ret) => {
    setRefundError('');
    setRefundForm({ amount: ret.payment_method === 'cod' && Number(ret.cod_amount) > 0 ? String(Number(ret.cod_amount)) : '', by: 'merchant' });
    setRefundFor(ret);
  };
  const createPickupOrder = async (ret) => {
    setActionBusy(ret.id);
    try {
      const res = await api.post(`/returns/${ret.id}/pickup-order`, {});
      if (res?.success && res.pickup_order?.order_number) {
        showToast(t('returns.toast_pickup_order', { order: res.pickup_order.order_number, defaultValue: 'Pickup order {{order}} is waiting for a driver in Dispatch' }));
        loadData();
      } else showToast(returnError(res), 'error');
    } catch { showToast(t('returns.action_failed', 'Could not update the return — please try again'), 'error'); }
    finally { setActionBusy(null); }
  };
  const submitRefund = async () => {
    const amount = parseFloat(refundForm.amount);
    if (!(amount > 0)) { setRefundError(t('returns.err_refund_amount', 'Enter the amount refunded to the customer.')); return; }
    if (await handleAction(refundFor, 'refunded', { refund_amount: amount, refund_by: refundForm.by })) { setRefundFor(null); setShowDetail(null); }
  };

  /* Why a return can't move, from the API's codes */
  const returnError = (res) => ({
    PICKUP_ORDER_OPEN: () => t('returns.err_pickup_open', { order: res.return_order_number, defaultValue: 'This return moves with its pickup order {{order}}. Assign it a driver in Dispatch, or mark that order delivered.' }),
    PICKUP_STARTED: () => t('returns.err_pickup_started', 'The driver already collected this return, so it can’t be cancelled now.'),
    NO_RETURN_ADDRESS: () => t('returns.err_no_return_address', 'The order has no sender address to bring the parcel back to. Add one to the order first.'),
    COURIER_REFUND_NOT_COD: () => t('returns.err_refund_not_cod', 'You can only refund cash on delivery orders yourself. The merchant refunds prepaid orders.'),
    REFUND_ABOVE_COD: () => t('returns.err_refund_above_cod', 'You can refund up to the cash collected for the order.'),
    INVALID_AMOUNT: () => t('returns.err_refund_amount', 'Enter the amount refunded to the customer.'),
  }[res?.code]?.() || res?.message || t('returns.action_failed', 'Could not update the return — please try again'));

  /* Returns true when the status change succeeded */
  const handleAction = async (ret, action, extra = {}) => {
    if (action === 'rejected') {
      const label = ret.order_number || `RET-${String(ret.id).padStart(4, '0')}`;
      const ok = await confirm({
        title: t('returns.reject_title', 'Reject this return?'),
        message: t('returns.reject_confirm', { order: label, defaultValue: 'Reject the return for {{order}}? This cannot be undone.' }),
        confirmLabel: t('returns.reject'),
        tone: 'danger',
      });
      if (!ok) return false;
    }
    setActionBusy(ret.id);
    try {
      const res = await api.patch(`/returns/${ret.id}/status`, { status: action, ...extra });
      if (!res?.success) {
        if (action === 'refunded') setRefundError(returnError(res));
        else showToast(returnError(res), 'error');
        return false;
      }
      if (action === 'pickup_scheduled' && res.pickup_order?.order_number) {
        showToast(t('returns.toast_pickup_order', { order: res.pickup_order.order_number, defaultValue: 'Pickup order {{order}} is waiting for a driver in Dispatch' }));
      } else {
        const [key, def] = ACTION_TOASTS[action] || ['returns.toast_updated', 'Return updated'];
        showToast(t(key, def));
      }
      loadData();
      return true;
    } catch (err) {
      console.error(err);
      showToast(t('returns.action_failed', 'Could not update the return — please try again'), 'error');
      return false;
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div className={`ret-page${embedded ? ' ret-embedded' : ''}`}>
      {embedded ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '12px 0' }}>
          <button className="module-btn module-btn-primary" onClick={() => setShowModal(true)}>
            <Plus size={16} /> {t('returns.new_return')}
          </button>
        </div>
      ) : (
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><RefreshDouble size={26} /></div>
          <div>
            <h1 className="module-hero-title">{t('returns.page_title')}</h1>
            <p className="module-hero-sub">{t("returns.subtitle")}</p>
          </div>
        </div>
        <div className="module-hero-actions">
          <button className="module-btn module-btn-primary" onClick={() => setShowModal(true)}>
            <Plus size={16} /> {t('returns.new_return')}
          </button>
        </div>
      </div>
      )}

      {/* Tabs */}
      <div className="ret-tabs">
        {[
          { key: 'all', label: t('returns.tabs.all'), count: stats.total },
          { key: 'pending', label: t('returns.status_labels.requested'), count: stats.requested },
          { key: 'active', label: t('returns.tabs.in_progress'), count: stats.approved + stats.in_progress },
          { key: 'completed', label: t('returns.tabs.completed'), count: stats.completed },
          { key: 'rejected', label: t('returns.tabs.rejected'), count: stats.rejected },
        ].map(tab => (
          <button key={tab.key} className={`ret-tab ${activeTab === tab.key ? 'active' : ''}`} onClick={() => setActiveTab(tab.key)}>
            {tab.label}
            <span className="ret-tab-badge">{tab.count}</span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="ret-filters">
        <div className="ret-search-wrap">
          <Search size={16} className="ret-search-icon" />
          <input className="ret-search-input" placeholder={t("returns.search_placeholder")} aria-label={t("returns.search_placeholder")}
                 value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="ret-spinner" />
      ) : filtered.length === 0 ? (
        <div className="ret-empty">
          <div className="ret-empty-icon"><RefreshDouble size={28} /></div>
          <h3 className='text-center' style={{textAlign: 'center'}} >{t("returns.no_returns")}</h3>
          <p className='text-center' style={{textAlign: 'center'}}>{t("returns.no_results")}</p>
        </div>
      ) : (
        <div className="ret-table-wrap">
          <table className="ret-table">
            <thead>
              <tr>
                <th>{t("returns.return_id")}</th>
                <th>{t("returns.col.order_num")}</th>
                <th>{t("returns.customer")}</th>
                <th>{t("returns.col.reason")}</th>
                <th>{t("returns.col.status")}</th>
                <th>{t("returns.col.requested")}</th>
                <th>{t("returns.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(ret => (
                <tr key={ret.id} onClick={() => setShowDetail(ret)}>
                  <td style={{ fontWeight: 700, color: '#f97316', fontFamily: 'monospace' }}>
                    RET-{String(ret.id).padStart(4, '0')}
                  </td>
                  <td style={{ fontFamily: 'monospace', fontWeight: 600, color: '#1e293b' }}>
                    {ret.order_number || `#${ret.order_id}`}
                  </td>
                  <td>
                    <span style={{ fontWeight: 600, color: '#1e293b' }}>{ret.recipient_name || '—'}</span>
                  </td>
                  <td>
                    <span className="ret-reason-tag">{RETURN_REASON_KEYS[ret.reason] ? t('returns.reasons.' + RETURN_REASON_KEYS[ret.reason]) : ret.reason}</span>
                  </td>
                  <td>
                    <span className={`ret-status ${ret.status}`}>
                      <span className="ret-status-dot" />
                      {t('returns.status_labels.' + ret.status)}
                    </span>
                    {pickupLive(ret) && (
                      <div className="ret-pickup-line">
                        {t('returns.pickup_line', { order: ret.return_order_number, status: t(`orders.status.${ret.return_order_status}`), defaultValue: 'Pickup {{order}} · {{status}}' })}
                        {ret.return_driver_name && <> · {ret.return_driver_name}</>}
                      </div>
                    )}
                    {ret.status === 'refunded' && Number(ret.refund_amount) > 0 && (
                      <div className="ret-pickup-line">
                        {ret.refund_by === 'courier'
                          ? t('returns.refund_line_courier', { amount: Number(ret.refund_amount).toFixed(2), defaultValue: '{{amount}} refunded by you, recovered at payout' })
                          : t('returns.refund_line_merchant', { amount: Number(ret.refund_amount).toFixed(2), defaultValue: '{{amount}} refunded by the merchant' })}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>
                    {formatDate(ret.created_at)}
                  </td>
                  <td>
                    <div className="ret-actions" onClick={e => e.stopPropagation()}>
                      <button className="ret-action-btn" onClick={() => setShowDetail(ret)} title={t("common.view")} aria-label={t("common.view")}>
                        <Eye size={14} />
                      </button>
                      {ret.status === 'requested' && (
                        <>
                          <button className="ret-action-btn approve" disabled={actionBusy === ret.id} onClick={() => handleAction(ret, 'approved')} title={t("returns.approve")} aria-label={t("returns.approve")}>
                            <Check size={14} />
                          </button>
                          <button className="ret-action-btn reject" disabled={actionBusy === ret.id} onClick={() => handleAction(ret, 'rejected')} title={t("returns.reject")} aria-label={t("returns.reject")}>
                            <Xmark size={14} />
                          </button>
                        </>
                      )}
                      {ret.status === 'approved' && (
                        <button className="ret-action-btn approve" disabled={actionBusy === ret.id} onClick={() => handleAction(ret, 'pickup_scheduled')} title={t("returns.schedule_pickup")} aria-label={t("returns.schedule_pickup")}>
                          <DeliveryTruck size={14} />
                        </button>
                      )}
                      {/* With a pickup order the driver's steps move the return: it is followed in Dispatch */}
                      {['pickup_scheduled', 'picked_up'].includes(ret.status) && pickupLive(ret) && ret.return_order_status !== 'delivered' && (
                        <button className="ret-action-btn" onClick={() => navigate('/dispatch')} title={t('returns.open_dispatch', 'Open Dispatch')} aria-label={t('returns.open_dispatch', 'Open Dispatch')}>
                          <DeliveryTruck size={14} />
                        </button>
                      )}
                      {/* Scheduled before pickup orders existed: nobody was sent. Create one (or mark it picked up by hand) */}
                      {ret.status === 'pickup_scheduled' && !pickupLive(ret) && (
                        <button className="ret-action-btn approve" disabled={actionBusy === ret.id} onClick={() => createPickupOrder(ret)} title={t('returns.create_pickup_order', 'Create pickup order')} aria-label={t('returns.create_pickup_order', 'Create pickup order')}>
                          <DeliveryTruck size={14} />
                        </button>
                      )}
                      {ret.status === 'pickup_scheduled' && !pickupLive(ret) && (
                        <button className="ret-action-btn approve" disabled={actionBusy === ret.id} onClick={() => handleAction(ret, 'picked_up')} title={t("returns.mark_picked_up")} aria-label={t("returns.mark_picked_up")}>
                          <Package size={14} />
                        </button>
                      )}
                      {ret.status === 'picked_up' && (!pickupLive(ret) || ret.return_order_status === 'delivered') && (
                        <button className="ret-action-btn approve" disabled={actionBusy === ret.id} onClick={() => handleAction(ret, 'received')} title={t("returns.mark_received")} aria-label={t("returns.mark_received")}>
                          <Check size={14} />
                        </button>
                      )}
                      {ret.status === 'received' && (
                        <button className="ret-action-btn approve" disabled={actionBusy === ret.id} onClick={() => openRefund(ret)} title={t('returns.refund', 'Refund')} aria-label={t('returns.refund', 'Refund')}>
                          <HandCash width={14} height={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* New Return Modal */}
      {showModal && (
        <div className="ret-modal-overlay" onClick={closeNewModal}>
          <div className="ret-modal ret-modal-large" onClick={e => e.stopPropagation()}
            ref={newModalRef} role="dialog" aria-modal="true" aria-labelledby="ret-new-title">
            <div className="ret-modal-header">
              <h3 id="ret-new-title"><RefreshDouble size={18} /> {t('returns.modal.new_title')}</h3>
              <button className="ret-modal-close" onClick={closeNewModal}
                title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}><Xmark size={16} /></button>
            </div>
            <div className="ret-modal-body" style={{ overflowY: 'auto', maxHeight: '65vh' }}>
              {submitError && <div className="ret-form-alert" role="alert">{submitError}</div>}
              <div className="ret-form-grid">

                {/* Searchable Order Dropdown */}
                <div className="ret-form-group span-2" ref={orderDropRef} style={{ position: 'relative' }}>
                  <label className="ret-form-label">{t('returns.form.order')}</label>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', [isRTL ? 'right' : 'left']: 12, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input
                      className={`ret-form-input ${formErrors.order_id ? 'invalid' : ''}`}
                      style={{ [isRTL ? 'paddingRight' : 'paddingLeft']: 36 }}
                      placeholder={t('returns.form.search_order_any', 'Order number, tracking token, customer name or phone')}
                      aria-label={t('returns.form.search_order_any', 'Order number, tracking token, customer name or phone')}
                      value={orderSearch}
                      onChange={e => {
                        const v = e.target.value;
                        setOrderSearch(v); setOrderDropdownOpen(true);
                        // Typing again after picking an order starts a new search
                        if (selectedOrder || !v) { setSelectedOrder(null); setForm(f => ({ ...f, order_id: '' })); }
                        runLookup(v);
                      }}
                      onFocus={() => setOrderDropdownOpen(true)}
                      onKeyDown={e => {
                        // Esc closes the result list first (not the whole modal); Enter doesn't submit mid-search
                        if (e.key === 'Escape' && orderDropdownOpen) { e.preventDefault(); setOrderDropdownOpen(false); }
                        else if (e.key === 'Enter') e.preventDefault();
                      }}
                    />
                  </div>
                  {formErrors.order_id && <span className="ret-form-error">{formErrors.order_id}</span>}
                  {!selectedOrder && !formErrors.order_id && (
                    <span className="ret-form-hint">{t('returns.form.search_hint', 'Don’t know the order number? Search by the customer’s name, phone or the tracking token.')}</span>
                  )}
                  {orderDropdownOpen && !selectedOrder && orderSearch.trim().length >= 2 && filteredOrders.length === 0 && (
                    <div className="ret-lookup-status" role="status">
                      {lookupLoading
                        ? t('returns.lookup_searching', 'Searching all orders…')
                        : lookupError || t('returns.lookup_none', { q: orderSearch.trim(), defaultValue: 'No orders match “{{q}}”. Check the spelling, or try the phone number or tracking token.' })}
                    </div>
                  )}
                  {orderDropdownOpen && filteredOrders.length > 0 && (
                    <div style={{
                      position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', borderRadius: 10,
                      boxShadow: '0 8px 30px rgba(0,0,0,0.15)', border: '1px solid #e2e8f0', zIndex: 50,
                      maxHeight: 200, overflowY: 'auto', marginTop: 4
                    }}>
                      {filteredOrders.map(o => (
                        <div key={o.id} role="option" tabIndex={0} aria-selected={form.order_id === o.id}
                          onClick={() => selectOrder(o)}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectOrder(o); } }}
                          style={{ padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid #f8fafc', fontSize: 13 }}
                          onMouseOver={e => e.currentTarget.style.background = '#f8fafc'}
                          onMouseOut={e => e.currentTarget.style.background = '#fff'}>
                          <div style={{ fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: 8 }}>
                            {o.order_number}
                            {o._returnSource === 'failed' && (
                              <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 6, background: '#fee2e2', color: '#dc2626' }}>FAILED</span>
                            )}
                            {o._lookup && o.status && (
                              <span className="ret-lookup-status-chip">{t('orders.status.' + o.status, { defaultValue: o.status.replace(/_/g, ' ') })}</span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--gray-500)', marginTop: 2, display: 'flex', gap: 12 }}>
                            <span><User size={10} style={{ [isRTL ? 'marginLeft' : 'marginRight']: 3, verticalAlign: 'middle' }} />{o.recipient_name || '—'}</span>
                            <span><Phone size={10} style={{ [isRTL ? 'marginLeft' : 'marginRight']: 3, verticalAlign: 'middle' }} />{o.recipient_phone || '—'}</span>
                          </div>
                        </div>
                      ))}
                      {lookupLoading && (
                        <div className="ret-lookup-more">{t('returns.lookup_searching', 'Searching all orders…')}</div>
                      )}
                    </div>
                  )}
                </div>

                {/* Contact Details Card (auto-populated from selected order) */}
                {selectedOrder && (
                  <div className="span-2" style={{
                    background: '#f8fafc', borderRadius: 12, padding: '14px 18px', border: '1px solid #e2e8f0',
                    display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: 13
                  }}>
                    <div>
                      <span style={{ color: 'var(--gray-500)', fontSize: 11, textTransform: 'uppercase', fontWeight: 700 }}>{t('returns.detail.customer')}</span>
                      <div style={{ fontWeight: 600, color: '#1e293b', marginTop: 2 }}>{selectedOrder.recipient_name || '—'}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--gray-500)', fontSize: 11, textTransform: 'uppercase', fontWeight: 700 }}>{t('returns.detail.phone')}</span>
                      <div style={{ fontWeight: 600, color: '#1e293b', marginTop: 2 }}>{selectedOrder.recipient_phone || '—'}</div>
                    </div>
                    <div style={{ gridColumn: '1/-1' }}>
                      <span style={{ color: 'var(--gray-500)', fontSize: 11, textTransform: 'uppercase', fontWeight: 700 }}>{t('returns.detail.address')}</span>
                      <div style={{ fontWeight: 600, color: '#1e293b', marginTop: 2 }}>{selectedOrder.recipient_address || '—'}</div>
                    </div>
                  </div>
                )}

                {/* Reason */}
                <div className="ret-form-group span-2">
                  <label className="ret-form-label">{t('returns.form.reason')}</label>
                  <select className={`ret-form-select ${formErrors.reason ? 'invalid' : ''}`} value={form.reason}
                          onChange={e => { setForm(f => ({ ...f, reason: e.target.value })); setFormErrors(er => ({ ...er, reason: '' })); }}>
                    <option value="">{t('returns.form.select_reason')}</option>
                    {RETURN_REASONS.map(r => (
                      <option key={r} value={r}>{t('returns.reasons.' + RETURN_REASON_KEYS[r])}</option>
                    ))}
                  </select>
                  {formErrors.reason && <span className="ret-form-error">{formErrors.reason}</span>}
                </div>

                {/* Pickup Address Search */}
                <div className="ret-form-group span-2" ref={addressDropRef} style={{ position: 'relative' }}>
                  <label className="ret-form-label"><MapPin size={12} style={{ verticalAlign: 'middle', [isRTL ? 'marginLeft' : 'marginRight']: 4 }} />{t('returns.pickup_address')}</label>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', [isRTL ? 'right' : 'left']: 12, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input className="ret-form-input"
                      style={{ [isRTL ? 'paddingRight' : 'paddingLeft']: 36 }}
                      placeholder={t('returns.address_placeholder')}
                      value={form.pickup_address}
                      onChange={e => searchAddress(e.target.value)}
                      onFocus={() => addressResults.length && setAddressDropOpen(true)}
                      onKeyDown={e => {
                        if (e.key === 'Escape' && addressDropOpen) { e.preventDefault(); setAddressDropOpen(false); }
                        else if (e.key === 'Enter') e.preventDefault();
                      }}
                    />
                  </div>
                  {addressDropOpen && addressResults.length > 0 && (
                    <div style={{
                      position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', borderRadius: 10,
                      boxShadow: '0 8px 30px rgba(0,0,0,0.15)', border: '1px solid #e2e8f0', zIndex: 50,
                      maxHeight: 180, overflowY: 'auto', marginTop: 4
                    }}>
                      {addressResults.map((r, i) => (
                        <div key={i} onClick={() => {
                          setForm(f => ({ ...f, pickup_address: r.display_name, pickup_lat: parseFloat(r.lat), pickup_lng: parseFloat(r.lon) }));
                          setAddressDropOpen(false);
                        }}
                          style={{ padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid #f8fafc', fontSize: 13, color: '#1e293b' }}
                          onMouseOver={e => e.currentTarget.style.background = '#f8fafc'}
                          onMouseOut={e => e.currentTarget.style.background = '#fff'}>
                          <div style={{ fontWeight: 600 }}>{r.display_name.split(',')[0]}</div>
                          <div style={{ fontSize: 11, color: 'var(--gray-500)', marginTop: 2 }}>{r.display_name.split(',').slice(1, 3).join(',')}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Map Picker */}
                <div className="ret-form-group span-2">
                  <label className="ret-form-label" style={{ fontSize: 11, color: 'var(--gray-500)' }}>
                    {t('returns.tap_to_pick')}
                  </label>
                  <div style={{ borderRadius: 12, overflow: 'hidden', border: '1.5px solid #e2e8f0', height: 200, position: 'relative' }}>
                    <MapContainer
                      center={form.pickup_lat && form.pickup_lng ? [form.pickup_lat, form.pickup_lng] : [25.2048, 55.2708]}
                      zoom={form.pickup_lat ? 15 : 11}
                      style={{ height: '100%', width: '100%' }}
                      scrollWheelZoom={true}
                      doubleClickZoom={false}
                      attributionControl={false}
                    >
                      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      <ClickHandler onClick={(latlng) => handleMapPick(latlng.lat, latlng.lng)} />
                      {form.pickup_lat && form.pickup_lng && <FlyTo center={[form.pickup_lat, form.pickup_lng]} />}
                      {form.pickup_lat && form.pickup_lng && <Marker position={[form.pickup_lat, form.pickup_lng]} />}
                    </MapContainer>
                    {form.pickup_lat && form.pickup_lng && (
                      <div style={{
                        position: 'absolute', bottom: 8, [isRTL ? 'right' : 'left']: 8,
                        background: 'rgba(0,0,0,.7)', color: '#fff', borderRadius: 6,
                        padding: '4px 10px', fontSize: 11, fontWeight: 600, zIndex: 999, backdropFilter: 'blur(4px)'
                      }}>
                        {parseFloat(form.pickup_lat).toFixed(5)}, {parseFloat(form.pickup_lng).toFixed(5)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Pickup Date */}
                <div className="ret-form-group">
                  <label className="ret-form-label">{t('returns.preferred_date')}</label>
                  <input type="date" className="ret-form-input" value={form.pickup_date}
                         onChange={e => setForm(f => ({ ...f, pickup_date: e.target.value }))} />
                </div>

                {/* Notes */}
                <div className="ret-form-group span-2">
                  <label className="ret-form-label">{t('returns.form.notes')}</label>
                  <textarea className="ret-form-textarea" placeholder={t('returns.notes_placeholder')}
                            value={form.notes}
                            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
                </div>
              </div>
            </div>
            <div className="ret-modal-footer">
              <button className="ret-btn-secondary" onClick={closeNewModal}>{t('common.cancel')}</button>
              <button className="ret-btn-primary" onClick={handleSubmit} disabled={saving} data-modal-primary>
                {saving ? t('returns.submitting') : <><Plus size={14} /> {t('returns.submit')}</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {showDetail && (
        <div className="ret-modal-overlay" onClick={() => setShowDetail(null)}>
          <div className="ret-modal" onClick={e => e.stopPropagation()}
            ref={detailModalRef} role="dialog" aria-modal="true" aria-labelledby="ret-detail-title">
            <div className="ret-modal-header">
              <h3 id="ret-detail-title"><Eye size={18} /> {t('returns.modal.detail_title')}</h3>
              <button className="ret-modal-close" onClick={() => setShowDetail(null)}
                title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}><Xmark size={16} /></button>
            </div>
            <div className="ret-modal-body">
              <div className="ret-detail-grid">
                <div className="ret-detail-item">
                  <div className="ret-detail-label">{t("returns.return_id")}</div>
                  <div className="ret-detail-value" style={{ color: '#f97316', fontFamily: 'monospace' }}>RET-{String(showDetail.id).padStart(4, '0')}</div>
                </div>
                <div className="ret-detail-item">
                  <div className="ret-detail-label">{t('returns.detail.status')}</div>
                  <div className="ret-detail-value">
                    <span className={`ret-status ${showDetail.status}`}>
                      <span className="ret-status-dot" />
                      {t('returns.status_labels.' + showDetail.status)}
                    </span>
                  </div>
                </div>
                <div className="ret-detail-item">
                  <div className="ret-detail-label">{t('returns.detail.order')}</div>
                  <div className="ret-detail-value" style={{ fontFamily: 'monospace' }}>{showDetail.order_number || `#${showDetail.order_id}`}</div>
                </div>
                <div className="ret-detail-item">
                  <div className="ret-detail-label">{t("returns.customer")}</div>
                  <div className="ret-detail-value">{showDetail.recipient_name || '—'}</div>
                </div>
                <div className="ret-detail-item ret-detail-wide">
                  <div className="ret-detail-label">{t('returns.detail.reason')}</div>
                  <div className="ret-detail-value">{RETURN_REASON_KEYS[showDetail.reason] ? t('returns.reasons.' + RETURN_REASON_KEYS[showDetail.reason]) : showDetail.reason}</div>
                </div>
                {showDetail.notes && (
                  <div className="ret-detail-item ret-detail-wide">
                    <div className="ret-detail-label">{t('returns.detail.notes')}</div>
                    <div className="ret-detail-value" style={{ fontSize: 13, fontWeight: 400 }}>{showDetail.notes}</div>
                  </div>
                )}
                {showDetail.pickup_address && (
                  <div className="ret-detail-item ret-detail-wide">
                    <div className="ret-detail-label">{t("returns.pickup_address")}</div>
                    <div className="ret-detail-value" style={{ fontSize: 13 }}>{showDetail.pickup_address}</div>
                  </div>
                )}
                {showDetail.return_order_number && (
                  <div className="ret-detail-item ret-detail-wide">
                    <div className="ret-detail-label">{t('returns.detail.pickup_order', 'Pickup order')}</div>
                    <div className="ret-detail-value" style={{ fontSize: 13 }}>
                      <span style={{ fontFamily: 'monospace' }}>{showDetail.return_order_number}</span>
                      {' · '}{t(`orders.status.${showDetail.return_order_status}`)}
                      {showDetail.return_driver_name && <> · {showDetail.return_driver_name}</>}
                    </div>
                  </div>
                )}
                {showDetail.status === 'refunded' && Number(showDetail.refund_amount) > 0 && (
                  <div className="ret-detail-item ret-detail-wide">
                    <div className="ret-detail-label">{t('returns.detail.refund', 'Refund')}</div>
                    <div className="ret-detail-value" style={{ fontSize: 13 }}>
                      {showDetail.refund_by === 'courier'
                        ? t('returns.refund_line_courier', { amount: Number(showDetail.refund_amount).toFixed(2), defaultValue: '{{amount}} refunded by you, recovered at payout' })
                        : t('returns.refund_line_merchant', { amount: Number(showDetail.refund_amount).toFixed(2), defaultValue: '{{amount}} refunded by the merchant' })}
                    </div>
                  </div>
                )}
                <div className="ret-detail-item">
                  <div className="ret-detail-label">{t('returns.detail.requested')}</div>
                  <div className="ret-detail-value" style={{ fontSize: 12 }}>{formatDate(showDetail.created_at)}</div>
                </div>
                {showDetail.resolved_at && (
                  <div className="ret-detail-item">
                    <div className="ret-detail-label">{t('returns.detail.resolved')}</div>
                    <div className="ret-detail-value" style={{ fontSize: 12 }}>{formatDate(showDetail.resolved_at)}</div>
                  </div>
                )}
              </div>
            </div>
            <div className="ret-modal-footer">
              <button className="ret-btn-secondary" onClick={() => setShowDetail(null)}>{t("common.close")}</button>
              {showDetail.status === 'received' && (
                <button className="ret-btn-success" disabled={actionBusy === showDetail.id} onClick={() => openRefund(showDetail)}>
                  <HandCash width={14} height={14} /> {t('returns.refund', 'Refund')}
                </button>
              )}
              {showDetail.status === 'requested' && (
                <>
                  <button className="ret-btn-danger" disabled={actionBusy === showDetail.id}
                    onClick={async () => { if (await handleAction(showDetail, 'rejected')) setShowDetail(null); }}>
                    <Xmark size={14} /> {t('returns.reject')}
                  </button>
                  <button className="ret-btn-success" disabled={actionBusy === showDetail.id}
                    onClick={async () => { if (await handleAction(showDetail, 'approved')) setShowDetail(null); }}>
                    <Check size={14} /> {t('returns.approve')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Refund dialog: the amount and who paid the customer */}
      {refundFor && (
        <div className="ret-modal-overlay" onClick={() => setRefundFor(null)}>
          <div className="ret-modal ret-modal-sm" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="ret-refund-title">
            <div className="ret-modal-header">
              <h3 id="ret-refund-title"><HandCash width={18} height={18} /> {t('returns.refund_title', { ret: `RET-${String(refundFor.id).padStart(4, '0')}`, defaultValue: 'Refund for {{ret}}' })}</h3>
              <button className="ret-modal-close" onClick={() => setRefundFor(null)} title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}><Xmark size={16} /></button>
            </div>
            <div className="ret-modal-body">
              {refundError && <div className="ret-form-error ret-refund-error" role="alert">{refundError}</div>}
              <div className="ret-form-group">
                <label className="ret-form-label" htmlFor="ret-refund-amount">{t('returns.refund_amount', 'Amount refunded to the customer')}</label>
                <input id="ret-refund-amount" type="number" min="0.01" step="0.01" className="ret-form-input" value={refundForm.amount}
                  onChange={e => setRefundForm(f => ({ ...f, amount: e.target.value }))} />
                {refundFor.payment_method === 'cod' && Number(refundFor.cod_amount) > 0 && (
                  <span className="ret-form-hint">{t('returns.refund_cod_hint', { amount: Number(refundFor.cod_amount).toFixed(2), defaultValue: 'The customer paid {{amount}} cash on delivery.' })}</span>
                )}
              </div>
              <fieldset className="ret-refund-by">
                <legend className="ret-form-label">{t('returns.refund_by', 'Who refunded the customer?')}</legend>
                <label className={`ret-refund-option${refundForm.by === 'merchant' ? ' on' : ''}`}>
                  <input type="radio" name="ret-refund-by" checked={refundForm.by === 'merchant'} onChange={() => setRefundForm(f => ({ ...f, by: 'merchant' }))} />
                  <span>
                    <strong>{t('returns.refund_by_merchant', 'The merchant')}</strong>
                    <span>{t('returns.refund_by_merchant_desc', 'Recorded only. No money moves in your books.')}</span>
                  </span>
                </label>
                <label className={`ret-refund-option${refundForm.by === 'courier' ? ' on' : ''}${refundFor.payment_method !== 'cod' ? ' disabled' : ''}`}>
                  <input type="radio" name="ret-refund-by" disabled={refundFor.payment_method !== 'cod'} checked={refundForm.by === 'courier'} onChange={() => setRefundForm(f => ({ ...f, by: 'courier' }))} />
                  <span>
                    <strong>{t('returns.refund_by_courier', 'We did, in cash')}</strong>
                    <span>{refundFor.payment_method === 'cod'
                      ? t('returns.refund_by_courier_desc', 'Leaves your wallet balance now and comes off the merchant’s next payout.')
                      : t('returns.refund_by_courier_prepaid', 'Only for cash on delivery orders. The merchant refunds prepaid ones.')}</span>
                  </span>
                </label>
              </fieldset>
            </div>
            <div className="ret-modal-footer">
              <button className="ret-btn-secondary" onClick={() => setRefundFor(null)}>{t('common.cancel')}</button>
              <button className="ret-btn-success" disabled={actionBusy === refundFor.id} onClick={submitRefund}>
                <Check size={14} /> {t('returns.refund_confirm', 'Record refund')}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
