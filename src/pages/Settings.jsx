import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import {
  User, Building, DeliveryTruck, Mail, Bell,
  Label as Tag, Plus, Trash, CheckCircle, Globe, Phone,
  MapPin, Wallet, Clock, EditPencil, Xmark, Upload, Eye,
  NavArrowRight, NavArrowLeft, SwitchOn as ToggleOn, ShieldCheck, Printer, Camera,
  Home, StatsUpSquare, WarningTriangle, Check,
  Search as SearchIcon, Whatsapp, Flash, TaskList,
} from 'iconoir-react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import api from '../lib/api';
import { COUNTRY_REGIONS, getRegions, getRegionLabel, getCountryCenter, normalizeCountry, regionDisplayName, regionLabelFor } from '../lib/regions';
import Toast, { useToast } from '../components/Toast';
import StatusNames from '../components/settings/StatusNames';
import { useConfirm } from '../components/ConfirmDialog';
import { isRtlLang } from '../lib/rtl';
import usePlanUsage, { invalidatePlanCache } from '../hooks/usePlanUsage';
import UpgradeModal from '../components/dashboard/UpgradeModal';
import WhatsAppConnect from '../components/settings/WhatsAppConnect';
import WhatsAppMessages from '../components/settings/WhatsAppMessages';
import { SettingsSearch, SettingsTodo, SECTION_ICONS } from '../components/settings/SettingsHome';
import { SECTIONS, LEAVES, PAGES, DEFAULT_LEAF, sectionOf } from '../components/settings/sections';
import CashflowRules from '../components/settings/CashflowRules';
import { reloadPickupPlaces } from '../components/warehouses/pickupPlaces';
import RolePages, { listText } from '../components/team/RolePages';
import { AREAS, hasArea, slugFor } from '../components/team/roleAreas';
import { routeLabel } from '../components/shell/navConfig';
import './Settings.css';
import { ACCOUNT_COUNTRIES as COUNTRIES } from '../lib/accountCountries';
import OrderNumberSettings from '../components/settings/OrderNumberSettings';

/* Fix leaflet marker icon paths (Vite) */
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

/* ── Map helpers ── */
function MapClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick(e.latlng) });
  return null;
}
function FlyToCenter({ center }) {
  const map = useMap();
  useEffect(() => { if (center) map.flyTo(center, Math.max(map.getZoom(), 15), { duration: 0.6 }); }, [center]);
  return null;
}

/* ── helpers ──────────────────────────────────────────────── */
// Dates and numbers follow the UI language but keep Latin digits, like the rest of the app
const latnLocale = (language = 'en') => `${String(language || 'en').split('-')[0]}-u-nu-latn`;
const fmtDate = (d, language = 'en') => d ? new Date(d).toLocaleDateString(latnLocale(language), { day:'2-digit', month:'short', year:'numeric' }) : '—';
const fmtNum = (n, language = 'en') => Number(n || 0).toLocaleString(latnLocale(language));

const ROLE_META = {
  superadmin: { badge:'#7c3aed', bg:'#ede9fe' },
  admin:      { badge:'#1d4ed8', bg:'#dbeafe' },
  dispatcher: { badge:'#0d9488', bg:'#ccfbf1' },
  driver:     { badge:'#d97706', bg:'#fef3c7' },
  client:     { badge:'#64748b', bg:'#f1f5f9' },
};

// Every IANA timezone the browser knows (older browsers: the main Gulf ones)
const TIMEZONE_OPTIONS = (() => {
  try { const all = Intl.supportedValuesOf('timeZone'); if (all?.length) return all; } catch { /* not supported */ }
  return ['Asia/Dubai','Asia/Riyadh','Asia/Kuwait','Asia/Qatar','Asia/Bahrain','Asia/Muscat','Africa/Cairo','Asia/Amman','Europe/London','America/New_York'];
})();

/* COUNTRY_REGIONS and the region labels (regionLabelFor) now imported from lib/regions.js */

// System roles that sign in to their own app instead of the dashboard
const APP_ROLES = {
  client: { key: 'settings.roles_tab.merchant_portal', label: 'Merchant portal',
    noteKey: 'settings.roles_tab.merchant_portal_note', note: 'Merchants sign in to the merchant portal, which shows them their own orders, invoices, payouts and wallet. Dashboard permissions don’t apply to them, so none are set here.' },
  driver: { key: 'settings.roles_tab.driver_app', label: 'Driver app',
    noteKey: 'settings.roles_tab.driver_app_note', note: 'Drivers use the driver app, which shows them the orders assigned to them. Dashboard permissions don’t apply to them, so none are set here.' },
};
/* Every account country's currency is offered too (the list holds all 230 since Nov 10 2026) */
const CURRENCY_OPTIONS = [...new Set([...['AED','USD','ILS','SAR','KWD','BHD','EUR','EGP','JOD','OMR','QAR','GBP','INR','PKR','PHP','BRL','CAD','AUD','SGD','MYR','IDR','TRY','ZAR','NGN','KES','GHS','MAD','TND','LBP','IQD','SYP','YER','LYD','SDG','DZD','MRU','SOS','DJF','KMF','AFN','BDT','LKR','NPR','MMK','THB','VND','KHR','LAK','CNY','JPY','KRW','TWD','HKD','MOP','NZD','FJD','PGK','WST','TOP','VUV','SBD','XPF','MXN','BZD','GTQ','HNL','NIO','CRC','PAB','COP','VES','PEN','BOB','PYG','UYU','ARS','CLP','GYD','SRD','TTD','JMD','HTG','DOP','BBD','BSD','XCD','CUP','AWG','ANG','BMD','KYD','RUB','UAH','PLN','CZK','HUF','RON','BGN','HRK','RSD','BAM','ALL','MKD','GEL','AMD','AZN','MDL','BYN','ISK','NOK','SEK','DKK','CHF'], ...COUNTRIES.map(c => c.currency)])];

/* ── ISO code → emoji flag ── */
const cFlag = (code) => code ? String.fromCodePoint(...[...code.toUpperCase()].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : '';

/* Accounts made before sign-up stored a country have none (Settings showed "Select Country" next
   to AED and a +971 phone). The country their currency belongs to, or else their phone's prefix. */
const DIAL_COUNTRY = { '971': 'AE', '966': 'SA', '965': 'KW', '973': 'BH', '968': 'OM', '974': 'QA', '962': 'JO',
  '964': 'IQ', '961': 'LB', '20': 'EG', '27': 'ZA', '44': 'GB', '91': 'IN', '92': 'PK', '90': 'TR', '212': 'MA' };
function inferCountry({ currency, phone } = {}) {
  const byCurrency = COUNTRIES.filter(c => c.currency === String(currency || '').toUpperCase());
  if (byCurrency.length === 1) return byCurrency[0].name;
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+') || digits.startsWith('00')) {
    const rest = digits.replace(/^(\+|00)/, '');
    const dial = Object.keys(DIAL_COUNTRY).sort((a, b) => b.length - a.length).find(d => rest.startsWith(d));
    const hit = dial && COUNTRIES.find(c => c.code === DIAL_COUNTRY[dial]);
    if (hit) return hit.name;
  }
  return '';
}

/* Country names in the UI language (the English name stays the stored value) */
function localizedCountries(language) {
  let names = null;
  try { names = new Intl.DisplayNames([language], { type: 'region' }); } catch { /* old browser — English names */ }
  return COUNTRIES
    .map(c => ({ ...c, label: (names && names.of(c.code)) || c.name }))
    .sort((a, b) => a.label.localeCompare(b.label, language));
}

const CATEGORY_COLORS  = ['#f97316','#3b82f6','#8b5cf6','#16a34a','#ec4899','#ef4444','#0d9488','#64748b','#f59e0b','#06b6d4','#84cc16','#a855f7'];

/* ── Toggle switch ────────────────────────────────────────── */
function Toggle({ on, onChange, label }) {
  const { i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} title={label}
      onClick={() => onChange(!on)} style={{
      width:44, height:24, borderRadius:12, border:'none', cursor:'pointer',
      background: on ? '#f97316' : '#e2e8f0', position:'relative', transition:'background .2s', flexShrink:0,
    }}>
      <span aria-hidden="true" style={{
        position:'absolute', top:3, [isRTL?'right':'left']: on ? 22 : 2,
        width:18, height:18, borderRadius:'50%', background:'#fff',
        boxShadow:'0 1px 4px rgba(0,0,0,.2)', transition:(isRTL?'right':'left')+' .2s',
        display:'block',
      }}/>
    </button>
  );
}

