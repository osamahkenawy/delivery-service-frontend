import { Fragment, useState, useEffect, useCallback, useRef, useMemo, useContext } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { phoneProblem } from '../lib/phone';
import {
  Package, Plus, Search, EditPencil, Trash, Eye, DeliveryTruck,
  Check, Xmark, NavArrowRight, NavArrowLeft, Filter, Copy, Mail,
  Clock, MapPin, User, Phone, Building, Download, ArrowRight,
  WarningTriangle, CheckCircle, StatsUpSquare, Wallet,
  DollarCircle, Calendar, Box3dPoint, Hashtag,
  CreditCard, Weight, Prohibition, Refresh, Group, OpenNewWindow, ShareAndroid,
  ScanBarcode, Printer, InfoCircle, Notes, City, Map as MapIcon, Garage,
} from 'iconoir-react';
import api from '../lib/api';
import { TableSkeleton } from '../components/Loader';
import usePlanUsage, { dispatchPlanUpdate } from '../hooks/usePlanUsage';
import UpgradeModal from '../components/dashboard/UpgradeModal';
import PhoneInput, { getPhoneCodeForCountry, loadCountries, PHONE_CODES } from '../components/PhoneInput';
import JsBarcode from 'jsbarcode';
import Toast, { useToast } from '../components/Toast';
import useStatusTransitions, { TERMINAL_STATUSES } from '../hooks/useStatusTransitions';
import OrderStatusConfirm from '../components/OrderStatusConfirm';
import FailureReasonModal from '../components/FailureReasonModal';
import useModalA11y from '../hooks/useModalA11y';
import { classifyDriver } from '../lib/driverAvailability';
import { useConfirm } from '../components/ConfirmDialog';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AuthContext } from '../context/AuthContext';
import { fmtServerDay, fmtServerTime } from '../lib/dates';
import { joinAddress, cleanAddress } from '../lib/address';
import { fmtCurrency } from '../utils/currency';
import { getRegions, getRegionLabel, getCountryCenter, regionLabelFor, regionDisplayName, matchRegion, placeCountry, countryDisplayName } from '../lib/regions';
import { detectZoneAt, isZoneActive, zoneColor } from '../lib/zoneGeo';
import { isValidEmail } from '../lib/validation';
import useZoneCountries from '../hooks/useZoneCountries';
import OrderLocationMap from '../components/orders/OrderLocationMap';
import AddressSearch from '../components/orders/AddressSearch';
import NewOrderSheet from '../components/orders/NewOrderSheet';
import ClientSearchSelect from '../components/ClientSearchSelect';
import WarehousePicker, { useWarehouses, reloadWarehouses } from '../components/warehouses/WarehousePicker';
import { usePickupPlaces, placeById, reloadPickupPlaces } from '../components/warehouses/pickupPlaces';
import { companyDay, dayLabel } from '../components/assign/DayField';
import BulkOrderBar from '../components/orders/BulkOrderBar';
import DriverPickerModal from '../components/orders/DriverPickerModal';
import '../components/orders/OrderWizard.css';

/* Fix leaflet marker icon paths (Vite) */
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

/* ══════════════════════════════════════════════════════════════
   CONSTANTS
   ══════════════════════════════════════════════════════════════ */
const STATUS_META = {
  pending:    { label:'Pending',    bg:'#fef3c7', color:'#d97706', icon: Clock },
  confirmed:  { label:'Confirmed',  bg:'#dbeafe', color:'#2563eb', icon: Check },
  pickup_assigned: { label:'Assigned Pickup', bg:'#f3e8ff', color:'#7e22ce', icon: User },
  assigned:   { label:'Assigned',   bg:'#ede9fe', color:'#7c3aed', icon: User },
  accepted:   { label:'Accepted',   bg:'#e0e7ff', color:'#1565C0', icon: Check },
  picked_up:  { label:'Picked Up',  bg:'#fce7f3', color:'#be185d', icon: Package },
  in_transit: { label:'In Transit', bg:'#e0f2fe', color:'#0369a1', icon: DeliveryTruck },
  delivery_assigned: { label:'Assigned Delivery', bg:'#e0e7ff', color:'#4338ca', icon: User },
  out_for_delivery: { label:'Out for Delivery', bg:'#ffedd5', color:'#c2410c', icon: DeliveryTruck },
  delivered:  { label:'Delivered',  bg:'#dcfce7', color:'#16a34a', icon: Check },
  failed:     { label:'Failed',     bg:'#fee2e2', color:'#dc2626', icon: Xmark },
  returned:   { label:'Returned',   bg:'#fff7ed', color:'#ea580c', icon: NavArrowLeft },
  cancelled:  { label:'Cancelled',  bg:'#f1f5f9', color:'#64748b', icon: Prohibition },
};
const ORDER_TYPES   = ['standard','express','same_day','scheduled','return'];
// EMIRATES removed — now using getRegions(tenant.country) from lib/regions.js
// Fallback used only before categories are fetched from settings
const DEFAULT_CATEGORIES = [
  { slug:'parcel',      name:'Parcel',      name_ar:'طرد' },
  { slug:'document',   name:'Document',    name_ar:'وثيقة' },
  { slug:'food',       name:'Food',        name_ar:'طعام' },
  { slug:'grocery',    name:'Grocery',     name_ar:'بقالة' },
  { slug:'medicine',   name:'Medicine',    name_ar:'دواء' },
  { slug:'electronics',name:'Electronics', name_ar:'إلكترونيات' },
  { slug:'fragile',    name:'Fragile',     name_ar:'هشّ' },
  { slug:'other',      name:'Other',       name_ar:'أخرى' },
];
const PAYMENT_MAP   = { cod:'Cash on Delivery', prepaid:'Prepaid', credit:'Credit', wallet:'Wallet', card:'Credit card', payment_link:'Payment link', bank_transfer:'Bank transfer' };
const INPUT  = { width:'100%', padding:'10px 13px', borderRadius:9, border:'1px solid #e2e8f0', fontSize:14, boxSizing:'border-box', outline:'none' };
const LABEL  = { display:'block', fontSize:12, fontWeight:700, color:'#374151', marginBottom:6, textTransform:'uppercase', letterSpacing:'0.04em' };
const PAGE_SIZES = [10, 25, 50, 100];

const STEPS = [
  { num:1, titleKey:'orders.form.step1_title', descKey:'orders.form.step1_desc' },
  { num:2, titleKey:'orders.form.step2_title', descKey:'orders.form.step2_desc' },
  { num:3, titleKey:'orders.form.step3_title', descKey:'orders.form.step3_desc' },
  { num:4, titleKey:'orders.form.step4_title', descKey:'orders.form.step4_desc' },
];

const EMPTY_PKG = {
  category:'parcel', weight_kg:'', dimensions:'', cod_amount:'',
  description:'', special_instructions:'',
};

const ADDRESS_TYPES = ['building','villa','compound','office','warehouse','other'];

const EMPTY_STOP = {
  recipient_name:'', recipient_phone:'', recipient_email:'',
  phone_code:'+971',
  recipient_address:'', recipient_area:'', recipient_emirate:'',
  address_type:'', building_name:'', floor_number:'', flat_number:'',
  recipient_lat:'', recipient_lng:'', zone_id:'',
  order_type:'standard', delivery_fee:'', scheduled_at:'',
  payment_method:'cod', discount:'',
  _mapOpen:false,
  packages:[{ ...EMPTY_PKG }],
};

/* ── Delivery fee from pricing rules ──
   Each stop is priced by POST /orders/quote-fee whenever something that can change its price changes
   (zone, order type, client, package weight, COD, pickup or drop-off point). _quote is the latest
   quote, shown under the fee input. _priceSig is the signature the current fee belongs to and
   _priceFee what the rules said for it. When the signature changes, the fee moves to the new quote
   only if the rule price changed (see withQuote), and never when it was typed by hand (_feeManual).
   openEdit sets _priceSig, so opening an order never reprices it, and _savedFee, the fee it was saved
   with, so the hint can say when that differs from what the rules say now. */
const sumPkgs = (pkgs, k) => (pkgs || []).reduce((a, p) => a + (parseFloat(p[k]) || 0), 0);
const fmtCoord = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n.toFixed(5) : ''; };
const stopPriceInput = (stop, form) => ({
  zone_id:      stop.zone_id || null,
  order_type:   stop.order_type || 'standard',
  client_id:    form.sender_type === 'client' && form.client_id ? String(form.client_id) : null,
  weight_kg:    Math.round(sumPkgs(stop.packages, 'weight_kg') * 1000) / 1000,
  cod_amount:   (stop.payment_method || 'cod') === 'cod' ? Math.round(sumPkgs(stop.packages, 'cod_amount') * 100) / 100 : 0,
  pickup_lat:   fmtCoord(form.sender_lat),    pickup_lng:   fmtCoord(form.sender_lng),
  delivery_lat: fmtCoord(stop.recipient_lat), delivery_lng: fmtCoord(stop.recipient_lng),
});
const stopPriceSig = (stop, form) => JSON.stringify(stopPriceInput(stop, form));
// A stop after a fresh quote for its current signature arrives. _feeFromQuote marks a fee a quote
// filled in (the hint flags it if no rule backs it any more).
const withQuote = (stop, quote) => {
  const next = { ...stop, _quote: quote };
  // A per-km rule priced without the distance is incomplete: the hint offers it, nothing applies it
  if (quote.error || stop._feeManual || quote.distance_missing) return next;
  // The distance basis of a price with a distance part: straight-line estimate (routing down) or road
  const estimated = quote.breakdown?.distance ? !!quote.distance_estimated : null;
  if (stop._priceSig === quote.sig) {
    // The fee already belongs to these inputs (an opened order): just note what the rules say
    if (stop._priceFee === undefined) { next._priceFee = quote.fee; next._priceEst = estimated; }
    return next;
  }
  // Inputs changed. Move the fee only when the rule price changed, so an edit that doesn't affect
  // the price (a pin moved under a flat rate, say) keeps a stored or negotiated fee. An opened order
  // whose open-time rule price never arrived keeps its fee too. With no rule and no zone fee
  // (fee null) the fee is left as it is.
  // A road-distance price and a straight-line estimate (routing down) aren't comparable either: when
  // the basis switches, a stored or negotiated fee stays and the hint shows the difference.
  const baselineUnknown = stop._priceSig !== undefined && stop._priceFee === undefined && stop.delivery_fee !== '';
  const basisChanged = !stop._feeFromQuote && stop.delivery_fee !== ''
    && estimated != null && stop._priceEst != null && estimated !== stop._priceEst;
  if (!baselineUnknown && !basisChanged && quote.fee != null && (quote.fee !== stop._priceFee || stop.delivery_fee === '')) {
    next.delivery_fee = String(quote.fee);
    next._feeFromQuote = true;
  }
  next._priceSig = quote.sig;
  next._priceFee = quote.fee;
  next._priceEst = estimated;
  return next;
};

/* The order is listed under its most urgent stop: same_day > express > standard / scheduled (a tie
   keeps the earlier stop's), 'return' only when every stop is one. Mirrors mostUrgentOrderType in
   the backend's src/lib/order-types.js. */
const ORDER_TYPE_URGENCY = { same_day: 3, express: 2, standard: 1, scheduled: 1 };
const mostUrgentOrderType = (types) => {
  const valid = types.filter(ty => ['standard', 'express', 'same_day', 'scheduled', 'return'].includes(ty));
  if (!valid.length) return 'standard';
  const deliveries = valid.filter(ty => ty !== 'return');
  if (!deliveries.length) return 'return';
  return deliveries.reduce((best, ty) => (ORDER_TYPE_URGENCY[ty] > ORDER_TYPE_URGENCY[best] ? ty : best));
};

/* A stored phone ('+971501234567') as the wizard's code + local number, which submit joins again.
   The longest matching code wins. A number whose code isn't known keeps its '+' and is sent as is. */
const splitPhone = (stored, fallbackCode) => {
  const raw = String(stored || '').replace(/[\s\-().]/g, '');
  if (!/^(\+|00)/.test(raw)) return { phone_code: fallbackCode, recipient_phone: raw };
  const digits = raw.replace(/^(\+|00)/, '');
  const hit = PHONE_CODES
    .map(c => ({ code: c.code, d: String(c.code || '').replace(/\D/g, '') }))
    .filter(c => c.d && digits.startsWith(c.d))
    .sort((a, b) => b.d.length - a.d.length)[0];
  return hit
    ? { phone_code: hit.code, recipient_phone: digits.slice(hit.d.length) }
    : { phone_code: fallbackCode, recipient_phone: `+${digits}` };
};
const joinPhone = (stop) => (String(stop.recipient_phone || '').startsWith('+')
  ? stop.recipient_phone : (stop.phone_code || '+971') + stop.recipient_phone);

const EMPTY_FORM = {
  sender_type:'client', // 'client' | 'business'
  client_id:'', sender_name:'', sender_phone:'', sender_address:'',
  sender_lat:'', sender_lng:'',
  pickup_warehouse_id:'', // business sender: one of the company's pickup places ('' = the main address)
  payment_method:'cod', discount:'', internal_notes:'',
  pickup_notes:'',
  pregenerated_token:'',
};

/* ══════════════════════════════════════════════════════════════
   HELPERS
   ══════════════════════════════════════════════════════════════ */
/* Server timestamps (created_at, picked_up_at, status logs …) are UTC: shown in the company's time zone */
const fmtDate = (d, language = 'en') => (d && fmtServerDay(d, language === 'ar' ? 'ar' : 'en-AE')) || '\u2014';
const fmtTime = (d, language = 'en') => (d && fmtServerTime(d, language === 'ar' ? 'ar' : 'en-AE')) || '';
/* scheduled_at is stored as the wall-clock time typed in the wizard, so it is shown as is */
const wallDate = (d) => new Date(String(d).replace(' ', 'T'));
const fmtWallDate = (d, language = 'en') => d ? wallDate(d).toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-AE',{day:'2-digit',month:'short',year:'numeric'}) : '\u2014';
const fmtWallTime = (d, language = 'en') => d ? wallDate(d).toLocaleTimeString(language === 'ar' ? 'ar-AE' : 'en-AE',{hour:'2-digit',minute:'2-digit'}) : '';
const fmtType = t => t ? t.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase()) : '\u2014';

/* Local YYYY-MM-DD (the API compares DATE(created_at) against these) */
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const DATE_PRESETS = [
  { key:'today', labelKey:'orders.filters.preset_today', fallback:'Today',
    range: () => { const n = new Date(); return [isoDay(n), isoDay(n)]; } },
  { key:'7d', labelKey:'orders.filters.preset_7d', fallback:'7 days',
    range: () => { const n = new Date(); const f = new Date(n); f.setDate(n.getDate() - 6); return [isoDay(f), isoDay(n)]; } },
  { key:'30d', labelKey:'orders.filters.preset_30d', fallback:'30 days',
    range: () => { const n = new Date(); const f = new Date(n); f.setDate(n.getDate() - 29); return [isoDay(f), isoDay(n)]; } },
  { key:'month', labelKey:'orders.filters.preset_month', fallback:'This month',
    range: () => { const n = new Date(); return [isoDay(new Date(n.getFullYear(), n.getMonth(), 1)), isoDay(n)]; } },
];

/* Open a fetched PDF blob in a new tab; returns false when the browser blocked the pop-up */
const openBlobInTab = (blob) => {
  const pdfUrl = URL.createObjectURL(blob);
  const win = window.open(pdfUrl, '_blank');
  setTimeout(() => URL.revokeObjectURL(pdfUrl), 60000);
  return !!win;
};

