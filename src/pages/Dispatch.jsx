import { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import OrderDetail from './OrderDetail';
import {
  Package, DeliveryTruck, MapPin, Check, Xmark, WarningTriangle, Map as MapIcon,
  Weight, Wallet, CreditCard, Box3dPoint, Clock, Calendar, User, Phone, ArrowRight, HandBrake,
  Search, ScanBarcode, QrCode, Camera, Building, Notes, NavArrowDown, Filter as FilterIcon,
  Eye, Printer, Prohibition, Download, Settings, Drag, InfoCircle,
} from 'iconoir-react';
import JsBarcode from 'jsbarcode';
import { BrowserMultiFormatReader } from '@zxing/browser';
import api from '../lib/api';
import MapView from '../components/MapView';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { classifyDriver, compareByAvailability, noLocationHint } from '../lib/driverAvailability';
import './CRMPages.css';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../context/AuthContext';
import { connectSocket } from '../lib/socketClient';
import { isRtlLang } from '../lib/rtl';
import { formatServerDate, parseServerDate, getDisplayTimeZone } from '../lib/dates';
import DayField, { companyDay, dayLabel } from '../components/assign/DayField';
import RunSheetDialog from '../components/run-sheet/RunSheetDialog';
import DriverPanel from '../components/dispatch/DriverPanel';
import MerchantPanel, { MerchantBar } from '../components/dispatch/MerchantPanel';
import { holdErrorText } from '../components/merchants/MerchantCredit';
import { ReceiveDialog, WarehousePanel } from '../components/dispatch/Warehouse';
import BulkOrderBar from '../components/orders/BulkOrderBar';
import DriverPickerModal, { confirmDriverPick } from '../components/orders/DriverPickerModal';
import NewOrderSheet from '../components/orders/NewOrderSheet';
import UploadOrdersWindow from '../components/imports/UploadOrdersWindow';
import DispatchList from '../components/dispatch/DispatchList';
import Returns from './Returns';
import DispatchChats from '../components/dispatch/DispatchChats';
import ClientSearchSelect from '../components/ClientSearchSelect';
import SetupChecklist, { isChecklistDismissed, setChecklistDismissed, isSetupComplete } from '../components/onboarding/SetupChecklist';
import useSetupStatus from '../components/onboarding/useSetupStatus';
import DispatchHeader from '../components/dispatch/DispatchHeader';
import { QuickFilters, TabsRow, FilterMenu, PickList, SearchBox } from '../components/dispatch/DispatchFilters';
import { ZonePicker, useZones, zoneFilterText } from '../components/ZoneFilter';
import DispatchMapView from '../components/dispatch/DispatchMapView';
import { FailedList } from '../components/dispatch/OrderList';
import { atWarehouse, companyNowWallMs, lateMinutes } from '../components/dispatch/orderBits';
import { autoAssignable } from '../components/livemap/geo';
import '../components/dispatch/DispatchV2.css';

/* Remembers that the dispatcher dismissed the "drag an order onto a driver" tip */
const DRAG_HINT_KEY = 'traseallo.dispatch.dragHintDismissed';
// The quick filter chips (docs/pulse-2026-11): the filters the number cards set, also in the link as ?kpi=
// (Dispatch v2, docs/dispatch-v2-2026-11: Late = open orders past their due time, Failed today)
const KPI_FILTERS = ['unassigned', 'active', 'unpriced', 'held', 'late', 'failed'];
const MAIN_TABS = ['pickups', 'returns', 'warehouse', 'chats']; // chats: customers' WhatsApp messages (release A)
const kpiOf = (v) => (KPI_FILTERS.includes(v) ? v : '');

/* ── Barcode SVG ─────────────────────────────────────────── */
function BarcodeDisplay({ value, small }) {
  const svgRef = useRef(null);
  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, String(value), {
        format: 'CODE128',
        width: small ? 1 : 1.4,
        height: small ? 24 : 36,
        displayValue: false,
        margin: 0,
        background: 'transparent',
        lineColor: '#1e293b',
      });
    } catch {}
  }, [value, small]);
  if (!value) return null;
  return (
    <div style={{ background:'#f8fafc', borderRadius: small ? 6 : 8, padding: small ? '4px 6px' : '8px 10px', textAlign:'center',
      border:'1px solid #e2e8f0', margin: small ? '0' : '10px 0 4px' }}>
      <svg ref={svgRef} style={{ width:'100%', maxWidth: small ? 140 : 220, height: small ? 24 : 36 }} />
      <div style={{ fontFamily:'monospace', fontSize: small ? 8 : 10, color:'#64748b', letterSpacing:'0.08em',
        marginTop:1, fontWeight:600 }}>{String(value)}</div>
    </div>
  );
}

const PKG_STATUS_STYLE = {
  created:      { bg: '#f1f5f9', color: '#64748b', label: 'Created' },
  assigned:     { bg: '#ede9fe', color: '#7c3aed', label: 'Assigned' },
  warehouse_in: { bg: '#dbeafe', color: '#1d4ed8', label: 'Warehouse' },
  picked_up:    { bg: '#fce7f3', color: '#be185d', label: 'Picked Up' },
  in_transit:   { bg: '#e0f2fe', color: '#0369a1', label: 'In Transit' },
  out_for_delivery: { bg: '#fef3c7', color: '#d97706', label: 'Out for Delivery' },
  delivered:    { bg: '#dcfce7', color: '#16a34a', label: 'Delivered' },
  failed:       { bg: '#fee2e2', color: '#dc2626', label: 'Failed' },
  returned:     { bg: '#fff7ed', color: '#ea580c', label: 'Returned' },
};

const STATUS_STYLE = {
  pending:    { background: '#fef3c7', color: '#d97706', border: '#f59e0b' },
  confirmed:  { background: '#dbeafe', color: '#1d4ed8', border: '#3b82f6' },
  pickup_assigned: { background: '#f3e8ff', color: '#7e22ce', border: '#a855f7' },
  assigned:   { background: '#ede9fe', color: '#7c3aed', border: '#8b5cf6' },
  accepted:   { background: '#e0e7ff', color: '#1565C0', border: '#3b82f6' },
  picked_up:  { background: '#fce7f3', color: '#be185d', border: '#ec4899' },
  in_transit: { background: '#e0f2fe', color: '#0369a1', border: '#0ea5e9' },
  delivery_assigned: { background: '#e0e7ff', color: '#4338ca', border: '#6366f1' },
  out_for_delivery: { background: '#ffedd5', color: '#c2410c', border: '#f97316' },
  delivered:  { background: '#dcfce7', color: '#16a34a', border: '#22c55e' },
  failed:     { background: '#fee2e2', color: '#dc2626', border: '#ef4444' },
  cancelled:  { background: '#f1f5f9', color: '#64748b', border: '#94a3b8' },
  returned:   { background: '#fff7ed', color: '#ea580c', border: '#f97316' },
};

/* One driver collects an order and another delivers it when the team picks a pickup driver
   (backend lib/pickup-assignment.js). Until that pickup the delivery driver doesn't see it. */
const OPEN_STATUSES = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted'];
const hasOwnPickupDriver = (o) => Number(o?.pickup_driver_explicit) === 1 && !!o?.pickup_driver_id
  && String(o.pickup_driver_id) !== String(o.driver_id || '');
const waitsForOwnPickup = (o) => hasOwnPickupDriver(o) && o.pickup_status !== 'picked_up' && OPEN_STATUSES.includes(o.status);
const needsDeliveryDriver = (o) => ['picked_up', 'in_transit', 'out_for_delivery'].includes(o?.status) && !o?.driver_id;
/* Pickup card look per pickup status */
const PICKUP_LOOK = {
  pending_pickup:     { key: 'pickup.status_pending',   fb: 'Pending pickup',  fg: '#92400e', sub: '#b45309', bg: 'linear-gradient(135deg, #fef3c7, #fef9c3)', border: '#fde68a' },
  pickup_scheduled:   { key: 'pickup.status_scheduled', fb: 'Scheduled',       fg: '#1d4ed8', sub: '#3b82f6', bg: 'linear-gradient(135deg, #dbeafe, #eff6ff)', border: '#bfdbfe' },
  en_route_to_pickup: { key: 'pickup.status_en_route',  fb: 'On the way',      fg: '#166534', sub: '#15803d', bg: 'linear-gradient(135deg, #dcfce7, #f0fdf4)', border: '#bbf7d0' },
  driver_arrived:     { key: 'pickup.status_arrived',   fb: 'At the merchant', fg: '#166534', sub: '#15803d', bg: 'linear-gradient(135deg, #dcfce7, #f0fdf4)', border: '#bbf7d0' },
  pickup_failed:      { key: 'pickup.status_failed',    fb: 'Pickup failed',   fg: '#991b1b', sub: '#b91c1c', bg: 'linear-gradient(135deg, #fee2e2, #fef2f2)', border: '#fecaca' },
};

/* ── Barcode / QR Scanner Component (extracted outside render) ── */
const BARCODE_FORMATS_NATIVE = ['code_128', 'ean_13', 'ean_8', 'code_39', 'upc_a', 'upc_e', 'itf', 'codabar'];
const QR_FORMATS_NATIVE = ['qr_code', 'data_matrix', 'aztec', 'pdf417'];