/* ═══════════════════════════════════════════════════════════
   GENERAL TAB
═══════════════════════════════════════════════════════════════ */
function GeneralTab({ data, setData, onSave, saving, toast }) {
  const { t, i18n } = useTranslation();
  const s = data.settings || {};
  // Tenants that never saved this tab still carry the signup default 'UAE'
  const country = normalizeCountry(data.country);
  const countryOptions = useMemo(() => localizedCountries(i18n.language), [i18n.language]);
  const set = (k, v) => setData(d => ({ ...d, settings: { ...d.settings, [k]: v } }));
  const setTenant = (k, v) => setData(d => ({ ...d, [k]: v }));
  // No country saved yet: start from the one the currency / phone points to (stored on Save)
  useEffect(() => {
    if (normalizeCountry(data.country)) return;
    const guess = inferCountry(data);
    if (guess) setData(d => (normalizeCountry(d.country) ? d : { ...d, country: guess }));
  }, [data.country, data.currency, data.phone]);

  const [uploadingColored, setUploadingColored] = useState(false);
  const [uploadingWhite, setUploadingWhite] = useState(false);

  /* ── Address / Map state ── */
  const [addrResults, setAddrResults] = useState([]);
  const [addrLoading, setAddrLoading] = useState(false);
  const [mapCenter, setMapCenter] = useState(null);
  const addrTimer = useRef(null);

  /* Nominatim forward geocode (debounced) — searches as user types in the single address input */
  const handleAddressChange = useCallback((val) => {
    setData(d => ({ ...d, address: val }));
    clearTimeout(addrTimer.current);
    if (!val || val.length < 3) { setAddrResults([]); return; }
    addrTimer.current = setTimeout(async () => {
      try {
        setAddrLoading(true);
        const cc = COUNTRIES.find(c => c.name === normalizeCountry(data.country))?.code?.toLowerCase() || '';
        const ccParam = cc ? `&countrycodes=${cc}` : '';
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(val)}${ccParam}&limit=5`);
        const json = await r.json();
        setAddrResults(json.map(p => ({ display: p.display_name, lat: parseFloat(p.lat), lng: parseFloat(p.lon) })));
      } catch { setAddrResults([]); }
      setAddrLoading(false);
    }, 400);
  }, [setData, data.country]);

  /* Pick from search dropdown */
  const pickAddress = (item) => {
    setData(d => ({ ...d, address: item.display, company_lat: item.lat, company_lng: item.lng }));
    setMapCenter([item.lat, item.lng]);
    setAddrResults([]);
  };

  /* Reverse geocode on map click */
  const handleMapClick = useCallback(async (latlng) => {
    const { lat, lng } = latlng;
    setData(d => ({ ...d, company_lat: lat, company_lng: lng }));
    setMapCenter([lat, lng]);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
      const json = await r.json();
      if (json.display_name) setData(d => ({ ...d, address: json.display_name }));
    } catch { /* keep coords even if reverse fails */ }
  }, [setData]);

  const API_URL = import.meta.env.VITE_API_URL || '/api';

  const handleLogoUpload = async (file, variant) => {
    const isWhite = variant === 'white';
    isWhite ? setUploadingWhite(true) : setUploadingColored(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const token = localStorage.getItem('crm_token');
      const res = await fetch(`${API_URL}/uploads/logo/${variant}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const result = await res.json();
      if (result.success) {
        const key = isWhite ? 'logo_url_white' : 'logo_url';
        setData(d => ({ ...d, [key]: result.url }));
        toast?.('success', t('settings.general.logo_uploaded_toast', 'Logo uploaded — save changes to apply it.'));
      } else {
        toast?.('error', result.message || t('settings.general.logo_upload_failed', 'Logo upload failed. Use a PNG, JPG or WebP image and try again.'));
      }
    } catch (e) {
      console.error('Logo upload failed:', e);
      toast?.('error', t('settings.general.logo_upload_failed', 'Logo upload failed. Use a PNG, JPG or WebP image and try again.'));
    }
    isWhite ? setUploadingWhite(false) : setUploadingColored(false);
  };

  const removeLogo = (variant) => {
    const key = variant === 'white' ? 'logo_url_white' : 'logo_url';
    setData(d => ({ ...d, [key]: '' }));
  };

  return (
    <form onSubmit={onSave} className="stg-content">
      <div className="stg-save-bar" style={{ marginBottom: 16 }}>
        <button type="submit" className="stg-btn-primary" disabled={saving}>
          {saving ? <><span className="stg-spin"/>{t('settings.saving')}</> : <><CheckCircle width={16} height={16}/>{t('settings.save_changes')}</>}
        </button>
      </div>
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><Building width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.general.company_info')}</div>
            <div className="stg-section-sub">{t('settings.general.company_info_sub')}</div>
          </div>
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label>{t('settings.general.company_name')}</label>
            <div className="stg-input-wrap"><Building width={15} height={15} className="stg-input-icon"/>
              <input value={data.name||''} onChange={e=>setTenant('name',e.target.value)} placeholder={t('settings.general.company_name_placeholder', 'Your company name')} />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.country')}</label>
            <select value={country||''} onChange={e=>{
              const sel = COUNTRIES.find(c=>c.name===e.target.value);
              setData(d=>({...d, country: e.target.value, ...(sel ? { currency: sel.currency } : {})}));
            }}>
              <option value="">{t('settings.general.select_country') || 'Select Country'}</option>
              {countryOptions.map(c=><option key={c.code} value={c.name}>{cFlag(c.code)} {c.label}</option>)}
            </select>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.company_phone')}</label>
            <div className="stg-input-wrap"><Phone width={15} height={15} className="stg-input-icon"/>
              <input dir="ltr" style={isRtlLang(i18n.language) ? { textAlign: 'right' } : undefined} value={data.phone||''} onChange={e=>setTenant('phone',e.target.value)} placeholder="+971 4 000 0000" />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.company_email')}</label>
            <div className="stg-input-wrap"><Mail width={15} height={15} className="stg-input-icon"/>
              <input type="email" value={data.email||''} onChange={e=>setTenant('email',e.target.value)} placeholder="info@company.ae" />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.website')}</label>
            <div className="stg-input-wrap"><Globe width={15} height={15} className="stg-input-icon"/>
              <input value={s.website||''} onChange={e=>set('website',e.target.value)} placeholder="www.company.ae" />
            </div>
          </div>
          <div className="stg-field stg-span">
            <label>{t('settings.general.company_address')}</label>
            <div className="stg-address-picker">
              {/* single unified search + address input */}
              <div className="stg-addr-search-wrap">
                <div className="stg-addr-icon">
                  <MapPin width={15} height={15} />
                </div>
                <input
                  value={data.address || ''}
                  onChange={e => handleAddressChange(e.target.value)}
                  onFocus={e => { if (e.target.value?.length >= 3) handleAddressChange(e.target.value); }}
                  onBlur={() => setTimeout(() => setAddrResults([]), 200)}
                  placeholder={t('settings.general.search_address_placeholder') || 'Search or enter company address...'}
                  className="stg-addr-search-input"
                />
                {addrLoading && <span className="stg-addr-spin" />}
                {addrResults.length > 0 && (
                  <ul className="stg-addr-dropdown">
                    {addrResults.map((r, i) => (
                      <li key={i} onMouseDown={() => pickAddress(r)}>
                        <MapPin width={14} height={14} />
                        <span>{r.display}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {/* lat/lng display */}
              {(data.company_lat || data.company_lng) && (
                <div className="stg-addr-coords">
                  <span>Lat: {Number(data.company_lat).toFixed(6)}</span>
                  <span>Lng: {Number(data.company_lng).toFixed(6)}</span>
                </div>
              )}
              {/* map */}
              <div className="stg-addr-map">
                <MapContainer
                  center={getCountryCenter(data.country, data.company_lat, data.company_lng)}
                  zoom={data.company_lat ? 15 : 11}
                  style={{ height: '100%', width: '100%', borderRadius: 10 }}
                  scrollWheelZoom={true}
                >
                  <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
                  <MapClickHandler onClick={handleMapClick} />
                  {mapCenter && <FlyToCenter center={mapCenter} />}
                  {data.company_lat && data.company_lng && (
                    <Marker position={[Number(data.company_lat), Number(data.company_lng)]} />
                  )}
                </MapContainer>
              </div>
            </div>
          </div>
          {/* ── Address detail fields ── */}
          <div className="stg-field">
            <label>{t('settings.general.building_name')}</label>
            <div className="stg-input-wrap"><Building width={15} height={15} className="stg-input-icon"/>
              <input value={data.building_name||''} onChange={e=>setTenant('building_name',e.target.value)} placeholder={t('settings.general.building_placeholder', 'Al Manara Tower')} />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.floor')}</label>
            <div className="stg-input-wrap"><StatsUpSquare width={15} height={15} className="stg-input-icon"/>
              <input value={data.floor||''} onChange={e=>setTenant('floor',e.target.value)} placeholder="12" />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.office_number')}</label>
            <div className="stg-input-wrap"><Home width={15} height={15} className="stg-input-icon"/>
              <input value={data.office_number||''} onChange={e=>setTenant('office_number',e.target.value)} placeholder="1205" />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.area')}</label>
            <div className="stg-input-wrap"><MapPin width={15} height={15} className="stg-input-icon"/>
              <input value={data.area||''} onChange={e=>setTenant('area',e.target.value)} placeholder={t('settings.general.area_placeholder', 'Business Bay')} />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.city')}</label>
            <input value={data.city||''} onChange={e=>setTenant('city',e.target.value)} placeholder={t('settings.general.city_placeholder', 'Dubai')} />
          </div>
          {(COUNTRY_REGIONS[country]?.length > 0) && (
          <div className="stg-field">
            <label>{regionLabelFor(country, t, i18n.language)}</label>
            <select value={data.emirate||''} onChange={e=>setTenant('emirate',e.target.value)}>
              <option value="">{t('settings.general.select_region', 'Select {{region}}', { region: regionLabelFor(country, t, i18n.language) })}</option>
              {/* A value saved before the country had a list (Nov 13 2026: more countries) stays shown until changed */}
              {data.emirate && !COUNTRY_REGIONS[country].includes(data.emirate) && <option value={data.emirate}>{data.emirate}</option>}
              {COUNTRY_REGIONS[country].map(e=><option key={e} value={e}>{regionDisplayName(e, i18n.language)}</option>)}
            </select>
          </div>
          )}
          <div className="stg-field">
            <label>{t('settings.general.vat_number')}</label>
            <div className="stg-input-wrap"><Wallet width={15} height={15} className="stg-input-icon"/>
              <input value={s.vat_number||''} onChange={e=>set('vat_number',e.target.value)} placeholder="100XXXXXXXXX003" />
            </div>
          </div>
        </div>
      </div>

      {/* ── Order numbers (Nov 16 2026): the company's own letters, saved on their own ── */}
      <OrderNumberSettings />

      {/* ── Logo Upload Section ── */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><Upload width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.general.company_logos')}</div>
            <div className="stg-section-sub">{t('settings.general.company_logos_sub')}</div>
          </div>
        </div>
        <div className="stg-grid">
          {/* Colored Logo */}
          <div className="stg-field stg-span">
            <label>{t('settings.general.logo_colored')}</label>
            <div className="stg-logo-upload-area">
              {data.logo_url ? (
                <div className="stg-logo-preview">
                  <div className="stg-logo-preview-img" style={{ background: '#f8fafc' }}>
                    <img src={data.logo_url} alt={t('settings.general.logo_colored_alt', 'Colored logo')} onError={e => { e.target.style.display='none'; }} />
                  </div>
                  <div className="stg-logo-preview-info">
                    <span className="stg-logo-filename">{t('settings.general.logo_uploaded')}</span>
                    <div className="stg-logo-actions">
                      <label className="stg-logo-change-btn">
                        {t('settings.general.change_logo')}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden
                          onChange={e => e.target.files[0] && handleLogoUpload(e.target.files[0], 'colored')} />
                      </label>
                      <button type="button" className="stg-logo-remove-btn" onClick={() => removeLogo('colored')}
                        title={t('settings.general.remove_logo', 'Remove logo')} aria-label={t('settings.general.remove_logo', 'Remove logo')}>
                        <Trash width={14} height={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="stg-logo-dropzone">
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden
                    onChange={e => e.target.files[0] && handleLogoUpload(e.target.files[0], 'colored')} />
                  {uploadingColored ? (
                    <div className="stg-logo-uploading"><div className="stg-spinner" /> {t('settings.general.uploading')}</div>
                  ) : (
                    <>
                      <Upload width={24} height={24} style={{ color: '#94a3b8' }} />
                      <span>{t('settings.general.upload_colored_hint')}</span>
                      <small>PNG, JPG, WEBP — {t('settings.general.max_2mb')}</small>
                    </>
                  )}
                </label>
              )}
            </div>
          </div>

          {/* White Logo */}
          <div className="stg-field stg-span">
            <label>{t('settings.general.logo_white')}</label>
            <div className="stg-logo-upload-area">
              {data.logo_url_white ? (
                <div className="stg-logo-preview">
                  <div className="stg-logo-preview-img" style={{ background: '#1e293b' }}>
                    <img src={data.logo_url_white} alt={t('settings.general.logo_white_alt', 'White logo')} onError={e => { e.target.style.display='none'; }} />
                  </div>
                  <div className="stg-logo-preview-info">
                    <span className="stg-logo-filename">{t('settings.general.logo_uploaded')}</span>
                    <div className="stg-logo-actions">
                      <label className="stg-logo-change-btn">
                        {t('settings.general.change_logo')}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden
                          onChange={e => e.target.files[0] && handleLogoUpload(e.target.files[0], 'white')} />
                      </label>
                      <button type="button" className="stg-logo-remove-btn" onClick={() => removeLogo('white')}
                        title={t('settings.general.remove_logo', 'Remove logo')} aria-label={t('settings.general.remove_logo', 'Remove logo')}>
                        <Trash width={14} height={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="stg-logo-dropzone">
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden
                    onChange={e => e.target.files[0] && handleLogoUpload(e.target.files[0], 'white')} />
                  {uploadingWhite ? (
                    <div className="stg-logo-uploading"><div className="stg-spinner" /> {t('settings.general.uploading')}</div>
                  ) : (
                    <>
                      <Upload width={24} height={24} style={{ color: '#94a3b8' }} />
                      <span>{t('settings.general.upload_white_hint')}</span>
                      <small>PNG, JPG, WEBP — {t('settings.general.max_2mb')}</small>
                    </>
                  )}
                </label>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon blue"><Globe width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.general.regional')}</div>
            <div className="stg-section-sub">{t('settings.general.regional_sub')}</div>
          </div>
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label>{t('settings.general.timezone')}</label>
            <select value={data.timezone||'Asia/Dubai'} onChange={e=>setTenant('timezone',e.target.value)}>
              {/* keep a saved zone the list doesn't have (old alias names), so it isn't shown as something else */}
              {(data.timezone && !TIMEZONE_OPTIONS.includes(data.timezone) ? [data.timezone, ...TIMEZONE_OPTIONS] : TIMEZONE_OPTIONS).map(tz=><option key={tz} value={tz}>{tz}</option>)}
            </select>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.currency')}</label>
            <select value={data.currency||'AED'} onChange={e=>setTenant('currency',e.target.value)}>
              {(data.currency && !CURRENCY_OPTIONS.includes(data.currency) ? [data.currency, ...CURRENCY_OPTIONS] : CURRENCY_OPTIONS).map(c=><option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="stg-field">
            <label>{t('settings.general.default_language')}</label>
            <select value={s.default_language||'en'} onChange={e=>set('default_language',e.target.value)}>
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </div>
        </div>
      </div>

    </form>
  );
}

// The two kinds of delivery promise (release 1.8f-d, D170)
const PROMISE_KINDS = ['same_day', 'next_day'];

/* ═══════════════════════════════════════════════════════════
   DELIVERY TAB
═══════════════════════════════════════════════════════════════ */
// Two sections of the menu (release 1.5e): part 'orders' (order limits, orders outside the zones, what drivers must
// provide) and part 'money' (driver pay, VAT, commission and invoice terms, under Cashflow rules)
function DeliveryTab({ data, setData, onSave, saving, part = 'orders' }) {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const s = data.settings || {};
  const currency = data.currency || 'AED';
  const set = (k, v) => setData(d => ({ ...d, settings: { ...d.settings, [k]: v } }));
  const { hasFeature, plan } = usePlanUsage();
  const canCustody = hasFeature('proof_of_custody');
  // The company promise (release 1.8f-d): { kind, by } or null; anything else reads as no promise (the server reads it so)
  const promise = s.delivery_promise && typeof s.delivery_promise === 'object' ? s.delivery_promise : null;
  const promiseKind = promise && PROMISE_KINDS.includes(promise.kind) ? promise.kind : '';
  const promiseBy = promiseKind && /^([01]\d|2[0-3]):[0-5]\d$/.test(promise.by || '') ? promise.by : '';
  const setPromiseKind = (k) => set('delivery_promise', PROMISE_KINDS.includes(k) ? { kind: k, by: promiseBy } : null);

  return (
    <form onSubmit={onSave} className="stg-content">
      {/* Cashflow rules has its own header and Save (CashflowRules) */}
      {part !== 'money' && (
      <div className="stg-save-bar" style={{ marginBottom: 16 }}>
        <button type="submit" className="stg-btn-primary" disabled={saving}>
          {saving ? <><span className="stg-spin"/>{t('settings.saving')}</> : <><CheckCircle width={16} height={16}/>{t('settings.save_changes')}</>}
        </button>
      </div>
      )}
      {part === 'orders' && (<>
      {/* ── Order limits: checked on every new order. The fields here used to include defaults
             nothing read (fee, region, delivery days) and example numbers as placeholders, so
             "5000" looked like a limit that was never applied. Blank now says "No limit". ── */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><DeliveryTruck width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.delivery.limits_title', 'Order limits')}</div>
            <div className="stg-section-sub">{t('settings.delivery.limits_sub', 'Orders above these are refused in the dashboard, the merchant portal and the API.')}</div>
          </div>
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label htmlFor="stg-max-cod">{t('settings.delivery.max_cod_drop', { currency, defaultValue: 'Max COD per stop ({{currency}})' })}</label>
            <div className="stg-input-wrap"><span className="stg-prefix">{currency}</span>
              <input id="stg-max-cod" type="number" min="0" step="0.01" value={s.max_cod_amount||''} onChange={e=>set('max_cod_amount',e.target.value)} placeholder={t('settings.no_limit', 'No limit')} style={{[isRTL?'paddingRight':'paddingLeft']:52}} />
            </div>
            <div className="stg-hint">{t('settings.delivery.max_cod_hint', 'The most cash a driver collects at one stop. Leave empty for no limit.')}</div>
          </div>
          <div className="stg-field">
            <label htmlFor="stg-max-weight">{t('settings.delivery.max_weight_pkg', 'Max weight per package (kg)')}</label>
            <div className="stg-input-wrap"><span className="stg-prefix">{t('settings.delivery.kg', 'kg')}</span>
              <input id="stg-max-weight" type="number" min="0" step="0.1" value={s.max_weight_kg||''} onChange={e=>set('max_weight_kg',e.target.value)} placeholder={t('settings.no_limit', 'No limit')} style={{[isRTL?'paddingRight':'paddingLeft']:38}} />
            </div>
            <div className="stg-hint">{t('settings.delivery.max_weight_hint', 'Leave empty for no limit.')}</div>
          </div>
        </div>
      </div>

      {/* ── Failed deliveries (release 1.8d-c, D136 to D139): tries before an order goes back to the merchant, and the days
             a failed order is kept. Each merchant can have their own on their profile; empty = 2 and 7. ── */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><DeliveryTruck width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.delivery.tries_title', 'Failed deliveries')}</div>
            <div className="stg-section-sub">{t('settings.delivery.tries_sub', 'When an order goes back to the merchant. A merchant can have their own numbers on their profile.')}</div>
          </div>
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label htmlFor="stg-max-tries">{t('settings.delivery.max_tries', 'Tries before it goes back')}</label>
            <input id="stg-max-tries" type="number" min="1" max="10" step="1" value={s.delivery_max_tries||''} onChange={e=>set('delivery_max_tries',e.target.value)} placeholder="2" />
            <div className="stg-hint">{t('settings.delivery.max_tries_hint', 'After this many failed deliveries the order goes back to the merchant. 1 to 10, empty means 2.')}</div>
          </div>
          <div className="stg-field">
            <label htmlFor="stg-hub-days">{t('settings.delivery.hub_days', 'Days kept after a failed try')}</label>
            <input id="stg-hub-days" type="number" min="1" max="60" step="1" value={s.delivery_hub_days||''} onChange={e=>set('delivery_hub_days',e.target.value)} placeholder="7" />
            <div className="stg-hint">{t('settings.delivery.hub_days_hint', 'A failed order not tried again within these days goes back to the merchant. 1 to 60, empty means 7.')}</div>
          </div>
        </div>
      </div>

      {/* ── Delivery promise and the on time aim (release 1.8f-d, D170 and D172): what the company promises merchants, the
             yardstick of each merchant's Performance tab unless they have their own on their profile. No default promise;
             the aim reads 95 when empty. The server checks both before saving anything (BAD_PROMISE, BAD_GOAL). ── */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><Clock width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('merchantPerformance.co_title', 'Delivery promise')}</div>
            <div className="stg-section-sub">{t('merchantPerformance.co_sub', 'What you promise merchants. Each merchant’s on time is measured against it, unless they have their own on their profile.')}</div>
          </div>
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label htmlFor="stg-promise-kind">{t('merchantPerformance.co_kind', 'Promise')}</label>
            <select id="stg-promise-kind" value={promiseKind} onChange={e=>setPromiseKind(e.target.value)}>
              <option value="">{t('merchantPerformance.co_none', 'No promise')}</option>
              <option value="same_day">{t('merchantPerformance.dlg_same_day', 'Same day')}</option>
              <option value="next_day">{t('merchantPerformance.dlg_next_day', 'Next day')}</option>
            </select>
          </div>
          <div className="stg-field">
            <label htmlFor="stg-promise-by">{t('merchantPerformance.co_time', 'If the order comes in by')}</label>
            <input id="stg-promise-by" type="time" dir="ltr" step="60" required={!!promiseKind} disabled={!promiseKind}
              value={promiseKind ? promiseBy : ''} onChange={e=>set('delivery_promise', { kind: promiseKind, by: String(e.target.value || '').slice(0, 5) })} />
            <div className="stg-hint">{t('merchantPerformance.co_time_hint', 'Orders that come in later are due a day later. Every day counts, weekends and holidays too.')}</div>
          </div>
          <div className="stg-field">
            <label htmlFor="stg-goal-on-time">{t('merchantPerformance.co_goal', 'On time aim (%)')}</label>
            <input id="stg-goal-on-time" type="number" inputMode="numeric" step="1" dir="ltr" value={s.goal_on_time ?? ''} onChange={e=>set('goal_on_time', e.target.value)} placeholder="95" />
            <div className="stg-hint">{t('merchantPerformance.co_goal_hint', 'Weeks under it show in amber on each merchant’s Performance tab. 50 to 100, empty means 95.')}</div>
          </div>
        </div>
      </div>
      </>)}

      {/* Cashflow rules, rebuilt (Nov 14 2026): its own header and Save, the same settings keys (components/settings/CashflowRules.jsx) */}
      {part === 'money' && <CashflowRules s={s} set={set} currency={currency} data={data} saving={saving} />}

      {part === 'orders' && (<>
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon purple"><ToggleOn width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.delivery.feature_toggles')}</div>
            <div className="stg-section-sub">{t('settings.delivery.feature_toggles_sub')}</div>
          </div>
        </div>
        <div className="stg-toggles">
          {[
            // Only switches something reads. COD, returns, express, SMS and tips switches were saved
            // and never checked (there is no SMS sending); customer emails moved to the Automation tab.
            // Orders outside every zone were accepted silently and priced by the fallback rule
            { key:'block_out_of_zone_orders', label:t('settings.delivery.block_out_of_zone', 'Don’t accept orders outside our zones'),
              desc:t('settings.delivery.block_out_of_zone_desc', 'Merchant portal and API orders with a drop-off outside your zones are refused. In the dashboard you’re asked to confirm first.') },
          ].map(({ key, label, desc, defaultOn }) => (
            <div key={key} className="stg-toggle-row">
              <div>
                <div className="stg-toggle-label">{label}</div>
                <div className="stg-toggle-desc">{desc}</div>
              </div>
              <Toggle on={defaultOn ? s[key] !== false && s[key] !== 'false' : !!s[key]} onChange={v => set(key, v)} label={label} />
            </div>
          ))}
        </div>
      </div>

      <div className="stg-section" style={{ position: 'relative' }}>
        <div className="stg-section-head">
          <div className="stg-section-icon teal"><Camera width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.delivery.driver_app_requirements', 'Driver App Requirements')}</div>
            <div className="stg-section-sub">{t('settings.delivery.driver_app_requirements_sub', 'Configure what drivers must provide when completing deliveries')}</div>
          </div>
        </div>
        {!canCustody && (
          <div style={{ position:'absolute', inset:0, zIndex:5, background:'rgba(255,255,255,0.7)', backdropFilter:'blur(2px)', borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:6 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <span style={{ fontWeight:600, color:'#7c3aed', fontSize:14 }}>{t('settings.delivery.plan_required', 'Growth plan required')}</span>
            <span style={{ fontSize:12, color:'#64748b', textAlign:'center', padding:'0 16px' }}>{t('settings.delivery.plan_required_desc', 'Proof-of-delivery rules need the Growth plan or higher.')}</span>
          </div>
        )}
        <div className="stg-toggles">
          {[
            { key:'require_photo_proof',  label:t('settings.delivery.require_photo_proof', 'Require Photo Proof'),    desc:t('settings.delivery.require_photo_proof_desc', 'Drivers must take at least one photo before confirming delivery') },
            { key:'require_signature',    label:t('settings.delivery.require_signature', 'Require Signature'),       desc:t('settings.delivery.require_signature_desc', 'Drivers must capture recipient signature before confirming delivery') },
            /* "Require barcode scan" is hidden until the driver app enforces it (phase 13, build choice P3):
               today nothing reads it, so switching it on promised a check that never happened. */
          ].map(({ key, label, desc }) => (
            <div key={key} className="stg-toggle-row">
              <div>
                <div className="stg-toggle-label">{label}</div>
                <div className="stg-toggle-desc">{desc}</div>
              </div>
              <Toggle on={!!s[key]} onChange={v => set(key, v)} label={label} />
            </div>
          ))}
        </div>
      </div>
      </>)}

    </form>
  );
}

/* ═══════════════════════════════════════════════════════════
   AUTOMATION TAB: what runs by itself (lib/automation.js, lib/auto-assign.js on the server).
   Saved on its own: PUT /settings/automation checks every limit.
═══════════════════════════════════════════════════════════════ */
const AUTOMATION_NUMBERS = ['max_orders_per_driver', 'min_driver_rating', 'max_assign_distance_km',
  'order_accept_timeout_minutes', 'driver_stale_timeout_minutes', 'late_alert_assigned_hours', 'late_alert_transit_hours'];

function AutomationTab({ toast, onOpenTab }) {
  const { t } = useTranslation();
  const [cfg, setCfg] = useState(null);
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null); // { field, message }

  useEffect(() => {
    api.get('/settings/automation')
      .then(res => {
        if (res.success) { setCfg(res.data); setSaved(res.data); }
        else toast('error', res.message || t('settings.load_failed', 'Couldn’t load settings. Please refresh the page.'));
      })
      .catch(() => toast('error', t('settings.load_failed', 'Couldn’t load settings. Please refresh the page.')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cfg) return <div className="stg-content"><div className="stg-loader" style={{ minHeight: 200 }}>{t('settings.loading')}</div></div>;

  const limits = cfg.limits || {};
  const set = (k, v) => {
    setCfg(c => ({ ...c, [k]: v }));
    setError(e => (e?.field === k ? null : e));
  };
  const rangeMessage = (r) => t('settings.automation.range', { min: r.min, max: r.max, defaultValue: 'Enter a number from {{min}} to {{max}}.' });

  const handleSave = async (e) => {
    e.preventDefault();
    // Only what changed, and every number checked here first (the server checks again)
    const body = {};
    for (const [k, v] of Object.entries(cfg)) {
      if (k === 'limits' || JSON.stringify(v) === JSON.stringify(saved[k])) continue;
      if (AUTOMATION_NUMBERS.includes(k)) {
        const r = limits[k] || {};
        const n = Number(v);
        const whole = k !== 'min_driver_rating' && k !== 'max_assign_distance_km';
        if (v === '' || !Number.isFinite(n) || n < r.min || n > r.max || (whole && !Number.isInteger(n))) {
          setError({ field: k, message: rangeMessage(r) });
          document.getElementById(`auto-${k}`)?.focus();
          return;
        }
        if (n === Number(saved[k])) continue;
        body[k] = n;
      } else body[k] = v;
    }
    if (!Object.keys(body).length) { toast('success', t('settings.save_success')); return; }
    setSaving(true);
    try {
      const res = await api.put('/settings/automation', body);
      if (res.success) {
        setCfg(res.data); setSaved(res.data); setError(null);
        toast('success', t('settings.save_success'));
      } else {
        if (res.field && limits[res.field]) setError({ field: res.field, message: rangeMessage(limits[res.field]) });
        toast('error', res.message || t('settings.save_failed'));
      }
    } catch {
      toast('error', t('settings.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  const toggleRow = (k, label, desc) => (
    <div className="stg-toggle-row">
      <div>
        <div className="stg-toggle-label">{label}</div>
        <div className="stg-toggle-desc">{desc}</div>
      </div>
      <Toggle on={!!cfg[k]} onChange={v => set(k, v)} label={label} />
    </div>
  );
  const numberField = (k, label, hint, step = 1) => {
    const r = limits[k] || {};
    const bad = error?.field === k;
    return (
      <div className="stg-field">
        <label htmlFor={`auto-${k}`}>{label}</label>
        <input id={`auto-${k}`} type="number" inputMode={step < 1 ? 'decimal' : 'numeric'} min={r.min} max={r.max} step={step}
          value={cfg[k] ?? ''} onChange={e => set(k, e.target.value)}
          aria-invalid={bad || undefined} aria-describedby={`auto-${k}-hint`} className={bad ? 'stg-auto-bad' : undefined} />
        <span id={`auto-${k}-hint`} className={'stg-field-hint' + (bad ? ' stg-auto-error' : '')}>{bad ? error.message : hint}</span>
      </div>
    );
  };

  return (
    <form onSubmit={handleSave} className="stg-content" noValidate>
      <div className="stg-save-bar" style={{ marginBottom: 16 }}>
        <button type="submit" className="stg-btn-primary" disabled={saving}>
          {saving ? <><span className="stg-spin"/>{t('settings.saving')}</> : <><CheckCircle width={16} height={16}/>{t('settings.save_changes')}</>}
        </button>
      </div>

      {/* Drivers for new orders, and orders nobody accepts */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon blue"><DeliveryTruck width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.automation.assign_title', 'Assigning drivers')}</div>
            <div className="stg-section-sub">{t('settings.automation.assign_sub', 'Who gets new orders, and what happens when a driver doesn’t answer.')}</div>
          </div>
        </div>
        <div className="stg-toggles">
          {toggleRow('auto_assign_enabled',
            t('settings.automation.auto_assign', 'Assign new orders automatically'),
            t('settings.automation.auto_assign_desc', 'Every minute, new orders go to the nearest free driver who fits the rules below, just like pressing Auto Assign All in Dispatch. Orders scheduled for later get a driver an hour before. A driver never gets back an order they already had. Off: your team assigns orders.'))}
        </div>
        <div className="stg-auto-subhead">
          <span>{t('settings.automation.rules_title', 'Rules for choosing a driver')}</span>
          <small>{t('settings.automation.rules_hint', 'The Auto Assign buttons in Dispatch use these rules too.')}</small>
        </div>
        <div className="stg-grid">
          {numberField('max_orders_per_driver', t('settings.automation.max_orders', 'Most open orders per driver'), t('settings.automation.max_orders_hint', 'A driver with this many open orders gets no more.'))}
          {numberField('min_driver_rating', t('settings.automation.min_rating', 'Lowest driver rating'), t('settings.automation.min_rating_hint', '0 means any rating.'), 0.1)}
          {numberField('max_assign_distance_km', t('settings.automation.max_distance', 'Farthest distance to the pickup (km)'), t('settings.automation.max_distance_hint', '0 means any distance.'), 0.5)}
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label htmlFor="auto-zone_assign_mode">{t('settings.automation.zone_mode', 'Zones')}</label>
            <select id="auto-zone_assign_mode" value={cfg.zone_assign_mode || 'off'} onChange={e => set('zone_assign_mode', e.target.value)}
              aria-describedby="auto-zone_assign_mode-hint">
              <option value="off">{t('settings.automation.zone_off', 'Off')}</option>
              <option value="prefer">{t('settings.automation.zone_prefer', 'Prefer the order’s zone')}</option>
              <option value="strict">{t('settings.automation.zone_strict', 'Only the order’s zone')}</option>
            </select>
            <span id="auto-zone_assign_mode-hint" className="stg-field-hint">
              {cfg.zone_assign_mode === 'prefer'
                ? t('settings.automation.zone_prefer_hint', 'Drivers in the order’s zone and drivers with no zone go first, and the nearest of them gets it. Then anyone. Busy drivers can get more orders, up to the limit above.')
                : cfg.zone_assign_mode === 'strict'
                  ? t('settings.automation.zone_strict_hint', 'Only drivers in the order’s zone or with no zone can get it, and the nearest of them does. If none is free, the order waits in Dispatch. Busy drivers can get more orders, up to the limit above. Your team can still assign anyone by hand.')
                  : t('settings.automation.zone_off_hint', 'Zones don’t affect who gets an order.')}
              {cfg.zone_assign_mode !== 'off' && saved.zone_assign_mode === 'off' && ` ${t('settings.automation.zone_check', 'Check your drivers’ zones on the Drivers page before you save.')}`}
            </span>
          </div>
        </div>
        <div className="stg-toggles">
          {toggleRow('enforce_vehicle_capacity',
            t('settings.automation.vehicle', 'Match the vehicle to the parcel weight'),
            t('settings.automation.vehicle_desc', 'Over 20 kg needs a car, over 50 kg a van, over 200 kg a truck.'))}
          {toggleRow('auto_unassign_enabled',
            t('settings.automation.unassign', 'Take back orders a driver doesn’t accept'),
            t('settings.automation.unassign_desc', 'If a driver hasn’t accepted in time, the order goes back to Unassigned and your team gets a notification. With automatic assignment on, it then goes to another driver.'))}
        </div>
        {cfg.auto_unassign_enabled && (
          <div className="stg-grid stg-auto-fields">
            {numberField('order_accept_timeout_minutes', t('settings.automation.unassign_minutes', 'Minutes to accept'),
              t('settings.automation.between', { min: limits.order_accept_timeout_minutes?.min, max: limits.order_accept_timeout_minutes?.max, defaultValue: 'From {{min}} to {{max}}.' }))}
          </div>
        )}
      </div>

      {/* Drivers whose app stopped sending a location */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon teal"><User width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.automation.drivers_title', 'Drivers')}</div>
            <div className="stg-section-sub">{t('settings.automation.drivers_sub', 'Keep the driver list true to who is really working.')}</div>
          </div>
        </div>
        <div className="stg-toggles">
          {toggleRow('driver_offline_enabled',
            t('settings.automation.offline', 'Set drivers offline when their app goes quiet'),
            t('settings.automation.offline_desc', 'A driver whose app sends no location for this long is set to Offline, so no new orders go to them.'))}
        </div>
        {cfg.driver_offline_enabled && (
          <div className="stg-grid stg-auto-fields">
            {numberField('driver_stale_timeout_minutes', t('settings.automation.offline_minutes', 'Minutes without a location'),
              t('settings.automation.between', { min: limits.driver_stale_timeout_minutes?.min, max: limits.driver_stale_timeout_minutes?.max, defaultValue: 'From {{min}} to {{max}}.' }))}
          </div>
        )}
      </div>

      {/* Late orders */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><Bell width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.automation.alerts_title', 'Alerts')}</div>
            <div className="stg-section-sub">{t('settings.automation.alerts_sub', 'Hear about late orders before the customer calls.')}</div>
          </div>
        </div>
        <div className="stg-toggles">
          {toggleRow('late_alerts_enabled',
            t('settings.automation.alerts', 'Late order alerts'),
            t('settings.automation.alerts_desc', 'Your team and the driver get an alert when an order passes its scheduled time or waits too long at one step.'))}
        </div>
        {cfg.late_alerts_enabled && (
          <div className="stg-grid stg-auto-fields">
            {numberField('late_alert_assigned_hours', t('settings.automation.alert_assigned', 'Hours assigned without a pickup'),
              t('settings.automation.between', { min: limits.late_alert_assigned_hours?.min, max: limits.late_alert_assigned_hours?.max, defaultValue: 'From {{min}} to {{max}}.' }))}
            {numberField('late_alert_transit_hours', t('settings.automation.alert_transit', 'Hours picked up without a delivery'),
              t('settings.automation.between', { min: limits.late_alert_transit_hours?.min, max: limits.late_alert_transit_hours?.max, defaultValue: 'From {{min}} to {{max}}.' }))}
          </div>
        )}
      </div>

      {/* Updates customers get by themselves (moved here from Delivery) */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon purple"><Mail width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.automation.messages_title', 'Customer updates')}</div>
            <div className="stg-section-sub">{t('settings.automation.messages_sub', 'Messages that go out without anyone pressing send.')}</div>
          </div>
        </div>
        <div className="stg-toggles">
          {toggleRow('email_tracking_enabled',
            t('settings.delivery.email_customers', 'Email customers about their delivery'),
            t('settings.delivery.email_customers_desc', 'Recipients with an email address get an update as their order moves, with the tracking link.'))}
          <div className="stg-toggle-row">
            <div>
              <div className="stg-toggle-label">{t('settings.automation.whatsapp', 'WhatsApp updates')}</div>
              <div className="stg-toggle-desc">{t('settings.automation.whatsapp_desc', 'Set up in the WhatsApp tab, with your own business number.')}</div>
            </div>
            <button type="button" className="stg-btn-ghost" onClick={() => onOpenTab('whatsapp')}>{t('settings.automation.open_whatsapp', 'Open WhatsApp')}</button>
          </div>
          <div className="stg-toggle-row">
            <div>
              <div className="stg-toggle-label">{t('settings.automation.reports', 'Scheduled reports')}</div>
              <div className="stg-toggle-desc">{t('settings.automation.reports_desc', 'Report emails on a schedule are set in Reports, under Email Schedules.')}</div>
            </div>
            <a className="stg-btn-ghost" href="/reports">{t('settings.automation.open_reports', 'Open Reports')}</a>
          </div>
        </div>
      </div>
    </form>
  );
}

/* ═══════════════════════════════════════════════════════════
   NOTIFICATIONS TAB
═══════════════════════════════════════════════════════════════ */
function NotificationsTab({ data, setData, onSave, saving }) {
  const { t } = useTranslation();
  const s = data.settings || {};
  const set = (k, v) => setData(d => ({ ...d, settings: { ...d.settings, [k]: v } }));

  // Order emails go out from Traseallo's mail server under the company's name and logo
  // (lib/email.js); the company's own SMTP and SMS provider fields were never used, so
  // only the two settings that work are shown. WhatsApp has its own tab.
  return (
      <form onSubmit={onSave} className="stg-content">
        <div className="stg-save-bar" style={{ marginBottom: 16 }}>
          <button type="submit" className="stg-btn-primary" disabled={saving}>
            {saving ? <><span className="stg-spin"/>{t('settings.saving')}</> : <><CheckCircle width={16} height={16}/>{t('settings.save_changes')}</>}
          </button>
        </div>
        <div className="stg-section">
          <div className="stg-section-head">
            <div className="stg-section-icon blue"><Mail width={18} height={18}/></div>
            <div>
              <div className="stg-section-title">{t('settings.notifications.order_emails', 'Order emails')}</div>
              <div className="stg-section-sub">{t('settings.notifications.order_emails_sub', 'Customers get order emails from our mail server with your company name and logo. You don’t need any email server (SMTP) settings.')}</div>
            </div>
          </div>
          <div className="stg-grid">
            <div className="stg-field">
              <label htmlFor="ntf-from-name">{t('settings.notifications.sender_name', 'Sender name')}</label>
              <input id="ntf-from-name" value={s.email_from_name||''} onChange={e=>set('email_from_name',e.target.value)} placeholder={data.name || ''} maxLength={80} />
              <span className="stg-field-hint">{t('settings.notifications.sender_name_hint', 'Shown as who the email is from. Leave empty to use your company name.')}</span>
            </div>
            <div className="stg-field">
              <label htmlFor="ntf-reply-to">{t('settings.notifications.replies_to', 'Replies go to')}</label>
              <div className="stg-input-wrap"><Mail width={15} height={15} className="stg-input-icon"/>
                <input id="ntf-reply-to" type="email" value={s.email_reply_to||''} onChange={e=>set('email_reply_to',e.target.value)} placeholder={data.email || 'support@company.com'} />
              </div>
              <span className="stg-field-hint">{t('settings.notifications.replies_to_hint', 'When a customer replies to an order email, it goes here. Leave empty to use your company email.')}</span>
            </div>
          </div>
        </div>
        {/* What anyone holding a tracking link sees (routes/tracking.js GET /:token) */}
        <div className="stg-section">
          <div className="stg-section-head">
            <div className="stg-section-icon blue"><Bell width={18} height={18}/></div>
            <div>
              <div className="stg-section-title">{t('settings.notifications.tracking_page', 'Public tracking page')}</div>
              <div className="stg-section-sub">{t('settings.notifications.tracking_page_sub', 'Customers see the status, the driver’s first name and vehicle, the delivery area and your company phone. The full address stays private.')}</div>
            </div>
          </div>
          <div className="stg-toggles">
            <div className="stg-toggle-row">
              <div>
                <div className="stg-toggle-label">{t('settings.notifications.show_driver_phone', 'Show the driver’s mobile and plate')}</div>
                <div className="stg-toggle-desc">{t('settings.notifications.show_driver_phone_desc', 'Off: customers call your company number. On: they also see the driver’s own mobile number and plate.')}</div>
              </div>
              <Toggle on={!!s.tracking_show_driver_phone} onChange={v => set('tracking_show_driver_phone', v)} label={t('settings.notifications.show_driver_phone', 'Show the driver’s mobile and plate')} />
            </div>
          </div>
        </div>
      </form>
  );
}

/* ═══════════════════════════════════════════════════════════
   SHIPPING LABELS TAB (Module B)
═══════════════════════════════════════════════════════════════ */
function ShippingLabelsTab({ data, setData, onSave, saving, toast }) {
  const { t } = useTranslation();
  const s = data.settings || {};
  const lt = (s.label_template && typeof s.label_template === 'object') ? s.label_template : {};

  const setLT = (k, v) => {
    setData(d => ({
      ...d,
      settings: {
        ...d.settings,
        label_template: { ...(d.settings?.label_template || {}), [k]: v },
      },
    }));
  };

  const LABEL_SIZES = [
    { value: 'A6',  label: 'A6 (4.13 × 5.83 in)' },
    { value: 'A5',  label: 'A5 (5.83 × 8.27 in)' },
    { value: '4x6', label: '4 × 6 in' },
  ];

  const LOGO_POSITIONS = [
    { value: 'left',   label: t('settings.labels.pos_left', 'Left') },
    { value: 'center', label: t('settings.labels.pos_center', 'Center') },
    { value: 'right',  label: t('settings.labels.pos_right', 'Right') },
  ];

  const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

  const previewLabel = () => {
    const token = localStorage.getItem('crm_token');
    // Use a recent order or a dummy preview - try fetching from API
    const previewFailed = () => toast?.('error', t('settings.labels.preview_failed', 'Couldn’t generate the label preview. Please try again.'));
    fetch(`${API_BASE_URL}/orders?limit=1`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(res => {
        if (!(res.success && res.data?.length)) {
          toast?.('warning', t('settings.labels.preview_needs_order', 'Create at least one order to preview a shipping label.'));
          return null;
        }
        const orderId = res.data[0].id;
        return fetch(`${API_BASE_URL}/orders/${orderId}/label`, { headers: { Authorization: `Bearer ${token}` } })
          .then(r => { if (!r.ok) throw new Error('Label preview failed'); return r.blob(); })
          .then(blob => {
            const url = URL.createObjectURL(blob);
            window.open(url, '_blank');
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          });
      })
      .catch(e => { console.error('Preview error:', e); previewFailed(); });
  };

  return (
    <form onSubmit={onSave} className="stg-content">
      <div className="stg-save-bar" style={{ marginBottom: 16 }}>
        <button type="submit" className="stg-btn-primary" disabled={saving}>
          {saving ? <><span className="stg-spin"/>{t('settings.saving')}</> : <><CheckCircle width={16} height={16}/>{t('settings.save_changes')}</>}
        </button>
      </div>

      {/* ── Label Size & Layout ── */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon orange"><Printer width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.labels.layout_title', 'Label Layout')}</div>
            <div className="stg-section-sub">{t('settings.labels.layout_sub', 'Configure the size and appearance of shipping labels')}</div>
          </div>
        </div>
        <div className="stg-grid">
          <div className="stg-field">
            <label>{t('settings.labels.label_size', 'Label Size')}</label>
            <select value={lt.label_size || 'A6'} onChange={e => setLT('label_size', e.target.value)}>
              {LABEL_SIZES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div className="stg-field">
            <label>{t('settings.labels.logo_position', 'Logo Position')}</label>
            <select value={lt.logo_position || 'left'} onChange={e => setLT('logo_position', e.target.value)}>
              {LOGO_POSITIONS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <div className="stg-field">
            <label>{t('settings.labels.accent_color', 'Accent Color')}</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="color" value={lt.accent_color || '#f97316'} onChange={e => setLT('accent_color', e.target.value)}
                style={{ width: 40, height: 32, border: '1px solid #e2e8f0', borderRadius: 6, padding: 2, cursor: 'pointer' }} />
              <input type="text" value={lt.accent_color || '#f97316'} onChange={e => setLT('accent_color', e.target.value)}
                style={{ width: 90, fontFamily: 'monospace', fontSize: 13 }} placeholder="#f97316" />
            </div>
          </div>
          <div className="stg-field">
            <label>{t('settings.labels.cod_badge_color', 'COD Badge Color')}</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="color" value={lt.cod_badge_color || '#dc2626'} onChange={e => setLT('cod_badge_color', e.target.value)}
                style={{ width: 40, height: 32, border: '1px solid #e2e8f0', borderRadius: 6, padding: 2, cursor: 'pointer' }} />
              <input type="text" value={lt.cod_badge_color || '#dc2626'} onChange={e => setLT('cod_badge_color', e.target.value)}
                style={{ width: 90, fontFamily: 'monospace', fontSize: 13 }} placeholder="#dc2626" />
            </div>
          </div>
        </div>
      </div>

      {/* ── Visibility Toggles ── */}
      <div className="stg-section">
        <div className="stg-section-head">
          <div className="stg-section-icon blue"><Eye width={18} height={18}/></div>
          <div>
            <div className="stg-section-title">{t('settings.labels.visibility_title', 'Label Content')}</div>
            <div className="stg-section-sub">{t('settings.labels.visibility_sub', 'Choose which elements appear on the shipping label')}</div>
          </div>
        </div>
        <div className="stg-toggles">
          {[
            { key: 'show_logo',         label: t('settings.labels.show_logo', 'Company Logo'),        desc: t('settings.labels.show_logo_desc', 'Display your company logo on the label header') },
            { key: 'show_barcode',       label: t('settings.labels.show_barcode', 'Barcode'),           desc: t('settings.labels.show_barcode_desc', 'CODE128 barcode for scanner compatibility') },
            { key: 'show_qr',           label: t('settings.labels.show_qr', 'QR Code'),              desc: t('settings.labels.show_qr_desc', 'QR code linking to order tracking page') },
            { key: 'show_sender',       label: t('settings.labels.show_sender', 'Sender Info'),       desc: t('settings.labels.show_sender_desc', 'Show sender name, phone, and address') },
            { key: 'show_recipient',    label: t('settings.labels.show_recipient', 'Recipient Info'),  desc: t('settings.labels.show_recipient_desc', 'Show recipient name, phone, and address') },
            { key: 'show_order_info',   label: t('settings.labels.show_order_info', 'Order Details'),  desc: t('settings.labels.show_order_info_desc', 'Display weight, dimensions, and piece count') },
            { key: 'show_cod_badge',    label: t('settings.labels.show_cod_badge', 'COD Badge'),       desc: t('settings.labels.show_cod_badge_desc', 'Show cash-on-delivery amount badge') },
            { key: 'show_instructions', label: t('settings.labels.show_instructions', 'Special Instructions'), desc: t('settings.labels.show_instructions_desc', 'Show special handling instructions box') },
            { key: 'show_awb',          label: t('settings.labels.show_awb', 'AWB Number'),           desc: t('settings.labels.show_awb_desc', 'Display Air Waybill number in footer') },
          ].map(({ key, label, desc }) => (
            <div key={key} className="stg-toggle-row">
              <div>
                <div className="stg-toggle-label">{label}</div>
                <div className="stg-toggle-desc">{desc}</div>
              </div>
              <Toggle on={lt[key] !== false} onChange={v => setLT(key, v)} label={label} />
            </div>
          ))}
        </div>
      </div>

      {/* ── Preview ── */}
      <div className="stg-section" style={{ textAlign: 'center', padding: '20px 0' }}>
        <button type="button" className="module-btn module-btn-outline" onClick={previewLabel}
          style={{ color: '#c2410c', borderColor: '#fdba74', gap: 6 }}>
          <Eye width={16} height={16} /> {t('settings.labels.preview', 'Preview Label')}
        </button>
      </div>

    </form>
  );
}

/* ═══════════════════════════════════════════════════════════
   CATEGORIES TAB
═══════════════════════════════════════════════════════════════ */
function CategoriesTab({ toast }) {
  const { t } = useTranslation();
  const { confirm, confirmDialog } = useConfirm();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading]       = useState(true);
  const [showModal, setShowModal]   = useState(false);
  const [editing, setEditing]       = useState(null);
  const [saving, setSaving]         = useState(false);
  const emptyForm = { name:'', name_ar:'', color:'#f97316', icon:'package', description:'' };
  const [form, setForm]             = useState(emptyForm);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await api.get('/settings/categories');
    if (res.success) setCategories(res.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const openAdd  = () => { setEditing(null); setForm(emptyForm); setShowModal(true); };
  const openEdit = c  => { setEditing(c); setForm({ name:c.name, name_ar:c.name_ar||'', color:c.color||'#f97316', icon:c.icon||'package', description:c.description||'' }); setShowModal(true); };

  const handleSave = async e => {
    e.preventDefault(); setSaving(true);
    try {
      const res = editing
        ? await api.put('/settings/categories/'+editing.id, form)
        : await api.post('/settings/categories', form);
      if (res.success) {
        toast('success', editing ? t('settings.categories.updated') : t('settings.categories.created'));
        setShowModal(false); load();
      } else {
        toast('error', res.message || t('settings.categories.save_failed'));
      }
    } catch {
      toast('error', t('settings.categories.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async cat => {
    const ok = await confirm({
      title: t('settings.categories.delete_title', 'Delete category?'),
      message: t('settings.categories.delete_confirm', { name: cat.name }),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete('/settings/categories/'+cat.id);
      if (res.success) { toast('success', t('settings.categories.deleted')); load(); }
      else toast('error', res.message || t('settings.categories.delete_failed'));
    } catch {
      toast('error', t('settings.categories.delete_failed'));
    }
  };

  const handleToggle = async cat => {
    const nextActive = !cat.is_active;
    try {
      const res = await api.put('/settings/categories/'+cat.id, { ...cat, is_active: nextActive });
      if (res.success) {
        toast('success', nextActive
          ? t('settings.categories.activated', '{{name}} activated', { name: cat.name })
          : t('settings.categories.deactivated', '{{name}} deactivated', { name: cat.name }));
      } else {
        toast('error', res.message || t('settings.categories.toggle_failed', 'Couldn’t update the category status.'));
      }
    } catch {
      toast('error', t('settings.categories.toggle_failed', 'Couldn’t update the category status.'));
    }
    load();
  };

  if (loading) return <div className="stg-loader">{t('settings.categories.loading')}</div>;

  return (
    <div className="stg-content">
      {confirmDialog}
      <div className="stg-section">
        <div className="stg-section-head" style={{justifyContent:'space-between'}}>
          <div style={{display:'flex',alignItems:'center',gap:12}}>
            <div className="stg-section-icon purple"><Tag width={18} height={18}/></div>
            <div>
              <div className="stg-section-title">{t('settings.categories.title')}</div>
              <div className="stg-section-sub">{t('settings.categories.count', { count: categories.length })}</div>
            </div>
          </div>
          <button className="stg-btn-primary" type="button" onClick={openAdd}>
            <Plus width={15} height={15}/> {t('settings.categories.add')}
          </button>
        </div>

        <div className="stg-cat-grid">
          {categories.map(cat => (
            <div key={cat.id} className={'stg-cat-card'+(cat.is_active?'':' stg-cat-inactive')}>
              <div className="stg-cat-swatch" style={{background:cat.color+'18',border:'2px solid '+cat.color+'40'}}>
                <div className="stg-cat-dot" style={{background:cat.color}}/>
              </div>
              <div className="stg-cat-info">
                <div className="stg-cat-name">{cat.name}</div>
                {cat.name_ar && <div className="stg-cat-ar" dir="rtl">{cat.name_ar}</div>}
                {cat.description && <div className="stg-cat-desc">{cat.description}</div>}
              </div>
              <div className="stg-cat-actions">
                <Toggle on={!!cat.is_active} onChange={() => handleToggle(cat)} label={t('settings.categories.active_toggle', '{{name}} active', { name: cat.name })} />
                <button type="button" className="stg-icon-btn blue" onClick={() => openEdit(cat)}
                  title={t('common.edit')} aria-label={`${t('common.edit')}: ${cat.name}`}><EditPencil width={14} height={14} aria-hidden="true"/></button>
                <button type="button" className="stg-icon-btn red"  onClick={() => handleDelete(cat)}
                  title={t('common.delete')} aria-label={`${t('common.delete')}: ${cat.name}`}><Trash width={14} height={14} aria-hidden="true"/></button>
              </div>
            </div>
          ))}
          {categories.length === 0 && (
            <div className="stg-empty"><Tag width={36} height={36}/><p>{t('settings.categories.empty')}</p></div>
          )}
        </div>
      </div>

      {showModal && (
        <div className="stg-overlay" onClick={e=>e.target===e.currentTarget&&setShowModal(false)}>
          <div className="stg-modal">
            <div className="stg-modal-head">
              <span>{editing ? t('settings.categories.edit_title') : t('settings.categories.new_title')}</span>
              <button type="button" onClick={()=>setShowModal(false)} className="stg-modal-close"
                title={t('common.close')} aria-label={t('common.close')}><Xmark width={18} height={18} aria-hidden="true"/></button>
            </div>
            <form onSubmit={handleSave} className="stg-modal-body">
              <div className="stg-grid">
                <div className="stg-field">
                  <label>{t('settings.categories.name_en')}</label>
                  <input required value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder={t('settings.categories.name_en_placeholder', 'e.g. Electronics')} />
                </div>
                <div className="stg-field">
                  <label>{t('settings.categories.name_ar')}</label>
                  <input dir="rtl" value={form.name_ar} onChange={e=>setForm(f=>({...f,name_ar:e.target.value}))} placeholder="إلكترونيات" />
                </div>
                <div className="stg-field stg-span">
                  <label>{t('settings.categories.description')}</label>
                  <input value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))} placeholder={t('settings.categories.description_placeholder', 'Short description (optional)')} />
                </div>
                <div className="stg-field stg-span">
                  <label>{t('settings.categories.color')}</label>
                  <div className="stg-color-picker">
                    {CATEGORY_COLORS.map(c => (
                      <button key={c} type="button"
                        className={'stg-color-swatch'+(form.color===c?' selected':'')}
                        style={{background:c, outline: form.color===c?'3px solid '+c:undefined, outlineOffset:2}}
                        aria-label={t('settings.categories.color_option', 'Color {{color}}', { color: c })}
                        aria-pressed={form.color===c}
                        title={c}
                        onClick={() => setForm(f=>({...f,color:c}))} />
                    ))}
                    <input type="color" value={form.color} onChange={e=>setForm(f=>({...f,color:e.target.value}))} className="stg-color-custom"
                      title={t('settings.categories.custom_color', 'Custom color')} aria-label={t('settings.categories.custom_color', 'Custom color')} />
                  </div>
                  <div style={{display:'flex',alignItems:'center',gap:8,marginTop:10}}>
                    <div style={{width:32,height:32,borderRadius:8,background:form.color+'22',border:'2px solid '+form.color,display:'flex',alignItems:'center',justifyContent:'center'}}>
                      <div style={{width:14,height:14,borderRadius:'50%',background:form.color}}/>
                    </div>
                    <span style={{fontSize:12,fontFamily:'monospace',color:'#475569',fontWeight:600}}>{form.color}</span>
                  </div>
                </div>
              </div>
              <div className="stg-modal-footer">
                <button type="button" className="stg-btn-ghost" onClick={()=>setShowModal(false)}>{t('settings.categories.cancel')}</button>
                <button type="submit" className="stg-btn-primary" disabled={saving}>
                  {saving ? <><span className="stg-spin"/>{t('settings.categories.saving')}</> : (editing ? t('settings.categories.update') : t('settings.categories.create'))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   ROLES & PERMISSIONS TAB
═══════════════════════════════════════════════════════════════ */

function RolesTab({ toast }) {
  const { t, i18n } = useTranslation();
  // Arabic role names only make sense for an Arabic UI (Urdu is RTL but not Arabic).
  const showArabicNames = i18n.language?.split('-')[0] === 'ar';
  const { confirm, confirmDialog } = useConfirm();
  const [roles, setRoles]         = useState([]);
  const [loading, setLoading]     = useState(true);
  const [editRole, setEditRole]   = useState(null);   // null = list view, object = editing
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving]       = useState(false);

  const emptyForm = { name: '', name_ar: '', slug: '', description: '', modules: [] };
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async () => {
    setLoading(true);
    const rolesRes = await api.get('/settings/roles');
    if (rolesRes.success) setRoles(rolesRes.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // A role's pages are the sidebar items now (Team T3): Dispatch, Drivers, Merchants, Cashflow, Reports
  const areaNames = (mods) => listText(AREAS.filter(a => hasArea(Array.isArray(mods) ? mods : [], a)).map(a => routeLabel(t, a.path)), i18n.language);

  const startEdit = (role) => {
    setForm({
      name: role.name,
      name_ar: role.name_ar || '',
      slug: role.slug,
      description: role.description || '',
      modules: Array.isArray(role.modules) ? [...role.modules] : [],
    });
    setEditRole(role);
    setShowCreate(false);
  };

  const startCreate = () => {
    setForm(emptyForm);
    setEditRole(null);
    setShowCreate(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editRole) {
        const res = await api.put('/settings/roles/' + editRole.id, form);
        if (res.success) {
          toast('success', t('settings.roles_tab.saved'));
          setEditRole(null);
          load();
        } else {
          toast('error', res.message || t('settings.roles_tab.save_failed'));
        }
      } else {
        // The address name (slug) is made from the role name (Team T3)
        const res = await api.post('/settings/roles', { ...form, slug: slugFor(form.name, roles.map(r => r.slug)) });
        if (res.success) {
          toast('success', t('settings.roles_tab.created'));
          setShowCreate(false);
          load();
        } else {
          toast('error', res.message || t('settings.roles_tab.create_failed'));
        }
      }
    } catch {
      toast('error', editRole ? t('settings.roles_tab.save_failed') : t('settings.roles_tab.create_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: t('settings.roles_tab.delete_title', 'Delete role?'),
      message: t('settings.roles_tab.delete_confirm'),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete('/settings/roles/' + id);
      if (res.success) {
        toast('success', t('settings.roles_tab.deleted'));
        load();
      } else {
        toast('error', res.message || t('settings.roles_tab.delete_failed'));
      }
    } catch {
      toast('error', t('settings.roles_tab.delete_failed'));
    }
  };

  if (loading) return <div className="stg-loader">{t('settings.loading')}</div>;

  // Editing / creating form view
  if (editRole || showCreate) {
    return (
      <div className="stg-content">
        <div className="stg-section">
          <div className="stg-section-head" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="stg-section-icon" style={{ background: '#7c3aed20', color: '#7c3aed' }}>
                <ShieldCheck width={18} height={18} />
              </div>
              <div>
                <div className="stg-section-title">
                  {editRole ? t('settings.roles_tab.edit_role') : t('settings.roles_tab.new_role')}
                </div>
                <div className="stg-section-sub">
                  {editRole ? editRole.name : t('settings.roles_tab.new_role_sub')}
                </div>
              </div>
            </div>
            <button className="stg-btn-ghost" type="button" onClick={() => { setEditRole(null); setShowCreate(false); }}>
              ← {t('settings.roles_tab.back')}
            </button>
          </div>

          <form onSubmit={handleSave}>
            <div className="stg-grid" style={{ padding: '0 0 20px' }}>
              <div className="stg-field">
                <label>{t('settings.roles_tab.role_name')}</label>
                <input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                       placeholder={t('settings.roles_tab.role_name_placeholder', 'e.g. Manager')} />
              </div>
              <div className="stg-field">
                <label>{t('settings.roles_tab.role_name_ar')}</label>
                <input value={form.name_ar} onChange={e => setForm(f => ({ ...f, name_ar: e.target.value }))}
                       placeholder={t('settings.roles_tab.role_name_ar_placeholder', 'e.g. مدير')} dir="rtl" />
              </div>
              <div className="stg-field" style={{ gridColumn: '1/-1' }}>
                <label>{t('settings.roles_tab.description')}</label>
                <input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                       placeholder={t('settings.roles_tab.description_placeholder')} />
              </div>
            </div>

            {editRole && APP_ROLES[editRole.slug] && (
              <div className="stg-hint" role="note" style={{ fontSize: 13, color: '#1e3a8a', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 12, padding: '12px 14px', marginBottom: 16 }}>
                {t(APP_ROLES[editRole.slug].noteKey, APP_ROLES[editRole.slug].note)}
              </div>
            )}

            {/* The pages this role opens, as sidebar items (Team T3, components/team/RolePages.jsx); admins open every page */}
            {!(editRole && APP_ROLES[editRole.slug]) && (editRole?.slug === 'admin' ? (
              <div className="stg-hint" role="note" style={{ fontSize: 13, color: '#1e3a8a', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 12, padding: '12px 14px', marginBottom: 16 }}>
                {t('team.role.admin_desc', 'Everything, including company settings, the team, plan and billing, and paying merchants.')}
              </div>
            ) : (
              <>
                <div style={{ padding: '0 0 12px', fontWeight: 700, fontSize: 15, color: '#1e293b' }}>{t('team.can_open', 'What this role can open')}</div>
                <RolePages modules={form.modules} onChange={m => setForm(f => ({ ...f, modules: m }))} />
              </>
            ))}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, paddingBottom: 20 }}>
              <button type="button" className="stg-btn-ghost" onClick={() => { setEditRole(null); setShowCreate(false); }}>
                {t('settings.roles_tab.cancel')}
              </button>
              <button type="submit" className="stg-btn-primary" disabled={saving}>
                {saving ? t('settings.roles_tab.saving') : editRole ? t('settings.roles_tab.save_changes') : t('settings.roles_tab.create_role')}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // List view
  return (
    <div className="stg-content">
      {confirmDialog}
      <div className="stg-section">
        <div className="stg-section-head" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="stg-section-icon" style={{ background: '#7c3aed20', color: '#7c3aed' }}>
              <ShieldCheck width={18} height={18} />
            </div>
            <div>
              <div className="stg-section-title">{t('settings.roles_tab.title')}</div>
              <div className="stg-section-sub">{t('settings.roles_tab.count', { count: roles.length })}</div>
            </div>
          </div>
          <button className="stg-btn-primary" type="button" onClick={startCreate}>
            <Plus width={15} height={15} /> {t('settings.roles_tab.add_role')}
          </button>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          {roles.map(role => {
            const opens = role.slug === 'admin' ? t('team.role.all_pages', 'Every page') : (areaNames(role.modules)
              ? t('team.role.opens', { pages: areaNames(role.modules), defaultValue: 'Opens {{pages}}.' }) : t('team.role.opens_nothing', 'Opens no pages yet.'));
            return (
              <div key={role.id} style={{
                display: 'flex', alignItems: 'center', gap: 16,
                padding: '16px 20px', border: '1px solid #e2e8f0',
                borderRadius: 12, background: '#fff',
                transition: 'box-shadow 0.15s',
              }}>
                <div style={{
                  width: 42, height: 42, borderRadius: 10,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: role.is_system ? 'linear-gradient(135deg, #7c3aed33, #7c3aed66)' : 'linear-gradient(135deg, #f9731633, #f9731666)',
                  fontSize: 18, fontWeight: 800,
                  color: role.is_system ? '#7c3aed' : '#f97316',
                }}>
                  {(role.name || '?')[0].toUpperCase()}
                </div>

                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 15, color: '#1e293b' }}>
                    {showArabicNames && role.name_ar ? role.name_ar : role.name}
                    {!!role.is_system && ( /* is_system is 0 or 1: a bare 0 printed after custom role names */
                      <span style={{
                        marginInlineStart: 8, fontSize: 10, fontWeight: 700,
                        padding: '2px 8px', borderRadius: 20,
                        background: '#ede9fe', color: '#7c3aed',
                        textTransform: 'uppercase', letterSpacing: '0.5px',
                      }}>
                        {t('settings.roles_tab.system')}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                    {role.description /* the address name (slug) is made for you now, so it isn't shown */}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#64748b', fontWeight: 600 }}>
                      {t('settings.roles_tab.users_count', { count: role.user_count || 0 })}
                    </span>
                    {/* Merchants and drivers use the merchant portal and the driver app, which give them
                        their own orders: dashboard permissions don't apply ("0 of 23" looked like no access) */}
                    {APP_ROLES[role.slug] ? (
                      <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#eff6ff', color: '#1d4ed8', fontWeight: 600 }}>
                        {t(APP_ROLES[role.slug].key, APP_ROLES[role.slug].label)}
                      </span>
                    ) : (
                      <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#f0fdf4', color: '#16a34a', fontWeight: 600 }}>
                        {opens}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="stg-icon-btn" onClick={() => startEdit(role)} title={t('settings.roles_tab.edit')}
                    aria-label={`${t('settings.roles_tab.edit')}: ${showArabicNames && role.name_ar ? role.name_ar : role.name}`}>
                    <EditPencil width={14} height={14} aria-hidden="true" />
                  </button>
                  {!role.is_system && (
                    <button type="button" className="stg-icon-btn red" onClick={() => handleDelete(role.id)} title={t('settings.roles_tab.delete')}
                      aria-label={`${t('settings.roles_tab.delete')}: ${showArabicNames && role.name_ar ? role.name_ar : role.name}`}>
                      <Trash width={14} height={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {roles.length === 0 && (
            <div className="stg-empty">
              <ShieldCheck width={36} height={36} />
              <p>{t('settings.roles_tab.empty')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   USERS TAB
═══════════════════════════════════════════════════════════════ */
function UsersTab({ toast }) {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  // Arabic role names only make sense for an Arabic UI (Urdu is RTL but not Arabic).
  const showArabicNames = i18n.language?.split('-')[0] === 'ar';
  const { confirm, confirmDialog } = useConfirm();
  const { user: currentUser } = useContext(AuthContext);
  // Add a team member is a page now (Team T1, /settings/team/new): it replaced this tab's popup and credentials dialog
  const navigate = useNavigate();
  const { isAtUserLimit, usage, refresh: refreshPlan } = usePlanUsage();
  const [users, setUsers]        = useState([]);
  const [roles, setRoles]        = useState([]);
  const [loading, setLoading]    = useState(true);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState(null);

  // The warehouses a person works with (release 1.4b, decision D14): shown once the company has warehouses
  const [whList, setWhList] = useState([]);
  const [whEdit, setWhEdit] = useState(null); // { user, ids: Set }
  const [whSaving, setWhSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const [usersRes, rolesRes, whRes] = await Promise.all([
      api.get('/settings/users'),
      api.get('/settings/roles'),
      api.get('/dispatch/warehouses').catch(() => null),
    ]);
    if (usersRes.success) setUsers(usersRes.data || []);
    if (rolesRes.success) setRoles(rolesRes.data || []);
    if (whRes?.success) setWhList(whRes.data?.warehouses || []);
    setLoading(false);
  }, []);
  const saveWarehouses = async () => {
    setWhSaving(true);
    try {
      const res = await api.put('/settings/users/' + whEdit.user.id, { warehouse_ids: [...whEdit.ids] });
      if (res.success) { setWhEdit(null); toast?.(t('settings.users.wh_saved', 'Warehouses saved')); load(); }
      else toast?.(res.message || t('common.failed', 'Something went wrong'), 'error');
    } finally { setWhSaving(false); }
  };
  const whLabel = (u) => {
    const ids = u.warehouse_ids || [];
    if (!ids.length) return t('settings.users.wh_all', 'All warehouses');
    const names = ids.map(id => whList.find(w => w.id === id)?.name).filter(Boolean);
    return names.length <= 2 ? names.join(', ') : t('settings.users.wh_n', { count: names.length, defaultValue: '{{count}} warehouses' });
  };

  useEffect(() => { load(); }, [load]);

  const del = async id => {
    const ok = await confirm({
      title: t('settings.users.deactivate_title', 'Deactivate user?'),
      message: t('settings.users.deactivate_confirm'),
      confirmLabel: t('settings.users.deactivate', 'Deactivate'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await api.delete('/settings/users/'+id);
      if (res.success) { toast('success', t('settings.users.deactivated')); load(); refreshPlan(); }
      else toast('error', res.message || t('settings.users.deactivate_failed', 'Couldn’t deactivate this user.'));
    } catch {
      toast('error', t('settings.users.deactivate_failed', 'Couldn’t deactivate this user.'));
    }
  };

  const reactivate = async u => {
    if (isAtUserLimit) { setUpgradeReason(t('settings.users.limit_reached', 'You’ve reached your plan’s user limit. Upgrade to add more users or drivers.')); setShowUpgradeModal(true); return; }
    try {
      const res = await api.put('/settings/users/'+u.id, { is_active: true });
      if (res.success) { toast('success', t('settings.users.reactivated', 'User reactivated')); load(); refreshPlan(); }
      else toast('error', res.message || t('settings.users.reactivate_failed', 'Couldn’t reactivate this user.'));
    } catch {
      toast('error', t('settings.users.reactivate_failed', 'Couldn’t reactivate this user.'));
    }
  };

  if (loading) return <div className="stg-loader">{t('settings.users.loading')}</div>;

  return (
    <div className="stg-content">
      {confirmDialog}
      <div className="stg-section">
        <div className="stg-section-head" style={{justifyContent:'space-between'}}>
          <div style={{display:'flex',alignItems:'center',gap:12}}>
            <div className="stg-section-icon blue"><User width={18} height={18}/></div>
            <div>
              <div className="stg-section-title">{t('settings.users.title')}</div>
              <div className="stg-section-sub">{t('settings.users.count', { count: users.length })}</div>
            </div>
          </div>
          <button className="stg-btn-primary" type="button"
            onClick={() => {
              if (isAtUserLimit) { setUpgradeReason(t('settings.users.limit_reached', 'You’ve reached your plan’s user limit. Upgrade to add more users or drivers.')); setShowUpgradeModal(true); return; }
              navigate('/settings/team/new');
            }}
            style={isAtUserLimit ? { background: '#9ca3af', cursor: 'not-allowed' } : undefined}
            title={isAtUserLimit ? t('settings.users.limit_title', 'User limit reached ({{used}}/{{max}})', { used: usage?.active_users ?? '?', max: usage?.users_limit ?? '?' }) : ''}
          >
            <Plus width={15} height={15}/> {t('settings.users.add')}
          </button>
        </div>

        <div className="stg-user-list">
          {users.map(u => {
            const meta = ROLE_META[u.role] || ROLE_META.client;
            // Custom roles are stored as role_id on a dispatcher-level user
            const roleObj = (u.role_id && roles.find(r => r.id === u.role_id)) || roles.find(r => r.slug === u.role);
            const roleName = roleObj ? (showArabicNames && roleObj.name_ar ? roleObj.name_ar : roleObj.name) : (u.role || 'unknown');
            const inactive = u.is_active === 0 || u.is_active === false;
            return (
              <div key={u.id} className="stg-user-row" style={inactive ? { opacity: 0.6 } : undefined}>
                <div className="stg-user-avatar" style={{background:'linear-gradient(135deg,'+meta.badge+'33,'+meta.badge+'66)'}}>
                  <span style={{color:meta.badge,fontWeight:800,fontSize:15}}>
                    {(u.full_name||u.username||'?')[0].toUpperCase()}
                  </span>
                </div>
                <div className="stg-user-info">
                  <div className="stg-user-name">{u.full_name || u.username}</div>
                  <div className="stg-user-meta">{u.email}{u.phone ? <> · <bdi dir="ltr">{u.phone}</bdi></> : null}</div>
                </div>
                <div style={{display:'flex',alignItems:'center',gap:10,flexShrink:0}}>
                  <span className="stg-role-badge" style={{background:meta.bg,color:meta.badge}}>{roleName}</span>
                  {inactive && <span className="stg-role-badge" style={{background:'#f1f5f9',color:'#64748b'}}>{t('settings.users.inactive', 'Inactive')}</span>}
                  {whList.length > 0 && !inactive && !['admin', 'driver', 'client', 'superadmin', 'super_admin'].includes(u.role) && !u.is_owner && (
                    <button type="button" className="stg-btn-ghost" style={{ padding: '4px 10px', fontSize: 12 }}
                      title={t('settings.users.wh_hint', 'The warehouses this person works with in Dispatch')}
                      onClick={() => setWhEdit({ user: u, ids: new Set(u.warehouse_ids || []) })}>
                      {whLabel(u)}
                    </button>
                  )}
                  <span className="stg-user-date">{fmtDate(u.created_at, i18n.language)}</span>
                  {inactive && u.role !== 'superadmin' && (
                    <button type="button" className="stg-btn-ghost" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => reactivate(u)}>
                      {t('settings.users.reactivate', 'Reactivate')}
                    </button>
                  )}
                  {/* A driver's Edit opens the driver's own edit sheet in Drivers (it keeps the driver and the login in step) */}
                  {u.role === 'driver' && u.driver_id && (
                    <button type="button" className="stg-icon-btn blue" onClick={() => navigate(`/drivers/${u.driver_id}?edit=1`)}
                      title={t('settings.users.edit', 'Edit')}
                      aria-label={`${t('settings.users.edit', 'Edit')}: ${u.full_name || u.username}`}><EditPencil width={13} height={13} aria-hidden="true"/></button>
                  )}
                  {/* Edit team member (Nov 18 2026): only the owner edits the owner account */}
                  {!['driver', 'client', 'superadmin', 'super_admin'].includes(u.role) && (!u.is_owner || String(u.id) === String(currentUser?.id)) && (
                    <button type="button" className="stg-icon-btn blue" onClick={() => navigate(`/settings/team/${u.id}`)}
                      title={t('settings.users.edit', 'Edit')}
                      aria-label={`${t('settings.users.edit', 'Edit')}: ${u.full_name || u.username}`}><EditPencil width={13} height={13} aria-hidden="true"/></button>
                  )}
                  {!inactive && u.role !== 'superadmin' && !u.is_owner && String(u.id) !== String(currentUser?.id) && (
                    <button type="button" className="stg-icon-btn red" onClick={()=>del(u.id)}
                      title={t('settings.users.deactivate', 'Deactivate')}
                      aria-label={`${t('settings.users.deactivate', 'Deactivate')}: ${u.full_name || u.username}`}><Trash width={13} height={13} aria-hidden="true"/></button>
                  )}
                </div>
              </div>
            );
          })}
          {users.length === 0 && <div className="stg-empty"><User width={36} height={36}/><p>{t('settings.users.empty')}</p></div>}
        </div>
      </div>

      {whEdit && (
        <div className="stg-overlay" onClick={e => e.target === e.currentTarget && !whSaving && setWhEdit(null)}>
          <div className="stg-modal" role="dialog" aria-modal="true" style={{ maxWidth: 440 }}>
            <div className="stg-modal-head">
              <span>{t('settings.users.wh_title_for', { name: whEdit.user.full_name || whEdit.user.username, defaultValue: 'Warehouses for {{name}}' })}</span>
              <button type="button" onClick={() => setWhEdit(null)} className="stg-modal-close" title={t('common.close')} aria-label={t('common.close')}><Xmark width={18} height={18} aria-hidden="true"/></button>
            </div>
            <div className="stg-modal-body">
              <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 12px' }}>
                {t('settings.users.wh_help', 'In Dispatch they see the orders of these warehouses and orders tied to no warehouse, never another warehouse’s. Choose none for all warehouses.')}
              </p>
              {whList.map(w => (
                <label key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 14, cursor: 'pointer' }}>
                  <input type="checkbox" checked={whEdit.ids.has(w.id)} onChange={() => setWhEdit(prev => {
                    const ids = new Set(prev.ids); ids.has(w.id) ? ids.delete(w.id) : ids.add(w.id); return { ...prev, ids };
                  })} />
                  {w.name}{w.code ? <span style={{ color: '#94a3b8' }}> · {w.code}</span> : null}
                </label>
              ))}
              <div className="stg-modal-footer">
                <button type="button" className="stg-btn-ghost" onClick={() => setWhEdit(null)} disabled={whSaving}>{t('common.cancel', 'Cancel')}</button>
                <button type="button" className="stg-btn-primary" onClick={saveWarehouses} disabled={whSaving}>
                  {whSaving ? t('common.saving', 'Saving…') : t('common.save', 'Save')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade Modal when user limit reached */}
      {showUpgradeModal && (
        <UpgradeModal 
          onClose={() => { setShowUpgradeModal(false); setUpgradeReason(null); }}
          reason={upgradeReason ? 'limit_users' : null}
        />
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   D.6 — SUBSCRIPTION TAB
═══════════════════════════════════════════════════════════════ */
function SubscriptionTab({ toast }) {
  const { t, i18n } = useTranslation();
  const { planData, loading, refresh, plan, planName, usage, features, isTrial, trialDaysRemaining, trialExpired } = usePlanUsage();
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const verifiedRef = useRef(false);

  // After Stripe Checkout redirect, verify the session and activate the plan
  useEffect(() => {
    if (verifiedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const payment = params.get('payment');
    const sessionId = params.get('session_id');

    if (payment === 'success' && sessionId) {
      verifiedRef.current = true;
      setVerifying(true);
      api.post('/stripe/verify-session', { session_id: sessionId })
        .then(res => {
          if (res.success) {
            toast('success', t('settings.subscription.upgraded', 'Your plan is upgraded.'));
            invalidatePlanCache(); // Clear stale cached data
            refresh(); // Refresh plan data to show new plan
          } else {
            toast('error', t('settings.subscription.verify_failed', 'We couldn’t confirm the payment. Contact support if you were charged.'));
          }
        })
        .catch(() => {
          toast('error', t('settings.subscription.verify_failed', 'We couldn’t confirm the payment. Contact support if you were charged.'));
        })
        .finally(() => {
          setVerifying(false);
          // Clean up URL params
          const url = new URL(window.location);
          url.searchParams.delete('payment');
          url.searchParams.delete('session_id');
          url.searchParams.delete('plan');
          window.history.replaceState({}, '', url.toString());
        });
    } else if (payment === 'cancelled') {
      toast('error', t('settings.subscription.payment_cancelled', 'Payment cancelled.'));
      const url = new URL(window.location);
      url.searchParams.delete('payment');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  if (loading || verifying) {
    return <div className="stg-loader">{verifying ? t('settings.subscription.verifying', 'Verifying payment…') : t('settings.subscription.loading', 'Loading your subscription…')}</div>;
  }
  if (!planData) return <div className="stg-loader">{t('settings.subscription.load_failed', 'Couldn’t load your subscription. Refresh the page to try again.')}</div>;

  const PLAN_COLORS = {
    trial: '#f59e0b', starter: '#3b82f6', growth: '#8b5cf6', professional: '#8b5cf6', enterprise: '#10b981', self_hosted: '#6b7280',
  };
  const planColor = PLAN_COLORS[plan] || '#6b7280';

  // A tenant on trial has no subscription row yet, so the API reports status "none"
  const rawStatus = planData.status || 'none';
  const statusKey = trialExpired ? 'trial_expired' : (rawStatus === 'none' && isTrial ? 'trialing' : rawStatus);
  const statusLabel = t(`subscription.status.${statusKey}`, statusKey);

  return (
    <div>
      {/* Current plan card */}
      <div style={{ background: planColor + '10', border: `2px solid ${planColor}30`, borderRadius: 14, padding: 20, marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }}>{t('settings.subscription.current_plan', 'Current plan')}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: planColor }}>{planName}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {planData?.has_stripe && (
              <button
                onClick={async () => {
                  setOpeningPortal(true);
                  try {
                    const res = await api.post('/stripe/create-portal-session');
                    if (res.url) window.location.href = res.url;
                    else toast?.('error', t('settings.subscription.portal_failed', 'Failed to open billing portal'));
                  } catch (err) {
                    toast?.('error', t('settings.subscription.portal_failed', 'Failed to open billing portal'));
                  } finally { setOpeningPortal(false); }
                }}
                disabled={openingPortal}
                style={{ background: '#fff', color: planColor, border: `2px solid ${planColor}`, borderRadius: 8, padding: '8px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, opacity: openingPortal ? 0.6 : 1 }}
              >
                <Wallet width={14} height={14} /> {openingPortal ? t('settings.subscription.opening', 'Opening…') : t('settings.subscription.manage_billing', 'Manage billing')}
              </button>
            )}
            <button
              onClick={() => setShowUpgrade(true)}
              style={{ background: planColor, color: '#fff', border: 'none', borderRadius: 8, padding: '8px 20px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
            >
              {plan === 'enterprise' ? t('settings.subscription.manage_plan', 'Manage plan') : t('settings.subscription.upgrade_plan', 'Upgrade plan')}
            </button>
          </div>
        </div>

        {isTrial && trialDaysRemaining !== null && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: trialExpired ? '#fee2e2' : '#fef3c7', color: trialExpired ? '#dc2626' : '#92400e', padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
            {trialExpired || trialDaysRemaining <= 0
              ? <><WarningTriangle width={14} height={14} /> {t('subscription.trial_has_ended')} {t('subscription.subscribe_to_continue')}</>
              : <><Clock width={14} height={14} /> {t('subscription.trial_days_left', { count: trialDaysRemaining })}</>}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ background: planColor + '20', color: planColor, padding: '4px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
            {t('settings.subscription.status', 'Status: {{status}}', { status: statusLabel })}
          </span>
          {(planData.cancel_at_period_end || planData.cancel_at) ? (
            // Set to cancel: there is no next billing, say when access ends instead
            <span style={{ background: '#fee2e2', padding: '4px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, color: '#b91c1c' }}>
              {t('subscription.cancel_on_date', { date: fmtDate(planData.cancel_at || planData.current_period_end, i18n.language) })}
            </span>
          ) : planData.current_period_end && (
            <span style={{ background: '#f3f4f6', padding: '4px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, color: '#6b7280' }}>
              {t('settings.subscription.next_billing', 'Next billing: {{date}}', { date: fmtDate(planData.current_period_end, i18n.language) })}
            </span>
          )}
          {/* Pricing v2 launch offer: the offer price runs until this date, then the regular price */}
          {planData.intro_offer?.ends_at && new Date(planData.intro_offer.ends_at) > new Date() && (
            <span style={{ background: '#fef2ef', padding: '4px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, color: '#ab331f' }}>
              {t('settings.subscription.offer_until', 'Launch offer price until {{date}}', { date: fmtDate(planData.intro_offer.ends_at, i18n.language) })}
            </span>
          )}
          {/* QB1: the accounting connector add-on, while QuickBooks or Zoho Books is set up (docs/quickbooks-2026-11/PLAN.md QB-D22) */}
          {planData.accounting_addon?.connected && planData.accounting_addon.status !== 'not_agreed' && (() => {
            const a = planData.accounting_addon;
            const app = a.provider === 'quickbooks' ? 'QuickBooks' : 'Zoho Books';
            const amount = Number(a.amount || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
            const monthly = Number(a.monthly || 0).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
            const text = a.status === 'charged'
              ? t(a.cycle === 'yearly' ? 'settings.subscription.addon_year' : 'settings.subscription.addon_month', { app, amount, currency: a.currency,
                defaultValue: a.cycle === 'yearly' ? 'Accounting connector ({{app}}): {{amount}} {{currency}} a year' : 'Accounting connector ({{app}}): {{amount}} {{currency}} a month' })
              : a.status === 'free_trial'
                ? t('settings.subscription.addon_trial', { app, amount: monthly, currency: a.currency, defaultValue: 'Accounting connector ({{app}}): free in your trial, then {{amount}} {{currency}} a month' })
                : t('settings.subscription.addon_free', { app, defaultValue: 'Accounting connector ({{app}}): included' });
            return <span style={{ background: '#eef6f1', padding: '4px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, color: '#2f7a52' }}>{text}</span>;
          })()}
        </div>
      </div>

      {/* Usage section */}
      <h3 style={{ fontSize: 16, fontWeight: 700, color: '#1f2937', margin: '20px 0 12px' }}>{t('settings.subscription.usage_title', 'Usage this month')}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <UsageCard label={t('settings.subscription.orders', 'Orders')} current={usage.orders_this_month} max={usage.orders_limit} pct={usage.orders_pct} color={planColor} />
        <UsageCard label={t('settings.subscription.users_incl_drivers', 'Users (including drivers)')} current={usage.active_users} max={usage.users_limit} pct={usage.users_pct} color={planColor} />
      </div>
      {usage.active_drivers > 0 && (
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>
          {t('settings.subscription.drivers_included', 'Drivers among them: {{drivers}}', { drivers: fmtNum(usage.active_drivers, i18n.language) })}
        </div>
      )}

      {/* Features section */}
      <h3 style={{ fontSize: 16, fontWeight: 700, color: '#1f2937', margin: '24px 0 12px' }}>{t('settings.subscription.features_title', 'Plan features')}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 8 }}>
        {Object.entries(features).filter(([key]) => !HIDDEN_PLAN_FEATURES.includes(key)).map(([key, val]) => (
          <div key={key} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
            padding: '8px 12px', background: '#f9fafb', borderRadius: 8, fontSize: 13,
          }}>
            <span style={{ color: '#4b5563' }}>{t(`subscription.features.${key}`, key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))}</span>
            <span style={{ fontWeight: 700, color: val === true ? '#10b981' : val === false ? '#dc2626' : planColor, whiteSpace: 'nowrap' }}>
              {val === true
                ? <Check width={14} height={14} style={{color:'#10b981'}} aria-label={t('settings.subscription.included', 'Included')} />
                : val === false
                  ? <Xmark width={14} height={14} style={{color:'#dc2626'}} aria-label={t('settings.subscription.not_included', 'Not included')} />
                  : typeof val === 'number' ? featureValue(key, val, t, i18n.language) : String(val)}
            </span>
          </div>
        ))}
      </div>

      <div style={{ marginTop: 20, textAlign: 'center' }}>
        <button onClick={refresh} style={{ background: '#f3f4f6', border: 'none', borderRadius: 8, padding: '8px 20px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#6b7280' }}>
          ↻ {t('settings.subscription.refresh', 'Refresh usage')}
        </button>
      </div>

      {showUpgrade && <UpgradeModal onClose={() => setShowUpgrade(false)} />}
    </div>
  );
}

/* Old plan flags that nothing checks (no SMS sender, branded tracking page, custom stop properties,
   manifests or quiet hours; geofence arrival works on every plan). The server no longer sends them;
   hidden in case an older one still does */
const HIDDEN_PLAN_FEATURES = ['custom_sms_sender', 'branded_tracking', 'custom_stop_properties',
  'customizable_manifests', 'notification_quiet_hours', 'actual_time_at_stop', 'geofencing'];

function featureValue(key, val, t, language) {
  if (val >= 999) return '∞';
  if (key === 'data_retention_days') return t('settings.subscription.days_value', '{{count}} days', { count: fmtNum(val, language) });
  return fmtNum(val, language);
}

function UsageCard({ label, current = 0, max = 0, pct = 0, color }) {
  const { t, i18n } = useTranslation();
  const isWarn = pct >= 80;
  const isFull = pct >= 100;
  const barColor = isFull ? '#dc2626' : isWarn ? '#f59e0b' : color;
  const displayMax = max >= 999999 ? '∞' : fmtNum(max, i18n.language);

  return (
    <div style={{ padding: '14px 16px', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>{label}</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: isFull ? '#dc2626' : isWarn ? '#f59e0b' : '#1f2937', whiteSpace: 'nowrap' }}>
          {/* Arabic and Urdu word this ("7 of 20") so the numbers can't flip in right-to-left text */}
          {t('settings.subscription.used_of', '{{current}} / {{max}}', { current: fmtNum(current, i18n.language), max: displayMax })}
        </span>
      </div>
      <div style={{ height: 6, background: '#e5e7eb', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(pct, 100)}%`, height: '100%', background: barColor, borderRadius: 3, transition: 'width 0.4s' }} />
      </div>
      <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>{t('settings.subscription.pct_used', '{{pct}}% used', { pct })}</div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN SETTINGS PAGE
═══════════════════════════════════════════════════════════════ */
// Company fields saved on the tenant row (everything else goes to the settings table)
const TENANT_FIELDS = ['name', 'logo_url', 'logo_url_white', 'phone', 'email', 'address', 'city', 'country', 'currency', 'timezone',
  'company_lat', 'company_lng', 'building_name', 'floor', 'office_number', 'area', 'emirate'];

// Leaves of the menu's sections (components/settings/sections.js) that hold more than one: the row of tabs at the
// top of the section. The other sections show their one leaf.
const LEAF_LABELS = {
  delivery: ['settings.home.leaf.delivery', 'Limits and proof of delivery'],
  statuses: ['settings.tabs.statuses', 'Order statuses'],
  categories: ['settings.tabs.categories', 'Categories'],
  notifications: ['settings.home.leaf.notifications', 'Emails and tracking page'],
  whatsapp: ['settings.tabs.whatsapp', 'WhatsApp'],
  wa_messages: ['settings.tabs.wa_messages', 'WhatsApp messages'],
  users: ['settings.tabs.users', 'Users'],
  roles: ['settings.tabs.roles', 'Roles'],
};

export default function Settings() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const navigate = useNavigate();
  // The open leaf is in the address (?tab=money, ?tab=subscription after Stripe, …); none = Company and country
  const [params, setParams] = useSearchParams();
  const tab = LEAVES.includes(params.get('tab')) ? params.get('tab') : DEFAULT_LEAF;
  const [data,    setData]   = useState({});
  const [loading, setLoading]= useState(true);
  const [saving,  setSaving] = useState(false);
  const savedRef = useRef({}); // what the server has, to send only real changes

  const { toasts, showToast } = useToast();

  // Adapter so older (type,msg) call-sites still work:
  const { checkSession } = useContext(AuthContext);
  const toast = useCallback((type, msg) => showToast(msg, type), [showToast]);

  useEffect(() => {
    api.get('/settings')
      .then(res => {
        if (res.success) { setData(res.data || {}); savedRef.current = res.data || {}; }
        else showToast(res.message || t('settings.load_failed', 'Couldn’t load settings. Please refresh the page.'), 'error');
      })
      .catch(() => showToast(t('settings.load_failed', 'Couldn’t load settings. Please refresh the page.'), 'error'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Puts the cursor in a field by its id once the section has drawn */
  const focusField = useCallback((focus) => {
    setTimeout(() => { const el = document.getElementById(focus); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }, 120);
  }, []);

  /** Opens a leaf, a section (its first leaf) or a setup page of its own; focus = a field id to put the cursor in */
  const open = useCallback((key, focus) => {
    if (PAGES[key]) { navigate(PAGES[key]); return; }
    const sec = sectionOf(key);
    const leaf = !sec ? DEFAULT_LEAF : sec.leaves.includes(key) ? key : sec.leaves[0];
    setParams(leaf === DEFAULT_LEAF ? {} : { tab: leaf });
    if (focus) focusField(focus);
  }, [navigate, setParams, focusField]);

  // ?focus=<field id> (release 1.8f-d: a merchant's Performance tab links to the company promise): read once after the
  // page loads, only a Settings field id, then dropped from the address
  const focusedOnce = useRef(false);
  useEffect(() => {
    if (loading || focusedOnce.current) return;
    focusedOnce.current = true;
    const focus = params.get('focus');
    if (!focus) return;
    setParams(prev => { const n = new URLSearchParams(prev); n.delete('focus'); return n; }, { replace: true });
    if (/^stg-[a-z0-9-]+$/.test(focus)) focusField(focus);
  }, [loading, params, setParams, focusField]);

  const handleSave = async e => {
    e.preventDefault();
    // Send only what changed since the page loaded, so saving can't undo edits made elsewhere
    // in the meantime (Dispatch auto-assign, another admin, …)
    const saved = savedRef.current || {};
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const settings = Object.fromEntries(Object.entries(data.settings || {}).filter(([k, v]) => !same(v, saved.settings?.[k])));
    const tenant = Object.fromEntries(TENANT_FIELDS.filter(k => !same(data[k], saved[k])).map(k => [k, data[k]]));
    if (!Object.keys(settings).length && !Object.keys(tenant).length) {
      showToast(t('settings.save_success'), 'success');
      return;
    }
    setSaving(true);
    try {
      const res = await api.put('/settings', { tenant, settings });
      if (res.success) {
        savedRef.current = data;
        showToast(t('settings.save_success'), 'success');
        // Refresh auth context so sidebar/header picks up new logos immediately
        checkSession();
        // The main address (order form, Warehouses page, live map pin) comes from the company details
        if (Object.keys(tenant).length) reloadPickupPlaces();
      }
      // The delivery promise and the on time aim are checked before anything is saved (release 1.8f-d)
      else if (res.code === 'BAD_PROMISE') { showToast(t('merchantPerformance.co_bad_promise', 'Delivery promise: choose same day or next day and a time.'), 'error'); focusField('stg-promise-kind'); }
      else if (res.code === 'BAD_GOAL') { showToast(t('merchantPerformance.co_bad_goal', 'On time aim: a whole number from 50 to 100, or empty for 95.'), 'error'); focusField('stg-goal-on-time'); }
      else showToast(res.message || t('settings.save_failed'), 'error');
    } catch {
      showToast(t('settings.save_failed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const section = sectionOf(tab);
  const SectionIcon = SECTION_ICONS[section.id];
  const props = { data, setData, onSave: handleSave, saving };

  return (
    <div className="page-container">
      <Toast toasts={toasts} />

      <div className="stg-page-header">
        <div>
          <h2 className="stg-page-title">{t('settings.title')}</h2>
          <p className="stg-page-sub">{t('settings.home.page_sub', 'Everything you set up once: company, team, areas and prices, warehouses, messages and integrations')}</p>
        </div>
        {!loading && <SettingsSearch currency={data.currency || ''} onOpen={open} />}
      </div>
      {!loading && <SettingsTodo data={data} onOpen={open} />}

      {loading ? (
        <div className="stg-loader" style={{minHeight:300}}>{t('settings.loading')}</div>
      ) : (
        <div className="stg-layout">
          {/* The sections on this page (release 1.5f); Areas, Prices, Warehouses, Notifications and Integrations are
              the tabs above */}
          <nav className="stg-sidebar" aria-label={t('settings.title')}>
            {SECTIONS.map(x => (
              <button key={x.id} type="button" className={'stg-nav-btn' + (section.id === x.id ? ' active' : '')}
                aria-current={section.id === x.id ? 'page' : undefined} onClick={() => open(x.id)}>
                <span>{t('settings.home.sec.' + x.id)}</span>
              </button>
            ))}
          </nav>

          <div className="stg-main">
            <>
              <div className="stg-tab-header">
                {SectionIcon && <SectionIcon width={20} height={20}/>}
                <div>
                  <div className="stg-tab-title">{t('settings.home.sec.' + section.id)}</div>
                  <div className="stg-tab-sub">{t('settings.home.about.' + section.id)}</div>
                </div>
              </div>
              {section.leaves.length > 1 && (
                <div className="stg-leaves" role="tablist">
                  {section.leaves.map(l => (
                    <button key={l} type="button" role="tab" aria-selected={tab === l} className={tab === l ? 'on' : ''} onClick={() => open(l)}>
                      {t(LEAF_LABELS[l][0], LEAF_LABELS[l][1])}
                    </button>
                  ))}
                </div>
              )}

              {tab==='general'       && <GeneralTab       {...props} toast={toast}/>}
              {tab==='delivery'      && <DeliveryTab      {...props} part="orders"/>}
              {tab==='money'         && <DeliveryTab      {...props} part="money"/>}
              {tab==='automation'    && <AutomationTab    toast={toast} onOpenTab={open}/>}
              {tab==='statuses'      && <StatusNames      toast={toast}/>}
              {tab==='labels'        && <ShippingLabelsTab {...props} toast={toast}/>}
              {tab==='notifications' && <NotificationsTab {...props}/>}
              {tab==='whatsapp'      && <div className="stg-content"><WhatsAppConnect standalone onOpenTab={open} /></div>}
              {tab==='wa_messages'   && <div className="stg-content"><WhatsAppMessages onOpenTab={open} /></div>}
              {tab==='categories'    && <CategoriesTab    toast={toast}/>}
              {tab==='roles'         && <RolesTab         toast={toast}/>}
              {tab==='users'         && <UsersTab         toast={toast}/>}
              {tab==='subscription'  && <SubscriptionTab  toast={toast}/>}
            </>
          </div>
        </div>
      )}
    </div>
  );
}