/* ── WhatsApp helpers ── */
const WhatsAppIcon = ({ size = 14, color = '#25D366' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color} style={{ flexShrink:0 }}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

const formatPhoneForWA = (phone) => {
  if (!phone) return '';
  let digits = phone.replace(/[^0-9]/g, '');
  // UAE: if starts with 0, replace with 971
  if (digits.startsWith('0')) digits = '971' + digits.slice(1);
  // If no country code prefix, assume UAE (971)
  if (digits.length <= 10 && !digits.startsWith('971')) digits = '971' + digits;
  return digits;
};

const buildWADeliveryMessage = (order, trackingUrl, currency = 'AED') => {
  const lines = [
    `📦 *Delivery Update*`,
    ``,
    `Order: *#${order.order_number || order.id}*`,
    order.recipient_name ? `Recipient: ${order.recipient_name}` : null,
    order.recipient_address ? `📍 Address: ${order.recipient_address}` : null,
    (order.recipient_area || order.recipient_emirate) ? `🏙 ${[order.recipient_area, order.recipient_emirate].filter(Boolean).join(', ')}` : null,
    order.cod_amount > 0 ? `💰 COD: ${currency} ${parseFloat(order.cod_amount).toFixed(2)}` : null,
    order.delivery_fee > 0 ? `🚚 Fee: ${currency} ${parseFloat(order.delivery_fee).toFixed(2)}` : null,
    order.scheduled_at ? `📅 Scheduled: ${new Date(order.scheduled_at).toLocaleString('en-AE')}` : null,
    ``,
    trackingUrl ? `🔗 Track your delivery:\n${trackingUrl}` : null,
    ``,
    `Thank you! 🙏`,
  ];
  return lines.filter(l => l !== null).join('\n');
};

const openWhatsApp = (phone, message) => {
  const waPhone = formatPhoneForWA(phone);
  const url = `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
  window.open(url, '_blank');
};

const WhatsAppButton = ({ phone, order, style = {}, size = 'normal', trackingUrl, currency = 'AED' }) => {
  const { t } = useTranslation();
  if (!phone) return null;
  const url = trackingUrl || (order?.tracking_token ? `${window.location.origin}/track/${order.tracking_token}` : '');
  const msg = buildWADeliveryMessage(order || {}, url, currency);
  const isSmall = size === 'small';
  const label = t('orders.actions.share_whatsapp', 'Share via WhatsApp');
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); openWhatsApp(phone, msg); }}
      title={label}
      aria-label={label}
      style={{
        padding: isSmall ? '3px 6px' : '5px 9px',
        borderRadius: 8,
        border: '1px solid #25D366',
        background: '#f0fdf4',
        color: '#25D366',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        fontSize: isSmall ? 10 : 11,
        fontWeight: 700,
        transition: 'all 0.15s',
        ...style,
      }}
      onMouseOver={e => { e.currentTarget.style.background = '#25D366'; e.currentTarget.style.color = '#fff'; }}
      onMouseOut={e => { e.currentTarget.style.background = '#f0fdf4'; e.currentTarget.style.color = '#25D366'; }}
    >
      <WhatsAppIcon size={isSmall ? 12 : 14} color="currentColor" />
      {!isSmall && <span>WhatsApp</span>}
    </button>
  );
};

/* ══════════════════════════════════════════════════════════════
   SUB-COMPONENTS
   ══════════════════════════════════════════════════════════════ */
function Avatar({ name, size = 44 }) {
  const initials = name?.split(' ').slice(0,2).map(w=>w[0]?.toUpperCase()).join('') || '?';
  const hue = (name?.charCodeAt(0)||0) % 360;
  return (
    <div style={{ width:size, height:size, borderRadius:'50%',
      background:`hsl(${hue},55%,46%)`, color:'#fff', fontWeight:700,
      fontSize:size*0.36, flexShrink:0,
      display:'flex', alignItems:'center', justifyContent:'center' }}>
      {initials}
    </div>
  );
}

function KPICard({ icon: Icon, label, value, sub, color }) {
  return (
    <div style={{ background:'#fff', borderRadius:16, padding:'16px 18px', flex:1, minWidth:0,
      boxShadow:'0 1px 4px rgba(0,0,0,0.08)', borderTop:`3px solid ${color}` }}>
      <div style={{ width:34, height:34, borderRadius:10, background:color+'18',
        display:'flex', alignItems:'center', justifyContent:'center', marginBottom:10 }}>
        <Icon width={18} height={18} color={color} strokeWidth={1.8} />
      </div>
      <div style={{ fontSize:24, fontWeight:900, color:'#1e293b', lineHeight:1 }}>{value}</div>
      <div style={{ fontSize:12, color:'#64748b', marginTop:4, fontWeight:500 }}>{label}</div>
      {sub && <div style={{ fontSize:10, color:'var(--gray-500)', marginTop:2 }}>{sub}</div>}
    </div>
  );
}

function StatusPill({ status }) {
  const { t } = useTranslation();
  const m = STATUS_META[status] || STATUS_META.pending;
  const Icon = m.icon;
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'4px 12px',
      borderRadius:20, fontSize:12, fontWeight:700, background:m.bg, color:m.color, whiteSpace:'nowrap' }}>
      <Icon width={12} height={12} />{t(`orders.status.${status}`)}
    </span>
  );
}

/* Where an order waits (one of the company's warehouses): In Transit there, or given its delivery
   driver there and not out yet (as the server's atWarehouse) */
const laterThan = (a, b) => !b || (a != null && String(a) > String(b));
function WarehouseLine({ order, dark = false }) {
  const { t } = useTranslation();
  const waits = order?.status === 'in_transit'
    || (order?.status === 'delivery_assigned' && laterThan(order.warehouse_at, order.out_for_delivery_at));
  if (!waits || !order.warehouse_name) return null;
  return (
    <div style={{ display:'flex', alignItems:'center', gap:4, marginTop:5, fontSize:11, fontWeight:600,
      color: dark ? '#7dd3fc' : '#0369a1', whiteSpace:'nowrap' }}>
      <Building width={11} height={11} aria-hidden="true" />
      {t('warehouses.in_warehouse', 'At {{name}}', { name: order.warehouse_name })}
    </div>
  );
}

/* A delivered order a customer is returning still reads Delivered (it was delivered): the return
   shows beside it and opens Returns. For an order Returned to sender it is that return. */
function ReturnChip({ status, toSender, onOpen }) {
  const { t } = useTranslation();
  if (!status) return null;
  const label = t(`returns.status_labels.${status}`, status);
  return (
    <button type="button" onClick={onOpen}
      title={t('orders.list.return_open', 'Open in Returns')}
      style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'2px 9px', borderRadius:12, border:'1px solid #fed7aa',
        background:'#fff7ed', color:'#c2410c', fontSize:11, fontWeight:700, cursor:'pointer', whiteSpace:'nowrap' }}>
      {toSender
        ? t('orders.list.sender_return', { status: label, defaultValue: 'Return · {{status}}' })
        : t('orders.list.customer_return', { status: label, defaultValue: 'Customer return · {{status}}' })}
    </button>
  );
}

/* ── Order Number Tooltip ── */
function OrderNumCell({ orderNumber, trackingToken, onCopyToken, copied }) {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const [show, setShow] = useState(false);
  const [justCopied, setJustCopied] = useState(false);

  const handleCopy = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(orderNumber).then(() => {
      setJustCopied(true);
      setTimeout(() => setJustCopied(false), 1500);
    }).catch(() => {});
  };

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}>
      {/* Full order number — monospace, never truncated (the table scrolls horizontally on narrow screens) */}
      <div dir="ltr" title={orderNumber || ''}
        style={{ fontWeight: 700, color: '#1e293b', fontSize: 13, cursor: 'default', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          whiteSpace: 'nowrap', letterSpacing: '.01em', unicodeBidi: 'isolate' }}>
        {orderNumber || '—'}
      </div>
      {show && (
        <div style={{
          position: 'absolute', [isRTL?'right':'left']: 0, top: '110%', zIndex: 9999,
          background: '#1e293b', color: '#fff', borderRadius: 10,
          padding: '10px 14px', minWidth: 230, boxShadow: '0 8px 24px rgba(0,0,0,.22)',
          pointerEvents: 'all',
        }}
          onMouseEnter={() => setShow(true)}
          onMouseLeave={() => setShow(false)}>
          {/* Arrow */}
          <div style={{ position: 'absolute', top: -7, [isRTL?'right':'left']: 14, width: 14, height: 14, background: '#1e293b', transform: 'rotate(45deg)', borderRadius: 2 }} />
          <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 5 }}>{t('orders.tooltip.order_number')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              fontFamily: 'monospace', fontSize: 14, fontWeight: 700, letterSpacing: '.03em',
              color: '#f97316', userSelect: 'all', cursor: 'text',
            }}>{orderNumber}</span>
            <button
              type="button"
              onClick={handleCopy}
              title={t('orders.tooltip.copy_order_number', 'Copy order number')}
              aria-label={t('orders.tooltip.copy_order_number', 'Copy order number')}
              style={{
                background: justCopied ? '#22c55e' : 'rgba(255,255,255,0.15)',
                border: 'none', borderRadius: 6, cursor: 'pointer',
                padding: '3px 8px', color: '#fff', fontSize: 11, fontWeight: 600,
                transition: 'background .2s', flexShrink: 0,
              }}>
              {justCopied ? t('orders.tooltip.copied') : <Copy width={12} height={12} />}
            </button>
          </div>
          {trackingToken && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
              <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 3 }}>{t('orders.tooltip.tracking_token')}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#94a3b8', userSelect: 'all', cursor: 'text' }}>{trackingToken}</span>
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); onCopyToken(trackingToken); }}
                  title={t('orders.tooltip.copy_tracking_token', 'Copy tracking token')}
                  aria-label={t('orders.tooltip.copy_tracking_token', 'Copy tracking token')}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: '#64748b' }}>
                  <Copy width={11} height={11} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* The wizard's progress. The line after a finished step is orange; a finished step can be clicked
   to go back to it (moving forward goes through Next, which checks the step). */
function WizardSteps({ current, onGo, t }) {
  return (
    <ol className="ow-steps">
      {STEPS.map((s, i) => {
        const done = current > s.num;
        const active = current === s.num;
        return (
          <li key={s.num} className={`ow-step ${done ? 'is-done' : active ? 'is-active' : 'is-todo'}`}
            aria-current={active ? 'step' : undefined}>
            {i < STEPS.length - 1 && <span className="ow-step-line" aria-hidden="true" />}
            <button type="button" className="ow-step-dot" disabled={!done} onClick={() => onGo(s.num)}
              aria-label={`${t('common.step')} ${s.num}: ${t(s.titleKey)}`}>
              {done ? <Check width={20} height={20} strokeWidth={2.4} /> : s.num}
            </button>
            <div className="ow-step-title">{t(s.titleKey)}</div>
            <div className="ow-step-desc">{t(s.descKey)}</div>
          </li>
        );
      })}
    </ol>
  );
}

/* ── Mini Barcode for sidebar ── */
function SidebarBarcode({ value }) {
  const svgRef = useRef(null);
  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, String(value), {
        format: 'CODE128', width: 1, height: 22, displayValue: false,
        margin: 0, background: 'transparent', lineColor: '#1e293b',
      });
    } catch {}
  }, [value]);
  if (!value) return null;
  return (
    <div style={{ textAlign:'center' }}>
      <svg ref={svgRef} style={{ width:'100%', maxWidth:130, height:22 }} />
      <div style={{ fontFamily:'monospace', fontSize:8, color:'#64748b', letterSpacing:'0.06em', fontWeight:600 }}>{String(value)}</div>
    </div>
  );
}

const PKG_STATUS_MAP = {
  created:      { bg: '#f1f5f9', color: '#64748b', label: 'Created' },
  assigned:     { bg: '#ede9fe', color: '#7c3aed', label: 'Assigned' },
  warehouse_in: { bg: '#dbeafe', color: '#1d4ed8', label: 'Warehouse' },
  picked_up:    { bg: '#fce7f3', color: '#be185d', label: 'Picked Up' },
  in_transit:   { bg: '#e0f2fe', color: '#0369a1', label: 'In Transit' },
  out_for_delivery: { bg: '#fef3c7', color: '#d97706', label: 'Out for Delivery' },
  delivered:    { bg: '#dcfce7', color: '#16a34a', label: 'Delivered' },
  failed:       { bg: '#fee2e2', color: '#dc2626', label: 'Failed' },
  returned:     { bg: '#fff7ed', color: '#ea580c', label: 'Returned' },
  // Missing, so a cancelled order's packages fell back to "Created"
  cancelled:    { bg: '#f1f5f9', color: '#94a3b8', label: 'Cancelled' },
};

/* ══════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ══════════════════════════════════════════════════════════════ */
export default function Orders() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const { tenant, user } = useContext(AuthContext);
  // The company's warehouses: once it has one, In Transit asks which (WarehousePicker)
  const warehouses = useWarehouses();
  const hasWarehouses = (warehouses || []).length > 0;
  // Where the company's own orders leave from: its main address and its pickup places (null while loading)
  const pickupData = usePickupPlaces();
  const pickupPlaces = pickupData?.places || [];
  const [whPick, setWhPick] = useState(null); // { orderId, current } (the selection's is in BulkOrderBar)
  const cur = tenant?.currency || 'AED';
  const fmtAED = (v) => fmtCurrency(v, cur);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  /* ── Responsive breakpoint: listen for resize ── */
  const [windowW, setWindowW] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWindowW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const _mob = windowW <= 768;
  const _tab = windowW > 768 && windowW <= 1024;

  /* state */
  const [orders,     setOrders]     = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [stats,      setStats]      = useState({});
  const [page,       setPage]       = useState(1);
  const [total,      setTotal]      = useState(0);
  // ?status=failed etc. opens the list on that status (links from the 2.0 Home)
  const [filters,    setFilters]    = useState(() => {
    const st = searchParams.get('status');
    const valid = Object.keys(STATUS_META);
    // ?delivery_date= / ?pickup_date= (a driver's run sheet day) opens the list on that day
    const dayKind = searchParams.get('pickup_date') ? 'pickup' : 'delivery';
    const day = searchParams.get(`${dayKind}_date`) || '';
    return { status: valid.includes(st) ? st : '', search:'', date_from:'', date_to:'', order_type:'', client_id:'',
      day_kind: dayKind, day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '' };
  });
  const [sortBy,     setSortBy]     = useState('');     // '' | 'date' | 'cod' | 'zone' | 'status' | 'recipient' | 'order_number' | 'delivered_at'
  const [sortDir,    setSortDir]    = useState('desc'); // 'asc' | 'desc'
  const [showForm,   setShowForm]   = useState(false);
  const [sheetOpen,  setSheetOpen]  = useState(false); // the New order sheet (release 1.3); the 4 step form stays for multi stop, barcodes and edits
  const [selected,   setSelected]   = useState(null);
  const [drawer,     setDrawer]     = useState(null);
  const [drawerFull, setDrawerFull] = useState(null);
  const drawerIdRef = useRef(null);
  drawerIdRef.current = drawer?.id ?? null;
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [step,       setStep]       = useState(1);
  const [formError,  setFormError]  = useState('');
  const [saving,     setSaving]     = useState(false);
  const [zones,      setZones]      = useState([]);
  const [clients,    setClients]    = useState([]);
  const [drivers,    setDrivers]    = useState([]);
  const [zoneRule,   setZoneRule]   = useState(null);
  const [categories, setCategories] = useState([]);
  const { toasts, showToast } = useToast();
  const [copied,     setCopied]     = useState('');
  const [cancelConfirm, setCancelConfirm] = useState(null);
  const [statusConfirm, setStatusConfirm] = useState(null); // { order, status } — terminal status awaiting confirmation
  const [failConfirm, setFailConfirm]     = useState(null); // order awaiting a failure reason
  const [statusBusy, setStatusBusy]       = useState(false);
  const [drawerStatusError, setDrawerStatusError] = useState('');
  const [dropdownsReady, setDropdownsReady] = useState(false);
  const { canTransition, nextStatuses, isFinal } = useStatusTransitions();
  const [driverPicker, setDriverPicker] = useState(null); // { orderId } when open
  const [pickDay, setPickDay] = useState(() => companyDay(0)); // the day of the leg the picker assigns
  const [assigningDriver, setAssigningDriver] = useState(null); // driver.id being assigned
  const [preTokenValidation, setPreTokenValidation] = useState(null); // { valid, reason, order_number } or null
  const [selectedIds, setSelectedIds] = useState(new Set()); // selected orders (bulk actions, labels); kept across pages
  const [pageSize, setPageSize] = useState(() => {
    try { const n = parseInt(localStorage.getItem('orders_page_size'), 10); return PAGE_SIZES.includes(n) ? n : 10; } catch { return 10; }
  });
  const [drawerStops, setDrawerStops] = useState([]);
  const [drawerPackages, setDrawerPackages] = useState([]);
  const [orderMode, setOrderMode] = useState('single'); // 'single' | 'multi_stop' | 'barcode'
  const [stops, setStops] = useState([{ ...EMPTY_STOP, packages:[{ ...EMPTY_PKG }] }]);
  const [tenantInfo, setTenantInfo] = useState(null); // tenant profile for business-as-sender
  const [quotingFees, setQuotingFees] = useState(false); // a stop's fee quote is pending
  const quoteSeqRef = useRef(0);
  const wizardBodyRef = useRef(null); // the wizard's scrolling body: back to the top on a new step or an error
  useEffect(() => { wizardBodyRef.current?.scrollTo?.({ top: 0 }); }, [step, formError]);
  const formRef = useRef(form);
  formRef.current = form;
  const debounceRef = useRef(null);
  const didAutoOpen = useRef(false);

  /* Plan usage for order limit warnings */
  const { usage, plan, isAtOrderLimit, hasFeature, refresh: refreshPlan, loading: planLoading } = usePlanUsage();
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  /* Merchants are searched on the server (ClientSearchSelect); `clients` only keeps the ones
     picked or looked up, for the sender autofill and the "client selected" note */
  const rememberClient = (c) => {
    if (c) setClients(prev => (prev.some(x => String(x.id) === String(c.id)) ? prev : [...prev, c]));
  };
  const lookupClient = async (cid) => {
    const known = clients.find(cl => String(cl.id) === String(cid));
    if (known) return known;
    try {
      const r = await api.get(`/clients?lite=1&ids=${encodeURIComponent(cid)}&limit=1`);
      const c = r.success ? r.data?.[0] : null;
      rememberClient(c);
      return c || null;
    } catch { return null; }
  };

  /* Auto-open new order if ?client_id= is in the URL (from Clients drawer) */
  useEffect(() => {
    if (didAutoOpen.current) return;
    const cid = searchParams.get('client_id');
    // After the company settings load (openNew uses the company's country for the phone code)
    if (!cid || !tenantInfo) return;
    didAutoOpen.current = true;
    lookupClient(cid).then(c => {
      if (c) openNew(c);
      setSearchParams({}, { replace: true });
    });
  }, [searchParams, tenantInfo]);

  /* An order opened for editing: its merchant, for the "client selected" note */
  useEffect(() => {
    if (showForm && form.client_id && !clients.some(cl => String(cl.id) === String(form.client_id))) lookupClient(form.client_id);
  }, [showForm, form.client_id]);

  /* /orders?new=1 opens the create-order wizard directly (e.g. "New Order" on the dashboard).
     Waits for the plan usage + tenant settings so the order-limit check and phone code are right. */
  const openedNewRef = useRef(false);
  const backToMapRef = useRef(false); // opened from the live map (?back=map): return there after saving or closing
  useEffect(() => {
    if (searchParams.get('new') !== '1') { openedNewRef.current = false; return; }
    if (openedNewRef.current || planLoading || !dropdownsReady) return;
    openedNewRef.current = true;
    const back = searchParams.get('back') === 'map';
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    next.delete('back');
    const full = searchParams.get('full') === '1';
    next.delete('full');
    setSearchParams(next, { replace: true });
    // The New order sheet, unless the full form was asked for (multi stop, printed barcodes) or the live map waits
    if (!full && !back) { openSheet(); return; }
    openNew();
    backToMapRef.current = back && !isAtOrderLimit;
  }, [searchParams, planLoading, dropdownsReady]);

  /* data fetching */
  useEffect(() => { fetchOrders(); }, [page, pageSize, filters.status, filters.date_from, filters.date_to, filters.order_type, filters.client_id, filters.day_kind, filters.day, sortBy, sortDir]);
  // Driver statuses change all day; the list came with the page, so the picker showed old ones
  // ("Offline" here while Drivers already said "Available")
  const pickerOrderId = driverPicker?.orderId;
  useEffect(() => {
    if (!pickerOrderId) return;
    api.get('/drivers?limit=500').then(r => { if (r.success) setDrivers(r.data || []); }).catch(() => {});
  }, [pickerOrderId]);
  // The day the picker starts on: the order's own when it is planned for a later day, else today
  const pickerOpen = !!driverPicker;
  useEffect(() => {
    if (!driverPicker) return;
    const o = driverPicker.orderId && drawerFull?.id === driverPicker.orderId ? drawerFull : null;
    const own = o ? String((driverPicker.pickup ? o.pickup_date : o.delivery_date) || '').slice(0, 10) : '';
    const today = companyDay(0);
    setPickDay(own && own > today ? own : today);
  }, [pickerOpen]);
  useEffect(() => { fetchDropdowns(); fetchStats(); }, []);
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchOrders(), 350);
    return () => clearTimeout(debounceRef.current);
  }, [filters.search]);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page, limit: pageSize });
      if (filters.status)     p.append('status', filters.status);
      if (filters.search)     p.append('search', filters.search);
      if (filters.date_from)  p.append('date_from', filters.date_from);
      if (filters.date_to)    p.append('date_to', filters.date_to);
      if (filters.order_type) p.append('order_type', filters.order_type);
      if (filters.client_id)  p.append('client_id', filters.client_id);
      if (filters.day)        p.append(filters.day_kind === 'pickup' ? 'pickup_date' : 'delivery_date', filters.day);
      if (sortBy)             p.append('sort_by', sortBy);
      if (sortBy)             p.append('sort_dir', sortDir);
      const res = await api.get(`/orders?${p}`);
      if (res.success) {
        setOrders(res.data || []);
        setTotal(res.pagination?.total || 0);
      } else {
        showToast(res.message || t('orders.toast.load_failed', 'Could not load orders. Please try again.'), 'error');
      }
    } catch (e) { console.error(e); showToast(t('orders.toast.load_failed', 'Could not load orders. Please try again.'), 'error'); }
    finally { setLoading(false); }
  };

  // Stats refresh often — report a failure once, not on every retry
  const statsErrorShownRef = useRef(false);
  const fetchStats = async () => {
    const fail = () => {
      if (statsErrorShownRef.current) return;
      statsErrorShownRef.current = true;
      showToast(t('orders.toast.stats_failed', 'Couldn’t load the order totals — the numbers above may be out of date.'), 'error');
    };
    try {
      const res = await api.get('/orders/stats');
      if (res.success) { setStats(res.data || {}); statsErrorShownRef.current = false; }
      else fail();
    } catch { fail(); }
  };

  const fetchDropdowns = async () => {
    try {
      const [zRes, dRes, catRes, sRes] = await Promise.all([
        api.get('/zones'), api.get('/drivers?limit=500'),
        api.get('/settings/categories'), api.get('/settings'),
      ]);
      if (zRes.success)   setZones(zRes.data || []);
      if (dRes.success)   setDrivers(dRes.data || []);
      if (catRes.success) setCategories((catRes.data || []).filter(c => c.is_active));
      if (sRes.success && sRes.data) setTenantInfo(sRes.data);
      api.get('/dispatch/zone-rule').then(r => { if (r.success) setZoneRule(r.data); }).catch(() => {});
    } catch (e) { console.error(e); }
    finally { setDropdownsReady(true); }
  };

  const fetchOrderDetail = async (orderId) => {
    setDrawerLoading(true);
    try {
      const res = await api.get(`/orders/${orderId}`);
      if (res.success) setDrawerFull(res.data);
      else showToast(t('orders.toast.detail_load_failed', 'Couldn’t load the full order — showing the summary from the list.'), 'error');
    } catch {
      showToast(t('orders.toast.detail_load_failed', 'Couldn’t load the full order — showing the summary from the list.'), 'error');
    }
    finally { setDrawerLoading(false); }
    // Fetch packages
    let pkgs = [];
    try {
      const pRes = await api.get(`/packages/order/${orderId}`);
      if (pRes.success) { pkgs = pRes.data?.packages || []; setDrawerPackages(pkgs); }
      else setDrawerPackages([]);
    } catch { setDrawerPackages([]); }
    // Fetch stops
    try {
      const sRes = await api.get(`/multi-stop/orders/${orderId}/stops`);
      let fetchedStops = sRes.success ? (sRes.data?.stops || []) : [];
      // Auto-generate stops from packages if stops are empty but packages exist
      if (fetchedStops.length === 0 && pkgs.length > 0) {
        try {
          const ar = await api.post(`/packages/order/${orderId}/auto-stops`);
          if (ar.success) {
            const s2 = await api.get(`/multi-stop/orders/${orderId}/stops`);
            if (s2.success) fetchedStops = s2.data?.stops || [];
          }
        } catch {}
      }
      setDrawerStops(fetchedStops);
    } catch { setDrawerStops([]); }
  };

  /* After a change made from the drawer: reload the order (status timeline, times, COD), its
     packages and stops without the loading state. The timeline used to stay on "1 events"
     through every status change until the page was reloaded. */
  const refreshDrawer = async (orderId) => {
    const [oRes, pRes, sRes] = await Promise.all([
      api.get(`/orders/${orderId}`).catch(() => null),
      api.get(`/packages/order/${orderId}`).catch(() => null),
      api.get(`/multi-stop/orders/${orderId}/stops`).catch(() => null),
    ]);
    if (drawerIdRef.current !== orderId) return; // the drawer moved on to another order or closed
    if (oRes?.success) setDrawerFull(oRes.data);
    if (pRes?.success) setDrawerPackages(pRes.data?.packages || []);
    if (sRes?.success) setDrawerStops(sRes.data?.stops || []);
  };

  /* form helpers */
  // "You are the sender": the company's own name, phone and address
  const businessSender = (info) => ({
    client_id: '',
    sender_name: info.name || '',
    sender_phone: info.phone || '',
    sender_address: [info.building_name, info.floor ? `Floor ${info.floor}` : null, info.office_number ? `Office ${info.office_number}` : null, info.address, info.area, info.city, info.emirate, info.country].filter(Boolean).join(', '),
    sender_lat: info.company_lat || '',
    sender_lng: info.company_lng || '',
  });
  /* "Sending from" (business sender): the main address in Settings or one of the company's pickup
     places. A place puts its address and pin on the order and the server saves pickup_warehouse_id.
     Dispatchers can't read /settings (tenantInfo null), so the main address from the places stands in. */
  const mainInfo = pickupData?.main || null;
  const mainSender = () => {
    if (tenantInfo) return { ...businessSender(tenantInfo), pickup_warehouse_id: '' };
    if (mainInfo) return {
      client_id: '', sender_name: mainInfo.name || '', sender_phone: mainInfo.phone || '',
      sender_address: mainInfo.address || '', sender_lat: mainInfo.lat ?? '', sender_lng: mainInfo.lng ?? '',
      pickup_warehouse_id: '',
    };
    return { pickup_warehouse_id: '' };
  };
  const placeSender = (p) => ({
    client_id: '',
    sender_name: tenantInfo?.name || mainInfo?.name || '',
    sender_phone: p.phone || tenantInfo?.phone || mainInfo?.phone || '',
    sender_address: p.full_address || p.address || '',
    sender_lat: p.lat ?? '', sender_lng: p.lng ?? '',
    pickup_warehouse_id: String(p.id),
  });
  // The place the last order was sent from on this browser is preselected for the next one
  const placeKey = `traseallo.pickupPlace:${tenant?.id ?? user?.tenant_id ?? ''}`;
  const lastPlace = () => { try { return localStorage.getItem(placeKey) || ''; } catch { return ''; } };
  const rememberPlace = (id) => {
    try { if (id) localStorage.setItem(placeKey, String(id)); else localStorage.removeItem(placeKey); } catch { /* private mode */ }
  };
  const businessDefault = () => {
    const p = placeById(pickupData, lastPlace());
    return p ? placeSender(p) : mainSender();
  };
  // The choice is still the automatic one (new order, nothing picked or typed for the sender yet)
  const placeAutoRef = useRef(false);
  const set = (k, v) => {
    if (k === 'sender_type') { if (v !== formRef.current.sender_type) placeAutoRef.current = v === 'business'; }
    else if (k.startsWith('sender_') || k === 'client_id') placeAutoRef.current = false;
    setForm(f => {
      const next = { ...f, [k]: v };
      // When switching sender_type, auto-fill or clear
      if (k === 'sender_type' && v !== f.sender_type) {
        if (v === 'business') {
          // A new order starts from the place used last; an edit from the main address, as before
          Object.assign(next, selected ? mainSender() : businessDefault());
        } else if (v === 'client') {
          next.sender_name = ''; next.sender_phone = ''; next.sender_address = '';
          next.sender_lat = ''; next.sender_lng = ''; next.pickup_warehouse_id = '';
        }
      }
      if (k === 'client_id') fillSenderFrom(next, v ? clients.find(cl => String(cl.id) === String(v)) : null, !v);
      return next;
    });
  };
  // The sender is the merchant (their name, phone and pickup address); cleared with no merchant
  const fillSenderFrom = (next, c, clear) => {
    next.pickup_warehouse_id = ''; // a merchant's order never leaves from the company's places
    if (c) {
      next.sender_name    = c.full_name || '';
      next.sender_phone   = c.phone || '';
      next.sender_address = joinAddress([c.address_line1, c.area, c.city]);
      next.sender_lat     = c.latitude || '';
      next.sender_lng     = c.longitude || '';
    } else if (clear) {
      next.sender_name = ''; next.sender_phone = ''; next.sender_address = '';
      next.sender_lat = ''; next.sender_lng = '';
    }
  };
  // A merchant picked in the search box (not necessarily loaded before)
  const pickClient = (id, c) => {
    rememberClient(c);
    setForm(f => { const next = { ...f, client_id: id || '' }; fillSenderFrom(next, c, !id); return next; });
  };

  /* ── Stop helpers ── */
  const updateStop = (idx, field, value) => {
    setStops(prev => { const n = [...prev]; n[idx] = { ...n[idx], [field]: value }; return n; });
  };
  const addStop = () => setStops(prev => [...prev, { ...EMPTY_STOP, phone_code: getPhoneCodeForCountry(tenantInfo?.country), packages:[{ ...EMPTY_PKG }] }]);
  const removeStop = (idx) => setStops(prev => prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx));
  const duplicateStop = (idx) => setStops(prev => {
    const copy = JSON.parse(JSON.stringify(prev[idx]));
    copy.recipient_name = ''; copy.recipient_phone = ''; copy.recipient_email = '';
    delete copy._savedFee; // a new stop wasn't saved with the order
    return [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)];
  });
  /* A zone picked by hand (_zoneAuto false) stays until the pin moves into another zone. No pin is
     dropped at the zone's center any more (drivers navigate to the pin): the map shows the zone
     so the real address can be pinned. The fee follows from the stop's quote (pricing rule, else
     this zone's base fee). */
  const handleStopZoneChange = (sIdx, zoneId) => {
    setStops(prev => {
      const n = [...prev]; const s = { ...n[sIdx], zone_id: zoneId, _zoneAuto: false };
      const z = zones.find(z => String(z.id) === String(zoneId));
      if (z) {
        if (z.name && !s.recipient_area) s.recipient_area = z.name;
        if (z.emirate) s.recipient_emirate = z.emirate;
      }
      n[sIdx] = s; return n;
    });
  };

  /* A stop's address fields typed by hand: the "filled in from the map" note goes away */
  const editStopAddress = (idx, field, value) => {
    setStops(prev => { const n = [...prev]; n[idx] = { ...n[idx], [field]: value, _addrAuto: false }; return n; });
  };

  /* A new drop-off pin (map click, dragged pin or search result). The stop goes into the zone the pin
     falls in (lib/zoneGeo.js detects it as the server does); with no zone there, an automatic zone is
     cleared and one picked by hand is kept (the map flags the pin as outside it). The address, area
     and region are then filled in from the map; `address` is the search result picked, kept as the
     address. _geoSeq drops a reverse-geocode answer that a newer pin overtook. */
  const geoSeqRef = useRef(0);
  const setStopLocation = async (sIdx, lat, lng, address) => {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return;
    const zone = detectZoneAt(zones, la, ln);
    const seq = ++geoSeqRef.current;
    setStops(prev => {
      if (!prev[sIdx]) return prev;
      const n = [...prev]; const s = { ...n[sIdx], recipient_lat: la, recipient_lng: ln, _geoSeq: seq };
      if (zone) {
        s.zone_id = String(zone.id); s._zoneAuto = true;
        if (zone.name && !s.recipient_area) s.recipient_area = zone.name;
        if (zone.emirate) s.recipient_emirate = zone.emirate;
      } else if (s._zoneAuto) {
        s.zone_id = ''; s._zoneAuto = false;
      }
      if (address) { s.recipient_address = cleanAddress(address); s._addrAuto = true; }
      n[sIdx] = s; return n;
    });
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${la}&lon=${ln}`);
      const data = await r.json();
      setStops(prev => {
        const cur = prev[sIdx];
        if (!cur || cur._geoSeq !== seq) return prev;
        const s = { ...cur };
        if (!address && data.display_name) { s.recipient_address = cleanAddress(data.display_name); s._addrAuto = true; }
        if (data.address?.suburb || data.address?.neighbourhood) s.recipient_area = data.address.suburb || data.address.neighbourhood;
        // The pin's country sets this stop's region list (a drop-off can be outside the account's country)
        const place = placeCountry(data.address);
        if (place) s._place = place;
        const match = matchRegion(s._place?.name || tenant?.country, data.address?.state, data.address?.city || data.address?.town || data.address?.county);
        if (match) s.recipient_emirate = match;
        const n = [...prev]; n[sIdx] = s; return n;
      });
    } catch { /* the address can be typed in */ }
  };

  /* The pickup pin (step 1): from a search result, or a map click / drag with the address looked up */
  const pickupSeqRef = useRef(0);
  const setPickupLocation = async (lat, lng, address) => {
    const seq = ++pickupSeqRef.current;
    set('sender_lat', lat); set('sender_lng', lng);
    set('pickup_warehouse_id', ''); // a pin of its own: not one of the pickup places any more
    if (address) { set('sender_address', cleanAddress(address)); return; }
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
      const data = await r.json();
      if (seq === pickupSeqRef.current && data.display_name) set('sender_address', cleanAddress(data.display_name));
    } catch { /* the address can be typed in */ }
  };

  /* "Sending from" picked: 'main' or a pickup place id */
  const chooseFrom = (value) => {
    placeAutoRef.current = false;
    if (value === (formRef.current.pickup_warehouse_id || 'main')) return;
    pickupSeqRef.current++; // a pickup address still being looked up must not land on the new choice
    setForm(f => {
      if (value === 'main') {
        const m = mainSender();
        // Nothing known about the main address: drop the place's, so the map asks for the pickup point
        if (!('sender_address' in m)) Object.assign(m, { sender_address: '', sender_lat: '', sender_lng: '' });
        return { ...f, ...m };
      }
      const p = placeById(pickupData, value);
      return p ? { ...f, ...placeSender(p) } : f;
    });
  };
  // A new order opened before the pickup places loaded: preselect the last one used once they arrive
  useEffect(() => {
    if (!pickupData || !placeAutoRef.current || !showForm || selected) return;
    const p = placeById(pickupData, lastPlace());
    setForm(f => (f.sender_type === 'business' && !f.pickup_warehouse_id ? { ...f, ...(p ? placeSender(p) : mainSender()) } : f));
  }, [pickupData]);

  /* ── Package helpers ── */
  const updatePkg = (sIdx, pIdx, field, value) => {
    setStops(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      n[sIdx].packages[pIdx] = { ...n[sIdx].packages[pIdx], [field]: value };
      return n;
    });
  };
  const addPkg = (sIdx) => {
    setStops(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      n[sIdx].packages.push({ ...EMPTY_PKG });
      return n;
    });
  };
  const removePkg = (sIdx, pIdx) => {
    setStops(prev => {
      const n = JSON.parse(JSON.stringify(prev));
      n[sIdx].packages = n[sIdx].packages.filter((_, i) => i !== pIdx);
      if (n[sIdx].packages.length === 0) n[sIdx].packages.push({ ...EMPTY_PKG });
      return n;
    });
  };

  /* ── Review totals (memoized) ── */
  const reviewTotals = useMemo(() => {
    let totalPkgs = 0, totalCod = 0, totalFee = 0, totalDisc = 0;
    stops.forEach(s => {
      totalFee += parseFloat(s.delivery_fee) || 0;
      totalDisc += parseFloat(s.discount) || 0;
      s.packages.forEach(p => { totalPkgs++; totalCod += parseFloat(p.cod_amount) || 0; });
    });
    return { stops: stops.length, packages: totalPkgs, cod: totalCod, fee: totalFee, discount: totalDisc };
  }, [stops]);

  /* ── Delivery fee quotes (see stopPriceSig) ── */
  const setStopFee = (idx, value) => {
    setStops(prev => { const n = [...prev]; n[idx] = { ...n[idx], delivery_fee: value, _feeManual: value !== '', _feeFromQuote: false }; return n; });
  };
  const applyQuotedFee = (idx) => {
    setStops(prev => {
      const s = prev[idx];
      if (s?._quote?.fee == null) return prev;
      const n = [...prev];
      n[idx] = { ...s, delivery_fee: String(s._quote.fee), _feeManual: false, _feeFromQuote: true, _priceSig: s._quote.sig,
        _priceFee: s._quote.fee, _priceEst: s._quote.breakdown?.distance ? !!s._quote.distance_estimated : null };
      return n;
    });
  };
  const priceSigs = useMemo(() => stops.map(s => stopPriceSig(s, form)),
    [stops, form.sender_type, form.client_id, form.sender_lat, form.sender_lng]);
  const priceSigKey = priceSigs.join('\n');
  // Stops whose fee differs from what the pricing rules say now (listed on the Review step of an edit).
  // A price missing its per-km part, or a fee typed by hand, isn't offered in bulk; the stop's own hint flags it.
  const feeDiffs = stops.map((s, i) => ({ s, i, q: s._quote }))
    .filter(({ s, i, q }) => q && !s._feeManual && q.sig === priceSigs[i] && !q.error && q.fee != null && !q.distance_missing
      && !(Math.abs(parseFloat(s.delivery_fee) - q.fee) < 0.005));
  useEffect(() => {
    const seq = ++quoteSeqRef.current;
    if (!showForm) { setQuotingFees(false); return; }
    const todo = priceSigs
      .map((sig, i) => ({ sig, i, input: stopPriceInput(stops[i], form) }))
      .filter(({ sig, i }) => stops[i]._quote?.sig !== sig || stops[i]._quote?.error);
    if (!todo.length) { setQuotingFees(false); return; }
    setQuotingFees(true);
    const timer = setTimeout(async () => {
      await Promise.all(todo.map(async ({ sig, i, input }) => {
        let quote;
        try {
          const res = await api.post('/orders/quote-fee', input);
          quote = res?.success && res.data ? { ...res.data, sig } : { sig, error: true };
        } catch { quote = { sig, error: true }; }
        setStops(prev => {
          const cur = prev[i];
          if (!cur) return prev;
          if (stopPriceSig(cur, formRef.current) !== sig) {
            // The stop changed while this quote was in flight, so a newer quote follows. If this one is
            // for an opened order's own inputs, still keep what the rules said for them (see withQuote).
            if (quote.error || quote.distance_missing || cur._priceSig !== sig || cur._priceFee !== undefined) return prev;
            const n = [...prev]; n[i] = { ...cur, _priceFee: quote.fee,
              _priceEst: quote.breakdown?.distance ? !!quote.distance_estimated : null }; return n;
          }
          const n = [...prev]; n[i] = withQuote(cur, quote); return n;
        });
      }));
      if (seq === quoteSeqRef.current) setQuotingFees(false);
    }, 400);
    return () => clearTimeout(timer);
  }, [priceSigKey, showForm]);

  /* Under each stop's fee input: where the fee comes from, and a button to use it when it differs */
  const fmtQuoteBreakdown = (q) => {
    const b = q.breakdown || {};
    const money = (v) => (parseFloat(v) || 0).toFixed(2);
    const parts = [`${t('orders.fee_quote.base', 'Base')} ${money(b.base)}`];
    if (b.distance)          parts.push(`${q.distance_estimated ? t('orders.fee_quote.distance_est', 'Distance (estimated)') : t('orders.fee_quote.distance', 'Distance')} ${money(b.distance)}`);
    if (b.weight)            parts.push(`${t('orders.fee_quote.weight', 'Weight')} ${money(b.weight)}`);
    if (b.express_surcharge) parts.push(`${t('orders.fee_quote.express', 'Express')} ${money(b.express_surcharge)}`);
    if (b.cod_fee)           parts.push(`${t('orders.fee_quote.cod_fee', 'COD fee')} ${money(b.cod_fee)}`);
    let text = parts.join(' + ');
    if (b.surge_multiplier)  text = `${parts.length > 1 ? `(${text})` : text} \u00d7 ${b.surge_multiplier} ${t('orders.fee_quote.surge', 'surge')}`;
    if (b.min_applied)       text += ` (${t('orders.fee_quote.min_applied', 'minimum price')})`;
    if (b.max_applied)       text += ` (${t('orders.fee_quote.max_applied', 'maximum price')})`;
    return `${text} = ${cur} ${money(q.fee)}`;
  };
  const renderFeeQuote = (stop, sIdx) => {
    const q = stop._quote;
    if (!q || q.sig !== priceSigs[sIdx]) {
      return quotingFees
        ? <div className="ow-quote" style={{ color:'#64748b', fontWeight:500 }}>{t('orders.fee_quote.calculating', 'Calculating the fee from your pricing rules\u2026')}</div>
        : null;
    }
    if (q.error) {
      return <div className="ow-quote" style={{ color:'#92400e' }}>{t('orders.fee_quote.error', "Couldn't get the fee from your pricing rules. Enter it manually.")}</div>;
    }
    const fee = parseFloat(stop.delivery_fee);
    const differs = q.fee != null && !(Math.abs(fee - q.fee) < 0.005);
    const unpriced = q.fee == null && stop.delivery_fee !== '' && stop._feeFromQuote; // a filled-in fee no rule or zone backs any more
    // An opened order's stored fee, still untouched, that the rules now price differently
    const savedDiffers = differs && selected && Number.isFinite(fee) && stop._savedFee !== undefined
      && stop.delivery_fee === stop._savedFee && !stop._feeManual && !stop._feeFromQuote;
    const text = q.source === 'rule'
      ? t('orders.fee_quote.rule', 'Pricing rule \u201c{{name}}\u201d: {{breakdown}}', { name: q.rule_name, breakdown: fmtQuoteBreakdown(q) })
      : q.source === 'zone'
        ? t('orders.fee_quote.zone', 'No pricing rule matches this stop \u2014 zone base fee {{fee}}', { fee: `${cur} ${q.fee.toFixed(2)}` })
        : unpriced
          ? t('orders.fee_quote.none_check', 'No pricing rule or zone fee applies to this stop \u2014 check the fee.')
          : t('orders.fee_quote.none', 'No pricing rule matches this stop. Enter the fee manually.');
    const detected = q.zone_detected && q.zone_name
      ? ` (${t('orders.fee_quote.zone_detected', 'zone {{zone}}, from the pin', { zone: q.zone_name })})` : '';
    const noDistance = q.distance_missing
      ? ` ${t('orders.fee_quote.distance_missing', "The distance couldn't be worked out, so the per-km charge isn't included \u2014 check the fee.")}` : '';
    // Road routing was down, so the per-km charge used the straight-line distance (still applied)
    const estimated = q.distance_estimated && !q.distance_missing
      ? ` ${t('orders.fee_quote.distance_estimated', 'Distance is a straight-line estimate (road routing unavailable) \u2014 check the fee.')}` : '';
    return (
      <div className="ow-quote" style={{ color: differs || unpriced || noDistance || estimated ? '#92400e' : q.source === 'rule' ? '#15803d' : '#64748b' }}>
        <span>{text}{detected}{noDistance}{estimated}</span>
        {savedDiffers && (
          <span style={{ fontWeight:700 }}>
            {t('orders.fee_quote.saved_differs', { fee: `${cur} ${fee.toFixed(2)}`, quote: `${cur} ${q.fee.toFixed(2)}`,
              defaultValue: 'Saved fee {{fee}} differs from your pricing rules ({{quote}})' })}
          </span>
        )}
        {differs && (
          <button type="button" className="ow-quote-use" onClick={() => applyQuotedFee(sIdx)}>
            {t('orders.fee_quote.use', 'Use {{fee}}', { fee: `${cur} ${q.fee.toFixed(2)}` })}
          </button>
        )}
      </div>
    );
  };

  const validateStep = () => {
    if (step === 1) {
      if (form.sender_type === 'business') {
        if (!form.sender_name) return t('orders.validation.sender_name_required');
        if (!form.sender_phone) return t('orders.validation.sender_phone_required');
      } else {
        if (!form.client_id && !form.sender_name) return t('orders.validation.select_client_or_sender');
        if (!form.client_id && !form.sender_phone) return t('orders.validation.sender_phone_required');
      }
    }
    if (step === 2) {
      for (let i = 0; i < stops.length; i++) {
        const s = stops[i];
        if (!s.recipient_name) return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.validation.recipient_name_required')}`;
        if (!s.recipient_phone) return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.validation.recipient_phone_required')}`;
        // A real number for its country ("123" was accepted as a UAE mobile)
        const bad = phoneProblem(joinPhone(s));
        if (bad) return `${t('orders.stops.stop_label')} ${i+1}: ${bad.mobile ? t('orders.validation.uae_mobile_5', 'A UAE mobile number starts with 5 after +971.') : (bad.code ? t('orders.validation.recipient_phone_invalid', { code: bad.code, min: bad.min, max: bad.max, defaultValue: 'Check the recipient’s phone number: after {{code}} it needs {{min}} to {{max}} digits.' }) : t('orders.validation.recipient_phone_digits', { min: bad.min, max: bad.max, defaultValue: 'Check the recipient’s phone number: it needs {{min}} to {{max}} digits.' }))}`;
        if (s.recipient_email && !isValidEmail(s.recipient_email)) return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.validation.recipient_email_invalid', 'Enter a valid recipient email, or leave it empty')}`;
        if (!s.recipient_address) return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.validation.delivery_address_required')}`;
        if (!s.recipient_lat || !s.recipient_lng) return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.wizard.pin_required', 'Pin the delivery location on the map or search for the address')}`;
      }
    }
    if (step === 3) {
      for (let i = 0; i < stops.length; i++) {
        for (let j = 0; j < stops[i].packages.length; j++) {
          const p = stops[i].packages[j];
          const w = parseFloat(p.weight_kg);
          if (p.weight_kg !== '' && (isNaN(w) || w < 0 || w > 99999))
            return `${t('orders.stops.stop_label')} ${i+1}, ${t('orders.stops.pkg')} ${j+1}: ${t('orders.validation.weight_range')}`;
          const cod = parseFloat(p.cod_amount);
          if (p.cod_amount !== '' && (isNaN(cod) || cod < 0 || cod > 99999999))
            return `${t('orders.stops.stop_label')} ${i+1}, ${t('orders.stops.pkg')} ${j+1}: ${t('orders.validation.cod_range')}`;
        }
        const fee = parseFloat(stops[i].delivery_fee);
        if (stops[i].delivery_fee !== '' && (isNaN(fee) || fee < 0 || fee > 99999999))
          return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.validation.fee_range')}`;
        // A discount takes the fee to 0 at most (a bigger one left the order at the full fee and its invoice at 0.00)
        const stopDisc = parseFloat(stops[i].discount);
        if (stopDisc > 0 && stopDisc > (Number.isFinite(fee) ? fee : 0) + 0.004)
          return `${t('orders.stops.stop_label')} ${i+1}: ${t('orders.validation.discount_above_fee', { discount: `${cur} ${stopDisc.toFixed(2)}`, fee: `${cur} ${(Number.isFinite(fee) ? fee : 0).toFixed(2)}`, defaultValue: 'The discount ({{discount}}) can’t be more than the delivery fee ({{fee}}).' })}`;
      }
      const disc = parseFloat(form.discount);
      if (form.discount !== '' && (isNaN(disc) || disc < 0 || disc > 99999999))
        return t('orders.validation.discount_range');
    }
    return null;
  };

  const nextStep = (e) => {
    e.preventDefault(); e.stopPropagation();
    const err = validateStep();
    // The same message again doesn't re-render, so bring the banner into view here too
    if (err) { setFormError(err); wizardBodyRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' }); return; }
    setFormError('');
    setStep(s => Math.min(s + 1, STEPS.length));
  };

  const prevStep = (e) => {
    e.preventDefault(); e.stopPropagation();
    setFormError('');
    setStep(s => Math.max(s - 1, 1));
  };

  const openSheet = () => { if (isAtOrderLimit) { setShowUpgradeModal(true); return; } setSheetOpen(true); };
  const openNew = (presetClient) => {
    if (isAtOrderLimit) {
      setShowUpgradeModal(true);
      return;
    }
    setSelected(null);
    const f = { ...EMPTY_FORM };
    if (presetClient) {
      f.client_id = String(presetClient.id);
      f.sender_name = presetClient.full_name || '';
      f.sender_phone = presetClient.phone || '';
      f.sender_address = joinAddress([presetClient.address_line1, presetClient.area, presetClient.city]);
      f.sender_lat = presetClient.latitude || '';
      f.sender_lng = presetClient.longitude || '';
    } else if (tenantInfo?.settings?.business_type === 'merchant') {
      // A merchant company ships its own orders (first-run choice on the live map), from the place it used last
      Object.assign(f, { sender_type: 'business' }, businessDefault());
    }
    placeAutoRef.current = f.sender_type === 'business';
    setForm(f);
    setStops([{ ...EMPTY_STOP, phone_code: getPhoneCodeForCountry(tenantInfo?.country), packages:[{ ...EMPTY_PKG }] }]);
    setOrderMode('single');
    setStep(1); setFormError(''); setShowForm(true);
  };

  const openEdit = async (order) => {
    setSelected(order);
    const editForm = {
      sender_type:    order.sender_type    || (order.client_id ? 'client' : 'business'),
      client_id:      order.client_id      || '',
      sender_name:    order.sender_name    || '',
      sender_phone:   order.sender_phone   || '',
      sender_address: order.sender_address || '',
      sender_lat:     order.sender_lat     || '',
      sender_lng:     order.sender_lng     || '',
      // Its pickup place, kept even when no longer offered (the stored address stays until another is picked)
      pickup_warehouse_id: order.pickup_warehouse_id != null && order.pickup_warehouse_id !== '' ? String(order.pickup_warehouse_id) : '',
      payment_method: order.payment_method || 'cod',
      discount:       order.discount       || '',
      internal_notes: order.notes          || '',
      pickup_notes:   order.pickup_notes   || '',
      pregenerated_token: '',
    };
    placeAutoRef.current = false;
    setForm(editForm);

    /* ---- Fetch packages for this order to rebuild stops ---- */
    let pkgs = [];
    try {
      // Use already-loaded drawerPackages if they belong to this order
      const cached = (drawerPackages || []).filter(p => p.order_id === order.id || p.order_id === Number(order.id));
      if (cached.length > 0) {
        pkgs = cached;
      } else {
        const pkgRes = await api.get(`/packages/order/${order.id}`);
        if (pkgRes.success) pkgs = pkgRes.data?.packages || [];
      }
    } catch {}
    await loadCountries(); // the codes splitPhone matches against
    const defaultCode = getPhoneCodeForCountry(tenantInfo?.country);

    if (pkgs.length > 0) {
      /* Packages → stops. The wizard saves each package's stop (stop_seq); older packages are grouped
         by recipient (name + phone + address), and a package without a stop_seq joins a stop with the
         same recipient. */
      const groups = [], bySeq = new Map(), byKey = new Map();
      [...pkgs].sort((a, b) => (a.sequence || 0) - (b.sequence || 0)).forEach(p => {
        const seq = p.stop_seq == null || p.stop_seq === '' || isNaN(p.stop_seq) ? null : Number(p.stop_seq);
        const key = `${(p.recipient_name || '').trim()}|${(p.recipient_phone || '').trim()}|${(p.address || '').trim()}`;
        let g = seq != null ? bySeq.get(seq) : byKey.get(key);
        if (!g) {
          g = { seq, pkgs: [] };
          groups.push(g);
          if (seq != null) bySeq.set(seq, g);
        }
        if (!byKey.has(key)) byKey.set(key, g);
        g.pkgs.push(p);
      });
      groups.sort((a, b) => ((a.seq ?? Infinity) - (b.seq ?? Infinity)) || 0); // stable: unsequenced stops last, in package order

      /* Each stop's fee and discount is what its packages carry. When those don't add up to the
         order's (orders saved before per-stop fees), the order's is split evenly in cents, the
         remainder on the last stop, so the total is unchanged. */
      const perStop = (k, total) => {
        const sums = groups.map(g => Math.round(sumPkgs(g.pkgs, k) * 100) / 100);
        if (Math.abs(sums.reduce((a, v) => a + v, 0) - total) < 0.005) return sums;
        const cents = Math.round(total * 100), each = Math.floor(cents / groups.length);
        return groups.map((_, i) => (i === groups.length - 1 ? cents - each * (groups.length - 1) : each) / 100);
      };
      const fees = perStop('delivery_fee', parseFloat(order.delivery_fee) || 0);
      const discounts = perStop('discount', parseFloat(order.discount) || 0);

      const formStops = groups.map((g, i) => {
        const p = g.pkgs[0];
        const o = i === 0 ? order : {}; // the order's own recipient fields are its first stop's
        return {
          recipient_name:    p.recipient_name  || order.recipient_name  || '',
          ...splitPhone(p.recipient_phone || order.recipient_phone, defaultCode),
          recipient_email:   p.recipient_email || '',
          recipient_address: p.address          || o.recipient_address || '',
          recipient_area:    p.area             || o.recipient_area    || '',
          recipient_emirate: p.emirate          || o.recipient_emirate || '',
          address_type:      p.address_type     || o.address_type      || '',
          building_name:     p.building_name    || o.building_name     || '',
          floor_number:      p.floor_number     || o.floor_number      || '',
          flat_number:       p.flat_number      || o.flat_number       || '',
          recipient_lat:     p.lat              || o.recipient_lat     || '',
          recipient_lng:     p.lng              || o.recipient_lng     || '',
          zone_id:           p.zone_id          || order.zone_id       || '',
          order_type:        p.order_type       || order.order_type    || 'standard',
          delivery_fee:      String(fees[i]), // keep a stored 0 (see withQuote)
          scheduled_at:      order.scheduled_at ? order.scheduled_at.slice(0,16) : '',
          // A package's payment method is its stop's only on wizard multi-stop orders; other
          // writers leave the column at its 'cod' default, so a prepaid order would turn COD
          payment_method:    (groups.length > 1 && g.seq != null && p.payment_method) || order.payment_method || 'cod',
          discount:          discounts[i] ? String(discounts[i]) : '',
          _mapOpen: false,
          packages: g.pkgs.map(pk => ({
            category:             pk.category             || 'parcel',
            weight_kg:            pk.weight_kg            || '',
            dimensions:           pk.dimensions           || '',
            cod_amount:           pk.cod_amount           || '',
            description:          pk.description          || '',
            special_instructions: pk.special_instructions || '',
          })),
        };
      });
      // The stored fee stands until a pricing input changes (see stopPriceSig)
      formStops.forEach(s => { s._priceSig = stopPriceSig(s, editForm); s._savedFee = s.delivery_fee; });
      setStops(formStops);
      setOrderMode(formStops.length > 1 ? 'multi' : 'single');
    } else {
      /* Fallback: single stop from flattened order data */
      const stop = {
        recipient_name:    order.recipient_name    || '',
        ...splitPhone(order.recipient_phone, defaultCode),
        recipient_email:   order.recipient_email   || '',
        recipient_address: order.recipient_address || '',
        recipient_area:    order.recipient_area    || '',
        recipient_emirate: order.recipient_emirate || '',
        recipient_lat:     order.recipient_lat     || '',
        recipient_lng:     order.recipient_lng     || '',
        zone_id:           order.zone_id           || '',
        order_type:        order.order_type        || 'standard',
        delivery_fee:      order.delivery_fee != null ? String(order.delivery_fee) : '',
        scheduled_at:      order.scheduled_at ? order.scheduled_at.slice(0,16) : '',
        payment_method:    order.payment_method    || 'cod',
        discount:          order.discount          || '',
        _mapOpen: false,
        packages: [{
          category:             order.category             || 'parcel',
          weight_kg:            order.weight_kg            || '',
          dimensions:           order.dimensions           || '',
          cod_amount:           order.cod_amount           || '',
          description:          order.description          || '',
          special_instructions: order.special_instructions || '',
        }],
      };
      stop._priceSig = stopPriceSig(stop, editForm);
      stop._savedFee = stop.delivery_fee;
      setStops([stop]);
      setOrderMode('single');
    }
    setStep(1); setFormError(''); setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false); setSelected(null); setForm({ ...EMPTY_FORM }); setFormError('');
    setStep(1); setPreTokenValidation(null); placeAutoRef.current = false;
    setStops([{ ...EMPTY_STOP, packages:[{ ...EMPTY_PKG }] }]); setOrderMode('single');
    if (backToMapRef.current) { backToMapRef.current = false; navigate('/live-map'); }
  };

  /* Esc / × / Cancel on the wizard: ask before throwing away typed data.
     formTouchedRef is set by any input/change event inside the wizard. */
  const formTouchedRef = useRef(false);
  useEffect(() => { if (showForm) formTouchedRef.current = false; }, [showForm]);
  const requestCloseForm = async () => {
    if (saving) return;
    if (formTouchedRef.current || step > 1) {
      const ok = await confirm({
        title: selected ? t('orders.discard.edit_title', 'Discard your changes?') : t('orders.discard.new_title', 'Discard this order?'),
        message: t('orders.discard.message', 'What you entered will be lost.'),
        confirmLabel: t('orders.discard.confirm', 'Discard'),
        cancelLabel: t('orders.discard.keep', 'Keep editing'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    closeForm();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step !== STEPS.length) return;
    if (quotingFees) return; // a stop's fee is still being priced — the button shows this
    const err = validateStep();
    if (err) { setFormError(err); return; }
    // A drop-off outside every zone used to be accepted silently, priced by the fallback rule
    // (Dubai Mall from Musaffah: AED 297.86 with no zone). New orders ask first.
    if (!selected) {
      const active = zones.filter(isZoneActive);
      const outside = active.length ? stops.map((st, i) => ({ st, i })).filter(({ st }) =>
        st.recipient_lat && st.recipient_lng && !detectZoneAt(active, Number(st.recipient_lat), Number(st.recipient_lng))) : [];
      if (outside.length) {
        const fee = outside.reduce((a, { st }) => a + (parseFloat(st.delivery_fee) || 0), 0);
        const ok = await confirm({
          title: t('orders.wizard.outside_title', 'Outside your delivery zones'),
          message: t('orders.wizard.outside_confirm', '{{stops}}: outside all your delivery zones, so no zone price applies. Delivery fee: {{fee}}. Create the order anyway?', {
            stops: outside.map(({ i }) => `${t('orders.stops.stop_label')} ${i + 1}`).join(', '), fee: fmtAED(fee),
          }),
          confirmLabel: t('orders.wizard.create_anyway', 'Create anyway'), tone: 'primary',
        });
        if (!ok) return;
      }
    }
    setFormError(''); setSaving(true);
    try {
      // Re-validate barcode token before submit so invalid tokens surface at step 1, not step 4
      if (form.pregenerated_token) {
        const tokenRes = await api.post('/orders/validate-pregenerated', { tracking_token: form.pregenerated_token });
        if (!tokenRes.success || !tokenRes.data?.valid) {
          const reason = tokenRes.data?.reason;
          setFormError(
            reason === 'already_used'
              ? `Barcode already linked to order ${tokenRes.data?.order_number || ''} — please clear the barcode field`
              : reason === 'expired'
              ? 'Barcode token has expired — please clear the barcode field'
              : 'Barcode token not found — please go back and clear the barcode field'
          );
          setStep(1);
          setSaving(false);
          return;
        }
      }
      const first = stops[0];
      const firstPkg = first.packages[0] || {};

      const payload = {
        client_id: form.sender_type === 'client' ? (form.client_id || undefined) : undefined,
        sender_type: form.sender_type || 'client',
        sender_name: form.sender_name, sender_phone: form.sender_phone,
        sender_address: form.sender_address,
        sender_lat: form.sender_lat || undefined, sender_lng: form.sender_lng || undefined,
        recipient_name: first.recipient_name, recipient_phone: joinPhone(first),
        recipient_email: first.recipient_email || undefined,
        recipient_address: first.recipient_address,
        recipient_area: first.recipient_area || undefined,
        recipient_emirate: first.recipient_emirate || undefined,
        address_type: first.address_type || undefined,
        building_name: first.building_name || undefined,
        floor_number: first.floor_number || undefined,
        flat_number: first.flat_number || undefined,
        recipient_lat: first.recipient_lat || undefined, recipient_lng: first.recipient_lng || undefined,
        zone_id: first.zone_id || undefined,
        order_type: mostUrgentOrderType(stops.map(s => s.order_type || 'standard')),
        scheduled_at: first.scheduled_at || undefined,
        category: firstPkg.category || 'parcel',
        weight_kg: parseFloat(firstPkg.weight_kg) || 0,
        dimensions: firstPkg.dimensions || undefined,
        description: firstPkg.description || undefined,
        special_instructions: firstPkg.special_instructions || undefined,
        payment_method: stops[0]?.payment_method || form.payment_method || 'cod',
        cod_amount: reviewTotals.cod || 0,
        delivery_fee: reviewTotals.fee || 0,
        discount: reviewTotals.discount || 0,
        notes: form.internal_notes || undefined,
        pickup_notes: form.pickup_notes || '', // sent even when empty: '' clears them on edit (left out, the API keeps them)
        pregenerated_token: form.pregenerated_token || undefined,
      };

      // Clean up
      Object.keys(payload).forEach(k => { if (payload[k] === undefined) delete payload[k]; });
      if (!payload.cod_amount) payload.cod_amount = 0;
      if (!payload.delivery_fee) payload.delivery_fee = 0;
      if (!payload.discount) payload.discount = 0;
      if (!payload.weight_kg) payload.weight_kg = 0;

      // A pickup place (business sender): the server puts its address and pin on the order. An edit sends
      // it only when the choice changed (null = back to the main address), so a place that is no longer
      // offered stays on the order until another one is picked.
      const placeId = form.sender_type === 'business' ? (form.pickup_warehouse_id || '') : '';
      const placeChanged = !!selected && placeId !== String(selected.pickup_warehouse_id ?? '');
      if (!selected && placeId) payload.pickup_warehouse_id = Number(placeId);
      else if (placeChanged) payload.pickup_warehouse_id = placeId ? Number(placeId) : null;

      // Build packages from all stops. Each carries its stop (stop_seq) and the stop's type; the stop's
      // fee and discount ride on its first package, so the packages add up to the order.
      const allPkgs = [];
      stops.forEach((s, sIdx) => {
        s.packages.forEach((p, pIdx) => {
          allPkgs.push({
            recipient_name: s.recipient_name, recipient_phone: joinPhone(s), recipient_email: s.recipient_email || '',
            recipient_address: s.recipient_address, recipient_area: s.recipient_area || '',
            recipient_emirate: s.recipient_emirate || '',
            address_type: s.address_type || '', building_name: s.building_name || '',
            floor_number: s.floor_number || '', flat_number: s.flat_number || '',
            recipient_lat: s.recipient_lat || '', recipient_lng: s.recipient_lng || '',
            zone_id: s.zone_id || '',
            order_type: s.order_type || 'standard', stop_seq: sIdx + 1,
            category: p.category || 'parcel', weight_kg: p.weight_kg || '',
            dimensions: p.dimensions || '', cod_amount: p.cod_amount || '0',
            description: p.description || '', special_instructions: p.special_instructions || '',
            payment_method: s.payment_method || 'cod',
            delivery_fee: pIdx === 0 ? (s.delivery_fee || '0') : '0',
            discount: pIdx === 0 ? (s.discount || '0') : '0',
          });
        });
      });
      const validPkgs = allPkgs.filter(p => p.recipient_name && p.recipient_phone && p.recipient_address);
      if (validPkgs.length > 0) payload.packages = validPkgs;

      const res = selected
        ? await api.put(`/orders/${selected.id}`, payload)
        : await api.post('/orders', payload);
      if (res.success) {
        if (form.sender_type === 'business' && (!selected || placeChanged)) rememberPlace(placeId);
        const backToMap = !selected && backToMapRef.current;
        backToMapRef.current = false;
        closeForm();
        if (backToMap) {
          dispatchPlanUpdate();
          navigate(`/live-map?created=${encodeURIComponent(res.data?.order_number || '')}`);
          return;
        }
        fetchOrders();
        fetchStats();
        if (!selected) dispatchPlanUpdate(); // notify sidebar plan badge on new order
        showToast(selected
          ? t('orders.toast.updated')
          : `${t('orders.toast.created')} \u2014 ${res.data?.order_number || ''}${validPkgs.length > 0 ? ` (${validPkgs.length} ${t('orders.stops.packages_total')})` : ''}`);
      } else {
        if (res.upgrade_required) { setShowUpgradeModal(true); setFormError(''); }
        // Settings › Delivery limits (Max COD per drop-off, max weight per package)
        else if (res.code === 'COD_LIMIT') setFormError(t('orders.validation.cod_over_limit', { value: `${cur} ${Number(res.value).toFixed(2)}`, limit: `${cur} ${Number(res.limit).toFixed(2)}`, defaultValue: 'COD of {{value}} is above your limit of {{limit}} for one stop. Change the amount, or raise Max COD in Settings › Delivery.' }));
        else if (res.code === 'PHONE_INVALID') setFormError(t('orders.validation.recipient_phone_check', 'Check the recipient’s phone number: it has too few or too many digits for its country.'));
        else if (res.code === 'DISCOUNT_ABOVE_FEE') setFormError(t('orders.validation.discount_above_fee', { discount: `${cur} ${Number(res.discount).toFixed(2)}`, fee: `${cur} ${Number(res.fee).toFixed(2)}`, defaultValue: 'The discount ({{discount}}) can’t be more than the delivery fee ({{fee}}).' }));
        // The pickup place was switched off or removed meanwhile: fetch the places again and ask for another
        else if (res.code === 'PICKUP_PLACE_NOT_FOUND') { reloadPickupPlaces(); setFormError(t('orders.form.place_not_found', 'Choose one of your pickup places')); }
        else if (res.code === 'WEIGHT_LIMIT') setFormError(t('orders.validation.weight_over_limit', { value: res.value, limit: res.limit, defaultValue: 'A package of {{value}} kg is above your limit of {{limit}} kg. Change the weight, or raise Max Weight in Settings › Delivery.' }));
        else setFormError(res.message || t('orders.toast.save_failed'));
      }
    } catch { setFormError(t('orders.toast.network_error')); }
    finally { setSaving(false); }
  };

  const handleStatusChange = async (orderId, newStatus, note = '', extra = {}) => {
    // If changing to "assigned", show driver picker instead of direct status change
    if (newStatus === 'assigned') {
      const order = drawerFull || drawer;
      if (!order?.driver_id) {
        setDriverPicker({ orderId });
       
        return;
      }
    }
    // Pickup Assigned / Delivery Assigned come with a driver and the day: the picker sets both
    if (newStatus === 'pickup_assigned' || newStatus === 'delivery_assigned') {
      const order = drawerFull || drawer;
      const pickup = newStatus === 'pickup_assigned';
      setDriverPicker(pickup
        ? { orderId, pickup: true, hasPickupDriver: Number(order?.pickup_driver_explicit) === 1 && !!order?.pickup_driver_id }
        : { orderId });
     
      return;
    }
    const inDrawer = drawer && drawer.id === orderId;
    if (inDrawer) setDrawerStatusError('');
    setStatusBusy(true);
    try {
      const res = await api.patch(`/orders/${orderId}/status`, { status: newStatus, note, ...extra });
      if (res.success) {
        fetchOrders(); fetchStats();
        showToast(t('orders.toast.status_updated', { status: t(`orders.status.${newStatus}`) }));
        if (drawerFull && drawerFull.id === orderId) {
          setDrawerFull(prev => ({ ...prev, status: newStatus }));
        }
        if (inDrawer) refreshDrawer(orderId);
        return true;
      }
      // Rejected (e.g. 400 INVALID_TRANSITION) — say why instead of silently reverting
      // Build known rejections from the machine-readable fields so the whole message is translated
      let msg = res.message || t('orders.toast.status_failed');
      if (res.code === 'INVALID_TRANSITION' && res.from && res.to) {
        msg = t('orders.transition.cannot', 'Cannot change status from {{from}} to {{to}}', { from: t(`orders.status.${res.from}`), to: t(`orders.status.${res.to}`) });
      } else if (res.code === 'DRIVER_REQUIRED') {
        msg = t('orders.transition.need_driver', 'Assign a driver first');
      } else if (res.code === 'PICKUP_DRIVER_REQUIRED') {
        msg = t('orders.transition.need_pickup_driver', 'Assign a pickup driver first');
      } else if (res.code === 'NOT_READY') {
        msg = t('orders.transition.not_ready', 'This step is not available yet. Try again in a minute.');
      } else if (res.code === 'WAREHOUSE_REQUIRED') {
        msg = t('warehouses.required', 'Choose the warehouse the order is in');
      } else if (res.code === 'WAREHOUSE_NOT_FOUND') {
        msg = t('warehouses.not_found', 'That warehouse is no longer available. Choose another one.');
      }
      if (res.code === 'INVALID_TRANSITION' && Array.isArray(res.allowed)) {
        msg += ' — ' + (res.allowed.length
          ? t('orders.transition.allowed_next', 'Allowed next: {{list}}', { list: res.allowed.map(s => t(`orders.status.${s}`)).join(', ') })
          : t('orders.transition.final_status', 'This order is in a final status.'));
      }
      showToast(msg, 'error');
      if (inDrawer) setDrawerStatusError(msg);
      if (res.code === 'INVALID_TRANSITION') {
        // Our copy of the order may be stale — resync list + drawer with the server
        fetchOrders(); fetchStats();
        if (inDrawer) {
          api.get(`/orders/${orderId}`).then(r => { if (r.success) setDrawerFull(r.data); }).catch(() => {});
        }
      } else if (res.code === 'DRIVER_REQUIRED') {
        setDriverPicker({ orderId });
      } else if (res.code === 'PICKUP_DRIVER_REQUIRED') {
        setDriverPicker({ orderId, pickup: true });
      } else if (res.code === 'WAREHOUSE_REQUIRED' || res.code === 'WAREHOUSE_NOT_FOUND') {
        reloadWarehouses(); setWhPick({ orderId });
      }
    } catch {
      showToast(t('orders.toast.status_network_error'), 'error');
      if (inDrawer) setDrawerStatusError(t('orders.toast.status_network_error'));
    } finally { setStatusBusy(false); }
    return false;
  };

  /* Why a status option is unavailable from the current status. (C1 `requirements` are extra
     preconditions on *allowed* moves — e.g. Assigned needs a driver — handled where they apply.) */
  const blockReason = (from) => t('orders.transition.not_from', 'Not available while the order is {{status}}', { status: t(`orders.status.${from}`) });

  /* Every status change from the drawer goes through here:
     invalid → explain; cancelled/failed/delivered/returned → confirm first; others → apply. */
  const requestStatusChange = (order, next) => {
    const current = (drawerFull && drawerFull.id === order.id ? drawerFull.status : null) || order.status;
    if (!next || next === current) return;
    if (canTransition(current, next) === false) { setDrawerStatusError(blockReason(current)); return; }
    setDrawerStatusError('');
    if (next === 'cancelled') { setCancelConfirm({ ...order, status: current }); return; }
    if (next === 'failed') { setFailConfirm(order); return; }
    if (next === 'in_transit' && hasWarehouses) { setWhPick({ orderId: order.id }); return; }
    if (TERMINAL_STATUSES.includes(next)) { setStatusConfirm({ order, status: next }); return; }
    handleStatusChange(order.id, next);
  };

  const handleAssignDriver = async (driverId) => {
    if (!driverPicker) return;
    const driver = drivers.find(d => d.id === driverId);
    const state = driver ? classifyDriver(driver, t).state : null;
    const pickupMode = !!driverPicker.pickup;
    if (driver && driver.status === 'busy' && !(await confirm({ message: t('orderDetail.busy_driver_warning', 'This driver is currently busy. Are you sure you want to assign them?'), tone: 'primary' }))) return;
    // Offline / on break: the dispatcher decides (the driver gets the order when they open the app)
    if (state === 'offline' && !(await confirm({
      message: t('orders.driver_picker.offline_confirm', '{{name}} is offline: the driver app is not open. They get the order as soon as they open the app. Assign anyway?', { name: driver.full_name }),
      confirmLabel: t('orders.driver_picker.assign_anyway', 'Assign anyway'), tone: 'primary',
    }))) return;
    if (state === 'on_break' && !(await confirm({
      message: t('orders.driver_picker.break_confirm', '{{name}} is on a break and not taking orders right now. Assign anyway?', { name: driver.full_name }),
      confirmLabel: t('orders.driver_picker.assign_anyway', 'Assign anyway'), tone: 'primary',
    }))) return;
    // The day of this leg (run sheets), and how it reads in messages
    const day = pickDay || companyDay(0);
    const onDay = dayLabel(day, t, i18n.language);
    const dayError = (res) => (res?.code === 'BAD_DATE' ? t('assignDay.bad_date', 'Choose a day within a year from today') : null);
    // One order's pickup driver (Dispatch › Pickups does the same)
    if (pickupMode) {
      setAssigningDriver(driverId);
      try {
        const res = await api.post(`/pickup/${driverPicker.orderId}/assign-driver`, { driver_id: driverId || null, ...(driverId ? { pickup_date: day } : {}) });
        if (res.success) {
          fetchOrders(); fetchStats();
          showToast(driver
            ? `${t('orders.toast.pickup_driver_assigned', '{{name}} collects this order', { name: driver.full_name })} · ${onDay}`
            : t('orders.toast.pickup_driver_cleared', 'The delivery driver collects this order'));
          if (drawerFull && drawerFull.id === driverPicker.orderId) refreshDrawer(driverPicker.orderId);
          setDriverPicker(null);
        } else {
          const msg = dayError(res) || res.message || t('orders.toast.assign_failed');
          showToast(msg, 'error');
          setDriverPicker(p => (p ? { ...p, error: msg } : p));
        }
      } catch {
        showToast(t('orders.toast.status_network_error'), 'error');
        setDriverPicker(p => (p ? { ...p, error: t('orders.toast.status_network_error') } : p));
      } finally { setAssigningDriver(null); }
      return;
    }
    setAssigningDriver(driverId);
    try {
      const res = await api.patch(`/orders/${driverPicker.orderId}/assign-driver`, { driver_id: driverId, delivery_date: day });
      if (res.success) {
        fetchOrders(); fetchStats();
        const driver = drivers.find(d => d.id === driverId);
        showToast(`${t('orders.toast.driver_assigned', { name: driver?.full_name || '' })} · ${onDay}`);
        if (drawerFull && drawerFull.id === driverPicker.orderId) {
          setDrawerFull(prev => ({ ...prev, status: res.status || prev.status, driver_id: driverId, driver_name: driver?.full_name,
            delivery_date: res.delivery_date || prev.delivery_date }));
          refreshDrawer(driverPicker.orderId);
        }
        setDriverPicker(null);
      } else {
        const msg = dayError(res) || res.message || t('orders.toast.assign_failed');
        showToast(msg, 'error');
        setDriverPicker(p => (p ? { ...p, error: msg } : p)); // the picker overlay sits above toasts — repeat it inline
      }
    } catch {
      showToast(t('orders.toast.status_network_error'), 'error');
      setDriverPicker(p => (p ? { ...p, error: t('orders.toast.status_network_error') } : p));
    }
    finally { setAssigningDriver(null); }
  };

  const handleCancel = async () => {
    if (!cancelConfirm) return;
    const { id } = cancelConfirm;
    setCancelConfirm(null);
    await handleStatusChange(id, 'cancelled', 'Cancelled by admin');
  };

  /* Can this order be cancelled right now? Uses the state machine when known. */
  const canCancel = (status) => {
    const ok = canTransition(status, 'cancelled');
    return ok === null ? !['delivered','cancelled','returned'].includes(status) : ok;
  };

  const copyText = (text, successMsg) => {
    if (!navigator.clipboard) { showToast(t('orders.toast.copy_failed', 'Could not copy — please copy it manually'), 'error'); return Promise.resolve(false); }
    return navigator.clipboard.writeText(text)
      .then(() => { showToast(successMsg); return true; })
      .catch(() => { showToast(t('orders.toast.copy_failed', 'Could not copy — please copy it manually'), 'error'); return false; });
  };

  const copyToken = (token) => {
    copyText(token, t('orders.toast.token_copied', 'Tracking token copied')).then(ok => {
      if (ok) { setCopied(token); setTimeout(() => setCopied(''), 1500); }
    });
  };

  const openDrawer = (order) => {
    setDrawer(order);
    setDrawerFull(null);
    setDrawerStatusError('');
    fetchOrderDetail(order.id);
  };

  const closeDrawer = () => { setDrawer(null); setDrawerFull(null); setDrawerStops([]); setDrawerPackages([]); setDrawerStatusError(''); };

  /* Keyboard/focus behaviour for the drawer and every modal on this page
     (Esc closes the top-most one, focus is trapped and returned). */
  const { confirm, confirmDialog } = useConfirm();
  const drawerRef = useModalA11y(!!drawer, closeDrawer);
  const formModalRef = useModalA11y(showForm, requestCloseForm, { closeOnEsc: !saving });
  const cancelModalRef = useModalA11y(!!cancelConfirm, () => setCancelConfirm(null));

  /* CSV export — fetches ALL orders with current filters */
  const [exporting, setExporting] = useState(false);
  const exportCSV = async () => {
    setExporting(true);
    try {
      const p = new URLSearchParams({ page: 1, limit: 10000, export: '1' }); // export=1: past the 1,000 page cap
      if (filters.status)     p.append('status', filters.status);
      if (filters.search)     p.append('search', filters.search);
      if (filters.date_from)  p.append('date_from', filters.date_from);
      if (filters.date_to)    p.append('date_to', filters.date_to);
      if (filters.order_type) p.append('order_type', filters.order_type);
      if (filters.client_id)  p.append('client_id', filters.client_id);
      if (filters.day)        p.append(filters.day_kind === 'pickup' ? 'pickup_date' : 'delivery_date', filters.day);
      const res = await api.get(`/orders?${p}`);
      if (!res.success) { showToast(res.message || t('orders.toast.export_failed', 'Export failed. Please try again.'), 'error'); setExporting(false); return; }
      const allOrders = res.data || [];
      if (!allOrders.length) { showToast(t('orders.toast.export_empty', 'No orders match the current filters — nothing to export'), 'warning'); setExporting(false); return; }
      const headers = ['Order #','Status','Shipper','Recipient','Phone',getRegionLabel(tenant?.country, 'en'),'Zone','Type','Payment','COD Amount','Delivery Fee','Date'];
      const rows = allOrders.map(o => [
        o.order_number, o.status, o.client_name||'Walk-in', o.recipient_name, o.recipient_phone,
        o.recipient_emirate, o.zone_name||'', o.order_type, o.payment_method,
        o.cod_amount||0, o.delivery_fee||0, fmtDate(o.created_at)
      ]);
      const csv = [headers, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type:'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `orders-${new Date().toISOString().slice(0,10)}.csv`; a.click();
      URL.revokeObjectURL(url);
      showToast(t('orders.toast.exported', 'Exported {{count}} orders', { count: allOrders.length }));
    } catch (e) { console.error(e); showToast(t('orders.toast.export_failed', 'Export failed. Please try again.'), 'error'); }
    setExporting(false);
  };

  /* Changing any filter goes back to page 1 so results aren't hidden on a later page */
  const updateFilters = (patch) => { setFilters(f => ({ ...f, ...patch })); setPage(1); };
  const clearFilters = () => { setFilters(f => ({ status:'', search:'', date_from:'', date_to:'', order_type:'', client_id:'', day_kind: f.day_kind, day:'' })); setPage(1); };
  const activePreset = DATE_PRESETS.find(p => { const [f, to] = p.range(); return filters.date_from === f && filters.date_to === to; })?.key || '';
  const hasFilters = filters.status || filters.search || filters.date_from || filters.date_to || filters.order_type || filters.client_id || filters.day;
  const totalPages = Math.ceil(total / pageSize);

  /* ── MODULE B: Shipping Label helpers ──────────────────────── */
  const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
  const getAuthToken = () => localStorage.getItem('crm_token');

  const printSingleLabel = (orderId) => {
    const token = getAuthToken();
    const url = `${API_BASE_URL}/orders/${orderId}/label`;
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => {
        if (r.status === 401) { localStorage.removeItem('crm_token'); window.location.href = '/login'; throw new Error('Session expired'); }
        if (!r.ok) throw new Error('Label generation failed');
        return r.blob();
      })
      .then(blob => {
        if (!openBlobInTab(blob)) showToast(t('orders.toast.popup_blocked', 'Your browser blocked the pop-up — allow pop-ups for this site to view the label'), 'warning');
      })
      .catch(e => { console.error(e); showToast(t('orders.toast.label_failed', 'Failed to generate label'), 'error'); });
  };

  const toggleSelect = (id, e) => {
    e?.stopPropagation();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const pageAllSelected = orders.length > 0 && orders.every(o => selectedIds.has(o.id));
  const toggleAllSelect = () => {
    const ids = orders.map(o => o.id);
    setSelectedIds(prev => { const next = new Set(prev); ids.forEach(id => (pageAllSelected ? next.delete(id) : next.add(id))); return next; });
  };

  /* ═══════════════════════════════════════════════════════════
     RENDER
     ═══════════════════════════════════════════════════════════ */
  return (
    <div style={{ padding: _mob ? '16px 12px' : '28px 32px', maxWidth:1400, margin:'0 auto' }}>

      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems: _mob ? 'stretch' : 'flex-start', marginBottom: _mob ? 16 : 24, flexDirection: _mob ? 'column' : 'row', gap: _mob ? 12 : 0 }}>
        <div>
          <h2 style={{ margin:0, fontSize: _mob ? 20 : 26, fontWeight:900, color:'#1e293b' }}>{t('orders.title')}</h2>
          <p style={{ margin:'4px 0 0', color:'var(--gray-500)', fontSize:14 }}>
            {total > 0 ? t('orders.subtitle_count', { count: total }) : t('orders.subtitle_empty')}
          </p>
        </div>
        <div style={{ display:'flex', gap: _mob ? 8 : 10, flexWrap:'wrap' }}>
          <button onClick={() => navigate('/shipment-tracking')} title={t('orders.actions.track_shipments', 'Track shipments')} aria-label={t('orders.actions.track_shipments', 'Track shipments')}
            style={{ padding: _mob ? '8px 12px' : '10px 16px', borderRadius:10, border:'1px solid #bfdbfe',
              background:'#eff6ff', cursor:'pointer', fontWeight:600, fontSize: _mob ? 12 : 14,
              color:'#2563eb', display:'flex', alignItems:'center', gap: _mob ? 5 : 7 }}>
            <MapPin width={15} height={15} /> {!_mob && t('orders.actions.track')}
          </button>
          <button onClick={() => navigate('/dispatch')} title={t('orders.actions.dispatch_board', 'Dispatch board')}
            style={{ padding:'10px 16px', borderRadius:10, border:'1px solid #d9f99d',
              background:'#f7fee7', cursor:'pointer', fontWeight:600, fontSize:14,
              color:'#65a30d', display:'flex', alignItems:'center', gap:7 }}>
            <DeliveryTruck width={15} height={15} /> {t('orders.actions.dispatch')}
          </button>
          <button onClick={exportCSV} disabled={exporting} title={t('orders.actions.export_title', 'Export the filtered orders as CSV')}
            style={{ padding:'10px 16px', borderRadius:10, border:'1px solid #e2e8f0',
              background: exporting ? '#f8fafc' : '#fff',
              cursor: exporting ? 'not-allowed' : 'pointer', fontWeight:600, fontSize:14,
              color: exporting ? '#94a3b8' : '#475569',
              display:'flex', alignItems:'center', gap:7 }}>
            <Download width={15} height={15} /> {exporting ? t('orders.actions.exporting') : t('orders.actions.export')}
          </button>
          <button onClick={() => openSheet()}
            style={{ padding:'10px 22px', borderRadius:10, border:'none',
              background: isAtOrderLimit ? '#9ca3af' : 'linear-gradient(135deg,#f97316,#ea580c)', color:'#fff',
              cursor: isAtOrderLimit ? 'not-allowed' : 'pointer', fontWeight:700, fontSize:14, display:'flex', alignItems:'center', gap:7,
              boxShadow: isAtOrderLimit ? 'none' : '0 4px 14px rgba(249,115,22,0.3)' }}
            title={isAtOrderLimit ? `Order limit reached (${usage?.orders_this_month || '?'}/${usage?.orders_limit || '?'})` : ''}>
            <Plus width={16} height={16} /> {t('orders.new_order')}
          </button>
        </div>
      </div>

      {/* Order limit warning banner */}
      {isAtOrderLimit && (
        <div style={{ background:'#fef2f2', border:'1px solid #fecaca', borderRadius:10, padding:'12px 18px',
          marginBottom:16, display:'flex', alignItems:'center', gap:10, justifyContent:'space-between' }}>
          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
            <WarningTriangle width={18} height={18} style={{ color:'#dc2626' }} />
            <span style={{ color:'#991b1b', fontWeight:600, fontSize:14 }}>
              Order limit reached ({usage?.orders_this_month || 0}/{usage?.orders_limit || 0}).
              Upgrade your plan to create more orders.
            </span>
          </div>
          <button onClick={() => setShowUpgradeModal(true)}
            style={{ padding:'8px 18px', borderRadius:8, border:'none', background:'#dc2626', color:'#fff',
              cursor:'pointer', fontWeight:700, fontSize:13, whiteSpace:'nowrap' }}>
            Upgrade
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div style={{ display: _mob ? 'grid' : 'flex', gridTemplateColumns: _mob ? '1fr 1fr' : undefined, gap: _mob ? 10 : 16, marginBottom: _mob ? 16 : 24, flexWrap:'wrap' }}>
        {/* stats.total_revenue is what deliveries earned, as Reports counts revenue (delivered fees
            less discounts). It used to sum every order's fee, cancelled and failed ones too. */}
        <KPICard icon={Package}       label={t('orders.stats.total_orders')}  value={stats.total || 0}
          sub={`${t('orders.stats.today_count', { count: stats.today||0 })} · ${t('orders.stats.earned_deliveries', { amount: fmtAED(stats.total_revenue), defaultValue: '{{amount}} earned from deliveries' })}`} color="#244066" />
        <KPICard icon={Clock}         label={t('orders.stats.pending')}       value={stats.pending || 0}     sub={t('orders.stats.awaiting_confirmation')}            color="#d97706" />
        <KPICard icon={DeliveryTruck} label={t('orders.stats.in_transit')}    value={(Number(stats.in_transit) || 0) + (Number(stats.delivery_assigned) || 0)}
          sub={`${t('orders.stats.out_for_delivery_count', '{{count}} out for delivery', { count: stats.out_for_delivery||0 })} · ${t('orders.stats.picked_up_count', { count: stats.picked_up||0 })}`} color="#0369a1" />
        <KPICard icon={CheckCircle}   label={t('orders.stats.delivered')}     value={stats.delivered || 0}
          sub={t('orders.stats.delivered_rate', '{{rate}}% of all orders', { rate: stats.total ? Math.round(((Number(stats.delivered)||0) / Number(stats.total)) * 100) : 0 })} color="#16a34a" />
      </div>

      {/* Status filter chips — one horizontally scrollable row at every width */}
      <style>{`.ord-chip-row{scrollbar-width:thin}.ord-chip-row::-webkit-scrollbar{height:4px}.ord-chip-row::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:4px}`}</style>
      <div className="ord-chip-row" role="group" aria-label={t('orders.filters.status_group', 'Filter by status')}
        style={{ display:'flex', gap:6, flexWrap:'nowrap', marginBottom:16, overflowX:'auto', paddingBottom:4, WebkitOverflowScrolling: 'touch' }}>
        <button onClick={() => updateFilters({ status:'' })} aria-pressed={!filters.status}
          style={{ padding:'5px 14px', borderRadius:20, border: !filters.status ? '2px solid #244066' : '1px solid #e2e8f0',
            background: !filters.status ? '#eff6ff' : '#fff', color: !filters.status ? '#244066' :'#64748b',
            cursor:'pointer', fontWeight:700, fontSize:12, flexShrink:0, whiteSpace:'nowrap' }}>
          {t('orders.filters.all_with_count', { count: stats.total||0 })}
        </button>
        {Object.entries(STATUS_META).map(([k,m]) => (
          <button key={k} onClick={() => updateFilters({ status: filters.status===k ? '' : k })} aria-pressed={filters.status===k}
            style={{ padding:'5px 11px', borderRadius:20,
              border: filters.status===k ? `2px solid ${m.color}` : '1px solid #e2e8f0',
              background: filters.status===k ? m.bg : '#fff', color: filters.status===k ? m.color : '#64748b',
              cursor:'pointer', fontWeight:600, fontSize:12, display:'flex', alignItems:'center', gap:5,
              flexShrink:0, whiteSpace:'nowrap' }}>
            <span style={{ width:7, height:7, borderRadius:'50%', background:m.color }} />
            {t(`orders.status.${k}`)} ({stats[k]||0})
          </button>
        ))}
        {/* Delivered orders a customer returned stay Delivered (the counts above add up); this finds them */}
        <span aria-hidden="true" style={{ width:1, background:'#e2e8f0', margin:'2px 4px', flexShrink:0 }} />
        <button onClick={() => updateFilters({ status: filters.status === 'customer_returns' ? '' : 'customer_returns' })}
          aria-pressed={filters.status === 'customer_returns'}
          style={{ padding:'5px 11px', borderRadius:20,
            border: filters.status === 'customer_returns' ? '2px solid #c2410c' : '1px dashed #fdba74',
            background: filters.status === 'customer_returns' ? '#fff7ed' : '#fff', color: '#c2410c',
            cursor:'pointer', fontWeight:600, fontSize:12, flexShrink:0, whiteSpace:'nowrap' }}>
          {t('orders.filters.customer_returns', { count: stats.customer_returns || 0, defaultValue: 'Customer returns ({{count}})' })}
        </button>
      </div>

      {/* Filter bar */}
      <div style={{ display:'flex', gap:10, marginBottom:20, flexWrap:'wrap', alignItems:'center' }}>
        <div style={{ position:'relative', flex:1, minWidth:220 }}>
          <Search width={15} height={15} style={{ position:'absolute', [isRTL?'right':'left']:12, top:'50%', transform:'translateY(-50%)', color:'#94a3b8' }} />
          <input type="text" placeholder={t('orders.filters.search_placeholder')}
            value={filters.search} onChange={e => updateFilters({ search:e.target.value })}
            aria-label={t('orders.filters.search_placeholder')}
            style={{ ...INPUT, [isRTL?'paddingRight':'paddingLeft']:36, background:'#fff' }} />
        </div>
        <select value={filters.order_type} onChange={e=>updateFilters({ order_type:e.target.value })}
          aria-label={t('orders.filters.all_types')}
          style={{ ...INPUT, width:140, background:'#fff' }}>
          <option value="">{t('orders.filters.all_types')}</option>
          {ORDER_TYPES.map(ot => <option key={ot} value={ot}>{fmtType(ot)}</option>)}
        </select>
        <div style={{ width:220 }}>
          <ClientSearchSelect value={filters.client_id} onChange={(id) => updateFilters({ client_id: id })}
            emptyLabel={t('orders.filters.all_clients')} ariaLabel={t('orders.filters.all_clients')} />
        </div>
        {/* The day a leg is planned for (chosen when its driver was assigned) */}
        <div role="group" aria-label={t('orders.filters.planned_day', 'Planned day')} style={{ display:'flex', alignItems:'center', gap:6 }}>
          <select value={filters.day_kind} onChange={e => updateFilters({ day_kind: e.target.value })}
            aria-label={t('orders.filters.planned_day', 'Planned day')} style={{ ...INPUT, width:'auto', background:'#fff' }}>
            <option value="delivery">{t('assignDay.delivery', 'Delivery day')}</option>
            <option value="pickup">{t('assignDay.pickup', 'Pickup day')}</option>
          </select>
          <input type="date" value={filters.day} onChange={e => updateFilters({ day: e.target.value })}
            aria-label={filters.day_kind === 'pickup' ? t('assignDay.pickup', 'Pickup day') : t('assignDay.delivery', 'Delivery day')}
            style={{ ...INPUT, width:140, background:'#fff', ...(filters.day ? { border:'2px solid #7c3aed' } : {}) }} />
        </div>
        {/* Date range + quick presets */}
        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          <input type="date" value={filters.date_from} max={filters.date_to || undefined}
            onChange={e=>updateFilters({ date_from:e.target.value })}
            aria-label={t('orders.filters.date_from', 'From date')}
            style={{ ...INPUT, width:140 }} />
          <span style={{ color:'var(--gray-500)', fontSize:13 }}>{t('orders.filters.to')}</span>
          <input type="date" value={filters.date_to} min={filters.date_from || undefined}
            onChange={e=>updateFilters({ date_to:e.target.value })}
            aria-label={t('orders.filters.date_to', 'To date')}
            style={{ ...INPUT, width:140 }} />
          <div role="group" aria-label={t('orders.filters.date_presets', 'Quick date ranges')}
            style={{ display:'flex', gap:4, background:'#f1f5f9', borderRadius:9, padding:3 }}>
            {DATE_PRESETS.map(p => {
              const on = activePreset === p.key;
              return (
                <button key={p.key} type="button" aria-pressed={on}
                  onClick={() => { if (on) { updateFilters({ date_from:'', date_to:'' }); return; } const [f, to] = p.range(); updateFilters({ date_from:f, date_to:to }); }}
                  style={{ padding:'6px 10px', borderRadius:7, border:'none', cursor:'pointer', whiteSpace:'nowrap',
                    fontSize:12, fontWeight: on ? 700 : 600,
                    background: on ? '#244066' : 'transparent', color: on ? '#fff' : '#475569' }}>
                  {t(p.labelKey, p.fallback)}
                </button>
              );
            })}
          </div>
        </div>
        {hasFilters && (
          <button onClick={clearFilters}
            style={{ padding:'10px 14px', borderRadius:9, border:'1px solid #fecaca', background:'#fff5f5',
              color:'#dc2626', cursor:'pointer', fontWeight:600, fontSize:13, display:'flex', alignItems:'center', gap:5 }}>
            <Xmark width={14} height={14} /> {t('common.clear')}
          </button>
        )}
      </div>

      {/* ── Selected orders: bulk actions (the same bar as Dispatch) ── */}
      <BulkOrderBar selectedIds={selectedIds} setSelectedIds={setSelectedIds} orders={orders} drivers={drivers}
        onChanged={() => { fetchOrders(); fetchStats(); }} showToast={showToast} isAdmin={user?.role === 'admin'} />

      {/* ══════════════════════════════════════════════════════
         ORDERS TABLE
         ══════════════════════════════════════════════════════ */}
      <div style={{ background:'#fff', borderRadius:16, boxShadow:'0 1px 4px rgba(0,0,0,0.08)', overflow:'hidden' }}>
        {loading ? (
          <TableSkeleton rows={8} cols={7} />
        ) : orders.length === 0 ? (
          <div style={{ padding:60, textAlign:'center' }}>
            <Package width={48} height={48} style={{ color:'#cbd5e1', marginBottom:16 }} />
            <h3 style={{ color:'#1e293b', fontSize:16, fontWeight:700 }}>{t('orders.empty.title')}</h3>
            <p style={{ color:'var(--gray-500)', fontSize:14, marginBottom:18 }}>
              {hasFilters ? t('orders.empty.subtitle_filter') : t('orders.empty.subtitle_new')}
            </p>
            {!hasFilters && (
              <button onClick={() => openSheet()}
                style={{ padding:'10px 22px', borderRadius:10, border:'none', background:'#f97316', color:'#fff',
                  cursor:'pointer', fontWeight:700, fontSize:14 }}>
                <Plus width={16} height={16} /> {t('orders.new_order')}
              </button>
            )}
          </div>
        ) : (
          <>
            {_mob ? (
              /* ── Mobile card view ── */
              <div style={{ padding:'8px' }}>
                {orders.map(o => {
                  const sm = STATUS_META[o.status] || {};
                  const StIcon = sm.icon || Package;
                  return (
                    <div key={o.id} onClick={() => openDrawer(o)}
                      style={{ padding:'14px', marginBottom:8, borderRadius:12, border:'1px solid #f1f5f9',
                        background: selectedIds.has(o.id) ? '#fff7ed' : '#fff', cursor:'pointer', transition:'background 0.15s' }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:8 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                          <input type="checkbox" checked={selectedIds.has(o.id)} readOnly
                            onClick={e => toggleSelect(o.id, e)}
                            aria-label={t('orders.table.select_order', 'Select {{number}}', { number: o.order_number })}
                            style={{ cursor:'pointer', width:15, height:15, accentColor:'#f97316' }} />
                          <div>
                            <div dir="ltr" style={{ fontWeight:700, color:'#1e293b', fontSize:13, fontFamily:'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', unicodeBidi:'isolate' }}>{o.order_number}</div>
                            <div style={{ fontSize:11, color:'var(--gray-500)' }}>{fmtDate(o.created_at)} · {fmtTime(o.created_at)}</div>
                          </div>
                        </div>
                        <div style={{ textAlign:'end' }}>
                          <span style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'3px 10px',
                            borderRadius:20, fontSize:11, fontWeight:700, background:sm.bg, color:sm.color }}>
                            <StIcon width={12} height={12} /> {t(`orders.status.${o.status}`)}
                          </span>
                          <WarehouseLine order={o} />
                        </div>
                      </div>
                      <div style={{ display:'flex', gap:12, fontSize:12, color:'#475569', marginBottom:6 }}>
                        <div style={{ flex:1 }}>
                          <div style={{ fontSize:10, color:'var(--gray-500)', fontWeight:600, textTransform:'uppercase', marginBottom:2 }}>{t('orders.table.recipient')}</div>
                          <div style={{ fontWeight:600 }}>{o.recipient_name}</div>
                          <div style={{ display:'flex', alignItems:'center', gap:3, fontSize:11, color:'var(--gray-500)' }}>
                            <Phone width={10} height={10} /> <bdi dir="ltr">{o.recipient_phone}</bdi>
                          </div>
                          {Number(o.stop_count) > 1 && (
                            <div style={{ fontSize:11, fontWeight:700, color:'#7c3aed', marginTop:2 }}>
                              {t('orders.list.more_stops', { count: Number(o.stop_count) - 1, defaultValue: '+{{count}} more stops' })}
                            </div>
                          )}
                        </div>
                        <div style={{ flex:1 }}>
                          <div style={{ fontSize:10, color:'var(--gray-500)', fontWeight:600, textTransform:'uppercase', marginBottom:2 }}>{t('orders.table.client_sender')}</div>
                          <div style={{ fontWeight:600 }}>{o.client_name || o.sender_name || t('orders.walk_in')}</div>
                        </div>
                      </div>
                      <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                        {o.zone_name && (
                          <span style={{ display:'flex', alignItems:'center', gap:3, fontSize:11, color:'#475569' }}>
                            <MapPin width={11} height={11} color="#94a3b8" /> {o.zone_name}
                          </span>
                        )}
                        <span style={{ padding:'2px 8px', borderRadius:12, fontSize:10, fontWeight:600,
                          background:'#f1f5f9', color:'#475569' }}>
                          {fmtType(o.order_type)}
                        </span>
                        {o.total_packages > 0 && (
                          <span style={{ display:'inline-flex', alignItems:'center', gap:3,
                            padding:'2px 8px', borderRadius:12, fontSize:10, fontWeight:700,
                            background: o.delivered_packages >= o.total_packages ? '#dcfce7' : '#f1f5f9',
                            color: o.delivered_packages >= o.total_packages ? '#16a34a' : '#64748b' }}>
                            <Package width={10} height={10} />
                            {o.delivered_packages || 0}/{o.total_packages}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
            /* ── Desktop table view ── */
            <div style={{ overflowX:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:14 }}>
                <thead>
                  <tr style={{ background:'#f8fafc', borderBottom:'2px solid #f1f5f9' }}>
                    <th style={{ padding:'12px 8px 12px 16px', width:36 }} onClick={e => { e.stopPropagation(); toggleAllSelect(); }}>
                      <input type="checkbox" checked={pageAllSelected} readOnly
                        style={{ cursor:'pointer', width:15, height:15, accentColor:'#f97316' }}
                        title={t('orders.table.select_page', 'Select all orders on this page')} aria-label={t('orders.table.select_page', 'Select all orders on this page')} />
                    </th>
                    {[
                      { label: t('orders.table.order_num'), key: 'order_number' },
                      { label: t('orders.table.status'), key: 'status' },
                      { label: t('orders.table.client_sender'), key: '' },
                      { label: t('orders.table.recipient'), key: 'recipient' },
                      { label: t('orders.table.packages','Packages'), key: '' },
                      { label: t('orders.table.zone'), key: 'zone' },
                      { label: t('orders.table.type'), key: '' },
                      { label: t('orders.table.date'), key: 'date' },
                      { label: t('orders.table.delivered_at','Delivered At'), key: 'delivered_at' },
                      { label: '', key: '' },
                    ].map((h, i) => (
                      <th key={i}
                        style={{ padding:'12px 16px', textAlign: isRTL ? 'right' : 'left', fontWeight:700, fontSize:12,
                          color: sortBy === h.key ? '#244066' : '#64748b', textTransform:'uppercase', letterSpacing:'0.04em', whiteSpace:'nowrap',
                          cursor: h.key ? 'pointer' : 'default', userSelect:'none', transition:'color 0.15s' }}
                        onClick={h.key ? () => { if (sortBy === h.key) { setSortDir(d => d === 'asc' ? 'desc' : 'asc'); } else { setSortBy(h.key); setSortDir('asc'); } } : undefined}
                      >
                        {h.label}
                        {h.key && sortBy === h.key && <span style={{ marginLeft:4 }}>{sortDir === 'asc' ? '↑' : '↓'}</span>}
                        {h.key && sortBy !== h.key && <span style={{ marginLeft:4, opacity:0.3 }}>↕</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orders.map(o => (
                    <tr key={o.id} onClick={() => openDrawer(o)}
                      style={{ borderBottom:'1px solid #f8fafc', cursor:'pointer', transition:'background 0.15s',
                        background: selectedIds.has(o.id) ? '#fff7ed' : '#fff' }}
                      onMouseOver={e=>e.currentTarget.style.background=selectedIds.has(o.id)?'#fed7aa':'#fafbfc'}
                      onMouseOut={e=>e.currentTarget.style.background=selectedIds.has(o.id)?'#fff7ed':'#fff'}>
                      <td style={{ padding:'13px 8px 13px 16px', width:36 }} onClick={e => toggleSelect(o.id, e)}>
                        <input type="checkbox" checked={selectedIds.has(o.id)} readOnly
                          aria-label={t('orders.table.select_order', 'Select {{number}}', { number: o.order_number })}
                          style={{ cursor:'pointer', width:15, height:15, accentColor:'#f97316' }} />
                      </td>
                      <td style={{ padding:'13px 16px', minWidth:150 }}>
                        <OrderNumCell
                          orderNumber={o.order_number}
                          trackingToken={o.tracking_token}
                          onCopyToken={copyToken}
                          copied={copied}
                        />
                      </td>
                      <td style={{ padding:'13px 16px' }}>
                        <StatusPill status={o.status} />
                        <WarehouseLine order={o} />
                        {o.return_status && (
                          <div style={{ marginTop:5 }}>
                            <ReturnChip status={o.return_status} toSender={o.status === 'returned'}
                              onOpen={e => { e.stopPropagation(); navigate('/returns'); }} />
                          </div>
                        )}
                      </td>
                      <td style={{ padding:'13px 16px' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                          <Avatar name={o.client_name || o.sender_name || t('orders.walk_in')} size={34} />
                          <div>
                            <div style={{ fontWeight:600, color:'#1e293b', fontSize:13 }}>
                              {o.client_name || o.sender_name || t('orders.walk_in')}
                            </div>
                            {o.client_name && (
                              <div style={{ fontSize:11, color:'var(--gray-500)' }}>
                                <Building width={10} height={10} style={{ verticalAlign:'middle', [isRTL?'marginLeft':'marginRight']:3 }} />
                                {t('orders.table.client_label')}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding:'13px 16px' }}>
                        <div style={{ fontWeight:600, color:'#1e293b', fontSize:13 }}>{o.recipient_name}</div>
                        <div style={{ fontSize:11, color:'var(--gray-500)', display:'flex', alignItems:'center', gap:3 }}>
                          <Phone width={10} height={10} /> <bdi dir="ltr">{o.recipient_phone}</bdi>
                        </div>
                        {/* A multi-stop order is listed under its first recipient; the rest are counted */}
                        {Number(o.stop_count) > 1 && (
                          <div style={{ fontSize:11, fontWeight:700, color:'#7c3aed', marginTop:2 }}>
                            {t('orders.list.more_stops', { count: Number(o.stop_count) - 1, defaultValue: '+{{count}} more stops' })}
                          </div>
                        )}
                      </td>
                      {/* Packages column */}
                      <td style={{ padding:'13px 16px' }}>
                        {(o.total_packages > 0) ? (
                          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                            <span style={{ display:'inline-flex', alignItems:'center', gap:4,
                              padding:'3px 10px', borderRadius:20, fontSize:12, fontWeight:700,
                              background: o.delivered_packages >= o.total_packages ? '#dcfce7'
                                : o.delivered_packages > 0 ? '#fef3c7' : '#f1f5f9',
                              color: o.delivered_packages >= o.total_packages ? '#16a34a'
                                : o.delivered_packages > 0 ? '#d97706' : '#64748b' }}>
                              <Package width={12} height={12} />
                              {o.delivered_packages || 0}/{o.total_packages}
                            </span>
                          </div>
                        ) : (
                          <span style={{ fontSize:12, color:'var(--gray-400)' }}>—</span>
                        )}
                      </td>
                      <td style={{ padding:'13px 16px' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:5, fontSize:13, color:'#475569' }}>
                          <MapPin width={13} height={13} color="#94a3b8" />
                          {o.zone_name || o.recipient_emirate || '\u2014'}
                        </div>
                      </td>
                      <td style={{ padding:'13px 16px' }}>
                        <span style={{ padding:'3px 10px', borderRadius:20, fontSize:12, fontWeight:600,
                          background:'#f1f5f9', color:'#475569' }}>
                          {fmtType(o.order_type)}
                        </span>
                      </td>
                      <td style={{ padding:'13px 16px', minWidth:110, maxWidth:140 }}>
                        <div style={{ fontSize:12, color:'#475569', whiteSpace:'nowrap' }}>{fmtDate(o.created_at)}</div>
                        <div style={{ fontSize:10, color:'var(--gray-500)', whiteSpace:'nowrap' }}>{fmtTime(o.created_at)}</div>
                      </td>
                      <td style={{ padding:'13px 16px', minWidth:110, maxWidth:140 }}>
                        {o.delivered_at ? (
                          <>
                            <div style={{ fontSize:12, color:'#10b981', fontWeight:600, whiteSpace:'nowrap' }}>✓ {fmtDate(o.delivered_at)}</div>
                            <div style={{ fontSize:10, color:'#6ee7b7', whiteSpace:'nowrap' }}>{fmtTime(o.delivered_at)}</div>
                          </>
                        ) : (
                          <span style={{ fontSize:12, color:'var(--gray-400)' }}>—</span>
                        )}
                      </td>
                      <td style={{ padding:'13px 16px' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display:'flex', gap:6 }}>
                          <button onClick={() => printSingleLabel(o.id)}
                            title={o.total_packages > 1 ? t('orders.actions.print_package_labels', 'Print {{count}} package labels', { count: o.total_packages }) : t('orderDetail.print_shipping_label')}
                            aria-label={o.total_packages > 1 ? t('orders.actions.print_package_labels', 'Print {{count}} package labels', { count: o.total_packages }) : t('orderDetail.print_shipping_label')}
                            style={{ padding:'6px 8px', borderRadius:8, border:'1px solid #fed7aa', background:'#fff7ed',
                              color:'#ea580c', cursor:'pointer', display:'flex', alignItems:'center' }}>
                            <Printer width={13} height={13} />
                          </button>
                          {!['delivered','failed','returned','cancelled'].includes(o.status) && (
                            <button onClick={() => openEdit(o)} title={t('orders.actions.edit')}
                              style={{ padding:'6px 11px', borderRadius:8, border:'1px solid #e2e8f0', background:'#fff',
                                cursor:'pointer', fontSize:13, fontWeight:600, color:'#374151', display:'flex', alignItems:'center', gap:5 }}>
                              <EditPencil width={13} height={13} /> {t('orders.actions.edit')}
                            </button>
                          )}
                          {o.recipient_phone && (
                            <WhatsAppButton phone={o.recipient_phone} order={o} size="small" currency={cur} />
                          )}
                          {o.tracking_token && !['delivered','failed','returned','cancelled'].includes(o.status) && (
                            <button onClick={() => copyText(`${window.location.origin}/track/${o.tracking_token}`, t('orders.toast.tracking_copied'))}
                              title={t('orders.actions.copy_tracking_link', 'Copy public tracking link')} aria-label={t('orders.actions.copy_tracking_link', 'Copy public tracking link')}
                              style={{ padding:'6px 8px', borderRadius:8, border:'1px solid #bbf7d0', background:'#f0fdf4',
                                color:'#16a34a', cursor:'pointer', display:'flex', alignItems:'center' }}>
                              <ShareAndroid width={13} height={13} />
                            </button>
                          )}
                          {o.tracking_token && !['delivered','failed','returned','cancelled'].includes(o.status) && (
                            <button onClick={() => window.open(`/track/${o.tracking_token}`, '_blank')}
                              title={t('orders.actions.track_live')} aria-label={t('orders.actions.track_live')}
                              style={{ padding:'6px 8px', borderRadius:8, border:'1px solid #bfdbfe', background:'#eff6ff',
                                color:'#2563eb', cursor:'pointer', display:'flex', alignItems:'center' }}>
                              <OpenNewWindow width={13} height={13} />
                            </button>
                          )}
                          {canCancel(o.status) && (
                            <button onClick={() => setCancelConfirm(o)}
                              title={t('orders.actions.cancel_order')} aria-label={t('orders.actions.cancel_order')}
                              style={{ padding:'6px 10px', borderRadius:8, border:'1px solid #fecaca',
                                background:'#fff5f5', color:'#dc2626', cursor:'pointer', display:'flex', alignItems:'center' }}>
                              <Xmark width={13} height={13} />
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

            {/* Pagination */}
            {total > PAGE_SIZES[0] && (() => {
              /* build visible page numbers: always show first, last, current ±2, with ellipsis */
              const delta = 2;
              const range = [];
              for (let i = Math.max(2, page - delta); i <= Math.min(totalPages - 1, page + delta); i++) range.push(i);
              const pages = [1, ...range, totalPages].filter((v,i,a) => a.indexOf(v) === i).sort((a,b)=>a-b);
              const btnBase = { padding:'7px 11px', borderRadius:8, border:'1px solid #e2e8f0',
                fontSize:13, fontWeight:600, cursor:'pointer', minWidth:36, textAlign:'center' };
              return (
                <div style={{ padding:'14px 18px', borderTop:'1px solid #f1f5f9', display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8 }}>
                  <span style={{ fontSize:13, color:'#64748b', display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
                    <span>{t('common.showing')} {(page-1)*pageSize+1}–{Math.min(page*pageSize,total)} {t('common.of')} <strong>{total}</strong> {t('common.orders')}</span>
                    <label style={{ display:'flex', alignItems:'center', gap:6 }}>
                      {t('orders.pagination.rows', 'Rows per page')}
                      <select value={pageSize} onChange={e => {
                          const n = parseInt(e.target.value, 10);
                          setPageSize(n); setPage(1);
                          try { localStorage.setItem('orders_page_size', String(n)); } catch { /* private mode */ }
                        }}
                        style={{ padding:'5px 8px', borderRadius:8, border:'1px solid #e2e8f0', background:'#fff', fontSize:13 }}>
                        {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </label>
                  </span>
                  {totalPages > 1 && <div style={{ display:'flex', gap:6, alignItems:'center', flexWrap:'wrap' }}>
                    <button disabled={page===1} onClick={() => setPage(p=>p-1)}
                      style={{ ...btnBase, background:page===1?'#f8fafc':'#fff', cursor:page===1?'not-allowed':'pointer',
                        display:'flex', alignItems:'center', gap:4, opacity:page===1?0.5:1 }}>
                      {isRTL ? <NavArrowRight width={14} height={14} /> : <NavArrowLeft width={14} height={14} />} {t('orders.pagination.prev')}
                    </button>
                    {pages.map((p2, i) => {
                      const prev = pages[i - 1];
                      return (
                        <Fragment key={p2}>
                          {prev && p2 - prev > 1 && (
                            <span key={`e${p2}`} style={{ padding:'7px 4px', fontSize:13, color:'var(--gray-500)' }}>…</span>
                          )}
                          <button key={p2} onClick={() => setPage(p2)}
                            style={{ ...btnBase,
                              background: p2 === page ? '#244066' : '#fff',
                              color: p2 === page ? '#fff' : '#374151',
                              border: p2 === page ? '1px solid #244066' : '1px solid #e2e8f0',
                              fontWeight: p2 === page ? 800 : 600 }}>
                            {p2}
                          </button>
                        </Fragment>
                      );
                    })}
                    <button disabled={page>=totalPages} onClick={() => setPage(p=>p+1)}
                      style={{ ...btnBase, background:page>=totalPages?'#f8fafc':'#fff', cursor:page>=totalPages?'not-allowed':'pointer',
                        display:'flex', alignItems:'center', gap:4, opacity:page>=totalPages?0.5:1 }}>
                      {t('orders.pagination.next')} {isRTL ? <NavArrowLeft width={14} height={14} /> : <NavArrowRight width={14} height={14} />}
                    </button>
                  </div>}
                </div>
              );
            })()}
          </>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════
         ORDER DETAIL DRAWER
         ══════════════════════════════════════════════════════ */}
      {drawer && (() => {
        const drawerStatus = drawerFull?.status || drawer.status;
        const drawerNext = nextStatuses(drawerStatus); // null when the state machine isn't known
        return (
        <>
          <div onClick={closeDrawer}
            style={{ position:'fixed', inset:0, background:'rgba(15,23,42,0.5)', zIndex:9990, backdropFilter:'blur(4px)' }} />
          <div ref={drawerRef} role="dialog" aria-modal="true" aria-label={`${t('orders.tooltip.order_number')} ${drawer.order_number}`}
            style={{ position:'fixed', top:0, [isRTL?'left':'right']:0, bottom:0, width:560, maxWidth:'96vw',
            background:'#ffffff', zIndex:9991, overflowY:'auto',
            boxShadow: isRTL ? '8px 0 50px rgba(0,0,0,0.18)' : '-8px 0 50px rgba(0,0,0,0.18)', display:'flex', flexDirection:'column' }}>

            {/* ── Drawer Header ── */}
            <div style={{ background:'linear-gradient(135deg,#0f172a,#1e293b)', padding:'22px 24px 20px', position:'relative' }}>
              <button onClick={closeDrawer} title={t('common.close')} aria-label={t('common.close')} data-autofocus
                style={{ position:'absolute', top:16, [isRTL?'left':'right']:16, background:'rgba(255,255,255,0.12)',
                  border:'none', color:'#fff', width:32, height:32, borderRadius:10,
                  cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
                  transition:'background 0.2s' }}
                onMouseOver={e => e.currentTarget.style.background='rgba(255,255,255,0.2)'}
                onMouseOut={e => e.currentTarget.style.background='rgba(255,255,255,0.12)'}>
                <Xmark width={16} height={16} />
              </button>

              {/* Order number + tracking */}
              <div style={{ display:'flex', alignItems:'center', gap:14, marginBottom:14 }}>
                <div style={{ width:44, height:44, borderRadius:12,
                  background:'linear-gradient(135deg,#3b82f6,#2563eb)',
                  display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0,
                  boxShadow:'0 4px 12px rgba(59,130,246,0.3)' }}>
                  <Package width={22} height={22} color="#fff" />
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div dir="ltr" style={{ color:'#fff', fontWeight:800, fontSize:18, letterSpacing:'-0.3px', unicodeBidi:'isolate', display:'inline-block' }}>{drawer.order_number}</div>
                  <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:3 }}>
                    <span style={{ color:'#94a3b8', fontSize:11, fontFamily:'monospace', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                      {drawer.tracking_token}
                    </span>
                    <button onClick={() => copyToken(drawer.tracking_token)}
                      title={t('orders.tooltip.copy_tracking_token', 'Copy tracking token')} aria-label={t('orders.tooltip.copy_tracking_token', 'Copy tracking token')}
                      style={{
                      background:'rgba(255,255,255,0.1)', border:'none', borderRadius:4,
                      padding:'2px 6px', cursor:'pointer', color:'#cbd5e1', fontSize:10, fontWeight:600,
                      display:'flex', alignItems:'center', gap:3,
                    }}>
                      <Copy width={10} height={10} /> {copied === drawer.tracking_token ? t('orders.drawer.copied') : t('orders.drawer.copy')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Status + quick change — only valid next statuses are selectable (state machine from the API) */}
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom: drawerNext || drawerStatusError ? 6 : 14, flexWrap:'wrap' }}>
                <StatusPill status={drawerStatus} />
                {(drawerFull?.customer_return?.status || drawer.return_status) && (
                  <ReturnChip status={drawerFull?.customer_return?.status || drawer.return_status} toSender={drawerStatus === 'returned'}
                    onOpen={() => { closeDrawer(); navigate('/returns'); }} />
                )}
                {drawerFull?.return_for && (
                  <span style={{ fontSize:11, fontWeight:700, color:'#7c3aed', background:'#f5f3ff', border:'1px solid #ddd6fe', padding:'2px 9px', borderRadius:12 }}>
                    {t('orders.list.pickup_for_return', { order: drawerFull.return_for.order_number, ret: `RET-${String(drawerFull.return_for.id).padStart(4, '0')}`, defaultValue: 'Return pickup for {{order}} ({{ret}})' })}
                  </span>
                )}
                <select value={drawerStatus} disabled={statusBusy || (drawerNext !== null && drawerNext.length === 0)}
                  onChange={e => requestStatusChange(drawerFull || drawer, e.target.value)}
                  aria-label={t('orders.transition.change_status', 'Change status')}
                  title={drawerNext !== null && drawerNext.length === 0
                    ? t('orders.transition.final_status', 'This order is in a final status.')
                    : t('orders.transition.change_status', 'Change status')}
                  style={{ padding:'5px 10px', borderRadius:8, border:'1px solid rgba(255,255,255,0.15)',
                    background:'rgba(255,255,255,0.06)', color:'#cbd5e1', fontSize:11, fontWeight:600,
                    cursor: statusBusy || (drawerNext !== null && drawerNext.length === 0) ? 'not-allowed' : 'pointer', maxWidth:'100%' }}>
                  {Object.keys(STATUS_META).map(k => {
                    const blocked = k !== drawerStatus && canTransition(drawerStatus, k) === false;
                    return (
                      <option key={k} value={k} disabled={blocked} title={blocked ? blockReason(drawerStatus) : undefined}
                        style={{ color: blocked ? '#94a3b8' : '#1e293b' }}>
                        {t(`orders.status.${k}`)}{blocked ? ` — ${t('orders.transition.unavailable', 'not available')}`
                          : (((k === 'assigned' && !(drawerFull || drawer).driver_id) || k === 'pickup_assigned' || k === 'delivery_assigned') && k !== drawerStatus ? ` — ${t('orders.transition.pick_driver', 'choose a driver')}`
                          // Confirmed after Assigned / Failed sends the order back to Unassigned without its driver
                          : (k === 'confirmed' && ['assigned', 'failed'].includes(drawerStatus) ? ` — ${drawerStatus === 'failed'
                              ? t('orders.transition.retry_queue', 'try again: back to {{queue}}', { queue: t('dispatch.col.unassigned', 'Unassigned') })
                              : t('orders.transition.unassign_queue', 'remove driver: back to {{queue}}', { queue: t('dispatch.col.unassigned', 'Unassigned') })}` : ''))}
                      </option>
                    );
                  })}
                </select>
              </div>
              {/* In Transit at a warehouse: where it is, and a move to another one */}
              {drawerStatus === 'in_transit' && (drawerFull?.warehouse_name || drawer.warehouse_name || hasWarehouses) && (
                <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:6 }}>
                  <WarehouseLine order={{ status: drawerStatus, warehouse_name: drawerFull?.warehouse_name || drawer.warehouse_name }} dark />
                  {hasWarehouses && (
                    <button type="button" disabled={statusBusy} onClick={() => setWhPick({ orderId: drawer.id, current: drawerFull?.warehouse_id ?? drawer.warehouse_id })}
                      style={{ marginTop:5, padding:'3px 9px', borderRadius:7, border:'1px solid rgba(255,255,255,0.18)', background:'rgba(255,255,255,0.06)',
                        color:'#e2e8f0', fontSize:11, fontWeight:600, cursor:'pointer', fontFamily:'inherit' }}>
                      {drawerFull?.warehouse_name || drawer.warehouse_name
                        ? t('warehouses.move', 'Move to another warehouse')
                        : t('warehouses.choose', 'Choose its warehouse')}
                    </button>
                  )}
                </div>
              )}
              {/* Given its delivery driver in a warehouse: still there until it goes out */}
              {drawerStatus === 'delivery_assigned' && (
                <div style={{ marginBottom:6 }}>
                  <WarehouseLine order={{ ...drawer, ...(drawerFull || {}), status: drawerStatus }} dark />
                </div>
              )}
              {drawerNext !== null && (
                <div style={{ fontSize:11, color:'#94a3b8', marginBottom: drawerStatusError ? 6 : 14 }}>
                  {drawerNext.length
                    ? t('orders.transition.next_hint', 'Next: {{list}}', { list: drawerNext.map(s => t(`orders.status.${s}`)).join(' · ') })
                    : t('orders.transition.final_status', 'This order is in a final status.')}
                </div>
              )}
              {drawerStatusError && (
                <div role="alert" style={{ display:'flex', alignItems:'flex-start', gap:6, fontSize:12, fontWeight:600,
                  color:'#fecaca', background:'rgba(220,38,38,0.18)', border:'1px solid rgba(248,113,113,0.35)',
                  borderRadius:8, padding:'7px 10px', marginBottom:14 }}>
                  <WarningTriangle width={14} height={14} style={{ flexShrink:0, marginTop:1 }} />
                  <span style={{ flex:1 }}>{drawerStatusError}</span>
                  <button type="button" onClick={() => setDrawerStatusError('')} title={t('common.close')} aria-label={t('common.close')}
                    style={{ background:'none', border:'none', color:'#fecaca', cursor:'pointer', padding:0, display:'flex' }}>
                    <Xmark width={13} height={13} />
                  </button>
                </div>
              )}

              {/* Action buttons + WhatsApp - single icon row */}
              <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                {[
                  ...(!['delivered','failed','returned','cancelled'].includes(drawerStatus) ? [{ label: t('orders.actions.edit'), icon: EditPencil, bg:'#3b82f6', onClick:() => { closeDrawer(); openEdit(drawerFull || drawer); }}] : []),
                  { label: drawerPackages.length > 1 ? t('orders.actions.print_package_labels', 'Print {{count}} package labels', { count: drawerPackages.length }) : t('orderDetail.print_shipping_label'), icon: Printer, bg:'#8b5cf6', onClick:() => printSingleLabel(drawer.id) },
                  ...(drawer.tracking_token && !['delivered','failed','returned','cancelled'].includes(drawerStatus) ? [{ label: t('orders.actions.track_live'), icon: OpenNewWindow, bg:'#0369a1', onClick:() => window.open(`/track/${drawer.tracking_token}`, '_blank') }] : []),
                  ...(drawerFull ? [{ label: t('orders.drawer.open_details', 'Open full order page'), icon: ArrowRight, bg:'#244066', onClick:() => { closeDrawer(); navigate(`/orders/${drawerFull.id}`); }}] : []),
                  ...(canCancel(drawerStatus) ? [{ label: t('orders.actions.cancel_order'), icon: Prohibition, bg:'transparent', border:true, onClick:() => { setCancelConfirm({ ...(drawerFull || drawer), status: drawerStatus }); }}] : []),
                  // WhatsApp buttons inline
                  ...(() => {
                    const o = drawerFull || drawer;
                    if (!o) return [];
                    const pkgs = drawerPackages || [];
                    const url = o.tracking_token ? `${window.location.origin}/track/${o.tracking_token}` : '';
                    const recipientMap = {};
                    pkgs.forEach(pkg => {
                      const key = `${(pkg.recipient_name || '').trim().toLowerCase()}|${(pkg.recipient_phone || '').trim()}|${(pkg.address || '').trim().toLowerCase()}`;
                      if (!recipientMap[key]) recipientMap[key] = { ...pkg, pkgCount: 1 };
                      else recipientMap[key].pkgCount++;
                    });
                    const uniqueRecipients = Object.values(recipientMap);
                    const isMulti = uniqueRecipients.length > 1;
                    if (isMulti) {
                      return uniqueRecipients.filter(pkg => pkg.recipient_phone).map((pkg, i) => {
                        const phone = pkg.recipient_phone;
                        const stopOrder = { ...o, recipient_name: pkg.recipient_name || `Stop ${i+1}`, recipient_phone: phone, recipient_address: pkg.address || pkg.recipient_address, recipient_area: pkg.area || pkg.recipient_area, recipient_emirate: pkg.emirate || pkg.recipient_emirate, cod_amount: pkg.cod_amount || 0 };
                        return { label: t('orders.actions.whatsapp_to', 'WhatsApp {{name}}', { name: pkg.recipient_name || `${t('orders.stops.stop_label')} ${i+1}` }), icon: null, waIcon: true, bg:'#25D366', onClick:() => openWhatsApp(phone, buildWADeliveryMessage(stopOrder, url, cur)) };
                      });
                    }
                    if (o.recipient_phone) {
                      return [{ label: t('orders.actions.share_whatsapp', 'Share via WhatsApp'), icon: null, waIcon: true, bg:'#25D366', onClick:() => openWhatsApp(o.recipient_phone, buildWADeliveryMessage(o, url, cur)) }];
                    }
                    return [];
                  })(),
                ].map((btn, i) => (
                  <button key={i} type="button" onClick={btn.onClick} title={btn.label} aria-label={btn.label}
                    onMouseOver={e => { e.currentTarget.style.opacity='0.85'; e.currentTarget.style.transform='scale(1.1)'; }}
                    onMouseOut={e => { e.currentTarget.style.opacity='1'; e.currentTarget.style.transform='scale(1)'; }}
                    style={{
                      width:38, height:38, borderRadius:12, flexShrink:0,
                      border: btn.border ? '1.5px solid rgba(255,255,255,0.25)' : 'none',
                      background: btn.border ? 'rgba(255,255,255,0.08)' : btn.bg, color:'#fff',
                      cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
                      transition:'all 0.2s',
                    }}>
                    {btn.waIcon ? <WhatsAppIcon size={17} color="#fff" /> : <btn.icon width={17} height={17} />}
                  </button>
                ))}
              </div>
            </div>

            {/* ── Drawer Body ── */}
            <div style={{ padding:'18px 20px', flex:1 }}>
              {drawerLoading ? (
                <div style={{ textAlign:'center', padding:60, color:'var(--gray-500)' }}>
                  <div style={{ width:32, height:32, border:'3px solid #e2e8f0', borderTopColor:'#3b82f6',
                    borderRadius:'50%', margin:'0 auto 12px', animation:'spin 0.8s linear infinite' }} />
                  {t('orders.drawer.loading')}
                </div>
              ) : drawerFull ? (
                <>
                  {/* ── Quick Stats Grid ── */}
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:18 }}>
                    {[
                      // The fee the order is billed: after its discount (the drawer showed the fee before it)
                      parseFloat(drawerFull.discount) > 0
                        ? { label:t('orders.drawer.fee_after_discount', { discount: fmtAED(drawerFull.discount), defaultValue: 'Fee after {{discount}} discount' }),
                            value:fmtAED(Math.max(0, (parseFloat(drawerFull.delivery_fee) || 0) - (parseFloat(drawerFull.discount) || 0))), color:'#16a34a', bg:'#f0fdf4', Icon:DollarCircle }
                        : { label:t('orders.drawer.delivery_fee'), value:fmtAED(drawerFull.delivery_fee), color:'#16a34a', bg:'#f0fdf4', Icon:DollarCircle },
                      { label:t('orders.drawer.cod_amount'),   value:fmtAED(drawerFull.cod_amount),   color:'#d97706', bg:'#fffbeb', Icon:Wallet },
                      { label:t('orders.drawer.weight_label'), value:drawerFull.weight_kg ? `${parseFloat(drawerFull.weight_kg).toFixed(1)} kg` : '\u2014', color:'#0369a1', bg:'#f0f9ff', Icon:Weight },
                      { label:t('orders.drawer.type'),         value:fmtType(drawerFull.order_type),  color:'#7c3aed', bg:'#faf5ff', Icon:Package },
                    ].map(s => (
                      <div key={s.label} style={{
                        background:s.bg, borderRadius:14, padding:'14px 14px',
                        border:`1px solid ${s.color}20`, borderLeft:`3px solid ${s.color}`,
                        transition:'transform 0.15s', cursor:'default',
                      }}
                        onMouseOver={e => e.currentTarget.style.transform='translateY(-1px)'}
                        onMouseOut={e => e.currentTarget.style.transform='translateY(0)'}>
                        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                          <div style={{ width:36, height:36, borderRadius:10, background:`${s.color}15`,
                            display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                            <s.Icon width={18} height={18} color={s.color} />
                          </div>
                          <div>
                            <div style={{ fontWeight:800, fontSize:16, color:'#0f172a', lineHeight:1.1 }}>{s.value}</div>
                            <div style={{ fontSize:9, color:'#64748b', fontWeight:700, marginTop:3, textTransform:'uppercase', letterSpacing:'0.05em' }}>{s.label}</div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* ── Packages with Barcodes ── */}
                  {drawerPackages.length > 0 && (
                    <div style={{ background:'#fff', borderRadius:12, marginBottom:14, border:'1px solid #e2e8f0', overflow:'hidden' }}>
                      <div style={{ padding:'12px 14px', borderBottom:'1px solid #f1f5f9',
                        display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                        <span style={{ fontWeight:700, fontSize:12, color:'#0f172a',
                          display:'flex', alignItems:'center', gap:6, textTransform:'uppercase', letterSpacing:'0.04em' }}>
                          <Package width={14} height={14} color="#6366f1" /> {t('orders.drawer.packages')}
                        </span>
                        <span style={{ fontSize:10, fontWeight:700, color:'#6366f1',
                          background:'#eef2ff', padding:'2px 8px', borderRadius:10 }}>
                          {t('orders.drawer.delivered_count', { delivered: drawerPackages.filter(p => p.status === 'delivered').length, total: drawerPackages.length })}
                        </span>
                      </div>
                      <div style={{ padding:'8px 12px' }}>
                        {drawerPackages.map((pkg, i) => {
                          const ps = PKG_STATUS_MAP[pkg.status] || PKG_STATUS_MAP.created;
                          return (
                            <div key={pkg.id || i} style={{
                              display:'flex', alignItems:'center', gap:10, padding:'8px 0',
                              borderBottom: i < drawerPackages.length - 1 ? '1px solid #f8fafc' : 'none',
                            }}>
                              <div style={{ width:28, height:28, borderRadius:8, background:ps.bg, flexShrink:0,
                                display:'flex', alignItems:'center', justifyContent:'center',
                                fontWeight:800, fontSize:10, color:ps.color }}>
                                {pkg.sequence}
                              </div>
                              <div style={{ flex:1, minWidth:0 }}>
                                <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:2 }}>
                                  <span style={{ fontWeight:600, fontSize:12, color:'#1e293b' }}>
                                    {pkg.recipient_name || t('orders.drawer.package_num', { num: pkg.sequence })}
                                  </span>
                                  <span style={{ fontSize:9, fontWeight:700, padding:'1px 6px', borderRadius:8,
                                    background:ps.bg, color:ps.color }}>{t(`orders.status.${pkg.status}`, ps.label)}</span>
                                </div>
                                {pkg.barcode && <SidebarBarcode value={pkg.barcode} />}
                                <div style={{ display:'flex', gap:6, marginTop:2, fontSize:10, color:'var(--gray-500)', flexWrap:'wrap' }}>
                                  {pkg.payment_method && (
                                    <span style={{ fontWeight:700, padding:'1px 5px', borderRadius:4,
                                      background: pkg.payment_method === 'cod' ? '#fef3c7' : '#eff6ff',
                                      color: pkg.payment_method === 'cod' ? '#b45309' : '#2563eb' }}>
                                      {pkg.payment_method === 'cod' ? t('orders.drawer.cod_label') : pkg.payment_method.toUpperCase()}
                                    </span>
                                  )}
                                  {pkg.address && (
                                    <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:200 }}>
                                      {pkg.address}
                                    </span>
                                  )}
                                  {pkg.cod_amount > 0 && (
                                    <span style={{ fontWeight:700, color:'#d97706' }}>{t('orders.drawer.cod_label')}: {parseFloat(pkg.cod_amount).toFixed(0)}</span>
                                  )}
                                  {parseFloat(pkg.discount) > 0 && (
                                    <span style={{ fontWeight:700, color:'#dc2626' }}>{t('orders.drawer.disc_label')}: {parseFloat(pkg.discount).toFixed(0)}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* ── Sender + Recipient(s) ── */}
                  {(() => {
                    /* Group packages by unique recipient (name+phone+address) → each group = 1 stop */
                    const stopMap = {};
                    drawerPackages.forEach((pkg, i) => {
                      const key = `${(pkg.recipient_name || '').trim().toLowerCase()}|${(pkg.recipient_phone || '').trim()}|${(pkg.address || '').trim().toLowerCase()}`;
                      if (!stopMap[key]) {
                        stopMap[key] = {
                          seq: pkg.sequence || i + 1,
                          name: pkg.recipient_name || `Package ${pkg.sequence || i + 1}`,
                          phone: pkg.recipient_phone,
                          address: pkg.address,
                          area: pkg.area,
                          emirate: pkg.emirate,
                          packages: [pkg],
                        };
                      } else {
                        stopMap[key].packages.push(pkg);
                      }
                    });
                    const recipients = Object.values(stopMap);
                    const isMultiRecipient = recipients.length > 1;
                    return (
                      <div style={{ display:'grid', gridTemplateColumns: isMultiRecipient ? '1fr' : '1fr 1fr', gap:10, marginBottom:14 }}>
                        {/* Client / Sender */}
                        <div style={{ background:'#fff', borderRadius:12, padding:'12px 14px', border:'1px solid #e2e8f0' }}>
                          <div style={{ fontWeight:700, fontSize:10, marginBottom:8, color:'#64748b',
                            display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                            <Building width={12} height={12} color="#3b82f6" /> {t('orders.drawer.client_sender')}
                          </div>
                          {drawerFull.client_name ? (
                            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                              <Avatar name={drawerFull.client_name} size={32} />
                              <div>
                                <div style={{ fontWeight:700, fontSize:13, color:'#0f172a' }}>{drawerFull.client_name}</div>
                                {drawerFull.company_name && <div style={{ fontSize:10, color:'#64748b' }}>{drawerFull.company_name}</div>}
                                {drawerFull.client_phone && <div style={{ fontSize:10, color:'var(--gray-500)' }}><bdi dir="ltr">{drawerFull.client_phone}</bdi></div>}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div style={{ fontWeight:700, fontSize:13, color:'#0f172a' }}>{drawerFull.sender_name || t('orders.walk_in')}</div>
                              {drawerFull.sender_phone && <div style={{ fontSize:11, color:'#64748b', marginTop:2 }}><bdi dir="ltr">{drawerFull.sender_phone}</bdi></div>}
                              {drawerFull.sender_address && <div style={{ fontSize:10, color:'var(--gray-500)', marginTop:2, lineHeight:'1.3' }}>{drawerFull.sender_address}</div>}
                              {drawerFull.pickup_warehouse_name && (
                                <div style={{ display:'flex', alignItems:'center', gap:4, fontSize:11, fontWeight:600, color:'#c2410c', marginTop:4 }}>
                                  <Garage width={12} height={12} /> {t('orders.drawer.sent_from', 'Sent from {{name}}', { name: drawerFull.pickup_warehouse_name })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Single Recipient (normal order) */}
                        {!isMultiRecipient && (
                          <div style={{ background:'#fff', borderRadius:12, padding:'12px 14px', border:'1px solid #e2e8f0' }}>
                            <div style={{ fontWeight:700, fontSize:10, marginBottom:8, color:'#64748b',
                              display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                              <User width={12} height={12} color="#f97316" /> {t('orders.drawer.recipient')}
                            </div>
                            <div style={{ fontWeight:700, fontSize:13, color:'#0f172a' }}>{drawerFull.recipient_name || '\u2014'}</div>
                            {drawerFull.recipient_phone && (
                              <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:2 }}>
                                <a href={`tel:${drawerFull.recipient_phone}`} style={{ fontSize:11, color:'#3b82f6', textDecoration:'none', fontWeight:600 }}>
                                  <bdi dir="ltr">{drawerFull.recipient_phone}</bdi>
                                </a>
                              </div>
                            )}
                            {drawerFull.recipient_address && <div style={{ fontSize:10, color:'var(--gray-500)', marginTop:2, lineHeight:'1.3' }}>{drawerFull.recipient_address}</div>}
                            {(drawerFull.recipient_area || drawerFull.recipient_emirate) && (
                              <div style={{ fontSize:10, color:'#64748b', marginTop:1 }}>
                                {[drawerFull.recipient_area, drawerFull.recipient_emirate].filter(Boolean).join(', ')}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Multiple Recipients (multi-stop) */}
                        {isMultiRecipient && (
                          <div style={{ background:'#fff', borderRadius:12, border:'1px solid #e2e8f0', overflow:'hidden' }}>
                            <div style={{ padding:'10px 14px', borderBottom:'1px solid #f1f5f9',
                              display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                              <span style={{ fontWeight:700, fontSize:10, color:'#64748b',
                                display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                                <User width={12} height={12} color="#f97316" /> {t('orders.drawer.recipients')}
                              </span>
                              <span style={{ fontSize:10, fontWeight:700, color:'#f97316',
                                background:'#fff7ed', padding:'2px 8px', borderRadius:10 }}>
                                {recipients.length === 1 ? t('orders.drawer.stops_count', { count: recipients.length }) : t('orders.drawer.stops_count_plural', { count: recipients.length })}{drawerPackages.length > recipients.length ? ` · ${t('orders.drawer.pkg_count', { count: drawerPackages.length })}` : ''}
                              </span>
                            </div>
                            <div style={{ padding:'6px 10px' }}>
                              {recipients.map((r, i) => {
                                const deliveredCount = r.packages.filter(p => p.status === 'delivered').length;
                                const allDelivered = deliveredCount === r.packages.length;
                                const someDelivered = deliveredCount > 0;
                                return (
                                  <div key={i} style={{
                                    display:'flex', gap:10, padding:'8px 4px',
                                    borderBottom: i < recipients.length - 1 ? '1px solid #f1f5f9' : 'none',
                                  }}>
                                    <div style={{
                                      width:26, height:26, borderRadius:'50%', flexShrink:0,
                                      background:'linear-gradient(135deg,#f97316,#fb923c)', color:'#fff',
                                      display:'flex', alignItems:'center', justifyContent:'center',
                                      fontWeight:800, fontSize:10,
                                    }}>{r.seq}</div>
                                    <div style={{ flex:1, minWidth:0 }}>
                                      <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:1 }}>
                                        <span style={{ fontWeight:700, fontSize:12, color:'#0f172a' }}>{r.name}</span>
                                        <span style={{ fontSize:8, fontWeight:700, padding:'1px 5px', borderRadius:6,
                                          background: allDelivered ? '#dcfce7' : someDelivered ? '#fef3c7' : '#f1f5f9',
                                          color: allDelivered ? '#16a34a' : someDelivered ? '#d97706' : '#64748b' }}>
                                          {t('orders.drawer.delivered_count', { delivered: deliveredCount, total: r.packages.length })}
                                        </span>
                                      </div>
                                      {r.phone && (
                                        <div style={{ display:'flex', alignItems:'center', gap:5 }}>
                                          <a href={`tel:${r.phone}`} style={{ fontSize:10, color:'#3b82f6', textDecoration:'none', fontWeight:600 }}>
                                            <bdi dir="ltr">{r.phone}</bdi>
                                          </a>
                                        </div>
                                      )}
                                      {r.address && (
                                        <div style={{ fontSize:10, color:'var(--gray-500)', marginTop:1, lineHeight:'1.3' }}>{r.address}</div>
                                      )}
                                      {(r.area || r.emirate) && (
                                        <div style={{ fontSize:9, color:'#64748b', marginTop:1 }}>
                                          {[r.area, r.emirate].filter(Boolean).join(', ')}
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
                    );
                  })()}

                  {/* ── Delivery Details ── */}
                  <div style={{ background:'#fff', borderRadius:12, padding:'12px 14px', border:'1px solid #e2e8f0', marginBottom:14 }}>
                    <div style={{ fontWeight:700, fontSize:10, marginBottom:8, color:'#64748b',
                      display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                      <DeliveryTruck width={12} height={12} color="#8b5cf6" /> {t('orders.drawer.delivery_details')}
                    </div>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'6px 16px' }}>
                      {[
                        { label:t('orders.drawer.zone'), value: drawerFull.zone_name },
                        { label:t('orders.drawer.driver'), value: drawerFull.driver_name, assignable: !drawerFull.driver_name,
                          // A driver of an open order can be changed (with the day of the delivery)
                          changeable: !!drawerFull.driver_name && !TERMINAL_STATUSES.includes(drawerFull.status) && Number(drawerFull.is_multi_stop) !== 1 },
                        { label:t('assignDay.delivery', 'Delivery day'), value: drawerFull.delivery_date && !TERMINAL_STATUSES.includes(drawerFull.status) ? dayLabel(drawerFull.delivery_date, t, i18n.language) : null },
                        { label:t('orders.drawer.category'), value: (() => { const cat = categories.find(c=>c.slug===drawerFull.category); return cat ? (isRTL && cat.name_ar ? cat.name_ar : cat.name) : fmtType(drawerFull.category); })() },
                        { label:t('orders.drawer.payment'), value: t(`orders.payment.${drawerFull.payment_method}`) || drawerFull.payment_method },
                        { label:t('orders.drawer.dimensions'), value: drawerFull.dimensions },
                        { label:t('orders.drawer.scheduled'), value: drawerFull.scheduled_at ? `${fmtWallDate(drawerFull.scheduled_at)} ${fmtWallTime(drawerFull.scheduled_at)}` : null },
                      ].filter(r=>r.value || r.assignable).map(row => (
                        <div key={row.label} style={{ padding:'4px 0' }}>
                          <div style={{ fontSize:9, fontWeight:700, color:'var(--gray-500)', textTransform:'uppercase', letterSpacing:'0.04em', marginBottom:2 }}>{row.label}</div>
                          {row.assignable ? (
                            <button onClick={() => { setDriverPicker({ orderId: drawerFull.id }); }}
                              style={{ background:'#eef2ff', color:'#6366f1', border:'none', borderRadius:6,
                                padding:'3px 8px', fontSize:11, fontWeight:700, cursor:'pointer',
                                display:'flex', alignItems:'center', gap:3 }}>
                              <Plus width={10} height={10} /> {t('orders.drawer.assign')}
                            </button>
                          ) : (
                            <div style={{ display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
                              <div style={{ fontSize:12, fontWeight:600, color:'#1e293b' }}>{row.value || '\u2014'}</div>
                              {row.changeable && (
                                <button type="button" onClick={() => { setDriverPicker({ orderId: drawerFull.id }); }}
                                  style={{ background:'#eef2ff', color:'#4f46e5', border:'none', borderRadius:6, padding:'2px 7px', fontSize:10, fontWeight:700, cursor:'pointer' }}>
                                  {t('orders.drawer.change_pickup', 'Change')}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* ── Pickup: the order's own pickup driver (Dispatch › Pickups), else the delivery driver ── */}
                  {(() => {
                    const own = Number(drawerFull.pickup_driver_explicit) === 1 && drawerFull.pickup_driver_name;
                    const done = drawerFull.pickup_status === 'picked_up';
                    const open = ['pending', 'confirmed', 'pickup_assigned', 'assigned', 'accepted'].includes(drawerFull.status) && !done;
                    const canChoose = open && Number(drawerFull.is_multi_stop) !== 1;
                    if (!own && !done && !canChoose) return null;
                    const stepKey = {
                      pending_pickup: ['pickup.status_pending', 'Pending pickup'], pickup_scheduled: ['pickup.status_scheduled', 'Scheduled'],
                      en_route_to_pickup: ['pickup.status_en_route', 'On the way'], driver_arrived: ['pickup.status_arrived', 'At the merchant'],
                      pickup_failed: ['pickup.status_failed', 'Pickup failed'],
                    }[drawerFull.pickup_status];
                    return (
                      <div style={{ background:'#fff', borderRadius:12, padding:'12px 14px', border:'1px solid #e2e8f0', marginBottom:14 }}>
                        <div style={{ fontWeight:700, fontSize:10, marginBottom:6, color:'#64748b',
                          display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                          <Package width={12} height={12} color="#b45309" /> {t('orders.drawer.pickup', 'Pickup')}
                        </div>
                        <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                          <div style={{ flex:1, minWidth:0, fontSize:12, fontWeight:600, color:'#1e293b' }}>
                            {done
                              ? (drawerFull.pickup_driver_name
                                  ? t('orders.drawer.picked_up_by', 'Picked up by {{name}}', { name: drawerFull.pickup_driver_name })
                                  : t('orders.drawer.pickup_done', 'Picked up'))
                              : own
                                ? t('orders.drawer.collects', '{{name}} collects it', { name: drawerFull.pickup_driver_name })
                                : t('orders.drawer.collected_by_delivery', 'The delivery driver collects it')}
                            {!done && own && drawerFull.pickup_date && (
                              <span style={{ color:'#64748b', fontWeight:600 }}> · {dayLabel(drawerFull.pickup_date, t, i18n.language)}</span>
                            )}
                            {!done && stepKey && (
                              <span style={{ marginInlineStart:8, fontSize:10, fontWeight:700, padding:'2px 8px', borderRadius:20,
                                background: drawerFull.pickup_status === 'pickup_failed' ? '#fee2e2' : '#f1f5f9',
                                color: drawerFull.pickup_status === 'pickup_failed' ? '#b91c1c' : '#475569' }}>
                                {t(stepKey[0], stepKey[1])}
                              </span>
                            )}
                          </div>
                          {canChoose && (
                            <button onClick={() => { setDriverPicker({ orderId: drawerFull.id, pickup: true, hasPickupDriver: !!own }); }}
                              style={{ background:'#fff7ed', color:'#b45309', border:'none', borderRadius:6,
                                padding:'3px 8px', fontSize:11, fontWeight:700, cursor:'pointer' }}>
                              {own ? t('orders.drawer.change_pickup', 'Change') : t('orders.drawer.choose_pickup', 'Choose a pickup driver')}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* ── Notes ── */}
                  {(drawerFull.description || drawerFull.pickup_notes || drawerFull.special_instructions || drawerFull.notes) && (
                    <div style={{ background:'#fffbeb', borderRadius:12, padding:'12px 14px', border:'1px solid #fef3c7', marginBottom:14 }}>
                      <div style={{ fontWeight:700, fontSize:10, marginBottom:6, color:'#92400e',
                        display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                        <Eye width={12} height={12} color="#d97706" /> {t('orders.drawer.notes_instructions')}
                      </div>
                      {[
                        { label:t('orders.drawer.description'), text: drawerFull.description },
                        { label:t('orders.form.pickup_notes'), text: drawerFull.pickup_notes },
                        { label:t('orders.drawer.special_instructions'), text: drawerFull.special_instructions },
                        { label:t('orders.drawer.internal_notes'), text: drawerFull.notes },
                      ].filter(n=>n.text).map(n => (
                        <div key={n.label} style={{ marginBottom:4 }}>
                          <div style={{ fontSize:9, fontWeight:700, color:'#b45309', textTransform:'uppercase', marginBottom:1 }}>{n.label}</div>
                          <div style={{ fontSize:12, color:'#78350f', whiteSpace:'pre-wrap', lineHeight:'1.4' }}>{n.text}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* ── Delivery Stops ── */}
                  {drawerStops.length > 0 && (
                    <div style={{ background:'#fff', borderRadius:12, marginBottom:14, border:'1px solid #e2e8f0', overflow:'hidden' }}>
                      <div style={{ padding:'12px 14px', borderBottom:'1px solid #f1f5f9',
                        display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                        <span style={{ fontWeight:700, fontSize:12, color:'#0f172a',
                          display:'flex', alignItems:'center', gap:6, textTransform:'uppercase', letterSpacing:'0.04em' }}>
                          <MapPin width={14} height={14} color="#f97316" /> {t('orders.drawer.delivery_stops')}
                        </span>
                        <span style={{ fontSize:10, fontWeight:700, color:'#fff',
                          background:'linear-gradient(135deg,#16a34a,#22c55e)', padding:'2px 8px', borderRadius:10 }}>
                          {drawerStops.filter(s => s.status === 'completed').length}/{drawerStops.length}
                        </span>
                      </div>
                      {/* Progress bar */}
                      <div style={{ height:3, background:'#f1f5f9', margin:'0 14px' }}>
                        <div style={{ height:'100%', borderRadius:2, background:'linear-gradient(90deg,#16a34a,#4ade80)', transition:'width .4s ease',
                          width: `${(drawerStops.filter(s=>s.status==='completed').length / drawerStops.length)*100}%` }} />
                      </div>
                      <div style={{ padding:'10px 14px' }}>
                        {drawerStops.map((stop, i) => {
                          const statusColors = { pending:'#d97706', arrived:'#8b5cf6', completed:'#16a34a', failed:'#dc2626', skipped:'var(--gray-500)' };
                          const statusBg     = { pending:'#fef3c7', arrived:'#f3e8ff', completed:'#dcfce7', failed:'#fee2e2', skipped:'#f1f5f9' };
                          const typeBg       = { pickup:'#e0f2fe', delivery:'#eef2ff', return:'#fff7ed' };
                          const typeColor    = { pickup:'#0369a1', delivery:'#6366f1', return:'#ea580c' };
                          return (
                            <div key={stop.id} style={{ display:'flex', gap:10, position:'relative',
                              paddingBottom: i < drawerStops.length-1 ? 12 : 0 }}>
                              {i < drawerStops.length-1 && (
                                <div style={{ position:'absolute', [isRTL?'right':'left']:11, top:24, bottom:0, width:2,
                                  background: stop.status === 'completed' ? '#16a34a' : '#e2e8f0' }} />
                              )}
                              <div style={{ width:24, height:24, borderRadius:8, flexShrink:0, zIndex:1,
                                background: statusColors[stop.status] || 'var(--gray-500)', color:'#fff',
                                display:'flex', alignItems:'center', justifyContent:'center', fontWeight:800, fontSize:10 }}>
                                {stop.sequence_number || i+1}
                              </div>
                              <div style={{ flex:1, minWidth:0 }}>
                                <div style={{ display:'flex', alignItems:'center', gap:4, marginBottom:2 }}>
                                  <span style={{ fontSize:8, fontWeight:800, textTransform:'uppercase', letterSpacing:'.4px',
                                    padding:'1px 5px', borderRadius:3, background: typeBg[stop.stop_type] || '#f1f5f9',
                                    color: typeColor[stop.stop_type] || '#64748b' }}>{stop.stop_type}</span>
                                  <span style={{ fontSize:9, fontWeight:700, padding:'1px 6px', borderRadius:8,
                                    background: statusBg[stop.status] || '#f1f5f9', color: statusColors[stop.status] || 'var(--gray-500)' }}>
                                    {stop.status}
                                  </span>
                                </div>
                                {stop.contact_name && <div style={{ fontWeight:700, fontSize:12, color:'#1e293b' }}>{stop.contact_name}</div>}
                                <div style={{ fontSize:11, color:'#64748b', display:'flex', alignItems:'flex-start', gap:3, marginTop:1, lineHeight:'1.3' }}>
                                  <MapPin width={10} height={10} style={{ marginTop:2, flexShrink:0, color:'#94a3b8' }} />
                                  <span style={{ overflow:'hidden', textOverflow:'ellipsis', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>{stop.address || 'No address'}</span>
                                </div>
                                {parseFloat(stop.cod_amount) > 0 && (
                                  <div style={{ fontSize:10, fontWeight:700, color:'#d97706', marginTop:3,
                                    background:'#fef3c7', display:'inline-flex', padding:'1px 6px', borderRadius:4 }}>
                                    COD: {cur} {parseFloat(stop.cod_amount).toFixed(2)}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}



                  {/* ── Status Timeline ── */}
                  {/* Proof of delivery: the driver app's photo / signature, or the photo added when marking Delivered here */}
                  {(drawerFull.proof_of_delivery_url || drawerFull.signature_url) && (
                    <div style={{ background:'#fff', borderRadius:12, marginBottom:14, border:'1px solid #e2e8f0', padding:'12px 14px' }}>
                      <div style={{ fontSize:12, fontWeight:700, color:'#0f172a', marginBottom:8 }}>{t('orders.drawer.proof_of_delivery', 'Proof of delivery')}</div>
                      <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                        {[drawerFull.proof_of_delivery_url, drawerFull.signature_url].filter(Boolean).map(url => (
                          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                            <img src={url} alt={t('orders.drawer.proof_of_delivery', 'Proof of delivery')}
                              style={{ width:120, height:90, objectFit:'cover', borderRadius:8, border:'1px solid #e2e8f0', background:'#f8fafc' }} />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                  {drawerFull.status_logs && drawerFull.status_logs.length > 0 && (
                    <details style={{ background:'#fff', borderRadius:12, marginBottom:14, border:'1px solid #e2e8f0', overflow:'hidden' }}>
                      <summary style={{
                        padding:'12px 14px', cursor:'pointer', userSelect:'none',
                        display:'flex', alignItems:'center', justifyContent:'space-between',
                        listStyle:'none', fontSize:12, fontWeight:700, color:'#0f172a',
                      }}>
                        <span style={{ display:'flex', alignItems:'center', gap:6, textTransform:'uppercase', letterSpacing:'0.04em' }}>
                          <Clock width={14} height={14} color="#64748b" /> {t('orders.drawer.status_timeline')}
                        </span>
                        <span style={{ fontSize:10, color:'var(--gray-500)', fontWeight:600 }}>{drawerFull.status_logs.length} events</span>
                      </summary>
                      <div style={{ padding:'0 14px 12px' }}>
                        {drawerFull.status_logs.map((log, i) => {
                          const m = STATUS_META[log.status] || STATUS_META.pending;
                          return (
                            <div key={i} style={{ display:'flex', gap:10, position:'relative',
                              paddingBottom: i < drawerFull.status_logs.length-1 ? 12 : 0 }}>
                              {i < drawerFull.status_logs.length - 1 && (
                                <div style={{ position:'absolute', [isRTL?'right':'left']:9, top:20, bottom:0, width:2, background:'#e2e8f0' }} />
                              )}
                              <div style={{ width:20, height:20, borderRadius:'50%', background:m.bg, flexShrink:0,
                                display:'flex', alignItems:'center', justifyContent:'center', zIndex:1 }}>
                                <m.icon width={10} height={10} style={{ color:m.color }} />
                              </div>
                              <div style={{ flex:1 }}>
                                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                                  <span style={{ fontWeight:700, fontSize:11, color:m.color }}>{t(`orders.status.${log.status}`)}</span>
                                  <span style={{ fontSize:9, color:'var(--gray-500)' }}>{fmtDate(log.created_at)} {fmtTime(log.created_at)}</span>
                                </div>
                                {log.note && <div style={{ fontSize:10, color:'#64748b', marginTop:1 }}>{log.note}</div>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}

                  {/* ── Items ── */}
                  {drawerFull.items && drawerFull.items.length > 0 && (
                    <div style={{ background:'#fff', borderRadius:12, padding:'12px 14px', border:'1px solid #e2e8f0', marginBottom:14 }}>
                      <div style={{ fontWeight:700, fontSize:10, marginBottom:8, color:'#64748b',
                        display:'flex', alignItems:'center', gap:5, textTransform:'uppercase', letterSpacing:'0.06em' }}>
                        <Box3dPoint width={12} height={12} color="#64748b" /> {t('orders.drawer.items')} ({drawerFull.items.length})
                      </div>
                      {drawerFull.items.map((item, i) => (
                        <div key={i} style={{ display:'flex', justifyContent:'space-between', alignItems:'center',
                          padding:'5px 0', borderBottom: i < drawerFull.items.length-1 ? '1px solid #f8fafc' : 'none', fontSize:12 }}>
                          <div>
                            <div style={{ fontWeight:600, color:'#1e293b' }}>{item.name}</div>
                            <div style={{ fontSize:10, color:'var(--gray-500)' }}>Qty {item.quantity}{item.weight_kg ? ` · ${item.weight_kg}kg` : ''}</div>
                          </div>
                          {item.unit_price > 0 && (
                            <span style={{ fontWeight:700, color:'#16a34a', fontSize:11 }}>{cur} {parseFloat(item.unit_price).toFixed(2)}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* ── Meta timestamps ── */}
                  <div style={{ fontSize:10, color:'var(--gray-500)', display:'flex', flexWrap:'wrap', gap:'4px 12px' }}>
                    <span>Created: {fmtDate(drawerFull.created_at)} {fmtTime(drawerFull.created_at)}</span>
                    {drawerFull.picked_up_at && <span>Picked up: {fmtDate(drawerFull.picked_up_at)} {fmtTime(drawerFull.picked_up_at)}</span>}
                    {drawerFull.delivered_at && <span>Delivered: {fmtDate(drawerFull.delivered_at)} {fmtTime(drawerFull.delivered_at)}</span>}
                    {drawerFull.failed_at && <span>Failed: {fmtDate(drawerFull.failed_at)} {fmtTime(drawerFull.failed_at)}</span>}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </>
        );
      })()}

      {/* ══════════════════════════════════════════════════════
         CREATE / EDIT ORDER WIZARD - 4 steps (styles: components/orders/OrderWizard.css)
         ══════════════════════════════════════════════════════ */}
      {showForm && (() => {
        const cats = categories.length > 0 ? categories : DEFAULT_CATEGORIES;
        // A package keeps its category even when the tenant's list no longer has it (new packages start as 'parcel')
        const catName = (slug) => {
          const c = cats.find(x => x.slug === slug) || DEFAULT_CATEGORIES.find(x => x.slug === slug);
          return c ? (isRTL && c.name_ar ? c.name_ar : c.name) : slug;
        };
        const pkgCount = stops.reduce((a, s) => a + s.packages.length, 0);
        const multi = orderMode !== 'single';
        const mapCenter = getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng);
        // A stop's region list and label follow the country its pin is in, else the account's
        const stopRegions = (stop) => getRegions(stop._place?.name || tenant?.country);
        const stopRegionLabel = (stop) => regionLabelFor(stop._place?.name || tenant?.country, t, i18n.language);
        const zoneById = (id) => zones.find(z => String(z.id) === String(id));
        const zoneLabel = (z) => {
          const fee = parseFloat(z.base_delivery_fee);
          return `${[z.name, z.emirate].filter(Boolean).join(' \u2014 ')}${fee > 0 ? ` (${cur} ${fee.toFixed(2)})` : ''}`;
        };
        const backIcon = isRTL ? <NavArrowRight width={18} height={18} /> : <NavArrowLeft width={18} height={18} />;
        const nextIcon = isRTL ? <NavArrowLeft width={18} height={18} /> : <NavArrowRight width={18} height={18} />;
        const cardHead = (icon, title, aside) => (
          <div className="ow-card-head">
            <span className="ow-card-icon" aria-hidden="true">{icon}</span>
            <h4 className="ow-card-title">{title}</h4>
            {aside && <div className="ow-card-aside">{aside}</div>}
          </div>
        );
        const editLink = (toStep) => (
          <button type="button" className="ow-link-btn" onClick={() => { setFormError(''); setStep(toStep); }}>
            <EditPencil width={13} height={13} /> {t('orders.review.edit')}
          </button>
        );
        return (
        <div className="ow-overlay">
          <div ref={formModalRef} className="ow" role="dialog" aria-modal="true" aria-labelledby="order-wizard-title"
            onInputCapture={() => { formTouchedRef.current = true; }}
            onChangeCapture={() => { formTouchedRef.current = true; }}>

            {/* Header */}
            <div className="ow-head">
              <span className="ow-head-icon" aria-hidden="true"><Package width={24} height={24} strokeWidth={1.8} /></span>
              <div className="ow-head-text">
                <h3 id="order-wizard-title" className="ow-title">
                  {selected ? `${t('orders.edit_order')} \u2014 ${selected.order_number}` : t('orders.new_order')}
                </h3>
                <p className="ow-sub">
                  {t('orders.wizard.step_of', { step, total: STEPS.length, defaultValue: 'Step {{step}} of {{total}}' })}
                  {multi && step > 1 && (
                    <span className="ow-sub-extra"> {'\u00B7'} {stops.length} {stops.length === 1 ? t('orders.stops.stop') : t('orders.stops.stops')} {'\u00B7'} {pkgCount} {t('orders.stops.packages_total')}</span>
                  )}
                </p>
              </div>
              <button type="button" className="ow-close" onClick={requestCloseForm} title={t('common.close')} aria-label={t('common.close')}>
                <Xmark width={18} height={18} />
              </button>
            </div>

            <WizardSteps current={step} t={t} onGo={(n) => { if (n < step) { setFormError(''); setStep(n); } }} />

            <form onSubmit={handleSubmit} className="ow-form">
              <div className="ow-body" ref={wizardBodyRef}>
                {formError && (
                  <div className="ow-error" role="alert"><WarningTriangle width={18} height={18} /> {formError}</div>
                )}

                {/* ═══════ Step 1: Sender & Pickup ═══════ */}
                {step === 1 && (() => {
                  const isBiz = form.sender_type === 'business';
                  const fromPlace = isBiz ? placeById(pickupData, form.pickup_warehouse_id) : null;
                  // An edited order's place that is no longer offered: its stored address stays until another is picked
                  // (not when the places could not be loaded: the place may well still be there)
                  const placeGone = isBiz && !!form.pickup_warehouse_id && !!pickupData && !pickupData.failed && !fromPlace;
                  // The edited order's own place name, only while the form still holds that place
                  const origName = selected && String(selected.pickup_warehouse_id ?? '') === String(form.pickup_warehouse_id)
                    ? (selected.pickup_warehouse_name || '') : '';
                  const mainAddr = tenantInfo ? businessSender(tenantInfo).sender_address : (mainInfo?.address || '');
                  // No street address in Settings: ask for the pickup pin (main.street is that same street line)
                  const _bizNoAddr = isBiz && !form.pickup_warehouse_id && !(tenantInfo ? tenantInfo.address : mainInfo?.street);
                  const _showMap = (form.sender_type === 'client' && !form.client_id) || _bizNoAddr;
                  // Sending from: the main address, then each pickup place (tiles up to four, else a list).
                  // Not for an edited merchant order: an edit keeps its merchant, and the server refuses a place for it.
                  const fromChoices = isBiz && pickupData && !selected?.client_id && (pickupPlaces.length > 0 || placeGone) ? [
                    { value:'main', icon:<Building width={20} height={20} />, label:t('orders.form.main_address', 'Main address'), desc:mainAddr },
                    ...pickupPlaces.map(p => ({ value:String(p.id), icon:<Garage width={20} height={20} />, label:p.name,
                      desc:[p.area, p.city].filter(Boolean).join(', ') || p.address || '' })),
                  ] : null;
                  const fromValue = form.pickup_warehouse_id || 'main';
                  const bizPhone = (fromPlace && fromPlace.phone) || tenantInfo?.phone || mainInfo?.phone || '';
                  const bizAddr = tenantInfo
                    ? ((tenantInfo.address || tenantInfo.city) ? [tenantInfo.address, tenantInfo.city, tenantInfo.country].filter(Boolean).join(', ') : '')
                    : mainAddr;
                  const fromClient = form.sender_type === 'client' && !!form.client_id;
                  const client = fromClient ? clients.find(cl => String(cl.id) === String(form.client_id)) : null;
                  const modes = [
                    { key:'single',     icon:<Package width={20} height={20} />,     label:t('orders.mode.single'),     desc:t('orders.mode.single_desc'),     locked:false },
                    { key:'multi_stop', icon:<MapPin width={20} height={20} />,      label:t('orders.mode.multi_stop'), desc:t('orders.mode.multi_stop_desc'), locked:!hasFeature('multi_stop') },
                    { key:'barcode',    icon:<ScanBarcode width={20} height={20} />, label:t('orders.mode.barcode'),    desc:t('orders.mode.barcode_desc'),    locked:false },
                  ];
                  const senderTypes = [
                    { key:'business', icon:<Building width={20} height={20} />, label:t('orders.form.sender_business'), desc:t('orders.form.sender_business_desc') },
                    { key:'client',   icon:<User width={20} height={20} />,     label:t('orders.form.sender_client'),   desc:t('orders.form.sender_client_desc') },
                  ];
                  return (
                  <>
                    {/* Order mode (new orders) */}
                    {!selected && (
                      <div className="ow-tiles ow-tiles-3" role="radiogroup" aria-label={t('orders.wizard.order_mode', 'Order mode')} style={{ marginBottom:16 }}>
                        {modes.map(m => {
                          const on = orderMode === m.key;
                          return (
                            <button key={m.key} type="button" role="radio" aria-checked={on} aria-disabled={m.locked || undefined}
                              className={`ow-tile${on ? ' is-on' : ''}${m.locked ? ' is-locked' : ''}`}
                              onClick={() => {
                                if (m.locked) { setShowUpgradeModal(true); return; }
                                setOrderMode(m.key);
                                if (m.key !== 'barcode') { set('pregenerated_token', ''); setPreTokenValidation(null); }
                                if (m.key === 'single' && stops.length > 1) setStops(prev => [prev[0]]);
                              }}>
                              <span className="ow-tile-icon">{m.icon}</span>
                              <span className="ow-tile-text">
                                <span className="ow-tile-title">{m.label}</span>
                                <span className="ow-tile-desc">{m.locked ? t('orders.mode.upgrade_required', 'Growth plan required') : m.desc}</span>
                              </span>
                              {m.locked && <span className="ow-tile-lock" aria-hidden="true">{'\uD83D\uDD12'}</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Pre-printed barcode (barcode mode) */}
                    {!selected && orderMode === 'barcode' && (
                      <div className="ow-card">
                        {cardHead(<ScanBarcode width={20} height={20} />, t('orders.form.scan_barcode'))}
                        {/* The barcodes come from a printed batch, made in Barcodes (it lived only under Tracking) */}
                        <div className="ow-hint" style={{ marginBottom: 10 }}>
                          {t('orders.wizard.barcode_batch_hint', 'Scan or type a barcode from a printed batch.')}{' '}
                          <a href="/barcode?tab=preprint" target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700, color: '#c2410c' }}>
                            {t('orders.wizard.barcode_batch_link', 'Generate and print a batch')}
                          </a>
                        </div>
                        <div className="ow-iw">
                          <span className="ow-iw-icon"><ScanBarcode width={17} height={17} /></span>
                          <input className="ow-input ow-mono" dir="ltr" value={form.pregenerated_token} autoComplete="off" autoFocus
                            aria-label={t('orders.form.scan_barcode')} placeholder="TRS-XXXXXXXX"
                            onChange={async (e) => {
                              const val = e.target.value.toUpperCase();
                              set('pregenerated_token', val);
                              setPreTokenValidation(null);
                              if (val.length >= 8) {
                                try {
                                  const res = await api.post('/orders/validate-pregenerated', { tracking_token: val });
                                  if (res.success) setPreTokenValidation(res.data);
                                } catch {}
                              }
                            }} />
                        </div>
                        {preTokenValidation && (
                          <div className={`ow-hint ${preTokenValidation.valid ? 'is-ok' : 'is-warn'}`} role="status">
                            {preTokenValidation.valid ? <CheckCircle width={14} height={14} /> : <WarningTriangle width={14} height={14} />}
                            {preTokenValidation.valid ? t('orders.wizard.barcode_valid', 'Barcode ready to use')
                              : preTokenValidation.reason === 'already_used'
                                ? t('orders.wizard.barcode_used', { order: preTokenValidation.order_number || '', defaultValue: 'Already used on order {{order}}' })
                                : preTokenValidation.reason === 'expired' ? t('orders.wizard.barcode_expired', 'This barcode has expired')
                                : t('orders.wizard.barcode_not_found', 'Barcode not found')}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Sender */}
                    <div className="ow-card">
                      {cardHead(form.sender_type === 'business' ? <Building width={20} height={20} /> : <User width={20} height={20} />, t('orders.sender'))}
                      <div className="ow-label" id="ow-sender-type">{t('orders.form.sender_type_label')}</div>
                      <div className="ow-tiles ow-tiles-2" role="radiogroup" aria-labelledby="ow-sender-type">
                        {senderTypes.map(st => {
                          const on = form.sender_type === st.key;
                          return (
                            <button key={st.key} type="button" role="radio" aria-checked={on}
                              className={`ow-tile${on ? ' is-on' : ''}`} onClick={() => set('sender_type', st.key)}>
                              <span className="ow-tile-icon">{st.icon}</span>
                              <span className="ow-tile-text">
                                <span className="ow-tile-title">{st.label}</span>
                                <span className="ow-tile-desc">{st.desc}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Sending from: the main address or one of the company's pickup places */}
                      {fromChoices && (
                        <div className="ow-field" style={{ marginTop:16 }}>
                          <div className="ow-label" id="ow-sending-from">{t('orders.form.sending_from', 'Sending from')}</div>
                          {fromChoices.length <= 4 ? (
                            <div className="ow-tiles ow-tiles-from" role="radiogroup" aria-labelledby="ow-sending-from">
                              {fromChoices.map(c => {
                                const on = fromValue === c.value;
                                return (
                                  <button key={c.value} type="button" role="radio" aria-checked={on}
                                    className={`ow-tile${on ? ' is-on' : ''}`} onClick={() => chooseFrom(c.value)}>
                                    <span className="ow-tile-icon">{c.icon}</span>
                                    <span className="ow-tile-text">
                                      <span className="ow-tile-title">{c.label}</span>
                                      {c.desc && <span className="ow-tile-desc">{c.desc}</span>}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="ow-iw">
                              <span className="ow-iw-icon"><Garage width={16} height={16} /></span>
                              <select className="ow-select" aria-labelledby="ow-sending-from" value={fromValue} onChange={e => chooseFrom(e.target.value)}>
                                {placeGone && <option value={fromValue} disabled>{origName || form.sender_address}</option>}
                                {fromChoices.map(c => <option key={c.value} value={c.value}>{c.desc ? `${c.label}, ${c.desc}` : c.label}</option>)}
                              </select>
                            </div>
                          )}
                          {placeGone && (
                            <div className="ow-hint is-warn" role="status">
                              <WarningTriangle width={14} height={14} />
                              <span>{origName ? `${origName}: ` : ''}{t('orders.form.place_gone', 'This warehouse is no longer a pickup place')}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {isBiz && (tenantInfo || mainInfo) && (
                        <div className="ow-note is-ok" style={{ marginTop:14 }}>
                          <Building width={16} height={16} />
                          <div>
                            <div style={{ fontWeight:700, marginBottom:2 }}>{t('orders.form.business_sender_info')}</div>
                            <div><strong>{tenantInfo?.name || mainInfo?.name}</strong>{bizPhone && <> {'\u00B7'} <span dir="ltr">{bizPhone}</span></>}</div>
                            {tenantInfo?.email && <div className="ow-note-muted">{tenantInfo.email}</div>}
                            {fromPlace ? (
                              <div className="ow-note-muted">
                                <strong>{t('orders.form.from_place', 'From {{name}}', { name: fromPlace.name })}</strong>{fromPlace.full_address ? `: ${fromPlace.full_address}` : ''}
                              </div>
                            ) : !form.pickup_warehouse_id && bizAddr && (
                              <div className="ow-note-muted">{bizAddr}</div>
                            )}
                          </div>
                        </div>
                      )}
                      {_bizNoAddr && (
                        <div className="ow-note is-warn" style={{ marginTop:12 }}>
                          <MapPin width={16} height={16} /> <span>{t('orders.form.no_business_address_hint')}</span>
                        </div>
                      )}

                      {form.sender_type === 'client' && (
                        <div className="ow-field" style={{ marginTop:16 }}>
                          <label className="ow-label" htmlFor="ow-client">{t('orders.form.client_selection')}</label>
                          <ClientSearchSelect id="ow-client" size="lg" activeOnly
                            value={form.client_id} selected={client} onChange={pickClient}
                            emptyLabel={t('orders.form.no_client')}
                            placeholder={t('clientPicker.placeholder', 'Search by name, company or phone')} />
                          {client && (
                            <div className="ow-note is-info" style={{ marginTop:10 }}>
                              <CheckCircle width={16} height={16} />
                              <div>
                                <div style={{ fontWeight:700 }}>{t('orders.form.client_selected')}</div>
                                <div className="ow-note-muted">{[client.full_name, client.phone, client.emirate].filter(Boolean).join(' \u00B7 ')}</div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="ow-grid ow-grid-2" style={{ marginTop:16 }}>
                        <div className="ow-field">
                          <label className="ow-label" htmlFor="ow-sender-name">{t('orders.form.sender_name')} {!fromClient && <span className="ow-req">*</span>}</label>
                          <div className="ow-iw">
                            <span className="ow-iw-icon">{form.sender_type === 'business' ? <Building width={16} height={16} /> : <User width={16} height={16} />}</span>
                            <input id="ow-sender-name" className="ow-input" value={form.sender_name} onChange={e=>set('sender_name', e.target.value)}
                              placeholder={t('orders.placeholders.company_or_person')} readOnly={fromClient} />
                          </div>
                        </div>
                        <div className="ow-field">
                          <label className="ow-label" htmlFor="ow-sender-phone">{t('orders.form.sender_phone')} {!fromClient && <span className="ow-req">*</span>}</label>
                          <div className="ow-iw">
                            <span className="ow-iw-icon"><Phone width={16} height={16} /></span>
                            <input id="ow-sender-phone" type="tel" dir="ltr" className="ow-input" value={form.sender_phone} onChange={e=>set('sender_phone', e.target.value)}
                              placeholder={t('orders.placeholders.phone')} readOnly={fromClient} />
                          </div>
                        </div>
                        <div className="ow-field ow-span-all">
                          <label className="ow-label" htmlFor="ow-sender-address">{t('orders.form.sender_address')}</label>
                          <div className="ow-iw">
                            <span className="ow-iw-icon"><MapPin width={16} height={16} /></span>
                            <input id="ow-sender-address" className="ow-input" value={form.sender_address} onChange={e=>set('sender_address', e.target.value)}
                              placeholder={t('orders.placeholders.pickup_address')} readOnly={fromClient || (isBiz && !!form.pickup_warehouse_id)} />
                          </div>
                        </div>
                        <div className="ow-field ow-span-all">
                          <label className="ow-label" htmlFor="ow-pickup-notes">{t('orders.form.pickup_notes')} <span className="ow-opt">{t('common.optional')}</span></label>
                          <textarea id="ow-pickup-notes" rows={2} className="ow-textarea" value={form.pickup_notes} onChange={e=>set('pickup_notes', e.target.value)}
                            maxLength={1000} placeholder={t('orders.placeholders.pickup_notes')} />
                        </div>
                      </div>
                    </div>

                    {/* Pickup location (no client chosen, or no business address in Settings) */}
                    {_showMap && (
                      <div className="ow-card">
                        {cardHead(<MapPin width={20} height={20} />, t('orders.pickup_address'))}
                        <div className="ow-search-row">
                          <AddressSearch zones={zones} onSelect={({ lat, lng, display }) => setPickupLocation(lat, lng, display)} />
                          <span className="ow-pill is-info"><InfoCircle width={16} height={16} /> {t('orders.wizard.click_map_hint', 'Click on the map to set the location')}</span>
                        </div>
                        <OrderLocationMap lat={form.sender_lat} lng={form.sender_lng} zones={zones} showZoneChip={false}
                          height={_mob ? 230 : 300} fallbackCenter={mapCenter}
                          label={t('orders.wizard.pickup_map_label', 'Pickup location map')}
                          onPick={(lat, lng) => setPickupLocation(lat, lng)} />
                      </div>
                    )}
                  </>
                  );
                })()}

                {/* ═══════ Step 2: Recipients / Stops ═══════ */}
                {step === 2 && (
                  <>
                    {multi && (
                      <div className="ow-stops-bar">
                        <div className="ow-stops-bar-text">
                          <MapPin width={18} height={18} color="#ea580c" />
                          {stops.length} {stops.length === 1 ? t('orders.stops.stop') : t('orders.stops.stops')}
                          <span>{'\u00B7'} {pkgCount} {t('orders.stops.packages_total')}</span>
                        </div>
                        {hasFeature('multi_stop') && (
                          <button type="button" className="ow-btn-soft" onClick={addStop}>
                            <Plus width={15} height={15} /> {t('orders.stops.add_stop')}
                          </button>
                        )}
                      </div>
                    )}

                    {stops.map((stop, sIdx) => (
                      <section key={sIdx} className="ow-stop" aria-label={`${t('orders.stops.stop_label')} ${sIdx + 1}`}>
                        {multi && (
                          <div className="ow-stop-head">
                            <span className="ow-stop-num">{sIdx + 1}</span>
                            <div className="ow-stop-name">
                              {t('orders.stops.stop_label')} {sIdx + 1}
                              {stop.recipient_name && <span> {'\u2014'} {stop.recipient_name}</span>}
                            </div>
                            <div className="ow-stop-actions">
                              <button type="button" className="ow-icon-btn" onClick={() => duplicateStop(sIdx)}
                                title={t('orders.stops.duplicate')} aria-label={t('orders.stops.duplicate')}>
                                <Copy width={15} height={15} />
                              </button>
                              {stops.length > 1 && (
                                <button type="button" className="ow-icon-btn is-danger" onClick={() => removeStop(sIdx)}
                                  title={t('orders.stops.remove')} aria-label={t('orders.stops.remove')}>
                                  <Trash width={15} height={15} />
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Recipient details */}
                        <div className="ow-card">
                          {cardHead(<User width={20} height={20} />, t('orders.wizard.recipient_details', 'Recipient details'))}
                          <div className="ow-grid ow-grid-3">
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-rn-${sIdx}`}>{t('orders.form.recipient_name')} <span className="ow-req">*</span></label>
                              <div className="ow-iw">
                                <span className="ow-iw-icon"><User width={16} height={16} /></span>
                                <input id={`ow-rn-${sIdx}`} className="ow-input" value={stop.recipient_name} placeholder={t('orders.placeholders.full_name')}
                                  onChange={e => updateStop(sIdx, 'recipient_name', e.target.value)} autoFocus={sIdx === 0} autoComplete="off" />
                              </div>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-rp-${sIdx}`}>{t('orders.form.recipient_phone')} <span className="ow-req">*</span></label>
                              <div className="ow-phone">
                                <PhoneInput id={`ow-rp-${sIdx}`}
                                  value={stop.recipient_phone}
                                  onChange={val => updateStop(sIdx, 'recipient_phone', val)}
                                  phoneCode={stop.phone_code || '+971'}
                                  onPhoneCodeChange={code => updateStop(sIdx, 'phone_code', code)}
                                  placeholder="50 000 0000"
                                  required
                                />
                                <span className="ow-phone-icon" aria-hidden="true"><Phone width={16} height={16} /></span>
                              </div>
                            </div>
                            {/* The recipient gets the tracking link and status updates by email (lib/notify.js) */}
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-re-${sIdx}`}>{t('orders.form.recipient_email', 'Recipient email')} <span className="ow-opt">{t('common.optional')}</span></label>
                              <div className="ow-iw">
                                <span className="ow-iw-icon"><Mail width={16} height={16} /></span>
                                <input id={`ow-re-${sIdx}`} type="email" dir="ltr" className="ow-input" value={stop.recipient_email || ''}
                                  placeholder="name@example.com" autoComplete="off"
                                  onChange={e => updateStop(sIdx, 'recipient_email', e.target.value.trim())} />
                              </div>
                              <div className="ow-hint">{t('orders.wizard.recipient_email_hint', 'Gets the tracking link and every status update')}</div>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-zone-${sIdx}`}>{t('orders.form.delivery_zone')}</label>
                              <select id={`ow-zone-${sIdx}`} className={`ow-select${stop._zoneAuto && stop.zone_id ? ' is-auto' : ''}`}
                                value={stop.zone_id || ''} onChange={e => handleStopZoneChange(sIdx, e.target.value)}>
                                <option value="">{t('orders.form.select_zone')}</option>
                                {zones.filter(z => isZoneActive(z) || String(z.id) === String(stop.zone_id)).map(z => (
                                  <option key={z.id} value={z.id}>{zoneLabel(z)}</option>
                                ))}
                              </select>
                              {stop._zoneAuto && stop.zone_id && (
                                <div className="ow-hint is-ok"><CheckCircle width={13} height={13} /> {t('orders.wizard.zone_auto', 'Detected from the pin')}</div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Delivery address: search + map with the zones */}
                        <div className="ow-card">
                          {cardHead(<MapPin width={20} height={20} />, t('orders.form.delivery_address'))}
                          <div className="ow-search-row">
                            <AddressSearch zones={zones} onSelect={({ lat, lng, display }) => setStopLocation(sIdx, lat, lng, display)} />
                            <span className="ow-pill is-info"><InfoCircle width={16} height={16} /> {t('orders.wizard.click_map_hint', 'Click on the map to set the location')}</span>
                          </div>
                          <OrderLocationMap lat={stop.recipient_lat} lng={stop.recipient_lng} zones={zones} zoneId={stop.zone_id}
                            height={_mob ? 230 : 300} fallbackCenter={mapCenter}
                            onPick={(lat, lng) => setStopLocation(sIdx, lat, lng)} />
                        </div>

                        {/* Location details */}
                        <div className="ow-card">
                          {cardHead(<MapIcon width={20} height={20} />, t('orders.wizard.location_details', 'Location details'),
                            stop._addrAuto && (
                              <span className="ow-pill is-ok"><CheckCircle width={16} height={16} /> {t('orders.wizard.location_from_map', 'Filled in from the map')}</span>
                            ))}
                          <div className="ow-grid ow-grid-addr">
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-addr-${sIdx}`}>{t('orders.form.delivery_address')} <span className="ow-req">*</span></label>
                              <div className="ow-iw">
                                <span className="ow-iw-icon"><MapPin width={16} height={16} /></span>
                                <input id={`ow-addr-${sIdx}`} className="ow-input" value={stop.recipient_address}
                                  placeholder={t('orders.placeholders.building_street')}
                                  onChange={e => editStopAddress(sIdx, 'recipient_address', e.target.value)} />
                              </div>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-area-${sIdx}`}><City width={15} height={15} /> {t('orders.form.area')}</label>
                              <input id={`ow-area-${sIdx}`} className="ow-input" value={stop.recipient_area || ''} placeholder={t('orders.placeholders.area')}
                                onChange={e => editStopAddress(sIdx, 'recipient_area', e.target.value)} />
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-region-${sIdx}`}><Building width={15} height={15} /> {stopRegionLabel(stop)}</label>
                              {stopRegions(stop).length > 0 ? (
                                <select id={`ow-region-${sIdx}`} className="ow-select" value={stop.recipient_emirate || ''}
                                  onChange={e => editStopAddress(sIdx, 'recipient_emirate', e.target.value)}>
                                  <option value="">{t('orders.form.select_region', 'Select...')}</option>
                                  {stop.recipient_emirate && !stopRegions(stop).includes(stop.recipient_emirate) && (
                                    <option value={stop.recipient_emirate}>{stop.recipient_emirate}</option>
                                  )}
                                  {stopRegions(stop).map(em => <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>)}
                                </select>
                              ) : (
                                <input id={`ow-region-${sIdx}`} className="ow-input" value={stop.recipient_emirate || ''} placeholder={stopRegionLabel(stop)}
                                  onChange={e => editStopAddress(sIdx, 'recipient_emirate', e.target.value)} />
                              )}
                            </div>
                          </div>
                          <div className="ow-grid ow-grid-place is-pair">
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-atype-${sIdx}`}>{t('orders.form.address_type')}</label>
                              <select id={`ow-atype-${sIdx}`} className="ow-select" value={stop.address_type || ''} onChange={e => updateStop(sIdx, 'address_type', e.target.value)}>
                                <option value="">{t('orders.form.select_type')}</option>
                                {ADDRESS_TYPES.map(at => <option key={at} value={at}>{t(`orders.form.address_types.${at}`)}</option>)}
                              </select>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-bld-${sIdx}`}>{t('orders.form.building_name')}</label>
                              <input id={`ow-bld-${sIdx}`} className="ow-input" value={stop.building_name || ''} placeholder={t('orders.placeholders.building_villa_name')}
                                onChange={e => updateStop(sIdx, 'building_name', e.target.value)} />
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-floor-${sIdx}`}>{t('orders.form.floor')}</label>
                              <input id={`ow-floor-${sIdx}`} className="ow-input" value={stop.floor_number || ''} placeholder={t('orders.placeholders.floor')}
                                onChange={e => updateStop(sIdx, 'floor_number', e.target.value)} />
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-flat-${sIdx}`}>{t('orders.form.flat_number')}</label>
                              <input id={`ow-flat-${sIdx}`} className="ow-input" value={stop.flat_number || ''} placeholder={t('orders.placeholders.flat_unit')}
                                onChange={e => updateStop(sIdx, 'flat_number', e.target.value)} />
                            </div>
                          </div>
                        </div>

                        {/* Delivery type & time */}
                        <div className="ow-card">
                          {cardHead(<DeliveryTruck width={20} height={20} />, t('orders.wizard.delivery_options', 'Delivery type & time'))}
                          <div className="ow-grid ow-grid-2">
                            <div className="ow-field">
                              <div className="ow-label" id={`ow-type-${sIdx}`}>{t('orders.form.order_type')}</div>
                              <div className="ow-seg" role="radiogroup" aria-labelledby={`ow-type-${sIdx}`}>
                                {ORDER_TYPES.map(ot => (
                                  <button key={ot} type="button" role="radio" aria-checked={stop.order_type === ot}
                                    className={`ow-seg-btn${stop.order_type === ot ? ' is-on' : ''}`}
                                    onClick={() => updateStop(sIdx, 'order_type', ot)}>
                                    {t(`pricing.types.${ot}`, fmtType(ot))}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-when-${sIdx}`}>{t('orders.form.scheduled_at')} <span className="ow-opt">{t('common.optional')}</span></label>
                              <div className="ow-iw">
                                <span className="ow-iw-icon"><Calendar width={16} height={16} /></span>
                                <input id={`ow-when-${sIdx}`} type="datetime-local" className="ow-input" value={stop.scheduled_at}
                                  onChange={e => updateStop(sIdx, 'scheduled_at', e.target.value)} />
                              </div>
                            </div>
                          </div>
                        </div>
                      </section>
                    ))}

                    {multi && hasFeature('multi_stop') && (
                      <button type="button" className="ow-add" onClick={addStop} style={{ marginBottom:16 }}>
                        <Plus width={16} height={16} /> {t('orders.stops.add_another')}
                      </button>
                    )}
                  </>
                )}

                {/* ═══════ Step 3: Packages & Charges ═══════ */}
                {step === 3 && (
                  <>
                    {stops.map((stop, sIdx) => {
                      const isCod = (stop.payment_method || 'cod') === 'cod';
                      return (
                        <div key={sIdx} className="ow-card">
                          {cardHead(<Package width={20} height={20} />,
                            <>{stops.length > 1 && `${t('orders.stops.stop_label')} ${sIdx + 1} \u00B7 `}{stop.recipient_name || t('orders.package_details')}</>,
                            <span className="ow-chip is-orange">{stop.packages.length} {stop.packages.length === 1 ? t('orders.stops.pkg') : t('orders.stops.packages_total')}</span>)}

                          <div className="ow-grid ow-grid-3">
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-pay-${sIdx}`}>{t('orders.form.payment_method')}</label>
                              <select id={`ow-pay-${sIdx}`} className="ow-select" value={stop.payment_method || 'cod'}
                                onChange={e => updateStop(sIdx, 'payment_method', e.target.value)}>
                                {Object.keys(PAYMENT_MAP).map(k => <option key={k} value={k}>{t(`orders.payment.${k}`, PAYMENT_MAP[k])}</option>)}
                              </select>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-fee-${sIdx}`}>{t('orders.delivery_fee')}</label>
                              <div className="ow-iw">
                                <input id={`ow-fee-${sIdx}`} type="number" min="0" step="0.01" className="ow-input has-end" value={stop.delivery_fee}
                                  onChange={e => setStopFee(sIdx, e.target.value)} placeholder="0.00" />
                                <span className="ow-iw-end">{cur}</span>
                              </div>
                            </div>
                            <div className="ow-field">
                              <label className="ow-label" htmlFor={`ow-disc-${sIdx}`}>{t('orders.review.discount')} <span className="ow-opt">{t('common.optional')}</span></label>
                              <div className="ow-iw">
                                <input id={`ow-disc-${sIdx}`} type="number" min="0" step="0.01" className="ow-input has-end" value={stop.discount}
                                  onChange={e => updateStop(sIdx, 'discount', e.target.value)} placeholder="0.00" />
                                <span className="ow-iw-end">{cur}</span>
                              </div>
                            </div>
                          </div>
                          {renderFeeQuote(stop, sIdx)}

                          <div style={{ marginTop:16 }}>
                            {stop.packages.map((pkg, pIdx) => (
                              <div key={pIdx} className="ow-subcard">
                                <div className="ow-subcard-head">
                                  <Package width={16} height={16} color="#f97316" />
                                  {t('orders.stops.pkg')} {pIdx + 1}
                                  {stop.packages.length > 1 && (
                                    <button type="button" className="ow-icon-btn is-danger is-sm" onClick={() => removePkg(sIdx, pIdx)}
                                      title={t('orders.stops.remove_package', 'Remove package')} aria-label={t('orders.stops.remove_package', 'Remove package')}>
                                      <Trash width={14} height={14} />
                                    </button>
                                  )}
                                </div>
                                <div className="ow-grid ow-grid-4 is-pair">
                                  <div className="ow-field">
                                    <label className="ow-label" htmlFor={`ow-cat-${sIdx}-${pIdx}`}>{t('orders.form.category')}</label>
                                    <select id={`ow-cat-${sIdx}-${pIdx}`} className="ow-select" value={pkg.category} onChange={e => updatePkg(sIdx, pIdx, 'category', e.target.value)}>
                                      {pkg.category && !cats.some(c => c.slug === pkg.category) && <option value={pkg.category}>{catName(pkg.category)}</option>}
                                      {cats.map(c => <option key={c.slug} value={c.slug}>{isRTL && c.name_ar ? c.name_ar : c.name}</option>)}
                                    </select>
                                  </div>
                                  <div className="ow-field">
                                    <label className="ow-label" htmlFor={`ow-w-${sIdx}-${pIdx}`}>{t('orders.weight')}</label>
                                    <div className="ow-iw">
                                      <input id={`ow-w-${sIdx}-${pIdx}`} type="number" min="0" max="99999" step="0.1" className="ow-input has-end" value={pkg.weight_kg}
                                        onChange={e => updatePkg(sIdx, pIdx, 'weight_kg', e.target.value)} placeholder="0.0" />
                                      <span className="ow-iw-end">{t('orders.wizard.kg', 'kg')}</span>
                                    </div>
                                  </div>
                                  <div className="ow-field">
                                    <label className="ow-label" htmlFor={`ow-dim-${sIdx}-${pIdx}`}>{t('orders.form.dimensions')}</label>
                                    <input id={`ow-dim-${sIdx}-${pIdx}`} className="ow-input" value={pkg.dimensions}
                                      onChange={e => updatePkg(sIdx, pIdx, 'dimensions', e.target.value)} placeholder={t('orders.placeholders.dimensions')} />
                                  </div>
                                  <div className="ow-field">
                                    <label className="ow-label" htmlFor={`ow-cod-${sIdx}-${pIdx}`}>{t('orders.cod_amount')}</label>
                                    {isCod ? (
                                      <div className="ow-iw">
                                        <input id={`ow-cod-${sIdx}-${pIdx}`} type="number" min="0" step="0.01" className="ow-input has-end" value={pkg.cod_amount}
                                          onChange={e => updatePkg(sIdx, pIdx, 'cod_amount', e.target.value)} placeholder="0.00" />
                                        <span className="ow-iw-end">{cur}</span>
                                      </div>
                                    ) : (
                                      <input id={`ow-cod-${sIdx}-${pIdx}`} className="ow-input" readOnly value={t(`orders.payment.${stop.payment_method || 'cod'}`)} />
                                    )}
                                  </div>
                                </div>
                                <div className="ow-grid ow-grid-2">
                                  <div className="ow-field">
                                    <label className="ow-label" htmlFor={`ow-desc-${sIdx}-${pIdx}`}>{t('orders.form.package_description')}</label>
                                    <textarea id={`ow-desc-${sIdx}-${pIdx}`} rows={1} className="ow-textarea is-short" value={pkg.description}
                                      onChange={e => updatePkg(sIdx, pIdx, 'description', e.target.value)} placeholder={t('orders.placeholders.description')} />
                                  </div>
                                  <div className="ow-field">
                                    <label className="ow-label" htmlFor={`ow-ins-${sIdx}-${pIdx}`}>{t('orders.form.special_instructions')}</label>
                                    <textarea id={`ow-ins-${sIdx}-${pIdx}`} rows={1} className="ow-textarea is-short" value={pkg.special_instructions}
                                      onChange={e => updatePkg(sIdx, pIdx, 'special_instructions', e.target.value)} placeholder={t('orders.placeholders.instructions')} />
                                  </div>
                                </div>
                              </div>
                            ))}
                            <button type="button" className="ow-add is-sm" onClick={() => addPkg(sIdx)}>
                              <Plus width={15} height={15} /> {t('orders.stops.add_package')}
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <div className="ow-card">
                      {cardHead(<Notes width={20} height={20} />, t('orders.form.internal_notes'), <span className="ow-opt">{t('common.optional')}</span>)}
                      <textarea rows={2} className="ow-textarea" value={form.internal_notes} onChange={e=>set('internal_notes', e.target.value)}
                        aria-label={t('orders.form.internal_notes')} placeholder={t('orders.placeholders.notes')} />
                    </div>
                  </>
                )}

                {/* ═══════ Step 4: Review & Confirm ═══════ */}
                {step === 4 && (
                  <>
                    <div className="ow-card">
                      {cardHead(form.sender_type === 'business' ? <Building width={20} height={20} /> : <User width={20} height={20} />,
                        form.sender_type === 'business' ? t('orders.review.sender_business') : t('orders.review.sender'), editLink(1))}
                      <div className="ow-review-line">
                        <strong>{form.sender_name || '\u2014'}</strong> {'\u00B7'} <span dir="ltr">{form.sender_phone || '\u2014'}</span>
                      </div>
                      {(() => {
                        const place = form.sender_type === 'business' && form.pickup_warehouse_id
                          ? (placeById(pickupData, form.pickup_warehouse_id)?.name
                            || (selected && String(selected.pickup_warehouse_id ?? '') === String(form.pickup_warehouse_id) ? selected.pickup_warehouse_name : '')) : '';
                        return place ? (
                          <div className="ow-review-from">
                            <Garage width={15} height={15} /> <span>{t('orders.review.from_place', 'From {{name}}', { name: place })}</span>
                          </div>
                        ) : null;
                      })()}
                      {form.sender_address && <div className="ow-review-muted">{form.sender_address}</div>}
                    </div>

                    <div className="ow-card">
                      {cardHead(<MapPin width={20} height={20} />,
                        <>{t('orders.review.delivery_stops')} <span className="ow-card-count">({stops.length})</span></>, editLink(2))}
                      {/* Editing: fees that differ from the pricing rules, with one button to use the rule prices.
                          Nothing changes unless it's pressed. */}
                      {selected && feeDiffs.length > 0 && (
                        <div className="ow-note is-warn" style={{ marginBottom:12, alignItems:'center', flexWrap:'wrap' }}>
                          <div style={{ flex:'1 1 240px' }}>
                            <div style={{ fontWeight:700 }}>{t('orders.fee_quote.review_differs', 'These fees differ from your pricing rules:')}</div>
                            {feeDiffs.map(({ s, i, q }) => (
                              <div key={i}>
                                {t('orders.fee_quote.review_stop', { stop: i + 1, fee: `${cur} ${(parseFloat(s.delivery_fee) || 0).toFixed(2)}`,
                                  quote: `${cur} ${q.fee.toFixed(2)}`, defaultValue: 'Stop {{stop}}: {{fee}} (pricing rules: {{quote}})' })}
                              </div>
                            ))}
                          </div>
                          <button type="button" className="ow-quote-use" onClick={() => feeDiffs.forEach(({ i }) => applyQuotedFee(i))}>
                            {t('orders.fee_quote.use_rule_prices', 'Use rule prices')}
                          </button>
                        </div>
                      )}
                      {stops.map((stop, sIdx) => {
                        const z = stop.zone_id ? zoneById(stop.zone_id) : null;
                        const isCod = (stop.payment_method || 'cod') === 'cod';
                        return (
                          <div key={sIdx} className="ow-review-stop">
                            <div className="ow-review-stop-head">
                              <span className="ow-stop-num">{sIdx + 1}</span>
                              <strong style={{ fontSize:14.5 }}>{stop.recipient_name}</strong>
                              <span className="ow-review-muted" dir="ltr">{stop.recipient_phone ? joinPhone(stop) : ''}</span>
                            </div>
                            <div className="ow-review-muted">{stop.recipient_address}</div>
                            <div className="ow-review-chips">
                              {z && <span className="ow-chip is-blue"><span className="ow-map-dot" style={{ background: zoneColor(z), width:8, height:8 }} /> {z.name}</span>}
                              <span className="ow-chip">{t(`pricing.types.${stop.order_type}`, fmtType(stop.order_type))}</span>
                              {stop.delivery_fee !== '' && (
                                <span className="ow-chip is-orange">{t('orders.delivery_fee')}: {cur} {(parseFloat(stop.delivery_fee) || 0).toFixed(2)}</span>
                              )}
                              <span className={`ow-chip ${isCod ? 'is-amber' : 'is-blue'}`}>{t(`orders.payment.${stop.payment_method || 'cod'}`)}</span>
                              {parseFloat(stop.discount) > 0 && (
                                <span className="ow-chip is-red">{t('orders.review.discount')}: {cur} {parseFloat(stop.discount).toFixed(2)}</span>
                              )}
                              {stop.scheduled_at && (
                                <span className="ow-chip"><Calendar width={12} height={12} /> {new Date(stop.scheduled_at).toLocaleString(i18n.language, { dateStyle:'medium', timeStyle:'short' })}</span>
                              )}
                            </div>
                            <div className="ow-review-pkgs">
                              {stop.packages.map((pkg, pIdx) => (
                                <div key={pIdx} className="ow-review-pkg">
                                  <Package width={14} height={14} />
                                  <strong>{catName(pkg.category)}</strong>
                                  {pkg.weight_kg && <span>{pkg.weight_kg} {t('orders.wizard.kg', 'kg')}</span>}
                                  {parseFloat(pkg.cod_amount) > 0 && isCod && (
                                    <span style={{ color:'#b45309', fontWeight:700 }}>{t('orders.payment.cod')}: {cur} {parseFloat(pkg.cod_amount).toFixed(2)}</span>
                                  )}
                                  {pkg.description && <span className="ow-review-muted" style={{ fontStyle:'italic' }}>{pkg.description}</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="ow-card">
                      {cardHead(<DollarCircle width={20} height={20} />, t('orders.review.summary'), editLink(3))}
                      <div className="ow-totals">
                        <div className="ow-total is-blue"><div className="ow-total-val">{reviewTotals.stops}</div><div className="ow-total-label">{t('orders.review.stops')}</div></div>
                        <div className="ow-total is-orange"><div className="ow-total-val">{reviewTotals.packages}</div><div className="ow-total-label">{t('orders.review.packages')}</div></div>
                        <div className="ow-total is-green"><div className="ow-total-val">{cur} {reviewTotals.cod.toFixed(2)}</div><div className="ow-total-label">{t('orders.review.collect_cod')}</div></div>
                        <div className="ow-total is-orange"><div className="ow-total-val">{cur} {reviewTotals.fee.toFixed(2)}</div><div className="ow-total-label">{t('orders.review.delivery_fees')}</div></div>
                        <div className="ow-total is-red"><div className="ow-total-val">{cur} {reviewTotals.discount.toFixed(2)}</div><div className="ow-total-label">{t('orders.review.discount')}</div></div>
                      </div>
                      {form.internal_notes && (
                        <div className="ow-note is-info" style={{ marginTop:12 }}>
                          <Notes width={16} height={16} />
                          <div><strong>{t('orders.form.internal_notes')}:</strong> {form.internal_notes}</div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Footer */}
              <div className="ow-foot">
                <button type="button" className="ow-btn ow-btn-ghost" onClick={step > 1 ? (e) => prevStep(e) : requestCloseForm}>
                  {backIcon} {step > 1 ? t('orders.form.back') : t('orders.form.cancel')}
                </button>
                {step < STEPS.length ? (
                  <button type="button" className="ow-btn ow-btn-primary" onClick={(e) => nextStep(e)}>
                    {t('orders.form.next')} {nextIcon}
                  </button>
                ) : (
                  <button type="submit" className="ow-btn ow-btn-primary ow-btn-success" disabled={saving || quotingFees}>
                    <CheckCircle width={18} height={18} />
                    {saving ? t('orders.form.saving') : quotingFees ? t('orders.fee_quote.calculating_short', 'Calculating fee\u2026') : selected ? t('orders.form.update_order') : t('orders.form.create_order')}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Cancel Confirm */}
      {cancelConfirm && (
        <div onClick={() => setCancelConfirm(null)}
          style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.45)', zIndex:10002,
          display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
          <div ref={cancelModalRef} role="alertdialog" aria-modal="true" aria-labelledby="order-cancel-title" aria-describedby="order-cancel-desc"
            onClick={e => e.stopPropagation()} style={{ background:'#fff', borderRadius:20, padding:34, width:390, maxWidth:'100%', boxSizing:'border-box', textAlign:'center',
            boxShadow:'0 24px 70px rgba(0,0,0,0.2)' }}>
            <div style={{ width:60, height:60, borderRadius:'50%', background:'#fee2e2',
              display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 16px' }}>
              <WarningTriangle width={28} height={28} color="#dc2626" />
            </div>
            <h3 id="order-cancel-title" style={{ margin:'0 0 10px', fontSize:19, fontWeight:800 }}>{t('orders.cancel.title')}</h3>
            <p id="order-cancel-desc" style={{ color:'#64748b', marginBottom:26, lineHeight:1.6 }}>
              <strong>{cancelConfirm.order_number}</strong> {t('orders.cancel.message')}
            </p>
            <div style={{ display:'flex', gap:10 }}>
              <button type="button" onClick={() => setCancelConfirm(null)} data-autofocus
                style={{ flex:1, padding:12, borderRadius:10, border:'1px solid #e2e8f0',
                  background:'#fff', cursor:'pointer', fontWeight:600, fontSize:14 }}>
                {t('orders.cancel.keep')}
              </button>
              <button onClick={handleCancel}
                style={{ flex:1, padding:12, borderRadius:10, border:'none',
                  background:'#dc2626', color:'#fff', cursor:'pointer', fontWeight:700, fontSize:14 }}>
                {t('orders.cancel.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Driver picker (one order; the selection's is in BulkOrderBar) ── */}
      <DriverPickerModal open={!!driverPicker} onClose={() => setDriverPicker(null)} drivers={drivers}
        pickup={!!driverPicker?.pickup} showNoPickup={!!driverPicker?.pickup && !!driverPicker?.hasPickupDriver}
        day={pickDay} onDayChange={setPickDay} onPick={handleAssignDriver} assigningId={assigningDriver} error={driverPicker?.error || ''}
        order={driverPicker?.pickup ? null : orders.find(o => o.id === pickerOrderId) || (drawerFull?.id === pickerOrderId ? drawerFull : null)}
        zoneRule={zoneRule} />

      {/* Terminal status confirmation (Delivered / Returned) */}
      <OrderStatusConfirm
        open={!!statusConfirm}
        status={statusConfirm?.status}
        orderNumber={statusConfirm?.order?.order_number}
        isFinal={statusConfirm ? isFinal(statusConfirm.status) === true : false}
        busy={statusBusy}
        onClose={() => setStatusConfirm(null)}
        onConfirm={async (note, pod = {}) => {
          const { order, status } = statusConfirm;
          // Delivered from the dashboard: the photo goes up first (it becomes the proof of delivery)
          if (status === 'delivered' && pod.photo) {
            setStatusBusy(true);
            const up = await api.upload(`/uploads/orders/${order.id}/proof`, pod.photo);
            setStatusBusy(false);
            if (!up?.success) { showToast(up?.message || t('orders.toast.photo_upload_failed', 'The photo could not be uploaded. Try again, or confirm without it.'), 'error'); return; }
          }
          await handleStatusChange(order.id, status, note, status === 'delivered' && pod.receivedBy ? { received_by: pod.receivedBy } : {});
          setStatusConfirm(null);
        }}
      />
      {/* Failed needs a reason — the modal doubles as the confirmation */}
      <FailureReasonModal
        open={!!failConfirm}
        title={t('orders.status_confirm.title', 'Mark order as {{status}}?', { status: t('orders.status.failed') })}
        subtitle={failConfirm?.order_number}
        onClose={() => setFailConfirm(null)}
        onConfirm={(reason) => {
          const order = failConfirm;
          setFailConfirm(null);
          if (order && reason) handleStatusChange(order.id, 'failed', reason);
        }}
      />
      {/* In Transit: which warehouse (one order) */}
      <WarehousePicker
        open={!!whPick}
        count={1}
        current={whPick?.current ?? null}
        isAdmin={user?.role === 'admin'}
        busy={statusBusy}
        onClose={() => setWhPick(null)}
        onPick={async (w) => {
          const p = whPick;
          setWhPick(null);
          if (p?.orderId) await handleStatusChange(p.orderId, 'in_transit', '', { warehouse_id: w.id });
          reloadWarehouses();
        }}
      />
      {confirmDialog}
      <Toast toasts={toasts} />
      {showUpgradeModal && <UpgradeModal onClose={() => setShowUpgradeModal(false)} reason="limit_orders" />}
      <NewOrderSheet open={sheetOpen} zones={zones} onClose={() => setSheetOpen(false)}
        onAdvanced={() => { setSheetOpen(false); openNew(); }}
        onCreated={(made, { assign } = {}) => {
          fetchOrders(); fetchStats(); dispatchPlanUpdate();
          if (!made?.length) return;
          showToast(made.length === 1 ? `${t('orders.toast.created')} \u2014 ${made[0].order_number || ''}`
            : t('dispatch.created_many', { count: made.length, defaultValue: '{{count}} orders created' }));
          if (!assign) return;
          if (made.length === 1) setDriverPicker({ orderId: made[0].id });
          else setSelectedIds(new Set(made.map(o => o.id)));
        }} />
    </div>
  );
}
