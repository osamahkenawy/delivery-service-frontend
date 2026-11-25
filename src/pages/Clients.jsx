import React, { useState, useEffect, useCallback, useRef, useContext, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Group, User, Search, EditPencil, Trash, Plus,
  Mail, Phone, Building, MapPin, Download, NavArrowRight, NavArrowLeft,
  WarningTriangle, Xmark, CheckCircle, Package, DeliveryTruck,
  StatsUpSquare, Wallet, Filter, Eye, Clock, Check, ArrowRight, ArrowLeft, Copy, Lock, Refresh, JournalPage, Upload,
} from 'iconoir-react';
import api from '../lib/api';
import { TableSkeleton } from '../components/Loader';
import { shareViaWhatsApp, buildClientMessage } from '../lib/whatsapp';
import Toast, { useToast } from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import PhoneInputShared, { PHONE_CODES, getPhoneCodeForCountry } from '../components/PhoneInput';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../lib/rtl';
import { AuthContext } from '../context/AuthContext';
import useModalA11y from '../hooks/useModalA11y';
import { isValidEmail, isValidPhone, passwordError } from '../lib/validation';
import './ClientFormModal.css';
import './Clients.css';
import { formatServerDate } from '../lib/dates';
import { joinAddress, addressPartsFromOsm } from '../lib/address';
import { getCountryCenter } from '../lib/regions';
import { zoneWords, zoneMatcher, regionUnder, isolate, useZonePlaces } from '../lib/zoneSearch';
import { BUSINESS_KINDS, kindLabel } from '../lib/merchantSignup';
import MerchantsList from '../components/merchants/MerchantsList';
import MerchantProfile from '../components/merchants/MerchantProfile';
import AddMerchantSheet, { PickupPlanField, PaidByField, readPickupPlan, pickupPlanBody, pickupPlanError } from '../components/merchants/AddMerchantSheet';

