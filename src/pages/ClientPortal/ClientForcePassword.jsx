/* ══════════════════════════════════════════════════════════════
 * ClientForcePassword.jsx — first sign-in with a password the courier set
 * The merchant chooses their own before using the portal (the API answers everything else with
 * PASSWORD_CHANGE_REQUIRED until then). Shown by MerchantRoute instead of the page asked for.
 * ══════════════════════════════════════════════════════════════ */
import { useState, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, WarningTriangle } from 'iconoir-react';
import { passwordError, passwordHint } from '../../lib/validation';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';
import './ClientPages.css';

export default function ClientForcePassword() {
  const { t } = useTranslation();
  const { user, tenant, setUser, logout } = useContext(AuthContext);
  const [pw, setPw] = useState({ current: '', newPw: '', confirm: '' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const company = tenant?.name || user?.tenant?.name || '';

  const submit = async (e) => {
    e.preventDefault();
    if (pw.newPw !== pw.confirm) { setErr(t('validation.password_mismatch', 'Passwords do not match')); return; }
    if (pw.newPw === pw.current) { setErr(t('merchant.force_pw.same', 'Choose a password different from the temporary one')); return; }
    const pwError = passwordError(pw.newPw, t); // shared policy: 8+ chars, letter + number, not common
    if (pwError) { setErr(pwError); return; }
    setSaving(true); setErr('');
    const res = await api.put('/client-portal/auth/change-password', { current_password: pw.current, new_password: pw.newPw }).catch(() => null);
    setSaving(false);
    if (res?.success) {
      const next = { ...user, must_change_password: false };
      localStorage.setItem('crm_user', JSON.stringify(next));
      setUser(next);
    } else {
      setErr(res?.message || t('merchant.settings.password_change_failed', 'Change failed'));
    }
  };

  const field = (key, label, extra = {}) => (
    <div className="cp-form-group cp-span-2">
      <label className="cp-form-label" htmlFor={`fp-${key}`}>{label}</label>
      <input id={`fp-${key}`} type="password" className="cp-form-input" value={pw[key]}
        onChange={e => setPw(p => ({ ...p, [key]: e.target.value }))} required {...extra} />
    </div>
  );

  return (
    <div className="cp-force-wrap">
      <div className="cp-card cp-force-card">
        <h1 className="cp-card-title"><Lock width={20} height={20} /> {t('merchant.force_pw.title', 'Choose your own password')}</h1>
        <p className="cp-force-intro">
          {company
            ? t('merchant.force_pw.intro', '{{company}} gave you a temporary password. Choose your own to continue.', { company })
            : t('merchant.force_pw.intro_plain', 'You signed in with a temporary password. Choose your own to continue.')}
        </p>
        {err && <div className="ca-alert ca-alert-error" role="alert"><WarningTriangle width={16} height={16} />{err}</div>}
        <form onSubmit={submit}>
          <div className="cp-form-grid">
            {field('current', t('merchant.force_pw.current', 'Temporary password'), { autoComplete: 'current-password', autoFocus: true })}
            {field('newPw', t('merchant.settings.newPassword', 'New Password'), { autoComplete: 'new-password', placeholder: passwordHint(t) })}
            {field('confirm', t('merchant.settings.confirmPassword', 'Confirm Password'), { autoComplete: 'new-password' })}
          </div>
          <button type="submit" className="cp-btn cp-btn-primary cp-force-submit" disabled={saving}>
            {saving ? <span className="cp-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : t('merchant.force_pw.save', 'Save and continue')}
          </button>
        </form>
        <button type="button" className="cp-force-signout" onClick={() => logout()}>
          {t('merchant.force_pw.sign_out', 'Sign out')}
        </button>
      </div>
    </div>
  );
}
