import { useState, useEffect, useCallback, useRef, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package, DeliveryTruck, Check, Xmark, Clock, MapPin, User, Phone,
  NavArrowRight, CheckCircle, WarningTriangle, DollarCircle, Wallet,
  Prohibition, Refresh, Eye, Copy, ArrowRight, Calendar, Timer,
  HandBrake,
} from 'iconoir-react';
import api from '../lib/api';
import Toast, { useToast } from '../components/Toast';
import FailureReasonModal from '../components/FailureReasonModal';
import './DriverPortal.css';
import { CardListSkeleton } from '../components/Loader';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../context/AuthContext';
import { fmtCurrency } from '../utils/currency';
import { linkedStopPackages } from '../lib/stopPackages';
import { payLabel } from '../lib/paymentMethods';

/* ── Status meta ── */
const STATUS_META = {
  assigned:   { label: 'Assigned',   bg: '#ede9fe', color: '#7c3aed', icon: User,          gradient: 'linear-gradient(135deg, #8b5cf6, #7c3aed)' },
  pickup_assigned: { label: 'Assigned Pickup', bg: '#f3e8ff', color: '#7e22ce', icon: User, gradient: 'linear-gradient(135deg, #a855f7, #7e22ce)' },
  delivery_assigned: { label: 'Assigned Delivery', bg: '#e0e7ff', color: '#4338ca', icon: DeliveryTruck, gradient: 'linear-gradient(135deg, #6366f1, #4338ca)' },
  picked_up:  { label: 'Picked Up',  bg: '#fce7f3', color: '#be185d', icon: Package,       gradient: 'linear-gradient(135deg, #ec4899, #be185d)' },
  in_transit: { label: 'In Transit', bg: '#e0f2fe', color: '#0369a1', icon: DeliveryTruck,  gradient: 'linear-gradient(135deg, #0ea5e9, #0369a1)' },
  out_for_delivery: { label: 'Out for Delivery', bg: '#ffedd5', color: '#c2410c', icon: DeliveryTruck, gradient: 'linear-gradient(135deg, #fb923c, #c2410c)' },
  delivered:  { label: 'Delivered',  bg: '#dcfce7', color: '#16a34a', icon: Check,          gradient: 'linear-gradient(135deg, #22c55e, #16a34a)' },
  failed:     { label: 'Failed',     bg: '#fee2e2', color: '#dc2626', icon: Xmark,          gradient: 'linear-gradient(135deg, #ef4444, #dc2626)' },
  returned:   { label: 'Returned',   bg: '#fff7ed', color: '#ea580c', icon: NavArrowRight,  gradient: 'linear-gradient(135deg, #f97316, #ea580c)' },
  cancelled:  { label: 'Cancelled',  bg: '#f1f5f9', color: '#64748b', icon: Prohibition,    gradient: 'linear-gradient(135deg, #94a3b8, #64748b)' },
};

// Picked up (or waiting in a warehouse) → Out for delivery when the driver sets off → Delivered
// The step each order's main button takes (next step only, the server's map in lib/driver-steps.js, Nov 13 2026).
// In Transit with the driver and Out for Delivery are delivered next (Deliver on a single stop order).
const NEXT_STATUS = { assigned: 'picked_up', accepted: 'picked_up', pickup_assigned: 'picked_up', picked_up: 'out_for_delivery', in_transit: 'delivered', delivery_assigned: 'out_for_delivery', out_for_delivery: 'delivered' };

const fmtTime = d => d ? new Date(d).toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit' }) : '';
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-AE', { day: '2-digit', month: 'short' }) : '';

