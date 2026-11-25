import { useState, useEffect, useCallback, useMemo, useContext, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Package, DeliveryTruck, MapPin, Clock, Check, Xmark,
  Eye, Copy, NavArrowRight, ArrowDown, ArrowUp, Calendar,
  User, Phone, Mail, Cube, WarningCircle, RefreshDouble,
  Map, Timer, CreditCard, EditPencil, OpenNewWindow, ShareAndroid,
} from 'iconoir-react';
import { api } from '../lib/api';
import './ShipmentTracking.css';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../context/AuthContext';
import ShipmentTimeline, { EtaNotice, parseServerDate } from '../components/tracking/ShipmentTimeline';
import { payLabel } from '../lib/paymentMethods';

const FINAL_STATUSES = ['delivered', 'failed', 'returned', 'cancelled'];
const LIVE_STATUSES = ['picked_up', 'in_transit', 'out_for_delivery'];
const STATUS_LABELS = {
  pending: 'Pending', confirmed: 'Confirmed', assigned: 'Assigned', accepted: 'Accepted',
  picked_up: 'Picked Up', in_transit: 'In Transit', out_for_delivery: 'Out for Delivery', delivered: 'Delivered',
  failed: 'Failed', returned: 'Returned', cancelled: 'Cancelled',
  pickup_assigned: 'Assigned Pickup', delivery_assigned: 'Assigned Delivery',
};
const STATUS_ICONS = {
  pending: Clock, confirmed: Check, assigned: User, accepted: Check, picked_up: Cube,
  in_transit: DeliveryTruck, out_for_delivery: DeliveryTruck, delivered: Check, failed: Xmark,
  returned: ArrowDown, cancelled: Xmark, pickup_assigned: User, delivery_assigned: User,
};
const STATUS_COLORS = {
  pending: '#94a3b8', confirmed: '#2563eb', assigned: '#7c3aed', accepted: '#1565C0',
  picked_up: '#be185d', in_transit: '#0369a1', out_for_delivery: '#c2410c', delivered: '#16a34a',
  failed: '#dc2626', returned: '#ea580c', cancelled: '#64748b',
  pickup_assigned: '#7e22ce', delivery_assigned: '#4338ca',
};

function getProgressPercent(status) {
  const map = { pending: 10, confirmed: 25, assigned: 40, accepted: 45, pickup_assigned: 40, picked_up: 55, in_transit: 70, delivery_assigned: 77, out_for_delivery: 85, delivered: 100, failed: 80, returned: 90, cancelled: 0 };
  return map[status] || 0;
}

const DATE_OPTS = { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' };

// created_at is already shifted to local (Dubai) time by the API
function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-US', DATE_OPTS);
}

// status-log / *_at columns are raw UTC DATETIMEs — convert to the viewer's time
function formatUtc(d) {
  const date = parseServerDate(d);
  return date ? date.toLocaleDateString('en-US', DATE_OPTS) : '—';
}

