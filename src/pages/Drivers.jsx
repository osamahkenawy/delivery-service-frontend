import { useState, useEffect, useContext, useRef, useMemo } from 'react';
import { useSearchParams, useNavigate, useParams } from 'react-router-dom';
import {
  User, Phone, Mail, MapPin, Star, Package, DeliveryTruck, Check, Xmark,
  Plus, Search, EditPencil, Eye, EyeClosed, Refresh, NavArrowLeft, NavArrowRight,
  StatsReport, Medal, Timer, TruckLength, Clock, Calendar, Bicycle, XmarkCircle,
  MoreHoriz, Prohibition, Gps, DollarCircle, ArrowRight, Copy, Upload,
  Motorcycle, Car, Truck, Bus, Key as KeyIcon, InfoCircle, WarningTriangle, Notes,
} from 'iconoir-react';
import { AuthContext } from '../context/AuthContext';
import api from '../lib/api';
import usePlanUsage from '../hooks/usePlanUsage';
import { dispatchPlanUpdate } from '../hooks/usePlanUsage';
import UpgradeModal from '../components/dashboard/UpgradeModal';
import MapView from '../components/MapView';
import './CRMPages.css';
import PhoneInput, { PHONE_CODES, getPhoneCodeForCountry } from '../components/PhoneInput';
import { fmtCurrency } from '../utils/currency';
import Toast, { useToast } from '../components/Toast';
import { classifyDriver } from '../lib/driverAvailability';
import RunSheetDialog from '../components/run-sheet/RunSheetDialog';
import MoveZoneDialog, { moveToastText } from '../components/drivers/MoveZoneDialog';
import ZoneHistory from '../components/drivers/ZoneHistory';
import ZoneBoard from '../components/drivers/ZoneBoard';
// The Drivers list with health and the customers' ratings (release 1.9a, D1 and D50; docs/drivers-1.9a-2026-11)
import DriversTable, { DriverAttention, DriversEmpty, DriverAvatar, RatingStars, sortDrivers, isActiveDriver, onTheRoad } from '../components/drivers/DriversList';
import DriverReviews from '../components/drivers/DriverReviews';
import DriverProfile from '../components/drivers/DriverProfile';
import DriverSheet, { SECTION_FIELDS } from '../components/drivers/DriverSheet';
import DriversJoining from '../components/drivers/DriversJoining';
import UploadOrdersWindow from '../components/imports/UploadOrdersWindow';

/* Helper to extract country code from a full phone number */
function parsePhoneCode(fullPhone) {
  if (!fullPhone) return { code: '+971', local: '' };
  const p = fullPhone.trim();
  // Try matching longest codes first (e.g. +234 before +2)
  const sorted = [...PHONE_CODES].sort((a, b) => b.code.length - a.code.length);
  for (const c of sorted) {
    if (p.startsWith(c.code)) {
      return { code: c.code, local: p.slice(c.code.length).replace(/^\s+/, '') };
    }
  }
  return { code: '+971', local: p.replace(/^\+?\d{1,4}\s*/, '') };
}
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { passwordError } from '../lib/validation';
import { formatServerDate, parseServerDate, fmtServerDateTime } from '../lib/dates';

/* ─── Constants ─────────────────────────────────────────────── */
const STATUS_META = {
  available: { label: 'Available', bg: '#dcfce7', color: '#16a34a', pulse: true },
  busy:      { label: 'Busy',      bg: '#fce7f3', color: '#be185d', pulse: false },
  on_break:  { label: 'On Break',  bg: '#fef3c7', color: '#d97706', pulse: false },
  offline:   { label: 'Offline',   bg: '#f1f5f9', color: 'var(--gray-500)', pulse: false },
};

const VEHICLE_META = {
  motorcycle: { label: 'Motorcycle', Icon: Motorcycle, color: '#f97316' },
  car:        { label: 'Car',        Icon: Car,        color: '#3b82f6' },
  van:        { label: 'Van',        Icon: Bus,        color: '#8b5cf6' },
  truck:      { label: 'Truck',      Icon: Truck,      color: '#ef4444' },
  bicycle:    { label: 'Bicycle',    Icon: Bicycle,    color: '#10b981' },
};

const EMPTY_FORM = {
  full_name: '', phone: '', phone_code: '+971', email: '', national_id: '',
  vehicle_type: 'motorcycle', vehicle_plate: '', vehicle_model: '',
  vehicle_color: '', license_number: '', zone_ids: [], password: '', // zone_ids: main zone first (Nov 17 2026)
  joined_at: '', notes: '', status: 'available',
  pay_type: 'fixed', pay_rate: '', pay_pickup: '', // own commission (empty = the company's rates)
};

/* ─── Helpers ────────────────────────────────────────────────── */
// Server timestamps are UTC (DATE columns stay calendar days): shown in the company's time zone
const fmtDate  = d => (d && formatServerDate(d, { day: '2-digit', month: 'short', year: 'numeric' }, 'en-AE')) || '—';
const fmtPct   = (a, b) => b > 0 ? `${Math.round((a / b) * 100)}%` : '—';
const fmtPing  = d => {
  if (!d) return 'Never';
  const mins = Math.floor((Date.now() - (parseServerDate(d)?.getTime() ?? Date.now())) / 60000);
  if (mins < 1)  return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  return fmtDate(d);
};

/* F10 — grapheme-safe initial extraction (handles emoji + combined CJK chars). */
const initialOf = (name) => {
  if (!name || typeof name !== 'string') return '?';
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      const first = seg.segment(name.trim())[Symbol.iterator]().next().value;
      return (first?.segment || name[0] || '?').toUpperCase();
    }
  } catch (_) {}
  // Fallback: take the first code point (avoids splitting surrogate pairs).
  return Array.from(name.trim())[0]?.toUpperCase() || '?';
};

/* ─── Sub-components ─────────────────────────────────────────── */
const StatusBadge = ({ status, size = 'sm' }) => {
  const { t } = useTranslation();
  const m = STATUS_META[status] || STATUS_META.offline;
  return (
    <span className={`drv-status-badge ${size}`} style={{ background: m.bg, color: m.color }}>
      <span className={`drv-status-dot ${m.pulse ? 'pulse' : ''}`} style={{ background: m.color }} />
      {t(`drivers.status.${status}`, { defaultValue: m.label })}
    </span>
  );
};

/* Centered confirm dialog for driver actions (reset login, deactivate, risky status change).
   tone picks the badge palette ('key' | 'danger' | 'warning'); danger turns the confirm button red. */