/* ── WhatsApp SVG Icon ── */
const WhatsAppIcon = ({ width = 16, height = 16, color = 'currentColor' }) => (
  <svg width={width} height={height} viewBox="0 0 24 24" fill={color} aria-hidden="true" focusable="false">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

const TYPE_META = {
  ecommerce:  { bg: '#dbeafe', color: '#1d4ed8', label: 'E-Commerce'  },
  restaurant: { bg: '#dcfce7', color: '#16a34a', label: 'Restaurant'   },
  corporate:  { bg: '#ede9fe', color: '#7c3aed', label: 'Corporate'    },
  business:   { bg: '#e0f2fe', color: '#0369a1', label: 'Business'     }, // Shop and Pharmacy price as businesses (release 1.8e)
  individual: { bg: '#fef3c7', color: '#d97706', label: 'Individual'   },
  other:      { bg: '#f1f5f9', color: '#475569', label: 'Other'        },
};

const CATEGORIES = ['retail','wholesale','food','logistics','healthcare','tech','other'];
const STATUS_COLORS = {
  pending:'#f59e0b', confirmed:'#3b82f6', pickup_assigned:'#a855f7', assigned:'#8b5cf6', picked_up:'#06b6d4',
  in_transit:'#0369a1', delivery_assigned:'#6366f1', out_for_delivery:'#f97316', delivered:'#16a34a', failed:'#dc2626', returned:'#6b7280',
};
const INPUT = { width:'100%', padding:'10px 13px', borderRadius:9, border:'1px solid #e2e8f0', fontSize:14, boxSizing:'border-box', outline:'none' };
const emptyForm = {
  full_name:'', company_name:'', email:'', phone:'', phone_alt:'',
  type:'individual', client_category:'other',
  address_line1:'', area:'', city:'', emirate:'',
  zone_id:'', latitude:'', longitude:'',
  credit_limit:'', notes:'', is_active:true,
  // What they sell, Pickup times and Paid by (release 1.8e, the M6 fields)
  business_kind:'', pickup_plan:null, payout_method:'',
  // New merchants only: how they get into the merchant portal
  portal_access:'invite', portal_password:'', must_change:true,
};

/* A temporary portal password the courier can read out or paste (no look-alike characters;
   the same sets as the server's generateTempPassword) */
const makeTempPassword = (length = 12) => {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*?-'];
  const all = sets.join('');
  const rnd = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
  const chars = sets.map(s => s[rnd(s.length)]);
  while (chars.length < length) chars.push(all[rnd(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = rnd(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
};

/* The password field for portal access: typed or generated, plus "choose their own at first sign-in" */
function PortalPasswordFields({ idPrefix, password, onPassword, mustChange, onMustChange, invalid }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="mf-full">
        <label className="mf-label" htmlFor={`${idPrefix}-password`}>{t('clients.portal_pw.password', 'Portal password')}</label>
        <div style={{ display:'flex', gap:8 }}>
          <div className="mf-control" style={{ flex:1 }}>
            <Lock className="mf-control-icon" width={18} height={18} aria-hidden="true" />
            <input id={`${idPrefix}-password`} className="mf-input has-icon" dir="ltr" autoComplete="off" spellCheck={false}
              style={{ fontFamily:'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing:'0.03em' }}
              value={password} onChange={e => onPassword(e.target.value)} aria-invalid={invalid || undefined}
              placeholder={t('clients.portal_pw.password_placeholder', 'At least 8 characters with a letter and a number')} />
          </div>
          <button type="button" className="mf-btn mf-btn-ghost" onClick={() => onPassword(makeTempPassword())}
            style={{ whiteSpace:'nowrap' }}>
            <Refresh width={16} height={16} aria-hidden="true" /> {t('clients.portal_pw.generate', 'Generate')}
          </button>
        </div>
      </div>
      <label className="mf-full" style={{ display:'flex', alignItems:'flex-start', gap:9, fontSize:13.5, color:'#334155', cursor:'pointer' }}>
        <input type="checkbox" checked={mustChange} onChange={e => onMustChange(e.target.checked)} style={{ marginTop:2 }} />
        <span>{t('clients.portal_pw.must_change', 'Ask them to choose their own password the first time they sign in')}</span>
      </label>
    </>
  );
}

/* Sign-in details, shown once after a password is set: copied in one go for the merchant */
function PortalCredentials({ creds }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/merchant/login`;
  const text = t('clients.portal_pw.copy_text', 'Merchant portal: {{url}}\nSign in with: {{login}}\nPassword: {{password}}',
    { url, login: creds.login, password: creds.password, interpolation: { escapeValue: false } });
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };
  const row = (label, value) => (
    <div style={{ display:'flex', justifyContent:'space-between', gap:12, padding:'9px 0', borderBottom:'1px solid #f1f5f9' }}>
      <span style={{ color:'#64748b', fontSize:13 }}>{label}</span>
      <span dir="ltr" style={{ fontWeight:700, fontSize:13.5, fontFamily: value === creds.password ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined, wordBreak:'break-all', textAlign:'end' }}>{value}</span>
    </div>
  );
  return (
    <div>
      {row(t('clients.portal_pw.sign_in_with', 'Sign in with'), creds.login)}
      {row(t('clients.portal_pw.password', 'Portal password'), creds.password)}
      <p style={{ margin:'12px 0 0', fontSize:12.5, color:'#64748b' }}>
        {creds.must_change_password
          ? t('clients.portal_pw.shown_once_change', 'Shown only now. They’ll choose their own password the first time they sign in.')
          : t('clients.portal_pw.shown_once', 'Shown only now. Send it to the merchant privately.')}
      </p>
      <button type="button" className="mf-btn mf-btn-primary" onClick={copy} style={{ width:'100%', marginTop:14, justifyContent:'center' }}>
        {copied ? <Check width={16} height={16} aria-hidden="true" /> : <Copy width={16} height={16} aria-hidden="true" />}
        {copied ? t('clients.portal_pw.copied', 'Copied') : t('clients.portal_pw.copy', 'Copy sign-in details')}
      </button>
    </div>
  );
}

/* This merchant's own delivery fees: a fixed fee per zone (or one for every zone), next to the fee
   the general pricing rules give them. Blank = the standard fee. Kept as pricing rules for the
   merchant, so every order path (dashboard, merchant portal, API, imports) charges them.
   Zone filter (Nov 23 2026, owner: "Filter by zone"): a search over the zone name, its region and city (lib/zoneSearch)
   and "Only zones with this shipper's fee". They only hide rows: every zone's fee stays in `fees` and Save fees sends
   them all. */
function MerchantFeesDialog({ client, cur, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const [data, setData] = useState(null);
  const [fees, setFees] = useState({});
  const [allZones, setAllZones] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const places = useZonePlaces();                 // zone id → { emirate, city } (the fees table has names only)
  const [search, setSearch] = useState('');
  const [ownOnly, setOwnOnly] = useState(null);  // null = every zone; else the ids that had a fee when it was turned on
  const searchRef = useRef(null);
  const ref = useModalA11y(true, onClose, { closeOnEsc: !saving });
  useEffect(() => {
    api.get(`/pricing/merchant/${client.id}`).then(r => {
      if (!r?.success) { setError(r?.message || t('clients.fees.load_failed', 'Couldn’t load the delivery fees.')); return; }
      setData(r.data);
      setFees(Object.fromEntries(r.data.zones.map(z => [z.zone_id, z.merchant ? String(z.merchant.fee) : ''])));
      setAllZones(r.data.all_zones ? String(r.data.all_zones.fee) : '');
    }).catch(() => setError(t('clients.fees.load_failed', 'Couldn’t load the delivery fees.')));
  }, [client.id]);
  // Each zone's search words (name, city, region), then the rows the search and the chip leave
  const keys = useMemo(() => new Map((data?.zones || []).map(z => [z.zone_id, zoneWords(z.zone_name, places[z.zone_id])])), [data, places]);
  const match = zoneMatcher(search);
  const shows = (z) => (!ownOnly || ownOnly.has(z.zone_id)) && (!match || match(keys.get(z.zone_id) || []));
  const rows = data ? data.zones.filter(shows) : [];
  const filtering = !!match || !!ownOnly;
  const withFee = (data?.zones || []).filter(z => (fees[z.zone_id] ?? '') !== '');
  const clearFilter = () => { setSearch(''); setOwnOnly(null); };
  const regionOf = (z) => regionUnder(z.zone_name, places[z.zone_id], lang);

  const bad = (v) => v !== '' && !(parseFloat(v) >= 0 && parseFloat(v) <= 99999);
  const save = async (e) => {
    e.preventDefault();
    if (bad(allZones) || Object.values(fees).some(bad)) {
      // A wrong fee in a row the filter hides: show every zone again so it can be seen
      if (data.zones.some(z => bad(fees[z.zone_id] ?? '') && !shows(z))) clearFilter();
      setError(t('clients.fees.bad_fee', 'Fees go from 0 to 99,999.')); return;
    }
    setSaving(true); setError('');
    const res = await api.put(`/pricing/merchant/${client.id}`, {
      all_zones: allZones === '' ? null : parseFloat(allZones),
      zones: data.zones.map(z => ({ zone_id: z.zone_id, fee: fees[z.zone_id] === '' ? null : parseFloat(fees[z.zone_id]) })),
    }).catch(() => null);
    setSaving(false);
    if (res?.success) { onSaved?.(res.changed); onClose(); }
    else setError(res?.message || t('clients.fees.save_failed', 'Couldn’t save the delivery fees. Try again.'));
  };

  const money = (v) => `${cur} ${Number(v).toFixed(2)}`.trim();
  const standard = (s) => (s?.fee == null ? '—'
    : `${money(s.fee)}${s.per_km > 0 ? ` ${t('clients.fees.plus_km', '+ {{amount}}/km', { amount: Number(s.per_km).toFixed(2) })}` : ''}`);
  const cell = { padding:'9px 10px', borderBottom:'1px solid #f1f5f9', fontSize:13.5, textAlign:'start' };
  return (
    <div className="mf-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      {/* With many zones the dialog keeps its height while the search hides rows (no jumping while typing) */}
      <div ref={ref} className="mf-modal" role="dialog" aria-modal="true" aria-labelledby="merchant-fees-title"
        style={{ maxWidth:640, height: data?.zones.length > 8 ? '92vh' : undefined }}>
        <div className="mf-header">
          <div>
            <h2 id="merchant-fees-title" className="mf-title">{t('clients.fees.title', 'Delivery fees for this merchant')}</h2>
            <p className="mf-subtitle">{[client.full_name, client.company_name].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className="mf-close" onClick={onClose} disabled={saving} title={t('common.close')} aria-label={t('common.close')}>
            <Xmark width={18} height={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="mf-divider" />
        <form onSubmit={save} className="mf-form" noValidate>
          <div className="mf-body">
            {error && <div className="mf-error" role="alert"><WarningTriangle width={16} height={16} aria-hidden="true" /> {error}</div>}
            <p style={{ margin:'0 0 12px', fontSize:13.5, color:'#475569' }}>
              {t('clients.fees.intro', 'Leave a zone blank to charge the standard fee. A fee here is used for every order of this merchant in that zone, from the dashboard, their portal, the API and imports.')}
            </p>
            {!data && !error && <div style={{ padding:20, textAlign:'center', color:'#94a3b8' }}>{t('common.loading', 'Loading…')}</div>}
            {data && (
              <>
                <label className="mf-label" htmlFor="fees-all">{t('clients.fees.all_zones', 'Same fee in every zone (optional)')}</label>
                <div className="mf-control" style={{ maxWidth:220, marginBottom:6 }}>
                  <input id="fees-all" type="number" min="0" step="0.01" inputMode="decimal" className="mf-input" dir="ltr"
                    value={allZones} onChange={e => setAllZones(e.target.value)} aria-invalid={bad(allZones) || undefined}
                    placeholder={t('clients.fees.blank_standard', 'Standard')} />
                </div>
                <p style={{ margin:'0 0 14px', fontSize:12, color:'#64748b' }}>
                  {t('clients.fees.all_zones_hint', 'Used in zones without their own fee below.')}
                </p>
                {data.zones.length === 0 ? (
                  <p style={{ fontSize:13.5, color:'#64748b' }}>{t('clients.fees.no_zones', 'No zones yet. Add zones to set a fee per zone.')}</p>
                ) : (
                  <>
                  <div className="mfz-tools" role="search">
                    <div className="mf-control mfz-search">
                      <Search className="mf-control-icon" width={17} height={17} aria-hidden="true" />
                      <input ref={searchRef} type="text" className="mf-input has-icon mfz-search-input" value={search}
                        onChange={e => setSearch(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') e.preventDefault(); // searching never saves the form
                          if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); setSearch(''); } // clears before closing
                        }}
                        placeholder={t('clients.fees.search_placeholder', 'Search zone or area')}
                        aria-label={t('clients.fees.search_label', 'Search zones')} aria-controls="merchant-fees-table"
                        enterKeyHint="search" autoComplete="off" spellCheck={false} />
                      {search && (
                        <button type="button" className="mfz-clear" onClick={() => { setSearch(''); searchRef.current?.focus(); }}
                          title={t('clients.fees.clear_search', 'Clear search')} aria-label={t('clients.fees.clear_search', 'Clear search')}>
                          <Xmark width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <button type="button" className={`mfz-chip${ownOnly ? ' on' : ''}`} aria-pressed={!!ownOnly}
                      disabled={!ownOnly && withFee.length === 0}
                      onClick={() => setOwnOnly(o => (o ? null : new Set(withFee.map(z => z.zone_id))))}>
                      {ownOnly && <Check width={14} height={14} strokeWidth={2.4} aria-hidden="true" />}
                      <span>{t('clients.fees.only_own', 'Only zones with this shipper’s fee')}</span>
                      <span className="mfz-chip-n">{ownOnly ? ownOnly.size : withFee.length}</span>
                    </button>
                    <p className="mfz-count" aria-live="polite">
                      {filtering ? t('clients.fees.showing', '{{shown}} of {{total}} zones', { shown: rows.length, total: data.zones.length }) : ''}
                    </p>
                  </div>
                  <div style={{ overflowX:'auto', border:'1px solid #e2e8f0', borderRadius:10 }}>
                    <table id="merchant-fees-table" className="mfz-table" style={{ width:'100%', borderCollapse:'collapse' }}>
                      <thead>
                        <tr style={{ background:'#f8fafc' }}>
                          <th scope="col" style={{ ...cell, fontSize:12, color:'#64748b' }}>{t('clients.fees.zone', 'Zone')}</th>
                          <th scope="col" style={{ ...cell, fontSize:12, color:'#64748b' }}>{t('clients.fees.standard', 'Standard fee')}</th>
                          <th scope="col" style={{ ...cell, fontSize:12, color:'#64748b' }}>{t('clients.fees.this_merchant', 'This merchant’s fee')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 && (
                          <tr>
                            <td colSpan={3} style={{ ...cell, textAlign:'center', color:'#64748b', padding:'22px 12px' }}>
                              <div>{t('clients.fees.no_match', 'No zone matches “{{q}}”.', { q: isolate(search.trim()) })}</div>
                              <button type="button" className="mfz-showall" onClick={() => { clearFilter(); searchRef.current?.focus(); }}>
                                {t('clients.fees.show_all', 'Show all zones')}
                              </button>
                            </td>
                          </tr>
                        )}
                        {rows.map(z => (
                          <tr key={z.zone_id}>
                            <td style={cell}>
                              <div style={{ fontWeight:700 }}>{z.zone_name}</div>
                              {regionOf(z) && <div style={{ fontSize:11.5, color:'#64748b', marginTop:1 }}>{regionOf(z)}</div>}
                              {!z.zone_active && <div style={{ fontSize:11.5, color:'#94a3b8' }}>{t('clients.fees.zone_inactive', 'Zone switched off')}</div>}
                            </td>
                            <td style={{ ...cell, color:'#475569' }} dir="ltr">{standard(z.standard)}</td>
                            <td style={cell}>
                              <input type="number" min="0" step="0.01" inputMode="decimal" className="mf-input" dir="ltr"
                                style={{ height:38, maxWidth:140 }} value={fees[z.zone_id] ?? ''}
                                onChange={e => setFees(f => ({ ...f, [z.zone_id]: e.target.value }))}
                                aria-label={t('clients.fees.fee_for_zone', 'Fee for {{zone}}', { zone: z.zone_name })}
                                aria-invalid={bad(fees[z.zone_id] ?? '') || undefined}
                                placeholder={t('clients.fees.blank_standard', 'Standard')} />
                              {z.merchant?.has_extras && (
                                <div style={{ fontSize:11.5, color:'#b45309', marginTop:3 }}>{t('clients.fees.has_extras', 'Plus the extras set in Pricing')}</div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </>
            )}
          </div>
          <div className="mf-divider" />
          <div className="mf-footer">
            <button type="button" className="mf-btn mf-btn-ghost" onClick={onClose} disabled={saving}>{t('common.cancel', 'Cancel')}</button>
            <button type="submit" className="mf-btn mf-btn-primary" disabled={saving || !data}>
              <Check width={16} height={16} aria-hidden="true" /> {saving ? t('common.saving', 'Saving…') : t('clients.fees.save', 'Save fees')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* Set or reset a merchant's portal password (also gives a merchant with only a phone their access) */
function PortalPasswordDialog({ client, onClose, onDone, initialCreds = null }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState(() => makeTempPassword());
  const [mustChange, setMustChange] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [creds, setCreds] = useState(initialCreds);
  const ref = useModalA11y(true, onClose, { closeOnEsc: !saving });
  const save = async (e) => {
    e.preventDefault();
    const bad = passwordError(password, t);
    if (bad) { setError(bad); return; }
    setSaving(true); setError('');
    const res = await api.post(`/clients/${client.id}/portal-password`, { password, must_change: mustChange }).catch(() => null);
    setSaving(false);
    if (res?.success) { setCreds({ login: res.data.login, password, must_change_password: res.data.must_change_password }); onDone?.(res.data.must_change_password); }
    else setError(res?.message || t('clients.portal_pw.failed', 'Couldn’t set the password. Try again.'));
  };
  return (
    <div className="mf-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div ref={ref} className="mf-modal" role="dialog" aria-modal="true" aria-labelledby="portal-pw-title" style={{ maxWidth:470 }}>
        <div className="mf-header">
          <div>
            <h2 id="portal-pw-title" className="mf-title">
              {creds ? t('clients.portal_pw.done_title', 'Portal sign-in details') : t('clients.portal_pw.title', 'Set portal password')}
            </h2>
            <p className="mf-subtitle">{[client.full_name, client.company_name].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className="mf-close" onClick={onClose} disabled={saving} title={t('common.close')} aria-label={t('common.close')}>
            <Xmark width={18} height={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="mf-divider" />
        {creds ? (
          <div className="mf-body"><PortalCredentials creds={creds} /></div>
        ) : (
          <form onSubmit={save} className="mf-form" noValidate>
            <div className="mf-body">
              {error && <div className="mf-error" role="alert"><WarningTriangle width={16} height={16} aria-hidden="true" /> {error}</div>}
              <p style={{ margin:'0 0 14px', fontSize:13.5, color:'#475569' }}>
                {t('clients.portal_pw.intro', 'They sign in to the merchant portal with {{login}}. Any password they had stops working.',
                  { login: client.email || client.phone, interpolation: { escapeValue: false } })}
              </p>
              <div className="mf-grid">
                <PortalPasswordFields idPrefix="portal-pw" password={password} onPassword={setPassword}
                  mustChange={mustChange} onMustChange={setMustChange} invalid={!!error} />
              </div>
            </div>
            <div className="mf-divider" />
            <div className="mf-footer">
              <button type="button" className="mf-btn mf-btn-ghost" onClick={onClose} disabled={saving}>{t('common.cancel', 'Cancel')}</button>
              <button type="submit" className="mf-btn mf-btn-primary" disabled={saving}>
                <Lock width={16} height={16} aria-hidden="true" /> {saving ? t('common.saving', 'Saving…') : t('clients.portal_pw.save', 'Set password')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ── Helpers ── */
/* Area in km² of a custom-area (polygon) zone, else null. Same maths as polygonAreaKm2 in Zones.jsx. */
const zoneAreaKm2 = (zone) => {
  let p = zone?.polygon;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return null; } }
  if (!Array.isArray(p)) return null;
  const pts = p.map(pt => (Array.isArray(pt) ? [parseFloat(pt[0]), parseFloat(pt[1])] : [parseFloat(pt?.lat), parseFloat(pt?.lng)]))
    .filter(pt => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
  if (pts.length < 3) return null;
  const lat0 = pts.reduce((s, q) => s + q[0], 0) / pts.length;
  const kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.574;
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][1] * kx) * (pts[i][0] * ky) - (pts[i][1] * kx) * (pts[j][0] * ky);
  }
  return Math.abs(a) / 2;
};

function Avatar({ name, size = 44 }) {
  const initials = name?.split(' ').slice(0,2).map(w=>w[0]?.toUpperCase()).join('') || '?';
  const hue = (name?.charCodeAt(0)||0) % 360;
  return (
    <div style={{ width:size, height:size, borderRadius:'50%',
      background:`hsl(${hue},55%,46%)`,
      color:'#fff', fontWeight:700, fontSize:size*0.36, flexShrink:0,
      display:'flex', alignItems:'center', justifyContent:'center' }}>
      {initials}
    </div>
  );
}

function StatusPill({ active }) {
  const { t } = useTranslation();
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:5,
      background:active?'#dcfce7':'#fee2e2', color:active?'#16a34a':'#dc2626',
      padding:'3px 10px', borderRadius:20, fontSize:12, fontWeight:700 }}>
      <span style={{ width:7, height:7, borderRadius:'50%', background:active?'#16a34a':'#dc2626', display:'inline-block' }} />
      {active ? t('clients.status.active') : t('clients.status.inactive')}
    </span>
  );
}

/* ── Merchant portal access badge ── */
function PortalBadge({ status }) {
  const { t } = useTranslation();
  const meta = {
    active:  { bg:'#dcfce7', color:'#16a34a', dot:'#16a34a', label: t('clients.portal.active') },
    temporary: { bg:'#e0f2fe', color:'#0369a1', dot:'#0284c7', label: t('clients.portal.temporary', 'Temporary password') },
    invited: { bg:'#fef3c7', color:'#d97706', dot:'#d97706', label: t('clients.portal.invited') },
    none:    { bg:'#f1f5f9', color:'#94a3b8', dot:'#cbd5e1', label: t('clients.portal.none') },
  }[status] || null;
  if (!meta) return null;
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:4,
      background:meta.bg, color:meta.color, padding:'2px 8px', borderRadius:20,
      fontSize:11, fontWeight:700 }}>
      <span style={{ width:6, height:6, borderRadius:'50%', background:meta.dot, display:'inline-block' }} />
      {meta.label}
    </span>
  );
}

/* ── Step indicator ── */
function StepBar({ current, steps }) {
  const { t } = useTranslation();
  return (
    <ol className="mf-steps" aria-label={t('clients.modal.step_of', { step: current, total: steps.length })}>
      {steps.map(s => {
        const state = current > s.num ? 'done' : current === s.num ? 'active' : 'todo';
        return (
          <li key={s.num} className={`mf-step is-${state}`} aria-current={state === 'active' ? 'step' : undefined}>
            <span className="mf-step-dot" aria-hidden="true">
              {state === 'done' ? <Check width={20} height={20} strokeWidth={2.4} /> : s.num}
            </span>
            <span className="mf-step-label">{s.title}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* Field label: drops a translated trailing "*" and draws the required mark itself */
function FieldLabel({ htmlFor, children, required }) {
  return (
    <label htmlFor={htmlFor} className="mf-label">
      {String(children).replace(/\s*\*\s*$/, '')}
      {required && <span className="mf-req" aria-hidden="true">*</span>}
    </label>
  );
}

/* ── Nominatim address search dropdown ── */
function AddressSearch({ onSelect }) {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const [q, setQ] = React.useState('');
  const [results, setResults] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [searchError, setSearchError] = React.useState(false);
  const timer = React.useRef(null);
  const wrapRef = React.useRef(null);

  React.useEffect(() => {
    const handler = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const search = (val) => {
    setQ(val);
    setSearchError(false);
    clearTimeout(timer.current);
    if (!val.trim() || val.length < 3) { setResults([]); setOpen(false); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(val)}&format=json&addressdetails=1&limit=6`, { headers: { 'Accept-Language': 'en' } });
        const data = await res.json();
        setResults(data);
        setOpen(data.length > 0);
      } catch { setResults([]); setOpen(false); setSearchError(true); }
      setLoading(false);
    }, 400);
  };

  const pick = (item) => {
    onSelect({
      lat: parseFloat(item.lat).toFixed(7),
      lng: parseFloat(item.lon).toFixed(7),
      display: item.display_name,
      address: item.address,
    });
    setQ(item.display_name.split(',').slice(0,2).join(','));
    setOpen(false);
  };

  return (
    <div ref={wrapRef} style={{ position:'relative' }}>
      <label htmlFor="client-address-search" className="mf-label">
        {t('clients.search_location')}
      </label>
      <div style={{ position:'relative' }}>
        <input
          id="client-address-search"
          className="mf-input has-trail"
          value={q}
          onChange={e => search(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          onKeyDown={e => {
            // Enter picks the top match instead of submitting the merchant form
            if (e.key === 'Enter') { e.preventDefault(); if (open && results[0]) pick(results[0]); }
            else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
          }}
          placeholder={t("clients.search_address_placeholder")}
        />
        <div aria-hidden="true" style={{ position:'absolute', [isRTL?'left':'right']:10, top:'50%', transform:'translateY(-50%)', color:'#94a3b8', pointerEvents:'none' }}>
          {loading ? <Clock width={14} height={14} strokeWidth={2} /> : <Search width={14} height={14} strokeWidth={2} />}
        </div>
        {q && (
          <button type="button" onClick={() => { setQ(''); setResults([]); setOpen(false); setSearchError(false); }}
            title={t('clients.clear_address_search', 'Clear address search')}
            aria-label={t('clients.clear_address_search', 'Clear address search')}
            style={{ position:'absolute', [isRTL?'left':'right']:30, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', cursor:'pointer', color:'#94a3b8', fontSize:16, padding:0, lineHeight:1 }}>
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      {searchError && (
        <div role="alert" style={{ fontSize:12, color:'#dc2626', marginTop:6 }}>
          {t('clients.address_search_failed', 'Address search is unavailable right now. You can drop the pin on the map or type the address manually.')}
        </div>
      )}
      {open && results.length > 0 && (
        <div style={{ position:'absolute', top:'100%', left:0, right:0, zIndex:2000, background:'#fff',
          borderRadius:12, boxShadow:'0 8px 32px rgba(0,0,0,0.15)', border:'1px solid #e2e8f0', marginTop:4, maxHeight:260, overflowY:'auto' }}>
          {results.map((r, i) => {
            const title = [r.address?.road, r.address?.suburb, r.address?.city || r.address?.town].filter(Boolean).join(', ') || r.display_name.split(',')[0];
            const sub = r.display_name;
            return (
              <button key={i} type="button" onClick={() => pick(r)}
                style={{ display:'flex', alignItems:'flex-start', gap:10, width:'100%', padding:'11px 14px', border:'none', background:'none',
                  cursor:'pointer', textAlign: isRTL ? 'right' : 'left', borderBottom: i < results.length-1 ? '1px solid #f1f5f9':'none' }}
                onMouseEnter={e => e.currentTarget.style.background='#f8fafc'}
                onMouseLeave={e => e.currentTarget.style.background='none'}>
                <span style={{ color:'#f97316', flexShrink:0, marginTop:2 }}><MapPin width={14} height={14} /></span>
                <div>
                  <div style={{ fontWeight:600, fontSize:13, color:'#1e293b' }}>{title}</div>
                  <div style={{ fontSize:11, color:'#94a3b8', marginTop:2, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', maxWidth:480 }}>{sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── Tiny Leaflet location picker (CDN-injected) ── */
// home: where the map opens without a pin, the company's pin or country (release 1.8e: no Dubai default)
function LocationPickerMap({ lat, lng, onPick, home }) {
  const divRef = React.useRef(null);
  const mapObj = React.useRef(null);

  React.useEffect(() => {
    const initMap = () => {
      if (mapObj.current || !divRef.current) return;
      const L = window.L;
      const center = (lat && lng) ? [parseFloat(lat), parseFloat(lng)] : home;
      // Scrolling the form over the map zoomed the map instead (Credit Limit and Internal Notes below
      // were easy to miss): the wheel zooms only after a click on the map, until the pointer leaves it
      const map = L.map(divRef.current, { zoomControl: true, scrollWheelZoom: false }).setView(center, 13);
      map.on('focus click', () => map.scrollWheelZoom.enable());
      map.on('mouseout blur', () => map.scrollWheelZoom.disable());
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OSM', maxZoom: 19,
      }).addTo(map);
      const icon = L.divIcon({ html: '<div style="width:22px;height:22px;background:#f97316;border:3px solid #fff;border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,0.3)"></div>', className:'', iconAnchor:[11,11] });
      const marker = L.marker(center, { draggable: true, icon }).addTo(map);
      marker.on('dragend', e => { const p = e.target.getLatLng(); onPick(p.lat.toFixed(7), p.lng.toFixed(7)); });
      map.on('click', e => { marker.setLatLng(e.latlng); onPick(e.latlng.lat.toFixed(7), e.latlng.lng.toFixed(7)); });
      mapObj.current = { map, marker };
    };

    if (!document.getElementById('lf-css')) {
      const l = document.createElement('link'); l.id='lf-css'; l.rel='stylesheet';
      l.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(l);
    }
    if (!document.getElementById('lf-zoom-spacing')) {
      const s = document.createElement('style'); s.id='lf-zoom-spacing';
      s.textContent = '.leaflet-control-zoom { display: flex; flex-direction: column; gap: 8px; } .leaflet-control-zoom-in, .leaflet-control-zoom-out { margin: 0 !important; }';
      document.head.appendChild(s);
    }
    if (window.L) { initMap(); }
    else {
      const s = document.createElement('script'); s.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = initMap; document.head.appendChild(s);
    }
    return () => { if (mapObj.current) { mapObj.current.map.remove(); mapObj.current = null; } };
  }, []);

  React.useEffect(() => {
    if (!mapObj.current || !lat || !lng) return;
    const { map, marker } = mapObj.current;
    const pos = [parseFloat(lat), parseFloat(lng)];
    marker.setLatLng(pos); map.setView(pos, 14, { animate: true });
  }, [lat, lng]);

  return <div ref={divRef} style={{ height:200, borderRadius:10, border:'1px solid #e2e8f0', marginTop:8, background:'#f1f5f9' }} />;
}

/* ── Main component ── */
/* The sign up link lives in the Add merchant sheet's box since release 1.8e (Invite by link opens the sheet there) */

export default function Clients() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const { tenant, user } = useContext(AuthContext);
  const cur = tenant?.currency || ''; // the company's own currency, never a made up one
  // The company's dial code and map centre (release 1.8e: no +971 or Dubai default)
  const homeCode = getPhoneCodeForCountry(tenant?.country);
  const home = getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng);
  const isAdmin = user?.role === 'admin'; // pricing (merchant fees) is admin only
  const navigate = useNavigate();
  // /clients/:id is one merchant's profile (release 1.8b, Figma M2); it replaced the drawer
  const { id: profileId } = useParams();
  // ?search=<name>&id=<id> deep links (command palette) seed the search and open that merchant
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkId = searchParams.get('id');
  const deepLinkSearch = searchParams.get('search');
  const [search,        setSearch]        = useState(() => deepLinkSearch || '');

  const [showForm,      setShowForm]      = useState(false);
  const [step,          setStep]          = useState(1);
  const [selected,      setSelected]      = useState(null);
  const [saving,        setSaving]        = useState(false);
  const [formError,     setFormError]     = useState('');
  const [invalidField,  setInvalidField]  = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [invitingId, setInvitingId] = useState(null);
  const [portalPwFor, setPortalPwFor] = useState(null); // { client, creds? }: the set-password dialog
  const [feesFor, setFeesFor] = useState(null);         // the merchant whose delivery fees are open
  const [form, setForm] = useState(emptyForm);
  const [phoneCode, setPhoneCode] = useState(homeCode);
  const [phoneAltCode, setPhoneAltCode] = useState(homeCode);
  const latestFormRef = useRef(form);
  latestFormRef.current = form;
  const set = (k, v) => {
    // The zone's centre is only a starting pin: a pin already placed stays where it is
    const z = k === 'zone_id' ? zones.find(z => String(z.id) === String(v)) : null;
    const pinZone = z && z.center_lat && z.center_lng && !(latestFormRef.current.latitude && latestFormRef.current.longitude);
    setForm(p => (pinZone
      ? { ...p, [k]: v, latitude: String(z.center_lat), longitude: String(z.center_lng) }
      : { ...p, [k]: v }));
    if (pinZone) lookUpPinAddress(z.center_lat, z.center_lng);
  };

  /* A pin set without a search result (Use Zone Center, My GPS, a map click or drag): the address
     follows the pin, looked up from the map. Before, only the coordinates changed and the merchant
     was saved with a blank location. A newer pin overtakes a lookup still on its way. */
  const pinSeqRef = React.useRef(0);
  const lookUpPinAddress = async (lat, lng) => {
    const seq = ++pinSeqRef.current;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${lat}&lon=${lng}`, { headers: { 'Accept-Language': 'en' } });
      const data = r.ok ? await r.json() : null;
      if (seq !== pinSeqRef.current || !data || data.error) return;
      const { line1, area, city } = addressPartsFromOsm(data.address, data.display_name);
      setForm(p => ({ ...p, address_line1: line1, area, city }));
    } catch { /* the pin stays; the search box can still fill the address */ }
  };
  const setPin = (lat, lng) => {
    setForm(p => ({ ...p, latitude: String(lat), longitude: String(lng) }));
    lookUpPinAddress(lat, lng);
  };

  /* ── Toast ── */
  const { toasts, showToast } = useToast();

  /* ── Steps with translations ── */
  const STEPS = [
    { num:1, title: t('clients.steps.step_1_title'),     desc: t('clients.steps.step_1_desc') },
    { num:2, title: t('clients.steps.step_2_title'),  desc: t('clients.steps.step_2_desc') },
    { num:3, title: t('clients.steps.step_3_title'), desc: t('clients.steps.step_3_desc') },
  ];

  /* ── Zones ── */
  const [zones, setZones] = useState([]);
  useEffect(() => {
    api.get('/zones').then(r => { if (r.success) setZones(r.data || []); });
  }, []);

  // The list is MerchantsList (release 1.8a, Figma M1): a change made on this page reloads it
  const [listKey, setListKey] = useState(0);
  const [listQuery, setListQuery] = useState({});
  const fetchClients = useCallback(() => setListKey(k => k + 1), []);
  // The Add merchant sheet (release 1.8e, Figma M6): 'add', or 'link' to open it at its sign up box (Invite by link).
  // Its box shows the sign ups waiting for an OK from the list's answer (MerchantsList onData)
  const [sheet, setSheet] = useState(null);
  const [signups, setSignups] = useState(null);
  const keepSignups = useCallback((d) => setSignups(d?.signups || null), []);

  /* Deep link: apply ?search=, open ?id=, then clean the URL */
  useEffect(() => {
    if (deepLinkSearch == null && !deepLinkId) return;
    if (deepLinkSearch != null) setSearch(deepLinkSearch);
    if (deepLinkId) { navigate(`/clients/${encodeURIComponent(deepLinkId)}`, { replace: true }); return; }
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkId, deepLinkSearch]);

  const openEdit = (c, e) => {
    e?.stopPropagation();
    setSelected(c);
    // Extract phone code from stored phone number (e.g. "+971501234567" → code="+971", number="501234567")
    let pCode = homeCode, pNum = c.phone || '';
    let paCode = homeCode, paNum = c.phone_alt || '';
    const extractCode = (phone) => {
      if (!phone) return [homeCode, ''];
      // Longest known dial code first, so "+971509…" splits as +971 / 509… (not +9715 / 09…)
      const known = PHONE_CODES.map(c => c.code).sort((a, b) => b.length - a.length).find(c => phone.startsWith(c));
      if (known) return [known, phone.slice(known.length)];
      const m = phone.match(/^(\+\d{1,3})(.*)/);
      return m ? [m[1], m[2]] : [homeCode, phone];
    };
    [pCode, pNum] = extractCode(c.phone);
    [paCode, paNum] = extractCode(c.phone_alt);
    setPhoneCode(pCode); setPhoneAltCode(paCode);
    // The plan comes as stored (JSON text) or read (an object); the form holds { days, weekdays, from, to }. Empty
    // columns come as null (a merchant added with only a phone has no email): the form's fields hold text
    const txt = (v) => (v == null ? '' : String(v));
    // The business and the contact person as the profile reads them (Settings › Details, release 1.8e review): a merchant
    // added with no contact person keeps the business name in full_name, and company_name holds it only beside a contact
    const fn = txt(c.full_name).trim(), co = txt(c.company_name).trim();
    setForm({ ...emptyForm, ...c,
      company_name: co || fn, full_name: co && co !== fn ? fn : '', email: txt(c.email), notes: txt(c.notes),
      address_line1: txt(c.address_line1), area: txt(c.area), city: txt(c.city), emirate: txt(c.emirate),
      zone_id: c.zone_id ?? '', latitude: c.latitude ?? '', longitude: c.longitude ?? '', credit_limit: c.credit_limit ?? '',
      phone: pNum, phone_alt: paNum,
      business_kind: c.business_kind || '', payout_method: c.payout_method || '', pickup_plan: readPickupPlan(c.pickup_plan) });
    setFormError(''); setInvalidField(''); setStep(1);
    setShowForm(true);
  };
  // Adding a merchant is the M6 sheet since release 1.8e: this form edits one

  const closeForm = () => { if (!saving) setShowForm(false); };
  const formRef = useModalA11y(showForm, closeForm, { closeOnEsc: !saving });

  /* validate current step before going next; flags the first bad field */
  const validateStep = () => {
    const fail = (field, msg) => {
      setFormError(msg); setInvalidField(field);
      requestAnimationFrame(() => document.getElementById(field)?.focus());
      return false;
    };
    if (step === 1) {
      const val = (v) => String(v ?? '').trim();
      const email = val(form.email);
      if (!val(form.company_name)) return fail('client-company', t('orders.quick_merchant.name_needed', 'Type the business name.'));
      if (!val(form.phone))     return fail('client-phone', t('clients.validation.phone_required'));
      if (!isValidPhone(`${phoneCode}${form.phone}`, form.phone)) return fail('client-phone', t('validation.phone_length'));
      if (val(form.phone_alt) && !isValidPhone(`${phoneAltCode}${form.phone_alt}`, form.phone_alt)) return fail('client-phone-alt', t('validation.phone_length'));
      // A portal invite goes by email, so it is required for that choice only (a merchant given a
      // password signs in with their mobile)
      if (!selected && form.portal_access === 'invite' && !email) return fail('client-email', t('clients.validation.email_required_invite', 'Add an email to send the portal invite, or choose another way in below'));
      if (email && !isValidEmail(email)) return fail('client-email', t('validation.email_invalid'));
      if (!selected && form.portal_access === 'password') {
        const bad = passwordError(form.portal_password, t);
        if (bad) return fail('client-portal-password', bad);
      }
    }
    setFormError(''); setInvalidField('');
    return true;
  };

  const nextStep = (e) => { e?.preventDefault(); e?.stopPropagation(); if (validateStep()) setStep(s => Math.min(s + 1, STEPS.length)); };
  const prevStep = (e) => { e?.preventDefault(); e?.stopPropagation(); setFormError(''); setInvalidField(''); setStep(s => Math.max(s - 1, 1)); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (step !== STEPS.length) { nextStep(); return; } // Enter on an earlier step moves on instead of saving
    // Pickup times the server would refuse (400 BAD_PICKUP_PLAN), said on the step that has them
    const planErr = selected ? pickupPlanError(t, form.pickup_plan) : '';
    if (planErr) {
      setFormError(planErr); setInvalidField('client-plan');
      requestAnimationFrame(() => document.querySelector('#client-plan button')?.focus());
      return;
    }
    setSaving(true); setFormError('');
    const { portal_access, portal_password, must_change, ...fields } = form;
    // Saved as the M6 sheet saves them: with no contact person the business name goes in full_name and company_name is
    // empty, so the profile reads the same business and contact person back
    const business = String(form.company_name ?? '').trim(), contact = String(form.full_name ?? '').trim();
    const payload = {
      ...fields,
      phone: form.phone ? `${phoneCode}${form.phone}` : '',
      phone_alt: form.phone_alt ? `${phoneAltCode}${form.phone_alt}` : '',
      // What they sell, Pickup times and Paid by (release 1.8e); no days chosen clears the plan
      ...(selected ? { full_name: contact || business, company_name: contact ? business : null,
        business_kind: form.business_kind || null, pickup_plan: pickupPlanBody(form.pickup_plan), payout_method: form.payout_method || null } : {}),
      // New merchant: invite email, a password now, or no portal access yet
      ...(selected ? {} : portal_access === 'password'
        ? { portal_access: 'password', portal_password, must_change }
        : { invite: portal_access === 'invite' }),
    };
    try {
      const res = selected
        ? await api.put(`/clients/${selected.id}`, payload)
        : await api.post('/clients', payload);
      if (res.success) {
        if (selected) {
          showToast(t('clients.toast.updated'));
        } else if (res.credentials) {
          // Shown once: the sign-in details to pass on to the merchant
          setPortalPwFor({ client: res.data, creds: { ...res.credentials, password: res.credentials.password || portal_password } });
          showToast(t('clients.toast.created_password', 'Merchant created with a portal password'));
        } else if (portal_access === 'password') {
          showToast(`${t('clients.toast.created')} — ${t('clients.portal_pw.failed_on_create', 'The portal password wasn’t set: use “Set portal password” in their details.')}`, 'warning');
        } else if (res.invite?.invited) {
          showToast(t('clients.toast.created_invited', { email: payload.email }));
        } else if (res.invite?.reason === 'email_in_use') {
          showToast(`${t('clients.toast.created')} — ${t('clients.toast.invite_email_in_use', 'That email is already linked to another account; invite was not sent.')}`, 'warning');
        } else {
          showToast(t('clients.toast.created'));
        }
        setShowForm(false); setSelected(null);
        fetchClients();
      } else { setFormError(res.message || t('clients.toast.save_failed')); }
    } catch {
      setFormError(t('clients.toast.save_failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleInvite = async (c, e) => {
    e?.stopPropagation();
    if (invitingId) return;
    setInvitingId(c.id);
    try {
      const res = await api.post(`/clients/${c.id}/invite`, {});
      if (res.success) {
        showToast(t('clients.toast.invite_sent', { email: c.email }));
        fetchClients();
      } else {
        showToast(res.message || t('clients.toast.invite_failed'), 'error');
      }
    } catch {
      showToast(t('clients.toast.invite_failed'), 'error');
    } finally {
      setInvitingId(null);
    }
  };

  const handleToggle = async (c, e) => {
    e?.stopPropagation();
    const newActive = !c.is_active;
    try {
      // The record's pickup plan is its stored text: left out, it stays as it is (release 1.8e)
      const res = await api.put(`/clients/${c.id}`, { ...c, pickup_plan: undefined, is_active: newActive });
      if (res.success) {
        showToast(newActive ? t('clients.toast.activated', { name: c.full_name }) : t('clients.toast.deactivated', { name: c.full_name }));
        fetchClients();
      } else {
        showToast(res.message || t('clients.toast.status_update_failed'), 'error');
      }
    } catch {
      showToast(t('clients.toast.status_update_failed'), 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm || deleting) return;
    const { id, full_name: name } = deleteConfirm;
    setDeleting(true);
    try {
      const res = await api.delete(`/clients/${id}`);
      if (res.success !== false) {
        showToast(t('clients.toast.deactivated', { name }));
        fetchClients();
      } else {
        showToast(res.message || t('clients.toast.deactivate_failed'), 'error');
      }
    } catch {
      showToast(t('clients.toast.deactivate_failed'), 'error');
    } finally {
      setDeleting(false);
      setDeleteConfirm(null);
    }
  };

  const exportCSV = async () => {
    setExporting(true);
    // The list's own filters (MerchantsList): search, type, and the Not active tab
    const params = new URLSearchParams({ limit: 50000, export: '1' });
    if (listQuery.search) params.set('search', listQuery.search);
    if (listQuery.type)   params.set('type', listQuery.type);
    if (listQuery.tab === 'inactive') params.set('active', '0');
    let res;
    try { res = await api.get(`/clients?${params}`); }
    catch { res = { success: false }; }
    setExporting(false);
    if (!res.success) { showToast(t('clients.toast.export_failed'), 'error'); return; }
    const filtered = res.data || [];
    const headers = ['ID','Name','Company','Type','Phone','Email','City','Orders','Delivered','Credit Limit','Status'];
    const rows = filtered.map(c => [
      c.id, c.full_name, c.company_name||'', TYPE_META[c.type]?.label||c.type,
      c.phone, c.email||'', c.city||'',
      c.total_orders||0, c.delivered_orders||0, c.credit_limit||0,
      c.is_active?'Active':'Inactive',
    ]);
    const csv = [headers, ...rows].map(r => r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
    a.download = `clients-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
  };


  /* ── Render ── */
  return (
    <div className={profileId ? 'mpf-page' : 'page-container'}>

      {profileId ? (
        <MerchantProfile id={profileId} reloadKey={listKey} isAdmin={isAdmin} invitingId={invitingId}
          onEdit={(c) => openEdit(c)} onToggle={(c) => handleToggle(c)} onInvite={(c) => handleInvite(c)}
          onPortal={(c) => setPortalPwFor({ client: c })} onFees={(c) => setFeesFor(c)} onToast={(m) => showToast(m)} />
      ) : (<>
      {/* Page header (release 1.8a, Figma M1) */}
      <div className="mrl-head">
        <div>
          <h2>{t('clients.page.title')}</h2>
          <p>{t('merchantsList.subtitle', 'The businesses you deliver for: prices, pickups, money and their portal, in one place')}</p>
        </div>
        <div className="mrl-head-actions">
          <button type="button" className="mrl-btn" onClick={exportCSV} disabled={exporting}>
            <Download width={15} height={15} aria-hidden="true" /> {exporting ? t('clients.button.exporting') : t('merchantsList.export', 'Export')}
          </button>
          <button type="button" className="mrl-btn" onClick={() => navigate('/dispatch?import=merchants')}>
            <Upload width={15} height={15} aria-hidden="true" /> {t('merchantsList.import', 'Import')}
          </button>
          {tenant?.slug && (
            <button type="button" className="mrl-btn" aria-haspopup="dialog" onClick={() => setSheet('link')}>
              {t('merchantsList.invite_link', 'Invite by link')}
            </button>
          )}
          <button type="button" className="mrl-btn primary" aria-haspopup="dialog" onClick={() => setSheet('add')}>
            <Plus width={16} height={16} aria-hidden="true" /> {t('merchantsList.add', 'Add merchant')}
          </button>
        </div>
      </div>

      <MerchantsList onOpen={(r) => navigate(`/clients/${r.id}`)} reloadKey={listKey} seedSearch={search} onQuery={setListQuery} onData={keepSignups} />
      </>)}

      {/* ── Add a merchant (release 1.8e, Figma M6): from Add merchant, or at its sign up box from Invite by link ── */}
      <AddMerchantSheet open={!!sheet} focusBox={sheet === 'link'} signups={signups}
        onClose={() => setSheet(null)} onAdded={() => fetchClients()} />

      {/* ── This merchant's delivery fees per zone ── */}
      {feesFor && (
        <MerchantFeesDialog client={feesFor} cur={cur} onClose={() => setFeesFor(null)}
          onSaved={(changed) => { showToast(changed ? t('clients.fees.saved', 'Delivery fees saved') : t('clients.fees.unchanged', 'Nothing to change')); if (changed) fetchClients(); }} />
      )}

      {/* ── Portal password: set / reset, or the sign-in details right after creating ── */}
      {portalPwFor && (
        <PortalPasswordDialog client={portalPwFor.client} initialCreds={portalPwFor.creds || null}
          onClose={() => setPortalPwFor(null)}
          onDone={() => fetchClients()} />
      )}

      {/* ── Multi-Step Form Modal ── */}
      {showForm && (
        <div className="mf-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeForm(); }}>
          <div ref={formRef} className="mf-modal" role="dialog" aria-modal="true"
            aria-labelledby="client-form-title" aria-describedby="client-form-subtitle">

            {/* Modal Header */}
            <div className="mf-header">
              <div>
                <h2 id="client-form-title" className="mf-title">
                  {selected ? t('clients.modal.edit_title') : t('clients.modal.create_title', 'Create New Merchant')}
                </h2>
                <p id="client-form-subtitle" className="mf-subtitle">
                  {selected
                    ? t('clients.modal.edit_subtitle', 'Update this merchant’s details.')
                    : t('clients.modal.new_subtitle', 'Add a new merchant to your platform.')}
                </p>
              </div>
              <button type="button" className="mf-close" onClick={closeForm}
                title={t('common.close')} aria-label={t('common.close')}>
                <Xmark width={18} height={18} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>

            <StepBar current={step} steps={STEPS} />
            <div className="mf-divider" />

            <form onSubmit={handleSubmit} className="mf-form" noValidate>
              <div className="mf-body">
                {formError && (
                  <div className="mf-error" role="alert">
                    <WarningTriangle width={16} height={16} aria-hidden="true" /> {formError}
                  </div>
                )}

                {/* ── Step 1: Basic Info ── */}
                {step === 1 && (
                  <div className="mf-grid">
                    {/* Business name and contact person as the M6 sheet and Settings › Details have them (release 1.8e) */}
                    <div className="mf-full">
                      <FieldLabel htmlFor="client-company" required>{t('merchantProfile.business', 'Business name')}</FieldLabel>
                      <div className="mf-control">
                        <Building className="mf-control-icon" width={18} height={18} aria-hidden="true" />
                        <input id="client-company" className="mf-input has-icon" required autoFocus
                          value={form.company_name} onChange={e=>set('company_name',e.target.value)}
                          aria-invalid={invalidField === 'client-company' || undefined}
                          autoComplete="organization" placeholder={t('clients.form.company_placeholder')} />
                      </div>
                    </div>
                    <div className="mf-full">
                      <FieldLabel htmlFor="client-full-name">{t('signupOk.contact_person', 'Contact person')}</FieldLabel>
                      <div className="mf-control">
                        <User className="mf-control-icon" width={18} height={18} aria-hidden="true" />
                        <input id="client-full-name" className="mf-input has-icon"
                          value={form.full_name} onChange={e=>set('full_name',e.target.value)}
                          autoComplete="name" placeholder={t('clients.form.full_name_placeholder')} />
                      </div>
                    </div>
                    <div>
                      <FieldLabel htmlFor="client-phone" required>{t('clients.form.phone')}</FieldLabel>
                      <PhoneInputShared
                        id="client-phone"
                        value={form.phone}
                        onChange={v => set('phone', v)}
                        phoneCode={phoneCode}
                        onPhoneCodeChange={setPhoneCode}
                        placeholder={t('clients.form.phone_placeholder')}
                        required
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="client-phone-alt">{t("clients.form.alternate_phone")}</FieldLabel>
                      <PhoneInputShared
                        id="client-phone-alt"
                        value={form.phone_alt}
                        onChange={v => set('phone_alt', v)}
                        phoneCode={phoneAltCode}
                        onPhoneCodeChange={setPhoneAltCode}
                        placeholder={t('clients.form.optional')}
                      />
                    </div>
                    <div className="mf-full">
                      <FieldLabel htmlFor="client-email" required={!selected && form.portal_access === 'invite'}>{t('clients.form.email')}</FieldLabel>
                      <div className="mf-control">
                        <Mail className="mf-control-icon" width={18} height={18} aria-hidden="true" />
                        <input id="client-email" type="email" className="mf-input has-icon" dir="ltr"
                          required={!selected && form.portal_access === 'invite'} value={form.email} onChange={e=>set('email',e.target.value)}
                          aria-invalid={invalidField === 'client-email' || undefined}
                          autoComplete="email" placeholder={t('clients.form.email_placeholder')} />
                      </div>
                    </div>
                    {/* New merchant: how they get into the merchant portal */}
                    {!selected && (
                      <fieldset className="mf-full" style={{ border:'none', margin:0, padding:0, minWidth:0 }}>
                        <legend className="mf-label" style={{ padding:0 }}>{t('clients.portal_pw.access_title', 'Merchant portal access')}</legend>
                        <div role="radiogroup" style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(150px, 1fr))', gap:8 }}>
                          {[
                            ['invite', t('clients.portal_pw.access_invite', 'Email an invite link'), t('clients.portal_pw.access_invite_desc', 'They choose their password')],
                            ['password', t('clients.portal_pw.access_password', 'Set a password now'), t('clients.portal_pw.access_password_desc', 'Signs in with email or mobile')],
                            ['none', t('clients.portal_pw.access_none', 'No access yet'), t('clients.portal_pw.access_none_desc', 'Add it later from their details')],
                          ].map(([key, label, desc]) => {
                            const on = form.portal_access === key;
                            return (
                              <label key={key} style={{ display:'flex', gap:8, alignItems:'flex-start', padding:'10px 12px', borderRadius:10, cursor:'pointer',
                                border:`1.5px solid ${on ? '#f97316' : '#e2e8f0'}`, background: on ? '#fff7ed' : '#fff' }}>
                                <input type="radio" name="client-portal-access" value={key} checked={on} style={{ marginTop:3 }}
                                  onChange={() => setForm(p => ({ ...p, portal_access: key,
                                    portal_password: key === 'password' && !p.portal_password ? makeTempPassword() : p.portal_password }))} />
                                <span>
                                  <span style={{ display:'block', fontWeight:700, fontSize:13.5, color:'#0f172a' }}>{label}</span>
                                  <span style={{ display:'block', fontSize:12, color:'#64748b', marginTop:2 }}>{desc}</span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    )}
                    {!selected && form.portal_access === 'password' && (
                      <PortalPasswordFields idPrefix="client-portal" password={form.portal_password}
                        onPassword={v => set('portal_password', v)} mustChange={form.must_change}
                        onMustChange={v => set('must_change', v)} invalid={invalidField === 'client-portal-password'} />
                    )}
                  </div>
                )}

                {/* ── Step 2: Business Info ── */}
                {step === 2 && (
                  <div className="mf-grid">
                    <div>
                      <FieldLabel htmlFor="client-type">{t("clients.client_type")}</FieldLabel>
                      <select id="client-type" className="mf-input" value={form.type} onChange={e=>set('type',e.target.value)}>
                        {Object.entries(TYPE_META).map(([t,m]) => <option key={t} value={t}>{m.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <FieldLabel htmlFor="client-category">{t("clients.business_category")}</FieldLabel>
                      <select id="client-category" className="mf-input" value={form.client_category} onChange={e=>set('client_category',e.target.value)}>
                        {CATEGORIES.map(c => <option key={c} value={c}>{c.charAt(0).toUpperCase()+c.slice(1)}</option>)}
                      </select>
                    </div>
                    {/* What they sell (release 1.8e, the M6 kinds): a change here keeps their price type above */}
                    <div className="mf-full">
                      <FieldLabel htmlFor="client-kind">{t('addMerchant.what_they_sell', 'What they sell')}</FieldLabel>
                      <select id="client-kind" className="mf-input" value={form.business_kind || ''} onChange={e=>set('business_kind',e.target.value)}>
                        <option value="">{t('settings.not_set', 'Not set')}</option>
                        {BUSINESS_KINDS.map(k => <option key={k} value={k}>{kindLabel(t, k)}</option>)}
                      </select>
                    </div>
                    <div className="mf-full">
                      <FieldLabel htmlFor="client-zone">{t("clients.delivery_zone")}</FieldLabel>
                      <select id="client-zone" className="mf-input" value={form.zone_id} onChange={e=>set('zone_id',e.target.value)}>
                        <option value="">{t('clients.form.select_zone')}</option>
                        {zones.map(z => (
                            <option key={z.id} value={z.id}>
                              {z.name}{z.city ? ` · ${z.city}` : ''}
                            </option>
                          ))}
                      </select>
                      {form.zone_id && (() => {
                        const z = zones.find(zz => String(zz.id) === String(form.zone_id));
                        const area = z ? zoneAreaKm2(z) : null; // custom-area zones have no meaningful radius
                        return z ? (
                          <div className="mf-hint">
                            <span>{area != null
                              ? t('clients.form.zone_area', { area: area.toFixed(area < 10 ? 2 : 1), defaultValue: 'Area: ≈ {{area}} km²' })
                              : t('clients.form.zone_radius', { radius: z.radius ? `${(z.radius/1000).toFixed(1)}` : 'N/A' })}</span>
                            <span>{t('clients.form.base_fee', { fee: z.base_delivery_fee || 0 })}</span>
                            <span>{t('clients.form.estimated_time', { time: z.estimated_minutes || '—' })}</span>
                          </div>
                        ) : null;
                      })()}
                    </div>
                  </div>
                )}

                {/* ── Step 3: Address & Settings ── */}
                {step === 3 && (() => {
                  const zoneData = form.zone_id ? zones.find(z => String(z.id) === String(form.zone_id)) : null;
                  // A sign up waiting for an OK, or declined: OK or Decline first, never this switch (release 1.8e, D148)
                  const approval = selected?.approval?.state || selected?.approval || 'approved';
                  return (
                    <div className="mf-grid">
                      {/* Active Toggle at Top */}
                      {approval === 'approved' && (
                      <div className="mf-full" style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'14px 16px', background:'#f0fdf4', borderRadius:10, border:'1px solid #dcfce7' }}>
                        <label htmlFor="client-form-is-active" style={{ fontSize:14, fontWeight:700, color:'#16a34a', margin:0, cursor:'pointer', userSelect:'none' }}>
                          {t("clients.active_status")}
                        </label>
                        <button type="button" id="client-form-is-active" role="switch"
                          aria-checked={!!form.is_active}
                          title={t("clients.active_status")}
                          onClick={() => set('is_active', !form.is_active)}
                          style={{
                            position:'relative', width:52, height:28, borderRadius:99, border:'none',
                            background: form.is_active ? '#16a34a' : '#cbd5e1', cursor:'pointer',
                            transition:'background 0.3s',
                            padding:0, display:'flex', alignItems:'center',
                            boxShadow: form.is_active ? '0 0 0 3px rgba(22,163,74,0.1)' : 'none'
                          }}>
                          <span aria-hidden="true" style={{
                            position:'absolute', [isRTL?'right':'left']: form.is_active ? '26px' : '2px',
                            width:24, height:24, background:'#fff', borderRadius:'50%',
                            transition: isRTL ? 'right 0.3s' : 'left 0.3s', boxShadow:'0 2px 4px rgba(0,0,0,0.1)'
                          }} />
                        </button>
                      </div>
                      )}

                      {/* Search Location + auto-fill address fields */}
                      <div className="mf-full">
                        <AddressSearch onSelect={({ lat, lng, display, address }) => {
                          pinSeqRef.current++; // a lookup for an earlier pin must not overwrite this result
                          // Street from the result's own fields: its first two parts were the area and city
                          // again, saved as "Musaffah Industrial Area, Musaffah, Musaffah Industrial Area, Musaffah"
                          const { line1, area, city } = addressPartsFromOsm(address, display);
                          setForm(p => ({ ...p, latitude: lat, longitude: lng, address_line1: line1, area, city }));
                        }} />
                      </div>

                      {/* Map — pick or adjust pin */}
                      <div className="mf-full">
                        <LocationPickerMap
                          lat={form.latitude}
                          lng={form.longitude}
                          home={home}
                          onPick={(lat, lng) => setPin(lat, lng)}
                        />
                        <div style={{ display:'flex', gap:8, marginTop:8 }}>
                          {zoneData?.center_lat && (
                            <button type="button"
                              onClick={() => setPin(zoneData.center_lat, zoneData.center_lng)}
                              style={{ padding:'7px 12px', fontSize:12, borderRadius:7, border:'1px solid #f97316',
                                background:'#fff7ed', color:'#f97316', cursor:'pointer', fontWeight:600 }}>
                              {t('clients.button.use_zone_center')}
                            </button>
                          )}
                          <button type="button"
                            onClick={() => {
                              if (!navigator.geolocation) { showToast(t('clients.toast.gps_unavailable', 'Location is not available in this browser.'), 'error'); return; }
                              navigator.geolocation.getCurrentPosition(
                                p => setPin(p.coords.latitude.toFixed(7), p.coords.longitude.toFixed(7)),
                                () => showToast(t('clients.toast.gps_failed', 'Couldn’t get your location. Allow location access or drop the pin on the map.'), 'error')
                              );
                            }}
                            style={{ padding:'7px 12px', fontSize:12, borderRadius:7, border:'1px solid #6366f1',
                              background:'#eef2ff', color:'#6366f1', cursor:'pointer', fontWeight:600, display:'flex', alignItems:'center', gap:5 }}>
                            <MapPin width={13} height={13} /> {t('clients.button.my_gps')}
                          </button>
                        </div>
                      </div>

                      {/* Auto-filled address summary (read-only) */}
                      {(form.address_line1 || form.city || form.area) && (
                        <div className="mf-full" style={{ padding:'10px 14px', background:'#f8fafc', borderRadius:10, border:'1px solid #e2e8f0' }}>
                          <div style={{ fontSize:11, fontWeight:700, color:'#94a3b8', textTransform:'uppercase', letterSpacing:'0.04em', marginBottom:4 }}>
                            {t('clients.form.selected_address', 'Selected Address')}
                          </div>
                          <div style={{ fontSize:13, color:'#1e293b', fontWeight:500 }}>
                            {joinAddress([form.address_line1, form.area, form.city]) || '—'}
                          </div>
                          {form.latitude && form.longitude && (
                            <div style={{ fontSize:11, color:'#94a3b8', marginTop:2 }}>
                              {form.latitude}, {form.longitude}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Pickup times at the main pickup address (release 1.8e, the M6 field): shown on their profile, books nothing yet */}
                      <div className="mf-full">
                        <span className="mf-label">{t('addMerchant.pickup_times', 'Pickup times')}</span>
                        <PickupPlanField idPrefix="client-plan" value={form.pickup_plan}
                          onChange={plan => { set('pickup_plan', plan); if (invalidField === 'client-plan') { setFormError(''); setInvalidField(''); } }} />
                      </div>

                      {/* Credit Limit */}
                      <div className="mf-full">
                        <FieldLabel htmlFor="client-credit-limit">{t('clients.form.credit_limit')}</FieldLabel>
                        <div className="mf-control">
                          <Wallet className="mf-control-icon" width={18} height={18} aria-hidden="true" />
                          <input id="client-credit-limit" type="number" min="0" inputMode="decimal" className="mf-input has-icon"
                            value={form.credit_limit} onChange={e=>set('credit_limit',e.target.value)}
                            placeholder={t('clients.form.credit_limit_placeholder')} />
                        </div>
                      </div>

                      {/* Paid by (release 1.8e): the Pay sheet starts on it */}
                      <div className="mf-full">
                        <FieldLabel htmlFor="client-paid-by">{t('addMerchant.f_paid_by', 'Paid by')}</FieldLabel>
                        <PaidByField id="client-paid-by" className="mf-input" value={form.payout_method} onChange={v => set('payout_method', v)} />
                      </div>

                      {/* Internal Notes */}
                      <div className="mf-full">
                        <FieldLabel htmlFor="client-notes">{t("clients.internal_notes")}</FieldLabel>
                        <textarea id="client-notes" rows={3} className="mf-input" value={form.notes}
                          onChange={e=>set('notes',e.target.value)}
                          placeholder={t("clients.notes_placeholder")} />
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Footer nav */}
              <div className="mf-divider" />
              <div className="mf-footer">
                <button type="button" className="mf-btn mf-btn-ghost"
                  onClick={step > 1 ? (e) => prevStep(e) : closeForm}>
                  {step > 1 && <ArrowLeft className="mf-arrow" width={18} height={18} strokeWidth={2} aria-hidden="true" />}
                  {step > 1 ? t('clients.button.back') : t('common.cancel')}
                </button>

                {/* distinct keys: React must not reuse the Next button as the submit button mid-click */}
                {step < STEPS.length ? (
                  <button key="next" type="button" className="mf-btn mf-btn-primary" data-modal-primary onClick={(e) => nextStep(e)}>
                    {t('common.next')} <ArrowRight className="mf-arrow" width={18} height={18} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                ) : (
                  <button key="submit" type="submit" className="mf-btn mf-btn-primary" disabled={saving}>
                    <Check width={18} height={18} strokeWidth={2.4} aria-hidden="true" />
                    {saving ? t('clients.button.saving') : selected ? t('clients.button.update_client') : t('clients.button.create_client')}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Deactivate Confirm ── */}
      <ConfirmDialog
        open={!!deleteConfirm}
        title={t('clients.modal.deactivate_title')}
        message={deleteConfirm ? t('clients.modal.deactivate_message', { name: deleteConfirm.full_name }) : ''}
        confirmLabel={t('clients.button.deactivate')}
        tone="danger"
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirm(null)}
      />

      <Toast toasts={toasts} />
    </div>
  );
}
