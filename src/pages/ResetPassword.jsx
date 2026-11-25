import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Eye, EyeClosed, WarningTriangle, CheckCircle, Key } from 'iconoir-react';
import './LoginPage.css';
import { useTranslation } from 'react-i18next';
import { passwordError, passwordHint } from '../lib/validation';
import PasswordStrength from '../components/PasswordStrength';
import CapsLockHint, { useCapsLock } from '../components/CapsLockHint';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ResetPassword() {
  const { t } = useTranslation();
  const [searchParams]          = useSearchParams();
  const token                   = searchParams.get('token');
  const navigate                = useNavigate();

  const [password,    setPassword]    = useState('');
  const [confirm,     setConfirm]     = useState('');
  const [showPw,      setShowPw]      = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState('');
  const [done,        setDone]        = useState(false);
  const [linkInvalid, setLinkInvalid] = useState(false);
  const pwCaps  = useCapsLock();
  const cpwCaps = useCapsLock();
  // Clear a validation/server error once the user edits (the missing-link error stays,
  // and so does the "request a new link" prompt after an expired link)
  const clearError = () => { if (token) setError(''); };

  /* Validate token presence */
  useEffect(() => {
    if (!token) setError(t('resetPassword.missing_token'));
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const pwError = passwordError(password, t);
    if (pwError) { setError(pwError); return; }
    if (password !== confirm) { setError(t('resetPassword.passwords_no_match')); return; }

    setError('');
    setLoading(true);
    try {
      const res  = await fetch(`${API_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: password }),
      });
      const data = await res.json();
      if (data.success) {
        setDone(true);
      } else {
        setError(data.message || t('resetPassword.reset_failed'));
        setLinkInvalid(res.status === 400);
      }
    } catch {
      setError(t('resetPassword.network_error'));
    } finally {
      setLoading(false);
    }
  };

  const eyeLabel = (shown) => (shown ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password'));

  return (
    <div className="login-page">
      <div className="login-left">
        <div className="login-content">
          <div className="login-header">
            <div className="logo">
              <img
                src="/assets/images/logos/trasealla_logo_logistics_without_bg.png"
                alt="Trasealla Solutions"
                onError={e => { e.target.style.display='none'; e.target.nextSibling.style.display='block'; }}
              />
              <span style={{ display:'none', fontSize:28, fontWeight:800, color:'#244066' }}>Trasealla</span>
            </div>
          </div>

          {/* ── SUCCESS STATE ── */}
          {done ? (
            <div className="lp-view lp-view-enter lp-sent-view">
              <div className="lp-sent-icon">
                <CheckCircle width={32} height={32} />
              </div>
              <h1 style={{ marginBottom: 8 }}>{t("resetPassword.updated_title")}</h1>
              <p className="lp-subtitle" style={{ marginBottom: 24 }}>
                {t('resetPassword.success_message')}
              </p>
              <button
                type="button"
                className="lp-btn-primary"
                onClick={() => navigate('/login')}
              >
                {t('resetPassword.go_to_sign_in')}
              </button>
            </div>
          ) : (
            /* ── RESET FORM ── */
            <div className="lp-view lp-view-enter">
              <div className="lp-fp-icon">
                <Key width={26} height={26} />
              </div>
              <h1 style={{ marginBottom: 8 }}>{t("resetPassword.title")}</h1>
              <p className="lp-subtitle">{t("resetPassword.subtitle")}</p>

              <form onSubmit={handleSubmit} className="login-form" style={{ marginTop: 24 }} noValidate>
                {error && (
                  <div className="lp-error" role="alert">
                    <WarningTriangle width={16} height={16} />&nbsp;{error}
                  </div>
                )}

                {/* New password */}
                <div className="lp-field">
                  <label htmlFor="reset-password">{t("resetPassword.new_password")}</label>
                  <div className="lp-pw-wrap">
                    <input
                      id="reset-password"
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={e => { setPassword(e.target.value); clearError(); }}
                      {...pwCaps.inputProps}
                      placeholder={passwordHint(t)}
                      autoComplete="new-password"
                      required
                      disabled={!token}
                    />
                    <button type="button" className="lp-pw-eye" onClick={() => setShowPw(p => !p)}
                      aria-label={eyeLabel(showPw)} title={eyeLabel(showPw)} aria-pressed={showPw}>
                      {showPw ? <EyeClosed width={16} height={16} /> : <Eye width={16} height={16} />}
                    </button>
                  </div>
                  <CapsLockHint active={pwCaps.on} />
                  {/* Strength meter + policy checklist (shared with signup / register) */}
                  {token && <PasswordStrength password={password} />}
                </div>

                {/* Confirm password */}
                <div className="lp-field">
                  <label htmlFor="reset-confirm-password">{t("resetPassword.confirm_password")}</label>
                  <div className="lp-pw-wrap">
                    <input
                      id="reset-confirm-password"
                      type={showConfirm ? 'text' : 'password'}
                      value={confirm}
                      onChange={e => { setConfirm(e.target.value); clearError(); }}
                      {...cpwCaps.inputProps}
                      placeholder={t("resetPassword.confirm_password_placeholder")}
                      autoComplete="new-password"
                      required
                      disabled={!token}
                      style={confirm && confirm !== password ? { borderColor: '#ef4444' } : {}}
                    />
                    <button type="button" className="lp-pw-eye" onClick={() => setShowConfirm(p => !p)}
                      aria-label={eyeLabel(showConfirm)} title={eyeLabel(showConfirm)} aria-pressed={showConfirm}>
                      {showConfirm ? <EyeClosed width={16} height={16} /> : <Eye width={16} height={16} />}
                    </button>
                  </div>
                  <CapsLockHint active={cpwCaps.on} />
                  {confirm && confirm !== password && (
                    <p style={{ margin: '4px 0 0', fontSize: 11, color: '#ef4444', fontWeight: 600 }}>{t("resetPassword.mismatch")}</p>
                  )}
                </div>

                <button type="submit" className="lp-btn-primary" disabled={loading || !token}>
                  {loading ? <span className="lp-spinner" /> : null}
                  {loading ? t('resetPassword.saving') : t('resetPassword.set_new_password')}
                </button>
              </form>

              <div style={{ textAlign:'center', marginTop:16 }}>
                {/* Missing / expired token → straight back to the request form */}
                {(!token || linkInvalid) && (
                  <p style={{ margin: '0 0 10px' }}>
                    <Link to="/forgot-password" className="lp-forgot-link" style={{ fontSize: 13 }}>
                      {t('resetPassword.request_new_link', 'Request a new reset link')}
                    </Link>
                  </p>
                )}
                <a href="/login" style={{ fontSize:13, color:'#64748b', fontWeight:600 }}>
                  &larr; {t('resetPassword.back_to_sign_in')}
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="login-right" aria-hidden="true" />
    </div>
  );
}
