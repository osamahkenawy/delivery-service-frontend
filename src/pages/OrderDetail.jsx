import { useState, useEffect, useContext } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Package, DeliveryTruck, User, Phone, MapPin,
  Clock, Check, Xmark, Refresh, EditPencil, Hashtag,
  DollarCircle, Weight, Calendar, CreditCard, Box3dPoint,
  ArrowRight, Copy, WarningTriangle, Notes, Prohibition, Printer,
  Plus, NavArrowUp, NavArrowDown, Trash
} from 'iconoir-react';
import { AuthContext } from '../App';
import api from '../lib/api';
import { shareViaWhatsApp, buildOrderMessage } from '../lib/whatsapp';
import MapView from '../components/MapView';
import LocationPicker from '../components/LocationPicker';
import './CRMPages.css';
import './OrderDetail.css';
import { useTranslation } from 'react-i18next';

/* ── WhatsApp SVG Icon ── */
const WhatsAppIcon = ({ width = 16, height = 16, color = 'currentColor' }) => (
  <svg width={width} height={height} viewBox="0 0 24 24" fill={color}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

/* ── Status metadata (shared with Orders.jsx) ──────────────────── */
const STATUS_META = {
  pending:    { label: 'Pending',    bg: '#fef3c7', color: '#d97706', icon: Clock },
  confirmed:  { label: 'Confirmed',  bg: '#dbeafe', color: '#2563eb', icon: Check },
  assigned:   { label: 'Assigned',   bg: '#ede9fe', color: '#7c3aed', icon: User },
  picked_up:  { label: 'Picked Up',  bg: '#fce7f3', color: '#be185d', icon: Package },
  in_transit: { label: 'In Transit', bg: '#e0f2fe', color: '#0369a1', icon: DeliveryTruck },
  delivered:  { label: 'Delivered',  bg: '#dcfce7', color: '#16a34a', icon: Check },
  failed:     { label: 'Failed',     bg: '#fee2e2', color: '#dc2626', icon: Xmark },
  returned:   { label: 'Returned',   bg: '#fff7ed', color: '#ea580c', icon: ArrowLeft },
  cancelled:  { label: 'Cancelled',  bg: '#f1f5f9', color: '#64748b', icon: Prohibition },
};

/* Status order for the progress bar */
const STATUS_FLOW = ['pending', 'confirmed', 'assigned', 'picked_up', 'in_transit', 'delivered'];

const NEXT_STATUSES = {
  pending:    ['confirmed', 'cancelled'],
  confirmed:  ['assigned',  'cancelled'],
  assigned:   ['picked_up', 'cancelled'],
  picked_up:  ['in_transit'],
  in_transit: ['delivered', 'failed', 'returned'],
  delivered:  [],
  failed:     ['returned'],
  returned:   [],
  cancelled:  [],
};

const PAYMENT_LABELS = { cod: 'Cash on Delivery', prepaid: 'Prepaid', credit: 'Credit Card', wallet: 'Wallet' };

/* ── Helpers ────────────────────────────────────────────────────── */
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-AE', { day:'2-digit', month:'short', year:'numeric' }) : '—';
const fmtDatetime = d => d ? new Date(d).toLocaleString('en-AE', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '—';
const fmtAED  = v => { const n = parseFloat(v); return !isNaN(n) && n >= 0 ? `AED ${n.toFixed(2)}` : '—'; };
const fmtType = t => t ? t.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '—';

/* ── StatusBadge ────────────────────────────────────────────────── */
const StatusBadge = ({ status }) => {
  const { t } = useTranslation();
  const m = STATUS_META[status] || STATUS_META.pending;
  const Icon = m.icon;
  return (
    <span className="ord-status-badge lg" style={{ background: m.bg, color: m.color }}>
      <Icon width={14} height={14} /> {t(`orderDetail.status.${status}`)}
    </span>
  );
};

/* ── InfoRow ────────────────────────────────────────────────────── */
const InfoRow = ({ icon: Icon, label, value, mono }) => (
  <div className="od-info-row">
    <Icon width={15} height={15} className="od-info-icon" />
    <span className="od-info-label">{label}</span>
    <span className={`od-info-value${mono ? ' mono' : ''}`}>{value || '—'}</span>
  </div>
);

/* ── Progress bar ───────────────────────────────────────────────── */
const StatusProgress = ({ status }) => {
  const { t } = useTranslation();
  const isTerminal = ['failed','returned','cancelled'].includes(status);
  const currentIdx = isTerminal ? -1 : STATUS_FLOW.indexOf(status);
  return (
    <div className="od-progress-wrap">
      {STATUS_FLOW.map((s, i) => {
        const m = STATUS_META[s];
        const Icon = m.icon;
        const done = !isTerminal && i < currentIdx;
        const active = s === status;
        return (
          <div key={s} className={`od-progress-step ${done ? 'done' : ''} ${active ? 'active' : ''}`}>
            <div className="od-progress-dot">
              <Icon width={12} height={12} />
            </div>
            {i < STATUS_FLOW.length - 1 && (
              <div className={`od-progress-line ${done ? 'done' : ''}`} />
            )}
            <span className="od-progress-label">{t(`orderDetail.status.${s}`)}</span>
          </div>
        );
      })}
      {isTerminal && (
        <div className="od-terminal-badge" style={{ background: STATUS_META[status]?.bg, color: STATUS_META[status]?.color }}>
          {t(`orderDetail.status.${status}`)}
        </div>
      )}
    </div>
  );
};

/* ══════════════════════════════════════════════════════════════════
   Main Component
   ══════════════════════════════════════════════════════════════════ */
export default function OrderDetail() {
  const { t } = useTranslation();
  const { id }       = useParams();
  const navigate     = useNavigate();
  const { user }     = useContext(AuthContext);

  const [order,      setOrder]      = useState(null);
  const [drivers,    setDrivers]    = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [statusNote, setStatusNote] = useState('');
  const [newStatus,  setNewStatus]  = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [showReassign, setShowReassign] = useState(false);
  const [reassignDriver, setReassignDriver] = useState('');
  const [reassigning, setReassigning] = useState(false);
  const [copied,     setCopied]     = useState(false);
  const [activeTab,  setActiveTab]  = useState('details'); // details | timeline | items | stops

  /* ── Multi-stop state ── */
  const [stops, setStops] = useState([]);
  const [stopsLoading, setStopsLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingStop, setEditingStop] = useState(null);
  const [stopSaving, setStopSaving] = useState(false);
  const emptyStop = { address:'', contact_name:'', contact_phone:'', stop_type:'delivery', cod_amount:'0', special_instructions:'', lat:'', lng:'' };
  const [newStop, setNewStop] = useState({...emptyStop});

  useEffect(() => {
    fetchOrder();
    fetchDrivers();
    fetchStops();
  }, [id]);

  const fetchOrder = async () => {
    setLoading(true);
    const res = await api.get(`/orders/${id}`);
    if (res.success) setOrder(res.data);
    setLoading(false);
  };

  const fetchDrivers = async () => {
    const res = await api.get('/drivers?status=available&limit=100');
    if (res.success) setDrivers(res.data || []);
  };

  /* ── Multi-stop API calls ── */
  const fetchStops = async () => {
    setStopsLoading(true);
    try {
      const res = await api.get(`/multi-stop/orders/${id}/stops`);
      if (res.success) setStops(res.data?.stops || []);
    } catch { /* ignore */ }
    setStopsLoading(false);
  };

  const handleAddStop = async () => {
    if (!newStop.address) return;
    setStopSaving(true);
    try {
      const res = await api.post(`/multi-stop/orders/${id}/stops`, {
        stops: [{
          ...newStop,
          cod_amount: parseFloat(newStop.cod_amount) || 0,
          lat: newStop.lat || null,
          lng: newStop.lng || null,
        }]
      });
      if (res.success) {
        setNewStop({...emptyStop});
        setShowAddForm(false);
        fetchStops();
      }
    } catch { /* ignore */ }
    setStopSaving(false);
  };

  const handleEditStop = async (stopId) => {
    const stop = editingStop;
    if (!stop) return;
    setStopSaving(true);
    try {
      const res = await api.put(`/multi-stop/orders/${id}/stops/${stopId}`, {
        address: stop.address,
        contact_name: stop.contact_name,
        contact_phone: stop.contact_phone,
        stop_type: stop.stop_type,
        cod_amount: parseFloat(stop.cod_amount) || 0,
        special_instructions: stop.special_instructions,
        lat: stop.lat || null,
        lng: stop.lng || null,
      });
      if (res.success) { setEditingStop(null); fetchStops(); }
    } catch { /* ignore */ }
    setStopSaving(false);
  };

  const handleDeleteStop = async (stopId) => {
    if (!window.confirm('Delete this stop?')) return;
    await api.delete(`/multi-stop/orders/${id}/stops/${stopId}`);
    fetchStops();
  };

  const handleStopStatus = async (stopId, status, extra = {}) => {
    await api.patch(`/multi-stop/orders/${id}/stops/${stopId}/status`, { status, ...extra });
    fetchStops();
  };

  const handleReorderStop = async (stopId, direction) => {
    await api.patch(`/multi-stop/orders/${id}/stops/${stopId}/reorder`, { direction });
    fetchStops();
  };

  const updateStopField = (field, value) => {
    if (editingStop) setEditingStop(prev => ({ ...prev, [field]: value }));
    else setNewStop(prev => ({ ...prev, [field]: value }));
  };

  const handleStatusUpdate = async () => {
    if (!newStatus) return;
    setSavingStatus(true);
    const res = await api.patch(`/orders/${id}/status`, { status: newStatus, note: statusNote });
    if (res.success) {
      setNewStatus('');
      setStatusNote('');
      fetchOrder();
    }
    setSavingStatus(false);
  };

  const handleReassign = async () => {
    if (!reassignDriver) return;
    setReassigning(true);
    const res = await api.post('/dispatch/assign', { order_id: Number(id), driver_id: Number(reassignDriver) });
    if (res.success) {
      setShowReassign(false);
      setReassignDriver('');
      fetchOrder();
      fetchDrivers();
    }
    setReassigning(false);
  };

  const copyToken = () => {
    navigator.clipboard.writeText(order.tracking_token);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  /* ── MODULE B: Print Shipping Label ── */
  const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
  const printSingleLabel = () => {
    const token = localStorage.getItem('crm_token');
    fetch(`${API_BASE_URL}/orders/${id}/label`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => {
        if (r.status === 401) { localStorage.removeItem('crm_token'); window.location.href = '/login'; throw new Error('Session expired'); }
        if (!r.ok) throw new Error('Label generation failed');
        return r.blob();
      })
      .then(blob => {
        const pdfUrl = URL.createObjectURL(blob);
        window.open(pdfUrl, '_blank');
        setTimeout(() => URL.revokeObjectURL(pdfUrl), 60000);
      })
      .catch(e => console.error('Print label error:', e));
  };

  /* ── Map markers ── */
  const mapMarkers = [];
  if (order?.sender_lat && order?.sender_lng) {
    mapMarkers.push({ lat: parseFloat(order.sender_lat), lng: parseFloat(order.sender_lng), type: 'pickup', label: t('orderDetail.pickup'), popup: order.sender_address || t('orderDetail.pickup_location') });
  }
  if (order?.recipient_lat && order?.recipient_lng) {
    mapMarkers.push({ lat: parseFloat(order.recipient_lat), lng: parseFloat(order.recipient_lng), type: 'delivery', label: t('orderDetail.delivery_label'), popup: order.recipient_address || t('orderDetail.delivery_location') });
  }

  /* ── Next possible statuses ── */
  const nextStatuses = NEXT_STATUSES[order?.status] || [];

  if (loading) return (
    <div className="page-container">
      <div className="od-loading">
        <div className="skeleton-pulse" style={{ height: 40, width: 200, borderRadius: 8 }} />
        <div className="skeleton-pulse" style={{ height: 300, borderRadius: 12, marginTop: 20 }} />
      </div>
    </div>
  );

  if (!order) return (
    <div className="page-container">
      <div className="ord-empty">
        <Package width={48} height={48} />
        <h3>{t("orderDetail.order_not_found")}</h3>
        <button className="module-btn module-btn-primary" onClick={() => navigate('/orders')}>
          <ArrowLeft width={15} height={15} /> {t('orderDetail.back_to_orders')}
        </button>
      </div>
    </div>
  );

  const sm = STATUS_META[order.status] || STATUS_META.pending;

  return (
    <div className="page-container">

      {/* ── Header ── */}
      <div className="od-page-header">
        <button className="od-back-btn" onClick={() => navigate('/orders')}>
          <ArrowLeft width={16} height={16} /> {t('orderDetail.orders_back')}
        </button>
        <div className="od-header-main">
          <div className="od-header-left">
            <h2 className="od-order-number">{order.order_number}</h2>
            <div className="od-header-meta">
              <StatusBadge status={order.status} />
              <span className="od-type-chip">{fmtType(order.order_type)}</span>
              {order.zone_name && <span className="od-zone-chip">{order.zone_name}</span>}
            </div>
          </div>
          <div className="od-header-actions">
            <button className="module-btn module-btn-outline" onClick={fetchOrder}>
              <Refresh width={14} height={14} /> {t('orderDetail.refresh')}
            </button>
            <button className="module-btn module-btn-outline" title={t('orderDetail.copy_tracking_link')} onClick={copyToken}>
              <Copy width={14} height={14} /> {copied ? t('orderDetail.copied') : order.tracking_token}
            </button>
            <a
              href={`/track/${order.tracking_token}`}
              target="_blank"
              rel="noreferrer"
              className="module-btn module-btn-outline"
              style={{ textDecoration: 'none' }}
            >
              <Box3dPoint width={14} height={14} /> {t('orderDetail.track')}
            </a>
            <button className="module-btn module-btn-outline" onClick={() => navigate('/dispatch')}
              style={{ color: '#16a34a', borderColor: '#bbf7d0' }}>
              <DeliveryTruck width={14} height={14} /> {t('orderDetail.dispatch')}
            </button>
            <button className="module-btn module-btn-outline" onClick={() => navigate('/shipment-tracking')}
              style={{ color: '#2563eb', borderColor: '#bfdbfe' }}>
              <MapPin width={14} height={14} /> {t('orderDetail.all_tracking')}
            </button>
            <button className="module-btn module-btn-outline" onClick={printSingleLabel}
              style={{ color: '#f97316', borderColor: '#fed7aa' }}
              title={t('orderDetail.print_shipping_label', 'Print Shipping Label')}>
              <Printer width={14} height={14} /> {t('orderDetail.print_label', 'Print Label')}
            </button>
            <button className="wa-share-btn" onClick={() => {
              const trackingUrl = window.location.origin;
              const msg = buildOrderMessage(order, t, trackingUrl);
              shareViaWhatsApp(order.recipient_phone, msg);
            }} title={t('whatsapp.share_via_whatsapp', 'Share via WhatsApp')}>
              <WhatsAppIcon width={15} height={15} color="#fff" /> {t('whatsapp.share', 'Share')}
            </button>
          </div>
        </div>
      </div>

      {/* ── Status Progress ── */}
      <div className="od-progress-card">
        <StatusProgress status={order.status} />
        <div className="od-timestamps">
          <span><Clock width={13} height={13} /> {t('orderDetail.created')} {fmtDatetime(order.created_at)}</span>
          {order.scheduled_at && <span><Calendar width={13} height={13} /> {t('orderDetail.scheduled')} {fmtDatetime(order.scheduled_at)}</span>}
          {order.picked_up_at && <span><Package width={13} height={13} /> {t('orderDetail.picked_up')} {fmtDatetime(order.picked_up_at)}</span>}
          {order.delivered_at && <span><Check width={13} height={13} /> {t('orderDetail.delivered')} {fmtDatetime(order.delivered_at)}</span>}
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="od-tabs">
        {['details','timeline','items','stops'].map(tab => (
          <button key={tab} className={`od-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}>
            {tab === 'stops' ? 'Stops' : t(`orderDetail.tab_${tab}`)}
            {tab === 'timeline' && order.status_logs?.length > 0 && (
              <span className="od-tab-badge">{order.status_logs.length}</span>
            )}
            {tab === 'items' && order.items?.length > 0 && (
              <span className="od-tab-badge">{order.items.length}</span>
            )}
            {tab === 'stops' && stops.length > 0 && (
              <span className="od-tab-badge">{stops.length}</span>
            )}
          </button>
        ))}
      </div>

      <div className="od-body">

        {/* ════════════════ DETAILS TAB ════════════════ */}
        {activeTab === 'details' && (
          <div className="od-grid">

            {/* Recipient */}
            <div className="od-card">
              <h4 className="od-card-title"><User width={15} height={15} /> {t('orderDetail.section.recipient')}</h4>
              <InfoRow icon={User}    label={t('orderDetail.name')}    value={order.recipient_name} />
              <InfoRow icon={Phone}   label={t('orderDetail.phone')}   value={
                <span style={{ display:'flex', alignItems:'center', gap:6 }}>
                  <span style={{ fontFamily:'monospace' }}>{order.recipient_phone}</span>
                  {order.recipient_phone && (
                    <button className="wa-share-inline" onClick={() => {
                      const msg = buildOrderMessage(order, t, window.location.origin);
                      shareViaWhatsApp(order.recipient_phone, msg);
                    }} title={t('whatsapp.share_via_whatsapp')}>
                      <WhatsAppIcon width={18} height={18} color="#fff" />
                    </button>
                  )}
                </span>
              } />
              <InfoRow icon={MapPin}  label={t('orderDetail.address')} value={order.recipient_address} />
              {order.recipient_area && <InfoRow icon={MapPin} label={t('orderDetail.area')} value={order.recipient_area} />}
              <InfoRow icon={MapPin}  label={t('orderDetail.emirate')} value={order.recipient_emirate} />
            </div>

            {/* Order Info */}
            <div className="od-card">
              <h4 className="od-card-title"><Package width={15} height={15} /> {t('orderDetail.section.order_info')}</h4>
              <InfoRow icon={Hashtag}      label={t('orderDetail.order_num')}    value={order.order_number} mono />
              {order.awb_number && <InfoRow icon={Hashtag} label={t('orderDetail.awb_number', 'AWB Number')} value={order.awb_number} mono />}
              <InfoRow icon={Box3dPoint}   label={t('orderDetail.type')}       value={fmtType(order.order_type)} />
              <InfoRow icon={CreditCard}   label={t('orderDetail.payment')}    value={t(`orderDetail.payment_labels.${order.payment_method}`, { defaultValue: order.payment_method })} />
              <InfoRow icon={DollarCircle} label={t('orderDetail.cod_amount')} value={fmtAED(order.cod_amount)} />
              <InfoRow icon={DollarCircle} label={t('orderDetail.delivery_fee')} value={fmtAED(order.delivery_fee)} />
              {parseFloat(order.discount) > 0 && <InfoRow icon={DollarCircle} label={t('orderDetail.discount')} value={`- ${fmtAED(order.discount)}`} />}
              <InfoRow icon={Weight}       label={t('orderDetail.weight')}     value={order.weight_kg ? `${order.weight_kg} kg` : '—'} />
              {order.client_name && <InfoRow icon={User} label={t('orderDetail.client')} value={order.client_name} />}
            </div>

            {/* Financial Breakdown (#60 #61 #62) */}
            {(parseFloat(order.commission_amount) > 0 || parseFloat(order.vat_amount) > 0 || parseFloat(order.net_payable) > 0) && (
              <div className="od-card" style={{background:'linear-gradient(135deg,#f0fdf4 0%,#ecfdf5 100%)',border:'1px solid #bbf7d0'}}>
                <h4 className="od-card-title" style={{color:'#16a34a'}}><DollarCircle width={15} height={15} /> {t('orderDetail.section.financial')}</h4>
                <div style={{display:'flex',flexDirection:'column',gap:6}}>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:13,color:'#334155'}}>
                    <span>{t('orderDetail.fin.subtotal')}</span>
                    <span style={{fontWeight:600}}>{fmtAED(order.delivery_fee)}</span>
                  </div>
                  {parseFloat(order.discount) > 0 && (
                    <div style={{display:'flex',justifyContent:'space-between',fontSize:13,color:'#dc2626'}}>
                      <span>{t('orderDetail.fin.discount')}</span>
                      <span>- {fmtAED(order.discount)}</span>
                    </div>
                  )}
                  {parseFloat(order.commission_amount) > 0 && (
                    <div style={{display:'flex',justifyContent:'space-between',fontSize:13,color:'#d97706'}}>
                      <span>{t('orderDetail.fin.commission')} ({order.commission_rate}%)</span>
                      <span>- {fmtAED(order.commission_amount)}</span>
                    </div>
                  )}
                  {parseFloat(order.vat_amount) > 0 && (
                    <div style={{display:'flex',justifyContent:'space-between',fontSize:13,color:'#6366f1'}}>
                      <span>{t('orderDetail.fin.vat')} ({order.vat_rate}%)</span>
                      <span>{fmtAED(order.vat_amount)}</span>
                    </div>
                  )}
                  {parseFloat(order.platform_fee) > 0 && (
                    <div style={{display:'flex',justifyContent:'space-between',fontSize:13,color:'#64748b'}}>
                      <span>{t('orderDetail.fin.platform_fee')}</span>
                      <span>- {fmtAED(order.platform_fee)}</span>
                    </div>
                  )}
                  <div style={{borderTop:'1.5px solid #16a34a',paddingTop:8,marginTop:4,display:'flex',justifyContent:'space-between',fontSize:14,fontWeight:700,color:'#16a34a'}}>
                    <span>{t('orderDetail.fin.net_payable')}</span>
                    <span>{fmtAED(order.net_payable)}</span>
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:14,fontWeight:700,color:'#1e293b',paddingTop:2}}>
                    <span>{t('orderDetail.fin.total')}</span>
                    <span>{fmtAED(order.total_amount)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Driver */}
            <div className="od-card">
              <div className="od-card-title-row">
                <h4 className="od-card-title"><DeliveryTruck width={15} height={15} /> {t('orderDetail.section.driver')}</h4>
                {['pending','confirmed','assigned'].includes(order.status) && (
                  <button className="od-action-btn" onClick={() => setShowReassign(v => !v)}>
                    <EditPencil width={13} height={13} /> {order.driver_id ? t('orderDetail.reassign') : t('orderDetail.assign_driver')}
                  </button>
                )}
              </div>
              {order.driver_name ? (
                <>
                  <InfoRow icon={User}         label={t('orderDetail.name')}    value={order.driver_name} />
                  <InfoRow icon={Phone}         label={t('orderDetail.phone')}   value={
                    <span style={{ display:'flex', alignItems:'center', gap:6 }}>
                      <span style={{ fontFamily:'monospace' }}>{order.driver_phone}</span>
                      {order.driver_phone && (
                        <button className="wa-share-inline" onClick={() => {
                          const msg = buildOrderMessage(order, t, window.location.origin);
                          shareViaWhatsApp(order.driver_phone, msg);
                        }} title={t('whatsapp.share_via_whatsapp')}>
                          <WhatsAppIcon width={18} height={18} color="#fff" />
                        </button>
                      )}
                    </span>
                  } />
                  <InfoRow icon={DeliveryTruck} label={t('orderDetail.vehicle')} value={fmtType(order.vehicle_type)} />
                  {order.vehicle_plate && <InfoRow icon={Hashtag} label={t('orderDetail.plate')} value={order.vehicle_plate} mono />}
                </>
              ) : (
                <p className="od-no-driver">{t("orderDetail.no_driver")}</p>
              )}
              {showReassign && (
                <div className="od-reassign-row">
                  <select className="od-select" value={reassignDriver}
                    onChange={e => setReassignDriver(e.target.value)}>
                    <option value="">{t('orderDetail.select_driver')}</option>
                    {drivers.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} ({fmtType(d.vehicle_type)})
                      </option>
                    ))}
                  </select>
                  <button className="module-btn module-btn-primary" onClick={handleReassign} disabled={!reassignDriver || reassigning}>
                    {reassigning ? t('orderDetail.assigning') : t('orderDetail.confirm')}
                  </button>
                  <button className="module-btn module-btn-outline" onClick={() => setShowReassign(false)}>{t("common.cancel")}</button>
                </div>
              )}
            </div>

            {/* Notes */}
            {(order.notes || order.description || order.special_instructions) && (
              <div className="od-card">
                <h4 className="od-card-title"><Notes width={15} height={15} /> {t('orderDetail.section.notes')}</h4>
                {order.notes && <p className="od-note-text">{order.notes}</p>}
                {order.description && <p className="od-note-text">{order.description}</p>}
                {order.special_instructions && (
                  <p className="od-note-text od-note-warn">
                    <WarningTriangle width={13} height={13} /> {order.special_instructions}
                  </p>
                )}
              </div>
            )}

            {/* Status Update */}
            {nextStatuses.length > 0 && (
              <div className="od-card od-status-card">
                <h4 className="od-card-title"><ArrowRight width={15} height={15} /> {t('orderDetail.update_status')}</h4>
                <div className="od-status-actions">
                  {nextStatuses.map(s => {
                    const m = STATUS_META[s];
                    const Icon = m.icon;
                    return (
                      <button key={s}
                        className={`od-status-btn ${newStatus === s ? 'selected' : ''}`}
                        style={{ '--s-color': m.color, '--s-bg': m.bg }}
                        onClick={() => setNewStatus(ns => ns === s ? '' : s)}>
                        <Icon width={14} height={14} /> {t(`orderDetail.status.${s}`)}
                      </button>
                    );
                  })}
                </div>
                {newStatus && (
                  <div className="od-status-confirm">
                    <input
                      type="text"
                      className="od-note-input"
                      placeholder={t("orderDetail.add_note")}
                      value={statusNote}
                      onChange={e => setStatusNote(e.target.value)}
                    />
                    <button className="module-btn module-btn-primary" onClick={handleStatusUpdate} disabled={savingStatus}>
                      {savingStatus ? t('orderDetail.saving') : t('orderDetail.mark_as', { status: t(`orderDetail.status.${newStatus}`) })}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Mini Map */}
            {mapMarkers.length > 0 && (
              <div className="od-card od-map-card">
                <h4 className="od-card-title"><MapPin width={15} height={15} /> {t('orderDetail.section.location')}</h4>
                <MapView
                  markers={mapMarkers}
                  height={260}
                  zoom={12}
                  center={mapMarkers[mapMarkers.length - 1] ? [mapMarkers[mapMarkers.length-1].lat, mapMarkers[mapMarkers.length-1].lng] : undefined}
                />
              </div>
            )}

          </div>
        )}

        {/* ════════════════ TIMELINE TAB ════════════════ */}
        {activeTab === 'timeline' && (
          <div className="od-timeline-wrap">
            {!order.status_logs?.length ? (
              <p className="od-empty-tab">{t("orderDetail.no_history")}</p>
            ) : (
              <div className="od-timeline">
                {order.status_logs.map((log, i) => {
                  const m = STATUS_META[log.status] || STATUS_META.pending;
                  const Icon = m.icon;
                  const isLast = i === order.status_logs.length - 1;
                  return (
                    <div key={log.id} className={`od-tl-item ${isLast ? 'latest' : ''}`}>
                      <div className="od-tl-dot" style={{ background: m.color }}>
                        <Icon width={11} height={11} color="#fff" />
                      </div>
                      {!isLast && <div className="od-tl-line" />}
                      <div className="od-tl-content">
                        <div className="od-tl-header">
                          <span className="od-tl-status" style={{ color: m.color }}>{t(`orderDetail.status.${log.status}`)}</span>
                          <span className="od-tl-time">{fmtDatetime(log.created_at)}</span>
                        </div>
                        {log.note && <p className="od-tl-note">{log.note}</p>}
                        {log.changed_by_name && (
                          <span className="od-tl-by">{t('orderDetail.by')} {log.changed_by_name}</span>
                        )}
                        {(log.lat && log.lng) && (
                          <span className="od-tl-gps">
                            <MapPin width={11} height={11} /> {parseFloat(log.lat).toFixed(5)}, {parseFloat(log.lng).toFixed(5)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ════════════════ ITEMS TAB ════════════════ */}
        {activeTab === 'items' && (
          <div className="od-items-wrap">
            {!order.items?.length ? (
              <p className="od-empty-tab">{t('orderDetail.no_items')}</p>
            ) : (
              <table className="od-items-table">
                <thead>
                  <tr>
                    <th>{t('orderDetail.item')}</th>
                    <th>{t('orderDetail.qty')}</th>
                    <th>{t('orderDetail.weight')}</th>
                    <th>{t('orderDetail.unit_price')}</th>
                    <th>{t('orderDetail.notes')}</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map(item => (
                    <tr key={item.id}>
                      <td className="od-item-name">{item.name}</td>
                      <td>{item.quantity}</td>
                      <td>{item.weight_kg ? `${item.weight_kg} kg` : '—'}</td>
                      <td>{fmtAED(item.unit_price)}</td>
                      <td className="od-item-notes">{item.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ════════════════ STOPS TAB ════════════════ */}
        {activeTab === 'stops' && (
          <div className="od-grid" style={{ gridTemplateColumns: '1fr' }}>
            <div className="od-card ms-panel">
              {/* Header */}
              <div className="ms-header">
                <div className="ms-header-left">
                  <h4>Multi-Stop Deliveries</h4>
                  {stops.length > 0 && <span className="ms-stop-count">{stops.length}</span>}
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                  {stops.length > 0 && (
                    <div className="ms-progress-mini">
                      <div className="ms-progress-bar">
                        <div className="ms-progress-fill" style={{ width: `${(stops.filter(s=>s.status==='completed').length / stops.length)*100}%` }} />
                      </div>
                      <span>{stops.filter(s=>s.status==='completed').length}/{stops.length} done</span>
                    </div>
                  )}
                  <button className="ms-add-btn" onClick={() => { setShowAddForm(v => !v); setEditingStop(null); }}>
                    <Plus width={14} height={14} /> Add Stop
                  </button>
                </div>
              </div>

              {/* Add / Edit Form */}
              {(showAddForm || editingStop) && (
                <div className="ms-add-form">
                  <h5>{editingStop ? 'Edit Stop' : 'New Stop'}</h5>
                  <div className="ms-form-grid">
                    {/* Address with LocationPicker dropdown */}
                    <div className="ms-form-group full">
                      <label className="ms-form-label">Address *</label>
                      <LocationPicker
                        lat={editingStop ? editingStop.lat : newStop.lat}
                        lng={editingStop ? editingStop.lng : newStop.lng}
                        address={editingStop ? editingStop.address : newStop.address}
                        onChange={({ lat, lng, address }) => {
                          if (editingStop) setEditingStop(prev => ({ ...prev, lat, lng, address }));
                          else setNewStop(prev => ({ ...prev, lat, lng, address }));
                        }}
                        height={220}
                        markerType="delivery"
                      />
                    </div>
                    <div className="ms-form-group">
                      <label className="ms-form-label">Contact Name</label>
                      <input className="ms-form-input" placeholder="Recipient name"
                        value={editingStop ? editingStop.contact_name || '' : newStop.contact_name}
                        onChange={e => updateStopField('contact_name', e.target.value)} />
                    </div>
                    <div className="ms-form-group">
                      <label className="ms-form-label">Phone</label>
                      <input className="ms-form-input" placeholder="+971..."
                        value={editingStop ? editingStop.contact_phone || '' : newStop.contact_phone}
                        onChange={e => updateStopField('contact_phone', e.target.value)} />
                    </div>
                    <div className="ms-form-group">
                      <label className="ms-form-label">Stop Type</label>
                      <select className="ms-form-select"
                        value={editingStop ? editingStop.stop_type : newStop.stop_type}
                        onChange={e => updateStopField('stop_type', e.target.value)}>
                        <option value="delivery">Delivery</option>
                        <option value="pickup">Pickup</option>
                        <option value="return">Return</option>
                      </select>
                    </div>
                    <div className="ms-form-group">
                      <label className="ms-form-label">COD Amount</label>
                      <input className="ms-form-input" type="number" step="0.01" placeholder="0.00"
                        value={editingStop ? editingStop.cod_amount || '' : newStop.cod_amount}
                        onChange={e => updateStopField('cod_amount', e.target.value)} />
                    </div>
                    <div className="ms-form-group full">
                      <label className="ms-form-label">Special Instructions</label>
                      <input className="ms-form-input" placeholder="e.g., Ring doorbell twice"
                        value={editingStop ? editingStop.special_instructions || '' : newStop.special_instructions}
                        onChange={e => updateStopField('special_instructions', e.target.value)} />
                    </div>
                    <div className="ms-form-actions">
                      {editingStop ? (
                        <>
                          <button className="module-btn module-btn-primary" onClick={() => handleEditStop(editingStop.id)} disabled={stopSaving}>
                            {stopSaving ? 'Saving…' : 'Save Changes'}
                          </button>
                          <button className="module-btn module-btn-outline" onClick={() => setEditingStop(null)}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button className="module-btn module-btn-primary" onClick={handleAddStop} disabled={stopSaving || !newStop.address}>
                            {stopSaving ? 'Adding…' : 'Add Stop'}
                          </button>
                          <button className="module-btn module-btn-outline" onClick={() => setShowAddForm(false)}>Cancel</button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Stops list */}
              {stopsLoading ? (
                <div className="od-loading">
                  <div className="skeleton-pulse" style={{ height: 80, borderRadius: 12 }} />
                  <div className="skeleton-pulse" style={{ height: 80, borderRadius: 12, marginTop: 8 }} />
                </div>
              ) : stops.length === 0 ? (
                <div className="od-empty-tab" style={{ padding: '40px 0' }}>
                  <MapPin width={32} height={32} style={{ color: 'var(--gray-300)', marginBottom: 8 }} />
                  <div>No stops added yet</div>
                  <div style={{ fontSize:12, color:'var(--gray-400)', marginTop:4 }}>Click "Add Stop" to create multi-stop deliveries</div>
                </div>
              ) : (
                <div className="ms-stops-list">
                  {stops.map((stop, i) => {
                    const statusColors = { pending:'#d97706', arrived:'#8b5cf6', completed:'#16a34a', failed:'#dc2626', skipped:'#94a3b8' };
                    const statusBg = { pending:'#fef3c7', arrived:'#f3e8ff', completed:'#dcfce7', failed:'#fee2e2', skipped:'#f1f5f9' };
                    const typeBg = { pickup:'#e0f2fe', delivery:'#ede9fe', return:'#fff7ed' };
                    const typeColor = { pickup:'#0369a1', delivery:'#7c3aed', return:'#ea580c' };
                    return (
                      <div key={stop.id} className="ms-stop-item">
                        <div className="ms-stop-timeline">
                          <div className={`ms-stop-dot ${stop.status === 'completed' ? 'completed' : stop.status === 'failed' ? 'failed' : stop.stop_type}`}>
                            {stop.sequence_number || i+1}
                          </div>
                          {i < stops.length - 1 && (
                            <div className={`ms-stop-connector ${stop.status === 'completed' ? 'done' : ''}`} />
                          )}
                        </div>
                        <div className={`ms-stop-card ${stop.status}`}>
                          <div className="ms-stop-top">
                            <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                              <span className={`ms-stop-type ${stop.stop_type}`} style={{ background: typeBg[stop.stop_type], color: typeColor[stop.stop_type] }}>
                                {stop.stop_type}
                              </span>
                              <span className={`ms-stop-status ${stop.status}`} style={{ background: statusBg[stop.status], color: statusColors[stop.status] }}>
                                {stop.status}
                              </span>
                            </div>
                            <div style={{ display:'flex', gap:4 }}>
                              <button className="ms-action" onClick={() => handleReorderStop(stop.id, 'up')} title="Move up">
                                <NavArrowUp width={13} height={13} />
                              </button>
                              <button className="ms-action" onClick={() => handleReorderStop(stop.id, 'down')} title="Move down">
                                <NavArrowDown width={13} height={13} />
                              </button>
                            </div>
                          </div>
                          {stop.contact_name && <div className="ms-stop-contact">{stop.contact_name}</div>}
                          {stop.contact_phone && <div className="ms-stop-phone">{stop.contact_phone}</div>}
                          <div className="ms-stop-address">
                            <MapPin width={13} height={13} />
                            <span>{stop.address || 'No address'}</span>
                          </div>
                          {stop.lat && stop.lng && (
                            <div style={{ fontSize:11, color:'var(--gray-400)', marginTop:4 }}>
                              📍 {parseFloat(stop.lat).toFixed(5)}, {parseFloat(stop.lng).toFixed(5)}
                            </div>
                          )}
                          {parseFloat(stop.cod_amount) > 0 && (
                            <div className={`ms-stop-cod ${stop.cod_collected ? 'collected' : ''}`}>
                              <DollarCircle width={12} height={12} />
                              AED {parseFloat(stop.cod_amount).toFixed(2)}
                              {stop.cod_collected && ' ✓ Collected'}
                            </div>
                          )}
                          {stop.failure_reason && (
                            <div className="ms-stop-failure">
                              <WarningTriangle width={12} height={12} /> {stop.failure_reason}
                            </div>
                          )}
                          {stop.special_instructions && (
                            <div className="ms-stop-instructions">{stop.special_instructions}</div>
                          )}
                          <div className="ms-stop-actions">
                            {stop.status === 'pending' && (
                              <button className="ms-action primary" onClick={() => handleStopStatus(stop.id, 'arrived')}>
                                <MapPin width={12} height={12} /> Arrived
                              </button>
                            )}
                            {stop.status === 'arrived' && (
                              <button className="ms-action success" onClick={() => handleStopStatus(stop.id, 'completed')}>
                                <Check width={12} height={12} /> Complete
                              </button>
                            )}
                            {['pending','arrived'].includes(stop.status) && (
                              <button className="ms-action warning" onClick={() => {
                                const reason = window.prompt('Failure reason:');
                                if (reason) handleStopStatus(stop.id, 'failed', { failure_reason: reason });
                              }}>
                                <Xmark width={12} height={12} /> Fail
                              </button>
                            )}
                            <button className="ms-action" onClick={() => { setEditingStop({...stop}); setShowAddForm(false); }}>
                              <EditPencil width={12} height={12} /> Edit
                            </button>
                            <button className="ms-action danger" onClick={() => handleDeleteStop(stop.id)}>
                              <Trash width={12} height={12} /> Delete
                            </button>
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
    </div>
  );
}
