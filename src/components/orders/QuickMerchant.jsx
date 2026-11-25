/**
 * QuickMerchant: add a merchant without leaving the New order sheet (owner, Nov 10 2026: "if there is no merchants
 * i should be able to add it here also in the same in a very nice way"). Opened from the merchant picker's
 * "Add a new merchant" choice, with what was typed as the business name.
 *
 * Business name, contact person (optional), phone, and the pickup address with its pin (search). Saves through
 * POST /clients like the Merchants page, without a portal invite (that stays on the Merchants page). The new
 * merchant's address is its pickup, so the order goes on with it. A phone that already belongs to a merchant
 * offers that merchant instead; a sign up with it that waits for an OK, or was declined, is said by state with Open
 * in a new tab (release 1.8e: the 409 names who has the phone, and the pickers list approved merchants only).
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Shop, Xmark, Check, WarningTriangle, MapPin } from 'iconoir-react';
import api from '../../lib/api';
import { phoneProblem } from '../../lib/phone';
import { formatServerDate } from '../../lib/dates';
import PhoneInput from '../PhoneInput';
import AddressSearch from './AddressSearch';
import { joinIntl } from './orderSheet';

// A name in another script keeps its own direction inside the sentence (first strong isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;

export default function QuickMerchant({ initialName = '', homeCode, zones, onSaved, onCancel }) {
  const { t, i18n } = useTranslation();
  const [m, setM] = useState({ name: initialName, contact: '', code: homeCode, phone: '', address: '', area: '', lat: '', lng: '' });
  const [error, setError] = useState('');
  const [bad, setBad] = useState('');           // the field to point at
  const [existing, setExisting] = useState(null); // the merchant that already has this phone
  const [signup, setSignup] = useState(null);     // a sign up with this phone, waiting for an OK or declined: Open only
  const [saving, setSaving] = useState(false);
  const cardRef = useRef(null);
  const set = (patch) => { setM(p => ({ ...p, ...patch })); setError(''); setBad(''); setExisting(null); setSignup(null); };
  const full = joinIntl(m.code, m.phone);
  const hasPin = m.lat !== '' && m.lng !== '' && Number.isFinite(Number(m.lat));

  // Into view, and the cursor where typing starts: the name, or the phone when the name came from the search
  useEffect(() => {
    cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    document.getElementById(initialName ? 'qm-phone' : 'qm-name')?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (saving) return;
    const name = m.name.trim(), contact = m.contact.trim();
    if (!name) { setBad('name'); setError(t('orders.quick_merchant.name_needed', 'Type the business name.')); document.getElementById('qm-name')?.focus(); return; }
    if (!m.phone.trim() || phoneProblem(full)) { setBad('phone'); setError(t('orders.quick_merchant.phone_needed', 'Check the phone number.')); document.getElementById('qm-phone')?.focus(); return; }
    setSaving(true);
    try {
      const r = await api.post('/clients', {
        full_name: contact || name, company_name: contact ? name : null, phone: full,
        address_line1: m.address.trim() || null, area: m.area.trim() || null,
        latitude: hasPin ? Number(m.lat) : null, longitude: hasPin ? Number(m.lng) : null,
        invite: false,
      });
      if (r?.success && r.data?.id) { onSaved(r.data); return; }
      const ex = r?.code === 'PHONE_TAKEN' ? r.existing : null;
      if (ex && ex.approval && ex.approval !== 'approved') {
        // A sign up through the company link: it can't take orders until someone OKs it in Merchants
        const vars = { name: iso(ex.name), date: formatServerDate(ex.signed_up_at, { day: 'numeric', month: 'short' }, i18n.resolvedLanguage || i18n.language) };
        setBad('phone');
        setSignup(ex);
        setError(ex.approval === 'declined'
          ? t('addMerchant.taken_declined', { ...vars, defaultValue: '{{name}} signed up on {{date}} and you declined them.' })
          : t('addMerchant.taken_phone_pending', { ...vars, defaultValue: '{{name}} signed up with this phone on {{date}} and waits for your OK.' }));
      } else if (ex || r?.code === 'PHONE_TAKEN' || /already exists/i.test(r?.message || '')) {
        // A merchant of the company: offered for this order (the picker's row carries what the sheet needs)
        const found = await api.get(ex?.id ? `/clients?lite=1&limit=1&ids=${ex.id}` : `/clients?lite=1&limit=1&search=${encodeURIComponent(full)}`).catch(() => null);
        const row = found?.success ? found.data?.[0] || null : null;
        setBad('phone');
        setExisting(row || (ex?.id ? { id: ex.id, full_name: ex.name, company_name: null } : null));
        setError(ex?.name
          ? t('addMerchant.taken_phone_approved', { name: iso(ex.name), defaultValue: '{{name}} already has this phone.' })
          : t('orders.quick_merchant.phone_taken', 'This phone already belongs to a merchant.'));
      } else setError(r?.message || t('orders.quick_merchant.failed', 'The merchant could not be saved. Try again.'));
    } catch {
      setError(t('orders.quick_merchant.failed', 'The merchant could not be saved. Try again.'));
    } finally { setSaving(false); }
  };

  // Enter saves (the sheet's own form must not submit the order), Esc closes this card only
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.nativeEvent.isComposing) { e.preventDefault(); save(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
  };

  return (
    <div className="qm-card" ref={cardRef} onKeyDown={onKeyDown} role="group" aria-labelledby="qm-title">
      <div className="qm-head">
        <span className="qm-badge" aria-hidden="true"><Shop width={20} height={20} /></span>
        <div className="qm-head-text">
          <b id="qm-title">{t('orders.quick_merchant.title', 'New merchant')}</b>
          <span>{t('orders.quick_merchant.subtitle', 'Add them now and carry on with the order. More details can wait for the Merchants page.')}</span>
        </div>
        <button type="button" className="nos-x" onClick={onCancel} aria-label={t('common.close', 'Close')}><Xmark width={16} height={16} /></button>
      </div>

      {error && (
        <div className="qm-error" role="alert">
          <WarningTriangle width={15} height={15} />
          <span>{error}</span>
          {existing && (
            <button type="button" className="qm-use" onClick={() => onSaved(existing, true)}>
              {t('addMerchant.use_them', 'Use them')}
            </button>
          )}
          {/* A new tab: the order being typed stays as it is */}
          {signup?.id && (
            <a className="qm-use" href={`/clients/${signup.id}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
              {t('common.open', 'Open')}
            </a>
          )}
        </div>
      )}

      <div className="nos-row">
        <div className="nos-field grow">
          <label htmlFor="qm-name">{t('orders.quick_merchant.business', 'Business name')}</label>
          <input id="qm-name" className={`nos-input${bad === 'name' ? ' is-bad' : ''}`} value={m.name} maxLength={150} autoComplete="off"
            onChange={e => set({ name: e.target.value })} placeholder={t('orders.quick_merchant.business_ph', 'Layla Boutique')} aria-invalid={bad === 'name' || undefined} />
        </div>
        <div className="nos-field grow">
          <label htmlFor="qm-contact">{t('orders.quick_merchant.contact', 'Contact person')} <span className="qm-opt">{t('orders.quick_merchant.optional', 'optional')}</span></label>
          <input id="qm-contact" className="nos-input" value={m.contact} maxLength={150} autoComplete="off" onChange={e => set({ contact: e.target.value })} />
        </div>
      </div>
      <div className={`nos-field${bad === 'phone' ? ' qm-bad-phone' : ''}`}>
        <label htmlFor="qm-phone">{t('orders.quick_merchant.phone', 'Phone')}</label>
        <PhoneInput id="qm-phone" value={m.phone} onChange={v => set({ phone: v })} phoneCode={m.code} onPhoneCodeChange={c => set({ code: c })} />
      </div>
      <div className="nos-field">
        <label>{t('orders.quick_merchant.pickup', 'Pickup address')} <span className="qm-opt">{t('orders.quick_merchant.optional', 'optional')}</span></label>
        <div className="ow nos-ow">
          <AddressSearch zones={zones} placeholder={t('orders.wizard.search_placeholder', 'Search for a building, street or area')}
            onSelect={({ lat, lng, display }) => set({ lat: String(lat), lng: String(lng), address: m.address.trim() ? m.address : display })} />
        </div>
      </div>
      <div className="nos-row">
        <div className="nos-field grow">
          <input className="nos-input" value={m.address} onChange={e => set({ address: e.target.value })}
            aria-label={t('orders.quick_merchant.address', 'Address')} placeholder={t('orders.quick_merchant.address_ph', 'Building, street')} />
        </div>
        <div className="nos-field" style={{ width: 150 }}>
          <input className="nos-input" value={m.area} onChange={e => set({ area: e.target.value })}
            aria-label={t('orders.sheet.area', 'Area')} placeholder={t('orders.sheet.area', 'Area')} />
        </div>
      </div>
      <p className="nos-note qm-pin">
        {hasPin
          ? <span className="nos-chip ok"><MapPin width={13} height={13} /> {t('orders.quick_merchant.pin_set', 'Pin set. Orders will be picked up here.')}</span>
          : t('orders.quick_merchant.pin_hint', 'Search the address to set the pin. Without one, drivers see the address text only.')}
      </p>

      <div className="qm-actions">
        <button type="button" className="nos-btn ghost" onClick={onCancel} disabled={saving}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="nos-btn primary" onClick={save} disabled={saving}>
          {saving ? t('orders.quick_merchant.saving', 'Saving…') : <><Check width={16} height={16} /> {t('orders.quick_merchant.save', 'Save merchant')}</>}
        </button>
      </div>
    </div>
  );
}
