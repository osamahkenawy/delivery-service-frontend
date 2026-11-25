/* ══════════════════════════════════════════════════════════════
 * ClientAddresses.jsx — Saved Pickup Addresses Management
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Plus, Edit, Trash, Check, Xmark } from 'iconoir-react';
import Toast, { useToast } from '../../components/Toast';
import { useConfirm } from '../../components/ConfirmDialog';
import { AuthContext } from '../../context/AuthContext';
import { getRegions, regionLabelFor, regionDisplayName } from '../../lib/regions';
import './ClientPages.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const EMPTY_ADDR = { label: '', contact_name: '', contact_phone: '', address_line1: '', area: '', emirate: '', is_default: false };

export default function ClientAddresses() {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext);
  // The delivery company's country decides the region list (Emirate, Province, State, or free text)
  const regionOptions = getRegions(tenant?.country);
  const regionLabel = regionLabelFor(tenant?.country, t, i18n.language);
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [editing, setEditing]     = useState(null);   // id or 'new'
  const [form, setForm]           = useState({ ...EMPTY_ADDR });
  const [saving, setSaving]       = useState(false);

  const token = localStorage.getItem('crm_token');
  const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

  const fetchAddresses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/saved-addresses`, { headers, credentials: 'include' });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) setAddresses(data.data || []);
      else showToast(data.message || t('merchant.addresses.load_failed', 'Couldn’t load your saved addresses.'), 'error');
    } catch {
      showToast(t('merchant.addresses.load_failed', 'Couldn’t load your saved addresses.'), 'error');
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchAddresses(); }, [fetchAddresses]);

  const startNew = () => { setForm({ ...EMPTY_ADDR }); setEditing('new'); };
  const startEdit = (addr) => {
    setForm({ label: addr.label || '', contact_name: addr.contact_name || '', contact_phone: addr.contact_phone || '',
      address_line1: addr.address_line1 || '', area: addr.area || '', emirate: addr.emirate || '', is_default: !!addr.is_default });
    setEditing(addr.id);
  };
  const cancelEdit = () => { setEditing(null); setForm({ ...EMPTY_ADDR }); };

  const handleSave = async () => {
    if (!form.label || !form.address_line1) {
      showToast(t('merchant.addresses.required_fields', 'Label and address are required.'), 'warning');
      return;
    }
    setSaving(true);
    const isNew = editing === 'new';
    try {
      const url = isNew ? `${API_URL}/client-portal/saved-addresses` : `${API_URL}/client-portal/saved-addresses/${editing}`;
      const res = await fetch(url, {
        method: isNew ? 'POST' : 'PUT', headers, credentials: 'include',
        body: JSON.stringify(form),
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) {
        showToast(isNew ? t('merchant.addresses.created', 'Address saved') : t('merchant.addresses.updated', 'Address updated'));
        fetchAddresses(); cancelEdit();
      } else if (data.code === 'TOO_MANY_ADDRESSES') {
        // A merchant waiting for the company's OK keeps 30 (release 1.8e, R7): said in their language, not the server's English
        showToast(t('portalSignup.too_many_addresses', 'You can keep up to 30 pickup addresses while you wait for the OK.'), 'error');
      } else {
        showToast(data.message || t('merchant.addresses.save_failed', 'Couldn’t save the address. Please try again.'), 'error');
      }
    } catch {
      showToast(t('merchant.addresses.save_failed', 'Couldn’t save the address. Please try again.'), 'error');
    }
    setSaving(false);
  };

  const handleDelete = async (addr) => {
    const ok = await confirm({
      title: t('merchant.addresses.delete_title', 'Delete address?'),
      message: t('merchant.addresses.delete_confirm', '“{{label}}” will be removed from your saved addresses.', { label: addr.label }),
      confirmLabel: t('common.delete', 'Delete'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`${API_URL}/client-portal/saved-addresses/${addr.id}`, { method: 'DELETE', headers, credentials: 'include' });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success !== false) showToast(t('merchant.addresses.deleted', 'Address deleted'));
      else showToast(data.message || t('merchant.addresses.delete_failed', 'Couldn’t delete the address.'), 'error');
    } catch {
      showToast(t('merchant.addresses.delete_failed', 'Couldn’t delete the address.'), 'error');
    }
    fetchAddresses();
  };

  const setF = (field, val) => setForm(prev => ({ ...prev, [field]: val }));

  if (loading) return <div className="cp-loading"><span className="cp-spinner" /><p>{t('merchant.addresses.loading', 'Loading addresses...')}</p><Toast toasts={toasts} /></div>;

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title">{t('merchant.addresses.title', 'Saved Addresses')}</h1>
        {editing === null && (
          <button className="cp-btn cp-btn-primary" onClick={startNew}>
            <Plus width={16} height={16} /> {t('merchant.addresses.addNew', 'Add Address')}
          </button>
        )}
      </div>

      {/* Form */}
      {editing !== null && (
        <div className="cp-card cp-address-form" style={{ marginBottom: 24 }}>
          <h3 className="cp-card-title">{editing === 'new' ? t('merchant.addresses.new_title', 'New Address') : t('merchant.addresses.edit_title', 'Edit Address')}</h3>
          <div className="cp-form-grid">
            <div className="cp-form-group">
              <label className="cp-form-label">{t('merchant.addresses.label', 'Label')} *</label>
              <input className="cp-form-input" placeholder={t('merchant.addresses.label_placeholder', 'e.g. Main Warehouse')} value={form.label} onChange={e => setF('label', e.target.value)} />
            </div>
            <div className="cp-form-group">
              <label className="cp-form-label">{t('merchant.addresses.contactName', 'Contact Name')}</label>
              <input className="cp-form-input" value={form.contact_name} onChange={e => setF('contact_name', e.target.value)} />
            </div>
            <div className="cp-form-group">
              <label className="cp-form-label">{t('merchant.addresses.phone', 'Phone')}</label>
              <input className="cp-form-input" type="tel" dir="ltr" value={form.contact_phone} onChange={e => setF('contact_phone', e.target.value)} />
            </div>
            <div className="cp-form-group cp-span-2">
              <label className="cp-form-label">{t('merchant.addresses.address', 'Address')} *</label>
              <input className="cp-form-input" value={form.address_line1} onChange={e => setF('address_line1', e.target.value)} />
            </div>
            <div className="cp-form-group">
              <label className="cp-form-label">{t('merchant.addresses.area', 'Area')}</label>
              <input className="cp-form-input" value={form.area} onChange={e => setF('area', e.target.value)} />
            </div>
            <div className="cp-form-group">
              <label className="cp-form-label">{regionLabel}</label>
              {regionOptions.length > 0 ? (
                <select className="cp-form-input" value={form.emirate} onChange={e => setF('emirate', e.target.value)}>
                  <option value="">{t('orders.form.select_region', 'Select...')}</option>
                  {form.emirate && !regionOptions.includes(form.emirate) && (
                    <option value={form.emirate}>{form.emirate}</option>
                  )}
                  {regionOptions.map(em => (
                    <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>
                  ))}
                </select>
              ) : (
                <input className="cp-form-input" value={form.emirate} onChange={e => setF('emirate', e.target.value)} placeholder={regionLabel} />
              )}
            </div>
            <div className="cp-form-group">
              <label className="cp-form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={form.is_default} onChange={e => setF('is_default', e.target.checked)} />
                {t('merchant.addresses.default', 'Default pickup address')}
              </label>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="cp-btn cp-btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? <span className="cp-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : <><Check width={16} height={16} /> {t('common.save', 'Save')}</>}
            </button>
            <button className="cp-btn cp-btn-outline" onClick={cancelEdit}><Xmark width={16} height={16} /> {t('common.cancel', 'Cancel')}</button>
          </div>
        </div>
      )}

      {/* List */}
      {addresses.length === 0 ? (
        <div className="cp-empty">
          <MapPin width={48} height={48} />
          <p>{t('merchant.addresses.noAddresses', 'No saved addresses yet')}</p>
          <button className="cp-btn cp-btn-primary" onClick={startNew}><Plus width={16} height={16} /> {t('merchant.addresses.add_first', 'Add First Address')}</button>
        </div>
      ) : (
        <div className="cp-address-grid">
          {addresses.map(addr => (
            <div key={addr.id} className={`cp-card cp-address-card ${addr.is_default ? 'cp-address-default' : ''}`}>
              <div className="cp-address-card-header">
                <h4>
                  <MapPin width={16} height={16} aria-hidden="true" style={{ color: '#f97316', verticalAlign: -3, marginInlineEnd: 4 }} />
                  {addr.label}
                  {addr.is_default && <span className="cp-badge cp-badge-success" style={{ marginInlineStart: 8, fontSize: 10 }}>{t('merchant.addresses.default_badge', 'Default')}</span>}
                </h4>
                <div className="cp-address-actions">
                  <button type="button" className="cp-btn-icon" title={t('common.edit', 'Edit')} aria-label={t('merchant.addresses.edit_aria', 'Edit: {{label}}', { label: addr.label })}
                    onClick={() => startEdit(addr)}><Edit width={14} height={14} aria-hidden="true" /></button>
                  <button type="button" className="cp-btn-icon" title={t('common.delete', 'Delete')} aria-label={t('merchant.addresses.delete_aria', 'Delete: {{label}}', { label: addr.label })}
                    onClick={() => handleDelete(addr)}><Trash width={14} height={14} aria-hidden="true" style={{ color: '#ef4444' }} /></button>
                </div>
              </div>
              {addr.contact_name && <p style={{ fontWeight: 500, fontSize: 13, margin: '4px 0' }}>{addr.contact_name}</p>}
              {addr.contact_phone && <p className="cp-detail-sub"><bdi dir="ltr">{addr.contact_phone}</bdi></p>}
              <p className="cp-detail-sub">{addr.address_line1}</p>
              {(addr.area || addr.emirate) && <p className="cp-detail-sub">{[addr.area, addr.emirate && regionDisplayName(addr.emirate, i18n.language)].filter(Boolean).join(', ')}</p>}
            </div>
          ))}
        </div>
      )}
      <Toast toasts={toasts} />
      {confirmDialog}
    </div>
  );
}