const DriverConfirmDialog = ({ tone = 'key', icon: Icon, title, driver, children, confirmLabel, danger, busy, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  /* The title already names the driver, so the pill shows which login/phone this is. */
  const HandleIcon = driver?.username ? KeyIcon : driver?.phone ? Phone : null;
  const handle = driver?.username || driver?.phone || driver?.full_name;
  return (
    <div className="drv-confirm-overlay" onClick={() => !busy && onCancel()}>
      <div className={`drv-confirm drv-confirm--${tone}`} role="alertdialog" aria-modal="true"
        aria-labelledby="drv-confirm-title" aria-describedby="drv-confirm-desc" onClick={e => e.stopPropagation()}>
        <button type="button" className="drv-confirm-close" onClick={onCancel} disabled={busy}
          title={t('common.close')} aria-label={t('common.close')}><Xmark width={16} height={16} /></button>

        <div className="drv-confirm-hero">
          <div className="drv-confirm-badge-wrap" aria-hidden="true">
            <span className="drv-confirm-ring" />
            <span className="drv-confirm-ring drv-confirm-ring--late" />
            <span className="drv-confirm-badge"><Icon width={26} height={26} strokeWidth={2} /></span>
          </div>
          <h3 id="drv-confirm-title" className="drv-confirm-title">{title}</h3>
          {driver && (
            <div className="drv-confirm-who">
              <span className="drv-confirm-avatar">{initialOf(driver.full_name)}</span>
              <span className="drv-confirm-who-text" title={driver.full_name}>
                {HandleIcon && <HandleIcon width={13} height={13} aria-hidden="true" />}
                <span dir={HandleIcon ? 'ltr' : undefined}>{handle}</span>
              </span>
            </div>
          )}
        </div>

        <div id="drv-confirm-desc" className="drv-confirm-body">{children}</div>

        <div className="drv-confirm-actions">
          <button type="button" className="drv-confirm-btn drv-confirm-btn--ghost" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="button" className={`drv-confirm-btn ${danger ? 'drv-confirm-btn--danger' : 'drv-confirm-btn--primary'}`}
            autoFocus disabled={busy} onClick={onConfirm}>
            {busy ? <span className="drv-confirm-spinner" aria-hidden="true" /> : <Icon width={16} height={16} strokeWidth={2} />}
            {busy ? t('common.loading') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

/* drivers.rating starts at 5.00, so a new driver showed 5.0★ with no delivery: without a single
   rating (rating_count 0) say so instead */
const StarRating = ({ value, count }) => {
  const { t } = useTranslation();
  if (count !== undefined && count !== null && Number(count) === 0) {
    return <span className="drv-stars drv-stars-none">{t('drivers.no_ratings', 'No ratings yet')}</span>;
  }
  const filled = Math.round(parseFloat(value) || 0);
  return (
    <div className="drv-stars">
      {[1,2,3,4,5].map(i => (
        <Star key={i} width={13} height={13}
          fill={i <= filled ? '#f59e0b' : 'none'}
          style={{ color: i <= filled ? '#f59e0b' : '#d1d5db' }} />
      ))}
      {value ? <span className="drv-stars-val">{parseFloat(value).toFixed(1)}</span> : null}
    </div>
  );
};

const MetricCard = ({ icon: Icon, value, label, accent = '#244066' }) => (
  <div className="drv-metric">
    <div className="drv-metric-val" style={{ color: accent }}>{value}</div>
    <div className="drv-metric-lbl">{label}</div>
  </div>
);

const SkeletonGrid = () => (
  <div className="drv-grid">
    {[1,2,3,4,5,6].map(i => (
      <div key={i} className="drv-card skeleton-pulse" style={{ height: 260 }} />
    ))}
  </div>
);

/* ─── Order status mini badge ── */
const miniStatus = {
  delivered:  { bg: '#dcfce7', color: '#16a34a' },
  in_transit: { bg: '#e0f2fe', color: '#0369a1' },
  delivery_assigned: { bg: '#e0e7ff', color: '#4338ca' },
  out_for_delivery: { bg: '#ffedd5', color: '#c2410c' },
  failed:     { bg: '#fee2e2', color: '#dc2626' },
  cancelled:  { bg: '#f1f5f9', color: '#64748b' },
  pending:    { bg: '#fef3c7', color: '#d97706' },
  pickup_assigned: { bg: '#f3e8ff', color: '#7e22ce' },
};

/* ═══════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════════════════════════ */
export default function Drivers() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const { user, tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const fmtAED = v => fmtCurrency(v, cur);
  const { isAtUserLimit, usage, refresh: refreshPlan } = usePlanUsage();
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [drivers,    setDrivers]    = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [viewDriver, setViewDriver] = useState(null);
  const [viewDetail, setViewDetail] = useState(null); /* full detail with recent orders */
  const [detailLoading, setDetailLoading] = useState(false);
  const [runSheetFor, setRunSheetFor] = useState(null); // driver id while the run sheet dialog is open
  const [moveFor, setMoveFor] = useState(null);         // drivers while the Move to zone dialog is open
  const [zoneHistoryKey, setZoneHistoryKey] = useState(0);
  const [view, setView] = useState('list');             // 'list' | 'zones' (By zone)
  // Release 1.9a: the list's facts per driver (GET /drivers/health), the tab, the column sort, rows shown, Import
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const healthAtRef = useRef(0);
  // 'all' | 'road' | 'attention' | 'inactive' | 'joining' (release 1.9c-a; the bell links ?tab=joining&req=<id>)
  const [listTab, setListTab] = useState(() => (new URLSearchParams(window.location.search).get('tab') === 'joining' ? 'joining' : 'all'));
  const [joinReq] = useState(() => new URLSearchParams(window.location.search).get('req'));
  const [joiningCount, setJoiningCount] = useState(0);
  const [sortBy, setSortBy] = useState(null);           // { key, dir } or null (on the road first)
  const [rowsShown, setRowsShown] = useState(100);
  const [importOpen, setImportOpen] = useState(false);
  const [activeTab,  setActiveTab]  = useState('profile');
  const [showForm,   setShowForm]   = useState(false);
  const [formSection, setFormSection] = useState('all'); // 'all' | 'vehicle' | 'work' | 'contact' (the side sheet, Nov 14)
  const [selected,   setSelected]   = useState(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [credentialsModal, setCredentialsModal] = useState(null);
  const [zones,      setZones]      = useState([]);
  const [saving,     setSaving]     = useState(false);
  const [error,      setError]      = useState('');
  // ?search=<name>&id=<id> deep links (command palette) seed the search and open that driver
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // /drivers/:id is one driver's page (release 1.9b, D2)
  const { id: routeId } = useParams();
  // ?driver=<id>: the team's bell for a low rating (release 1.9a) opens that driver on Reviews
  const deepLinkDriver = searchParams.get('driver');
  const deepLinkId = searchParams.get('id') || deepLinkDriver;
  const deepLinkSearch = searchParams.get('search');
  // ?status=available|busy|on_break|offline (Pulse links, docs/pulse-2026-11) sets the status filter
  const deepLinkStatus = STATUS_META[searchParams.get('status')] ? searchParams.get('status') : '';
  const [filters,    setFilters]    = useState(() => ({ search: deepLinkSearch || '', status: deepLinkStatus, vehicle_type: '', zone: '', is_active: '', sort: 'status' }));
  // A later ?status= link sets it too; then the link is cleaned like ?search= and ?id= (the dropdown owns the filter after that).
  // Declared before the ?search=/?id= effect so its own clean up of the link runs last.
  useEffect(() => {
    if (!searchParams.has('status')) return;
    if (deepLinkStatus) setFilters(f => (f.status === deepLinkStatus ? f : { ...f, status: deepLinkStatus }));
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete('status'); return n; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get('status')]);
  const [loadError,  setLoadError]  = useState('');
  const [selectedIds, setSelectedIds] = useState([]); /* F5 — multi-select for bulk actions */
  const [slowNetwork, setSlowNetwork] = useState(false); /* F11 */
  const [confirmStatus, setConfirmStatus] = useState(null); /* F1 — { driver, newStatus } */
  const [showPwd,    setShowPwd]    = useState(false);
  const [confirmAction, setConfirmAction] = useState(null); /* { title, message, confirmLabel, danger, driver, onConfirm } */
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [resettingId, setResettingId] = useState(null);     /* driver whose login is being reset */
  const [copiedField, setCopiedField] = useState(null);     /* 'username' | 'password' | 'both' in the credentials modal */
  const { toasts, showToast } = useToast();
  const debounceRef = useRef(null);
  const searchInputRef = useRef(null); /* F8 — focus on '/' */
  const listRowsRef = useRef(null);    /* the rows on the open tab, for Select all visible */

  useEffect(() => { fetchDrivers(); fetchZones(); fetchJoining(); }, []);

  // Several fetches can fail together on mount — toast once, keep the inline error until a load succeeds
  const loadErrorShownRef = useRef(false);
  const reportLoadError = () => {
    const msg = t('drivers.load_failed', 'Couldn’t load drivers. Check your connection and try again.');
    setLoadError(msg);
    if (!loadErrorShownRef.current) { loadErrorShownRef.current = true; showToast(msg, 'error'); }
  };

  // The list's facts (release 1.9a): read again when older than 15 seconds, or on Refresh
  const fetchHealth = async (force = false) => {
    if (!force && Date.now() - healthAtRef.current < 15000) return;
    healthAtRef.current = Date.now();
    try {
      const res = await api.get('/drivers/health');
      if (res?.success) { setHealth(res.data); setHealthError(false); }
      else setHealthError(true);
    } catch { setHealthError(true); }
  };
  const fetchJoining = async () => { try { const r = await api.get('/drivers/joining'); if (r?.success) setJoiningCount(r.data.waiting || 0); } catch { /* the tab shows its own error */ } };
  const refreshAll = () => { fetchDrivers(); fetchHealth(true); fetchJoining(); };

  const fetchDrivers = async () => {
    fetchHealth();
    setLoading(true);
    setSlowNetwork(false);
    // F11 — show "slow network" badge if request takes > 3 s
    const slowTimer = setTimeout(() => setSlowNetwork(true), 3000);
    try {
      const params = new URLSearchParams({ limit: 500 });
      if (filters.status)       params.append('status',       filters.status);
      if (filters.vehicle_type) params.append('vehicle_type', filters.vehicle_type);
      if (filters.zone)         params.append('zone_id',      filters.zone);
      if (filters.search)       params.append('search',       filters.search);
      if (filters.is_active !== '')   params.append('is_active', filters.is_active);
      if (filters.sort)         params.append('sort',         filters.sort);
      const res = await api.get(`/drivers?${params}`);
      if (res.success) {
        // Every driver, not just the first 100: the zone board and the numbers need the whole team
        let all = res.data || [];
        const total = parseInt(res.pagination?.total, 10) || all.length;
        for (let page = 2; all.length < total && page <= 20; page++) {
          params.set('page', String(page));
          const more = await api.get(`/drivers?${params}`);
          if (!more.success || !(more.data || []).length) break;
          all = all.concat(more.data);
        }
        setDrivers(all); setLoadError(''); loadErrorShownRef.current = false;
      }
      else reportLoadError();
    } catch (e) {
      console.error(e);
      reportLoadError();
    }
    finally { clearTimeout(slowTimer); setSlowNetwork(false); setLoading(false); }
  };

  const fetchZones = async () => {
    const res = await api.get('/zones');
    if (res.success) setZones((res.data || []).filter(z => z.is_active));
  };

  const fetchDetail = async (id) => {
    setDetailLoading(true);
    try {
      const res = await api.get(`/drivers/${id}`);
      if (res.success) setViewDetail(res.data);
      else showToast(t('drivers.detail_load_failed', 'Couldn’t load this driver’s details — showing the basic profile.'), 'error');
    } catch (e) {
      console.error(e);
      showToast(t('drivers.detail_load_failed', 'Couldn’t load this driver’s details — showing the basic profile.'), 'error');
    }
    finally { setDetailLoading(false); }
  };

  /* Debounced filter fetch */
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(fetchDrivers, 350);
    return () => clearTimeout(debounceRef.current);
  }, [filters.search]);

  useEffect(() => { fetchDrivers(); }, [filters.status, filters.vehicle_type, filters.zone, filters.is_active, filters.sort]);

  /* F8 — global keyboard shortcuts: '/' focuses search, 'n' opens new driver, 'Esc' closes drawer/modal. */
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const typing = ['input', 'textarea', 'select'].includes(tag) || e.target?.isContentEditable;
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'n' && !typing && !showForm) {
        e.preventDefault();
        openNew();
      } else if (e.key === 'Escape') {
        if (moveFor) return; // the dialog closes itself
        if (confirmAction) { if (!confirmBusy) setConfirmAction(null); }
        else if (credentialsModal) setCredentialsModal(null);
        else if (confirmStatus) { if (!confirmBusy) setConfirmStatus(null); }
        else if (viewDriver) setViewDriver(null);
        else if (showForm) closeForm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm, viewDriver, confirmStatus, confirmAction, confirmBusy, credentialsModal, moveFor]);

  /* Filtered list (client-side vehicle_type since backend may not filter it) */
  const visibleDrivers = useMemo(() => {
    if (!filters.vehicle_type) return drivers;
    return drivers.filter(d => d.vehicle_type === filters.vehicle_type);
  }, [drivers, filters.vehicle_type]);

  /* Open a driver in the view drawer */
  // A driver opens their own page (release 1.9b); the old drawer's Reviews is the page's Performance tab
  const openView = (driver, tab = 'profile') => {
    const t2 = tab === 'reviews' ? 'performance' : tab === 'profile' ? '' : tab;
    navigate(`/drivers/${driver.id}${t2 ? `?tab=${t2}` : ''}`);
  };

  /* Deep link: apply ?search= and clean the URL; ?id= and ?driver= open the driver's page */
  useEffect(() => {
    if (deepLinkSearch == null && !deepLinkId) return;
    if (deepLinkSearch != null) setFilters(f => (f.search === deepLinkSearch ? f : { ...f, search: deepLinkSearch }));
    if (!deepLinkId) { setSearchParams({}, { replace: true }); return; }
    // Old links (?id=, the bell's ?driver=) open the driver's page; the bell lands on Performance, where the reviews are
    navigate(`/drivers/${encodeURIComponent(deepLinkId)}${deepLinkDriver ? '?tab=performance' : ''}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkId, deepLinkSearch, loading]);

  const handleStatusChange = async (driverId, status) => {
    // F1 — guard rails: confirm before flipping a busy driver to offline mid-shift.
    const driver = drivers.find(d => d.id === driverId);
    const dangerous = (status === 'offline') && driver && (driver.active_orders > 0 || driver.status === 'busy');
    if (dangerous) {
      setConfirmStatus({ driver, newStatus: status });
      return;
    }
    try {
      const res = await api.patch(`/drivers/${driverId}/status`, { status });
      if (res?.success === false) {
        showToast(res.message || t('drivers.status_update_failed', 'Could not update the status. Please try again.'), 'error');
      } else {
        showToast(t('drivers.status_updated', { name: driver?.full_name || '', status: t(`drivers.status.${status}`, { defaultValue: STATUS_META[status]?.label || status }), defaultValue: '{{name}} is now {{status}}' }));
        if (viewDriver?.id === driverId) setViewDriver(v => ({ ...v, status }));
      }
    } catch {
      showToast(t('drivers.status_update_failed', 'Could not update the status. Please try again.'), 'error');
    }
    fetchDrivers();
  };

  /* F1 confirmation handler */
  const confirmStatusChange = async (force = false) => {
    if (!confirmStatus) return;
    const { driver, newStatus } = confirmStatus;
    try {
      const res = await api.patch(`/drivers/${driver.id}/status`, { status: newStatus, force });
      if (res?.success === false) {
        showToast(res.message || t('drivers.status_update_failed', 'Could not update the status. Please try again.'), 'error');
      } else {
        showToast(t('drivers.status_updated', { name: driver.full_name, status: t(`drivers.status.${newStatus}`, { defaultValue: STATUS_META[newStatus]?.label || newStatus }), defaultValue: '{{name}} is now {{status}}' }));
        if (viewDriver?.id === driver.id) setViewDriver(v => ({ ...v, status: newStatus }));
      }
    } catch {
      showToast(t('drivers.status_update_failed', 'Could not update the status. Please try again.'), 'error');
    }
    setConfirmStatus(null);
    fetchDrivers();
  };

  /* F5 — bulk operations on selected drivers */
  const toggleSelected = (id) => setSelectedIds(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const clearSelection = () => setSelectedIds([]);
  const selectAllVisible = () => setSelectedIds((listRowsRef.current || visibleDrivers).map(d => d.id));
  const handleZoneMoved = (r) => {
    showToast(moveToastText(t, r), r.not_released ? 'warning' : 'success');
    const ids = moveFor.map(d => d.id);
    setMoveFor(null);
    clearSelection();
    setViewDriver(v => (v && ids.includes(v.id) ? {
      ...v, zone_id: r.to_zone_id, zone_name: r.to_zone_name, zone_ids: undefined, zone_names: undefined, return_at: r.ends_at,
      return_zone_name: r.ends_at ? (v.return_at ? v.return_zone_name : v.zone_name) : null,
    } : v));
    setZoneHistoryKey(k => k + 1);
    fetchDrivers();
  };
  const bulkSetStatus = async (status) => {
    if (!selectedIds.length) return;
    try {
      const res = await api.patch('/drivers/bulk-status', { ids: selectedIds, status });
      if (res?.success) {
        const updated = Number.isFinite(res.updated) ? res.updated : selectedIds.length;
        const skipped = Array.isArray(res.blocked) ? res.blocked.length : 0;
        const msg = t('drivers.bulk_status_updated', { count: updated, status: t(`drivers.status.${status}`, { defaultValue: STATUS_META[status]?.label || status }), defaultValue: '{{count}} driver(s) set to {{status}}' })
          + (skipped ? ` — ${t('drivers.bulk_status_skipped', { count: skipped, defaultValue: '{{count}} skipped (they have active orders)' })}` : '');
        showToast(msg, skipped ? 'warning' : 'success');
        clearSelection();
        fetchDrivers();
      } else {
        showToast(res?.message || t('drivers.bulk_update_failed', 'Bulk update failed. Please try again.'), 'error');
      }
    } catch {
      showToast(t('drivers.bulk_update_failed', 'Bulk update failed. Please try again.'), 'error');
    }
  };

  const doToggleActive = async (driver) => {
    const newActive = !driver.is_active;
    try {
      const res = await api.put(`/drivers/${driver.id}`, { ...driver, is_active: newActive ? 1 : 0 });
      if (res?.success === false) {
        showToast(res.message || t('drivers.update_failed', 'Could not update the driver. Please try again.'), 'error');
        return;
      }
      showToast(newActive
        ? t('drivers.activated', { name: driver.full_name, defaultValue: '{{name}} was reactivated' })
        : t('drivers.deactivated', { name: driver.full_name, defaultValue: '{{name}} was deactivated' }));
      if (viewDriver?.id === driver.id) setViewDriver(v => ({ ...v, is_active: newActive ? 1 : 0 }));
      fetchDrivers();
    } catch {
      showToast(t('drivers.update_failed', 'Could not update the driver. Please try again.'), 'error');
    }
  };

  /* Deactivating removes the driver from Dispatch and the Live Map — confirm first */
  const handleToggleActive = (driver) => {
    if (!driver.is_active) { doToggleActive(driver); return; }
    setConfirmAction({
      title: t('drivers.deactivate_confirm_title', { name: driver.full_name, defaultValue: 'Deactivate {{name}}?' }),
      message: t('drivers.deactivate_confirm_body', "They won't appear in Dispatch or on the Live Map and can't be assigned orders. You can reactivate them any time."),
      confirmLabel: t('drivers.deactivate'),
      danger: true,
      driver,
      onConfirm: () => doToggleActive(driver),
    });
  };

  /* Reset login (C2): new random password, emailed to the driver when they have an email.
     The new credentials are shown once; the login can be reset again any time. */
  const doResetCredentials = async (driver) => {
    setResettingId(driver.id);
    try {
      const res = await api.post(`/drivers/${driver.id}/reset-credentials`, {});
      if (res?.success && res.password) {
        setCopiedField(null);
        setCredentialsModal({
          mode: 'reset',
          driverName: driver.full_name,
          username: res.username,
          password: res.password,
          email: driver.email || null,
          emailed: !!res.emailed,
        });
        showToast(res.emailed
          ? t('drivers.reset_login.success_emailed', { name: driver.full_name, defaultValue: 'New login created and emailed to {{name}}' })
          : t('drivers.reset_login.success', { name: driver.full_name, defaultValue: 'New login created for {{name}}' }));
        fetchDrivers();
      } else {
        showToast(res?.message || t('drivers.reset_login.failed', 'Could not reset the login. Please try again.'), 'error');
      }
    } catch {
      showToast(t('drivers.reset_login.failed', 'Could not reset the login. Please try again.'), 'error');
    } finally {
      setResettingId(null);
    }
  };

  const handleResetCredentials = (driver) => {
    setConfirmAction({
      title: driver.email
        ? t('drivers.reset_login.confirm_title_email', { name: driver.full_name, defaultValue: 'Resend login details to {{name}}?' })
        : t('drivers.reset_login.confirm_title', { name: driver.full_name, defaultValue: 'Reset login for {{name}}?' }),
      message: driver.email
        ? t('drivers.reset_login.confirm_body_email', { email: driver.email, defaultValue: 'A new password will be generated and emailed to {{email}}. Their current password will stop working immediately.' })
        : t('drivers.reset_login.confirm_body', 'A new password will be generated and shown once so you can share it with the driver. Their current password will stop working immediately.'),
      confirmLabel: driver.email
        ? t('drivers.reset_login.resend', 'Resend credentials')
        : t('drivers.reset_login.action', 'Reset login'),
      danger: false,
      driver,
      onConfirm: () => doResetCredentials(driver),
    });
  };

  const runConfirmAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try { await confirmAction.onConfirm(); }
    finally { setConfirmBusy(false); setConfirmAction(null); }
  };

  const copyCredential = (field, text) => {
    try {
      const p = navigator.clipboard?.writeText(text);
      if (p && p.then) {
        p.then(() => { setCopiedField(field); setTimeout(() => setCopiedField(f => (f === field ? null : f)), 1800); })
         .catch(() => showToast(t('drivers.credentials.copy_failed', 'Could not copy — select the text and copy it manually.'), 'error'));
      } else {
        showToast(t('drivers.credentials.copy_failed', 'Could not copy — select the text and copy it manually.'), 'error');
      }
    } catch {
      showToast(t('drivers.credentials.copy_failed', 'Could not copy — select the text and copy it manually.'), 'error');
    }
  };

  const openNew = () => {
    if (isAtUserLimit) {
      setShowUpgradeModal(true);
      return;
    }
    // The company's own calling code, never a fixed +971 (country aware, Nov 9)
    setSelected(null); setFormSection('all'); setForm({ ...EMPTY_FORM, phone_code: getPhoneCodeForCountry(tenant?.country) || EMPTY_FORM.phone_code }); setError(''); setShowForm(true);
  };
  // section: 'all' (header, list) or one part of the profile (vehicle, work, contact): the sheet shows and sends only that part
  const openEdit = (driver, section = 'all') => {
    setSelected(driver);
    setFormSection(SECTION_FIELDS[section] ? section : 'all');
    const parsed = parsePhoneCode(driver.phone);
    setForm({
      full_name:      driver.full_name      || '',
      phone:          parsed.local,
      phone_code:     parsed.code,
      email:          driver.email          || '',
      national_id:    driver.national_id    || '',
      vehicle_type:   driver.vehicle_type   || 'motorcycle',
      vehicle_plate:  driver.vehicle_plate  || '',
      vehicle_model:  driver.vehicle_model  || '',
      vehicle_color:  driver.vehicle_color  || '',
      license_number: driver.license_number || '',
      // Several zones per driver, the main one first (older APIs send only zone_id)
      zone_ids:       Array.isArray(driver.zone_ids) ? driver.zone_ids.map(String) : driver.zone_id ? [String(driver.zone_id)] : [],
      password:       '',
      joined_at:      driver.joined_at ? driver.joined_at.split('T')[0] : '',
      notes:          driver.notes          || '',
      status:         driver.status         || 'offline',
      pay_type:       driver.pay_type       || 'fixed',
      pay_rate:       driver.pay_rate   != null ? String(Number(driver.pay_rate)) : '',
      pay_pickup:     driver.pay_pickup != null ? String(Number(driver.pay_pickup)) : '',
    });
    setError(''); setShowForm(true);
  };
  const closeForm = () => { setShowForm(false); setSelected(null); setForm(EMPTY_FORM); setError(''); setShowPwd(false); setFormSection('all'); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let payload = { ...form };
      // Combine phone_code + phone into full phone number
      payload.phone = `${form.phone_code} ${form.phone}`.trim();
      payload.zone_ids = (form.zone_ids || []).map(Number).filter(Boolean); // the main zone first
      payload.phone_code = form.phone_code;
      if (!payload.password) delete payload.password;
      else if (!selected) {
        // Same policy the server enforces for an admin-chosen password (blank = auto-generated)
        const pwError = passwordError(payload.password.trim(), t);
        if (pwError) { setError(pwError); return; }
      }
      // A section edit sends only its own fields: the server changes only what it is sent (editing the vehicle no longer
      // moves the zone or resets the status)
      if (selected && SECTION_FIELDS[formSection]) {
        payload = Object.fromEntries(SECTION_FIELDS[formSection].filter(k => k in payload).map(k => [k, payload[k]]));
      }
      const res = selected
        ? await api.put(`/drivers/${selected.id}`, payload)
        : await api.post('/drivers', payload);
      if (res.success) {
        // Show driver account credentials on new creation
        if (!selected && res.account) {
          setCopiedField(null);
          // The API reports whether the welcome email actually went out (older APIs: assume it did when an email was entered)
          setCredentialsModal({ ...res.account, mode: 'created', driverName: form.full_name, email: form.email || null, emailed: typeof res.emailed === 'boolean' ? res.emailed : !!form.email });
        }
        showToast(selected
          ? t('drivers.updated_toast', { name: form.full_name, defaultValue: '{{name}} updated' })
          : t('drivers.created_toast', { name: form.full_name, defaultValue: '{{name}} added' }));
        // The new email is already another Traseallo login, so the driver still signs in with the old one
        if (selected && (res.warnings || []).includes('LOGIN_EMAIL_IN_USE')) {
          showToast(t('drivers.login_email_in_use', 'Saved. That email is already used by another login, so the driver still signs in with the old one.'), 'warning');
        }
        closeForm();
        fetchDrivers();
        fetchHealth(true); // the new or changed driver's facts right away (not after the 15 second pause)
        refreshPlan(); // refresh plan usage counts
        dispatchPlanUpdate(); // notify sidebar plan badge
      } else if (res.upgrade_required) {
        closeForm();
        setShowUpgradeModal(true);
      } else {
        setError(res.message || t('drivers.save_failed', 'Could not save the driver. Please try again.'));
      }
    } catch { setError(t('drivers.network_error', 'Network error. Please try again.')); }
    finally { setSaving(false); }
  };

  const clearFilters = () => setFilters({ search: '', status: '', vehicle_type: '', zone: '', is_active: '', sort: 'status' });
  const hasFilters   = filters.search || filters.status || filters.vehicle_type || filters.zone || filters.is_active;

  /* Release 1.9a: tabs, counts and the Needs attention cards from the drivers shown and their facts */
  const healthMap = health?.drivers || {};
  const driverById = useMemo(() => new Map(drivers.map(d => [d.id, d])), [drivers]);
  const needsAttention = (d) => isActiveDriver(d) && (healthMap[d.id]?.attention?.length || 0) > 0;
  const tabTest = { all: isActiveDriver, road: onTheRoad, attention: needsAttention, inactive: (d) => !isActiveDriver(d) };
  const listTabs = [
    ['all', t('drivers.list.tab_all', 'All drivers'), visibleDrivers.filter(tabTest.all).length],
    ['road', t('drivers.list.tab_road', 'On the road now'), visibleDrivers.filter(tabTest.road).length],
    ['attention', t('drivers.list.tab_attention', 'Needs attention'), visibleDrivers.filter(tabTest.attention).length],
    ['joining', t('drivers.join.tab', 'Joining'), joiningCount],
    ['inactive', t('drivers.list.tab_inactive', 'Not active'), visibleDrivers.filter(tabTest.inactive).length],
  ];
  const listRows = sortDrivers(visibleDrivers.filter(tabTest[listTab] || tabTest.all), healthMap, sortBy);
  listRowsRef.current = listRows;
  const shownIds = new Set(visibleDrivers.map(d => d.id));
  const attentionItems = (health?.attention || []).filter(a => shownIds.has(a.driver_id) && isActiveDriver(driverById.get(a.driver_id) || {}));

  /* ══════════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════════ */
  return (
    <div className="page-container">

      {routeId ? (
        <DriverProfile driverId={routeId} refreshKey={drivers} currency={cur} resettingId={resettingId}
          onEdit={openEdit} onResetLogin={handleResetCredentials} onToggleActive={handleToggleActive}
          onMove={(d) => setMoveFor([d])} onRunSheet={(d) => setRunSheetFor(d.id)} onStatus={handleStatusChange} />
      ) : (
      <div className="drl">
      {/* ── Header (release 1.9a, Figma D1 234:2030) ── */}
      <div className="drl-head">
        <div>
          <h2>{t('drivers.title')}</h2>
          <p>{t('drivers.list.subtitle', 'Your team on the road: who is out, what they carry and how they are doing')}</p>
        </div>
        <div className="drl-head-actions">
          <button type="button" className="drl-btn icon" onClick={refreshAll} title={t('common.refresh')} aria-label={t('common.refresh')}>
            <Refresh width={16} height={16} />
          </button>
          <button type="button" className="drl-btn" onClick={() => setImportOpen(true)}>
            <Upload width={16} height={16} /> {t('drivers.list.import', 'Import')}
          </button>
          <button type="button" className="drl-btn" onClick={() => { setView('list'); setListTab('joining'); }}>
            {t('drivers.join.link_btn', 'Join link')}
          </button>
          <button type="button" className={`drl-btn primary${isAtUserLimit ? ' is-blocked' : ''}`} onClick={openNew}
            title={isAtUserLimit ? `User limit reached (${usage.active_users}/${usage.users_limit}). Upgrade to add more.` : ''}>
            <Plus width={16} height={16} /> {t('drivers.add_driver')}
          </button>
        </div>
      </div>

      {/* User limit warning banner */}
      {isAtUserLimit && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12,
          padding: '12px 20px', marginBottom: 16, gap: 12,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <XmarkCircle width={20} height={20} style={{ color: '#dc2626', flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 700, color: '#991b1b', fontSize: 14 }}>
                User limit reached ({usage.active_users}/{usage.users_limit})
              </div>
              <div style={{ fontSize: 12, color: '#b91c1c' }}>
                Drivers count as users. Upgrade your plan to add more drivers or users.
              </div>
            </div>
          </div>
          <button
            onClick={() => setShowUpgradeModal(true)}
            style={{
              background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8,
              padding: '8px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
              flexShrink: 0, whiteSpace: 'nowrap',
            }}
          >
            Upgrade Plan
          </button>
        </div>
      )}

      {/* ── Tabs and filters ── */}
      <div className="drl-bar">
        {view === 'list' ? (
          <div className="drl-tabs" role="tablist" aria-label={t('drivers.title')}>
            {listTabs.map(([k, label, n]) => (
              <button key={k} type="button" role="tab" aria-selected={listTab === k}
                className={`${listTab === k ? 'on' : ''}${k === 'attention' && n > 0 ? ' is-attn' : ''}`}
                onClick={() => { setListTab(k); setRowsShown(100); }}>
                {label} <span className="drl-count">{n}</span>
              </button>
            ))}
          </div>
        ) : <span />}
        <div className="drl-filters">
          {view === 'list' && listTab !== 'joining' && (
            <>
              <label className="drl-search">
                <Search width={15} height={15} aria-hidden="true" />
                <input ref={searchInputRef} type="text" placeholder={t('drivers.list.search_ph', 'Name, phone or plate')}
                  aria-label={t('drivers.search_placeholder')}
                  value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} />
                {filters.search && (
                  <button type="button" onClick={() => setFilters(f => ({ ...f, search: '' }))} title={t('common.clear')} aria-label={t('common.clear')}>
                    <XmarkCircle width={15} height={15} />
                  </button>
                )}
              </label>
              <select value={filters.zone} onChange={e => setFilters(f => ({ ...f, zone: e.target.value }))}
                aria-label={t('drivers.zone_filter', 'Zone')}>
                <option value="">{t('drivers.all_zones', 'All zones')}</option>
                <option value="none">{t('drivers.zone_history.no_zone', 'No zone')}</option>
                {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
              <select value={filters.vehicle_type} onChange={e => setFilters(f => ({ ...f, vehicle_type: e.target.value }))}
                aria-label={t('drivers.list.vehicle_filter', 'Vehicle')}>
                <option value="">{t('drivers.all_vehicles')}</option>
                {Object.entries(VEHICLE_META).map(([k, v]) => (
                  <option key={k} value={k}>{t(`drivers.vehicle.${k}`, { defaultValue: v.label })}</option>
                ))}
              </select>
              <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}
                aria-label={t('drivers.list.status_filter', 'Status')}>
                <option value="">{t('drivers.list.all_statuses', 'Any status')}</option>
                {Object.entries(STATUS_META).map(([k, m]) => (
                  <option key={k} value={k}>{t(`drivers.status.${k}`, { defaultValue: m.label })}</option>
                ))}
              </select>
            </>
          )}
          <div className="drl-viewtoggle" role="group" aria-label={t('drivers.view_label', 'View')}>
            <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>
              {t('drivers.list.view_list', 'List')}
            </button>
            <button type="button" className={view === 'zones' ? 'on' : ''} aria-pressed={view === 'zones'} onClick={() => setView('zones')}>
              {t('drivers.view_by_zone', 'By zone')}
            </button>
          </div>
          {slowNetwork && (
            <span className="drl-slow"><Clock width={12} height={12} /> {t('common.slow_network', { defaultValue: 'Slow network…' })}</span>
          )}
        </div>
      </div>

      {view === 'list' && listTab === 'joining' ? (
        <DriversJoining tenant={tenant} zones={zones} currency={cur} initialReq={joinReq} onChanged={() => { fetchJoining(); fetchDrivers(); fetchHealth(true); }} />
      ) : view === 'zones' ? (
        <ZoneBoard zones={zones}
          onMoved={(r) => { showToast(moveToastText(t, r), r.not_released ? 'warning' : 'success'); fetchDrivers(); }}
          onShowNoZone={() => { setFilters(f => ({ ...f, zone: 'none' })); setView('list'); }} />
      ) : (
        <>
        {/* Needs attention: cash over the limit, papers, a low rating this week (All and Needs attention tabs) */}
        {(listTab === 'all' || listTab === 'attention') && !loading && (
          <DriverAttention items={attentionItems} byId={driverById} health={healthMap} currency={health?.currency || cur} cashLimit={health?.cash_limit}
            onCollect={(d) => navigate(`/cod?driver=${d.id}`)} onOpen={(d, tab) => openView(d, tab)}
            onShowAll={() => { setListTab('attention'); setRowsShown(100); }} />
        )}
        {healthError && !loading && drivers.length > 0 && (
          <div className="drl-error" role="status">
            <span>{t('drivers.list.health_failed', 'Some columns did not load (today, on time, rating, cash, papers).')}</span>
            <button type="button" onClick={() => fetchHealth(true)}>{t('common.retry', 'Retry')}</button>
          </div>
        )}

        {/* F5 — bulk action bar (visible when something is selected) */}
        {selectedIds.length > 0 && (
          <div className="drv-bulk-bar">
            <span className="drv-bulk-count">
              {t('drivers.bulk_selected', { count: selectedIds.length, defaultValue: `${selectedIds.length} selected` })}
            </span>
            <button className="module-btn module-btn-outline on-light" onClick={selectAllVisible}>
              {t('drivers.select_all_visible', { defaultValue: 'Select all visible' })}
            </button>
            <button className="module-btn module-btn-outline on-light"
              onClick={() => setMoveFor(drivers.filter(d => selectedIds.includes(d.id)))}>
              <MapPin width={14} height={14} /> {t('drivers.move.title', 'Move to zone')}
            </button>
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 13, color: '#64748b' }}>{t('drivers.set_status_to', { defaultValue: 'Set status to' })}:</span>
            {Object.entries(STATUS_META).map(([k, m]) => (
              <button key={k} className="module-btn module-btn-outline"
                onClick={() => bulkSetStatus(k)}
                style={{ borderColor: m.color, color: m.color }}>
                {t(`drivers.status.${k}`, { defaultValue: m.label })}
              </button>
            ))}
            <button className="module-btn module-btn-outline on-light" onClick={clearSelection}>
              <Xmark width={14} height={14} /> {t('common.cancel')}
            </button>
          </div>
        )}

        {/* ── The list (cards on phones) ── */}
        {loading && drivers.length === 0 ? (
          <div className="drl-card" aria-busy="true">{[1, 2, 3, 4, 5, 6].map(i => <div key={i} className="drl-skel" />)}</div>
        ) : (loadError && drivers.length === 0) ? (
          <div className="ord-empty" role="alert">
            <div className="ord-empty-icon" style={{ color: '#dc2626' }}><WarningTriangle width={48} height={48} /></div>
            <h3>{t('drivers.load_failed_title', 'Drivers didn’t load')}</h3>
            <p>{loadError}</p>
            <button className="module-btn module-btn-primary" onClick={fetchDrivers}>
              <Refresh width={16} height={16} /> {t('common.retry', 'Retry')}
            </button>
          </div>
        ) : drivers.length === 0 && !hasFilters ? (
          <DriversEmpty kind="first" onAdd={openNew} onImport={() => setImportOpen(true)} />
        ) : listRows.length === 0 ? (
          <div className="drl-card"><DriversEmpty kind={hasFilters ? 'filtered' : listTab} onClear={clearFilters} /></div>
        ) : (
          <DriversTable rows={listRows.slice(0, rowsShown)} health={healthMap} currency={health?.currency || cur}
            sort={sortBy} onSort={(k) => setSortBy(sb => (sb?.key === k ? (sb.dir === 'desc' ? { key: k, dir: 'asc' } : null) : { key: k, dir: k === 'name' ? 'asc' : 'desc' }))}
            selectedIds={selectedIds} onToggle={toggleSelected} onToggleAll={(ids) => setSelectedIds(ids)}
            onOpen={(d, tab) => openView(d, tab)} onEdit={openEdit} onMove={(d) => setMoveFor([d])} onRunSheet={(d) => setRunSheetFor(d.id)}
            onStatus={handleStatusChange}
            statusOptions={Object.entries(STATUS_META).map(([k, m]) => [k, t(`drivers.status.${k}`, { defaultValue: m.label })])}
            footer={listRows.length > rowsShown ? (
              <div className="drl-more">
                <span>{t('drivers.list.more_rows', { n: listRows.length - rowsShown, defaultValue: '{{n}} more drivers' })}</span>
                <button type="button" className="drl-btn" onClick={() => setRowsShown(listRows.length)}>{t('drivers.list.show_all', 'Show all')}</button>
              </div>
            ) : null} />
        )}
        </>
      )}
      </div>
      )}

      {importOpen && (
        <UploadOrdersWindow open={importOpen} initialTab="drivers" isAdmin={user?.role === 'admin'}
          onClose={() => { setImportOpen(false); refreshAll(); }} onDone={() => refreshAll()} />
      )}

      {/* ══════════════════════════════════════════════════════════
         DRIVER DETAIL DRAWER
         ══════════════════════════════════════════════════════════ */}
      {viewDriver && (
        <div className="modal-overlay" onClick={() => setViewDriver(null)}>
          <div className="ord-drawer drv-drawer" onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div className="ord-drawer-header drv-drawer-hero">
              <DriverAvatar driver={viewDriver} size={56} />
              <div className="drv-drawer-hero-text">
                <h3>{viewDriver.full_name}</h3>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <StatusBadge status={viewDriver.status} size="sm" />
                  {healthMap[viewDriver.id] && <span className="drl-tokens"><RatingStars rating={healthMap[viewDriver.id].rating} /></span>}
                  {viewDriver.vehicle_type && (
                    <span className="drv-tag vehicle" style={{
                      background: (VEHICLE_META[viewDriver.vehicle_type]?.color || '#666') + '18',
                      color: VEHICLE_META[viewDriver.vehicle_type]?.color || '#666', fontSize: 12
                    }}>
                      {(() => { const VIcon = VEHICLE_META[viewDriver.vehicle_type]?.Icon; return VIcon ? <VIcon width={13} height={13} /> : null; })()} {t(`drivers.vehicle.${viewDriver.vehicle_type}`, { defaultValue: VEHICLE_META[viewDriver.vehicle_type]?.label })}
                    </span>
                  )}
                </div>
              </div>
              <button className="modal-close" onClick={() => setViewDriver(null)} title={t('common.close')} aria-label={t('common.close')}>
                <Xmark width={18} height={18} />
              </button>
            </div>

            {/* Tabs */}
            <div className="drv-tabs">
              <button className={`drv-tab ${activeTab === 'profile' ? 'active' : ''}`}
                onClick={() => setActiveTab('profile')}>
                <User width={14} height={14} /> {t('drivers.tab_profile')}
              </button>
              <button className={`drv-tab ${activeTab === 'reviews' ? 'active' : ''}`}
                onClick={() => setActiveTab('reviews')}>
                <Star width={14} height={14} /> {t('drivers.reviews.tab', 'Reviews')}
                {healthMap[viewDriver.id]?.rating?.count > 0 && <span className="drv-tab-badge">{healthMap[viewDriver.id].rating.count}</span>}
              </button>
              <button className={`drv-tab ${activeTab === 'orders' ? 'active' : ''}`}
                onClick={() => setActiveTab('orders')}>
                <Package width={14} height={14} />
                {t('drivers.tab_orders')}
                {viewDetail?.recent_orders?.length > 0 && (
                  <span className="drv-tab-badge">{viewDetail.recent_orders.length}</span>
                )}
              </button>
            </div>

            {/* Body */}
            <div className="ord-drawer-body">
              {detailLoading ? (
                <div className="drv-detail-loading">
                  <div className="skeleton-pulse" style={{ height: 80, borderRadius: 12, marginBottom: 12 }} />
                  <div className="skeleton-pulse" style={{ height: 120, borderRadius: 12, marginBottom: 12 }} />
                  <div className="skeleton-pulse" style={{ height: 60, borderRadius: 12 }} />
                </div>
              ) : activeTab === 'reviews' ? (
                <DriverReviews driverId={viewDriver.id} />
              ) : activeTab === 'profile' ? (
                <>
                  {/* Performance metrics */}
                  <div className="ord-view-section">
                    <div className="drv-perf-row">
                      <div className="drv-perf-card" style={{ '--accent': '#244066' }}>
                        <div className="drv-perf-val">{viewDetail?.total_deliveries || viewDetail?.total_orders || 0}</div>
                        <div className="drv-perf-lbl">{t('drivers.total_deliveries')}</div>
                      </div>
                      <div className="drv-perf-card" style={{ '--accent': '#0369a1' }}>
                        <div className="drv-perf-val">{viewDetail?.orders_today || 0}</div>
                        <div className="drv-perf-lbl">{t('drivers.metric_today')}</div>
                      </div>
                      <div className="drv-perf-card" style={{ '--accent': '#16a34a' }}>
                        <div className="drv-perf-val">
                          {fmtPct(viewDetail?.delivered_orders, viewDetail?.total_orders)}
                        </div>
                        <div className="drv-perf-lbl">{t('drivers.metric_success_rate')}</div>
                      </div>
                      <div className="drv-perf-card" style={{ '--accent': '#d97706' }}>
                        <div className="drv-perf-val">{fmtAED(viewDetail?.total_earned)}</div>
                        <div className="drv-perf-lbl">{t('drivers.earned')}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                      <StarRating value={viewDetail?.rating} count={viewDetail?.rating_count} />
                      {viewDetail?.last_ping && (
                        <span className="drv-ping-chip">
                          <Gps width={12} height={12} /> {fmtPing(viewDetail.last_ping)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Contact */}
                  <div className="ord-view-section">
                    <div className="ord-view-section-title"><User width={14} height={14} /> {t('drivers.contact')}</div>
                    <div className="ord-view-card">
                      {(viewDriver.username || viewDetail?.username) && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('drivers.credentials.username')}</span>
                          <span className="ord-view-value" style={{ fontFamily: 'monospace', fontWeight: 600 }}>{viewDriver.username || viewDetail?.username}</span>
                        </div>
                      )}
                      {!(viewDriver.is_active === 0 || viewDriver.is_active === false) && (
                        <div className="ord-view-row" style={{ alignItems: 'center' }}>
                          <span className="ord-view-label">{t('drivers.reset_login.label', 'Login')}</span>
                          <span className="ord-view-value" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                            <button type="button" className="module-btn module-btn-outline"
                              style={{ padding: '4px 10px', fontSize: 12, color: '#ea580c', borderColor: '#fed7aa' }}
                              disabled={resettingId === viewDriver.id}
                              onClick={() => handleResetCredentials(viewDriver)}>
                              <KeyIcon width={13} height={13} />
                              {resettingId === viewDriver.id
                                ? t('common.loading')
                                : viewDriver.email ? t('drivers.reset_login.resend', 'Resend credentials') : t('drivers.reset_login.action', 'Reset login')}
                            </button>
                            <span style={{ fontSize: 11, color: 'var(--gray-500)', fontWeight: 400 }}>
                              {t('drivers.reset_login.anytime', 'Lost the password? You can reset it any time.')}
                            </span>
                          </span>
                        </div>
                      )}
                      <div className="ord-view-row">
                        <span className="ord-view-label">{t('common.phone')}</span>
                        <a href={`tel:${viewDriver.phone}`} className="ord-view-value link">{viewDriver.phone}</a>
                      </div>
                      {viewDriver.email && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('common.email')}</span>
                          <span className="ord-view-value">{viewDriver.email}</span>
                        </div>
                      )}
                      {viewDriver.national_id && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t("drivers.national_id")}</span>
                          <span className="ord-view-value">{viewDriver.national_id}</span>
                        </div>
                      )}
                      {viewDriver.joined_at && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('drivers.joined_label')}</span>
                          <span className="ord-view-value">{fmtDate(viewDriver.joined_at)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Vehicle */}
                  <div className="ord-view-section">
                    <div className="ord-view-section-title">
                      {(() => { const VIcon = VEHICLE_META[viewDriver.vehicle_type]?.Icon || Car; return <VIcon width={14} height={14} />; })()} {t('drivers.vehicle_section')}
                    </div>
                    <div className="ord-view-card">
                      <div className="ord-view-row">
                        <span className="ord-view-label">{t('drivers.type')}</span>
                        <span className="ord-view-value bold">{t(`drivers.vehicle.${viewDriver.vehicle_type}`, { defaultValue: VEHICLE_META[viewDriver.vehicle_type]?.label || viewDriver.vehicle_type })}</span>
                      </div>
                      {viewDriver.vehicle_plate && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('drivers.plate')}</span>
                          <span className="ord-view-value drv-plate">{viewDriver.vehicle_plate}</span>
                        </div>
                      )}
                      {viewDriver.vehicle_model && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('drivers.vehicle_model')}</span>
                          <span className="ord-view-value">{viewDriver.vehicle_model}</span>
                        </div>
                      )}
                      {viewDriver.vehicle_color && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('drivers.vehicle_color')}</span>
                          <span className="ord-view-value">{viewDriver.vehicle_color}</span>
                        </div>
                      )}
                      {viewDriver.license_number && (
                        <div className="ord-view-row">
                          <span className="ord-view-label">{t('drivers.license_hash')}</span>
                          <span className="ord-view-value">{viewDriver.license_number}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Zone + Last Location */}
                  <div className="ord-view-section">
                    <div className="ord-view-section-title"><MapPin width={14} height={14} /> Location</div>
                    <div className="ord-view-card" style={{ marginBottom: 8 }}>
                      <div className="ord-view-row dz-zone-row">
                        <span className="ord-view-label">{t("drivers.assigned_zone")}</span>
                        <span className="ord-view-value bold">{viewDriver.zone_name || t('drivers.no_zone_assigned')}</span>
                        {!(viewDriver.is_active === 0 || viewDriver.is_active === false) && (
                          <button type="button" className="module-btn module-btn-outline on-light" onClick={() => setMoveFor([viewDriver])}>
                            {t('drivers.move.title', 'Move to zone')}
                          </button>
                        )}
                      </div>
                      {viewDriver.return_at && (
                        <p className="dz-note">{t('drivers.move.cover_now', {
                          time: fmtServerDateTime(viewDriver.return_at, 'en-AE'), zone: viewDriver.return_zone_name || t('drivers.zone_history.no_zone', 'No zone'),
                          defaultValue: 'On cover until {{time}}, then back to {{zone}}',
                        })}</p>
                      )}
                    </div>
                    {viewDetail?.last_lat && viewDetail?.last_lng && (
                      <div className="ord-view-map">
                        <MapView
                          markers={[{
                            lat: parseFloat(viewDetail.last_lat),
                            lng: parseFloat(viewDetail.last_lng),
                            type: 'driver',
                            label: viewDriver.full_name,
                            popup: (
                              <div style={{ minWidth: 180, fontFamily: 'Inter, system-ui, sans-serif', fontSize: '0.82rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontWeight: 700, fontSize: '0.9rem' }}>
                                  <span style={{ width: 28, height: 28, borderRadius: '50%', background: '#16a34a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.75rem' }}>
                                    {viewDriver.full_name?.charAt(0)}
                                  </span>
                                  {viewDriver.full_name}
                                </div>
                                {viewDriver.vehicle_type && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#374151', marginTop: 4 }}>
                                    <DeliveryTruck width={14} height={14} style={{ flexShrink: 0 }} />
                                    <span style={{ textTransform: 'capitalize' }}>{viewDriver.vehicle_type}</span>
                                    <span style={{ color: '#9ca3af' }}>•</span>
                                    <span style={{ fontFamily: 'monospace', fontWeight: 600, background: '#f3f4f6', padding: '1px 6px', borderRadius: 4 }}>{viewDriver.vehicle_plate || '—'}</span>
                                  </div>
                                )}
                                {viewDetail.last_ping && (
                                  <div style={{ marginTop: 6, color: '#6b7280', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <MapPin width={11} height={11} /> Last ping: {fmtPing(viewDetail.last_ping)}
                                  </div>
                                )}
                              </div>
                            )
                          }]}
                          height={160} zoom={14} />
                      </div>
                    )}
                  </div>

                  <ZoneHistory driverId={viewDriver.id} refreshKey={zoneHistoryKey} />

                  {/* Notes */}
                  {viewDriver.notes && (
                    <div className="ord-view-section">
                      <div className="ord-view-card subtle">
                        <div className="ord-view-row" style={{ alignItems: 'flex-start' }}>
                          <span className="ord-view-label">{t('common.notes')}</span>
                          <span className="ord-view-value" style={{ whiteSpace: 'pre-wrap' }}>{viewDriver.notes}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* ── Orders Tab ── */
                <div className="ord-view-section">
                  {!viewDetail?.recent_orders?.length ? (
                    <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--gray-500)' }}>
                      <Package width={36} height={36} style={{ marginBottom: 8 }} />
                      <p>{t("drivers.no_orders_yet")}</p>
                    </div>
                  ) : (
                    <div className="drv-orders-list">
                      {viewDetail.recent_orders.map(o => {
                        const ms = miniStatus[o.status] || miniStatus.pending;
                        return (
                          <div key={o.id} className="drv-order-row">
                            <div className="drv-order-num">{o.order_number}</div>
                            <div className="drv-order-recipient">{o.recipient_name}</div>
                            <div className="drv-order-emirate">{o.recipient_emirate}</div>
                            <span className="drv-mini-badge"
                              style={{ background: ms.bg, color: ms.color }}>
                              {o.status.replace(/_/g, ' ')}
                            </span>
                            <div className="drv-order-fee">{fmtAED(o.delivery_fee)}</div>
                            <div className="drv-order-date">
                              <div>{fmtDate(o.created_at)}</div>
                              {o.delivered_at && (
                                <div style={{ fontSize:10, color:'#10b981', fontWeight:600, marginTop:1 }}>
                                  ✓ {fmtDate(o.delivered_at)}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="ord-drawer-footer">
              <button className="module-btn module-btn-outline drv-deactivate"
                onClick={() => handleToggleActive(viewDriver)}
                style={{ color: !viewDriver.is_active ? '#16a34a' : '#dc2626',
                         borderColor: !viewDriver.is_active ? '#bbf7d0' : '#fecaca' }}>
                {!viewDriver.is_active ? <><Check width={14} height={14} /> {t('drivers.activate')}</> : <><Prohibition width={14} height={14} /> {t('drivers.deactivate')}</>}
              </button>
              <div className="drv-drawer-actions">
                <button className="module-btn module-btn-outline on-light" onClick={() => setViewDriver(null)}>{t('common.close')}</button>
                {/* Their pickups and deliveries with commissions (Driver Earnings › Statements) */}
                <button className="module-btn module-btn-outline on-light"
                  onClick={() => navigate(`/driver-earnings?tab=statements&driver=${viewDriver.id}`)}>
                  {t('drivers.statement', 'Statement')}
                </button>
                {/* Their orders for a day, printed for the driver to take */}
                <button className="module-btn module-btn-outline on-light" onClick={() => setRunSheetFor(viewDriver.id)}>
                  <Notes width={14} height={14} /> {t('runSheet.button', 'Run sheet')}
                </button>
                <button className="module-btn module-btn-primary"
                  onClick={() => { setViewDriver(null); openEdit(viewDriver); }}>
                  <EditPencil width={14} height={14} /> {t('drivers.edit_driver')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* A driver's run sheet for a day */}
      {runSheetFor && (
        <RunSheetDialog open initialDriverId={runSheetFor} onClose={() => setRunSheetFor(null)} />
      )}

      {/* Add or edit: the sheet (Nov 14 2026; full screen since Nov 17), the whole form or one section */}
      {showForm && (
        <DriverSheet mode={selected ? 'edit' : 'new'} section={formSection} driverName={selected?.full_name || ''}
          form={form} setForm={setForm} zones={zones} saving={saving} error={error} showPwd={showPwd} setShowPwd={setShowPwd}
          zoneNames={selected?.zone_ids ? Object.fromEntries(selected.zone_ids.map((z, i) => [z, selected.zone_names?.[i]]).filter(([, n]) => n)) : {}}
          onSubmit={handleSubmit} onClose={() => { if (!saving) closeForm(); }} />
      )}

      {/* ── Driver Credentials Modal ── */}
      {credentialsModal && (
        <div
          onClick={() => setCredentialsModal(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(10,18,35,0.72)',
            backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '20px',
            animation: 'cred-fade-in 0.22s ease',
          }}
        >
          <style>{`
            @keyframes cred-fade-in { from { opacity:0 } to { opacity:1 } }
            @keyframes cred-slide-up { from { opacity:0; transform:translateY(28px) scale(0.97) } to { opacity:1; transform:translateY(0) scale(1) } }
            @keyframes cred-ring-pulse { 0%,100% { transform:scale(1); opacity:0.35 } 50% { transform:scale(1.18); opacity:0.12 } }
            @keyframes cred-check-pop { 0% { transform:scale(0) } 60% { transform:scale(1.15) } 100% { transform:scale(1) } }
            @keyframes cred-shimmer { 0% { background-position:-200% 0 } 100% { background-position:200% 0 } }
            .cred-row-copy:hover { background: rgba(36,64,102,0.08) !important; }
            .cred-btn-copy:hover { background: #1e3a5f !important; }
            .cred-btn-close:hover { background: #f1f5f9 !important; border-color: #cbd5e1 !important; }
          `}</style>

          <div
            onClick={e => e.stopPropagation()}
            role="dialog" aria-modal="true" aria-labelledby="drv-cred-title"
            style={{
              width: '100%', maxWidth: 420,
              background: '#fff',
              borderRadius: 24,
              overflow: 'hidden',
              boxShadow: '0 32px 80px rgba(0,0,0,0.35), 0 8px 24px rgba(0,0,0,0.12)',
              animation: 'cred-slide-up 0.3s cubic-bezier(0.34,1.36,0.64,1)',
            }}
          >
            {/* ── Gradient header ── */}
            <div style={{
              background: 'linear-gradient(135deg, #0d2137 0%, #1a3d5c 50%, #0f4c2a 100%)',
              padding: '36px 28px 28px',
              textAlign: 'center',
              position: 'relative',
              overflow: 'hidden',
            }}>
              {/* Decorative orbs */}
              <div style={{ position:'absolute', top:-40, right:-40, width:160, height:160, borderRadius:'50%', background:'rgba(34,197,94,0.12)', pointerEvents:'none' }} />
              <div style={{ position:'absolute', bottom:-30, left:-30, width:120, height:120, borderRadius:'50%', background:'rgba(36,64,102,0.25)', pointerEvents:'none' }} />

              {/* Truck + check icon combo */}
              <div style={{ position:'relative', display:'inline-flex', alignItems:'center', justifyContent:'center', marginBottom:16 }}>
                {/* Pulsing ring */}
                <div style={{
                  position:'absolute', width:84, height:84, borderRadius:'50%',
                  border:'2px solid rgba(34,197,94,0.4)',
                  animation:'cred-ring-pulse 2s ease-in-out infinite',
                }} />
                <div style={{
                  position:'absolute', width:68, height:68, borderRadius:'50%',
                  border:'2px solid rgba(34,197,94,0.25)',
                  animation:'cred-ring-pulse 2s ease-in-out infinite 0.4s',
                }} />
                {/* Main icon circle */}
                <div style={{
                  width:58, height:58, borderRadius:'50%',
                  background:'linear-gradient(135deg, #16a34a, #22c55e)',
                  display:'flex', alignItems:'center', justifyContent:'center',
                  boxShadow:'0 8px 24px rgba(34,197,94,0.45)',
                  animation:'cred-check-pop 0.5s cubic-bezier(0.34,1.36,0.64,1) 0.1s both',
                  position:'relative', zIndex:1,
                }}>
                  <Check width={28} height={28} color="#fff" strokeWidth={2.5} />
                </div>
                {/* Mini truck badge */}
                <div style={{
                  position:'absolute', bottom:-2, right:-4,
                  width:24, height:24, borderRadius:'50%',
                  background:'#f97316',
                  display:'flex', alignItems:'center', justifyContent:'center',
                  border:'2px solid #fff',
                  boxShadow:'0 2px 8px rgba(249,115,22,0.5)',
                  zIndex:2,
                }}>
                  <DeliveryTruck width={12} height={12} color="#fff" />
                </div>
              </div>

              <h3 id="drv-cred-title" style={{ margin:0, fontSize:'1.3rem', fontWeight:800, color:'#fff', letterSpacing:'-0.02em' }}>
                {credentialsModal.mode === 'reset'
                  ? t('drivers.credentials.reset_title', 'New login created')
                  : t('drivers.credentials.title')}
              </h3>
              <p style={{ margin:'6px 0 0', color:'rgba(255,255,255,0.62)', fontSize:'0.83rem', fontWeight:500 }}>
                {credentialsModal.mode === 'reset'
                  ? t('drivers.credentials.reset_subtitle', { name: credentialsModal.driverName || '', defaultValue: 'For {{name}} — the old password no longer works' })
                  : credentialsModal.isDefault
                    ? t('drivers.credentials.default_password')
                    : t('drivers.credentials.custom_password')}
              </p>
            </div>

            {/* ── Credential rows ── */}
            <div style={{ padding:'24px 24px 20px' }}>

              {[
                { field: 'username', label: t('drivers.credentials.username'), value: credentialsModal.username, rowBg: '#f8fafc', rowBorder: '#e2e8f0', labelColor: 'var(--gray-500)', btnBg: '#e2e8f0', btnColor: '#64748b', spacing: '0.03em', mb: 10 },
                { field: 'password', label: t('drivers.credentials.password'), value: credentialsModal.password, rowBg: 'linear-gradient(135deg, #fff7ed, #fff)', rowBorder: '#fed7aa', labelColor: '#f97316', btnBg: '#fed7aa', btnColor: '#f97316', spacing: '0.05em', mb: 14 },
              ].map(r => (
                <div key={r.field} style={{
                  display:'flex', alignItems:'center', justifyContent:'space-between', gap: 10,
                  padding:'13px 14px', borderRadius:14, marginBottom: r.mb,
                  background: r.rowBg, border:`1.5px solid ${r.rowBorder}`,
                }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize:10, fontWeight:700, color: r.labelColor, textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:3 }}>
                      {r.label}
                    </div>
                    <div style={{ fontSize:'1rem', fontWeight:700, fontFamily:'monospace', color:'#0f172a', letterSpacing: r.spacing, wordBreak: 'break-all', userSelect: 'all' }}>
                      {r.value}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cred-row-copy"
                    onClick={() => copyCredential(r.field, r.value)}
                    title={t('drivers.credentials.copy_field', { field: r.label, defaultValue: 'Copy {{field}}' })}
                    aria-label={t('drivers.credentials.copy_field', { field: r.label, defaultValue: 'Copy {{field}}' })}
                    style={{
                      display:'inline-flex', alignItems:'center', gap: 5, flexShrink: 0,
                      padding: '6px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                      background: copiedField === r.field ? '#dcfce7' : r.btnBg,
                      color: copiedField === r.field ? '#16a34a' : r.btnColor,
                      fontSize: 12, fontWeight: 700, transition: 'background 0.15s',
                    }}
                  >
                    {copiedField === r.field
                      ? <><Check width={13} height={13} /> {t('common.copied')}</>
                      : <><Copy width={13} height={13} /> {t('common.copy')}</>}
                  </button>
                </div>
              ))}

              {/* Emailed to driver / no email on file */}
              {credentialsModal.emailed ? (
                <div role="status" style={{
                  display:'flex', gap:8, alignItems:'center', marginBottom:12,
                  padding:'9px 12px', borderRadius:12, background:'#f0fdf4', border:'1px solid #bbf7d0',
                  color:'#166534', fontSize:'0.8rem', fontWeight:600,
                }}>
                  <Mail width={15} height={15} style={{ flexShrink: 0 }} />
                  <span>
                    {credentialsModal.email
                      ? t('drivers.credentials.emailed_to', { email: credentialsModal.email, defaultValue: 'Emailed to driver at {{email}}' })
                      : t('drivers.credentials.emailed', 'Emailed to driver')}
                  </span>
                </div>
              ) : (
                <div style={{
                  display:'flex', gap:8, alignItems:'center', marginBottom:12,
                  padding:'9px 12px', borderRadius:12, background:'#f8fafc', border:'1px solid #e2e8f0',
                  color:'#475569', fontSize:'0.8rem', fontWeight:500,
                }}>
                  <Mail width={15} height={15} style={{ flexShrink: 0, color: '#94a3b8' }} />
                  <span>
                    {credentialsModal.email
                      ? t('drivers.credentials.not_emailed', "Couldn't email these details — share them with the driver securely.")
                      : t('drivers.credentials.no_email', 'No email on file — share these details with the driver securely.')}
                  </span>
                </div>
              )}

              {/* Warning strip */}
              {credentialsModal.isDefault && credentialsModal.mode !== 'reset' && (
                <div style={{
                  background:'linear-gradient(135deg, #fff7ed, #fef3c7)',
                  border:'1px solid #fde68a', borderRadius:12,
                  padding:'10px 14px', display:'flex', gap:10, alignItems:'flex-start',
                  marginBottom:12,
                }}>
                  <span style={{ fontSize:16, flexShrink:0, marginTop:1 }}><KeyIcon width={16} height={16} /></span>
                  <p style={{ margin:0, fontSize:'0.78rem', color:'#92400e', lineHeight:1.55, fontWeight:500 }}>
                    {t('drivers.credentials.warning')}
                  </p>
                </div>
              )}

              {/* Shown once — but can be reset any time */}
              <p style={{ margin:'0 0 16px', fontSize:'0.76rem', color:'#64748b', lineHeight:1.5, display:'flex', gap:6, alignItems:'flex-start' }}>
                <InfoCircle width={14} height={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{t('drivers.credentials.reset_anytime', "The password is shown only once. If it's lost, reset the login any time from the driver's card (key icon) or their profile.")}</span>
              </p>

              {/* Copy & Close button */}
              <button
                className="cred-btn-copy"
                onClick={() => {
                  const text = `${t('drivers.credentials.username')}: ${credentialsModal.username}\n${t('drivers.credentials.password')}: ${credentialsModal.password}`;
                  const copied = navigator.clipboard?.writeText(text);
                  if (!copied) { showToast(t('drivers.credentials.copy_failed', 'Could not copy — select the text and copy it manually.'), 'error'); return; }
                  copied
                    .then(() => { showToast(t('drivers.credentials.copied_toast', 'Login details copied')); setCredentialsModal(null); })
                    .catch(() => showToast(t('drivers.credentials.copy_failed', 'Could not copy — select the text and copy it manually.'), 'error'));
                }}
                style={{
                  width:'100%', padding:'13px',
                  background:'linear-gradient(135deg, #244066, #1a3d5c)',
                  color:'#fff', border:'none', borderRadius:14,
                  fontSize:'0.9rem', fontWeight:700, cursor:'pointer',
                  display:'flex', alignItems:'center', justifyContent:'center', gap:8,
                  boxShadow:'0 4px 16px rgba(36,64,102,0.35)',
                  transition:'background 0.15s',
                }}
              >
                <Copy width={15} height={15} /> {t('drivers.credentials.copy_close')}
              </button>

              {/* Close only */}
              <button
                className="cred-btn-close"
                onClick={() => setCredentialsModal(null)}
                style={{
                  width:'100%', padding:'11px',
                  background:'transparent', color:'#64748b',
                  border:'1.5px solid #e2e8f0', borderRadius:14,
                  fontSize:'0.85rem', fontWeight:600, cursor:'pointer',
                  marginTop:8, transition:'background 0.15s, border-color 0.15s',
                }}
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Upgrade Modal ── */}
      {showUpgradeModal && (
        <UpgradeModal
          onClose={() => setShowUpgradeModal(false)}
          reason="limit_users"
        />
      )}

      {/* F1 — confirm dangerous status flips (e.g. busy driver → offline mid-shift) */}
      {confirmStatus && (
        <DriverConfirmDialog
          tone="warning"
          icon={WarningTriangle}
          title={t('drivers.confirm_status_title', { defaultValue: 'Confirm status change' })}
          driver={confirmStatus.driver}
          confirmLabel={t('drivers.confirm_status_proceed', { defaultValue: 'Proceed anyway' })}
          danger
          busy={confirmBusy}
          onCancel={() => !confirmBusy && setConfirmStatus(null)}
          onConfirm={async () => {
            setConfirmBusy(true);
            try { await confirmStatusChange(true); } finally { setConfirmBusy(false); }
          }}
        >
          <div className="drv-confirm-flip">
            <StatusBadge status={confirmStatus.driver.status} />
            <NavArrowRight className="drv-confirm-flip-arrow" width={16} height={16} aria-hidden="true" />
            <StatusBadge status={confirmStatus.newStatus} />
          </div>
          <p>
            <strong>{confirmStatus.driver.full_name}</strong>
            {' '}{t('drivers.confirm_status_currently', { defaultValue: 'is currently' })}{' '}
            <strong>{t(`drivers.status.${confirmStatus.driver.status}`, { defaultValue: confirmStatus.driver.status })}</strong>
            {confirmStatus.driver.active_orders > 0 && (
              <> {t('drivers.confirm_status_with_orders', {
                count: confirmStatus.driver.active_orders,
                defaultValue: `with ${confirmStatus.driver.active_orders} active order(s)`,
              })}</>
            )}.
          </p>
          <p className="drv-confirm-note">
            <WarningTriangle width={15} height={15} aria-hidden="true" />
            <span>{t('drivers.confirm_status_warning', {
              defaultValue: 'Setting status to offline will block new assignments. Active orders will not be reassigned automatically.',
            })}</span>
          </p>
        </DriverConfirmDialog>
      )}

      {/* Generic confirm (deactivate driver, reset login) */}
      {confirmAction && (
        <DriverConfirmDialog
          tone={confirmAction.danger ? 'danger' : 'key'}
          icon={confirmAction.danger ? Prohibition : KeyIcon}
          title={confirmAction.title}
          driver={confirmAction.driver}
          confirmLabel={confirmAction.confirmLabel}
          danger={confirmAction.danger}
          busy={confirmBusy}
          onCancel={() => !confirmBusy && setConfirmAction(null)}
          onConfirm={runConfirmAction}
        >
          <p>{confirmAction.message}</p>
        </DriverConfirmDialog>
      )}

      <MoveZoneDialog open={!!moveFor} drivers={moveFor || []} zones={zones}
        onClose={() => setMoveFor(null)} onMoved={handleZoneMoved} />

      <Toast toasts={toasts} />
      <style>{`
        .drv-avail-hint {
          display: flex; align-items: center; gap: 5px; margin: 6px 0 0; padding: 4px 8px;
          border-radius: 8px; font-size: 11px; font-weight: 600; line-height: 1.35;
        }
      `}</style>
    </div>
  );
}
