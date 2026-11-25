/* ══════════════════════════════════════════════════════════════
 * ClientSettings.jsx — Profile & Change Password
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings, User, Lock, Check, WarningTriangle } from 'iconoir-react';
import { passwordError, passwordHint } from '../../lib/validation';
import { AuthContext } from '../../context/AuthContext';
import { getRegions, regionLabelFor, regionDisplayName } from '../../lib/regions';
import './ClientPages.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ClientSettings() {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext);
  // The delivery company's country decides the region list (Emirate, Province, State, or free text)
  const regionOptions = getRegions(tenant?.country);
  const regionLabel = regionLabelFor(tenant?.country, t, i18n.language);
  const [profile, setProfile]   = useState({});
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [msg, setMsg]           = useState({ type: '', text: '' });

  /* Password fields */
  const [pw, setPw] = useState({ current: '', newPw: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState({ type: '', text: '' });
  const [savingPw, setSavingPw] = useState(false);

  const token = localStorage.getItem('crm_token');
  const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

  const fetchProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/profile`, { headers, credentials: 'include' });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) setProfile(data.data || {});
      else setMsg({ type: 'error', text: data.message || t('merchant.settings.load_failed', 'Couldn’t load your profile. Refresh the page before making changes.') });
    } catch {
      setMsg({ type: 'error', text: t('merchant.settings.load_failed', 'Couldn’t load your profile. Refresh the page before making changes.') });
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchProfile(); }, [fetchProfile]);

  /* Save profile */
  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true); setMsg({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/client-portal/profile`, {
        method: 'PUT', headers, credentials: 'include',
        body: JSON.stringify({
          company_name: profile.company_name,
          full_name: profile.full_name,
          phone_alt: profile.phone_alt,
          address_line1: profile.address_line1,
          area: profile.area,
          emirate: profile.emirate,
        }),
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) setMsg({ type: 'success', text: t('merchant.settings.profileUpdated', 'Profile updated successfully') });
      else setMsg({ type: 'error', text: data.message || t('merchant.settings.update_failed', 'Update failed') });
    } catch { setMsg({ type: 'error', text: t('merchant.settings.update_failed', 'Update failed') }); }
    setSaving(false);
  };

  /* Change password */
  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.newPw !== pw.confirm) { setPwMsg({ type: 'error', text: t('validation.password_mismatch', 'Passwords do not match') }); return; }
    const pwError = passwordError(pw.newPw, t); // shared policy: 8+ chars, letter + number, not common
    if (pwError) { setPwMsg({ type: 'error', text: pwError }); return; }
    setSavingPw(true); setPwMsg({ type: '', text: '' });
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/change-password`, {
        method: 'PUT', headers, credentials: 'include',
        body: JSON.stringify({ current_password: pw.current, new_password: pw.newPw }),
      });
      if (res.status === 401) { window.location.href = '/merchant/login'; return; }
      const data = await res.json();
      if (data.success) {
        setPwMsg({ type: 'success', text: t('merchant.settings.passwordChanged', 'Password changed successfully') });
        setPw({ current: '', newPw: '', confirm: '' });
      } else setPwMsg({ type: 'error', text: data.message || t('merchant.settings.password_change_failed', 'Change failed') });
    } catch { setPwMsg({ type: 'error', text: t('merchant.settings.password_change_failed', 'Change failed') }); }
    setSavingPw(false);
  };

  const setP = (f, v) => setProfile(prev => ({ ...prev, [f]: v }));

  if (loading) return <div className="cp-loading"><span className="cp-spinner" /><p>{t('settings.loading', 'Loading settings…')}</p></div>;

  return (
    <div className="cp-page">
      <div className="cp-page-header">
        <h1 className="cp-page-title"><Settings width={22} height={22} /> {t('merchant.settings.title', 'Settings')}</h1>
      </div>

      <div className="cp-settings-grid">
        {/* Profile Section */}
        <div className="cp-card">
          <h3 className="cp-card-title"><User width={18} height={18} /> {t('merchant.settings.profile', 'Business Profile')}</h3>
          {msg.text && <div className={`ca-alert ca-alert-${msg.type}`}>{msg.type === 'error' ? <WarningTriangle width={16} height={16} /> : <Check width={16} height={16} />}{msg.text}</div>}
          <form onSubmit={saveProfile}>
            <div className="cp-form-grid">
              <div className="cp-form-group cp-span-2">
                <label className="cp-form-label">{t('merchant.register.businessName', 'Business Name')}</label>
                <input className="cp-form-input" value={profile.company_name || ''} onChange={e => setP('company_name', e.target.value)} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{t('merchant.register.contactPerson', 'Contact Person')}</label>
                <input className="cp-form-input" value={profile.full_name || ''} onChange={e => setP('full_name', e.target.value)} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{t('common.phone', 'Phone')}</label>
                {/* The phone is a login identifier, like the email: only the courier can change it */}
                <input className="cp-form-input" value={profile.phone || ''} disabled dir="ltr" style={{ background: '#f1f5f9' }} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{t('common.email', 'Email')}</label>
                <input className="cp-form-input" value={profile.email || ''} disabled style={{ background: '#f1f5f9' }} />
              </div>
              <div className="cp-form-group cp-span-2">
                <label className="cp-form-label">{t('common.address', 'Address')}</label>
                <input className="cp-form-input" value={profile.address_line1 || ''} onChange={e => setP('address_line1', e.target.value)} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{t('common.area', 'Area')}</label>
                <input className="cp-form-input" value={profile.area || ''} onChange={e => setP('area', e.target.value)} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{regionLabel}</label>
                {regionOptions.length > 0 ? (
                  <select className="cp-form-input" value={profile.emirate || ''} onChange={e => setP('emirate', e.target.value)}>
                    <option value="">{t('orders.form.select_region', 'Select...')}</option>
                    {profile.emirate && !regionOptions.includes(profile.emirate) && (
                      <option value={profile.emirate}>{profile.emirate}</option>
                    )}
                    {regionOptions.map(em => (
                      <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>
                    ))}
                  </select>
                ) : (
                  <input className="cp-form-input" value={profile.emirate || ''} onChange={e => setP('emirate', e.target.value)} placeholder={regionLabel} />
                )}
              </div>
            </div>
            <button type="submit" className="cp-btn cp-btn-primary" disabled={saving} style={{ marginTop: 16 }}>
              {saving ? <span className="cp-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : <><Check width={16} height={16} /> {t('merchant.settings.save', 'Save Changes')}</>}
            </button>
          </form>
        </div>

        {/* Failed deliveries, read only (release 1.8d-c, D137): the tries before an order comes back, and the days it is kept */}
        {profile.delivery_rules && (
          <div className="cp-card">
            <h3 className="cp-card-title"><Settings width={18} height={18} /> {t('deliveryTries.portal_title', 'Failed deliveries')}</h3>
            <p className="cp-rules-line">{t('deliveryTries.portal_rules', { tries: profile.delivery_rules.tries, days: profile.delivery_rules.hub_days,
              defaultValue: 'We try each order up to {{tries}} times. A failed order is kept {{days}} days for a new try. After that it comes back to you.' })}</p>
          </div>
        )}

        {/* Password Section */}
        <div className="cp-card">
          <h3 className="cp-card-title"><Lock width={18} height={18} /> {t('merchant.settings.changePassword', 'Change Password')}</h3>
          {pwMsg.text && <div className={`ca-alert ca-alert-${pwMsg.type}`}>{pwMsg.type === 'error' ? <WarningTriangle width={16} height={16} /> : <Check width={16} height={16} />}{pwMsg.text}</div>}
          <form onSubmit={changePassword}>
            <div className="cp-form-grid">
              <div className="cp-form-group cp-span-2">
                <label className="cp-form-label">{t('merchant.settings.currentPassword', 'Current Password')}</label>
                <input type="password" className="cp-form-input" value={pw.current} onChange={e => setPw(p => ({ ...p, current: e.target.value }))} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{t('merchant.settings.newPassword', 'New Password')}</label>
                <input type="password" className="cp-form-input" placeholder={passwordHint(t)} value={pw.newPw} onChange={e => setPw(p => ({ ...p, newPw: e.target.value }))} />
              </div>
              <div className="cp-form-group">
                <label className="cp-form-label">{t('merchant.settings.confirmPassword', 'Confirm Password')}</label>
                <input type="password" className="cp-form-input" value={pw.confirm} onChange={e => setPw(p => ({ ...p, confirm: e.target.value }))} />
              </div>
            </div>
            <button type="submit" className="cp-btn cp-btn-primary" disabled={savingPw} style={{ marginTop: 16 }}>
              {savingPw ? <span className="cp-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : <><Lock width={16} height={16} /> {t('merchant.settings.changePassword', 'Change Password')}</>}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