function ScannerModal({ onScan, onClose, t, initialMode = 'barcode' }) {
  const videoRef = useRef(null);
  const [manualInput, setManualInput] = useState('');
  const [scanError, setScanError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [mode, setMode] = useState(initialMode); // 'barcode' | 'qr'
  const [lastScanned, setLastScanned] = useState(null); // { value, format, time }
  const modeRef = useRef(initialMode);

  // Keep modeRef in sync so the scanning loop reads the latest mode
  useEffect(() => { modeRef.current = mode; }, [mode]);

  useEffect(() => {
    let stream = null;
    let animFrame = null;
    let zxingControls = null;
    let cancelled = false;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } }
        });
        if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setScanning(true);
        }

        if ('BarcodeDetector' in window) {
          // Native BarcodeDetector — scan all formats, filter by mode in the loop
          const detector = new BarcodeDetector({
            formats: [...BARCODE_FORMATS_NATIVE, ...QR_FORMATS_NATIVE]
          });
          const scanFrame = async () => {
            if (cancelled) return;
            if (videoRef.current && videoRef.current.readyState === 4) {
              try {
                const barcodes = await detector.detect(videoRef.current);
                const allowed = modeRef.current === 'qr' ? QR_FORMATS_NATIVE : BARCODE_FORMATS_NATIVE;
                const match = barcodes.find(b => allowed.includes(b.format));
                if (match) {
                  setLastScanned({ value: match.rawValue, format: match.format, time: Date.now() });
                  onScan(match.rawValue);
                  if (stream) stream.getTracks().forEach(t => t.stop());
                  return;
                }
              } catch {}
            }
            animFrame = requestAnimationFrame(scanFrame);
          };
          videoRef.current?.addEventListener('loadeddata', () => scanFrame());
        } else {
          // Fallback: @zxing/browser (Safari, Firefox)
          const reader = new BrowserMultiFormatReader();
          zxingControls = await reader.decodeFromVideoElement(videoRef.current, (result) => {
            if (result && !cancelled) {
              setLastScanned({ value: result.getText(), format: result.getBarcodeFormat?.() || 'unknown', time: Date.now() });
              onScan(result.getText());
              if (zxingControls) zxingControls.stop();
              if (stream) stream.getTracks().forEach(t => t.stop());
            }
          });
        }
      } catch (e) {
        if (!cancelled) setScanError(t('dispatch.scanner_no_camera'));
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (animFrame) cancelAnimationFrame(animFrame);
      if (zxingControls) zxingControls.stop();
    };
  }, []);

  const handleManualSubmit = () => {
    if (manualInput.trim()) {
      onScan(manualInput.trim());
    }
  };

  const isQR = mode === 'qr';
  const accentColor = isQR ? '#7c3aed' : '#3b82f6';

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 99999,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
      backdropFilter: 'blur(4px)',
    }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{
        background: '#fff', borderRadius: 20, width: '100%', maxWidth: 460,
        boxShadow: '0 25px 70px rgba(0,0,0,0.25)', overflow: 'hidden',
      }}>
        {/* Header */}
        <div style={{
          padding: '18px 22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: isQR
            ? 'linear-gradient(135deg, #4c1d95, #6d28d9)'
            : 'linear-gradient(135deg, #1e293b, #334155)',
          color: '#fff', transition: 'background 0.3s',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.15)',
              display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {isQR ? <QrCode width={20} height={20} /> : <ScanBarcode width={20} height={20} />}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 15 }}>
                {isQR ? t('dispatch.scanner_title_qr') : t('dispatch.scanner_title_barcode')}
              </div>
              <div style={{ fontSize: 11, opacity: 0.7 }}>
                {isQR ? t('dispatch.scanner_hint_qr') : t('dispatch.scanner_hint_barcode')}
              </div>
            </div>
          </div>
          <button onClick={onClose} title={t('common.close')} aria-label={t('common.close')} style={{
            background: 'rgba(255,255,255,0.15)', border: 'none', borderRadius: 8,
            width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: '#fff',
          }}>
            <Xmark width={18} height={18} />
          </button>
        </div>

        {/* Mode toggle tabs */}
        <div style={{
          display: 'flex', background: '#f1f5f9', borderBottom: '1px solid #e2e8f0',
        }}>
          {[
            { key: 'barcode', icon: <ScanBarcode width={14} height={14} />, label: t('dispatch.scan_barcode'), color: '#3b82f6' },
            { key: 'qr', icon: <QrCode width={14} height={14} />, label: t('dispatch.scan_qr'), color: '#7c3aed' },
          ].map(tab => (
            <button key={tab.key} onClick={() => setMode(tab.key)} style={{
              flex: 1, padding: '10px 0', border: 'none', cursor: 'pointer',
              background: mode === tab.key ? '#fff' : 'transparent',
              color: mode === tab.key ? tab.color : '#64748b',
              fontWeight: mode === tab.key ? 800 : 600, fontSize: 12,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              borderBottom: mode === tab.key ? `3px solid ${tab.color}` : '3px solid transparent',
              transition: 'all 0.2s',
            }}>
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {/* Camera */}
        <div style={{ background: '#000', position: 'relative', minHeight: 260 }}>
          <video ref={videoRef} autoPlay playsInline muted style={{
            width: '100%', height: 260, objectFit: 'cover', display: 'block',
          }} />
          {/* Scan overlay — rectangle for barcode, square for QR */}
          {scanning && (
            <div style={{
              position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              pointerEvents: 'none',
            }}>
              <div style={{
                width: isQR ? 180 : 220, height: isQR ? 180 : 140,
                border: `3px solid ${accentColor}cc`,
                borderRadius: isQR ? 20 : 16, position: 'relative',
                boxShadow: '0 0 0 2000px rgba(0,0,0,0.3)',
                animation: 'scanPulse 2s ease-in-out infinite',
                transition: 'all 0.3s',
              }}>
                {/* Corner markers */}
                <div style={{ position: 'absolute', top: -2, left: -2, width: 20, height: 20, borderTop: `4px solid ${accentColor}`, borderLeft: `4px solid ${accentColor}`, borderRadius: '4px 0 0 0' }} />
                <div style={{ position: 'absolute', top: -2, right: -2, width: 20, height: 20, borderTop: `4px solid ${accentColor}`, borderRight: `4px solid ${accentColor}`, borderRadius: '0 4px 0 0' }} />
                <div style={{ position: 'absolute', bottom: -2, left: -2, width: 20, height: 20, borderBottom: `4px solid ${accentColor}`, borderLeft: `4px solid ${accentColor}`, borderRadius: '0 0 0 4px' }} />
                <div style={{ position: 'absolute', bottom: -2, right: -2, width: 20, height: 20, borderBottom: `4px solid ${accentColor}`, borderRight: `4px solid ${accentColor}`, borderRadius: '0 0 4px 0' }} />
                {/* Mode label */}
                <div style={{
                  position: 'absolute', bottom: -24, left: '50%', transform: 'translateX(-50%)',
                  fontSize: 10, fontWeight: 700, color: '#fff', background: `${accentColor}cc`,
                  padding: '2px 10px', borderRadius: 6, whiteSpace: 'nowrap',
                }}>
                  {isQR ? 'QR Code' : 'Barcode'}
                </div>
              </div>
            </div>
          )}
          {scanError && (
            <div style={{
              position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', background: '#1e293b', color: '#94a3b8',
            }}>
              <Camera width={40} height={40} style={{ marginBottom: 12, opacity: 0.5 }} />
              <div style={{ fontSize: 13, fontWeight: 600, textAlign: 'center', padding: '0 20px' }}>{scanError}</div>
            </div>
          )}
        </div>

        {/* Last scanned result */}
        {lastScanned && (
          <div style={{
            padding: '10px 22px', background: '#f0fdf4', borderBottom: '1px solid #bbf7d0',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <Check width={16} height={16} color="#16a34a" />
            <span style={{ fontSize: 12, fontWeight: 700, color: '#166534' }}>{t('dispatch.scanner_detected')}:</span>
            <code style={{
              fontSize: 13, fontWeight: 700, color: '#1e293b', background: '#dcfce7',
              padding: '2px 8px', borderRadius: 6, fontFamily: 'monospace',
            }}>{lastScanned.value}</code>
          </div>
        )}

        {/* Manual input */}
        <div style={{ padding: '18px 22px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('dispatch.scanner_manual')}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={manualInput}
              onChange={e => setManualInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleManualSubmit()}
              placeholder={isQR ? t('dispatch.scanner_placeholder_qr') : t('dispatch.search_placeholder')}
              autoFocus={!!scanError}
              style={{
                flex: 1, padding: '11px 14px', borderRadius: 12, border: '2px solid #e2e8f0',
                fontSize: 14, fontWeight: 500, outline: 'none', transition: 'border-color 0.2s',
                fontFamily: 'monospace',
              }}
            />
            <button onClick={handleManualSubmit} style={{
              padding: '11px 20px', borderRadius: 12, border: 'none',
              background: `linear-gradient(135deg, ${accentColor}, ${isQR ? '#5b21b6' : '#2563eb'})`, color: '#fff',
              fontWeight: 700, fontSize: 13, cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: 6,
              transition: 'background 0.3s',
            }}>
              <Search width={15} height={15} /> {t('dispatch.scanner_search')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Dispatch() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const navigate = useNavigate();
  const { tenant, user } = useContext(AuthContext);
  // The setup checklist for a new company, here now that Home goes (release 1.5a, D1): admins, until done or hidden
  const isAdminUser = user?.role === 'admin';
  const { status: setupStatus } = useSetupStatus(isAdminUser);
  const [setupHidden, setSetupHidden] = useState(() => isChecklistDismissed(tenant?.id));
  const cur = tenant?.currency || '';
  // The main address and pickup places on the map: admins and dispatchers (GET /warehouses/places)
  const canPlaces = ['admin', 'super_admin', 'dispatcher'].includes(user?.role);
  const [board, setBoard]                 = useState({ unassigned: [], active_deliveries: [], available_drivers: [], all_drivers: [] });
  // What the List view reloads on: the board's orders, their status and driver (a poll that changed nothing doesn't reload it)
  const boardSig = useMemo(() => ['unassigned', 'awaiting_delivery', 'active_deliveries', 'completed_today']
    .map(k => (board[k] || []).map(o => `${o.id}:${o.status}:${o.driver_id || ''}:${o.delivery_fee}`).join(',')).join('|'), [board]);
  const [loading, setLoading]             = useState(true);
  const [assigning, setAssigning]         = useState(null);
  const [selectedOrders, setSelectedOrders] = useState(new Set());
  const [error, setError]                 = useState('');
  // 'board' | 'map' | 'list' (release 1.4a: the List view, where /orders lands); ?view=list opens it
  const [view, setView]                   = useState(() => (new URLSearchParams(window.location.search).get('view') === 'list' ? 'list' : 'map'));
  // 'deliveries' | 'pickups' | 'returns' (release 1.5b: the Returns page inside Dispatch) | 'warehouse' (Dispatch v2: what
  // waits at a warehouse now, on the map and the board); ?dtab= keeps it in the link
  const [mainTab, setMainTab]             = useState(() => (MAIN_TABS.includes(new URLSearchParams(window.location.search).get('dtab')) ? new URLSearchParams(window.location.search).get('dtab') : 'deliveries'));
  // Chats tab (release A): shown when customer replies are on or chats exist; its count is the chats waiting for a reply
  const [chatInfo, setChatInfo]           = useState(null);
  useEffect(() => {
    let off = false; let timer = null;
    const get = () => api.get('/whatsapp/inbox/chats?state=needs_reply&limit=1').then((r) => { if (!off && r?.success) setChatInfo({ on: !!r.data.replies_on, counts: r.data.counts }); }).catch(() => {});
    get();
    // The Chats tab count follows new messages and answers (WhatsApp release A); receipts don't change it
    const s = tenant?.id ? connectSocket(tenant.id) : null;
    const on = (e) => { if (e?.direction === 'status') return; clearTimeout(timer); timer = setTimeout(get, 1500); };
    s?.on('whatsapp:chat', on);
    return () => { off = true; clearTimeout(timer); s?.off('whatsapp:chat', on); };
  }, [tenant?.id]);

  /* ── Pickup state ── */
  const [pickups, setPickups]             = useState([]);
  const [pickupStats, setPickupStats]     = useState({ pending_pickup: 0, scheduled: 0, picked_up_today: 0, total_awaiting: 0 });
  const [pickupLoading, setPickupLoading] = useState(false);
  const [scheduleModal, setScheduleModal] = useState(null);  // order being scheduled
  const [scheduleForm, setScheduleForm]   = useState({ scheduled_at: '', scheduled_end: '', driver_id: '', notes: '' });
  const [pickupError, setPickupError]     = useState('');

  /* ── Search & Scanner state ── */
  // Search and status are in the address bar (lq, status), shared by Map, Board and List (release 1.5a, ALIGN.md A3)
  const [searchQuery, setSearchQuery] = useState(() => new URLSearchParams(window.location.search).get('lq') || '');
  const [showScanner, setShowScanner] = useState(false); // false | 'barcode' | 'qr'

  /* ── Filter state ── */
  const [filterStatus, setFilterStatus] = useState(() => new URLSearchParams(window.location.search).get('status') || ''); // '' = all
  // '' | 'unassigned' | 'active' | 'unpriced' | 'held': set by the quick filter chips (were the number cards: 1.2, 1.3, 1.8d-b2)
  // and by ?kpi= (Pulse's links, docs/pulse-2026-11)
  const [kpiFilter, setKpiFilter] = useState(() => kpiOf(new URLSearchParams(window.location.search).get('kpi')));
  const [newOrder, setNewOrder] = useState(null);                // null | 'one' | 'many': the New order sheet (release 1.3)
  const [newOrderClient, setNewOrderClient] = useState('');      // a merchant chosen before opening (release 1.5c)
  const [uploadOpen, setUploadOpen] = useState(false);           // the Upload orders window (release 1.3)
  const [uploadTab, setUploadTab] = useState('orders');          // its first tab (?import=merchants from the old Bulk import links)
  // Unpriced: an open order whose delivery fee is 0 (no pricing rule or area price matched, or none typed).
  // The server still saves them (build choice P2); Dispatch counts and filters them until a fee is set.
  const isUnpriced = (o) => !(parseFloat(o?.delivery_fee) > 0) && o?.order_type !== 'return';
  // Zones: several at once, by id, from every zone of the company (ZoneFilter, Nov 17 2026); [] = all
  const [filterZones, setFilterZones] = useState([]);
  const { zones: allZones, loading: zonesLoading } = useZones();
  const [filterPayment, setFilterPayment] = useState('');       // '' = all
  const [filterDate, setFilterDate] = useState('');             // '' | 'today' | 'week' | 'custom'
  const [filterDateFrom, setFilterDateFrom] = useState('');     // YYYY-MM-DD
  const [filterDateTo, setFilterDateTo] = useState('');         // YYYY-MM-DD
  const [showFilters, setShowFilters] = useState(false);        // the Filters popover (status, payment, sort); F opens it
  const [sortBy, setSortBy] = useState('');                     // '' | 'date' | 'cod' | 'zone' | 'status'
  const [sortDir, setSortDir] = useState('asc');                // 'asc' | 'desc'

  /* ── Auto-assign state ── */
  const [autoAssigning, setAutoAssigning] = useState(null);    // order id being auto-assigned
  const [autoAssignAll, setAutoAssignAll] = useState(false);   // batch in progress
  const [autoAssignResult, setAutoAssignResult] = useState(null); // { orderId, success, message }

  /* ── Auto-assign configuration (per-tenant settings) ── */
  const [showAutoAssignConfig, setShowAutoAssignConfig] = useState(false);
  const [autoAssignCfg, setAutoAssignCfg] = useState({
    max_orders_per_driver: 5,
    min_driver_rating: 0,
    max_assign_distance_km: 0,
    enforce_vehicle_capacity: true,
    auto_assign_enabled: false, // Settings › Automation (shown here, changed there)
  });
  const [autoAssignCfgLoaded, setAutoAssignCfgLoaded] = useState(false);
  const [autoAssignCfgSaving, setAutoAssignCfgSaving] = useState(false);
  const [autoAssignCfgSaved, setAutoAssignCfgSaved] = useState(false);

  // The day each assignment is for (run sheets): the driver picker (assign and reassign), the Pickups tab
  // (the selection's is in BulkOrderBar)
  const [assignDay, setAssignDay] = useState(() => companyDay(0));
  const [pickupDay, setPickupDay] = useState(() => companyDay(0));
  const [runSheet, setRunSheet] = useState(null); // { driverId, kind } while the run sheet dialog is open

  /* ── Drag-and-drop state ── */
  const [draggingOrder, setDraggingOrder] = useState(null);      // order id being dragged
  const [dragOverDriver, setDragOverDriver] = useState(null);    // driver id under cursor
  const [driverSearch, setDriverSearch] = useState('');           // search in Available Drivers column

  /* ── Load-more pagination for board columns ── */
  const PAGE_SIZE = 20;
  const [visibleUnassigned, setVisibleUnassigned] = useState(PAGE_SIZE);
  const [visibleActive, setVisibleActive] = useState(PAGE_SIZE);

  /* ── Map sidebar state ── */
  const [mapSidebarTab, setMapSidebarTab] = useState('unassigned'); // 'unassigned' | 'active' | 'drivers'
  // A quick filter chip (or a Dashboard link with ?kpi=) opens its list in the map's side panel too (owner Nov 13 2026:
  // "once i click on in progress it should go inprogress filter here")
  useEffect(() => {
    if (kpiFilter === 'active') setMapSidebarTab('active');
    else if (['unassigned', 'unpriced', 'held'].includes(kpiFilter)) setMapSidebarTab('unassigned');
    else if (kpiFilter === 'late') {
      // Late: the list with late orders in it, the waiting ones first
      const now = companyNowWallMs();
      const lateWaiting = [...(board.awaiting_delivery || []), ...(board.unassigned || [])].some(o => lateMinutes(o, now) > 0);
      setMapSidebarTab(lateWaiting ? 'unassigned' : 'active');
    }
  }, [kpiFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  // The Pickups tab's own map (MapView) and its side list
  const [mapSidebarSearch, setMapSidebarSearch] = useState('');
  const [mapSidebarCollapsed, setMapSidebarCollapsed] = useState(false);
  const [flyTarget, setFlyTarget] = useState(null);
  const [highlightedCard, setHighlightedCard] = useState(null);
  const mapRef = useRef(null);
  // Dispatch v2: the map view's socket is up (the header says Live), and the open order counts per tab (Returns)
  const [mapLive, setMapLive] = useState(false);
  const [openCounts, setOpenCounts] = useState(null);

  /* ── Completed Today section ── */
  const [showCompleted, setShowCompleted] = useState(false);

  /* ── New-order notification sound ── */
  const prevUnassignedCount = useRef(null);
  const playNotificationSound = useCallback(() => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const playTone = (freq, start, dur) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.3, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + start + dur);
        osc.start(ctx.currentTime + start);
        osc.stop(ctx.currentTime + start + dur);
      };
      playTone(880, 0, 0.15);
      playTone(1100, 0.15, 0.2);
    } catch (e) { /* audio not supported */ }
  }, []);

  /* ── Order Detail Drawer state ── */
  const [dispatchParams, setDispatchParams] = useSearchParams();
  // The List view is in the address bar (?view=list), so a filtered list can be shared and /orders lands on it
  useEffect(() => {
    const inUrl = dispatchParams.get('view') === 'list';
    if ((view === 'list') === inUrl) return;
    setDispatchParams(prev => { const n = new URLSearchParams(prev); if (view === 'list') n.set('view', 'list'); else n.delete('view'); return n; }, { replace: true });
  }, [view]);
  useEffect(() => { if (dispatchParams.get('view') === 'list' && view !== 'list') setView('list'); }, [dispatchParams]);
  // ?new=1 opens the New order sheet (?mode=many for many orders, ?merchant= with that merchant): the old order page's
  // links land here now (release 1.5c, ALIGN.md step 3)
  useEffect(() => {
    if (dispatchParams.get('new') !== '1') return;
    setNewOrderClient(dispatchParams.get('merchant') || '');
    setNewOrder(dispatchParams.get('mode') === 'many' ? 'many' : 'one');
    setDispatchParams(prev => { const n = new URLSearchParams(prev); ['new', 'mode', 'merchant'].forEach(k => n.delete(k)); return n; }, { replace: true });
  }, [dispatchParams]);
  // ?import=<tab> opens the Import window on that tab: the old Bulk import page's links land here (release 1.5d)
  useEffect(() => {
    const tab = dispatchParams.get('import');
    if (!tab) return;
    setUploadTab(['orders', 'merchants', 'drivers', 'history', 'balances'].includes(tab) ? tab : 'orders');
    setUploadOpen(true);
    setDispatchParams(prev => { const n = new URLSearchParams(prev); n.delete('import'); return n; }, { replace: true });
  }, [dispatchParams]);
  // Search and status follow the address bar both ways, so switching views keeps them (release 1.5a, A3)
  useEffect(() => {
    const timer = setTimeout(() => {
      const q = searchQuery.trim();
      if ((dispatchParams.get('lq') || '') === q && (dispatchParams.get('status') || '') === filterStatus) return;
      setDispatchParams(prev => {
        const n = new URLSearchParams(prev);
        if (q) n.set('lq', q); else n.delete('lq');
        if (filterStatus) n.set('status', filterStatus); else n.delete('status');
        n.delete('page');
        return n;
      }, { replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, filterStatus]);
  // The Dispatch tab in the link (?dtab=), so Returns and Pickups can be opened and shared (release 1.5b)
  useEffect(() => {
    const want = mainTab === 'deliveries' ? '' : mainTab;
    if ((dispatchParams.get('dtab') || '') === want) return;
    setDispatchParams(prev => { const n = new URLSearchParams(prev); if (want) n.set('dtab', want); else n.delete('dtab'); return n; }, { replace: true });
  }, [mainTab]);
  // The quick filter in the link (?kpi=unassigned|active|unpriced|held), both ways: a Pulse card lands filtered, and a
  // chip pressed here (or the upload window's 'unassigned') shows in the link. Replace, never a new history entry.
  useEffect(() => {
    if ((dispatchParams.get('kpi') || '') === kpiFilter) return;
    setDispatchParams(prev => { const n = new URLSearchParams(prev); if (kpiFilter) n.set('kpi', kpiFilter); else n.delete('kpi'); return n; }, { replace: true });
  }, [kpiFilter]);
  // Link to state only when the link's own kpi changes (a Pulse link, Back): keyed on that one value, so a change to another
  // part of the link in the same render (Clear all removing client_id) never puts the old kpi back (review Nov 13: the two
  // effects could undo each other forever)
  const kpiParam = dispatchParams.get('kpi') || '';
  useEffect(() => {
    const k = kpiOf(kpiParam);
    if (k !== kpiFilter) setKpiFilter(k);
  }, [kpiParam]);
  // Merchant and driver: the same filters as the List view's (client_id, driver_id in the link; release 1.5b)
  const filterClient = dispatchParams.get('client_id') || '';
  const filterDriver = dispatchParams.get('driver_id') || '';
  const [filterClientObj, setFilterClientObj] = useState(null);
  const setLinkFilter = (patch) => setDispatchParams(prev => {
    const n = new URLSearchParams(prev);
    Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, String(v)) : n.delete(k)));
    n.delete('page');
    return n;
  }, { replace: true });
  useEffect(() => {
    const q = dispatchParams.get('lq') || '', st = dispatchParams.get('status') || '';
    if (q !== searchQuery.trim()) setSearchQuery(q);
    if (st !== filterStatus) setFilterStatus(st);
  }, [dispatchParams]);

  // ── Warehouse switcher (release 1.4b): shown once the company has two warehouses, or the person is limited to
  // some (decision D14). Picking one scopes the board, the numbers, the List view and the map (?wh= in the link). ──
  const [warehouses, setWarehouses] = useState({ list: [], limited: false });
  const [whId, setWhId] = useState(() => new URLSearchParams(window.location.search).get('wh') || '');
  const whRef = useRef(whId);
  whRef.current = whId;
  const loadWarehouses = useCallback(() => {
    api.get('/dispatch/warehouses').then(r => { if (r?.success) setWarehouses({ list: r.data?.warehouses || [], limited: !!r.data?.limited, loaded: true }); }).catch(() => {});
  }, []);
  useEffect(() => { loadWarehouses(); }, [loadWarehouses]);
  // ?dtab=warehouse for a company with no warehouse: back to Deliveries once the list has loaded
  useEffect(() => {
    if (mainTab === 'warehouse' && warehouses.loaded && !warehouses.list.length) setMainTab('deliveries');
  }, [mainTab, warehouses.loaded, warehouses.list.length]);
  // The hub (release 1.7b, Figma 01f): the warehouse panel, Scan to receive, and the camera for it
  const [whPanel, setWhPanel] = useState(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [cameraFor, setCameraFor] = useState(null);
  // A drawn area on the map (Dispatch v2: the Draw area tool in DispatchMapView): { points, summary }
  const [area, setArea] = useState(null);
  const showSwitcher = warehouses.list.length >= 2 || warehouses.limited;
  const pickWarehouse = (id) => {
    const v = id ? String(id) : '';
    setWhId(v);
    setDispatchParams(prev => { const n = new URLSearchParams(prev); if (v) n.set('wh', v); else n.delete('wh'); return n; }, { replace: true });
  };
  const firstWh = useRef(true);
  useEffect(() => { if (firstWh.current) { firstWh.current = false; return; } fetchBoard(); }, [whId]);
  // ── The city filter (owner, Nov 16 2026: "filter the city everywhere"): the emirate or city the orders go to. Like the
  // warehouse switcher it scopes the board, the numbers, the List view, the map, Pickups and Auto assign all (?city= in the link) ──
  const [city, setCity] = useState(() => new URLSearchParams(window.location.search).get('city') || '');
  const cityRef = useRef(city);
  cityRef.current = city;
  const pickCity = (v) => {
    const c = v ? String(v) : '';
    setCity(c);
    setDispatchParams(prev => { const n = new URLSearchParams(prev); if (c) n.set('city', c); else n.delete('city'); n.delete('page'); return n; }, { replace: true });
  };
  const firstCity = useRef(true);
  useEffect(() => {
    if (firstCity.current) { firstCity.current = false; return; }
    fetchBoard();
    if (mainTab === 'pickups') fetchPickups();
    else api.get(`/pickup/stats${cityRef.current ? `?city=${encodeURIComponent(cityRef.current)}` : ''}`).then(r => { if (r?.success && r.data) setPickupStats(r.data); }).catch(() => {});
  }, [city]);
  const [drawer, setDrawer] = useState(null);           // order summary (clicked)
  const [driverPanel, setDriverPanel] = useState(null); // the driver whose panel is open (release 1.7a, Figma 05)
  const [merchantPanel, setMerchantPanel] = useState(null); // the merchant whose panel is open (release 1.7d, Figma 01h)
  const [drawerFull, setDrawerFull] = useState(null);    // full order detail from API
  const [drawerPackages, setDrawerPackages] = useState([]);
  const [drawerStops, setDrawerStops] = useState([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [copiedToken, setCopiedToken] = useState(null);

  /* ── Feedback, first-load and assign-picker state ── */
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const [boardLoaded, setBoardLoaded] = useState(false);          // skeleton only before the first load
  const [boardRefreshFailed, setBoardRefreshFailed] = useState(false);
  const [pickupsLoaded, setPickupsLoaded] = useState(false);
  const [assignPicker, setAssignPicker] = useState(null);         // { order, reassign } open in the driver picker
  const [assignPickerError, setAssignPickerError] = useState('');
  const [assigningDriver, setAssigningDriver] = useState(null);   // driver id the picker is assigning to
  const [dragHintDismissed, setDragHintDismissed] = useState(() => {
    try { return localStorage.getItem(DRAG_HINT_KEY) === '1'; } catch { return false; }
  });
  const dismissDragHint = () => {
    setDragHintDismissed(true);
    try { localStorage.setItem(DRAG_HINT_KEY, '1'); } catch { /* storage unavailable */ }
  };

  /* Every active driver, classified by the shared rule so Drivers, Dispatch and Live Map agree.
     `all_drivers` has every active driver; `available_drivers` adds their last location. */
  const driverPool = useMemo(() => {
    const withLoc = new Map((board.available_drivers || []).map(d => [d.id, d]));
    const base = board.all_drivers?.length ? board.all_drivers : (board.available_drivers || []);
    return base
      .map(d => {
        const merged = withLoc.has(d.id) ? { ...withLoc.get(d.id), ...d } : d;
        return { ...merged, _av: classifyDriver(merged, t) };
      })
      .sort(compareByAvailability);
  }, [board.all_drivers, board.available_drivers, t]);
  const assignableDrivers = driverPool.filter(d => d._av.assignable);

  /* OrderCard is declared inside this component; rendering it through a stable wrapper keeps
     React from remounting every card on each render (which dropped the drag source mid-drag
     and reset the expanded package list on every auto-refresh). */
  const orderCardImplRef = useRef(null);
  const StableOrderCard = useMemo(() => function DispatchOrderCard(props) { return orderCardImplRef.current(props); }, []);

  useEffect(() => {
    fetchBoard();
    loadAutoAssignConfig();
    const interval = setInterval(fetchBoard, 30000);
    return () => clearInterval(interval);
    // fetchBoard & loadAutoAssignConfig are stable useCallbacks declared
    // later in this component. Including them in the dep array causes a
    // production-only TDZ ("Cannot access 'X' before initialization")
    // because the dep array is evaluated when this useEffect call runs,
    // which is *before* their `const` initializers in render order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Auto-dismiss errors after 5s ── */
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(''), 5000);
    return () => clearTimeout(timer);
  }, [error]);

  /* ── Global keyboard shortcuts ── */
  useEffect(() => {
    const handler = (e) => {
      // Skip when typing in inputs, textareas, selects, or contentEditable
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
      if (assignPicker) return; // the assign picker handles its own keys (Esc closes it)

      switch (e.key.toLowerCase()) {
        case 'r':
          e.preventDefault();
          fetchBoard();
          break;
        case 'a':
          if (e.shiftKey) {
            // Shift+A = auto-assign all
            e.preventDefault();
            handleAutoAssignAll();
          }
          break;
        case 'm':
          e.preventDefault();
          setView(v => v === 'map' ? 'board' : 'map');
          break;
        case 'f':
          e.preventDefault();
          setShowFilters(f => !f);
          break;
        case '1':
          e.preventDefault();
          setMainTab('deliveries');
          break;
        case '2':
          e.preventDefault();
          setMainTab('pickups');
          break;
        case 'escape':
          if (drawer) { closeDrawer(); }
          else if (showScanner) setShowScanner(false);
          else if (showFilters) setShowFilters(false);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [drawer, showScanner, showFilters, assignPicker]);

  useEffect(() => {
    if (mainTab === 'pickups') fetchPickups();
  }, [mainTab]);

  /* Refreshes keep the last loaded board on screen (no skeleton, no reset to empty) so
     counts don't flicker; a failed refresh keeps the old data and says so. */
  const fetchBoard = async () => {
    try {
      setLoading(true);
      const q = new URLSearchParams();
      if (whRef.current) q.set('warehouse_id', whRef.current);
      if (cityRef.current) q.set('city', cityRef.current);
      const res = await api.get(q.toString() ? `/dispatch?${q}` : '/dispatch');
      if (res.success) {
        const data = res.data || { unassigned: [], active_deliveries: [], available_drivers: [] };
        // Play notification sound if new unassigned orders arrived
        const newCount = data.unassigned?.length || 0;
        if (prevUnassignedCount.current !== null && newCount > prevUnassignedCount.current) {
          playNotificationSound();
        }
        prevUnassignedCount.current = newCount;
        setBoard(data);
        setBoardRefreshFailed(false);
      } else {
        setBoardRefreshFailed(true);
      }
    } catch (e) { console.error('Dispatch fetch error:', e); setBoardRefreshFailed(true); }
    finally { setLoading(false); setBoardLoaded(true); }
  };

  const fetchPickups = async () => {
    setPickupLoading(true);
    try {
      const [pendingRes, statsRes] = await Promise.all([
        api.get(`/pickup/pending${cityRef.current ? `?city=${encodeURIComponent(cityRef.current)}` : ''}`),
        api.get(`/pickup/stats${cityRef.current ? `?city=${encodeURIComponent(cityRef.current)}` : ''}`),
      ]);
      if (pendingRes.success) setPickups(pendingRes.data || []);
      else setPickupError(pendingRes.message || t('pickup.error_load', 'Could not load pickups. Please try again.'));
      if (statsRes.success) setPickupStats(statsRes.data || {});
    } catch (e) {
      console.error('Pickup fetch error:', e);
      setPickupError(t('pickup.error_load', 'Could not load pickups. Please try again.'));
    }
    finally { setPickupLoading(false); setPickupsLoaded(true); }
  };

  /* ── Order Detail Drawer ── */
  // The order panel loads its own data (OrderDetail embedded); the address keeps ?order=<id> so a link opens it
  const openDrawer = (order) => {
    setDrawer(order);
    setDispatchParams(prev => { const next = new URLSearchParams(prev); next.set('order', String(order.id)); return next; }, { replace: true });
  };
  const closeDrawer = () => {
    setDrawer(null); setDrawerFull(null); setDrawerPackages([]); setDrawerStops([]);
    setDispatchParams(prev => { const next = new URLSearchParams(prev); next.delete('order'); return next; }, { replace: true });
  };
  // /dispatch?order=<id> (old order links redirect here) opens that order's panel
  const orderFromUrl = dispatchParams.get('order');
  useEffect(() => {
    if (orderFromUrl && /^\d+$/.test(orderFromUrl) && String(drawer?.id) !== orderFromUrl) setDrawer({ id: Number(orderFromUrl) });
  }, [orderFromUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const copyToken = (val) => { navigator.clipboard?.writeText(val); setCopiedToken(val); setTimeout(() => setCopiedToken(null), 1500); };

  const handleRequestPickup = async (orderId) => {
    try {
      const res = await api.post(`/pickup/${orderId}/request`, {});
      if (res.success) { showToast(t('pickup.request_success', 'Pickup requested')); fetchPickups(); fetchBoard(); }
      else setPickupError(res.message || t('pickup.error_request', 'Failed to request pickup'));
    } catch { setPickupError(t('pickup.error_request', 'Failed to request pickup')); }
  };

  const handleSchedulePickup = async () => {
    if (!scheduleModal || !scheduleForm.scheduled_at) return;
    try {
      const res = await api.post(`/pickup/${scheduleModal.id}/schedule`, scheduleForm);
      if (res.success) {
        setScheduleModal(null); setScheduleForm({ scheduled_at: '', scheduled_end: '', driver_id: '', notes: '' });
        showToast(t('pickup.schedule_success', 'Pickup scheduled'));
        fetchPickups();
      }
      else setPickupError(res.message || t('pickup.error_schedule', 'Failed to schedule pickup'));
    } catch { setPickupError(t('pickup.error_schedule', 'Failed to schedule pickup')); }
  };

  // driverId null removes the pickup driver (the delivery driver collects the order again)
  const handleAssignPickupDriver = async (orderId, driverId) => {
    try {
      const res = await api.post(`/pickup/${orderId}/assign-driver`, { driver_id: driverId || null, ...(driverId ? { pickup_date: pickupDay } : {}) });
      if (res.success) {
        showToast(driverId ? `${t('pickup.assign_success', 'Pickup driver assigned')} · ${dayLabel(pickupDay, t, i18n.language)}` : t('pickup.clear_success', 'Pickup driver removed: the delivery driver collects it'));
        fetchPickups(); fetchBoard();
      }
      else setPickupError(res.message || t('pickup.error_assign', 'Failed to assign pickup driver'));
    } catch { setPickupError(t('pickup.error_assign', 'Failed to assign pickup driver')); }
  };


  /* Select / unselect one order (the bar above the board acts on the selection) */
  const toggleOrder = (id) => setSelectedOrders(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  /* Select all of a list, or unselect them when they are all selected already */
  const toggleAll = (list) => {
    const ids = list.map(o => o.id);
    const all = ids.length > 0 && ids.every(id => selectedOrders.has(id));
    setSelectedOrders(prev => { const next = new Set(prev); ids.forEach(id => (all ? next.delete(id) : next.add(id))); return next; });
  };
  const allSelected = (list) => list.length > 0 && list.every(o => selectedOrders.has(o.id));

  const handleUnassign = async (orderId) => {
    if (!(await confirm({ message: t('dispatch.confirm_unassign'), tone: 'danger' }))) return;
    try {
      const res = await api.post('/dispatch/unassign', { order_id: orderId });
      if (res.success) { showToast(t('dispatch.unassign_success', 'Driver unassigned — the order is back in Unassigned')); fetchBoard(); }
      else showToast(res.message || t('dispatch.error.unassign_failed', 'Failed to unassign. Please try again.'), 'error');
    }
    catch { showToast(t('dispatch.error.unassign_failed', 'Failed to unassign. Please try again.'), 'error'); }
  };

  /* ── Auto-assign single order ── */
  const handleAutoAssign = async (orderId) => {
    setAutoAssigning(orderId);
    setAutoAssignResult(null);
    try {
      const res = await api.post('/dispatch/auto-assign', { order_id: orderId });
      if (res.success) {
        setAutoAssignResult({ orderId, success: true, message: t('dispatch.auto_assign_success', { driver: res.data?.driver_name || '' }) });
        fetchBoard();
      } else {
        const message = res.code === 'NO_DRIVER_IN_ZONE' ? t('dispatch.zone.no_driver', 'No free driver in this zone') : res.message;
        setAutoAssignResult({ orderId, success: false, message: message || t('dispatch.auto_assign_failed') });
      }
    } catch {
      setAutoAssignResult({ orderId, success: false, message: t('dispatch.auto_assign_failed') });
    }
    setAutoAssigning(null);
    setTimeout(() => setAutoAssignResult(null), 4000);
  };

  /* ── Auto-assign all unassigned orders ── */
  const handleAutoAssignAll = async () => {
    const count = board.unassigned?.length || 0;
    if (!count) return;
    if (!(await confirm({ message: t('dispatch.auto_assign_all_confirm', { count }), tone: 'primary' }))) return;
    setAutoAssignAll(true);
    setAutoAssignResult(null);
    try {
      const res = await api.post('/dispatch/auto-assign-all', { ...(whRef.current ? { warehouse_id: Number(whRef.current) } : {}), ...(cityRef.current ? { city: cityRef.current } : {}) });
      if (res.success) {
        const skipped = res.skipped_count || 0;
        const msg = skipped > 0
          ? t('dispatch.auto_assign_all_partial', { count: res.assigned || 0, skipped, defaultValue: '{{count}} orders auto-assigned, {{skipped}} skipped' })
          : t('dispatch.auto_assign_all_success', { count: res.assigned || 0 });
        setAutoAssignResult({ orderId: 'all', success: true, message: msg, skipped: res.skipped });
        fetchBoard();
      } else {
        setAutoAssignResult({ orderId: 'all', success: false, message: res.message || t('dispatch.auto_assign_failed') });
      }
    } catch {
      setAutoAssignResult({ orderId: 'all', success: false, message: t('dispatch.auto_assign_failed') });
    }
    setAutoAssignAll(false);
    setTimeout(() => setAutoAssignResult(null), 6000);
  };

  /* ── Auto-assign config: load + save ── */
  const loadAutoAssignConfig = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      const s = res?.data?.settings || {};
      setAutoAssignCfg({
        max_orders_per_driver: Number.isFinite(Number(s.max_orders_per_driver)) ? Number(s.max_orders_per_driver) : 5,
        min_driver_rating: Number.isFinite(Number(s.min_driver_rating)) ? Number(s.min_driver_rating) : 0,
        max_assign_distance_km: Number.isFinite(Number(s.max_assign_distance_km)) ? Number(s.max_assign_distance_km) : 0,
        enforce_vehicle_capacity: s.enforce_vehicle_capacity === false ? false : true,
        auto_assign_enabled: s.auto_assign_enabled === true || s.auto_assign_enabled === 'true',
      });
      setAutoAssignCfgLoaded(true);
    } catch { /* ignore */ }
  }, []);

  const saveAutoAssignConfig = async () => {
    setAutoAssignCfgSaving(true);
    setAutoAssignCfgSaved(false);
    try {
      const res = await api.put('/settings', {
        settings: {
          max_orders_per_driver: Math.max(1, parseInt(autoAssignCfg.max_orders_per_driver, 10) || 5),
          min_driver_rating: Math.max(0, Math.min(5, parseFloat(autoAssignCfg.min_driver_rating) || 0)),
          max_assign_distance_km: Math.max(0, parseFloat(autoAssignCfg.max_assign_distance_km) || 0),
          enforce_vehicle_capacity: !!autoAssignCfg.enforce_vehicle_capacity,
        },
      });
      if (res && res.success === false) {
        showToast(res.message || t('dispatch.cfg.save_failed', 'Could not save auto-assign settings. Please try again.'), 'error');
      } else {
        setAutoAssignCfgSaved(true);
        setTimeout(() => setAutoAssignCfgSaved(false), 2500);
        showToast(t('dispatch.cfg.saved', 'Auto-assign settings saved'));
      }
    } catch { showToast(t('dispatch.cfg.save_failed', 'Could not save auto-assign settings. Please try again.'), 'error'); }
    setAutoAssignCfgSaving(false);
  };

  /* ── Assign one order to one driver (drag-and-drop and the driver picker share this). The picker sends the
     day of the leg, says when it is a reassign, and has already asked about an offline or on break driver
     (confirmed); a drag has no such step, so it still refuses a driver who can't take orders. ── */
  const assignOrderToDriver = async (orderId, driver, { day = null, reassign = false, confirmed = false } = {}) => {
    if (!orderId || !driver) return false;
    const order = [...(board.awaiting_delivery || []), ...(board.unassigned || [])].find(o => o.id === orderId);
    const orderLabel = order?.order_number || orderId;
    if (!confirmed && driver._av && !driver._av.assignable) {
      const msg = t('dispatch.assign_blocked', { driver: driver.full_name, reason: driver._av.reason, defaultValue: "{{driver}} can't take orders right now: {{reason}}" });
      showToast(msg, 'warning');
      return false;
    }
    setAssigning(orderId);
    setAssigningDriver(driver.id);
    setAssignPickerError('');
    setError('');
    try {
      const res = await api.post('/dispatch/assign', { order_id: orderId, driver_id: driver.id, ...(day ? { delivery_date: day } : {}) });
      if (res.success) {
        const onDay = day ? ` · ${dayLabel(day, t, i18n.language)}` : '';
        showToast((reassign
          ? t('dispatch.reassign_success', { driver: driver.full_name, defaultValue: 'Order reassigned to {{driver}}' })
          : res.waits_for_pickup
            ? t('dispatch.assign_success_waits', { order: orderLabel, driver: driver.full_name, defaultValue: 'Order #{{order}} assigned to {{driver}}. They are told once it is picked up.' })
            : t('dispatch.assign_success', { order: orderLabel, driver: driver.full_name, defaultValue: 'Order #{{order}} assigned to {{driver}}' })) + onDay);
        setAssignPicker(null);
        setSelectedOrders(prev => { if (!prev.has(orderId)) return prev; const n = new Set(prev); n.delete(orderId); return n; });
        fetchBoard();
        return true;
      }
      const msg = res.code === 'BAD_DATE'
        ? t('assignDay.bad_date', 'Choose a day within a year from today')
        : holdErrorText(t, res) || res.message || t(reassign ? 'dispatch.error.reassign_failed' : 'dispatch.error.assignment_failed');
      setAssignPickerError(msg);
      showToast(msg, 'error');
    } catch {
      setAssignPickerError(t('dispatch.error.assign_failed'));
      showToast(t('dispatch.error.assign_failed'), 'error');
    } finally {
      setAssigning(null); setAssigningDriver(null); setDraggingOrder(null); setDragOverDriver(null);
    }
    return false;
  };

  /* ── Drag-and-drop assign ── */
  const handleDragAssign = (orderId, driverId) => {
    const driver = driverPool.find(d => d.id === driverId);
    return assignOrderToDriver(orderId, driver);
  };

  const openAssignPicker = (order, reassign = false) => { setAssignPickerError(''); setAssignDay(companyDay(0)); setAssignPicker({ order, reassign }); };
  // A driver picked in the picker: the offline / on break question first, then the assign with the chosen day
  const pickDriverForOrder = async (driverId) => {
    if (!assignPicker) return;
    const driver = driverPool.find(d => String(d.id) === String(driverId));
    if (!driver || !(await confirmDriverPick(driver, t, confirm))) return;
    assignOrderToDriver(assignPicker.order.id, driver, { day: assignDay, reassign: assignPicker.reassign, confirmed: true });
  };
  const closeAssignPicker = useCallback(() => { setAssignPicker(null); setAssignPickerError(''); }, []);

  /* ── Filter logic ── */
  const hasActiveFilters = filterStatus || kpiFilter || filterZones.length > 0 || filterPayment || filterDate || sortBy || searchQuery.trim() || filterClient || filterDriver;
  const activeFilterCount = [filterStatus, filterZones.length ? 'zones' : '', filterPayment, filterDate, sortBy, filterClient, filterDriver].filter(Boolean).length;

  const clearAllFilters = () => {
    setFilterStatus(''); setKpiFilter(''); setFilterZones([]); setFilterPayment('');
    setFilterDate(''); setFilterDateFrom(''); setFilterDateTo('');
    setSortBy(''); setSortDir('asc');
    setSearchQuery('');
    // The link at once too (search, status and the quick filter), so no effect reads the old values back from it
    setFilterClientObj(null); setLinkFilter({ client_id: '', driver_id: '', lq: '', status: '', kpi: '' });
  };

  // Open orders per zone (unassigned + on the way), shown next to each zone in the zone filter.
  // The zones themselves are every zone of the company (useZones), not only those on the open orders.
  const zoneCounts = {};
  for (const o of [...(board.unassigned || []), ...(board.active_deliveries || [])]) {
    if (o.zone_id != null) zoneCounts[String(o.zone_id)] = (zoneCounts[String(o.zone_id)] || 0) + 1;
  }

  // The company's clock now (to the minute): due times are its wall clock (components/dispatch/orderBits.js)
  const nowWall = Math.floor(companyNowWallMs() / 60000) * 60000;
  const filterOrders = (orders) => {
    let out = orders;

    // Text search
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      out = out.filter(o =>
        String(o.order_number || o.id).toLowerCase().includes(q) ||
        (o.reference_id || '').toLowerCase().includes(q) ||
        (o.recipient_name || '').toLowerCase().includes(q) ||
        (o.sender_name || '').toLowerCase().includes(q) ||
        (o.recipient_phone || '').toLowerCase().includes(q) ||
        (o.recipient_area || '').toLowerCase().includes(q) ||
        (o.barcode || '').toLowerCase().includes(q) ||
        (o.tracking_token || '').toLowerCase().includes(q) ||
        (o.stops || []).some(s => (s.contact_name || '').toLowerCase().includes(q) || (s.address || '').toLowerCase().includes(q))
      );
    }

    // Status filter
    if (filterStatus) {
      out = out.filter(o => o.status === filterStatus);
    }

    // Number card filter: only the orders waiting for a driver, or only those on the way
    if (kpiFilter === 'unassigned') {
      const ids = new Set([...(board.unassigned || []), ...(board.awaiting_delivery || [])].map(o => o.id));
      out = out.filter(o => ids.has(o.id));
    } else if (kpiFilter === 'active') {
      const ids = new Set((board.active_deliveries || []).map(o => o.id));
      out = out.filter(o => ids.has(o.id));
    } else if (kpiFilter === 'unpriced') {
      out = out.filter(isUnpriced);
    } else if (kpiFilter === 'held') {
      // Waiting for an OK over the merchant's credit limit (release 1.8d-b2)
      out = out.filter(o => o.hold?.waiting);
    } else if (kpiFilter === 'late') {
      // Late (Dispatch v2): open orders past their due time
      out = out.filter(o => lateMinutes(o, nowWall) > 0);
    } else if (kpiFilter === 'failed') {
      // Failed today (Dispatch v2): no open order is failed; the list shows today's failed orders instead
      out = [];
    }

    // At warehouse (Dispatch v2): what waits at a warehouse now (the backend's at warehouse rule)
    if (mainTab === 'warehouse') out = out.filter(atWarehouse);

    // Merchant and driver (shared with the List view)
    if (filterClient) out = out.filter(o => String(o.client_id) === String(filterClient));
    if (filterDriver) out = out.filter(o => String(o.driver_id) === String(filterDriver));

    // Zone filter
    if (filterZones.length) {
      out = out.filter(o => o.zone_id != null && filterZones.includes(String(o.zone_id)));
    }

    // Payment method filter
    if (filterPayment) {
      out = out.filter(o => o.payment_method === filterPayment);
    }

    // Date filter
    if (filterDate) {
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (filterDate === 'today') {
        out = out.filter(o => o.created_at && parseServerDate(o.created_at) >= startOfDay);
      } else if (filterDate === 'week') {
        const weekAgo = new Date(startOfDay); weekAgo.setDate(weekAgo.getDate() - 7);
        out = out.filter(o => o.created_at && parseServerDate(o.created_at) >= weekAgo);
      } else if (filterDate === 'custom' && (filterDateFrom || filterDateTo)) {
        out = out.filter(o => {
          if (!o.created_at) return false;
          const d = parseServerDate(o.created_at);
          if (filterDateFrom && d < new Date(filterDateFrom)) return false;
          if (filterDateTo && d > new Date(filterDateTo + 'T23:59:59')) return false;
          return true;
        });
      }
    }

    // Sort
    if (sortBy) {
      const dir = sortDir === 'desc' ? -1 : 1;
      out = [...out].sort((a, b) => {
        if (sortBy === 'date') {
          return dir * ((parseServerDate(a.created_at)?.getTime() || 0) - (parseServerDate(b.created_at)?.getTime() || 0));
        } else if (sortBy === 'cod') {
          return dir * ((parseFloat(a.cod_amount) || 0) - (parseFloat(b.cod_amount) || 0));
        } else if (sortBy === 'zone') {
          return dir * (a.zone_name || '').localeCompare(b.zone_name || '');
        } else if (sortBy === 'status') {
          return dir * (a.status || '').localeCompare(b.status || '');
        } else if (sortBy === 'recipient') {
          return dir * (a.recipient_name || '').localeCompare(b.recipient_name || '');
        }
        return 0;
      });
    }

    return out;
  };

  /* ── Package barcode scan → auto-select order ── */
  const handlePackageScan = async (barcode) => {
    if (!barcode) return;
    try {
      const res = await api.get(`/packages/scan/${encodeURIComponent(barcode)}`);
      if (res.success && res.data?.order_id) {
        const orderId = res.data.order_id;
        // Auto-select the parent order for assignment
        setSelectedOrders(new Set([orderId]));
        setSearchQuery(String(res.data.order_number || orderId));
      }
    } catch { /* not a package barcode — leave search as-is */ }
  };

  // (orders a pickup driver collected that still need a delivery driver come first)
  const filteredUnassigned = filterOrders([...(board.awaiting_delivery || []), ...(board.unassigned || [])]);
  const filteredActive = filterOrders(board.active_deliveries || []);
  // The merchant filter applies to pickups too (release 1.7d: the merchant panel's "Open in Pickups")
  const clientPickups = filterClient ? pickups.filter(p => String(p.client_id) === String(filterClient)) : pickups;
  const filteredPickups = searchQuery.trim()
    ? clientPickups.filter(p => {
        const q = searchQuery.trim().toLowerCase();
        return String(p.order_number || p.id).toLowerCase().includes(q) ||
          (p.sender_name || '').toLowerCase().includes(q) ||
          (p.recipient_name || '').toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q);
      })
    : clientPickups;

  /* Today's failed orders (Failed today): the board's closed list, with the merchant filter and the search */
  const failedToday = (board.completed_today || []).filter(o => {
    if (o.status !== 'failed') return false;
    if (filterClient && String(o.client_id) !== String(filterClient)) return false;
    const q = searchQuery.trim().toLowerCase();
    return !q || [o.order_number, o.recipient_name, o.recipient_area, o.driver_name].some(v => String(v || '').toLowerCase().includes(q));
  });

  /* ── Export CSV ── */
  const handleExportCSV = useCallback(() => {
    const allOrders = [
      ...(board.unassigned || []).map(o => ({ ...o, _section: 'Unassigned' })),
      ...(board.active_deliveries || []).map(o => ({ ...o, _section: 'In Progress' })),
      ...(board.completed_today || []).map(o => ({ ...o, _section: 'Completed' })),
    ];
    if (!allOrders.length) { showToast(t('dispatch.export_empty', 'Nothing to export yet — there are no orders on the board.'), 'warning'); return; }
    const esc = (v) => {
      const s = String(v ?? '').replace(/"/g, '""');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s}"` : s;
    };
    const headers = ['Section','Order #','Status','Recipient','Phone','Address','Zone','Driver','Payment','COD','Fee','Packages','Created','Updated'];
    const rows = allOrders.map(o => [
      o._section,
      o.order_number || o.id,
      o.status,
      o.recipient_name || '',
      o.recipient_phone || '',
      [o.recipient_address, o.recipient_area, o.recipient_emirate].filter(Boolean).join(', '),
      o.zone_name || '',
      o.driver_name || '',
      o.payment_method || '',
      o.cod_amount || 0,
      o.delivery_fee || 0,
      `${o.delivered_packages || 0}/${o.total_packages || 0}`,
      o.created_at ? formatServerDate(o.created_at) : '',
      o.updated_at ? formatServerDate(o.updated_at) : '',
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.map(esc).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dispatch-report-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [board, showToast, t]);

  /* ── Print dispatch board ── */
  const handlePrint = useCallback(() => {
    const allOrders = [
      ...(board.unassigned || []).map(o => ({ ...o, _section: 'Unassigned' })),
      ...(board.active_deliveries || []).map(o => ({ ...o, _section: 'In Progress' })),
      ...(board.completed_today || []).map(o => ({ ...o, _section: 'Completed' })),
    ];
    const statusColor = { pending: '#f59e0b', confirmed: '#f59e0b', pickup_assigned: '#a855f7', assigned: '#3b82f6', accepted: '#3b82f6', picked_up: '#8b5cf6', in_transit: '#8b5cf6', delivery_assigned: '#6366f1', out_for_delivery: '#f97316', delivered: '#16a34a', completed: '#16a34a', failed: '#dc2626', cancelled: '#9333ea', returned: '#f59e0b' };
    const grouped = {};
    allOrders.forEach(o => {
      if (!grouped[o._section]) grouped[o._section] = [];
      grouped[o._section].push(o);
    });
    const now = new Date();
    let html = `<!DOCTYPE html><html><head><title>Dispatch Report</title><style>
      body{font-family:Inter,system-ui,sans-serif;margin:20px;color:#1e293b;font-size:12px}
      h1{font-size:18px;margin:0 0 4px}
      .meta{color:#64748b;font-size:11px;margin-bottom:16px}
      h2{font-size:14px;margin:16px 0 8px;padding:6px 10px;background:#f1f5f9;border-radius:6px}
      table{width:100%;border-collapse:collapse;margin-bottom:12px}
      th{text-align:left;padding:6px 8px;background:#f8fafc;border-bottom:2px solid #e2e8f0;font-size:10px;text-transform:uppercase;color:#64748b;letter-spacing:0.05em}
      td{padding:5px 8px;border-bottom:1px solid #f1f5f9;font-size:11px}
      tr:hover{background:#fafbfc}
      .badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:10px;font-weight:700}
      @media print{body{margin:10px}h2{break-before:auto}}
    </style></head><body>`;
    html += `<h1>Dispatch Report</h1>`;
    html += `<div class="meta">${now.toLocaleDateString('en-AE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} — ${now.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit' })}</div>`;
    for (const [section, orders] of Object.entries(grouped)) {
      html += `<h2>${section} (${orders.length})</h2>`;
      html += `<table><thead><tr><th>Order #</th><th>Status</th><th>Recipient</th><th>Address</th><th>Zone</th><th>Driver</th><th>Payment</th><th>COD</th></tr></thead><tbody>`;
      orders.forEach(o => {
        const sc = statusColor[o.status] || '#64748b';
        html += `<tr>
          <td><strong>${o.order_number || o.id}</strong></td>
          <td><span class="badge" style="background:${sc}18;color:${sc}">${o.status}</span></td>
          <td>${o.recipient_name || '—'}</td>
          <td>${[o.recipient_area, o.recipient_emirate].filter(Boolean).join(', ') || o.recipient_address || '—'}</td>
          <td>${o.zone_name || '—'}</td>
          <td>${o.driver_name || '—'}</td>
          <td>${o.payment_method || '—'}</td>
          <td>${o.cod_amount ? parseFloat(o.cod_amount).toFixed(2) : '—'}</td>
        </tr>`;
      });
      html += `</tbody></table>`;
    }
    html += `</body></html>`;
    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  }, [board]);

  /* ── Order Card (used in board & sidebar) ── */
  const OrderCard = ({ order, showUnassign, mini }) => {
    const sc = STATUS_STYLE[order.status] || STATUS_STYLE.pending;
    const isSelected = selectedOrders.has(order.id);
    const pkgs = order.packages || [];
    const stops = order.stops || [];
    const [expanded, setExpanded] = useState(false);

    const paymentLabel = {
      cod: t('dispatch.payment.cod'),
      prepaid: t('dispatch.payment.prepaid'),
      credit: t('dispatch.payment.credit'),
      wallet: t('dispatch.payment.wallet'),
      card: t('dispatch.payment.card', 'Credit card'),
      payment_link: t('dispatch.payment.payment_link', 'Payment link'),
      bank_transfer: t('dispatch.payment.bank_transfer', 'Bank transfer'),
    }[order.payment_method] || order.payment_method;

    /* ── Mini card (sidebar map view) ── */
    if (mini) return (
      <div className="dispatch-mini-card">
        <div className="dispatch-card-header">
          <div>
            <div className="dispatch-order-id"><span dir="ltr" style={{ unicodeBidi: 'isolate' }}>#{order.order_number || order.id}</span>{order.order_type === 'return' && (
                  <span style={{ marginInlineStart:6, fontSize:10, fontWeight:700, padding:'2px 8px', borderRadius:12, background:'#f5f3ff', color:'#7c3aed', whiteSpace:'nowrap' }}>
                    {t('dispatch.return_pickup', 'Return pickup')}
                  </span>
                )}</div>
            <div className="dispatch-recipient">
              {stops.length > 1
                ? stops.map(s => s.contact_name).filter(Boolean).join(' → ')
                : order.recipient_name}
            </div>
            {(order.route_duration_min > 0 || order.driver_eta_min > 0) && (
              <div style={{ display:'flex', gap:6, marginTop:2, fontSize:10, color:'#64748b' }}>
                {order.driver_eta_min > 0 && <span style={{ color:'#2563eb' }}><DeliveryTruck width={9} height={9} /> ~{Math.ceil(order.driver_eta_min)}m</span>}
                {order.route_duration_min > 0 && <span style={{ color:'#16a34a' }}><Clock width={9} height={9} /> ~{Math.ceil(order.route_duration_min)}m</span>}
                {order.route_distance_km > 0 && <span>{parseFloat(order.route_distance_km).toFixed(1)}km</span>}
              </div>
            )}
          </div>
          <span className="status-badge" style={sc}>{t(`dispatch.status.${order.status}`, order.status)}</span>
        </div>
      </div>
    );

    /* ── Full card ── */
    return (
      <div
        className={`dispatch-card${!showUnassign && draggingOrder === order.id ? ' dragging' : ''}${isSelected ? ' is-selected' : ''}`}
        style={{ borderColor: isSelected ? sc.border : undefined }}
        draggable={!showUnassign}
        onDragStart={!showUnassign ? (e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(order.id));
          // Defer the state change so the browser captures the drag image first
          setTimeout(() => setDraggingOrder(order.id), 0);
        } : undefined}
        onDragEnd={!showUnassign ? () => { setDraggingOrder(null); setDragOverDriver(null); } : undefined}
      >
        {/* Color accent bar */}
        <div className="dispatch-card-accent" style={{ background: sc.border || sc.color }} />
        <div className="dispatch-card-inner">

          {/* Header: order # + status + time */}
          <div className="dispatch-card-header">
            <div style={{ flex:1, minWidth:0 }}>
              <div className="dispatch-order-id">
                <input type="checkbox" className="dsp-select" checked={isSelected} onChange={() => toggleOrder(order.id)}
                  onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} draggable={false}
                  aria-label={t('orders.table.select_order', 'Select {{number}}', { number: order.order_number || order.id })} />
                {!showUnassign && (
                  <span className="dsp-drag-handle" aria-hidden="true" title={t('dispatch.drag_handle_hint', 'Drag onto a driver to assign')}>
                    <Drag width={14} height={14} />
                  </span>
                )}
                <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>#{order.order_number || order.id}</span>
                {order.reference_id && (
                  <span dir="ltr" title={t('orders.sheet.reference', 'Reference number')} style={{ marginInlineStart: 6, fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 6, background: '#f1f5f9', color: '#475569', unicodeBidi: 'isolate' }}>{order.reference_id}</span>
                )}
                {isUnpriced(order) && !['delivered', 'completed', 'cancelled', 'failed', 'returned'].includes(order.status) && (
                  <span style={{ marginInlineStart: 6, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 12, background: '#fffbeb', color: '#b45309', whiteSpace: 'nowrap' }}>{t('dispatch.stats_unpriced', 'Unpriced')}</span>
                )}
                {order.order_type === 'return' && (
                  <span style={{ marginInlineStart:6, fontSize:10, fontWeight:700, padding:'2px 8px', borderRadius:12, background:'#f5f3ff', color:'#7c3aed', whiteSpace:'nowrap' }}>
                    {t('dispatch.return_pickup', 'Return pickup')}
                  </span>
                )}
                {order.total_packages > 0 && (
                  <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:10, fontWeight:700,
                    padding:'2px 8px', borderRadius:12,
                    background: order.delivered_packages >= order.total_packages ? '#dcfce7'
                      : order.delivered_packages > 0 ? '#fef3c7' : '#f1f5f9',
                    color: order.delivered_packages >= order.total_packages ? '#16a34a'
                      : order.delivered_packages > 0 ? '#d97706' : '#64748b' }}>
                    <Package width={10} height={10} />
                    {order.delivered_packages || 0}/{order.total_packages}
                  </span>
                )}
                {stops.length > 1 && (
                  <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:10, fontWeight:700,
                    padding:'2px 8px', borderRadius:12, background:'#dbeafe', color:'#1d4ed8' }}>
                    <MapPin width={10} height={10} />
                    {stops.filter(s => s.status === 'completed').length}/{stops.length} stops
                  </span>
                )}
              </div>
              <div className="dispatch-recipient">
                {stops.length > 1 ? (
                  <span style={{ display:'flex', alignItems:'center', gap:4, flexWrap:'wrap' }}>
                    {stops.slice(0, 3).map((s, i) => (
                      <span key={s.id || i} style={{ display:'inline-flex', alignItems:'center', gap:3 }}>
                        <span style={{ width:16, height:16, borderRadius:'50%',
                          background: s.status === 'completed' ? '#16a34a' : s.status === 'arrived' ? '#3b82f6' : (sc.border || '#f97316'),
                          color:'#fff',
                          display:'inline-flex', alignItems:'center', justifyContent:'center',
                          fontSize:8, fontWeight:800, flexShrink:0 }}>{s.sequence_number}</span>
                        <span style={{ maxWidth:100, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                          {s.contact_name || 'Stop'}
                        </span>
                        {i < Math.min(stops.length, 3) - 1 && <span style={{ color:'#cbd5e1' }}>·</span>}
                      </span>
                    ))}
                    {stops.length > 3 && (
                      <span style={{ fontSize:10, color:'var(--gray-500)', fontWeight:600, background:'#f1f5f9',
                        padding:'1px 6px', borderRadius:8 }}>+{stops.length - 3}</span>
                    )}
                  </span>
                ) : pkgs.length > 1 ? (
                  (() => {
                    // Group packages by unique recipient
                    const rMap = {};
                    pkgs.forEach(p => {
                      const k = `${(p.recipient_name||'').trim().toLowerCase()}|${(p.recipient_phone||'').trim()}`;
                      if (!rMap[k]) rMap[k] = { ...p, cnt: 1 }; else rMap[k].cnt++;
                    });
                    const uniqs = Object.values(rMap);
                    return (
                      <span style={{ display:'flex', alignItems:'center', gap:4, flexWrap:'wrap' }}>
                        {uniqs.slice(0, 2).map((p, i) => (
                          <span key={i} style={{ display:'inline-flex', alignItems:'center', gap:3 }}>
                            <span style={{ width:16, height:16, borderRadius:'50%', background:sc.border || '#f97316', color:'#fff',
                              display:'inline-flex', alignItems:'center', justifyContent:'center',
                              fontSize:8, fontWeight:800, flexShrink:0 }}>{p.sequence}</span>
                            <span style={{ maxWidth:100, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                              {p.recipient_name || 'Recipient'}{p.cnt > 1 ? ` (${p.cnt})` : ''}
                            </span>
                            {i < Math.min(uniqs.length, 2) - 1 && <span style={{ color:'#cbd5e1' }}>·</span>}
                          </span>
                        ))}
                        {uniqs.length > 2 && (
                          <span style={{ fontSize:10, color:'var(--gray-500)', fontWeight:600, background:'#f1f5f9',
                            padding:'1px 6px', borderRadius:8 }}>+{uniqs.length - 2}</span>
                        )}
                      </span>
                    );
                  })()
                ) : order.recipient_name}
              </div>
            </div>
            <span className="status-badge" style={{
              ...sc, fontSize:11, fontWeight:700, padding:'4px 10px', borderRadius:20,
              border:`1px solid ${sc.color}25`, letterSpacing:'0.01em',
            }}>{t(`dispatch.status.${order.status}`, order.status)}</span>
          </div>

          {/* ── Per-Package Section ── */}
          {pkgs.length > 0 && (
            <div style={{ margin:'0 0 6px', background:'#f8fafc', borderRadius:10, border:'1px solid #e2e8f0', overflow:'hidden' }}>
              {/* Package header + expand toggle */}
              <div onClick={() => setExpanded(!expanded)} style={{
                display:'flex', alignItems:'center', justifyContent:'space-between',
                padding:'8px 12px', cursor:'pointer', userSelect:'none',
                background: expanded ? 'linear-gradient(135deg,#eef2ff,#e0e7ff)' : 'transparent',
                transition:'background 0.2s',
              }}>
                <span style={{ fontSize:11, fontWeight:700, color:'#475569', display:'flex', alignItems:'center', gap:5 }}>
                  <Package width={13} height={13} color="#6366f1" />
                  {pkgs.length} Package{pkgs.length !== 1 ? 's' : ''}
                </span>
                <span style={{ fontSize:10, color:'var(--gray-500)', fontWeight:600, display:'flex', alignItems:'center', gap:2 }}>
                  {expanded ? '▲ Collapse' : '▼ Expand'}
                </span>
              </div>
              {/* Mini-summary of packages */}
              {!expanded && (
                <div style={{ padding:'4px 12px 8px', display:'flex', flexWrap:'wrap', gap:4 }}>
                  {pkgs.map((p, i) => {
                    const ps = PKG_STATUS_STYLE[p.status] || PKG_STATUS_STYLE.created;
                    return (
                      <span key={p.id || i} style={{
                        display:'inline-flex', alignItems:'center', gap:3,
                        padding:'2px 8px', borderRadius:8, fontSize:9, fontWeight:700,
                        background: ps.bg, color: ps.color, border:`1px solid ${ps.color}20`,
                      }}>
                        PKG-{p.sequence} · {ps.label}
                      </span>
                    );
                  })}
                </div>
              )}
              {/* Expanded: full package details with barcodes */}
              {expanded && (
                <div style={{ padding:'0 12px 10px', display:'flex', flexDirection:'column', gap:8 }}>
                  {pkgs.map((p, i) => {
                    const ps = PKG_STATUS_STYLE[p.status] || PKG_STATUS_STYLE.created;
                    return (
                      <div key={p.id || i} style={{
                        background:'#fff', borderRadius:10, padding:'10px 12px',
                        border:`1px solid ${ps.color}30`, transition:'box-shadow 0.2s',
                      }}>
                        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:5 }}>
                          <span style={{ fontWeight:700, fontSize:12, color:'#1e293b', display:'flex', alignItems:'center', gap:5 }}>
                            <Package width={12} height={12} color={ps.color} />
                            Package {p.sequence}
                          </span>
                          <span style={{ fontSize:9, fontWeight:700, padding:'2px 9px', borderRadius:10,
                            background:ps.bg, color:ps.color }}>{ps.label}</span>
                        </div>
                        {p.barcode && <BarcodeDisplay value={p.barcode} small />}
                        <div style={{ display:'flex', flexWrap:'wrap', gap:6, marginTop:5, fontSize:10, color:'#64748b' }}>
                          {p.recipient_name && (
                            <span style={{ display:'flex', alignItems:'center', gap:2 }}>
                              <User width={9} height={9} /> {p.recipient_name}
                            </span>
                          )}
                          {p.address && (
                            <span style={{ display:'flex', alignItems:'center', gap:2, maxWidth:180, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                              <MapPin width={9} height={9} /> {p.address}
                            </span>
                          )}
                          {p.cod_amount > 0 && (
                            <span style={{ fontWeight:700, color:'#d97706', background:'#fef3c7', padding:'1px 6px', borderRadius:6 }}>
                              COD: {cur} {parseFloat(p.cod_amount).toFixed(0)}
                            </span>
                          )}
                          {p.weight_kg > 0 && (
                            <span><Weight width={9} height={9} /> {p.weight_kg}kg</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Details rows */}
          <div className="dispatch-meta">
            {/* Show per-stop addresses when order has multiple stops */}
            {stops.length > 1 ? stops.map((s, si) => (
              <span key={s.id || si} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
                  background: s.status === 'completed' ? '#dcfce7' : '#f1f5f9',
                  color: s.status === 'completed' ? '#16a34a' : '#64748b',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 7, fontWeight: 800 }}>{s.sequence_number}</span>
                <MapPin width={11} height={11} color="#94a3b8" />
                {(s.address || '').length > 38 ? s.address.slice(0, 38) + '…' : (s.address || '—')}
                {s.area && <span style={{ color: 'var(--gray-500)', fontSize: '0.8em' }}>({s.area})</span>}
              </span>
            )) : (
              <>
                {order.recipient_address && (
                  <span><MapPin width={13} height={13} color="#94a3b8" />
                    {order.recipient_address.length > 45
                      ? order.recipient_address.slice(0, 45) + '…'
                      : order.recipient_address}
                  </span>
                )}
                {(order.recipient_area || order.recipient_emirate) && (
                  <span>
                    <Building width={12} height={12} color="#94a3b8" /> {[order.recipient_area, order.recipient_emirate].filter(Boolean).join(', ')}
                  </span>
                )}
              </>
            )}
            {order.zone_name && (
              <span style={{ color:'#7c3aed', fontWeight:600 }}>
                <MapPin width={13} height={13} style={{ color:'#7c3aed' }} /> {order.zone_name}
              </span>
            )}
            {order.waits_for_zone_driver && (
              <span style={{ color:'#b45309', fontWeight:600 }}>
                <WarningTriangle width={13} height={13} style={{ color:'#b45309' }} /> {t('dispatch.zone.no_driver', 'No free driver in this zone')}
              </span>
            )}
            {order.driver_name && (
              <span style={{ color:'#16a34a', fontWeight:600 }}>
                <DeliveryTruck width={13} height={13} style={{ color:'#16a34a' }} /> {order.driver_name}
              </span>
            )}
            {hasOwnPickupDriver(order) && order.pickup_driver_name && (
              <span style={{ color:'#b45309', fontWeight:600 }} title={t('dispatch.pickup_by_hint', 'Collects the order from the merchant')}>
                <Package width={13} height={13} style={{ color:'#b45309' }} /> {t('dispatch.pickup_by', { name: order.pickup_driver_name, defaultValue: 'Pickup: {{name}}' })}
              </span>
            )}
            {needsDeliveryDriver(order) && (
              <span style={{ color:'#b91c1c', fontWeight:700 }}>
                <WarningTriangle width={12} height={12} style={{ color:'#b91c1c' }} /> {t('dispatch.needs_delivery_driver', 'Picked up, needs a delivery driver')}
              </span>
            )}
            {waitsForOwnPickup(order) && order.driver_name && (
              <span style={{ color:'#64748b', fontWeight:600 }}>
                <Clock width={12} height={12} style={{ color:'#64748b' }} /> {t('dispatch.waits_for_pickup', 'Delivery starts after the pickup')}
              </span>
            )}
          </div>

          {/* ETA row */}
          {(order.route_duration_min || order.driver_eta_min || order.scheduled_at) && (
            <div style={{ display:'flex', flexWrap:'wrap', gap:6, padding:'0 0 2px', alignItems:'center' }}>
              {order.driver_eta_min > 0 && (
                <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:600, color:'#2563eb', background:'#eff6ff', padding:'3px 8px', borderRadius:6 }}>
                  <DeliveryTruck width={11} height={11} /> ~{Math.ceil(order.driver_eta_min)} {t('dispatch.min_pickup', 'min to pickup')}
                </span>
              )}
              {order.route_duration_min > 0 && (
                <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:600, color:'#16a34a', background:'#f0fdf4', padding:'3px 8px', borderRadius:6 }}>
                  <Clock width={11} height={11} /> ~{Math.ceil(order.route_duration_min)} {t('dispatch.min_delivery', 'min delivery')}
                </span>
              )}
              {order.route_distance_km > 0 && (
                <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:600, color:'#64748b', background:'#f1f5f9', padding:'3px 8px', borderRadius:6 }}>
                  <MapPin width={11} height={11} /> {parseFloat(order.route_distance_km).toFixed(1)} km
                </span>
              )}
              {order.scheduled_at && (
                <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:600, color:'#9333ea', background:'#faf5ff', padding:'3px 8px', borderRadius:6 }}>
                  <Calendar width={11} height={11} /> {new Date(order.scheduled_at).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}
                </span>
              )}
            </div>
          )}

          {/* Chips: COD / fee / weight / category */}
          <div className="dispatch-chips">
            {/* Waiting for an OK over the merchant's credit limit (release 1.8d-b2) */}
            {order.hold?.waiting && (
              <span className="dispatch-chip" style={{ background:'#fff7ed', color:'#9a3412', fontWeight:700 }} title={t('merchantCredit.chip_hint', 'Over the merchant’s credit limit: open it to OK or cancel')}>
                <WarningTriangle width={11} height={11} /> {t('merchantCredit.chip', 'Waiting for your OK')}
              </span>
            )}
            {order.payment_method && (
              <span className="dispatch-chip" style={{
                background: order.payment_method === 'cod' ? '#fef3c7' : '#dbeafe',
                color: order.payment_method === 'cod' ? '#92400e' : '#1d4ed8' }}>
                <CreditCard width={11} height={11} /> {paymentLabel}
              </span>
            )}
            {order.cod_amount > 0 && (
              <span className="dispatch-chip" style={{ background:'#fef9c3', color:'#713f12' }}>
                <Wallet width={11} height={11} /> {cur} {parseFloat(order.cod_amount).toFixed(0)}
              </span>
            )}
            {order.delivery_fee > 0 && (
              <span className="dispatch-chip" style={{ background:'#f0fdf4', color:'#166534' }}>
                {t('dispatch.fee')}: {cur} {parseFloat(order.delivery_fee).toFixed(0)}
              </span>
            )}
            {order.weight_kg > 0 && (
              <span className="dispatch-chip" style={{ background:'#f3f4f6', color:'#374151' }}>
                <Weight width={11} height={11} /> {order.weight_kg} kg
              </span>
            )}
            {order.category && order.category !== 'other' && (
              <span className="dispatch-chip" style={{ background:'#ede9fe', color:'#5b21b6' }}>
                <Box3dPoint width={11} height={11} />
                {order.category.replace(/_/g,' ')}
              </span>
            )}
          </div>

          {/* Action buttons */}
          <div className="dispatch-actions">
            <button
              className="btn-sm"
              onClick={(e) => { e.stopPropagation(); openDrawer(order); }}
              title={t('dispatch.view_details', 'View Details')}
              aria-label={t('dispatch.view_details', 'View Details')}
              style={{
                background:'linear-gradient(135deg,#244066,#1e293b)', color:'#fff',
                border:'none', fontWeight:700, fontSize:12, borderRadius:8,
                padding:'6px 10px', cursor:'pointer',
                display:'flex', alignItems:'center', gap:4, transition:'all .2s',
              }}
            >
              <Eye width={13} height={13} />
            </button>
            {!showUnassign && (
              <>
                <button
                  className="btn-sm btn-sm-primary"
                  disabled={assigning === order.id}
                  onClick={(e) => { e.stopPropagation(); openAssignPicker(order); }}
                  title={t('dispatch.assign_picker.button_hint', 'Choose a driver for this order')}
                >
                  <User width={13} height={13} />
                  {assigning === order.id ? t('dispatch.assigning') : t('dispatch.assign_picker.assign', 'Assign')}
                </button>
                <button
                  className="btn-sm"
                  disabled={autoAssigning === order.id}
                  onClick={(e) => { e.stopPropagation(); handleAutoAssign(order.id); }}
                  style={{
                    background: autoAssigning === order.id ? '#e0e7ff' : 'linear-gradient(135deg, #6366f1, #4f46e5)',
                    color: autoAssigning === order.id ? '#6366f1' : '#fff',
                    border: 'none', fontWeight: 700, fontSize: 12, borderRadius: 8,
                    padding: '6px 12px', cursor: autoAssigning === order.id ? 'wait' : 'pointer',
                    display: 'flex', alignItems: 'center', gap: 5, transition: 'all .2s',
                  }}
                >
                  <DeliveryTruck width={13} height={13} />
                  {autoAssigning === order.id ? t('dispatch.auto_assigning') : t('dispatch.auto_assign')}
                </button>
              </>
            )}
            {showUnassign && (
              <>
                <button
                  className="btn-sm"
                  disabled={assigning === order.id}
                  onClick={(e) => { e.stopPropagation(); openAssignPicker(order, true); }}
                  style={{
                    background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                    color: '#fff',
                    border: 'none', fontWeight: 700, fontSize: 12, borderRadius: 8,
                    padding: '6px 12px', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 5, transition: 'all .2s',
                  }}
                >
                  <DeliveryTruck width={13} height={13} />
                  {t('dispatch.reassign')}
                </button>
                <button className="btn-sm btn-sm-danger" onClick={() => handleUnassign(order.id)}>
                  <Xmark width={14} height={14} /> {t('dispatch.unassign')}
                </button>
              </>
            )}
          </div>
          {/* Auto-assign result feedback */}
          {autoAssignResult && autoAssignResult.orderId === order.id && (
            <div style={{
              padding: '5px 10px', borderRadius: 8, fontSize: 11, fontWeight: 600, marginTop: 4,
              background: autoAssignResult.success ? '#dcfce7' : '#fef2f2',
              color: autoAssignResult.success ? '#166534' : '#991b1b',
              border: `1px solid ${autoAssignResult.success ? '#bbf7d0' : '#fecaca'}`,
              display: 'flex', alignItems: 'center', gap: 5,
            }}>
              {autoAssignResult.success ? <Check width={12} height={12} /> : <WarningTriangle width={12} height={12} />}
              {autoAssignResult.message}
            </div>
          )}
        </div>
      </div>
    );
  };

  orderCardImplRef.current = OrderCard;

  /* ── Build pickup-specific map markers ── */
  const buildPickupMapMarkers = () => {
    const markers = [];
    (filteredPickups || []).forEach(p => {
      if (p.sender_lat && p.sender_lng) {
        const isPending = p.pickup_status === 'pending_pickup';
        markers.push({
          lat: parseFloat(p.sender_lat), lng: parseFloat(p.sender_lng),
          type: 'pickup',
          label: `P #${p.order_number || p.id}`,
          popup: (
            <div style={{ minWidth: 220, fontFamily: 'Inter, system-ui, sans-serif', fontSize: '0.82rem', lineHeight: 1.5 }}>
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '8px 12px', borderRadius: '8px 8px 0 0',
                background: isPending ? '#fef3c7' : '#dbeafe',
                color: isPending ? '#92400e' : '#1d4ed8', fontWeight: 700, fontSize: '0.85rem',
              }}>
                <span>#{p.order_number || p.id}</span>
                <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                  {isPending ? 'Pending' : 'Scheduled'}
                </span>
              </div>
              <div style={{ padding: '8px 12px' }}>
                {p.sender_name && <div style={{ fontWeight: 600 }}>{p.sender_name}</div>}
                {p.sender_phone && <div style={{ color: '#64748b', fontSize: '0.78rem' }}><bdi dir="ltr">{p.sender_phone}</bdi></div>}
                {p.sender_address && <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: 4 }}>{p.sender_address}</div>}
                {p.pickup_driver_name && (
                  <div style={{ marginTop: 6, color: '#16a34a', fontWeight: 600, fontSize: '0.78rem' }}>
                    🚗 {p.pickup_driver_name}
                  </div>
                )}
              </div>
            </div>
          ),
          id: `pickup-${p.id}`,
        });
      }
    });
    return markers;
  };

  const pickupMapMarkers = view === 'map' && mainTab === 'pickups' ? buildPickupMapMarkers() : [];

  /* ═══════ Dispatch v2 (docs/dispatch-v2-2026-11/SPEC.md, Figma RMbN 122:870): the header, the chips, the tabs row, the
     Map view's three columns (list, the Live map, the panel) ═══════ */
  // The map view's body: the order list, the map and the panel column (Deliveries and At warehouse)
  const inMapBody = view === 'map' && (mainTab === 'deliveries' || mainTab === 'warehouse');

  // Returns N (open return orders) for the tabs row; follows the board and the warehouse switcher
  useEffect(() => {
    let alive = true;
    const p = new URLSearchParams({ kind: 'open' });
    if (whId) p.set('warehouse_id', whId);
    if (city) p.set('city', city);
    api.get(`/orders/list-counts?${p}`).then(r => { if (alive && r?.success) setOpenCounts(r.data || null); }).catch(() => {});
    return () => { alive = false; };
  }, [boardSig, whId, city]);
  // Pickups N before the Pickups tab is opened
  useEffect(() => {
    api.get(`/pickup/stats${cityRef.current ? `?city=${encodeURIComponent(cityRef.current)}` : ''}`).then(r => { if (r?.success && r.data) setPickupStats(r.data); }).catch(() => {});
  }, []);

  // One panel at a time in the map view's column: opening one closes the others
  const openPanelOrder = (o) => { setDriverPanel(null); setMerchantPanel(null); setWhPanel(null); openDrawer(o); };
  const openPanelDriver = (d) => { if (drawer) closeDrawer(); setMerchantPanel(null); setWhPanel(null); setDriverPanel(d.id); };
  const openPanelMerchant = (id) => {
    if (inMapBody) { if (drawer) closeDrawer(); setDriverPanel(null); setWhPanel(null); }
    setMerchantPanel(id);
  };
  const openWarehousePanel = (id) => {
    if (inMapBody) { if (drawer) closeDrawer(); setDriverPanel(null); setMerchantPanel(null); }
    setWhPanel(id);
  };
  // A warehouse pin: the board shows that warehouse and its panel opens (release 1.4b, 1.7b)
  const openWarehousePin = (id) => { pickWarehouse(id); openWarehousePanel(id); };

  /* The header's line: the company's day, open now, closed today */
  const openCount = (board.unassigned?.length || 0) + (board.awaiting_delivery?.length || 0) + (board.active_deliveries?.length || 0);
  let todayDate = '';
  try {
    todayDate = new Intl.DateTimeFormat(i18n.language || 'en', { weekday: 'long', day: 'numeric', month: 'short', timeZone: getDisplayTimeZone() || undefined }).format(new Date());
  } catch {
    todayDate = new Date().toLocaleDateString(i18n.language || 'en', { weekday: 'long', day: 'numeric', month: 'short' });
  }
  const todayLine = t('dispatch.today_line', { date: todayDate, open: openCount, closed: board.completed_today?.length || 0,
    defaultValue: '{{date}} · {{open}} open · {{closed}} done today' });

  /* Quick filters (no number cards): All, Unassigned, In progress always; the rest while above 0 or pressed */
  const openOrders = [...(board.unassigned || []), ...(board.awaiting_delivery || []), ...(board.active_deliveries || [])];
  const waitingN = (board.unassigned?.length || 0) + (board.awaiting_delivery?.length || 0);
  const onTheWayN = board.active_deliveries?.length || 0;
  const unpricedN = openOrders.filter(isUnpriced).length;
  const heldN = (board.unassigned || []).filter(o => o.hold?.waiting).length;
  const toReturnN = board.to_return?.length || 0;
  const lateN = openOrders.filter(o => lateMinutes(o, nowWall) > 0).length;
  const failedN = (board.completed_today || []).filter(o => o.status === 'failed').length;
  const chips = [
    // All = waiting for a driver + on the way (the Open orders card)
    { key: '', label: t('dispatch.filter.all', 'All'), n: waitingN + onTheWayN },
    { key: 'unassigned', label: t('dispatch.stats_unassigned', 'Unassigned'), n: waitingN },
    { key: 'active', label: t('dispatch.stats_active', 'In progress'), n: onTheWayN },
    // Unpriced (release 1.3) and Waiting for your OK (release 1.8d-b2, D133)
    ...(unpricedN || kpiFilter === 'unpriced' ? [{ key: 'unpriced', label: t('dispatch.stats_unpriced', 'Unpriced'), n: unpricedN, tone: unpricedN ? 'attn' : '',
      title: t('dispatch.stats_unpriced_hint', 'Open orders with no delivery fee: no pricing rule or area price matched. Open one and set the fee.') }] : []),
    ...(heldN || kpiFilter === 'held' ? [{ key: 'held', label: t('merchantCredit.stats_waiting', 'Waiting for your OK'), n: heldN, tone: heldN ? 'attn' : '',
      title: t('merchantCredit.stats_waiting_hint', 'Orders merchants sent that take them over their credit limit. Open one to OK it or cancel it.') }] : []),
    // To return (release 1.8d-c, D138 to D140): failed orders going back to merchants; opens the List view's failed orders
    ...(toReturnN ? [{ key: 'to_return', label: t('deliveryTries.stats_to_return', 'To return'), n: toReturnN, tone: 'attn',
      title: t('deliveryTries.stats_to_return_hint', { status: t('orderDetail.status.returned', 'Returned'), defaultValue: 'Failed orders that used their tries or were kept too long. Give them to a driver to take back, then mark them {{status}}.' }),
      onClick: () => navigate('/dispatch?view=list&status=failed') }] : []),
    // Late and Failed today (Dispatch v2, Figma 01)
    ...(lateN || kpiFilter === 'late' ? [{ key: 'late', label: t('dispatch.v2.late_word', 'Late'), n: lateN, tone: lateN ? 'late' : '',
      title: t('dispatch.v2.late_hint', 'Open orders past their due time') }] : []),
    ...(failedN || kpiFilter === 'failed' ? [{ key: 'failed', label: t('dispatch.v2.failed_today', 'Failed today'), n: failedN, tone: failedN ? 'fail' : '',
      title: t('dispatch.v2.failed_hint', 'Orders that failed today. Open one to try again or send it back.') }] : []),
  ];
  // A chip filters the live board: from the List view it opens the map, from Pickups or Returns the deliveries
  const BOARD_STATUSES = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted', 'picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'];
  const pickChip = (k) => {
    setKpiFilter(k);
    if (view === 'list') {
      setView('map');
      // A closed status from the List view (Failed, Delivered) would empty the live board
      if (filterStatus && !BOARD_STATUSES.includes(filterStatus)) setFilterStatus('');
    }
    if (mainTab === 'pickups' || mainTab === 'returns') setMainTab('deliveries');
  };

  /* The hub line (was the full width hub bar): in the At warehouse tab, the List view's At warehouse tab and the list */
  const hubs = warehouses.list.filter(w => w.is_hub !== false);
  const chosenWh = whId ? warehouses.list.find(w => String(w.id) === String(whId)) : null;
  const hubNow = chosenWh ? (chosenWh.now_count || 0) : hubs.reduce((a, w) => a + (w.now_count || 0), 0);
  const atWarehouseN = warehouses.list.reduce((a, w) => a + (w.now_count || 0), 0);
  const hubLine = hubs.length > 0 ? (
    <div className="dv-hubline" role="region" aria-label={t('hub.bar_label', 'Warehouses')}>
      <span className="dv-hubline-text">
        <Building width={16} height={16} aria-hidden="true" />
        <b>{chosenWh ? t('hub.in_now', { name: chosenWh.name, defaultValue: 'In {{name}} now' }) : t('hub.in_all_now', 'In your warehouses now')} · {hubNow.toLocaleString('en-US')}</b>
      </span>
      {chosenWh && <button type="button" className="dv-link" onClick={() => openWarehousePanel(chosenWh.id)}>{t('hub.open', { name: chosenWh.name, defaultValue: 'Open {{name}}' })}</button>}
      <button type="button" className="dv-btn dv-btn-sm" onClick={() => setReceiveOpen(true)}>
        <ScanBarcode width={15} height={15} aria-hidden="true" /><span>{t('hub.scan', 'Scan to receive here')}</span>
      </button>
    </div>
  ) : null;

  /* Tabs row: Deliveries · Pickups · Returns · At warehouse, and the filters on the other side */
  const mainTabs = [
    { key: 'deliveries', label: t('dispatch.tab_deliveries', 'Deliveries'), n: openCount },
    { key: 'pickups', label: t('dispatch.tab_pickups', 'Pickups'), n: pickupStats.total_awaiting || 0 },
    { key: 'returns', label: t('dispatch.tabs.returns', 'Returns'), n: openCounts ? (openCounts.returns || 0) : null },
    ...(warehouses.list.length > 0 ? [{ key: 'warehouse', label: t('dispatch.tabs.at_warehouse', 'At warehouse'), n: atWarehouseN, badge: atWarehouseN > 0 }] : []),
    ...(chatInfo && (chatInfo.on || chatInfo.counts?.all > 0) ? [{ key: 'chats', label: t('dispatch.tabs.chats', 'Chats'), n: chatInfo.counts?.needs_reply || 0, badge: (chatInfo.counts?.needs_reply || 0) > 0 }] : []),
  ];
  const orderFiltersOn = mainTab === 'deliveries' || mainTab === 'warehouse';
  const allWord = t('dispatch.filter.all', 'All');
  const merchantName = !filterClient ? allWord
    : filterClientObj ? (filterClientObj.company_name || filterClientObj.full_name || allWord)
      : (openOrders.find(o => String(o.client_id) === String(filterClient))?.client_name || t('dispatch.v2.one_merchant', 'One merchant'));
  const driverName = !filterDriver ? allWord : (driverPool.find(d => String(d.id) === String(filterDriver))?.full_name || t('dispatch.v2.one_driver', 'One driver'));
  const dateWord = { today: t('dispatch.filter.today', 'Today'), week: t('dispatch.filter.this_week', 'This Week'), custom: t('dispatch.filter.custom_range', 'Custom Range') }[filterDate] || allWord;
  const moreCount = [filterStatus, filterPayment, sortBy].filter(Boolean).length;
  const tabsEnd = mainTab === 'returns' || mainTab === 'chats' ? null : (
    <>
      {(view === 'board' || mainTab === 'pickups') && (
        <SearchBox compact value={searchQuery} onChange={setSearchQuery} onEnter={handlePackageScan}
          placeholder={t('dispatch.v2.search', 'Order number, barcode, phone or name')} />
      )}
      {orderFiltersOn && (
        <FilterMenu label={t('dispatch.filter.zone', 'Zone')} value={zoneFilterText(t, allZones, filterZones)} active={filterZones.length > 0} width={340}
          icon={<MapPin width={14} height={14} aria-hidden="true" />}>
          {(close) => (
            <ZonePicker zones={allZones} loading={zonesLoading} value={filterZones} onChange={setFilterZones} counts={zoneCounts} onDone={close} live />
          )}
        </FilterMenu>
      )}
      {mainTab !== 'returns' && (
        <FilterMenu label={t('orders.sheet.merchant', 'Merchant')} value={merchantName} active={!!filterClient} width={320} icon={<Building width={14} height={14} aria-hidden="true" />}>
          {(close) => (
            <div className="dv-pop-pad">
              <ClientSearchSelect value={filterClient} selected={filterClientObj} size="sm" autoFocus
                onChange={(id, c) => { setFilterClientObj(c || null); setLinkFilter({ client_id: id }); if (id) openPanelMerchant(String(id)); close(); }}
                emptyLabel={t('dispatch.list.any_merchant', 'Any merchant')} ariaLabel={t('orders.sheet.merchant', 'Merchant')} />
            </div>
          )}
        </FilterMenu>
      )}
      {orderFiltersOn && (
        <FilterMenu label={t('dispatch.list.driver', 'Driver')} value={driverName} active={!!filterDriver} icon={<User width={14} height={14} aria-hidden="true" />}>
          {(close) => (
            // Search by name, phone or plate (Nov 17 2026, owner: "i want to search by driver")
            <PickList close={close} value={filterDriver} onPick={(v) => setLinkFilter({ driver_id: v })} emptyText={t('dispatch.v2.no_drivers', 'No drivers yet. Add them in Drivers.')}
              search={t('dispatch.search_drivers', 'Search drivers...')} noMatchText={t('dispatch.no_drivers_match', 'No drivers match')}
              options={[{ value: '', label: t('dispatch.list.any_driver', 'Any driver') },
                ...driverPool.map(d => ({ value: String(d.id), label: d.full_name, sub: d._av?.label, keys: [d.phone, d.vehicle_plate].filter(Boolean).join(' ') }))]} />
          )}
        </FilterMenu>
      )}
      {orderFiltersOn && (
        <FilterMenu label={t('dispatch.filter.date', 'Date')} value={dateWord} active={!!filterDate} icon={<Calendar width={14} height={14} aria-hidden="true" />}>
          {(close) => (
            <>
              <PickList value={filterDate}
                onPick={(v) => { setFilterDate(v); if (v !== 'custom') { setFilterDateFrom(''); setFilterDateTo(''); close(); } }}
                options={[{ value: '', label: allWord }, { value: 'today', label: t('dispatch.filter.today', 'Today') },
                  { value: 'week', label: t('dispatch.filter.this_week', 'This Week') }, { value: 'custom', label: t('dispatch.filter.custom_range', 'Custom Range') }]} />
              {filterDate === 'custom' && (
                <div className="dv-pop-form">
                  <label><span>{t('dispatch.filter.from', 'From')}</span><input type="date" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} /></label>
                  <label><span>{t('dispatch.filter.to', 'To')}</span><input type="date" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} /></label>
                </div>
              )}
            </>
          )}
        </FilterMenu>
      )}
      {orderFiltersOn && (
        <FilterMenu label={t('dispatch.filters', 'Filters')} value={moreCount ? String(moreCount) : ''} active={moreCount > 0} width={280}
          open={showFilters} onOpenChange={setShowFilters} icon={<FilterIcon width={14} height={14} aria-hidden="true" />}>
          {() => (
            <div className="dv-pop-form">
              <label><span>{t('dispatch.filter.status', 'Status')}</span>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
                  <option value="">{allWord}</option>
                  {BOARD_STATUSES.map(st => (
                    <option key={st} value={st}>{t(`dispatch.status.${st}`, st)}</option>
                  ))}
                </select>
              </label>
              <label><span>{t('dispatch.filter.payment', 'Payment')}</span>
                <select value={filterPayment} onChange={e => setFilterPayment(e.target.value)}>
                  <option value="">{allWord}</option>
                  <option value="cod">{t('dispatch.payment.cod', 'COD')}</option>
                  <option value="prepaid">{t('dispatch.payment.prepaid', 'Prepaid')}</option>
                  <option value="credit">{t('dispatch.payment.credit', 'Credit')}</option>
                  <option value="wallet">{t('dispatch.payment.wallet', 'Wallet')}</option>
                  <option value="card">{t('dispatch.payment.card', 'Credit card')}</option>
                  <option value="payment_link">{t('dispatch.payment.payment_link', 'Payment link')}</option>
                  <option value="bank_transfer">{t('dispatch.payment.bank_transfer', 'Bank transfer')}</option>
                </select>
              </label>
              <label><span>{t('dispatch.filter.sort_by', 'Sort By')}</span>
                <select value={sortBy} onChange={e => setSortBy(e.target.value)}>
                  <option value="">{t('dispatch.filter.default', 'Default')}</option>
                  <option value="date">{t('dispatch.filter.sort.date', 'Created Date')}</option>
                  <option value="cod">{t('dispatch.filter.sort.cod', 'COD Amount')}</option>
                  <option value="zone">{t('dispatch.filter.sort.zone', 'Zone')}</option>
                  <option value="status">{t('dispatch.filter.sort.status', 'Status')}</option>
                  <option value="recipient">{t('dispatch.filter.sort.recipient', 'Recipient')}</option>
                </select>
              </label>
              {sortBy && (
                <label><span>{t('dispatch.filter.direction', 'Direction')}</span>
                  <select value={sortDir} onChange={e => setSortDir(e.target.value)}>
                    <option value="asc">{t('dispatch.filter.sort.asc', 'Ascending')}</option>
                    <option value="desc">{t('dispatch.filter.sort.desc', 'Descending')}</option>
                  </select>
                </label>
              )}
            </div>
          )}
        </FilterMenu>
      )}
      {hasActiveFilters && (
        <button type="button" className="dv-link dv-clear" onClick={clearAllFilters}>
          <Xmark width={13} height={13} aria-hidden="true" />{t('dispatch.filter.clear_all', 'Clear All')}
        </button>
      )}
    </>
  );

  /* The setup checklist for a new company (Figma 09): a column beside the map; above the board and the list */
  const showSetup = isAdminUser && !!setupStatus && !setupHidden && !isSetupComplete(setupStatus);
  const hideSetup = () => { setChecklistDismissed(tenant?.id, true); setSetupHidden(true); };

  /* The panels: in the map view's column (one at a time), elsewhere over the page as before */
  const driverPanelEl = driverPanel ? (
    <DriverPanel driverId={driverPanel} onClose={() => setDriverPanel(null)} onChanged={fetchBoard}
      onOpenOrder={(id) => { setDriverPanel(null); openDrawer({ id }); }}
      onRunSheet={(id) => { setDriverPanel(null); setRunSheet({ driverId: id, kind: 'delivery' }); }} />
  ) : null;
  const merchantPanelEl = merchantPanel ? (
    <MerchantPanel clientId={merchantPanel} reloadKey={boardSig} onClose={() => setMerchantPanel(null)} onChanged={fetchBoard}
      onOpenOrder={(id) => { setMerchantPanel(null); openDrawer({ id }); }}
      onNewOrder={(id) => { setMerchantPanel(null); setNewOrderClient(String(id)); setNewOrder('one'); }}
      onPickups={(id) => {
        setMerchantPanel(null);
        if (String(filterClient) !== String(id)) setLinkFilter({ client_id: id });
        if (view === 'list') setView('board');
        setMainTab('pickups');
      }} />
  ) : null;
  const whPanelEl = whPanel ? (
    <WarehousePanel warehouseId={whPanel} reloadKey={boardSig} onClose={() => setWhPanel(null)}
      onScan={() => setReceiveOpen(true)}
      onSendOut={() => {
        const id = whPanel;
        setWhPanel(null);
        pickWarehouse(id);
        setView('list');
        setDispatchParams(prev => { const n = new URLSearchParams(prev); n.set('view', 'list'); n.set('tab', 'at_warehouse'); n.set('wh', String(id)); n.delete('page'); return n; }, { replace: true });
      }}
      onOpenDriver={(id) => { setWhPanel(null); setDriverPanel(id); }} />
  ) : null;
  const dockEl = !inMapBody ? null
    : drawer ? (
      <div className="dv-dock-order" role="region" aria-label={drawer.order_number || `#${drawer.id}`}>
        <OrderDetail key={drawer.id} orderId={drawer.id} embedded onClose={closeDrawer} onChanged={fetchBoard} initialTab={drawer.tab || null} />
      </div>
    ) : driverPanelEl || merchantPanelEl || whPanelEl;

  const moreItems = [
    { key: 'runsheet', icon: <Notes width={15} height={15} aria-hidden="true" />, label: t('runSheet.button', 'Run sheet'),
      onClick: () => setRunSheet({ driverId: null, kind: mainTab === 'pickups' ? 'pickup' : 'delivery' }) },
    view !== 'list' ? { key: 'export', icon: <Download width={15} height={15} aria-hidden="true" />, label: t('dispatch.more_export_board', 'Export the board (CSV)'), onClick: handleExportCSV } : null,
    view !== 'list' ? { key: 'print', icon: <Printer width={15} height={15} aria-hidden="true" />, label: t('dispatch.print', 'Print Report'), onClick: handlePrint } : null,
    { key: 'room', icon: <MapIcon width={15} height={15} aria-hidden="true" />, label: t('dispatch.more_control_room', 'Full screen map (control room)'), onClick: () => navigate('/live-map') },
  ].filter(Boolean);

  return (
    <div className={`page-container dsp-page dv-page${view === 'map' ? ' is-map' : ''}`}>
      {/* ── Header (Dispatch v2): the title and today's line; the warehouse switcher, Map | Board | List, Scan, More,
           Import, New order. R still refreshes, M switches Map and Board, F opens the filters. ── */}
      <DispatchHeader
        title={t('shell.nav.dispatch', 'Dispatch')} line={todayLine} live={inMapBody && mapLive}
        view={view} onView={setView}
        showSwitcher={showSwitcher} warehouses={warehouses.list} whId={whId} limited={warehouses.limited} onWarehouse={pickWarehouse}
        city={city} onCity={pickCity}
        onScan={(mode) => setShowScanner(mode)} onReceive={hubs.length ? () => setReceiveOpen(true) : null}
        more={moreItems}
        onImport={() => { setUploadTab('orders'); setUploadOpen(true); }}
        onNewOrder={() => setNewOrder('one')}
      />

      {/* ── Quick filters (docs/pulse-2026-11, Dispatch v2): chips, never number cards ── */}
      <QuickFilters chips={chips} value={kpiFilter} onPick={pickChip} label={t('dispatch.quick_filters', 'Quick filters')} />

      {/* Refresh failed: the last loaded board stays on screen */}
      {boardLoaded && boardRefreshFailed && view !== 'list' && (
        <div className="dsp-refresh-warn" role="status">
          <WarningTriangle width={15} height={15} />
          <span>{t('dispatch.v2.refresh_failed', 'The board did not refresh. You see the last loaded orders.')}</span>
          <button type="button" onClick={fetchBoard} disabled={loading}>{t('common.retry', 'Retry')}</button>
        </div>
      )}

      {/* The merchant bar (release 1.7d, Figma 01h): while Dispatch shows one merchant, with their panel */}
      {filterClient && (
        <MerchantBar clientId={filterClient} reloadKey={boardSig} onOpen={() => openPanelMerchant(filterClient)}
          onClear={() => { setFilterClientObj(null); setLinkFilter({ client_id: '' }); }} />
      )}

      {showSetup && !inMapBody && (
        <div style={{ marginBottom: 16 }}>
          <SetupChecklist status={setupStatus} onDismiss={hideSetup} />
        </div>
      )}

      {view === 'list' ? (
        <>
          {dispatchParams.get('tab') === 'at_warehouse' && hubLine}
          <DispatchList onOpen={openDrawer} onAssign={(o) => openAssignPicker(o)} selectedIds={selectedOrders} setSelectedIds={setSelectedOrders}
            drivers={driverPool} showToast={showToast} isAdmin={user?.role === 'admin'} reloadKey={boardSig} warehouseId={whId} city={city} />
        </>
      ) : (<>

      {/* ── Tabs row: Deliveries · Pickups · Returns · At warehouse, and the filters (Zone, Merchant, Driver, Date) ── */}
      <TabsRow tabs={mainTabs} value={mainTab} onTab={setMainTab} label={t('dispatch.v2.tabs_label', 'What to show')}>
        {tabsEnd}
      </TabsRow>

      {mainTab === 'chats' ? (
        <DispatchChats onCounts={(counts) => setChatInfo((c) => ({ ...(c || {}), counts }))}
          onOpenOrder={(o) => openPanelOrder({ id: o.id, order_number: o.order_number, tab: 'chat' })} />
      ) : mainTab === 'returns' ? (
        <div className="dsp-returns-tab dv-returns">
          <Returns embedded />
        </div>
      ) : (<>

      {/* ═══════════════ DELIVERIES and AT WAREHOUSE ═══════════════ */}
      {(mainTab === 'deliveries' || mainTab === 'warehouse') && (<>
      {error && (
        <div className="alert-error" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <WarningTriangle width={16} height={16} /> {error}
          </span>
          <button onClick={() => setError('')} title={t('common.close')} aria-label={t('common.close')} style={{
            background: 'none', border: 'none', cursor: 'pointer', color: 'inherit',
            padding: '2px 6px', borderRadius: 4, opacity: 0.7,
          }}>
            <Xmark width={14} height={14} />
          </button>
        </div>
      )}

      {/* ── Selected orders: the same bar as Orders (assign, pickup driver, status, labels, run sheet, WhatsApp) ── */}
      <BulkOrderBar selectedIds={selectedOrders} setSelectedIds={setSelectedOrders}
        orders={[...(board.unassigned || []), ...(board.awaiting_delivery || []), ...(board.active_deliveries || [])]}
        drivers={driverPool} onChanged={() => { fetchBoard(); fetchPickups(); }} showToast={showToast} isAdmin={user?.role === 'admin'} />

      {/* How to assign on the board: a tip that can be dismissed (drag and drop, or Assign on the card) */}
      {view === 'board' && boardLoaded && !dragHintDismissed && (board.unassigned?.length || 0) > 0 && (
        <div className="dsp-hint" role="note">
          <Drag width={16} height={16} />
          <span>
            <strong>{t('dispatch.drag_hint', 'Drag an order onto a driver to assign it')}</strong>
            {'. '}{t('dispatch.v2.drag_hint_alt', 'Or click Assign on the order to pick a driver from a list.')}
          </span>
          <button type="button" className="dsp-icon-btn" onClick={dismissDragHint}
            title={t('dispatch.drag_hint_dismiss', 'Dismiss tip')} aria-label={t('dispatch.drag_hint_dismiss', 'Dismiss tip')}>
            <Xmark width={14} height={14} />
          </button>
        </div>
      )}

      {view === 'board' && mainTab === 'warehouse' && hubLine}

      {view === 'map' ? (
        /* ═══════ MAP VIEW (Dispatch v2): the order list, the Live map, the panel ═══════ */
        <DispatchMapView
          tenant={tenant} canAssign canPlaces={canPlaces} cur={cur}
          waiting={filteredUnassigned} moving={filteredActive} done={board.completed_today || []} failedToday={failedToday} kpi={kpiFilter}
          listTab={mapSidebarTab} onListTab={setMapSidebarTab}
          drivers={driverPool} warehouses={warehouses.list} whId={whId} onWarehousePin={openWarehousePin}
          selectedIds={selectedOrders} setSelectedIds={setSelectedOrders} onToggle={toggleOrder} onToggleAll={toggleAll}
          openOrderId={drawer?.id ?? null} onOpenOrder={openPanelOrder} onAssign={(o) => openAssignPicker(o)} assigningId={assigning}
          driverId={driverPanel} onOpenDriver={openPanelDriver} onCloseDriver={() => setDriverPanel(null)}
          search={searchQuery} onSearch={setSearchQuery} onSearchEnter={handlePackageScan}
          onAutoAssignAll={handleAutoAssignAll} autoAllBusy={autoAssignAll} autoAllCount={(board.unassigned || []).filter(autoAssignable).length}
          onRefresh={fetchBoard} onLive={setMapLive} boardLoaded={boardLoaded}
          hubLine={mainTab === 'warehouse' ? hubLine : null}
          dock={dockEl}
          side={showSetup ? <SetupChecklist status={setupStatus} onDismiss={hideSetup} /> : null}
          area={area} setArea={setArea}
        />
      ) : loading && !boardLoaded ? (
        /* Skeleton only before the first load: refreshes keep the current board on screen */
        <div className="loading-rows">
          {[1,2,3].map(i => <div key={i} className="skeleton-card" />)}
        </div>
      ) : kpiFilter === 'failed' ? (
        /* Failed today on the board: today's failed orders, each opens its panel */
        <FailedList orders={failedToday} openId={drawer?.id} onOpen={(o) => openPanelOrder(o)} />
      ) : (
        /* ═══════ BOARD VIEW ═══════ */
        <div className="dispatch-board">
          {/* Unassigned */}
          <div className="dispatch-col">
            <div className="dispatch-col-header">
              <div className="col-dot" style={{ background: '#f59e0b' }} />
              <h3>{t('dispatch.col.unassigned')}</h3>
              <span className="col-count amber">{filteredUnassigned.length}</span>
              {filteredUnassigned.length > 0 && (
                <>
                <label className="dsp-select-all" style={{ marginInlineStart: 'auto' }} title={`${t('dispatch.select_all', 'Select All')} · ${t('dispatch.col.unassigned')}`}>
                  <input type="checkbox" checked={allSelected(filteredUnassigned)} onChange={() => toggleAll(filteredUnassigned)} aria-label={`${t('dispatch.select_all', 'Select All')} · ${t('dispatch.col.unassigned')}`} />
                  {t('dispatch.select_all', 'Select All')}
                </label>
                <button
                  disabled={autoAssignAll}
                  onClick={handleAutoAssignAll}
                  title="Auto-assign all unassigned orders (Shift+A)"
                  style={{
                    marginInlineStart: 'auto', padding: '5px 12px', borderRadius: 8, border: 'none',
                    background: autoAssignAll ? '#e0e7ff' : 'linear-gradient(135deg, #6366f1, #4f46e5)',
                    color: autoAssignAll ? '#6366f1' : '#fff',
                    fontWeight: 700, fontSize: 11, cursor: autoAssignAll ? 'wait' : 'pointer',
                    display: 'flex', alignItems: 'center', gap: 5, transition: 'all .2s',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <DeliveryTruck width={13} height={13} />
                  {autoAssignAll
                    ? t('dispatch.auto_assign_all_running', { count: filteredUnassigned.length })
                    : t('dispatch.auto_assign_all')}
                </button>
                <button
                  onClick={() => setShowAutoAssignConfig(v => !v)}
                  title={t('dispatch.auto_assign_config', 'Auto-assign settings')}
                  aria-label={t('dispatch.auto_assign_config', 'Auto-assign settings')}
                  style={{
                    padding: '5px 8px', borderRadius: 8,
                    border: showAutoAssignConfig ? '1.5px solid #6366f1' : '1.5px solid #cbd5e1',
                    background: showAutoAssignConfig ? '#eef2ff' : '#fff',
                    color: showAutoAssignConfig ? '#4f46e5' : '#475569',
                    cursor: 'pointer', display: 'flex', alignItems: 'center',
                    transition: 'all .2s',
                  }}
                >
                  <Settings width={13} height={13} />
                </button>
                </>
              )}
            </div>
            {/* Auto-assign config panel */}
            {showAutoAssignConfig && (
              <div style={{
                margin: '0 10px 8px', padding: '12px 14px', borderRadius: 10,
                background: '#f8fafc', border: '1px solid #e2e8f0',
                fontSize: 12, color: '#1e293b',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, fontWeight: 700, fontSize: 12 }}>
                  <Settings width={14} height={14} />
                  {t('dispatch.auto_assign_config', 'Auto-assign settings')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontWeight: 600, color: '#475569', fontSize: 11 }}>
                      {t('dispatch.cfg.max_orders_per_driver', 'Max orders per driver')}
                    </span>
                    <input
                      type="number" min={1} max={50}
                      value={autoAssignCfg.max_orders_per_driver}
                      onChange={e => setAutoAssignCfg(c => ({ ...c, max_orders_per_driver: e.target.value }))}
                      style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontWeight: 600, color: '#475569', fontSize: 11 }}>
                      {t('dispatch.cfg.min_driver_rating', 'Min driver rating (0 = off)')}
                    </span>
                    <input
                      type="number" min={0} max={5} step={0.1}
                      value={autoAssignCfg.min_driver_rating}
                      onChange={e => setAutoAssignCfg(c => ({ ...c, min_driver_rating: e.target.value }))}
                      style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontWeight: 600, color: '#475569', fontSize: 11 }}>
                      {t('dispatch.cfg.max_assign_distance_km', 'Max distance to pickup (km, 0 = unlimited)')}
                    </span>
                    <input
                      type="number" min={0} max={500} step={0.5}
                      value={autoAssignCfg.max_assign_distance_km}
                      onChange={e => setAutoAssignCfg(c => ({ ...c, max_assign_distance_km: e.target.value }))}
                      style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                    <input
                      type="checkbox"
                      checked={!!autoAssignCfg.enforce_vehicle_capacity}
                      onChange={e => setAutoAssignCfg(c => ({ ...c, enforce_vehicle_capacity: e.target.checked }))}
                      style={{ width: 16, height: 16 }}
                    />
                    <span style={{ fontWeight: 600, color: '#475569', fontSize: 11 }}>
                      {t('dispatch.cfg.enforce_vehicle_capacity', 'Enforce vehicle capacity by weight')}
                    </span>
                  </label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                  <button
                    disabled={autoAssignCfgSaving || !autoAssignCfgLoaded}
                    onClick={saveAutoAssignConfig}
                    style={{
                      padding: '6px 14px', borderRadius: 8, border: 'none',
                      background: 'linear-gradient(135deg, #6366f1, #4f46e5)', color: '#fff',
                      fontWeight: 700, fontSize: 11, cursor: autoAssignCfgSaving ? 'wait' : 'pointer',
                    }}
                  >
                    {autoAssignCfgSaving ? t('common.saving', 'Saving…') : t('common.save', 'Save')}
                  </button>
                  {autoAssignCfgSaved && (
                    <span style={{ color: '#16a34a', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Check width={12} height={12} /> {t('common.saved', 'Saved')}
                    </span>
                  )}
                  <button
                    onClick={() => setShowAutoAssignConfig(false)}
                    style={{
                      marginInlineStart: 'auto', padding: '6px 10px', borderRadius: 8,
                      border: '1px solid #cbd5e1', background: '#fff', color: '#475569',
                      fontWeight: 600, fontSize: 11, cursor: 'pointer',
                    }}
                  >
                    {t('common.close', 'Close')}
                  </button>
                </div>
                <div style={{ marginTop: 8, fontSize: 10, color: '#64748b', lineHeight: 1.4 }}>
                  {t('dispatch.cfg.hint', 'These limits apply to both single auto-assign and batch auto-assign-all.')}
                </div>
                {autoAssignCfgLoaded && (
                  <div style={{ marginTop: 8, display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 11, lineHeight: 1.45, color: '#334155' }}>
                    <span style={{ width: 8, height: 8, marginTop: 4, borderRadius: '50%', flexShrink: 0, background: autoAssignCfg.auto_assign_enabled ? '#16a34a' : '#94a3b8' }} aria-hidden="true" />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      {autoAssignCfg.auto_assign_enabled
                        ? t('dispatch.cfg.automatic_on', 'Automatic assignment is on: new orders get a driver every minute.')
                        : t('dispatch.cfg.automatic_off', 'Automatic assignment is off.')}{' '}
                      <button type="button" onClick={() => navigate('/settings?tab=automation')}
                        style={{ border: 'none', background: 'none', padding: 0, color: '#4f46e5', fontWeight: 700, fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}>
                        {t('dispatch.cfg.automatic_change', 'Change in Settings')}
                      </button>
                    </span>
                  </div>
                )}
              </div>
            )}
            {/* Auto-assign-all result banner */}
            {autoAssignResult && autoAssignResult.orderId === 'all' && (
              <div style={{
                margin: '0 10px 8px', padding: '8px 12px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                background: autoAssignResult.success ? '#dcfce7' : '#fef2f2',
                color: autoAssignResult.success ? '#166534' : '#991b1b',
                border: `1px solid ${autoAssignResult.success ? '#bbf7d0' : '#fecaca'}`,
                display: 'flex', flexDirection: 'column', gap: 6,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {autoAssignResult.success ? <Check width={14} height={14} /> : <WarningTriangle width={14} height={14} />}
                  {autoAssignResult.message}
                </div>
                {Array.isArray(autoAssignResult.skipped) && autoAssignResult.skipped.length > 0 && (
                  <details style={{ fontSize: 11, fontWeight: 500 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      {t('dispatch.auto_assign_skipped_details', 'View skipped orders')}
                    </summary>
                    <ul style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
                      {autoAssignResult.skipped.slice(0, 20).map(s => (
                        <li key={s.order_id}>
                          {s.order_number} — {t(`dispatch.skip_reason.${s.reason}`, s.reason)}
                        </li>
                      ))}
                      {autoAssignResult.skipped.length > 20 && (
                        <li>… +{autoAssignResult.skipped.length - 20} more</li>
                      )}
                    </ul>
                  </details>
                )}
              </div>
            )}
            {filteredUnassigned.length === 0
              ? <div className="empty-col">{searchQuery ? t('dispatch.no_results') : t("dispatch.no_pending")}</div>
              : <>
                  {filteredUnassigned.slice(0, visibleUnassigned).map(o => <StableOrderCard key={o.id} order={o} showUnassign={false} />)}
                  {filteredUnassigned.length > visibleUnassigned && (
                    <button onClick={() => setVisibleUnassigned(v => v + PAGE_SIZE)} style={{
                      display:'flex', alignItems:'center', justifyContent:'center', gap:6,
                      width:'calc(100% - 20px)', margin:'8px 10px 12px', padding:'8px 0', borderRadius:8,
                      border:'1.5px dashed #cbd5e1', background:'#fff', color:'#475569',
                      fontWeight:700, fontSize:12, cursor:'pointer', transition:'all .2s',
                    }}>
                      <NavArrowDown width={14} height={14} />
                      {t('dispatch.show_more', 'Show More')} ({visibleUnassigned}/{filteredUnassigned.length})
                    </button>
                  )}
                </>
            }
          </div>

          {/* In Progress */}
          <div className="dispatch-col">
            <div className="dispatch-col-header">
              <div className="col-dot" style={{ background: '#3b82f6' }} />
              <h3>{t('dispatch.col.in_progress')}</h3>
              <span className="col-count blue">{filteredActive.length}</span>
              {filteredActive.length > 0 && (
                <label className="dsp-select-all" style={{ marginInlineStart: 'auto' }} title={`${t('dispatch.select_all', 'Select All')} · ${t('dispatch.col.in_progress')}`}>
                  <input type="checkbox" checked={allSelected(filteredActive)} onChange={() => toggleAll(filteredActive)} aria-label={`${t('dispatch.select_all', 'Select All')} · ${t('dispatch.col.in_progress')}`} />
                  {t('dispatch.select_all', 'Select All')}
                </label>
              )}
            </div>
            {filteredActive.length === 0
              ? <div className="empty-col">{searchQuery ? t('dispatch.no_results') : t('dispatch.no_active')}</div>
              : <>
                  {filteredActive.slice(0, visibleActive).map(o => <StableOrderCard key={o.id} order={o} showUnassign={true} />)}
                  {filteredActive.length > visibleActive && (
                    <button onClick={() => setVisibleActive(v => v + PAGE_SIZE)} style={{
                      display:'flex', alignItems:'center', justifyContent:'center', gap:6,
                      width:'calc(100% - 20px)', margin:'8px 10px 12px', padding:'8px 0', borderRadius:8,
                      border:'1.5px dashed #cbd5e1', background:'#fff', color:'#475569',
                      fontWeight:700, fontSize:12, cursor:'pointer', transition:'all .2s',
                    }}>
                      <NavArrowDown width={14} height={14} />
                      {t('dispatch.show_more', 'Show More')} ({visibleActive}/{filteredActive.length})
                    </button>
                  )}
                </>
            }
          </div>

          {/* Drivers — every active driver; the ones who can't take orders stay visible (greyed) with the reason */}
          <div className={`dispatch-col${draggingOrder ? ' dsp-drop-col' : ''}`}>
            <div className="dispatch-col-header">
              <div className="col-dot" style={{ background: '#22c55e' }} />
              <h3>{t('dispatch.drivers_col', 'Drivers')}</h3>
              <span className="col-count green"
                title={t('dispatch.drivers_col_count_hint', { ready: assignableDrivers.length, total: driverPool.length, defaultValue: '{{ready}} of {{total}} drivers can take orders now' })}>
                {assignableDrivers.length}/{driverPool.length}
              </span>
            </div>
            {draggingOrder && (
              <div className="dsp-drop-banner" role="status">
                <Drag width={13} height={13} /> {t('dispatch.drop_here_hint', 'Drop the order on a highlighted driver')}
              </div>
            )}
            <div style={{ padding:'0 8px 8px' }}>
              <div style={{ position:'relative' }}>
                <Search width={14} height={14} style={{ position:'absolute', insetInlineStart:10, top:'50%', transform:'translateY(-50%)', color:'#94a3b8', pointerEvents:'none' }} />
                <input
                  type="text"
                  value={driverSearch}
                  onChange={e => setDriverSearch(e.target.value)}
                  placeholder={t('dispatch.search_drivers', 'Search drivers...')}
                  aria-label={t('dispatch.search_drivers', 'Search drivers...')}
                  style={{ width:'100%', padding:'7px 10px', paddingInlineStart:30, borderRadius:8, border:'1px solid #e2e8f0', fontSize:12, outline:'none', background:'#f8fafc', transition:'border-color .2s' }}
                  onFocus={e => e.target.style.borderColor = '#244066'}
                  onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                />
                {driverSearch && (
                  <button onClick={() => setDriverSearch('')} title={t('common.clear', 'Clear')} aria-label={t('common.clear', 'Clear')} style={{ position:'absolute', insetInlineEnd:8, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', cursor:'pointer', padding:0, color:'#94a3b8', display:'flex' }}>
                    <Xmark width={14} height={14} />
                  </button>
                )}
              </div>
            </div>
            {(() => {
              const q = driverSearch.trim().toLowerCase();
              const filteredDrivers = q
                ? driverPool.filter(d => (d.full_name || '').toLowerCase().includes(q)
                    || (d.vehicle_type || '').toLowerCase().includes(q)
                    || (d.vehicle_plate || '').toLowerCase().includes(q)
                    || (d.zone_name || '').toLowerCase().includes(q)
                    || (d.phone || '').includes(q))
                : driverPool;
              if (filteredDrivers.length === 0) {
                return <div className="empty-col">{driverSearch ? t('dispatch.no_drivers_match', 'No drivers match') : t('dispatch.no_drivers_yet', 'No active drivers yet — add drivers in Drivers.')}</div>;
              }
              const showNoLocNote = filteredDrivers.some(d => d._av.state === 'no_location');
              return (
                <>
                  {filteredDrivers.map(driver => {
                    const av = driver._av;
                    const droppable = !!draggingOrder && av.assignable;
                    return (
                      <div
                        key={driver.id}
                        className={`driver-card${av.assignable ? '' : ' dsp-driver-blocked'}${droppable && dragOverDriver === driver.id ? ' drag-over' : ''}${droppable ? ' drop-ready' : ''}`}
                        title={av.assignable ? undefined : av.reason}
                        onDragOver={droppable ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } : undefined}
                        onDragEnter={droppable ? () => setDragOverDriver(driver.id) : undefined}
                        onDragLeave={droppable ? (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOverDriver(null); } : undefined}
                        onDrop={droppable ? (e) => { e.preventDefault(); const oid = parseInt(e.dataTransfer.getData('text/plain'), 10); if (oid) handleDragAssign(oid, driver.id); } : undefined}
                      >
                        <div className="driver-avatar" style={av.assignable ? undefined : { background: '#cbd5e1' }}>{driver.full_name?.charAt(0)}</div>
                        <div className="driver-info">
                          <div className="driver-name">{driver.full_name}</div>
                          <div className="driver-meta">{driver.vehicle_type} &bull; {driver.vehicle_plate}</div>
                          {av.state !== 'available' && (
                            <div className="dsp-driver-reason" style={{ color: av.color }}>{av.reason}</div>
                          )}
                          {droppable && dragOverDriver === driver.id && (
                            <div className="dsp-driver-reason" style={{ color: '#244066' }}>
                              {t('dispatch.drop_to_assign', { driver: driver.full_name, defaultValue: 'Release to assign to {{driver}}' })}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                          <span className="status-badge" style={{ background: av.bg, color: av.color }}>{av.label}</span>
                          {av.assignable && (
                            <span className="driver-workload" style={{
                              background: driver.active_orders >= 5 ? '#fef2f2' : driver.active_orders >= 3 ? '#fef3c7' : '#f0fdf4',
                              color: driver.active_orders >= 5 ? '#991b1b' : driver.active_orders >= 3 ? '#92400e' : '#166534',
                              border: `1px solid ${driver.active_orders >= 5 ? '#fecaca' : driver.active_orders >= 3 ? '#fde68a' : '#bbf7d0'}`,
                              fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 10,
                              display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap',
                            }}>
                              <Package width={10} height={10} />
                              {t('dispatch.active_count', { count: driver.active_orders || 0, defaultValue: '{{count}} active' })}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {showNoLocNote && (
                    <div className="dsp-col-note">
                      <InfoCircle width={13} height={13} /> {noLocationHint(t)}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ═══════ COMPLETED TODAY SECTION ═══════ */}
      {(board.completed_today?.length > 0) && (
        <div style={{ marginTop: 20 }}>
          <button
            onClick={() => setShowCompleted(c => !c)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%',
              padding: '12px 18px', borderRadius: showCompleted ? '14px 14px 0 0' : 14,
              border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer',
              fontWeight: 700, fontSize: 14, color: '#475569',
              transition: 'all 0.2s',
            }}
          >
            <NavArrowDown width={16} height={16} style={{
              transform: showCompleted ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.2s',
            }} />
            <Check width={16} height={16} color="#16a34a" />
            {t('dispatch.stats_closed_today', 'Done today')}
            <span style={{
              padding: '2px 10px', borderRadius: 20, fontSize: 11, fontWeight: 800,
              background: '#dcfce7', color: '#166534', marginInlineStart: 4,
            }}>
              {board.completed_today.length}
            </span>
            <span style={{ marginInlineStart: 'auto', fontSize: 11, color: 'var(--gray-500)', fontWeight: 500 }}>
              {(() => {
                const ct = board.completed_today;
                const delivered = ct.filter(o => o.status === 'delivered' || o.status === 'completed').length;
                const failed = ct.filter(o => o.status === 'failed').length;
                const cancelled = ct.filter(o => o.status === 'cancelled').length;
                const returned = ct.filter(o => o.status === 'returned').length;
                // In the reader's language (it read "1 delivered · 1 cancelled" on the Arabic page)
                const parts = [];
                if (delivered) parts.push(`${t('orders.status.delivered', 'Delivered')} ${delivered}`);
                if (failed) parts.push(`${t('orders.status.failed', 'Failed')} ${failed}`);
                if (cancelled) parts.push(`${t('orders.status.cancelled', 'Cancelled')} ${cancelled}`);
                if (returned) parts.push(`${t('orders.status.returned', 'Returned')} ${returned}`);
                return parts.join(' · ');
              })()}
            </span>
          </button>

          {showCompleted && (
            <div style={{
              border: '1px solid #e2e8f0', borderTop: 'none',
              borderRadius: '0 0 14px 14px', background: '#fafbfc',
              padding: 12, maxHeight: 420, overflowY: 'auto',
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 10 }}>
                {board.completed_today.map(o => {
                  const isDelivered = o.status === 'delivered' || o.status === 'completed';
                  const isFailed = o.status === 'failed';
                  const isCancelled = o.status === 'cancelled';
                  const statusColor = isDelivered ? '#16a34a' : isFailed ? '#dc2626' : isCancelled ? '#9333ea' : '#f59e0b';
                  const statusBg = isDelivered ? '#dcfce7' : isFailed ? '#fef2f2' : isCancelled ? '#faf5ff' : '#fef3c7';
                  const completedAt = parseServerDate(o.updated_at);
                  return (
                    <div key={o.id} style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      background: '#fff', borderRadius: 10, padding: '10px 14px',
                      border: '1px solid #f1f5f9', transition: 'box-shadow 0.15s',
                    }}>
                      {/* Status icon */}
                      <div style={{
                        width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
                        background: statusBg, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                        {isDelivered ? <Check width={16} height={16} color={statusColor} /> :
                         isFailed ? <Xmark width={16} height={16} color={statusColor} /> :
                         <Prohibition width={16} height={16} color={statusColor} />}
                      </div>
                      {/* Info */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontWeight: 700, fontSize: 13, color: '#1e293b' }}>
                            #{o.order_number || o.id}
                          </span>
                          <span style={{
                            padding: '1px 8px', borderRadius: 12, fontSize: 10, fontWeight: 700,
                            background: statusBg, color: statusColor, border: `1px solid ${statusColor}22`,
                          }}>
                            {t(`dispatch.status.${o.status}`, o.status)}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: '#64748b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {o.recipient_name || '—'}
                          {o.zone_name && <span> · {o.zone_name}</span>}
                        </div>
                      </div>
                      {/* Driver & time */}
                      <div style={{ textAlign: 'end', flexShrink: 0 }}>
                        {o.driver_name && (
                          <div style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>{o.driver_name}</div>
                        )}
                        {completedAt && (
                          <div style={{ fontSize: 10, color: 'var(--gray-500)', marginTop: 1 }}>
                            {formatServerDate(o.updated_at, { hour: '2-digit', minute: '2-digit' }, 'en-AE')}
                          </div>
                        )}
                        {o.payment_method === 'cod' && o.cod_amount > 0 && (
                          <div style={{ fontSize: 10, fontWeight: 700, color: '#16a34a', marginTop: 1 }}>
                            COD {parseFloat(o.cod_amount).toFixed(0)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      </>)}

      {/* ═══════════════ PICKUPS TAB ═══════════════ */}
      {mainTab === 'pickups' && (
        <div>
          {pickupError && (
            <div className="alert-error" style={{ marginBottom: 16 }}>
              <WarningTriangle width={16} height={16} /> {pickupError}
              <button onClick={() => setPickupError('')} title={t('common.close')} aria-label={t('common.close')} style={{ marginInlineStart: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626' }}>
                <Xmark width={14} height={14} />
              </button>
            </div>
          )}

          {/* The day a pickup driver chosen below is given for (their pickup run sheet) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14, padding: '10px 14px',
            background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12 }}>
            <span style={{ fontSize: 12.5, color: '#475569', fontWeight: 600 }}>{t('pickup.day_hint', 'Pickup drivers you choose below collect on:')}</span>
            <DayField value={pickupDay} onChange={setPickupDay} kind="pickup" />
          </div>

          {/* Pickups in numbers: a calm chip row (Dispatch v2: no number cards) */}
          <div className="dv-chips is-static" role="list" aria-label={t('dispatch.tab_pickups', 'Pickups')}>
            {[
              { key: 'p', label: t('pickup.stat_pending'), n: pickupStats.pending_pickup || 0, tone: (pickupStats.pending_pickup || 0) > 0 ? 'attn' : '' },
              { key: 's', label: t('pickup.stat_scheduled'), n: pickupStats.scheduled || 0 },
              { key: 'd', label: t('pickup.stat_picked_today'), n: pickupStats.picked_up_today || 0 },
              { key: 'f', label: t('pickup.stat_failed', 'Failed pickups'), n: pickupStats.failed || 0, tone: (pickupStats.failed || 0) > 0 ? 'fail' : '' },
              { key: 'a', label: t('pickup.stat_total_awaiting'), n: pickupStats.total_awaiting || 0 },
            ].map(c => (
              <span key={c.key} role="listitem" className={`dv-chip is-static${c.tone ? ` is-${c.tone}` : ''}`}>
                <span>{c.label}</span><span className="dv-chip-n">{Number(c.n).toLocaleString('en-US')}</span>
              </span>
            ))}
          </div>

          {/* Request pickup from unassigned orders */}
          {board.unassigned?.filter(o => !o.pickup_status || o.pickup_status === 'none').length > 0 && (
            <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: 16, marginBottom: 20 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: '#92400e', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Package width={16} height={16} /> {t('pickup.orders_need_pickup')}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {board.unassigned?.filter(o => !o.pickup_status || o.pickup_status === 'none').slice(0, 10).map(o => (
                  <button key={o.id} onClick={() => handleRequestPickup(o.id)} style={{
                    padding: '6px 12px', borderRadius: 8, border: '1px solid #fde68a', background: '#fff',
                    cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#92400e',
                    display: 'flex', alignItems: 'center', gap: 4, transition: 'all 0.2s',
                  }}>
                    <ArrowRight width={12} height={12} className="arrow-right" /> #{o.order_number}
                    {o.sender_name && <span style={{ color: '#b45309', fontWeight: 400 }}>· {o.sender_name}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Pickup Cards / Map View */}
          {pickupLoading && !pickupsLoaded ? (
            <div className="loading-rows">
              {[1,2,3].map(i => <div key={i} className="skeleton-card" />)}
            </div>
          ) : view === 'board' ? (
            /* ═══════ PICKUP BOARD VIEW ═══════ */
            filteredPickups.length === 0 ? (
              <div className="empty-state-mini" style={{ padding: '3rem 0', textAlign: 'center' }}>
                <HandBrake width={48} height={48} style={{ color: '#cbd5e1' }} />
                <p style={{ fontWeight: 600, marginTop: 12, color: '#64748b' }}>{searchQuery ? t('dispatch.no_results') : t('pickup.no_pending')}</p>
                <p style={{ color: 'var(--gray-500)', fontSize: 13 }}>{searchQuery ? '' : t('pickup.no_pending_hint')}</p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 14 }}>
              {filteredPickups.map(p => {
                const isPending = p.pickup_status === 'pending_pickup';
                const isScheduled = p.pickup_status === 'pickup_scheduled';
                const isFailed = p.pickup_status === 'pickup_failed';
                const onTheWay = ['en_route_to_pickup', 'driver_arrived'].includes(p.pickup_status);
                const look = PICKUP_LOOK[p.pickup_status] || PICKUP_LOOK.pending_pickup;
                const ownPickup = Number(p.pickup_driver_explicit) === 1 && p.pickup_driver_id;
                const multiStop = Number(p.is_multi_stop) === 1;
                const scheduleTime = p.pickup_scheduled_at ? new Date(p.pickup_scheduled_at) : null;
                const scheduleEnd = p.pickup_scheduled_end ? new Date(p.pickup_scheduled_end) : null;
                return (
                  <div key={p.id} style={{
                    background: '#fff', borderRadius: 14, border: `1px solid ${look.border}`,
                    overflow: 'hidden', transition: 'box-shadow 0.2s',
                  }}>
                    {/* Card header */}
                    <div style={{
                      padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      background: look.bg,
                    }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14, color: look.fg }}>
                          #{p.order_number}
                        </div>
                        <div style={{ fontSize: 11, color: look.sub, fontWeight: 600 }}>
                          {t(look.key, look.fb)}
                        </div>
                      </div>
                      <span style={{
                        padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                        background: '#fff', color: look.fg, border: `1px solid ${look.border}`,
                      }}>
                        {t(`dispatch.status.${p.status}`)}
                      </span>
                    </div>

                    {/* Card body */}
                    <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {/* Sender / Pickup From */}
                      <div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--gray-500)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>
                          {t('pickup.from_label')}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13, color: '#1e293b' }}>
                          <User width={13} height={13} style={{ opacity: 0.5 }} />
                          {p.sender_name || p.client_name || '—'}
                        </div>
                        {p.sender_phone && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748b', marginTop: 2 }}>
                            <Phone width={11} height={11} style={{ opacity: 0.5 }} /> <bdi dir="ltr">{p.sender_phone}</bdi>
                          </div>
                        )}
                        {p.sender_address && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748b', marginTop: 2 }}>
                            <MapPin width={11} height={11} style={{ opacity: 0.5 }} />
                            {p.sender_address.length > 60 ? p.sender_address.slice(0, 60) + '…' : p.sender_address}
                          </div>
                        )}
                      </div>

                      {/* Deliver to (brief) */}
                      <div style={{ background: '#f8fafc', borderRadius: 8, padding: '8px 10px' }}>
                        <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--gray-500)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
                          {t('pickup.deliver_to')}
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                          {p.recipient_name} · {[p.recipient_area, p.recipient_emirate].filter(Boolean).join(', ') || p.recipient_address || '—'}
                        </div>
                      </div>

                      {/* Schedule info */}
                      {isScheduled && scheduleTime && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#eff6ff', borderRadius: 8, padding: '8px 10px' }}>
                          <Calendar width={14} height={14} color="#3b82f6" />
                          <div style={{ fontSize: 12, fontWeight: 600, color: '#1d4ed8' }}>
                            {scheduleTime.toLocaleDateString('en-AE', { day: '2-digit', month: 'short' })}
                            {' '}
                            {scheduleTime.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit' })}
                            {scheduleEnd && (<> — {scheduleEnd.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit' })}</>)}
                          </div>
                        </div>
                      )}

                      {/* Pickup driver (their own, or the delivery driver collects it) */}
                      {ownPickup && p.pickup_driver_name ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: isFailed ? '#fef2f2' : '#f0fdf4', borderRadius: 8, padding: '8px 10px', border: `1px solid ${isFailed ? '#fecaca' : '#bbf7d0'}` }}>
                          <div style={{ width: 24, height: 24, borderRadius: '50%', background: isFailed ? '#dc2626' : '#16a34a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 10 }}>
                            {p.pickup_driver_name.charAt(0)}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, color: isFailed ? '#991b1b' : '#166534' }}>{p.pickup_driver_name}</div>
                            <div style={{ fontSize: 10, color: isFailed ? '#b91c1c' : '#16a34a' }}>{t('pickup.pickup_driver')}{p.pickup_date ? ` · ${dayLabel(p.pickup_date, t, i18n.language)}` : ''}</div>
                          </div>
                          <button type="button" onClick={() => handleAssignPickupDriver(p.id, null)}
                            title={t('pickup.clear_hint', 'Remove the pickup driver: the delivery driver collects the order')}
                            style={{ border: 'none', background: 'none', color: '#64748b', fontSize: 11, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
                            {t('pickup.clear_driver', 'Remove')}
                          </button>
                        </div>
                      ) : (
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          {p.delivery_driver_name
                            ? t('pickup.collected_by_delivery', { name: p.delivery_driver_name, defaultValue: 'Collected by the delivery driver, {{name}}' })
                            : t('pickup.no_driver_yet', 'No driver yet')}
                        </div>
                      )}

                      {/* Delivery driver, when another driver collects it */}
                      {ownPickup && (
                        <div style={{ fontSize: 11, color: '#475569', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <DeliveryTruck width={12} height={12} style={{ opacity: 0.6 }} />
                          {p.delivery_driver_name
                            ? t('pickup.delivery_by', { name: p.delivery_driver_name, defaultValue: 'Delivery: {{name}} (told after the pickup)' })
                            : t('pickup.delivery_none', 'Delivery driver: not chosen yet')}
                        </div>
                      )}

                      {/* Notes (a failed pickup's reason) */}
                      {p.pickup_notes && (
                        <div style={{ fontSize: 11, color: '#64748b', fontStyle: 'italic', padding: '0 2px' }}>
                          <Notes width={12} height={12} /> {p.pickup_notes}
                        </div>
                      )}

                      {/* Actions */}
                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                        {(isPending || isScheduled || isFailed) && (
                          <button
                            onClick={() => { setScheduleModal(p); setScheduleForm({ scheduled_at: '', scheduled_end: '', driver_id: '', notes: '' }); }}
                            style={{
                              flex: 1, padding: '8px 0', borderRadius: 8, border: '1px solid #93c5fd',
                              background: '#eff6ff', color: '#1d4ed8', fontWeight: 700, fontSize: 12,
                              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                            }}
                          >
                            <Calendar width={13} height={13} /> {isPending ? t('pickup.schedule') : t('pickup.reschedule', 'Reschedule')}
                          </button>
                        )}
                        {!multiStop && (
                          <select
                            key={`${p.id}-${p.pickup_driver_id || ''}`}
                            onChange={e => { if (e.target.value) handleAssignPickupDriver(p.id, e.target.value); }}
                            defaultValue=""
                            aria-label={ownPickup ? t('pickup.change_driver', 'Change pickup driver') : t('pickup.assign_driver')}
                            style={{
                              flex: 1, padding: '8px 6px', borderRadius: 8, border: '1px solid #e2e8f0',
                              background: '#fff', fontWeight: 600, fontSize: 12, color: '#475569', cursor: 'pointer',
                            }}
                          >
                            <option value="">{ownPickup ? t('pickup.change_driver', 'Change pickup driver') : t('pickup.assign_driver')}</option>
                            {driverPool.filter(d => String(d.id) !== String(ownPickup ? p.pickup_driver_id : '')).map(d => (
                              <option key={d.id} value={d.id}>{d.full_name}{d._av?.label ? ` · ${d._av.label}` : ''}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            )
          ) : (
            /* ═══════ PICKUP MAP VIEW ═══════ */
            <div className={`dispatch-map-layout ${mapSidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
              <div className="dispatch-map-main">
                {pickupMapMarkers.length === 0 ? (
                  <div className="empty-state-mini" style={{ padding: '4rem 0', textAlign: 'center' }}>
                    <MapPin width={48} height={48} />
                    <p style={{ fontWeight: 600, marginTop: 12 }}>{t('dispatch.map.no_locations')}</p>
                    <p style={{ color: 'var(--gray-400)', fontSize: '0.85rem' }}>
                      {t('dispatch.map.no_coords')}
                    </p>
                  </div>
                ) : (
                  <MapView
                    ref={mapRef}
                    markers={pickupMapMarkers}
                    height="100%"
                    onMarkerClick={(marker) => {
                      if (marker.id) {
                        setHighlightedCard(marker.id);
                        const cardId = `map-card-${marker.id}`;
                        setTimeout(() => {
                          const el = document.getElementById(cardId);
                          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 100);
                      }
                    }}
                    flyTarget={flyTarget}
                    stats={{
                      pending: pickupStats.pending_pickup || 0,
                      scheduled: pickupStats.scheduled || 0,
                      total: filteredPickups.length,
                    }}
                  />
                )}
              </div>

              {/* ── Pickup Map Sidebar ── */}
              <div className={`dispatch-map-sidebar-v2 ${mapSidebarCollapsed ? 'collapsed' : ''}`}>
                <button
                  className="map-sidebar-collapse-btn"
                  onClick={() => setMapSidebarCollapsed(c => !c)}
                  title={mapSidebarCollapsed ? t('dispatch.sidebar_expand', 'Expand sidebar') : t('dispatch.sidebar_collapse', 'Collapse sidebar')}
                  aria-label={mapSidebarCollapsed ? t('dispatch.sidebar_expand', 'Expand sidebar') : t('dispatch.sidebar_collapse', 'Collapse sidebar')}
                >
                  <NavArrowDown width={14} height={14} style={{ transform: mapSidebarCollapsed ? 'rotate(90deg)' : 'rotate(-90deg)', transition: 'transform 0.2s' }} />
                </button>

                {!mapSidebarCollapsed && (
                  <>
                    <div className="map-sidebar-search">
                      <Search width={14} height={14} style={{ color: '#94a3b8', flexShrink: 0 }} />
                      <input
                        type="text"
                        placeholder={t('dispatch.map.search_pickups_placeholder', 'Search pickups...')}
                        value={mapSidebarSearch}
                        onChange={e => setMapSidebarSearch(e.target.value)}
                      />
                    </div>

                    <div style={{
                      padding: '8px 12px', fontSize: 11, fontWeight: 700, color: '#92400e',
                      textTransform: 'uppercase', letterSpacing: '0.04em',
                      borderBottom: '1px solid #f1f5f9', background: '#fffbeb',
                      display: 'flex', alignItems: 'center', gap: 6,
                    }}>
                      <Package width={13} height={13} />
                      {t('dispatch.tab_pickups')} ({filteredPickups.length})
                    </div>

                    <div className="map-sidebar-list" style={{ overflowY: 'auto', flex: 1 }}>
                      {filteredPickups.length === 0 ? (
                        <div className="map-sidebar-empty">
                          <Package width={28} height={28} color="#cbd5e1" />
                          <span>{t('pickup.no_pending')}</span>
                        </div>
                      ) : (
                        filteredPickups.filter(p => {
                          if (!mapSidebarSearch.trim()) return true;
                          const q = mapSidebarSearch.trim().toLowerCase();
                          return String(p.order_number || p.id).toLowerCase().includes(q) ||
                            (p.sender_name || '').toLowerCase().includes(q) ||
                            (p.recipient_name || '').toLowerCase().includes(q);
                        }).map(p => {
                          const isPending = p.pickup_status === 'pending_pickup';
                          return (
                            <div
                              key={p.id}
                              id={`map-card-pickup-${p.id}`}
                              className={`map-mini-card ${highlightedCard === `pickup-${p.id}` ? 'highlighted' : ''}`}
                              onClick={() => {
                                if (p.sender_lat && p.sender_lng) {
                                  setFlyTarget({ lat: p.sender_lat, lng: p.sender_lng });
                                  setHighlightedCard(`pickup-${p.id}`);
                                }
                              }}
                            >
                              <div className="map-mini-card-accent" style={{ background: isPending ? '#f59e0b' : '#3b82f6' }} />
                              <div className="map-mini-card-body">
                                <div className="map-mini-card-top">
                                  <span className="map-mini-card-id">#{p.order_number || p.id}</span>
                                  <span className="map-mini-card-status" style={{
                                    background: isPending ? '#fef3c7' : '#dbeafe',
                                    color: isPending ? '#d97706' : '#1d4ed8',
                                  }}>
                                    {isPending ? t('pickup.status_pending') : t('pickup.status_scheduled')}
                                  </span>
                                </div>
                                <div className="map-mini-card-name">{p.sender_name || p.client_name || '—'}</div>
                                {p.sender_address && (
                                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                                    <MapPin width={10} height={10} style={{ verticalAlign: 'middle', marginInlineEnd: 3 }} />
                                    {p.sender_address.length > 50 ? p.sender_address.slice(0, 50) + '…' : p.sender_address}
                                  </div>
                                )}
                                {p.pickup_driver_name && (
                                  <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 600, marginTop: 3 }}>
                                    <User width={10} height={10} style={{ verticalAlign: 'middle', marginInlineEnd: 3 }} />
                                    {p.pickup_driver_name}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ── Schedule Pickup Modal ── */}
          {scheduleModal && (
            <div style={{
              position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 9999,
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
            }} onClick={() => setScheduleModal(null)}>
              <div onClick={e => e.stopPropagation()} style={{
                background: '#fff', borderRadius: 16, width: '100%', maxWidth: 440,
                boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
              }}>
                <div style={{
                  padding: '18px 20px', borderBottom: '1px solid #e2e8f0',
                  fontWeight: 800, fontSize: 16, color: '#1e293b',
                  display: 'flex', alignItems: 'center', gap: 8,
                }}>
                  <Calendar width={18} height={18} color="#3b82f6" />
                  {t('pickup.schedule_title')} — #{scheduleModal.order_number}
                </div>
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>
                      {t('pickup.schedule_start')} *
                    </label>
                    <input type="datetime-local" value={scheduleForm.scheduled_at}
                      onChange={e => setScheduleForm(f => ({ ...f, scheduled_at: e.target.value }))}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #d1d5db', fontSize: 14 }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>
                      {t('pickup.schedule_end')}
                    </label>
                    <input type="datetime-local" value={scheduleForm.scheduled_end}
                      onChange={e => setScheduleForm(f => ({ ...f, scheduled_end: e.target.value }))}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #d1d5db', fontSize: 14 }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>
                      {t('pickup.assign_pickup_driver')}
                    </label>
                    <select value={scheduleForm.driver_id}
                      onChange={e => setScheduleForm(f => ({ ...f, driver_id: e.target.value }))}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #d1d5db', fontSize: 14 }}
                    >
                      <option value="">{scheduleModal?.pickup_driver_explicit && scheduleModal?.pickup_driver_name
                        ? t('pickup.keep_driver', { name: scheduleModal.pickup_driver_name, defaultValue: 'Keep {{name}}' })
                        : t('pickup.optional_driver')}</option>
                      {driverPool
                        .filter(d => !(Number(scheduleModal?.pickup_driver_explicit) === 1 && String(d.id) === String(scheduleModal?.pickup_driver_id)))
                        .map(d => (
                          <option key={d.id} value={d.id}>{d.full_name}{d.vehicle_type ? ` — ${d.vehicle_type}` : ''}</option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>
                      {t('pickup.notes')}
                    </label>
                    <textarea value={scheduleForm.notes} rows={2}
                      onChange={e => setScheduleForm(f => ({ ...f, notes: e.target.value }))}
                      placeholder={t('pickup.notes_placeholder')}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid #d1d5db', fontSize: 14, resize: 'vertical' }}
                    />
                  </div>
                </div>
                <div style={{ padding: '0 20px 18px', display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  <button onClick={() => setScheduleModal(null)} style={{
                    padding: '10px 20px', borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc',
                    fontWeight: 700, fontSize: 13, color: '#64748b', cursor: 'pointer',
                  }}>
                    {t('dispatch.cancel')}
                  </button>
                  <button onClick={handleSchedulePickup} disabled={!scheduleForm.scheduled_at} style={{
                    padding: '10px 24px', borderRadius: 10, border: 'none',
                    background: scheduleForm.scheduled_at ? 'linear-gradient(135deg, #3b82f6, #2563eb)' : '#e2e8f0',
                    color: scheduleForm.scheduled_at ? '#fff' : '#94a3b8', fontWeight: 700, fontSize: 13, cursor: scheduleForm.scheduled_at ? 'pointer' : 'default',
                  }}>
                    <Calendar width={14} height={14} style={{ marginInlineEnd: 4, verticalAlign: 'middle' }} />
                    {t('pickup.confirm_schedule')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      </>)}
      </>)}

      {/* ═══════════ THE PANELS over the page (Board, List, Pickups): in the map view they sit in its column ═══════════ */}
      {!inMapBody && drawer && (
        <>
          <div onClick={closeDrawer}
            style={{ position:'fixed', inset:0, background:'rgba(15,23,42,0.5)', zIndex:9990, backdropFilter:'blur(4px)' }} />
          {/* The order panel (release 1.2): every action of the old full order page, here in Dispatch.
              Slides in from the inline-end edge: right in LTR, left in RTL (shadow follows). */}
          <div role="dialog" aria-modal="true" aria-label={drawer.order_number || `#${drawer.id}`}
            style={{ position:'fixed', top:0, insetInlineEnd:0, bottom:0, width:600, maxWidth:'96vw',
            background:'#f8fafc', zIndex:9991, overflowY:'auto',
            boxShadow:`${isRTL ? 8 : -8}px 0 50px rgba(0,0,0,0.18)` }}>
            <OrderDetail key={drawer.id} orderId={drawer.id} embedded onClose={closeDrawer} onChanged={fetchBoard} initialTab={drawer.tab || null} />
          </div>
        </>
      )}
      {/* The driver panel (release 1.7a, Figma 05), the merchant panel (1.7d, Figma 01h), the warehouse panel (1.7b, 01f) */}
      {!inMapBody && driverPanelEl}
      {!inMapBody && merchantPanelEl}
      {!inMapBody && whPanelEl}

      {/* The header's Scan: a barcode or a QR code fills the search (and selects a package's order) */}
      {showScanner && <ScannerModal
        initialMode={showScanner}
        onScan={(val) => { setSearchQuery(val); setShowScanner(false); handlePackageScan(val); }}
        onClose={() => setShowScanner(false)}
        t={t}
      />}

      {/* Scan to receive here (release 1.7b) and its camera */}
      {receiveOpen && (
        <ReceiveDialog warehouses={warehouses.list} whId={whPanel || whId} onClose={() => setReceiveOpen(false)}
          onChanged={() => { fetchBoard(); loadWarehouses(); }} onCamera={(cb) => setCameraFor(() => cb)} />
      )}
      {cameraFor && <ScannerModal t={t} initialMode="barcode" onClose={() => setCameraFor(null)}
        onScan={(val) => { const cb = cameraFor; setCameraFor(null); cb(val); }} />}

      {/* ═══════════ DRIVER PICKER: Assign and Reassign (the shared one the bulk bar, Orders and the panel use) ═══════════ */}
      <NewOrderSheet open={!!newOrder} initialMode={newOrder || 'one'} initialClientId={newOrderClient} onClose={() => { setNewOrder(null); setNewOrderClient(''); }}
        onCreated={(made, { assign } = {}) => {
          fetchBoard();
          if (!made?.length) return;
          showToast(made.length === 1
            ? t('dispatch.created_one', { number: made[0].order_number, defaultValue: 'Order {{number}} created' })
            : t('dispatch.created_many', { count: made.length, defaultValue: '{{count}} orders created' }));
          if (!assign) return;
          if (made.length === 1) openAssignPicker(made[0]);
          else setSelectedOrders(new Set(made.map(o => o.id)));
        }} />
      <UploadOrdersWindow open={uploadOpen} initialTab={uploadTab} onClose={() => setUploadOpen(false)} isAdmin={user?.role === 'admin'}
        onDone={(made) => { fetchBoard(); setKpiFilter('unassigned'); setSelectedOrders(new Set(made.map(o => o.id)));
          showToast(t('dispatch.uploaded_selected', { count: made.length, defaultValue: '{{count}} new orders selected: assign, print or message them from the bar' })); }} />
      <DriverPickerModal
        open={!!assignPicker}
        onClose={closeAssignPicker}
        drivers={driverPool}
        order={assignPicker?.order || null}
        zoneRule={board.zone_rule}
        day={assignDay}
        onDayChange={setAssignDay}
        onPick={pickDriverForOrder}
        assigningId={assigningDriver}
        busy={assigningDriver != null}
        error={assignPickerError}
      />

      {/* A driver's run sheet for a day */}
      {runSheet && (
        <RunSheetDialog open drivers={driverPool.length ? driverPool : null} initialDriverId={runSheet.driverId} initialKind={runSheet.kind} onClose={() => setRunSheet(null)} />
      )}
      {confirmDialog}
      <Toast toasts={toasts} />

      <style>{`
        .dsp-page .dispatch-actions { flex-wrap: wrap; }
        .dsp-spin { animation: dspSpin 0.9s linear infinite; }
        @keyframes dspSpin { to { transform: rotate(360deg); } }
        .dsp-drag-handle {
          display: inline-flex; align-items: center; justify-content: center;
          width: 20px; height: 20px; border-radius: 6px; color: #94a3b8;
          background: #f1f5f9; cursor: grab; flex-shrink: 0;
        }
        .dispatch-card:hover .dsp-drag-handle { color: #244066; background: #e2e8f0; }
        .dsp-hint {
          display: flex; align-items: center; gap: 10px; margin-bottom: 12px;
          padding: 10px 14px; border-radius: 12px; font-size: 13px; color: #1e3a5f;
          background: linear-gradient(135deg, #eff6ff, #f8fafc); border: 1px solid #bfdbfe;
        }
        .dsp-hint > span { flex: 1; min-width: 0; line-height: 1.45; }
        .dsp-icon-btn {
          display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
          width: 28px; height: 28px; border-radius: 8px; border: 1px solid transparent;
          background: transparent; color: #64748b; cursor: pointer;
        }
        .dsp-icon-btn:hover { background: #e2e8f0; color: #1e293b; }
        .dsp-icon-btn:focus-visible { outline: 2px solid #244066; outline-offset: 2px; }
        .dsp-refresh-warn {
          display: flex; align-items: center; gap: 8px; margin: 0 0 12px; padding: 8px 12px;
          border-radius: 10px; background: #fffbeb; border: 1px solid #fde68a; color: #92400e;
          font-size: 12.5px; font-weight: 600;
        }
        .dsp-refresh-warn > span { flex: 1; }
        .dsp-refresh-warn button {
          padding: 4px 12px; border-radius: 8px; border: 1px solid #f59e0b; background: #fff;
          color: #92400e; font-weight: 700; font-size: 12px; cursor: pointer;
        }
        .dsp-drop-col { border-color: #93b4d4; box-shadow: 0 0 0 3px rgba(36,64,102,0.08); }
        .dsp-drop-banner {
          display: flex; align-items: center; gap: 6px; margin: 8px 8px 0; padding: 6px 10px;
          border-radius: 8px; background: #edf2f8; color: #244066; font-size: 11.5px; font-weight: 700;
        }
        .driver-card.dsp-driver-blocked, .map-mini-card.dsp-driver-blocked { opacity: 0.6; background: #f8fafc; }
        .dispatch-col .driver-card.dsp-driver-blocked { cursor: not-allowed; }
        .dsp-driver-reason { font-size: 11px; font-weight: 600; line-height: 1.35; margin-top: 2px; }
        .dsp-col-note {
          display: flex; gap: 6px; align-items: flex-start; margin: 4px 10px 12px; padding: 8px 10px;
          border-radius: 8px; background: #fffbeb; color: #92400e; font-size: 11px; line-height: 1.45;
        }
        .dsp-col-note svg { flex-shrink: 0; margin-top: 1px; }
        .dsp-mini-assign { background: #244066 !important; color: #fff !important; border-color: #244066 !important; }
        /* Selecting orders for the bar above the board (as the Orders table) */
        .dsp-select { width: 15px; height: 15px; margin: 0; margin-inline-end: 6px; accent-color: #f97316; cursor: pointer; flex-shrink: 0; vertical-align: -2px; }
        .dsp-select-all {
          display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px;
          border: 1.5px solid #cbd5e1; background: #fff; font-weight: 700; font-size: 11px; color: #475569;
          cursor: pointer; white-space: nowrap; user-select: none;
        }
        .dsp-select-all input { width: 14px; height: 14px; margin: 0; accent-color: #f97316; cursor: pointer; }
        .dsp-select-all.map { display: flex; width: fit-content; margin: 2px 0 8px; }
        .dispatch-card.is-selected { background: #fff7ed; box-shadow: 0 0 0 2px #fdba74; }
        /* Quick filter chips (docs/pulse-2026-11, Figma 435:1397): small pills with a count, the active one in navy */
        .dsp-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 14px; }
        .dsp-chip {
          display: inline-flex; align-items: center; gap: 8px; height: 32px; padding-block: 0; padding-inline: 14px 6px;
          border: 1px solid #e2e8f0; border-radius: 999px; background: #fff; font: inherit; font-size: 13px; font-weight: 500;
          color: #334155; cursor: pointer; white-space: nowrap; transition: border-color 0.15s, background 0.15s;
        }
        .dsp-chip:hover { border-color: #b9c8dc; }
        .dsp-chip:focus-visible { outline: 2px solid #244066; outline-offset: 2px; }
        .dsp-chip-n {
          min-width: 22px; padding-block: 1px; padding-inline: 7px; border-radius: 999px; background: #f1f5f9;
          color: #475569; font-size: 11.5px; font-weight: 700; line-height: 18px; text-align: center;
        }
        .dsp-chip.is-attn .dsp-chip-n { background: #fffbeb; color: #b45309; }
        .dsp-chip.on { border-color: #244066; background: #eef3fa; color: #244066; font-weight: 600; }
        .dsp-chip.on .dsp-chip-n { background: #244066; color: #fff; }
      `}</style>
    </div>
  );
}