export default function ShipmentTracking() {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.dir() === 'rtl';
  const navigate = useNavigate();
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const [orders, setOrders] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderDetail, setOrderDetail] = useState(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [quickTrack, setQuickTrack] = useState('');
  const [quickResult, setQuickResult] = useState(null);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickError, setQuickError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [toasts, setToasts] = useState([]);
  const quickInputRef = useRef(null);
  const limit = 30;

  const showToast = useCallback((msg, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, msg, type }]);
    setTimeout(() => setToasts(prev => prev.filter(x => x.id !== id)), 3000);
  }, []);

  const statusLabel = (s) => t('shipmentTracking.status.' + s, STATUS_LABELS[s] || s);

  const writeClipboard = async (text, okMsg) => {
    try {
      if (!text) throw new Error('nothing to copy');
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
    } catch {
      showToast(t('shipmentTracking.copy_failed', 'Could not copy to the clipboard. Please copy it manually.'), 'error');
    }
  };

  const copyPublicLink = (token) => {
    if (!token) { showToast(t('shipmentTracking.copy_failed', 'Could not copy to the clipboard. Please copy it manually.'), 'error'); return; }
    writeClipboard(`${window.location.origin}/track/${encodeURIComponent(token)}`, t('shipmentTracking.link_copied'));
  };

  const openPublicTracking = (token) => {
    if (!token) return;
    window.open(`/track/${encodeURIComponent(token)}`, '_blank', 'noopener');
  };

  const doQuickTrack = async () => {
    const q = quickTrack.trim();
    if (!q) {
      setQuickError(t('shipmentTracking.enter_token_first', 'Enter a tracking token or order number first.'));
      quickInputRef.current?.focus();
      return;
    }
    setQuickLoading(true);
    setQuickResult(null);
    setQuickError('');
    try {
      let token = q;
      let res = await api.get(`/tracking/${encodeURIComponent(q)}`);
      if (!res?.success) {
        // Not a tracking token — try it as one of this tenant's order numbers
        const lookup = await api.get(`/tracking?order_number=${encodeURIComponent(q)}`);
        if (lookup?.success && lookup.data?.tracking_token) {
          token = lookup.data.tracking_token;
          res = await api.get(`/tracking/${encodeURIComponent(token)}`);
        }
      }
      if (res?.success && res.data) {
        // the public tracking payload omits the token — keep the one we looked up for Copy Link / Live Track
        setQuickResult({ ...res.data, tracking_token: res.data.tracking_token || token });
      } else {
        setQuickError(t('shipmentTracking.no_match', 'No shipment matches this tracking token or order number. Check it and try again.'));
      }
    } catch {
      setQuickError(t('shipmentTracking.quick_track_failed', 'Could not reach the tracking service. Check your connection and try again.'));
    } finally { setQuickLoading(false); }
  };

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit });
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      const [ordersRes, statsRes] = await Promise.all([
        api.get(`/orders?${params}`),
        api.get('/orders/stats')
      ]);
      if (!ordersRes?.success) throw new Error(ordersRes?.message || 'Failed to load orders');
      setOrders(ordersRes?.data || []);
      setTotal(ordersRes?.pagination?.total || 0);
      setStats(statsRes?.data || {});
      setLoadError(false);
    } catch (err) { console.error(err); setLoadError(true); }
    finally { setLoading(false); }
  }, [search, statusFilter, page]);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  const openDrawer = async (order) => {
    setSelectedOrder(order);
    setDrawerLoading(true);
    try {
      const res = await api.get(`/orders/${order.id}`);
      setOrderDetail(res?.success === false ? null : (res?.data || null)); // null → "Unable to load" + Retry
    } catch (err) { console.error(err); setOrderDetail(null); }
    finally { setDrawerLoading(false); }
  };

  const closeDrawer = () => { setSelectedOrder(null); setOrderDetail(null); };

  useEffect(() => {
    if (!selectedOrder) return;
    const onKey = (e) => { if (e.key === 'Escape') closeDrawer(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedOrder]);

  const tabCounts = useMemo(() => {
    const s = stats;
    return {
      all: parseInt(s.total || 0),
      active: parseInt(s.picked_up || 0) + parseInt(s.in_transit || 0) + parseInt(s.out_for_delivery || 0) + parseInt(s.assigned || 0)
        + parseInt(s.pickup_assigned || 0) + parseInt(s.delivery_assigned || 0),
      delivered: parseInt(s.delivered || 0),
      failed: parseInt(s.failed || 0) + parseInt(s.returned || 0),
      pending: parseInt(s.pending || 0) + parseInt(s.confirmed || 0),
    };
  }, [stats]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setPage(1);
    const tabStatusMap = { all: '', active: '', delivered: 'delivered', failed: '', pending: '' };
    // For active/failed/pending we'll do client-side or use status param
    if (tab === 'active') setStatusFilter('in_transit');
    else if (tab === 'failed') setStatusFilter('failed');
    else if (tab === 'pending') setStatusFilter('pending');
    else if (tab === 'delivered') setStatusFilter('delivered');
    else setStatusFilter('');
  };

  const copyToClipboard = (text) => writeClipboard(text, t('shipmentTracking.copied_clipboard'));

  const totalPages = Math.ceil(total / limit);

  const statCards = [
    { label: t('shipmentTracking.stats.total'), value: stats.total || 0, color: 'primary', bg: '#fff7ed', iconColor: '#f97316', icon: Package },
    { label: t('shipmentTracking.stats.in_transit'), value: parseInt(stats.in_transit || 0) + parseInt(stats.delivery_assigned || 0) + parseInt(stats.out_for_delivery || 0) + parseInt(stats.picked_up || 0), color: 'warning', bg: '#fef3c7', iconColor: '#d97706', icon: DeliveryTruck },
    { label: t('shipmentTracking.stats.delivered'), value: stats.delivered || 0, color: 'success', bg: '#dcfce7', iconColor: '#16a34a', icon: Check },
    { label: t('shipmentTracking.stats.failed_returned'), value: parseInt(stats.failed || 0) + parseInt(stats.returned || 0), color: 'danger', bg: '#fee2e2', iconColor: '#ef4444', icon: WarningCircle },
    { label: t('shipmentTracking.stats.today'), value: stats.today || 0, color: 'info', bg: '#eff6ff', iconColor: '#2563eb', icon: Calendar },
  ];

  return (
    <div className="trk-page">
      {/* Toast Notifications */}
      <div role="status" aria-live="polite" style={{ position: 'fixed', top: 24, [isRTL?'left':'right']: 24, zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 10, pointerEvents: 'none' }}>
        {toasts.map(toast => (
          <div key={toast.id} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '12px 18px',
            borderRadius: 12, fontWeight: 600, fontSize: 14, minWidth: 260,
            boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
            background: toast.type === 'success' ? '#16a34a' : '#dc2626',
            color: '#fff', animation: 'slideInRight 0.3s ease',
          }}>
            {toast.type === 'success' ? <Check width={16} height={16} /> : <WarningCircle width={16} height={16} />}
            {toast.msg}
          </div>
        ))}
      </div>
      <style>{`@keyframes slideInRight{from{opacity:0;transform:translateX(${isRTL ? '-40px' : '40px'})}to{opacity:1;transform:translateX(0)}}`}</style>

      {/* Hero */}
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><MapPin size={26} /></div>
          <div>
            <h1 className="module-hero-title">{t("shipmentTracking.title")}</h1>
            <p className="module-hero-sub">{t('shipmentTracking.subtitle')}</p>
          </div>
        </div>
        <div className="module-hero-actions">
          <button className="module-btn module-btn-outline" onClick={() => navigate('/dispatch')}>
            <Map size={16} /> {t('shipmentTracking.dispatch_map')}
          </button>
          <button className="module-btn module-btn-outline" onClick={loadOrders}>
            <RefreshDouble size={16} /> {t('shipmentTracking.refresh')}
          </button>
        </div>
      </div>

      {/* Quick Track */}
      <div style={{
        background: 'linear-gradient(135deg, #1e293b, #334155)', borderRadius: 16, padding: 20,
        marginBottom: 24, display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, color: '#fff' }}>
          <Search width={18} height={18} aria-hidden="true" />
          <label htmlFor="trk-quick-input" style={{ fontWeight: 800, fontSize: 16, margin: 0 }}>{t("shipmentTracking.quick_track")}</label>
          <span style={{ fontSize: 12, color: '#94a3b8', marginInlineStart: 4 }}>{t('shipmentTracking.enter_token_or_order', 'Enter a tracking token or order number to get instant status')}</span>
        </div>
        <form role="search" style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); doQuickTrack(); }}>
          <input
            id="trk-quick-input"
            ref={quickInputRef}
            value={quickTrack} onChange={e => { setQuickTrack(e.target.value); if (quickError) setQuickError(''); }}
            placeholder={t("shipmentTracking.paste_token")}
            aria-invalid={quickError ? 'true' : undefined}
            aria-describedby={quickError ? 'trk-quick-error' : undefined}
            autoComplete="off" spellCheck={false}
            style={{
              flex: 1, minWidth: 0, padding: '12px 16px', borderRadius: 10,
              border: `1px solid ${quickError ? '#f87171' : 'rgba(255,255,255,0.15)'}`,
              background: 'rgba(255,255,255,0.08)', color: '#fff', fontSize: 14, fontFamily: 'monospace',
            }}
          />
          <button type="submit" disabled={quickLoading} aria-busy={quickLoading || undefined}
            style={{
              padding: '12px 24px', borderRadius: 10, border: 'none',
              background: '#f97316', color: '#fff', fontWeight: 700, fontSize: 14, cursor: quickLoading ? 'wait' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
            }}>
            {quickLoading ? t('shipmentTracking.tracking_loading') : <><Search width={14} height={14} aria-hidden="true" /> {t('shipmentTracking.track_btn')}</>}
          </button>
        </form>
        {quickError && (
          <div id="trk-quick-error" role="alert" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#fecaca', fontSize: 13, fontWeight: 600 }}>
            <WarningCircle width={15} height={15} aria-hidden="true" style={{ flexShrink: 0 }} /> {quickError}
          </div>
        )}

        {/* Quick Track Result */}
        {quickResult && (
          <div aria-live="polite" style={{
            background: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 16, marginTop: 4,
            border: '1px solid rgba(255,255,255,0.1)', animation: 'slideInRight 0.3s ease',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <span style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>{quickResult.order_number}</span>
                <span style={{
                  display: 'inline-block', padding: '3px 10px', borderRadius: 8,
                  fontSize: 11, fontWeight: 700, textTransform: 'uppercase',
                  background: (STATUS_COLORS[quickResult.status] || '#94a3b8') + '30',
                  color: STATUS_COLORS[quickResult.status] || '#fff',
                }}>
                  {statusLabel(quickResult.status)}
                </span>
                {LIVE_STATUSES.includes(quickResult.status) && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: '#fde68a' }}>
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: '#f59e0b' }} />
                    {t('trackingPublic.driver_en_route')}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => copyPublicLink(quickResult.tracking_token)}
                  style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '8px 12px', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                  <Copy width={14} height={14} aria-hidden="true" /> {t('shipmentTracking.copy_link')}
                </button>
                <button type="button" onClick={() => openPublicTracking(quickResult.tracking_token)}
                  style={{ background: '#f97316', border: 'none', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, boxShadow: '0 2px 10px rgba(249,115,22,0.35)' }}>
                  <OpenNewWindow width={14} height={14} aria-hidden="true" /> {t('shipmentTracking.live_track')}
                </button>
              </div>
            </div>
            {!FINAL_STATUSES.includes(quickResult.status) && quickResult.eta && (
              <EtaNotice eta={quickResult.eta} theme="dark" className="trk-quick-eta" />
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                <div style={{ fontWeight: 600, marginBottom: 2 }}>{t('shipmentTracking.recipient')}</div>
                <div style={{ color: '#fff', fontWeight: 700 }}>{quickResult.recipient_name || '—'}</div>
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                <div style={{ fontWeight: 600, marginBottom: 2 }}>{t('shipmentTracking.driver_label')}</div>
                <div style={{ color: '#fff', fontWeight: 700 }}>{quickResult.driver_name || t('shipmentTracking.unassigned')}</div>
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                <div style={{ fontWeight: 600, marginBottom: 2 }}>{t('shipmentTracking.area')}</div>
                <div style={{ color: '#fff', fontWeight: 700 }}>{quickResult.recipient_area || quickResult.recipient_emirate || '—'}</div>
              </div>
            </div>
            {/* Status timeline */}
            <ShipmentTimeline
              className="trk-quick-timeline"
              variant="horizontal" theme="dark"
              status={quickResult.status}
              timeline={quickResult.timeline}
              statusLogs={quickResult.status_logs}
              pickedUpAt={quickResult.picked_up_at}
            />
          </div>
        )}
      </div>

      {/* Stats */}
      <div className="trk-stats-grid">
        {statCards.map((s, i) => (
          <div key={i} className={`trk-stat-card ${s.color}`}>
            <div className="trk-stat-card-row">
              <div className="trk-stat-icon" style={{ background: s.bg }}>
                <s.icon size={22} color={s.iconColor} />
              </div>
              <div className="trk-stat-body">
                <span className="trk-stat-val">{s.value}</span>
                <span className="trk-stat-lbl">{s.label}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="trk-tabs">
        {[
          { key: 'all', label: t('shipmentTracking.tabs.all'), count: tabCounts.all },
          { key: 'active', label: t('shipmentTracking.tabs.active'), count: tabCounts.active },
          { key: 'delivered', label: t('shipmentTracking.tabs.delivered'), count: tabCounts.delivered },
          { key: 'failed', label: t('shipmentTracking.tabs.failed'), count: tabCounts.failed },
          { key: 'pending', label: t('shipmentTracking.tabs.pending'), count: tabCounts.pending },
        ].map(tab => (
          <button key={tab.key} className={`trk-tab ${activeTab === tab.key ? 'active' : ''}`} onClick={() => handleTabChange(tab.key)}>
            {tab.label}
            <span className="trk-tab-badge">{tab.count}</span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="trk-filters">
        <div className="trk-search-wrap">
          <Search size={16} className="trk-search-icon" />
          <input className="trk-search-input" placeholder={t('shipmentTracking.search_placeholder')}
                 value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        </div>
      </div>

      {/* Loading */}
      {loading ? (
        <div className="trk-spinner" />
      ) : loadError ? (
        <div className="trk-empty" role="alert">
          <div className="trk-empty-icon" style={{ background: '#fee2e2', color: '#dc2626' }}><WarningCircle size={28} aria-hidden="true" /></div>
          <h3>{t('shipmentTracking.load_failed', 'Could not load shipments')}</h3>
          <p>{t('shipmentTracking.please_try_again')}</p>
          <button type="button" className="module-btn module-btn-outline on-light" style={{ marginTop: 12 }} onClick={loadOrders}>
            <RefreshDouble size={16} aria-hidden="true" /> {t('common.retry')}
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="trk-empty">
          <div className="trk-empty-icon"><Package size={28} /></div>
          <h3>{t("shipmentTracking.no_shipments")}</h3>
          <p>{t('shipmentTracking.try_adjusting')}</p>
        </div>
      ) : (
        <>
          {/* Table */}
          <div className="trk-table-wrap">
            <table className="trk-table">
              <thead>
                <tr>
                  <th>{t('shipmentTracking.col.order_num')}</th>
                  <th>{t('shipmentTracking.col.tracking')}</th>
                  <th>{t('shipmentTracking.col.recipient')}</th>
                  <th>{t('shipmentTracking.col.status')}</th>
                  <th>{t("shipmentTracking.progress")}</th>
                  <th>{t('shipmentTracking.col.driver')}</th>
                  <th>{t('shipmentTracking.col.zone')}</th>
                  <th>{t('shipmentTracking.col.payment')}</th>
                  <th>{t('shipmentTracking.col.created')}</th>
                  <th>{t('shipmentTracking.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map(order => {
                  const StatusIcon = STATUS_ICONS[order.status] || Clock;
                  const pct = getProgressPercent(order.status);
                  const barColor = order.status === 'delivered' ? 'green' : ['failed','returned','cancelled'].includes(order.status) ? 'red' : 'orange';
                  return (
                    <tr key={order.id} onClick={() => openDrawer(order)}>
                      <td>
                        <span className="trk-order-num">{order.order_number}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span style={{ fontSize: 12, color: '#64748b', fontFamily: 'monospace' }}>
                            {order.tracking_token?.substring(0, 8)}...
                          </span>
                          <button type="button" className="trk-copy-btn" onClick={e => { e.stopPropagation(); copyToClipboard(order.tracking_token); }} title={t('shipmentTracking.copy_token')} aria-label={t('shipmentTracking.copy_token')}>
                            <Copy size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                      <td>
                        <div className="trk-recipient-cell">
                          <span className="trk-recipient-name">{order.recipient_name}</span>
                          <span className="trk-recipient-addr">{order.recipient_address}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`trk-status ${order.status}`}>
                          <span className="trk-status-dot" />
                          {statusLabel(order.status)}
                        </span>
                      </td>
                      <td>
                        <div className="trk-progress-wrap" style={{ width: 80 }}>
                          <div className={`trk-progress-bar ${barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td style={{ fontSize: 12, color: order.driver_name ? '#1e293b' : '#94a3b8' }}>
                        {order.driver_name || t('shipmentTracking.unassigned')}
                      </td>
                      <td style={{ fontSize: 12, color: '#64748b' }}>{order.zone_name || '—'}</td>
                      <td>
                        <span style={{ fontSize: 11, fontWeight: 600, color: order.payment_method === 'cod' ? '#d97706' : '#2563eb' }}>
                          {payLabel(t, order.payment_method) || t('shipmentTracking.na')}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>
                        {formatDate(order.created_at)}
                      </td>
                      <td>
                        <div className="trk-actions" onClick={e => e.stopPropagation()}>
                          <button type="button" className="trk-action-btn view" onClick={() => openDrawer(order)} title={t('shipmentTracking.view_details')} aria-label={t('shipmentTracking.view_details')}>
                            <Eye size={14} aria-hidden="true" />
                          </button>
                          <button type="button" className="trk-action-btn" onClick={() => copyPublicLink(order.tracking_token)} title={t('shipmentTracking.copy_public_link')} aria-label={t('shipmentTracking.copy_public_link')}
                            style={{ background: '#f0fdf4', color: '#16a34a' }}>
                            <ShareAndroid size={14} aria-hidden="true" />
                          </button>
                          <button type="button" className="trk-action-btn" onClick={() => openPublicTracking(order.tracking_token)} title={t('shipmentTracking.open_tracking')} aria-label={t('shipmentTracking.open_tracking')}
                            style={{ background: '#eff6ff', color: '#2563eb' }}>
                            <OpenNewWindow size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="trk-pagination">
              <button className="trk-page-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{t('shipmentTracking.previous')}</button>
              <span className="trk-page-info">{t('shipmentTracking.page_info', { page, totalPages, total })}</span>
              <button className="trk-page-btn" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>{t("common.next")}</button>
            </div>
          )}
        </>
      )}

      {/* Detail Drawer */}
      {selectedOrder && (
        <>
          <div className="trk-drawer-overlay" onClick={closeDrawer} />
          <div className="trk-drawer" role="dialog" aria-labelledby="trk-drawer-title">
            <div className="trk-drawer-header">
              <h3 id="trk-drawer-title"><Package size={20} aria-hidden="true" /> {t('shipmentTracking.drawer.title')}</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {selectedOrder.tracking_token && (
                  <>
                    <button type="button" onClick={() => copyPublicLink(selectedOrder.tracking_token)}
                      style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: '#16a34a' }}>
                      <Copy size={12} aria-hidden="true" /> {t('shipmentTracking.copy_link')}
                    </button>
                    <button type="button" onClick={() => openPublicTracking(selectedOrder.tracking_token)}
                      style={{ background: '#f97316', border: 'none', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: '#fff' }}>
                      <OpenNewWindow size={12} aria-hidden="true" /> {t('shipmentTracking.live_track')}
                    </button>
                  </>
                )}
                <button type="button" className="trk-drawer-close" onClick={closeDrawer} title={t('common.close')} aria-label={t('common.close')}><Xmark size={18} aria-hidden="true" /></button>
              </div>
            </div>
            <div className="trk-drawer-body">
              {drawerLoading ? (
                <div className="trk-spinner" />
              ) : orderDetail ? (
                <>
                  {/* Order Info */}
                  <div className="trk-detail-section">
                    <div className="trk-detail-section-title"><Package size={14} /> {t('shipmentTracking.section.order_info')}</div>
                    <div className="trk-detail-grid">
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t("shipmentTracking.order_number")}</div>
                        <div className="trk-detail-value" style={{ fontFamily: 'monospace', color: '#f97316' }}>
                          {orderDetail.order_number}
                        </div>
                      </div>
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.status_label')}</div>
                        <div className="trk-detail-value">
                          <span className={`trk-status ${orderDetail.status}`}>
                            <span className="trk-status-dot" />
                            {statusLabel(orderDetail.status)}
                          </span>
                        </div>
                      </div>
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.tracking_token')}</div>
                        <div className="trk-detail-value" style={{ fontSize: 12, fontFamily: 'monospace', display: 'flex', alignItems: 'center', gap: 6, overflowWrap: 'anywhere' }}>
                          {orderDetail.tracking_token}
                          <button type="button" className="trk-copy-btn" onClick={() => copyToClipboard(orderDetail.tracking_token)} title={t('shipmentTracking.copy_token')} aria-label={t('shipmentTracking.copy_token')}><Copy size={12} aria-hidden="true" /></button>
                        </div>
                      </div>
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.type_label')}</div>
                        <div className="trk-detail-value" style={{ textTransform: 'capitalize' }}>{orderDetail.order_type}</div>
                      </div>
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.payment')}</div>
                        <div className="trk-detail-value">{payLabel(t, orderDetail.payment_method)}</div>
                      </div>
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t("shipmentTracking.cod_amount")}</div>
                        <div className="trk-detail-value">{cur} {parseFloat(orderDetail.cod_amount || 0).toFixed(2)}</div>
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="trk-detail-section">
                    <div className="trk-detail-section-title"><Timer size={14} /> {t('shipmentTracking.section.progress')}</div>
                    <div style={{ background: '#f8fafc', borderRadius: 12, padding: 16, border: '1px solid #f1f5f9' }}>
                      {!FINAL_STATUSES.includes(orderDetail.status) && (orderDetail.eta || orderDetail.estimated_delivery_at) && (
                        <EtaNotice eta={orderDetail.eta || orderDetail.estimated_delivery_at} className="trk-drawer-eta" />
                      )}
                      <ShipmentTimeline
                        status={orderDetail.status}
                        timeline={orderDetail.timeline}
                        statusLogs={orderDetail.status_logs}
                        pickedUpAt={orderDetail.picked_up_at}
                      />
                    </div>
                  </div>

                  {/* Recipient */}
                  <div className="trk-detail-section">
                    <div className="trk-detail-section-title"><User size={14} /> {t('shipmentTracking.recipient')}</div>
                    <div className="trk-detail-grid">
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.name_label')}</div>
                        <div className="trk-detail-value">{orderDetail.recipient_name}</div>
                      </div>
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.phone_label')}</div>
                        <div className="trk-detail-value"><bdi dir="ltr">{orderDetail.recipient_phone}</bdi></div>
                      </div>
                      <div className="trk-detail-item trk-detail-wide">
                        <div className="trk-detail-label">{t('shipmentTracking.address_label')}</div>
                        <div className="trk-detail-value" style={{ fontSize: 13 }}>
                          {orderDetail.recipient_address}
                          {orderDetail.recipient_area && `, ${orderDetail.recipient_area}`}
                          {orderDetail.recipient_emirate && ` — ${orderDetail.recipient_emirate}`}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Driver */}
                  {orderDetail.driver_name && (
                    <div className="trk-detail-section">
                      <div className="trk-detail-section-title"><DeliveryTruck size={14} /> {t('shipmentTracking.section.driver')}</div>
                      <div className="trk-detail-grid">
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.name_label')}</div>
                          <div className="trk-detail-value">{orderDetail.driver_name}</div>
                        </div>
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.phone_label')}</div>
                          <div className="trk-detail-value"><bdi dir="ltr">{orderDetail.driver_phone || '—'}</bdi></div>
                        </div>
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.vehicle_label')}</div>
                          <div className="trk-detail-value" style={{ textTransform: 'capitalize' }}>{orderDetail.vehicle_type || '—'}</div>
                        </div>
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.plate')}</div>
                          <div className="trk-detail-value">{orderDetail.vehicle_plate || '—'}</div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Packages */}
                  {orderDetail.packages?.length > 0 && (
                    <div className="trk-detail-section">
                      <div className="trk-detail-section-title">
                        <Package size={14} /> {t('shipmentTracking.section.packages', { defaultValue: 'Packages' })}
                        <span style={{ marginInlineStart: 8, padding: '2px 8px', borderRadius: 8, fontSize: 11, fontWeight: 700, background: '#fff7ed', color: '#f97316' }}>
                          {orderDetail.packages.filter(p => p.status === 'delivered').length}/{orderDetail.packages.length}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {orderDetail.packages.map(pkg => {
                          const pkgColor = STATUS_COLORS[pkg.status] || '#94a3b8';
                          return (
                            <div key={pkg.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#f8fafc', borderRadius: 10, padding: '10px 14px', border: '1px solid #f1f5f9' }}>
                              <div>
                                <div style={{ fontWeight: 700, fontSize: 13, fontFamily: 'monospace', color: '#334155' }}>{pkg.barcode}</div>
                                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                                  {pkg.recipient_name || orderDetail.recipient_name}
                                  {pkg.weight ? ` • ${pkg.weight} kg` : ''}
                                  {pkg.description ? ` • ${pkg.description}` : ''}
                                </div>
                              </div>
                              <span style={{ padding: '3px 10px', borderRadius: 8, fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: '#fff', background: pkgColor }}>
                                {t('shipmentTracking.status.' + pkg.status, { defaultValue: pkg.status })}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Timestamps */}
                  <div className="trk-detail-section">
                    <div className="trk-detail-section-title"><Clock size={14} /> {t('shipmentTracking.section.timestamps')}</div>
                    <div className="trk-detail-grid">
                      <div className="trk-detail-item">
                        <div className="trk-detail-label">{t('shipmentTracking.created_label')}</div>
                        <div className="trk-detail-value" style={{ fontSize: 12 }}>{formatDate(orderDetail.created_at)}</div>
                      </div>
                      {orderDetail.picked_up_at && (
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.timestamp.picked_up')}</div>
                          <div className="trk-detail-value" style={{ fontSize: 12 }}>{formatUtc(orderDetail.picked_up_at)}</div>
                        </div>
                      )}
                      {orderDetail.in_transit_at && (
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.timestamp.in_transit')}</div>
                          <div className="trk-detail-value" style={{ fontSize: 12 }}>{formatUtc(orderDetail.in_transit_at)}</div>
                        </div>
                      )}
                      {orderDetail.out_for_delivery_at && (
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.timestamp.out_for_delivery', 'Out for delivery')}</div>
                          <div className="trk-detail-value" style={{ fontSize: 12 }}>{formatUtc(orderDetail.out_for_delivery_at)}</div>
                        </div>
                      )}
                      {orderDetail.delivered_at && (
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.timestamp.delivered')}</div>
                          <div className="trk-detail-value" style={{ fontSize: 12, color: '#16a34a' }}>{formatUtc(orderDetail.delivered_at)}</div>
                        </div>
                      )}
                      {orderDetail.failed_at && (
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.timestamp.failed')}</div>
                          <div className="trk-detail-value" style={{ fontSize: 12, color: '#ef4444' }}>{formatUtc(orderDetail.failed_at)}</div>
                        </div>
                      )}
                      {orderDetail.returned_at && (
                        <div className="trk-detail-item">
                          <div className="trk-detail-label">{t('shipmentTracking.timestamp.returned')}</div>
                          <div className="trk-detail-value" style={{ fontSize: 12, color: '#c62828' }}>{formatUtc(orderDetail.returned_at)}</div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Status Timeline */}
                  {orderDetail.status_logs?.length > 0 && (
                    <div className="trk-detail-section">
                      <div className="trk-detail-section-title"><Clock size={14} /> {t('shipmentTracking.section.timeline')}</div>
                      <div className="trk-timeline">
                        {orderDetail.status_logs.map((log, i) => {
                          const LogIcon = STATUS_ICONS[log.status] || Clock;
                          return (
                            <div key={i} className="trk-timeline-item">
                              <div className="trk-timeline-line" />
                              <div className={`trk-timeline-dot ${log.status}`}>
                                <LogIcon size={16} />
                              </div>
                              <div className="trk-timeline-content">
                                <div className="trk-timeline-title">{statusLabel(log.status)}</div>
                                {log.note && <div className="trk-timeline-note">{log.note}</div>}
                                <div className="trk-timeline-meta">
                                  <span><Clock size={10} /> {formatUtc(log.created_at)}</span>
                                  {log.changed_by_name && <span><User size={10} /> {log.changed_by_name}</span>}
                                  {log.lat && log.lng && <span><MapPin size={10} /> {parseFloat(log.lat).toFixed(4)}, {parseFloat(log.lng).toFixed(4)}</span>}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Proof of Delivery */}
                  {orderDetail.status === 'delivered' && (
                    <div className="trk-pod-section">
                      <div className="trk-pod-title"><Check size={16} /> {t('shipmentTracking.section.pod')}</div>
                      {orderDetail.pod_photos?.length > 0 ? (
                        <div className="trk-pod-photos">
                          {orderDetail.pod_photos.map((photo, i) => (
                            <img key={i} src={photo} alt={`POD ${i + 1}`} className="trk-pod-photo" />
                          ))}
                        </div>
                      ) : (
                        <p style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>{t("shipmentTracking.no_photos")}</p>
                      )}
                      <div className="trk-pod-sig">
                        <div>
                          <div className="trk-pod-sig-label">{t('shipmentTracking.pod.signed_by')}</div>
                          <div className="trk-pod-sig-name">{orderDetail.pod_signer || orderDetail.recipient_name}</div>
                        </div>
                        <span style={{ fontSize: 11, color: '#94a3b8', marginInlineStart: 'auto' }}>
                          {formatUtc(orderDetail.delivered_at)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Items */}
                  {orderDetail.items?.length > 0 && (
                    <div className="trk-detail-section" style={{ marginTop: 20 }}>
                      <div className="trk-detail-section-title"><Cube size={14} /> {t('shipmentTracking.section.items', { count: orderDetail.items.length })}</div>
                      <div className="trk-table-wrap">
                        <table className="trk-table">
                          <thead>
                            <tr><th>{t('shipmentTracking.items_col.item')}</th><th>{t('shipmentTracking.items_col.qty')}</th><th>{t('shipmentTracking.items_col.weight')}</th><th>{t('shipmentTracking.items_col.price')}</th></tr>
                          </thead>
                          <tbody>
                            {orderDetail.items.map((item, i) => (
                              <tr key={i} style={{ cursor: 'default' }}>
                                <td style={{ fontWeight: 600 }}>{item.name}</td>
                                <td>{item.quantity}</td>
                                <td>{item.weight_kg ? `${item.weight_kg} kg` : '—'}</td>
                                <td>{cur} {parseFloat(item.unit_price || 0).toFixed(2)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Special Instructions */}
                  {orderDetail.special_instructions && (
                    <div className="trk-detail-section" style={{ marginTop: 16 }}>
                      <div className="trk-detail-section-title"><WarningCircle size={14} /> {t('shipmentTracking.section.instructions')}</div>
                      <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: 14, fontSize: 13, color: '#92400e' }}>
                        {orderDetail.special_instructions}
                      </div>
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div style={{ display: 'flex', gap: 8, marginTop: 20, paddingTop: 16, borderTop: '1px solid #f1f5f9' }}>
                    <button onClick={() => { closeDrawer(); navigate(`/orders`); }}
                      style={{
                        flex: 1, padding: '12px', borderRadius: 10, border: '1px solid #e2e8f0',
                        background: '#fff', color: '#475569', fontWeight: 700, fontSize: 13,
                        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                      }}>
                      <EditPencil size={14} /> {t('shipmentTracking.edit_order')}
                    </button>
                    <button onClick={() => { closeDrawer(); navigate('/dispatch'); }}
                      style={{
                        flex: 1, padding: '12px', borderRadius: 10, border: 'none',
                        background: '#f97316', color: '#fff', fontWeight: 700, fontSize: 13,
                        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                      }}>
                      <Map size={14} /> {t('shipmentTracking.view_on_map')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="trk-empty" role="alert">
                  <h3>{t('shipmentTracking.unable_to_load')}</h3>
                  <p>{t('shipmentTracking.please_try_again')}</p>
                  <button type="button" className="module-btn module-btn-outline on-light" style={{ marginTop: 12 }} onClick={() => openDrawer(selectedOrder)}>
                    <RefreshDouble size={16} aria-hidden="true" /> {t('common.retry', 'Retry')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
