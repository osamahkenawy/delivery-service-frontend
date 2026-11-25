/* ══════════════════════════════════════════════════════════════
 * ClientCreateOrder.jsx — Order Creation Form (C.8)
 * Auto-fills sender from profile, saved addresses dropdown.
 * The delivery fee is not entered here: the server prices every merchant
 * order from the courier's pricing rules. The form shows that price
 * (POST /client-portal/quote-fee) and the saved fee after creating.
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../../context/AuthContext';
import { Plus, ArrowLeft, QrCode, MapPin, Package, CreditCard, CheckCircle } from 'iconoir-react';
import api from '../../lib/api';
import { pausedMessage } from '../../lib/merchantPause';
import { getRegions, regionLabelFor, getCountryCode, getCountryCenter, regionDisplayName, matchRegion, regionFits, sameCountry } from '../../lib/regions';
import LocationPicker from '../../components/LocationPicker';
import './ClientPages.css';
import { phoneProblem } from '../../lib/phone';

// EMIRATES removed — now using getRegions(tenant.country) from lib/regions.js

export default function ClientCreateOrder() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const cur = tenant?.currency || 'AED';
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // The submit button is at the bottom of a long form and the error shows at the top: bring it into view
  const errorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  const [success, setSuccess] = useState(null);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [useScan, setUseScan] = useState(false);
  const [scanToken, setScanToken] = useState('');

  const [form, setForm] = useState({
    sender_name: '', sender_phone: '', sender_address: '',
    recipient_name: '', recipient_phone: '', recipient_email: '',
    recipient_address: '', recipient_area: '', recipient_emirate: '',
    sender_lat: '', sender_lng: '', recipient_lat: '', recipient_lng: '',
    order_type: 'standard', category: 'parcel',
    payment_method: 'cod', cod_amount: '',
    weight_kg: '', description: '', special_instructions: '', notes: '',
    packages_count: 1,
    _place: null, // the drop-off pin's country, which sets the region field (not sent)
  });

  // Load profile & saved addresses
  useEffect(() => {
    (async () => {
      try {
        const [profileRes, addrRes] = await Promise.all([
          api.get('/client-portal/profile'),
          api.get('/client-portal/saved-addresses'),
        ]);
        if (profileRes.success && profileRes.data) {
          const p = profileRes.data;
          setForm(f => ({
            ...f,
            sender_name: p.full_name || p.company_name || '',
            sender_phone: p.phone || '',
            sender_address: p.address_line1 || '',
          }));
        }
        if (addrRes.success) setSavedAddresses(addrRes.data || []);
      } catch { /* */ }
    })();
  }, []);

  const update = (k, v) => setForm(f => ({ ...f, [k]: v }));

  /* A new drop-off pin (search result or map click). A courier can deliver outside its own country
     (a UAE courier's Cape Town zone), so the region list and label come from the pin's country. The
     map's region is filled in when it matches; the one already chosen stays only while it fits that
     country ('Dubai' can't stay on a Cape Town drop-off). A cleared pin leaves the region as it is. */
  const setDropoff = ({ lat, lng, address, place, state, city }) => setForm(f => {
    const next = { ...f, recipient_lat: lat, recipient_lng: lng, recipient_address: f.recipient_address || address || '' };
    if (!place) return next;
    const same = sameCountry(f._place?.name || tenant?.country, place.name);
    return {
      ...next, _place: place,
      recipient_emirate: matchRegion(place.name, state, city) || (same && regionFits(place.name, f.recipient_emirate) ? f.recipient_emirate : ''),
    };
  });
  const dropoffCountry = form._place?.name || tenant?.country;
  const regions = getRegions(dropoffCountry);
  const regionLabel = regionLabelFor(dropoffCountry, t, i18n.language);

  const [savedAddrId, setSavedAddrId] = useState('');
  const selectSavedAddress = (addrId) => {
    setSavedAddrId(addrId);
    const addr = savedAddresses.find(a => a.id === parseInt(addrId));
    // Back to "-- Select --": the saved address's pin no longer applies
    if (!addr) setForm(f => ({ ...f, sender_lat: '', sender_lng: '' }));
    if (addr) {
      setForm(f => ({
        ...f,
        sender_name: addr.contact_name || f.sender_name,
        sender_phone: addr.contact_phone || f.sender_phone,
        sender_address: addr.address_line1 || '',
        // The pickup point prices the distance (none: the server uses the profile location)
        sender_lat: addr.lat && addr.lng ? addr.lat : '',
        sender_lng: addr.lat && addr.lng ? addr.lng : '',
      }));
    }
  };

  /* ── Delivery fee preview ──
     Priced by the server from what changes the price; re-quoted 400 ms after the last change.
     quoteSeq drops a response that a newer request has overtaken. */
  const codValue = form.payment_method === 'cod' ? parseFloat(form.cod_amount) || 0 : 0;
  const quoteKey = JSON.stringify({
    order_type: form.order_type,
    weight_kg: parseFloat(form.weight_kg) || null,
    payment_method: form.payment_method,
    cod_amount: codValue,
    sender_lat: form.sender_lat || null, sender_lng: form.sender_lng || null,
    recipient_lat: form.recipient_lat || null, recipient_lng: form.recipient_lng || null,
  });
  const [quote, setQuote] = useState({ loading: true });   // { data?, loading } | { data } | { error }
  const quoteSeq = useRef(0);
  useEffect(() => {
    const seq = ++quoteSeq.current;
    setQuote(q => ({ data: q.data, loading: true }));   // the last price stays, dimmed
    const timer = setTimeout(async () => {
      let next;
      try {
        const res = await api.post('/client-portal/quote-fee', JSON.parse(quoteKey));
        next = res?.success && res.data ? { data: res.data } : { error: true };
      } catch { next = { error: true }; }
      if (seq === quoteSeq.current) setQuote(next);
    }, 400);
    return () => clearTimeout(timer);
  }, [quoteKey]);

  // Numbers in the UI language, always with Latin digits
  const numLocale = `${String(i18n.language || 'en').split('-')[0]}-u-nu-latn`;
  const fmt2 = (v) => (parseFloat(v) || 0).toLocaleString(numLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (v) => `${cur} ${fmt2(v)}`;
  // "Base 10.00 + Distance 4.50 + COD fee 1.00" (the wording of the admin order form's quote)
  const fmtBreakdown = (b = {}) => {
    const amt = fmt2;
    const parts = [`${t('orders.fee_quote.base', 'Base')} ${amt(b.base)}`];
    if (b.distance)          parts.push(`${t('orders.fee_quote.distance', 'Distance')} ${amt(b.distance)}`);
    if (b.weight)            parts.push(`${t('orders.fee_quote.weight', 'Weight')} ${amt(b.weight)}`);
    if (b.express_surcharge) parts.push(`${t('orders.fee_quote.express', 'Express')} ${amt(b.express_surcharge)}`);
    if (b.cod_fee)           parts.push(`${t('orders.fee_quote.cod_fee', 'COD fee')} ${amt(b.cod_fee)}`);
    let text = parts.join(' + ');
    if (b.surge_multiplier)  text = `${parts.length > 1 ? `(${text})` : text} \u00d7 ${(parseFloat(b.surge_multiplier) || 0).toLocaleString(numLocale)} ${t('orders.fee_quote.surge', 'surge')}`;
    if (b.min_applied)       text += ` (${t('orders.fee_quote.min_applied', 'minimum price')})`;
    if (b.max_applied)       text += ` (${t('orders.fee_quote.max_applied', 'maximum price')})`;
    return text;
  };

  const renderFeePanel = () => {
    const q = quote.data;
    const muted = { fontSize: 12.5, color: '#64748b', margin: '6px 0 0', fontWeight: 500 };
    const warn = { ...muted, color: '#92400e' };
    let amount = null;
    const lines = [];
    if (quote.loading) {
      if (q && q.source !== 'none') amount = money(q.fee);
      lines.push(<p key="calc" style={muted}>{t('orders.fee_quote.calculating_short', 'Calculating fee\u2026')}</p>);
    } else if (quote.error || !q) {
      lines.push(<p key="err" style={warn}>{t('merchant.createOrder.fee_error', "Couldn't calculate the fee right now. It is calculated when the order is created.")}</p>);
    } else {
      if (q.source === 'none') {
        lines.push(<p key="none" style={muted}>{t('merchant.createOrder.fee_none', 'The delivery fee will be set by the courier')}</p>);
      } else {
        amount = money(q.fee);
        const detected = q.source === 'rule' && q.zone_detected && q.zone_name
          ? ` (${t('orders.fee_quote.zone_detected', 'zone {{zone}}, from the pin', { zone: q.zone_name })})` : '';
        lines.push(<p key="how" style={muted}>{q.source === 'zone'
          ? t('merchant.createOrder.fee_zone', 'Zone base fee ({{zone}})', { zone: q.zone_name })
          : fmtBreakdown(q.breakdown || {}) + detected}</p>);
      }
      // Their standing discount: the fee shown stays the full one, with what comes off under it
      if (q.discount?.amount > 0) {
        lines.push(<p key="disc" style={{ ...muted, color: '#15803d', fontWeight: 600 }}>{q.discount.type === 'percent'
          ? t('merchant.createOrder.fee_discount_pct', 'Your {{pct}}% discount takes {{off}} off: you pay {{pays}}', { pct: q.discount.value, off: money(q.discount.amount), pays: money(q.discount.pays) })
          : t('merchant.createOrder.fee_discount_amt', 'Your discount takes {{off}} off: you pay {{pays}}', { off: money(q.discount.amount), pays: money(q.discount.pays) })}</p>);
      }
      if (q.distance_missing) {
        lines.push(<p key="dist" style={warn}>{form.recipient_lat && form.recipient_lng
          ? t('merchant.createOrder.fee_distance_unknown', "The distance to this drop-off couldn't be worked out, so the distance charge isn't included")
          : t('merchant.createOrder.fee_distance_missing', 'Add the drop-off location to include the distance charge')}</p>);
      } else if (q.distance_estimated) {
        lines.push(<p key="est" style={muted}>{t('merchant.createOrder.fee_distance_estimated', 'Distance estimated')}</p>);
      }
    }
    return (
      <div aria-live="polite" style={{ marginTop: 18, padding: '14px 18px', borderRadius: 14, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span className="cp-form-label" style={{ margin: 0 }}>{t('merchant.createOrder.fee_title', 'Delivery fee')}</span>
          {amount && <strong style={{ fontSize: 20, color: '#0f172a', opacity: quote.loading ? 0.5 : 1 }}>{amount}</strong>}
        </div>
        {lines}
        <p style={{ ...muted, fontSize: 11.5, color: '#94a3b8' }}>{t('merchant.createOrder.fee_final_note', 'Final fee is confirmed when the order is created')}</p>
      </div>
    );
  };

  // Shown names for the category values (the value sent stays the English slug)
  const categoryLabels = {
    parcel: t('merchant.createOrder.category_parcel', 'Parcel'),
    document: t('merchant.createOrder.category_document', 'Document'),
    food: t('merchant.createOrder.category_food', 'Food'),
    grocery: t('merchant.createOrder.category_grocery', 'Grocery'),
    medicine: t('merchant.createOrder.category_medicine', 'Medicine'),
    electronics: t('merchant.createOrder.category_electronics', 'Electronics'),
    fragile: t('merchant.createOrder.category_fragile', 'Fragile'),
    other: t('merchant.createOrder.category_other', 'Other'),
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    // A real number for its country ("123" was accepted)
    const bad = phoneProblem(form.recipient_phone);
    if (bad) {
      setError(bad.mobile
        ? t('orders.validation.uae_mobile_5', 'A UAE mobile number starts with 5 after +971.')
        : (bad.code ? t('orders.validation.recipient_phone_invalid', { code: bad.code, min: bad.min, max: bad.max, defaultValue: 'Check the recipient’s phone number: after {{code}} it needs {{min}} to {{max}} digits.' }) : t('orders.validation.recipient_phone_digits', { min: bad.min, max: bad.max, defaultValue: 'Check the recipient’s phone number: it needs {{min}} to {{max}} digits.' })));
      return;
    }
    setLoading(true);
    try {
      // No fee or discount: the server prices the order
      const { _place, ...fields } = form;
      const body = {
        ...fields,
        cod_amount: codValue,
        weight_kg: form.weight_kg ? parseFloat(form.weight_kg) : null,
        sender_lat: form.sender_lat || null, sender_lng: form.sender_lng || null,
        recipient_lat: form.recipient_lat || null, recipient_lng: form.recipient_lng || null,
        packages_count: parseInt(form.packages_count) || 1,
      };
      if (useScan && scanToken) body.pregenerated_token = scanToken;

      const res = await api.post('/client-portal/orders', body);
      if (res.success) {
        setSuccess(res.data);
      } else if (res.code === 'ORDERS_PAUSED') {
        // The courier paused new orders from this merchant (release 1.8d-b1)
        setError(pausedMessage(t, res, i18n.resolvedLanguage || i18n.language));
      } else if (res.code === 'ORDER_LIMIT_REACHED') {
        setError(t('merchant.order_limit_reached', 'Your delivery company has reached its monthly order limit, so new orders can’t be created right now. Please contact them.'));
      } else if (res.code === 'PHONE_INVALID') {
        setError(t('orders.validation.recipient_phone_check', 'Check the recipient’s phone number: it has too few or too many digits for its country.'));
      } else if (res.code === 'COD_LIMIT') {
        setError(t('merchant.cod_over_limit', { limit: `${cur} ${Number(res.limit).toFixed(2)}`, defaultValue: 'Your delivery company takes up to {{limit}} cash on delivery per stop. Lower the COD amount, or contact them.' }));
      } else if (res.code === 'WEIGHT_LIMIT') {
        setError(t('merchant.weight_over_limit', { limit: res.limit, defaultValue: 'Your delivery company takes packages up to {{limit}} kg. Lower the weight, or contact them.' }));
      } else {
        setError(res.message || t('orders.toast.save_failed', 'Failed to save order'));
      }
    } catch {
      setError(t('orders.toast.network_error', 'Network error. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="cp-page">
        <div className="cp-success-page">
          <div className="cp-success-icon-lg"><CheckCircle width={44} height={44} /></div>
          <h2>{t('merchant.createOrder.success', 'Order Created!')}</h2>
          <p className="cp-detail-sub">{t('orders.order_number', 'Order Number')}: <strong>{success.order_number}</strong></p>
          <p className="cp-detail-sub">{t('common.tracking', 'Tracking')}: <strong>{success.tracking_token}</strong></p>
          {/* Over the credit limit (release 1.8d-b2): saved, and waits for the courier's OK */}
          {success.waiting_ok && <p className="cp-waiting-note">{t('merchantCredit.portal_created_waiting', { company: tenant?.name || t('merchantPause.portal_your_courier', 'Your delivery company'), defaultValue: 'Your order is saved. It goes over your credit limit, so it waits for {{company}}’s OK before it gets a driver.' })}</p>}
          <p className="cp-detail-sub">
            {t('merchant.createOrder.fee_title', 'Delivery fee')}: <strong>{success.pricing?.source === 'none'
              ? t('merchant.createOrder.fee_by_courier', 'to be set by the courier')
              : money(success.delivery_fee)}</strong>
          </p>
          <div style={{ display: 'flex', gap: 14, marginTop: 24, justifyContent: 'center' }}>
            <button className="cp-btn cp-btn-primary" onClick={() => navigate(`/merchant/orders/${success.id}`)}>{t('merchant.orders.view', 'View order')}</button>
            <button className="cp-btn cp-btn-outline" onClick={() => { setSuccess(null); setForm(f => ({ ...f, recipient_name: '', recipient_phone: '', recipient_email: '', recipient_address: '', recipient_area: '', recipient_lat: '', recipient_lng: '', cod_amount: '', description: '', special_instructions: '', notes: '' })); }}>{t('merchant.createOrder.createAnother', 'Create Another Order')}</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button type="button" className="cp-back-btn" onClick={() => navigate('/merchant/orders')}
            title={t('merchant.back_to_orders', 'Back to orders')} aria-label={t('merchant.back_to_orders', 'Back to orders')}>
            <ArrowLeft width={18} height={18} aria-hidden="true" />
          </button>
          <div>
            <h1 className="cp-page-title" style={{ margin: 0, fontSize: 24 }}>
              <Package width={24} height={24} style={{ color: '#f97316' }} /> {t('merchant.createOrder.title', 'Create New Order')}
            </h1>
            <p style={{ margin: '6px 0 0', fontSize: 13.5, color: '#64748b', fontWeight: 500 }}>{t('merchant.createOrder.subtitle', 'Fill in the shipment details to create a new delivery order')}</p>
          </div>
        </div>
      </div>

      {error && <div ref={errorRef} role="alert" className="ca-alert ca-alert-error" style={{ marginBottom: 20, borderRadius: 14, padding: '12px 18px' }}>{error}</div>}

      <form className="cp-create-form" onSubmit={handleSubmit}>
        {/* Barcode Scan Toggle */}
        <div className="cp-scan-toggle" style={{ marginBottom: 22 }}>
          <button type="button" className={`cp-toggle-btn ${!useScan ? 'active' : ''}`} onClick={() => setUseScan(false)}>
            <Plus width={16} height={16} /> {t('merchant.createOrder.newBarcode', 'New Barcode')}
          </button>
          <button type="button" className={`cp-toggle-btn ${useScan ? 'active' : ''}`} onClick={() => setUseScan(true)}>
            <QrCode width={16} height={16} /> {t('merchant.createOrder.use_preprinted_barcode', 'Use Pre-printed Barcode')}
          </button>
        </div>

        {useScan && (
          <div className="cp-form-section">
            <label className="cp-form-label">{t('merchant.createOrder.preprinted_token', 'Pre-printed Barcode Token')}</label>
            <input className="cp-form-input" value={scanToken} onChange={e => setScanToken(e.target.value.toUpperCase())} placeholder={t('merchant.createOrder.preprinted_token_placeholder', 'Enter or scan barcode token e.g. A1B2C3D4E5F6')} />
          </div>
        )}

        {/* Sender Section */}
        <div className="cp-form-section">
          <h3 className="cp-form-section-title">
            <MapPin width={20} height={20} /> {t('merchant.createOrder.pickup_sender', 'Pickup (Sender)')}
          </h3>
          {savedAddresses.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <label className="cp-form-label">{t('merchant.createOrder.savedAddress', 'Use Saved Address')}</label>
              <select className="cp-form-input" onChange={e => selectSavedAddress(e.target.value)} value={savedAddrId}>
                <option value="">{t('merchant.createOrder.selectAddress', 'Select saved address...')}</option>
                {savedAddresses.map(a => (
                  <option key={a.id} value={a.id}>{a.label} — {a.address_line1}</option>
                ))}
              </select>
            </div>
          )}
          <div className="cp-form-grid-3">
            <div>
              <label className="cp-form-label">{t('orders.form.sender_name', 'Sender Name')}</label>
              <input className="cp-form-input" value={form.sender_name} onChange={e => update('sender_name', e.target.value)} placeholder={t('orders.placeholders.full_name', 'Full name')} />
            </div>
            <div>
              <label className="cp-form-label">{t('common.phone', 'Phone')}</label>
              <input className="cp-form-input" type="tel" dir="ltr" value={form.sender_phone} onChange={e => update('sender_phone', e.target.value)} placeholder="+971 5X XXX XXXX" />
            </div>
            <div>
              <label className="cp-form-label">{t('common.address', 'Address')}</label>
              {/* A typed address isn't where a saved address's pin is: drop the pin (the server then uses the profile location) */}
              <input className="cp-form-input" value={form.sender_address}
                onChange={e => { setSavedAddrId(''); setForm(f => ({ ...f, sender_address: e.target.value, sender_lat: '', sender_lng: '' })); }} placeholder={t('orders.placeholders.building_street', 'Building, Street, Area')} />
            </div>
          </div>
        </div>

        {/* Recipient Section */}
        <div className="cp-form-section">
          <h3 className="cp-form-section-title"><MapPin width={20} height={20} /> {t('merchant.createOrder.delivery_recipient', 'Delivery (Recipient)')}</h3>
          <div className="cp-form-grid-2">
            <div>
              <label className="cp-form-label">{t('orders.form.recipient_name', 'Recipient Name')} *</label>
              <input className="cp-form-input" value={form.recipient_name} onChange={e => update('recipient_name', e.target.value)} required placeholder={t('orders.placeholders.full_name', 'Full name')} />
            </div>
            <div>
              <label className="cp-form-label">{t('common.phone', 'Phone')} *</label>
              <input className="cp-form-input" type="tel" dir="ltr" value={form.recipient_phone} onChange={e => update('recipient_phone', e.target.value)} required placeholder="+971 5X XXX XXXX" />
            </div>
          </div>
          <div style={{ marginBottom: 18 }}>
            <label className="cp-form-label">{t('common.address', 'Address')} *</label>
            <input className="cp-form-input" value={form.recipient_address} onChange={e => update('recipient_address', e.target.value)} required placeholder={t('merchant.createOrder.delivery_address_placeholder', 'Full delivery address')} style={{ width: '100%' }} />
          </div>
          <div className="cp-form-grid-3">
            <div>
              <label className="cp-form-label">{t('orders.form.area', 'Area')}</label>
              <input className="cp-form-input" value={form.recipient_area} onChange={e => update('recipient_area', e.target.value)} placeholder={t('merchant.createOrder.area_placeholder', 'e.g. Al Barsha')} />
            </div>
            <div>
              <label className="cp-form-label">{regionLabel}</label>
              {regions.length > 0 ? (
                <select className="cp-form-input" value={form.recipient_emirate} onChange={e => update('recipient_emirate', e.target.value)}>
                  <option value="">{t('orders.form.select_region', 'Select...')}</option>
                  {regions.map(em => <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>)}
                </select>
              ) : (
                <input className="cp-form-input" value={form.recipient_emirate} onChange={e => update('recipient_emirate', e.target.value)}
                  placeholder={regionLabel} />
              )}
            </div>
            <div>
              <label className="cp-form-label">{t('common.email', 'Email')}</label>
              <input className="cp-form-input" type="email" value={form.recipient_email} onChange={e => update('recipient_email', e.target.value)} placeholder={t('common.optional', 'Optional')} />
            </div>
          </div>
          <div>
            <label className="cp-form-label">{t('merchant.createOrder.dropoff_location', 'Drop-off location')}</label>
            <p style={{ margin: '0 0 8px', fontSize: 12.5, color: '#64748b' }}>
              {t('merchant.createOrder.dropoff_hint', 'Search or click the map to pin the drop-off. The delivery fee uses it for the zone and distance.')}
            </p>
            {/* LocationPicker's search box is an input inside this form: Enter there must not submit it */}
            <div onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}>
              <LocationPicker lat={form.recipient_lat} lng={form.recipient_lng} address={form.recipient_address}
                height={240} markerType="delivery"
                countryCode={getCountryCode(tenant?.country)}
                defaultCenter={getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng)}
                onChange={setDropoff} />
            </div>
          </div>
        </div>

        {/* Shipment Details */}
        <div className="cp-form-section">
          <h3 className="cp-form-section-title"><Package width={20} height={20} /> {t('merchant.createOrder.shipment', 'Shipment Details')}</h3>
          <div className="cp-form-grid-3">
            <div>
              <label className="cp-form-label">{t('orders.form.order_type', 'Order Type')}</label>
              <select className="cp-form-input" value={form.order_type} onChange={e => update('order_type', e.target.value)}>
                <option value="standard">{t('pricing.types.standard', 'Standard')}</option>
                <option value="express">{t('pricing.types.express', 'Express')}</option>
                <option value="same_day">{t('pricing.types.same_day', 'Same Day')}</option>
                <option value="scheduled">{t('pricing.types.scheduled', 'Scheduled')}</option>
              </select>
            </div>
            <div>
              <label className="cp-form-label">{t('orders.form.category', 'Category')}</label>
              <select className="cp-form-input" value={form.category} onChange={e => update('category', e.target.value)}>
                {['parcel', 'document', 'food', 'grocery', 'medicine', 'electronics', 'fragile', 'other'].map(c => (
                  <option key={c} value={c}>{categoryLabels[c] || c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="cp-form-label">{t('orders.form.weight_kg', 'Weight (kg)')}</label>
              <input className="cp-form-input" type="number" step="0.1" value={form.weight_kg} onChange={e => update('weight_kg', e.target.value)} placeholder="0.0" />
            </div>
            <div>
              <label className="cp-form-label">{t('merchant.createOrder.packages_count', 'Number of Packages')}</label>
              <input className="cp-form-input" type="number" min="1" max="50" value={form.packages_count} onChange={e => update('packages_count', e.target.value)} />
              {form.packages_count > 1 && (
                <div style={{ fontSize: 11, color: '#f97316', marginTop: 6, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  {t('merchant.createOrder.packages_note', '{{num}} packages — individual barcodes', { num: form.packages_count })}
                </div>
              )}
            </div>
          </div>
          <div style={{ marginBottom: 18 }}>
            <label className="cp-form-label">{t('common.description', 'Description')}</label>
            <input className="cp-form-input" value={form.description} onChange={e => update('description', e.target.value)} placeholder={t('orders.placeholders.description', 'What is being delivered?')} style={{ width: '100%' }} />
          </div>
          <div>
            <label className="cp-form-label">{t('orders.form.special_instructions', 'Special Instructions')}</label>
            <textarea className="cp-form-input cp-textarea" value={form.special_instructions} onChange={e => update('special_instructions', e.target.value)} placeholder={t('merchant.createOrder.instructions_placeholder', 'Delivery instructions, fragile notes, preferred time...')} style={{ width: '100%' }} />
          </div>
        </div>

        {/* Payment */}
        <div className="cp-form-section">
          <h3 className="cp-form-section-title"><CreditCard width={20} height={20} /> {t('merchant.createOrder.payment', 'Payment')}</h3>
          <div className="cp-form-grid-3">
            <div>
              <label className="cp-form-label">{t('orders.form.payment_method', 'Payment Method')}</label>
              <select className="cp-form-input" value={form.payment_method} onChange={e => update('payment_method', e.target.value)}>
                <option value="cod">{t('orders.payment.cod', 'Cash on Delivery')}</option>
                <option value="prepaid">{t('orders.payment.prepaid', 'Prepaid')}</option>
                <option value="credit">{t('orders.payment.credit', 'Credit')}</option>
                <option value="card">{t('orders.payment.card', 'Credit card')}</option>
                <option value="payment_link">{t('orders.payment.payment_link', 'Payment link')}</option>
                <option value="bank_transfer">{t('orders.payment.bank_transfer', 'Bank transfer')}</option>
              </select>
            </div>
            {form.payment_method === 'cod' && (
              <div>
                <label className="cp-form-label">{t('orders.cod_amount', 'COD Amount')} ({cur})</label>
                <input className="cp-form-input" type="number" step="0.01" value={form.cod_amount} onChange={e => update('cod_amount', e.target.value)} placeholder="0.00" />
              </div>
            )}
          </div>
          {renderFeePanel()}
        </div>

        <div className="cp-form-actions">
          <button type="button" className="cp-btn cp-btn-outline" onClick={() => navigate('/merchant/orders')}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="cp-btn cp-btn-primary" disabled={loading}>
            {loading ? <span className="cp-spinner" style={{ width: 18, height: 18, borderWidth: 2 }} /> : <><Plus width={18} height={18} /> {t('merchant.createOrder.submit', 'Create Order')}</>}
          </button>
        </div>
      </form>
    </div>
  );
}