const fmtFull = d => d ? new Date(d).toLocaleDateString('en-AE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

/* ── Progress Steps ── */
function ProgressSteps({ current }) {
  const { t } = useTranslation();
  const steps = ['assigned', 'picked_up', 'out_for_delivery', 'delivered'];
  // (in a warehouse or given to the driver there: collected, not out yet; its own pickup driver: Assigned)
  const idx = steps.indexOf(['in_transit', 'delivery_assigned'].includes(current) ? 'picked_up' : current === 'pickup_assigned' ? 'assigned' : current);
  const stepLabels = [t('driverDashboard.step_assigned'), t('driverDashboard.step_picked_up'), t('driverDashboard.step_out_for_delivery', 'Out for delivery'), t('driverDashboard.step_delivered')];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0, margin: '12px 0 8px', padding: '0 4px' }}>
      {steps.map((s, i) => {
        const m = STATUS_META[s];
        const done = i <= idx && idx >= 0;
        const active = i === idx;
        return (
          <div key={s} style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
              <div style={{
                width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: done ? m.color : '#e2e8f0', color: done ? '#fff' : '#94a3b8',
                fontSize: 10, fontWeight: 700, flexShrink: 0, transition: 'all 0.3s',
                boxShadow: active ? `0 0 0 4px ${m.color}25` : 'none',
              }}>
                {done ? <Check width={13} height={13} /> : i + 1}
              </div>
              <span style={{ fontSize: 9, fontWeight: 600, color: done ? m.color : '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                {stepLabels[i]}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div style={{ flex: 1, height: 3, background: i < idx ? m.color : '#e2e8f0', borderRadius: 2, transition: 'all 0.3s', marginBottom: 16 }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Dashboard ── */
export default function DriverDashboard() {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';
  const { tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const fmtAED = v => fmtCurrency(v, cur);
  const navigate = useNavigate();
  const [data, setData]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [tab, setTab]           = useState('active');
  const [updating, setUpdating] = useState(null);
  const [codInput, setCodInput] = useState({});
  const { toasts, showToast } = useToast();
  const [starting, setStarting] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [noProfile, setNoProfile] = useState(false);
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError]   = useState(null);
  const [gpsCoords, setGpsCoords] = useState(null);   // for debug display
  const [proofUploading, setProofUploading] = useState(null); // order.id being uploaded
  const [myPickups, setMyPickups] = useState([]);
  const [pickupsLoading, setPickupsLoading] = useState(false);
  const [pickupUpdating, setPickupUpdating] = useState(null);
  const [stopUpdating, setStopUpdating] = useState(null);
  const [stopCodInput, setStopCodInput] = useState({});
  const [failModal, setFailModal] = useState({ open: false, title: '', subtitle: '', onConfirm: null });
  const refreshRef              = useRef(null);
  const gpsRef                  = useRef(null);
  const watchRef                = useRef(null);
  const lastPosRef              = useRef(null);   // persist GPS across re-renders
  const dataRef                 = useRef(null);    // always-current data for sendPing

  const fetchOrders = useCallback(async () => {
    try {
      const statusParam = tab === 'active' ? '' : tab === 'completed' ? 'completed' : 'failed';
      const res = await api.get(`/tracking/my-orders${statusParam ? `?status=${statusParam}` : ''}`);
      if (res.success) { setData(res.data); setNoProfile(false); }
      else if (res.message?.includes('No driver profile')) { setNoProfile(true); }
    } catch (e) {
      if (e?.response?.status === 404 || e?.message?.includes('404')) setNoProfile(true);
      console.error(e);
    }
    finally { setLoading(false); }
  }, [tab]);

  useEffect(() => { setLoading(true); fetchOrders(); }, [tab]);
  useEffect(() => {
    refreshRef.current = setInterval(fetchOrders, 30000);
    return () => clearInterval(refreshRef.current);
  }, [fetchOrders]);

  /* ── Keep dataRef always current so GPS ping uses fresh data ── */
  useEffect(() => { dataRef.current = data; }, [data]);

  /* ── Continuous GPS broadcasting (every 10s when driver has active in-transit/picked_up orders) ── */
  const hasActiveTrip = (data?.orders || []).some(o => ['picked_up', 'in_transit', 'out_for_delivery'].includes(o.status));
  const driverId = data?.driver?.id;

  useEffect(() => {
    if (!hasActiveTrip || !driverId || !navigator.geolocation) {
      // Stop broadcasting if no active trip
      if (gpsRef.current) { clearInterval(gpsRef.current); gpsRef.current = null; }
      if (watchRef.current != null) { navigator.geolocation.clearWatch(watchRef.current); watchRef.current = null; }
      setGpsActive(false);
      setGpsError(null);
      return;
    }

    // Already broadcasting — don't restart
    if (gpsRef.current) return;

    setGpsActive(true);
    setGpsError(null);

    // Use watchPosition for continuous high-accuracy GPS
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        lastPosRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
          accuracy: pos.coords.accuracy,
        };
        setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setGpsError(null);
        console.log('[GPS] Position updated:', pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6), 'accuracy:', pos.coords.accuracy?.toFixed(0) + 'm');
      },
      (err) => {
        console.warn('[GPS] watchPosition Error:', err.code, err.message);
        setGpsError(err.message);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
    );

    const sendPing = async () => {
      // If watchPosition hasn't given us a fresh position, try getCurrentPosition
      if (!lastPosRef.current) {
        console.log('[GPS] No watchPosition fix yet, trying getCurrentPosition...');
        try {
          const pos = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject,
              { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
          });
          lastPosRef.current = {
            lat: pos.coords.latitude, lng: pos.coords.longitude,
            speed: pos.coords.speed, heading: pos.coords.heading,
            accuracy: pos.coords.accuracy,
          };
          setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
          console.log('[GPS] getCurrentPosition fallback:', pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6));
        } catch (err) {
          console.warn('[GPS] getCurrentPosition fallback failed:', err.message);
          return;
        }
      }
      const pos = lastPosRef.current;
      const currentData = dataRef.current;
      const currentDriverId = currentData?.driver?.id;
      const activeOrder = (currentData?.orders || []).find(o => ['picked_up', 'in_transit', 'out_for_delivery'].includes(o.status));
      if (!currentDriverId) return;
      try {
        await api.patch(`/drivers/${currentDriverId}/location`, {
          lat: pos.lat, lng: pos.lng,
          speed: pos.speed ?? null, heading: pos.heading ?? null,
          order_id: activeOrder?.id || null,
        });
        console.log('[GPS] Ping sent:', pos.lat.toFixed(6), pos.lng.toFixed(6), 'accuracy:', pos.accuracy?.toFixed(0) + 'm');
      } catch (err) { console.warn('[GPS] Ping failed:', err); }
    };

    // First ping after a short delay to let watchPosition acquire a fix
    const initialTimeout = setTimeout(sendPing, 2000);
    gpsRef.current = setInterval(sendPing, 10000);

    return () => {
      clearTimeout(initialTimeout);
      if (gpsRef.current) { clearInterval(gpsRef.current); gpsRef.current = null; }
      if (watchRef.current != null) { navigator.geolocation.clearWatch(watchRef.current); watchRef.current = null; }
      setGpsActive(false);
    };
  }, [hasActiveTrip, driverId]);

  const getGPS = () => new Promise(resolve => {
    // Use cached position from watchPosition if available (faster)
    if (lastPosRef.current) return resolve({ lat: lastPosRef.current.lat, lng: lastPosRef.current.lng });
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  const advanceStatus = async (order) => {
    const next = NEXT_STATUS[order.status];
    if (!next) return;

    setUpdating(order.id);
    const gps = await getGPS();
    const payload = { status: next, lat: gps?.lat, lng: gps?.lng };

    // COD collection
    if (next === 'delivered' && order.payment_method === 'cod') {
      const amt = codInput[order.id];
      if (amt) payload.cod_collected_amount = parseFloat(amt);
    }

    try {
      const res = await api.patch(`/tracking/${order.tracking_token}/status`, payload);
      if (res.success) {
        showToast(t('driverDashboard.status_updated', { orderNumber: order.order_number, status: t('driverDashboard.status_' + next) }));
        fetchOrders();
      } else {
        showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
      }
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setUpdating(null); }
  };

  /* Proof-of-delivery photo upload (order-level) */
  const uploadProof = async (orderId, file) => {
    if (!file) return;
    setProofUploading(orderId);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`/api/uploads/orders/${orderId}/proof`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` },
        body: formData,
      });
      const data = await res.json();
      if (data.success) {
        showToast(t('driverDashboard.proof_uploaded_toast'));
        fetchOrders();
      } else {
        showToast(data.message || t('driverDashboard.upload_failed'), 'error');
      }
    } catch {
      showToast(t('driverDashboard.network_error_upload'), 'error');
    } finally {
      setProofUploading(null);
    }
  };

  /* Per-stop proof photo upload */
  const [stopProofUploading, setStopProofUploading] = useState(null);
  const uploadStopProof = async (stopId, file) => {
    if (!file) return;
    setStopProofUploading(stopId);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`/api/uploads/stops/${stopId}/proof`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` },
        body: formData,
      });
      const data = await res.json();
      if (data.success) {
        showToast(t('driverDashboard.proof_uploaded_toast'));
        fetchOrders();
      } else {
        showToast(data.message || t('driverDashboard.upload_failed'), 'error');
      }
    } catch {
      showToast(t('driverDashboard.network_error_upload'), 'error');
    } finally {
      setStopProofUploading(null);
    }
  };

  const markFailed = (order) => {
    setFailModal({
      open: true,
      title: t('driverDashboard.delivery_failed_note', { defaultValue: 'Delivery Failed' }),
      subtitle: `#${order.order_number}`,
      onConfirm: async (reason) => {
        setUpdating(order.id);
        const gps = await getGPS();
        try {
          const res = await api.patch(`/tracking/${order.tracking_token}/status`, {
            status: 'failed', lat: gps?.lat, lng: gps?.lng, note: reason || t('driverDashboard.delivery_failed_note'),
          });
          if (res.success) {
            showToast(t('driverDashboard.marked_as_failed', { orderNumber: order.order_number }), 'error');
            fetchOrders();
          } else {
            showToast(res.message || t('driverDashboard.failed_toast'), 'error');
          }
        } catch { showToast(t('driverDashboard.network_error'), 'error'); }
        finally { setUpdating(null); }
      },
    });
  };

  /* Start Trip */
  const startTrip = async () => {
    setStarting(true);
    const gps = await getGPS();
    try {
      const res = await api.post('/tracking/start-trip', { lat: gps?.lat, lng: gps?.lng });
      if (res.success) {
        showToast(res.message || t('driverDashboard.orders_started', { count: res.started }));
        fetchOrders();
      } else {
        showToast(res.message || t('driverDashboard.failed_to_start_trip'), 'error');
      }
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setStarting(false); }
  };

  const copyToken = (token) => {
    navigator.clipboard.writeText(`${window.location.origin}/track/${token}`);
    showToast(t('driverDashboard.tracking_link_copied'));
  };

  /* ── Pickup actions for driver ── */
  const fetchMyPickups = useCallback(async () => {
    setPickupsLoading(true);
    try {
      const res = await api.get('/pickup/driver/my-pickups');
      if (res.success) setMyPickups(res.data || []);
    } catch (e) { console.error('fetchMyPickups error:', e); }
    finally { setPickupsLoading(false); }
  }, []);

  useEffect(() => {
    if (tab === 'pickups') fetchMyPickups();
  }, [tab]);

  const handlePickupArrived = async (orderId) => {
    setPickupUpdating(orderId);
    const gps = await getGPS();
    try {
      const res = await api.post(`/pickup/${orderId}/arrived`, { lat: gps?.lat, lng: gps?.lng });
      if (res.success) {
        showToast(t('driverDashboard.pickup_arrived_toast'));
        fetchMyPickups();
      } else showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setPickupUpdating(null); }
  };

  const handlePickupConfirm = async (orderId) => {
    setPickupUpdating(orderId);
    const gps = await getGPS();
    try {
      const res = await api.post(`/pickup/${orderId}/confirm`, { lat: gps?.lat, lng: gps?.lng });
      if (res.success) {
        showToast(t('driverDashboard.pickup_confirmed_toast'));
        fetchMyPickups();
        fetchOrders(); // refresh delivery orders too since status changed
      } else showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setPickupUpdating(null); }
  };

  const handlePickupFailed = (orderId) => {
    setFailModal({
      open: true,
      title: t('driverDashboard.pickup_failed_toast', { defaultValue: 'Pickup Failed' }),
      subtitle: '',
      onConfirm: async (reason) => {
        setPickupUpdating(orderId);
        const gps = await getGPS();
        try {
          const res = await api.post(`/pickup/${orderId}/fail`, { reason: reason || 'Pickup failed', lat: gps?.lat, lng: gps?.lng });
          if (res.success) {
            showToast(t('driverDashboard.pickup_failed_toast'), 'error');
            fetchMyPickups();
            fetchOrders();
          } else showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
        } catch { showToast(t('driverDashboard.network_error'), 'error'); }
        finally { setPickupUpdating(null); }
      },
    });
  };

  /* ── Per-order pickup confirm (assigned → picked_up) ── */
  const confirmPickup = async (order) => {
    setUpdating(order.id);
    const gps = await getGPS();
    try {
      const res = await api.patch(`/tracking/${order.tracking_token}/status`, {
        status: 'picked_up', lat: gps?.lat, lng: gps?.lng, note: 'Pickup confirmed by driver',
      });
      if (res.success) {
        showToast(t('driverDashboard.pickup_confirmed_toast', { defaultValue: 'Pickup confirmed!' }));
        fetchOrders();
      } else {
        showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
      }
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setUpdating(null); }
  };

  /* ── Start delivery (picked up, or from a warehouse → out for delivery) ── */
  const startDelivery = async (order) => {
    setUpdating(order.id);
    const gps = await getGPS();
    try {
      const res = await api.patch(`/tracking/${order.tracking_token}/status`, {
        status: 'out_for_delivery', lat: gps?.lat, lng: gps?.lng, note: 'Delivery started by driver',
      });
      if (res.success) {
        showToast(t('driverDashboard.delivery_started', { defaultValue: 'Delivery started!' }));
        fetchOrders();
      } else {
        showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
      }
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setUpdating(null); }
  };

  /* ── Stop-level actions for multi-stop delivery ── */
  const markStopArrived = async (orderId, stopId) => {
    setStopUpdating(stopId);
    const gps = await getGPS();
    try {
      const res = await api.patch(`/multi-stop/orders/${orderId}/stops/${stopId}/status`, {
        status: 'arrived', lat: gps?.lat, lng: gps?.lng,
      });
      if (res.success) {
        showToast(t('driverDashboard.stop_arrived', { defaultValue: 'Arrived at stop' }));
        fetchOrders();
      } else showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setStopUpdating(null); }
  };

  const markStopCompleted = async (orderId, stopId) => {
    setStopUpdating(stopId);
    const gps = await getGPS();
    try {
      const res = await api.patch(`/multi-stop/orders/${orderId}/stops/${stopId}/status`, {
        status: 'completed', lat: gps?.lat, lng: gps?.lng,
      });
      if (res.success) {
        showToast(
          res.data?.order_auto_completed
            ? t('driverDashboard.all_stops_done', { defaultValue: 'All stops delivered! Order complete.' })
            : t('driverDashboard.stop_delivered', { defaultValue: 'Stop delivered!' })
        );
        fetchOrders();
      } else showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setStopUpdating(null); }
  };

  const markStopFailed = (orderId, stopId, currentStopStatus) => {
    setFailModal({
      open: true,
      title: t('driverDashboard.stop_failed_toast', { defaultValue: 'Stop Failed' }),
      subtitle: '',
      onConfirm: async (reason) => {
        setStopUpdating(stopId);
        const gps = await getGPS();
        try {
          // Stops must be "arrived" before they can transition to "failed"
          if (currentStopStatus === 'pending') {
            const arrRes = await api.patch(`/multi-stop/orders/${orderId}/stops/${stopId}/status`, {
              status: 'arrived', lat: gps?.lat, lng: gps?.lng,
            });
            if (!arrRes.success) { showToast(arrRes.message || t('driverDashboard.failed_to_update'), 'error'); return; }
          }
          const res = await api.patch(`/multi-stop/orders/${orderId}/stops/${stopId}/status`, {
            status: 'failed', failure_reason: reason || 'Delivery failed', lat: gps?.lat, lng: gps?.lng,
          });
          if (res.success) {
            showToast(t('driverDashboard.stop_failed_toast', { defaultValue: 'Stop marked as failed' }), 'error');
            fetchOrders();
          } else showToast(res.message || t('driverDashboard.failed_to_update'), 'error');
        } catch { showToast(t('driverDashboard.network_error'), 'error'); }
        finally { setStopUpdating(null); }
      },
    });
  };

  /* ── End Order (when all stops are terminal but order is still in_transit) ── */
  const endOrder = async (order) => {
    setUpdating(order.id);
    const gps = await getGPS();
    const stps = (order.stops || []).filter(s => s.stop_type === 'delivery' || !s.stop_type || s.stop_type === '');
    const allFailed = stps.length > 0 && stps.every(s => s.status === 'failed');
    try {
      if (allFailed) {
        const res = await api.patch(`/tracking/${order.tracking_token}/status`, {
          status: 'failed', lat: gps?.lat, lng: gps?.lng, note: 'All stops failed — order ended by driver',
        });
        if (res.success) { showToast(t('driverDashboard.marked_as_failed', { orderNumber: order.order_number }), 'error'); fetchOrders(); }
        else showToast(res.message || t('driverDashboard.failed_toast'), 'error');
      } else {
        const res = await api.patch(`/tracking/${order.tracking_token}/status`, {
          status: 'delivered', lat: gps?.lat, lng: gps?.lng, note: 'Partial delivery — order ended by driver',
        });
        if (res.success) { showToast(t('driverDashboard.order_completed', { orderNumber: order.order_number, defaultValue: `Order ${order.order_number} completed` })); fetchOrders(); }
        else showToast(res.message || t('driverDashboard.failed_toast'), 'error');
      }
    } catch { showToast(t('driverDashboard.network_error'), 'error'); }
    finally { setUpdating(null); }
  };

  const stats = data?.stats || {};
  const allTimeStats = data?.allTimeStats || {};
  const tabCounts = data?.tabCounts || {};
  const orders = data?.orders || [];
  const driver = data?.driver || {};
  const today = new Date().toLocaleDateString('en-AE', { weekday: 'long', day: 'numeric', month: 'long' });
  const assignedCount = orders.filter(o => o.status === 'assigned').length;
  const deliveryRate = allTimeStats.total_orders > 0 ? Math.round((allTimeStats.total_delivered / allTimeStats.total_orders) * 100) : 0;

  /* ── No driver profile state ── */
  if (noProfile && !loading) {
    return (
      <div className="dp-no-profile">
        <div className="dp-no-profile-icon">
          <WarningTriangle width={40} height={40} color="#dc2626" />
        </div>
        <h2 style={{textAlign: 'center'}}>{t("driverDashboard.no_profile")}</h2>
        <p>{t('driverDashboard.no_profile_message')}</p>
        <Toast toasts={toasts} />
      </div>
    );
  }

  return (
    <div className="driver-portal">

      {/* ═══ Hero Header ═══ */}
      <div className="dp-hero">
        <div className="dp-hero-top">
          <div>
            <div className="dp-hero-greeting">{today}</div>
            <h2 className="dp-hero-name">
              {driver.name ? t('driverDashboard.greeting', { name: driver.name.split(' ')[0] }) : t('driverDashboard.my_deliveries')}
            </h2>
            <div className="dp-hero-status">
              <span className={`dp-status-dot ${driver.status || 'offline'}`} />
              <span className="dp-status-text">{t('driverDashboard.driver_status_' + (driver.status || 'busy'))}</span>
              {gpsActive && !gpsError && (
                <span className="dp-gps-badge">
                  <span className="dp-gps-dot" />
                  {t('driverDashboard.gps_live')}
                </span>
              )}
              {gpsActive && gpsError && (
                <span className="dp-gps-badge" style={{ background: 'rgba(239,68,68,0.15)', color: '#dc2626' }}>
                  <WarningTriangle width={11} height={11} /> {t('driverDashboard.gps_error_label')}
                </span>
              )}
            </div>
            {/* GPS coordinates debug — shows driver their actual tracked position */}
            {gpsActive && gpsCoords && (
              <div style={{ marginTop: 6, fontSize: 11, color: 'rgba(255,255,255,0.6)', fontFamily: 'monospace' }}>
                {gpsCoords.lat.toFixed(6)}, {gpsCoords.lng.toFixed(6)} ±{gpsCoords.accuracy?.toFixed(0) || '?'}m
              </div>
            )}
            {gpsActive && gpsError && (
              <div style={{ marginTop: 6, fontSize: 11, color: '#fca5a5' }}>
                {t('driverDashboard.gps_error_hint', { error: gpsError })}
              </div>
            )}
          </div>
          <div className="dp-hero-actions">
            <button onClick={() => { setLoading(true); fetchOrders(); }} title={t('driverDashboard.refresh')} className="dp-btn-refresh">
              <Refresh width={16} height={16} />
            </button>
            <button onClick={() => navigate('/driver/scan')} className="dp-btn-scan">
              <Eye width={14} height={14} /> {t('driverDashboard.scan')}
            </button>
          </div>
        </div>

        {/* Quick Stats Row Inside Hero — Today */}
        <div className="dp-today-label">{t("driverDashboard.today_performance")}</div>
        <div className="dp-today-grid">
          {[
            { label: t('driverDashboard.stat_active'),    value: stats.active || 0,   icon: <Package width={18} height={18} color="#f97316" />, bg: 'rgba(249,115,22,0.12)' },
            { label: t('driverDashboard.stat_delivered'), value: stats.delivered || 0, icon: <CheckCircle width={18} height={18} color="#16a34a" />, bg: 'rgba(34,197,94,0.12)' },
            { label: t('driverDashboard.stat_failed'),    value: stats.failed || 0,   icon: <Xmark width={18} height={18} color="#dc2626" />, bg: 'rgba(239,68,68,0.12)' },
            { label: t('driverDashboard.stat_revenue'),   value: fmtAED(stats.revenue), icon: <DollarCircle width={18} height={18} color="#0ea5e9" />, bg: 'rgba(14,165,233,0.12)' },
          ].map(s => (
            <div key={s.label} className="dp-today-card" style={{ background: s.bg }}>
              <div className="tc-icon">{s.icon}</div>
              <div className="tc-value">{s.value}</div>
              <div className="tc-label">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ═══ All-Time Stats Card ═══ */}
      {allTimeStats.total_orders > 0 && (
        <div className="dp-alltime">
          <div className="dp-alltime-header">
            <h3 className="dp-alltime-title">{t("driverDashboard.overall_performance")}</h3>
            <span className={`dp-rate-badge ${deliveryRate >= 90 ? 'excellent' : deliveryRate >= 70 ? 'good' : 'poor'}`}>
              {t('driverDashboard.success_badge', { rate: deliveryRate })}
            </span>
          </div>
          <div className="dp-alltime-grid">
            {[
              { label: t('driverDashboard.total_orders'), value: allTimeStats.total_orders, color: '#3b82f6', bg: '#eff6ff' },
              { label: t('driverDashboard.stat_delivered'), value: allTimeStats.total_delivered, color: '#16a34a', bg: '#f0fdf4' },
              { label: t('driverDashboard.stat_failed'), value: allTimeStats.total_failed, color: '#dc2626', bg: '#fef2f2' },
              { label: t('driverDashboard.earned'), value: fmtAED(allTimeStats.total_revenue), color: '#0369a1', bg: '#f0f9ff' },
            ].map(s => (
              <div key={s.label} className="dp-alltime-stat" style={{ background: s.bg }}>
                <div className="as-value" style={{ color: s.color }}>{s.value}</div>
                <div className="as-label">{s.label}</div>
              </div>
            ))}
          </div>
          {/* Progress bar */}
          <div className="dp-rate-bar-wrap">
            <div className="dp-rate-bar-label">
              <span>{t("driverDashboard.delivery_success_rate")}</span>
              <span>{deliveryRate}%</span>
            </div>
            <div className="dp-rate-bar">
              <div className="dp-rate-bar-fill" style={{
                width: `${deliveryRate}%`,
                background: deliveryRate >= 90 ? 'linear-gradient(90deg, #22c55e, #16a34a)' : deliveryRate >= 70 ? 'linear-gradient(90deg, #f59e0b, #d97706)' : 'linear-gradient(90deg, #ef4444, #dc2626)',
              }} />
            </div>
          </div>
        </div>
      )}

      {/* ═══ Start Trip Banner ═══ */}
      {tab === 'active' && assignedCount > 0 && (
        <button onClick={startTrip} disabled={starting} className="dp-start-trip">
          <Package width={20} height={20} />
          {starting ? t('driverDashboard.starting_trip') : t('driverDashboard.confirm_all_pickups', { defaultValue: `Confirm Pickups \u2014 ${assignedCount} Order${assignedCount > 1 ? 's' : ''}`, count: assignedCount })}
        </button>
      )}

      {/* ═══ Tabs ═══ */}
      <div className="dp-tabs">
        {[
          { key: 'active',    label: t('driverDashboard.tab_active'),    count: tabCounts.active,    color: '#f97316' },
          { key: 'pickups',   label: t('driverDashboard.tab_pickups'),   count: myPickups.length || null, color: '#7c3aed' },
          { key: 'completed', label: t('driverDashboard.tab_delivered'), count: tabCounts.delivered, color: '#16a34a' },
          { key: 'failed',    label: t('driverDashboard.tab_failed'),    count: tabCounts.failed,    color: '#dc2626' },
        ].map(tabItem => (
          <button key={tabItem.key} onClick={() => setTab(tabItem.key)}
            className={`dp-tab ${tab === tabItem.key ? 'active' : ''}`}
            style={tab === tabItem.key ? { color: tabItem.color } : undefined}>
            {tabItem.label}
            {tabItem.count != null && (
              <span className="dp-tab-count" style={{
                background: tab === tabItem.key ? tabItem.color + '15' : '#e2e8f0',
                color: tab === tabItem.key ? tabItem.color : '#94a3b8',
              }}>{tabItem.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* ═══ Pickups Tab Content ═══ */}
      {tab === 'pickups' ? (
        pickupsLoading ? (
          <CardListSkeleton count={4} />
        ) : myPickups.length === 0 ? (
          <div className="dp-empty">
            <div className="dp-empty-icon">
              <HandBrake width={40} height={40} style={{ color: '#cbd5e1' }} />
            </div>
            <h3>{t('driverDashboard.no_pickups')}</h3>
            <p>{t('driverDashboard.no_pickups_hint')}</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {myPickups.map(p => {
              const isPending = p.pickup_status === 'pending_pickup';
              const isScheduled = p.pickup_status === 'pickup_scheduled';
              const isDriverArrived = p.pickup_status === 'driver_arrived';
              const isUpdating = pickupUpdating === p.id;
              const scheduleTime = p.pickup_scheduled_at ? new Date(p.pickup_scheduled_at) : null;
              const scheduleEnd = p.pickup_scheduled_end ? new Date(p.pickup_scheduled_end) : null;

              return (
                <div key={p.id} className="dp-order-card">
                  {/* Header */}
                  <div className="dp-order-header" style={{
                    background: isDriverArrived
                      ? 'linear-gradient(135deg, #16a34a, #15803d)'
                      : isScheduled
                        ? 'linear-gradient(135deg, #3b82f6, #2563eb)'
                        : 'linear-gradient(135deg, #f59e0b, #d97706)',
                  }}>
                    <div>
                      <div className="dp-order-number">{p.order_number}</div>
                      <div className="dp-order-time">
                        <HandBrake width={10} height={10} /> {t('driverDashboard.pickup_order')}
                      </div>
                    </div>
                    <div className="dp-order-badges">
                      <span className="dp-status-pill">
                        {isDriverArrived ? t('driverDashboard.pickup_arrived') : isScheduled ? t('driverDashboard.pickup_scheduled') : t('driverDashboard.pickup_pending')}
                      </span>
                    </div>
                  </div>

                  {/* Pickup Progress Steps */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 0, margin: '12px 16px 8px', padding: '0 4px' }}>
                    {[
                      { key: 'assigned', label: t('driverDashboard.step_assigned'), color: '#7c3aed' },
                      { key: 'en_route', label: t('driverDashboard.pickup_en_route'), color: '#f59e0b' },
                      { key: 'arrived', label: t('driverDashboard.pickup_arrived'), color: '#3b82f6' },
                      { key: 'picked_up', label: t('driverDashboard.step_picked_up'), color: '#16a34a' },
                    ].map((step, i, arr) => {
                      const stepOrder = ['pending_pickup', 'pickup_scheduled', 'driver_arrived', 'picked_up'];
                      const currentIdx = stepOrder.indexOf(p.pickup_status);
                      const done = i <= currentIdx;
                      const active = i === currentIdx;
                      return (
                        <div key={step.key} style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                            <div style={{
                              width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                              background: done ? step.color : '#e2e8f0', color: done ? '#fff' : '#94a3b8',
                              fontSize: 10, fontWeight: 700, flexShrink: 0, transition: 'all 0.3s',
                              boxShadow: active ? `0 0 0 4px ${step.color}25` : 'none',
                            }}>
                              {done ? <Check width={13} height={13} /> : i + 1}
                            </div>
                            <span style={{ fontSize: 9, fontWeight: 600, color: done ? step.color : '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                              {step.label}
                            </span>
                          </div>
                          {i < arr.length - 1 && (
                            <div style={{ flex: 1, height: 3, background: i < currentIdx ? step.color : '#e2e8f0', borderRadius: 2, transition: 'all 0.3s', marginBottom: 16 }} />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Pickup From (Sender Info) */}
                  <div className="dp-recipient">
                    <div style={{
                      fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase',
                      letterSpacing: '0.05em', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 4,
                    }}>
                      <HandBrake width={11} height={11} /> {t('driverDashboard.pickup_from')}
                    </div>
                    <div className="dp-recipient-row">
                      <div className="dp-recipient-avatar" style={{ background: '#ede9fe' }}>
                        <User width={18} height={18} color="#7c3aed" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <div className="dp-recipient-name">{p.sender_name || p.client_name || '—'}</div>
                        {p.sender_phone && (
                          <a href={`tel:${p.sender_phone}`} className="dp-recipient-phone">
                            <Phone width={11} height={11} /> <bdi dir="ltr">{p.sender_phone}</bdi>
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Sender address */}
                    {p.sender_address && (
                      <div className="dp-address">
                        <MapPin width={14} height={14} color="#94a3b8" style={{ marginTop: 2, flexShrink: 0 }} />
                        <span>{p.sender_address}</span>
                      </div>
                    )}

                    {/* Navigate to sender */}
                    {p.sender_address && (
                      <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.sender_address)}`}
                        target="_blank" rel="noreferrer" className="dp-navigate no-coords">
                        <MapPin width={14} height={14} /> {t('driverDashboard.navigate_to_pickup')}
                      </a>
                    )}
                  </div>

                  {/* Deliver To (brief) */}
                  <div style={{ margin: '0 16px 12px', background: '#f8fafc', borderRadius: 10, padding: '10px 12px' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>
                      {t('driverDashboard.deliver_to')}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>
                      {p.recipient_name} · {[p.recipient_area, p.recipient_emirate].filter(Boolean).join(', ') || p.recipient_address || '—'}
                    </div>
                  </div>

                  {/* Schedule info */}
                  {scheduleTime && (
                    <div style={{ margin: '0 16px 12px', display: 'flex', alignItems: 'center', gap: 8, background: '#eff6ff', borderRadius: 10, padding: '10px 12px' }}>
                      <Calendar width={14} height={14} color="#3b82f6" />
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#1d4ed8' }}>
                        {scheduleTime.toLocaleDateString('en-AE', { day: '2-digit', month: 'short' })}
                        {' '}
                        {scheduleTime.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit' })}
                        {scheduleEnd && (<> — {scheduleEnd.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit' })}</>)}
                      </div>
                    </div>
                  )}

                  {/* Pickup notes */}
                  {p.pickup_notes && (
                    <div className="dp-instructions" style={{ margin: '0 16px 12px' }}>
                      <WarningTriangle width={14} height={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span><strong>{t('driverDashboard.note')}</strong> {p.pickup_notes}</span>
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="dp-actions">
                    <div className="dp-action-row">
                      {(isPending || isScheduled) && (
                        <button onClick={() => handlePickupArrived(p.id)} disabled={isUpdating}
                          className="dp-btn-advance"
                          style={{ background: 'linear-gradient(135deg, #3b82f6, #2563eb)', boxShadow: '0 4px 16px rgba(59,130,246,0.35)' }}>
                          {isUpdating ? (
                            <><div className="dp-btn-spinner" /> {t('driverDashboard.processing')}</>
                          ) : (
                            <><MapPin width={16} height={16} /> {t('driverDashboard.arrived_at_pickup')}</>
                          )}
                        </button>
                      )}
                      {isDriverArrived && p.status === 'pending' && (
                        <span className="dp-pickup-wait" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px 12px', borderRadius: 12, background: '#f1f5f9', color: '#475569', fontSize: 13, fontWeight: 600, textAlign: 'center' }}>
                          {t('driverDashboard.pickup_wait_confirm', 'Waiting for the team to confirm this order')}
                        </span>
                      )}
                      {isDriverArrived && p.status !== 'pending' && (
                        <button onClick={() => handlePickupConfirm(p.id)} disabled={isUpdating}
                          className="dp-btn-advance"
                          style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)', boxShadow: '0 4px 16px rgba(34,197,94,0.35)' }}>
                          {isUpdating ? (
                            <><div className="dp-btn-spinner" /> {t('driverDashboard.processing')}</>
                          ) : (
                            <><CheckCircle width={16} height={16} /> {t('driverDashboard.confirm_pickup')}</>
                          )}
                        </button>
                      )}
                      <button onClick={() => handlePickupFailed(p.id)} disabled={isUpdating} className="dp-btn-fail">
                        <Xmark width={14} height={14} /> {t('driverDashboard.pickup_fail')}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (

      /* ═══ Orders List ═══ */
      loading ? (
        <CardListSkeleton count={5} />
      ) : orders.length === 0 ? (
        <div className="dp-empty">
          <div className="dp-empty-icon">
            <Package width={40} height={40} style={{ color: '#cbd5e1' }} />
          </div>
          <h3>{tab === 'active' ? t('driverDashboard.no_active_deliveries') : tab === 'completed' ? t('driverDashboard.no_delivered_orders') : t('driverDashboard.no_failed_orders')}</h3>
          <p>{tab === 'active' ? t('driverDashboard.empty_active_hint') : t('driverDashboard.empty_history_hint')}</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {orders.map(order => {
            const m = STATUS_META[order.status] || STATUS_META.assigned;
            const isUpdating = updating === order.id;

            // Phase detection
            const isPickupPhase = ['assigned', 'accepted', 'pickup_assigned'].includes(order.status);
            const isPickupDone = ['picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery', 'delivered'].includes(order.status);
            const isDeliveryPhase = ['picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'].includes(order.status);
            const isTerminal = ['delivered', 'failed', 'returned', 'cancelled'].includes(order.status);

            // Stops and packages
            const stops = order.stops || [];
            const packages = order.packages || [];
            const deliveryStops = stops.filter(s => s.stop_type === 'delivery' || !s.stop_type || s.stop_type === '');
            const completedStops = deliveryStops.filter(s => s.status === 'completed').length;
            const totalStopsCount = deliveryStops.length;

            // COD summary
            const totalStopCod = deliveryStops.reduce((sum, s) => sum + (parseFloat(s.cod_amount) || 0), 0);
            const totalCod = totalStopCod > 0 ? totalStopCod : parseFloat(order.cod_amount) || 0;

            // Match packages to stops: a linked stop is its box and the rest of that drop off (lib/stopPackages.js)
            const getStopPackages = (stop) => {
              if (stop.package_id) return linkedStopPackages(stop, packages, stops);
              return packages.filter(p =>
                (p.recipient_name || '').trim().toLowerCase() === (stop.contact_name || '').trim().toLowerCase()
              );
            };

            // For single-stop orders with no order_stops rows, create virtual stop
            const effectiveStops = deliveryStops.length > 0 ? deliveryStops : [{
              id: null, sequence_number: 1, stop_type: 'delivery',
              contact_name: order.recipient_name, contact_phone: order.recipient_phone,
              address: order.recipient_address, area: order.recipient_area,
              emirate: order.recipient_emirate, lat: order.recipient_lat, lng: order.recipient_lng,
              status: isTerminal ? (order.status === 'delivered' ? 'completed' : 'failed') : 'pending',
              cod_amount: order.cod_amount, special_instructions: order.special_instructions,
              _virtual: true,
            }];

            return (
              <div key={order.id} className="dp-order-card">
                {/* ── Order Header with gradient ── */}
                <div className="dp-order-header" style={{ background: m.gradient }}>
                  <div>
                    <div className="dp-order-number">{order.order_number}</div>
                    <div className="dp-order-time"><Clock width={10} height={10} /> {fmtFull(order.created_at)}</div>
                  </div>
                  <div className="dp-order-badges">
                    <span className="dp-status-pill">{t('driverDashboard.status_' + order.status)}</span>
                    {totalStopsCount > 0 && (
                      <span className="dp-status-pill" style={{ background: 'rgba(255,255,255,0.25)' }}>
                        <Package width={10} height={10} /> {completedStops}/{totalStopsCount}
                      </span>
                    )}
                    <button onClick={() => copyToken(order.tracking_token)} title={t('driverDashboard.copy_tracking')} className="dp-copy-btn">
                      <Copy width={14} height={14} />
                    </button>
                  </div>
                </div>

                {/* Progress Steps */}
                {!isTerminal && <div className="dp-progress-wrap"><ProgressSteps current={order.status} /></div>}

                {/* ═══ PICKUP SECTION (Assigned orders) ═══ */}
                {isPickupPhase && (
                  <div style={{ margin: '0 16px 12px' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Package width={12} height={12} /> {t('driverDashboard.pickup_from', { defaultValue: 'PICKUP FROM' })}
                    </div>

                    {/* Sender info card */}
                    <div style={{ background: '#faf5ff', borderRadius: 12, padding: '12px 14px', border: '1.5px solid #e9d5ff' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#ede9fe', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <User width={18} height={18} color="#7c3aed" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 14, color: '#1e1b4b' }}>{order.sender_name || order.client_name || '\u2014'}</div>
                          {order.sender_phone && (
                            <a href={`tel:${order.sender_phone}`} style={{ fontSize: 12, color: '#7c3aed', fontWeight: 600, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                              <Phone width={11} height={11} /> <bdi dir="ltr">{order.sender_phone}</bdi>
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Pickup address */}
                      {order.sender_address && (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 10, paddingLeft: 2 }}>
                          <MapPin width={14} height={14} color="#7c3aed" style={{ marginTop: 2, flexShrink: 0 }} />
                          <span style={{ fontSize: 13, color: '#334155', lineHeight: 1.4 }}>{order.sender_address}</span>
                        </div>
                      )}

                      {/* Navigate to pickup */}
                      {order.sender_address && (
                        <a href={order.sender_lat && order.sender_lng
                          ? `https://www.google.com/maps/dir/?api=1&destination=${order.sender_lat},${order.sender_lng}`
                          : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(order.sender_address)}`}
                          target="_blank" rel="noreferrer"
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 0', borderRadius: 8, background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: 13, textDecoration: 'none', marginBottom: 10 }}>
                          <MapPin width={14} height={14} /> {t('driverDashboard.navigate_to_pickup', { defaultValue: 'Navigate to Pickup' })}
                        </a>
                      )}

                      {/* Package summary tiles */}
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        <div style={{ flex: 1, background: '#ede9fe', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#7c3aed' }}>{packages.length || order.total_packages || 1}</div>
                          <div style={{ fontSize: 10, color: '#7c3aed', fontWeight: 600, textTransform: 'uppercase' }}>{t('driverDashboard.packages_lbl', { defaultValue: 'Packages' })}</div>
                        </div>
                        <div style={{ flex: 1, background: '#ede9fe', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
                          <div style={{ fontSize: 16, fontWeight: 800, color: '#7c3aed' }}>{effectiveStops.length}</div>
                          <div style={{ fontSize: 10, color: '#7c3aed', fontWeight: 600, textTransform: 'uppercase' }}>{t('driverDashboard.stops_lbl', { defaultValue: 'Stops' })}</div>
                        </div>
                        {totalCod > 0 && (
                          <div style={{ flex: 1, background: '#fef3c7', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
                            <div style={{ fontSize: 14, fontWeight: 800, color: '#d97706' }}>{cur} {totalCod.toFixed(0)}</div>
                            <div style={{ fontSize: 10, color: '#d97706', fontWeight: 600, textTransform: 'uppercase' }}>COD</div>
                          </div>
                        )}
                      </div>

                      {/* Package barcodes */}
                      {packages.length > 0 && (
                        <div style={{ marginTop: 10 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 4 }}>
                            {t('driverDashboard.package_barcodes', { defaultValue: 'Package Barcodes' })}
                          </div>
                          {packages.map(pkg => (
                            <div key={pkg.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fff', borderRadius: 6, padding: '5px 8px', marginBottom: 3, fontSize: 12 }}>
                              <span style={{ fontWeight: 700, fontFamily: 'monospace', color: '#334155' }}>{pkg.barcode}</span>
                              {parseFloat(pkg.cod_amount) > 0 && <span style={{ color: '#d97706', fontWeight: 600, fontSize: 11 }}>COD {parseFloat(pkg.cod_amount).toFixed(0)}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Delivery stops preview */}
                    {effectiveStops.length > 0 && (
                      <div style={{ marginTop: 12, background: '#f8fafc', borderRadius: 10, padding: '10px 12px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                          {t('driverDashboard.delivery_stops_preview', { defaultValue: 'DELIVERY STOPS' })} ({effectiveStops.length})
                        </div>
                        {effectiveStops.slice(0, 4).map((stop, i) => (
                          <div key={stop.id || i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: i < Math.min(effectiveStops.length, 4) - 1 ? '1px solid #e2e8f0' : 'none' }}>
                            <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#94a3b8', flexShrink: 0 }}>{i + 1}</div>
                            <div style={{ flex: 1, fontSize: 13, fontWeight: 600, color: '#64748b' }}>{stop.contact_name || '\u2014'}</div>
                            {parseFloat(stop.cod_amount) > 0 && (
                              <span style={{ fontSize: 11, fontWeight: 700, color: '#d97706' }}>{cur} {parseFloat(stop.cod_amount).toFixed(0)}</span>
                            )}
                          </div>
                        ))}
                        {effectiveStops.length > 4 && (
                          <div style={{ fontSize: 11, color: '#94a3b8', textAlign: 'center', marginTop: 4 }}>+{effectiveStops.length - 4} {t('driverDashboard.more_stops', { defaultValue: 'more stops' })}</div>
                        )}
                      </div>
                    )}

                    {/* Pickup action buttons */}
                    <div style={{ marginTop: 14, display: 'flex', gap: 10 }}>
                      <button onClick={() => confirmPickup(order)} disabled={isUpdating}
                        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', borderRadius: 12, border: 'none', fontWeight: 700, fontSize: 14, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg, #22c55e, #16a34a)', boxShadow: '0 4px 16px rgba(34,197,94,0.35)' }}>
                        {isUpdating
                          ? <><div className="dp-btn-spinner" /> {t('driverDashboard.processing')}</>
                          : <><CheckCircle width={16} height={16} /> {t('driverDashboard.confirm_pickup', { defaultValue: 'Confirm Pickup' })}</>}
                      </button>
                      <button onClick={() => handlePickupFailed(order.id)} disabled={isUpdating} className="dp-btn-fail" style={{ padding: '12px 16px' }}>
                        <Xmark width={14} height={14} /> {t('driverDashboard.failed_btn')}
                      </button>
                    </div>
                  </div>
                )}

                {/* ═══ PICKUP COMPLETED BANNER ═══ */}
                {isPickupDone && !isTerminal && (
                  <div style={{ margin: '0 16px 8px', display: 'flex', alignItems: 'center', gap: 8, background: '#f0fdf4', borderRadius: 10, padding: '8px 12px', border: '1px solid #bbf7d0' }}>
                    <CheckCircle width={16} height={16} color="#16a34a" />
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#16a34a' }}>{t('driverDashboard.pickup_completed_banner', { defaultValue: 'Pickup Completed' })}</span>
                    {order.picked_up_at && <span style={{ fontSize: 11, color: '#86efac', marginLeft: 'auto' }}>{fmtTime(order.picked_up_at)}</span>}
                  </div>
                )}

                {/* ═══ START DELIVERY BUTTON (picked_up → in_transit) ═══ */}
                {(order.status === 'picked_up' || order.status === 'delivery_assigned') && (
                  <div style={{ margin: '0 16px 12px' }}>
                    <button onClick={() => startDelivery(order)} disabled={isUpdating}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', borderRadius: 12, border: 'none', fontWeight: 700, fontSize: 14, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg, #0ea5e9, #0369a1)', boxShadow: '0 4px 16px rgba(14,165,233,0.35)' }}>
                      {isUpdating
                        ? <><div className="dp-btn-spinner" /> {t('driverDashboard.processing')}</>
                        : <><DeliveryTruck width={16} height={16} /> {t('driverDashboard.start_delivery', { defaultValue: 'Start Delivery' })}</>}
                    </button>
                  </div>
                )}

                {/* ═══ DELIVERY STOPS SECTION (in_transit, out_for_delivery) ═══ */}
                {(order.status === 'in_transit' || order.status === 'out_for_delivery') && (
                  <div style={{ margin: '0 16px 12px' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <DeliveryTruck width={12} height={12} /> {t('driverDashboard.delivery_stops_heading', { defaultValue: 'DELIVERY STOPS' })} ({completedStops}/{effectiveStops.length})
                    </div>

                    {effectiveStops.map((stop, idx) => {
                      const isActive = stop.status === 'pending' || stop.status === 'arrived';
                      const isCompleted = stop.status === 'completed';
                      const isFailed = stop.status === 'failed';
                      const isSkipped = stop.status === 'skipped';
                      const isStopUpdating = stop.id != null && stopUpdating === stop.id;
                      const stopPkgs = stop._virtual ? packages : getStopPackages(stop);
                      const stopCod = parseFloat(stop.cod_amount) || 0;
                      const showStopCodInput = isActive && stop.status === 'arrived' && stopCod > 0 && order.payment_method === 'cod';

                      return (
                        <div key={stop.id || idx} style={{
                          background: isActive ? '#f0f9ff' : isCompleted ? '#f0fdf4' : isFailed ? '#fef2f2' : '#f8fafc',
                          borderRadius: 12, padding: isActive ? '12px 14px' : '10px 12px', marginBottom: 10,
                          border: isActive ? '1.5px solid #bae6fd' : isCompleted ? '1px solid #bbf7d0' : isFailed ? '1px solid #fecaca' : '1px solid #e2e8f0',
                        }}>
                          {/* Stop header */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: isActive ? 10 : 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{
                                width: 24, height: 24, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontSize: 11, fontWeight: 700, flexShrink: 0,
                                background: isCompleted ? '#16a34a' : isFailed ? '#dc2626' : isActive ? '#0369a1' : '#94a3b8', color: '#fff',
                              }}>
                                {isCompleted ? <Check width={12} height={12} /> : isFailed ? <Xmark width={12} height={12} /> : idx + 1}
                              </div>
                              <div>
                                <div style={{ fontWeight: 700, fontSize: 13, color: '#1e293b' }}>{stop.contact_name || order.recipient_name || '\u2014'}</div>
                                {!isActive && stopCod > 0 && <span style={{ fontSize: 11, color: '#d97706', fontWeight: 600 }}>COD {cur} {stopCod.toFixed(0)}</span>}
                              </div>
                            </div>
                            <span style={{
                              padding: '2px 8px', borderRadius: 8, fontSize: 10, fontWeight: 700,
                              color: isCompleted ? '#16a34a' : isFailed ? '#dc2626' : isActive ? '#0369a1' : '#94a3b8',
                              background: isCompleted ? '#dcfce7' : isFailed ? '#fee2e2' : isActive ? '#e0f2fe' : '#f1f5f9',
                            }}>
                              {isCompleted ? t('driverDashboard.stop_delivered_lbl', { defaultValue: 'Delivered' })
                                : isFailed ? t('driverDashboard.stop_failed_lbl', { defaultValue: 'Failed' })
                                : isSkipped ? t('driverDashboard.stop_skipped_lbl', { defaultValue: 'Skipped' })
                                : stop.status === 'arrived' ? t('driverDashboard.stop_arrived_lbl', { defaultValue: 'Arrived' })
                                : t('driverDashboard.stop_pending_lbl', { defaultValue: 'Pending' })}
                            </span>
                          </div>

                          {/* Active stop full details */}
                          {isActive && (
                            <div>
                              {/* Phone */}
                              {(stop.contact_phone || order.recipient_phone) && (
                                <a href={`tel:${stop.contact_phone || order.recipient_phone}`}
                                  style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#0369a1', fontWeight: 600, textDecoration: 'none', marginBottom: 8 }}>
                                  <Phone width={12} height={12} /> {stop.contact_phone || order.recipient_phone}
                                </a>
                              )}

                              {/* Address */}
                              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 10 }}>
                                <MapPin width={14} height={14} color="#94a3b8" style={{ marginTop: 2, flexShrink: 0 }} />
                                <span style={{ fontSize: 13, color: '#334155', lineHeight: 1.4 }}>
                                  {stop.address || order.recipient_address}
                                  {(stop.area || order.recipient_area) ? `, ${stop.area || order.recipient_area}` : ''}
                                  {(stop.emirate || order.recipient_emirate) ? ` \u2014 ${stop.emirate || order.recipient_emirate}` : ''}
                                </span>
                              </div>

                              {/* Navigate */}
                              <a href={stop.lat && stop.lng
                                ? `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}`
                                : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent((stop.address || order.recipient_address || '') + ' ' + (stop.emirate || order.recipient_emirate || 'Dubai'))}`}
                                target="_blank" rel="noreferrer"
                                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 0', borderRadius: 8, background: '#0369a1', color: '#fff', fontWeight: 700, fontSize: 13, textDecoration: 'none', marginBottom: 10 }}>
                                <MapPin width={14} height={14} /> {t('driverDashboard.navigate')}
                              </a>

                              {/* Special instructions */}
                              {(stop.special_instructions || order.special_instructions) && (
                                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginBottom: 10, background: '#fef3c7', borderRadius: 8, padding: '8px 10px' }}>
                                  <WarningTriangle width={14} height={14} color="#d97706" style={{ marginTop: 1, flexShrink: 0 }} />
                                  <span style={{ fontSize: 12, color: '#92400e' }}>{stop.special_instructions || order.special_instructions}</span>
                                </div>
                              )}

                              {/* Packages for this stop */}
                              {stopPkgs.length > 0 && (
                                <div style={{ marginBottom: 10 }}>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <Package width={11} height={11} /> {t('driverDashboard.packages_lbl', { defaultValue: 'Packages' })} ({stopPkgs.length})
                                  </div>
                                  {stopPkgs.map(pkg => (
                                    <div key={pkg.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fff', borderRadius: 6, padding: '6px 8px', marginBottom: 3, fontSize: 12, border: '1px solid #e2e8f0' }}>
                                      <span style={{ fontWeight: 700, fontFamily: 'monospace', color: '#334155' }}>{pkg.barcode}</span>
                                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                        {parseFloat(pkg.cod_amount) > 0 && <span style={{ color: '#d97706', fontWeight: 600, fontSize: 11 }}>COD {parseFloat(pkg.cod_amount).toFixed(0)}</span>}
                                        <span style={{ padding: '1px 6px', borderRadius: 6, fontSize: 9, fontWeight: 700, background: STATUS_META[pkg.status]?.bg || '#f1f5f9', color: STATUS_META[pkg.status]?.color || '#64748b' }}>
                                          {pkg.status}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Payment info strip */}
                              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                                <div style={{ flex: 1, background: '#fff', borderRadius: 8, padding: '8px 10px', textAlign: 'center', border: '1px solid #e2e8f0' }}>
                                  <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>{t('driverDashboard.payment')}</div>
                                  <div style={{ fontSize: 13, fontWeight: 700, color: order.payment_method === 'cod' ? '#d97706' : '#2563eb' }}>{payLabel(t, order.payment_method) || '\u2014'}</div>
                                </div>
                                <div style={{ flex: 1, background: '#fff', borderRadius: 8, padding: '8px 10px', textAlign: 'center', border: '1px solid #e2e8f0' }}>
                                  <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>{t('driverDashboard.fee')}</div>
                                  <div style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>{fmtAED(order.delivery_fee)}</div>
                                </div>
                                {stopCod > 0 && (
                                  <div style={{ flex: 1, background: '#fef3c7', borderRadius: 8, padding: '8px 10px', textAlign: 'center', border: '1px solid #fde68a' }}>
                                    <div style={{ fontSize: 10, color: '#d97706', fontWeight: 600, textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3 }}><Wallet width={10} height={10} /> {t('driverDashboard.collect')}</div>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: '#d97706' }}>{cur} {stopCod.toFixed(0)}</div>
                                  </div>
                                )}
                              </div>

                              {/* COD collection input */}
                              {showStopCodInput && (
                                <div className="dp-cod-box" style={{ marginBottom: 10 }}>
                                  <label className="dp-cod-label"><Wallet width={13} height={13} /> {t('driverDashboard.cod_amount_collected')}</label>
                                  <input type="number" step="0.01" className="dp-cod-input"
                                    placeholder={t('driverDashboard.enter_amount_expected', { amount: stopCod.toFixed(0) })}
                                    value={stopCodInput[stop.id] || ''}
                                    onChange={e => setStopCodInput(prev => ({ ...prev, [stop.id]: e.target.value }))}
                                  />
                                </div>
                              )}

                              {/* Stop action buttons */}
                              <div style={{ display: 'flex', gap: 8 }}>
                                {stop.status === 'pending' && !stop._virtual && (
                                  <button onClick={() => markStopArrived(order.id, stop.id)} disabled={isStopUpdating}
                                    style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px', borderRadius: 10, border: 'none', fontWeight: 700, fontSize: 13, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg, #3b82f6, #2563eb)', boxShadow: '0 3px 12px rgba(59,130,246,0.3)' }}>
                                    {isStopUpdating ? <div className="dp-btn-spinner" /> : <><MapPin width={14} height={14} /> {t('driverDashboard.mark_arrived_btn', { defaultValue: 'Mark Arrived' })}</>}
                                  </button>
                                )}
                                {(stop.status === 'arrived' || stop._virtual) && (
                                  <button onClick={() => {
                                    if (stop._virtual) { advanceStatus(order); }
                                    else { markStopCompleted(order.id, stop.id); }
                                  }} disabled={isStopUpdating || isUpdating}
                                    style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px', borderRadius: 10, border: 'none', fontWeight: 700, fontSize: 13, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg, #22c55e, #16a34a)', boxShadow: '0 3px 12px rgba(34,197,94,0.3)' }}>
                                    {(isStopUpdating || isUpdating) ? <div className="dp-btn-spinner" /> : <><CheckCircle width={14} height={14} /> {t('driverDashboard.mark_delivered')}</>}
                                  </button>
                                )}
                                <button onClick={() => {
                                  if (stop._virtual) { markFailed(order); }
                                  else { markStopFailed(order.id, stop.id, stop.status); }
                                }} disabled={isStopUpdating || isUpdating}
                                  className="dp-btn-fail" style={{ padding: '10px 14px' }}>
                                  <Xmark width={14} height={14} /> {t('driverDashboard.failed_btn')}
                                </button>
                              </div>

                              {/* Per-stop proof photo */}
                              {!stop._virtual && (stop.status === 'arrived' || stop.status === 'completed') && (
                                !stop.proof_photo_url ? (
                                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8, border: '1.5px dashed #94a3b8', cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#64748b', background: '#f8fafc', marginTop: 8 }}>
                                    {stopProofUploading === stop.id
                                      ? <><div className="dp-btn-spinner" /> {t('driverDashboard.uploading')}</>
                                      : <><Eye width={12} height={12} /> {t('driverDashboard.add_proof_photo')}</>}
                                    <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} disabled={!!stopProofUploading} onChange={e => uploadStopProof(stop.id, e.target.files?.[0])} />
                                  </label>
                                ) : (
                                  <div style={{ marginTop: 8 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#16a34a', fontWeight: 600, marginBottom: 4 }}>
                                      <CheckCircle width={11} height={11} /> {t('driverDashboard.proof_uploaded')}
                                    </div>
                                    <img src={stop.proof_photo_url} alt="Stop proof" style={{ width: '100%', maxHeight: 140, objectFit: 'cover', borderRadius: 8, border: '1px solid #e2e8f0' }} onClick={() => window.open(stop.proof_photo_url, '_blank')} />
                                  </div>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Total COD summary for multi-stop */}
                    {totalCod > 0 && effectiveStops.length > 1 && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fef3c7', borderRadius: 10, padding: '10px 14px', border: '1.5px solid #fde68a', marginTop: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#92400e', display: 'flex', alignItems: 'center', gap: 5 }}>
                          <Wallet width={14} height={14} /> {t('driverDashboard.total_cod', { defaultValue: 'Total COD' })}
                        </span>
                        <span style={{ fontSize: 16, fontWeight: 800, color: '#d97706' }}>{cur} {totalCod.toFixed(2)}</span>
                      </div>
                    )}

                    {/* End Order button — shown when all stops are in terminal state */}
                    {(() => {
                      const allTerminal = effectiveStops.length > 0 && effectiveStops.every(s => ['completed','failed','skipped'].includes(s.status));
                      const failedCount = effectiveStops.filter(s => s.status === 'failed').length;
                      const completedCount = effectiveStops.filter(s => s.status === 'completed').length;
                      const allFailed = failedCount === effectiveStops.length;
                      if (!allTerminal) return null;
                      return (
                        <div style={{ marginTop: 12 }}>
                          <div style={{ background: allFailed ? '#fef2f2' : '#f0fdf4', borderRadius: 12, padding: '12px 14px', border: `1.5px solid ${allFailed ? '#fecaca' : '#bbf7d0'}`, marginBottom: 10, textAlign: 'center' }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: allFailed ? '#dc2626' : '#16a34a', marginBottom: 4 }}>
                              {allFailed
                                ? t('driverDashboard.all_stops_failed', { defaultValue: 'All stops failed' })
                                : t('driverDashboard.all_stops_done_summary', { defaultValue: `${completedCount} delivered, ${failedCount} failed`, completed: completedCount, failed: failedCount })}
                            </div>
                            <div style={{ fontSize: 11, color: '#64748b' }}>
                              {allFailed
                                ? t('driverDashboard.end_order_failed_hint', { defaultValue: 'End this order to mark it as failed. Failed stops will appear in Returns.' })
                                : t('driverDashboard.end_order_partial_hint', { defaultValue: 'End this order to finalize. Failed stops will be sent to Returns.' })}
                            </div>
                          </div>
                          <button onClick={() => endOrder(order)} disabled={isUpdating}
                            style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', borderRadius: 12, border: 'none', fontWeight: 700, fontSize: 14, color: '#fff', cursor: 'pointer', background: allFailed ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'linear-gradient(135deg, #22c55e, #16a34a)', boxShadow: allFailed ? '0 4px 16px rgba(239,68,68,0.3)' : '0 4px 16px rgba(34,197,94,0.3)' }}>
                            {isUpdating
                              ? <><div className="dp-btn-spinner" /> {t('driverDashboard.processing')}</>
                              : <><CheckCircle width={16} height={16} /> {t('driverDashboard.end_order_btn', { defaultValue: 'End Order' })}</>}
                          </button>
                        </div>
                      );
                    })()}

                    {/* Proof photo upload */}
                    {!order.proof_of_delivery_url ? (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: '1.5px dashed #94a3b8', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: '#64748b', background: '#f8fafc', marginTop: 10 }}>
                        {proofUploading === order.id
                          ? <><div className="dp-btn-spinner" /> {t('driverDashboard.uploading')}</>
                          : <><Eye width={14} height={14} /> {t('driverDashboard.add_proof_photo')}</>}
                        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} disabled={!!proofUploading} onChange={e => uploadProof(order.id, e.target.files?.[0])} />
                      </label>
                    ) : (
                      <div style={{ marginTop: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#16a34a', fontWeight: 600, marginBottom: 6 }}>
                          <CheckCircle width={13} height={13} /> {t('driverDashboard.proof_uploaded')}
                        </div>
                        <img src={order.proof_of_delivery_url} alt="Proof" style={{ width: '100%', maxHeight: 200, objectFit: 'cover', borderRadius: 10, border: '1px solid #e2e8f0' }} onClick={() => window.open(order.proof_of_delivery_url, '_blank')} />
                      </div>
                    )}
                  </div>
                )}

                {/* ═══ TERMINAL STATE (delivered/failed/returned/cancelled) ═══ */}
                {isTerminal && (
                  <div style={{ margin: '0 16px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', background: m.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <User width={16} height={16} color={m.color} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14, color: '#1e293b' }}>{order.recipient_name}</div>
                        <span style={{ fontSize: 12, color: '#64748b' }}>{order.recipient_area || order.recipient_emirate || ''}</span>
                      </div>
                    </div>
                    <div className="dp-payment-strip">
                      <div className="dp-payment-cell">
                        <div className="pc-label">{t('driverDashboard.payment')}</div>
                        <div className="pc-value" style={{ color: order.payment_method === 'cod' ? '#d97706' : '#2563eb' }}>{payLabel(t, order.payment_method) || '\u2014'}</div>
                      </div>
                      <div className="dp-payment-cell">
                        <div className="pc-label">{t('driverDashboard.fee')}</div>
                        <div className="pc-value">{fmtAED(order.delivery_fee)}</div>
                      </div>
                      {order.payment_method === 'cod' && parseFloat(order.cod_amount) > 0 && (
                        <div className="dp-payment-cell cod-collect">
                          <div className="pc-label"><Wallet width={12} height={12} style={{ marginRight: 4, verticalAlign: 'middle' }} /> COD</div>
                          <div className="pc-value">{cur} {parseFloat(order.cod_amount).toFixed(0)}</div>
                        </div>
                      )}
                    </div>
                    <div className="dp-completed-strip">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Calendar width={12} height={12} /> {fmtDate(order.created_at)}</span>
                      <span style={{ fontWeight: 600, color: order.delivered_at ? '#16a34a' : '#dc2626' }}>
                        {order.delivered_at && t('driverDashboard.delivered_stamp', { time: fmtTime(order.delivered_at) })}
                        {order.failed_at && t('driverDashboard.failed_stamp', { time: fmtTime(order.failed_at) })}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}

      <Toast toasts={toasts} />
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
