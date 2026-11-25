/* ══════════════════════════════════════════════════════════════
 * ClientResetPassword.jsx — Password Reset & Merchant Invite Landing
 *
 * Two modes (driven by the ?invite=1 query param):
 *   • reset  — "Reset Password" for an existing merchant
 *   • invite — "Welcome aboard 🎉 / Set up your account" onboarding for a
 *              merchant created by an admin (first-time activation)
 * Both POST to the same /client-portal/auth/reset-password endpoint.
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../../lib/rtl';
import {
  Lock, CheckCircle, WarningTriangle, EyeClosed, Eye,
  Packages, MapPin, Page, Bell,
} from 'iconoir-react';
import { passwordError, passwordHint } from '../../lib/validation';
import PasswordStrength from '../../components/PasswordStrength';
import CapsLockHint, { useCapsLock } from '../../components/CapsLockHint';
import './ClientAuth.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const PERKS = [
  { icon: Packages, key: 'merchant.resetPassword.perk_orders',        text: 'Create & manage delivery orders' },
  { icon: MapPin,   key: 'merchant.resetPassword.perk_tracking',      text: 'Track every shipment in real time' },
  { icon: Page,     key: 'merchant.resetPassword.perk_invoices',      text: 'Download invoices & statements' },
  { icon: Bell,     key: 'merchant.resetPassword.perk_notifications', text: 'Instant status notifications' },
];

export default function ClientResetPassword() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const navigate  = useNavigate();
  const token     = params.get('token') || '';
  const isInvite  = params.get('invite') === '1';

  const [password, setPassword]   = useState('');
  const [confirm, setConfirm]     = useState('');
  const [showPw, setShowPw]       = useState(false);
  const [loading, setLoading]     = useState(false);
  const [status, setStatus]       = useState('form'); // form | success | error
  const [message, setMessage]     = useState('');

  const pwCaps  = useCapsLock();
  const cpwCaps = useCapsLock();

  // Keep the page direction in sync with the language (same rule as Layout)
  useEffect(() => {
    document.documentElement.dir = isRtlLang(i18n.language) ? 'rtl' : 'ltr';
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const pwError = passwordError(password, t); // shared policy
    if (pwError) { setMessage(pwError); return; }
    if (password !== confirm) { setMessage(t('validation.password_mismatch', 'Passwords do not match')); return; }
    setLoading(true); setMessage('');

    try {
      const res = await fetch(`${API_URL}/client-portal/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: password }),
      });
      const data = await res.json();
      if (data.success) setStatus('success');
      else { setStatus('error'); setMessage(data.message || t('auth.something_wrong', 'Something went wrong. Please try again.')); }
    } catch { setStatus('error'); setMessage(t('auth.network_error', 'Network error. Please try again.')); }
    setLoading(false);
  };

  const accent = '#f97316';

  return (
    <div className="ca-page">
      <div className="ca-panel-form" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', width: '100%', maxWidth: '100%' }}>
        <div className="ca-form-container" style={{ maxWidth: 440 }}>

          {/* ── Missing token ── */}
          {!token && (
            <div style={{ textAlign: 'center' }}>
              <WarningTriangle width={56} height={56} style={{ color: '#ef4444', margin: '0 auto 16px' }} />
              <h2>{t('merchant.resetPassword.invalid_link_title', 'Invalid Link')}</h2>
              <p className="ca-subtitle">{t('merchant.resetPassword.invalid_link_text', 'This link is invalid or has expired.')}</p>
              {/* Invite links come from an admin; only password resets can be re-requested */}
              {!isInvite && (
                <button className="ca-btn ca-btn-primary" onClick={() => navigate('/merchant/forgot-password')} style={{ marginTop: 24 }}>{t('merchant.resetPassword.request_new_link', 'Request a new link')}</button>
              )}
              <button className="ca-btn" onClick={() => navigate('/merchant/login')} style={{ marginTop: isInvite ? 24 : 12 }}>{t('merchant.resetPassword.back_to_login', 'Back to Login')}</button>
            </div>
          )}

          {/* ── Form ── */}
          {token && status === 'form' && (
            <>
              {isInvite ? (
                <div style={{ textAlign: 'center', marginBottom: 22 }}>
                  <div style={{
                    width: 64, height: 64, borderRadius: 18, margin: '0 auto 16px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'linear-gradient(135deg, #fb923c 0%, #f97316 100%)',
                    boxShadow: '0 10px 28px rgba(249,115,22,0.35)',
                  }}>
                    <CheckCircle width={32} height={32} color="#fff" />
                  </div>
                  <h2 style={{ color: '#0f172a', margin: 0, fontSize: 24 }}>{t('merchant.resetPassword.invite_title', 'Welcome aboard! 🎉')}</h2>
                  <p className="ca-subtitle" style={{ marginTop: 6 }}>
                    {t('merchant.resetPassword.invite_subtitle', 'Set a password to activate your merchant account')}
                  </p>
                </div>
              ) : (
                <div style={{ textAlign: 'center', marginBottom: 24 }}>
                  <Lock width={40} height={40} style={{ color: accent, margin: '0 auto 12px' }} />
                  <h2 style={{ color: '#0f172a', margin: 0 }}>{t('merchant.resetPassword.title', 'Reset Password')}</h2>
                  <p className="ca-subtitle">{t('merchant.resetPassword.subtitle', 'Enter your new password below')}</p>
                </div>
              )}

              {/* Perks (invite only) */}
              {isInvite && (
                <div style={{
                  background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 14,
                  padding: '14px 16px', margin: '0 0 22px',
                }}>
                  {PERKS.map(({ icon: Icon, key, text }, i) => (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '6px 0', fontSize: 13.5, color: '#7c2d12', fontWeight: 500,
                    }}>
                      <span style={{
                        width: 26, height: 26, borderRadius: 8, flexShrink: 0,
                        background: '#fff', border: '1px solid #fed7aa',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                        <Icon width={15} height={15} color={accent} />
                      </span>
                      {t(key, text)}
                    </div>
                  ))}
                </div>
              )}

              {message && <div className="ca-alert ca-alert-error" role="alert"><WarningTriangle width={16} height={16} />{message}</div>}

              <form onSubmit={handleSubmit} noValidate>
                <div className="ca-field">
                  <label className="ca-label">
                    {isInvite
                      ? t('merchant.resetPassword.create_password', 'Create Password')
                      : t('merchant.resetPassword.new_password', 'New Password')}
                  </label>
                  <div className="ca-input-wrap">
                    <Lock width={18} height={18} />
                    <input type={showPw ? 'text' : 'password'} className="ca-input" placeholder={passwordHint(t)}
                      value={password} onChange={e => { setPassword(e.target.value); setMessage(''); }} {...pwCaps.inputProps}
                      autoComplete="new-password" required autoFocus />
                    <button type="button" className="ca-eye-btn" onClick={() => setShowPw(!showPw)} aria-pressed={showPw}
                      aria-label={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                      title={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}>
                      {showPw ? <EyeClosed width={18} height={18} /> : <Eye width={18} height={18} />}
                    </button>
                  </div>
                  <CapsLockHint active={pwCaps.on} />

                  {/* Strength meter + policy checklist (shared with signup / register) */}
                  <PasswordStrength password={password} />
                </div>

                <div className="ca-field">
                  <label className="ca-label">{t('merchant.register.confirmPassword', 'Confirm Password')}</label>
                  <div className="ca-input-wrap">
                    <Lock width={18} height={18} />
                    <input type={showPw ? 'text' : 'password'} className="ca-input" placeholder="••••••••"
                      value={confirm} onChange={e => { setConfirm(e.target.value); setMessage(''); }} {...cpwCaps.inputProps}
                      autoComplete="new-password" required />
                  </div>
                  <CapsLockHint active={cpwCaps.on} />
                  {confirm && confirm !== password && (
                    <p style={{ margin: '6px 0 0', fontSize: 12, color: '#ef4444', fontWeight: 500 }}>
                      {t('merchant.resetPassword.mismatch', "Passwords don't match")}
                    </p>
                  )}
                </div>

                <button type="submit" className="ca-btn" disabled={loading}>
                  {loading ? <span className="ca-spinner" style={{ width: 20, height: 20 }} />
                    : (isInvite
                      ? t('merchant.resetPassword.activate', 'Activate My Account')
                      : t('merchant.resetPassword.submit', 'Reset Password'))}
                </button>
              </form>
            </>
          )}

          {/* ── Success ── */}
          {status === 'success' && (
            <div style={{ textAlign: 'center' }}>
              <CheckCircle width={56} height={56} style={{ color: '#22c55e', margin: '0 auto 16px' }} />
              <h2 style={{ color: '#0f172a' }}>
                {isInvite
                  ? t('merchant.resetPassword.invite_success_title', "You're all set! 🎉")
                  : t('merchant.resetPassword.success_title', 'Password Reset!')}
              </h2>
              <p className="ca-subtitle">
                {isInvite
                  ? t('merchant.resetPassword.invite_success_text', 'Your merchant account is now active. Log in to get started.')
                  : t('merchant.resetPassword.success_text', 'Your password has been updated. You can now log in.')}
              </p>
              <button className="ca-btn" onClick={() => navigate('/merchant/login')} style={{ marginTop: 24 }}>
                {isInvite
                  ? t('merchant.resetPassword.go_to_portal', 'Go to My Portal')
                  : t('merchant.go_to_login', 'Go to Login')}
              </button>
            </div>
          )}

          {/* ── Error ── */}
          {status === 'error' && (
            <div style={{ textAlign: 'center' }}>
              <WarningTriangle width={56} height={56} style={{ color: '#ef4444', margin: '0 auto 16px' }} />
              <h2 style={{ color: '#0f172a' }}>
                {isInvite
                  ? t('merchant.resetPassword.invite_failed_title', 'Activation Failed')
                  : t('merchant.resetPassword.failed_title', 'Reset Failed')}
              </h2>
              <p className="ca-subtitle">{message}</p>
              {!isInvite && (
                <button className="ca-btn ca-btn-primary" onClick={() => navigate('/merchant/forgot-password')} style={{ marginTop: 24 }}>{t('merchant.resetPassword.request_new_link', 'Request a new link')}</button>
              )}
              <button className="ca-btn" onClick={() => navigate('/merchant/login')} style={{ marginTop: isInvite ? 24 : 12 }}>{t('merchant.resetPassword.back_to_login', 'Back to Login')}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
