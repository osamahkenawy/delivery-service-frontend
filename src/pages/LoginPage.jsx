import { useState, useContext, useRef, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useTranslation, Trans } from 'react-i18next';
import { Eye, EyeClosed, WarningTriangle, Mail, ArrowLeft, ArrowRight, CheckCircle, User, Lock, Shop } from 'iconoir-react';
import { AuthContext } from '../context/AuthContext';
import { isValidEmail } from '../lib/validation';
import { rememberSession, SIGNUP_READY_KEY, peekSignedOutReason, clearSignedOutReason } from '../lib/authSession';
import LanguageSwitcher from '../components/LanguageSwitcher';
import CapsLockHint, { useCapsLock } from '../components/CapsLockHint';
import ConnectBanner from '../components/ai/ConnectBanner';
import './LoginPage.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

/* Mounted by /login and by /forgot-password (initialView="forgot") */
export default function LoginPage({ initialView = 'login' }) {
  const { t } = useTranslation();
  const location = useLocation();
  /* ── Login state ── */
  // Signed up, but the automatic sign-in failed: the address is filled in and the page says why.
  // Read once and cleared, so it doesn't come back on a reload or for the next person.
  const [readyEmail] = useState(() => { try { return sessionStorage.getItem(SIGNUP_READY_KEY) || ''; } catch { return ''; } });
  useEffect(() => { try { sessionStorage.removeItem(SIGNUP_READY_KEY); } catch { /* nothing saved */ } }, []);
  const [username, setUsername] = useState(readyEmail);
  const [password, setPassword] = useState('');
  const [showPw,   setShowPw]   = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState('');
  // Why the last session ended (30 minutes without use, or ended on the server): said once, then cleared
  const [signedOut] = useState(() => peekSignedOutReason());
  useEffect(() => { clearSignedOutReason(); }, []);
  const passwordRef = useRef(null);
  const pwCaps = useCapsLock();

  /* ── Forgot-password state ── */
  const [view,     setView]     = useState(initialView); // 'login' | 'forgot' | 'sent' | 'verify'
  const [fpEmail,  setFpEmail]  = useState(location.state?.email || '');
  const [fpLoading,setFpLoading]= useState(false);
  const [fpError,  setFpError]  = useState('');

  /* ── Resend verification state ── */
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMsg,     setResendMsg]     = useState(null); // { ok, text }

  /* ── Branding state ── */
  const [branding, setBranding] = useState(null);

  const { login } = useContext(AuthContext);
  const navigate  = useNavigate();

  /* ── Fetch tenant branding on mount ── */
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/branding`);
        const json = await res.json();
        if (json.success && json.data) setBranding(json.data);
      } catch { /* fallback to default logo */ }
    })();
  }, []);

  /* ── Login submit ── */
  const usernameRef = useRef(null);
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    // Same inline message as the merchant login instead of the browser's own tooltip
    if (!username.trim() || !password) {
      setError(t('auth.login_missing_fields', 'Please enter your username or email and your password.'));
      (username.trim() ? passwordRef : usernameRef).current?.focus();
      return;
    }
    setLoading(true);
    try {
      const result = await login(username, password, { remember });
      if (result.success) {
        // Same "Remember me" behaviour as the merchant portal (see lib/authSession.js)
        rememberSession(remember);
        navigate(result.role === 'driver' ? '/driver/orders' : readyEmail ? '/live-map?welcome=1' : '/'); // '/' = the role's start page (Dispatch, release 1.5a)
      } else if (result.code === 'EMAIL_NOT_VERIFIED') {
        // Switch to verification view with the entered email
        setView('verify');
        setResendMsg(null);
      } else if (/invalid credentials/i.test(result.message || '')) {
        // Wrong username/password: start the next attempt from a clean password field,
        // so a stale autofilled password isn't silently re-submitted
        setError(t('auth.invalid_credentials'));
        setPassword('');
        setTimeout(() => passwordRef.current?.focus(), 0);
      } else {
        setError(result.message || t('auth.invalid_credentials'));
      }
    } catch {
      setError(t('auth.error_occurred'));
    } finally {
      setLoading(false);
    }
  };

  /* ── Resend verification email ── */
  const handleResendVerification = async () => {
    setResendLoading(true);
    setResendMsg(null);
    try {
      const res = await fetch(`${API_URL}/public/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: username }),
      });
      const data = await res.json().catch(() => ({}));
      setResendMsg(data.success
        ? { ok: true,  text: t('merchant.resend_success', 'Verification email sent! Check your inbox.') }
        : { ok: false, text: data.message || t('merchant.resend_failed', 'Failed to send. Please try again.') });
    } catch {
      setResendMsg({ ok: false, text: t('auth.network_error', 'Network error. Please try again.') });
    } finally {
      setResendLoading(false);
    }
  };

  /* ── Forgot-password submit ── */
  const handleForgot = async (e) => {
    e.preventDefault();
    if (!isValidEmail(fpEmail)) { setFpError(t('validation.email_invalid', 'Please enter a valid email address')); return; }
    setFpError('');
    setFpLoading(true);
    try {
      const res  = await fetch(`${API_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fpEmail }),
      });
      const data = await res.json();
      if (data.success) {
        setView('sent');
      } else {
        setFpError(data.message || t('auth.something_wrong'));
      }
    } catch {
      setFpError(t('auth.network_error'));
    } finally {
      setFpLoading(false);
    }
  };

  /* ── Use tenant branding logo if available ── */
  const rawLogo = null; // Login always uses default Traseallo logo
  const logoSrc = '/assets/images/logos/logo-full-color@3x.png';
  const logoAlt = branding?.name || 'Trasealla Solutions';

  return (
    <div className="tl-page">
      {/* ── Top bar: logo over the form, language over the panel ── */}
      <header className="tl-topbar">
        <img className="tl-logo" src={logoSrc} alt={logoAlt} width="720" height="240" />
        <LanguageSwitcher />
      </header>

      <main className="tl-form-col">
        <div className="tl-form-inner">

          {/* ── LOGIN VIEW ── */}
          {view === 'login' && (
            <div className="lp-view lp-view-enter">
              <ConnectBanner mode="login" />
              <h1 className="tl-title">{t('auth.login_title', 'Welcome back.')}</h1>
              <p className="tl-subtitle">{t('auth.welcome_subtitle')}</p>

              <form onSubmit={handleSubmit} className="tl-form" noValidate>
                {signedOut && !error && (
                  <p className="lp-account-ready" role="status">{signedOut === 'idle'
                    ? t('auth.signed_out_idle', 'You were signed out after 30 minutes without use. Sign in again to continue.')
                    : t('auth.signed_out_ended', 'Your session has ended. Please sign in again.')}</p>
                )}
                {readyEmail && !error && (
                  <p className="lp-account-ready" role="status">{t('signup.flow.account_ready')}</p>
                )}
                {error && (
                  <div className="lp-error" role="alert">
                    <WarningTriangle width={16} height={16} />&nbsp;{error}
                  </div>
                )}

                <div className="tl-field">
                  <label htmlFor="login-username">{t('auth.username_or_email')}</label>
                  <div className="tl-input-wrap">
                    <User className="tl-input-icon" width={22} height={22} aria-hidden="true" />
                    <input
                      id="login-username"
                      name="username"
                      ref={usernameRef}
                      type="text"
                      value={username}
                      onChange={e => { setUsername(e.target.value); setError(''); }}
                      placeholder={t('auth.username_placeholder')}
                      autoComplete="username"
                      required
                    />
                  </div>
                </div>

                <div className="tl-field">
                  <label htmlFor="login-password">{t('auth.password')}</label>
                  <div className="tl-input-wrap">
                    <Lock className="tl-input-icon" width={22} height={22} aria-hidden="true" />
                    <input
                      id="login-password"
                      name="password"
                      ref={passwordRef}
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={e => { setPassword(e.target.value); setError(''); }}
                      {...pwCaps.inputProps}
                      aria-describedby={pwCaps.on ? 'login-password-caps' : undefined}
                      placeholder={t('auth.password_placeholder')}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      className="tl-eye"
                      onClick={() => setShowPw(p => !p)}
                      aria-label={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                      title={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                      aria-pressed={showPw}
                    >
                      {showPw ? <EyeClosed width={20} height={20} /> : <Eye width={20} height={20} />}
                    </button>
                  </div>
                  <CapsLockHint active={pwCaps.on} id="login-password-caps" />
                </div>

                <div className="tl-row">
                  <label className="tl-remember">
                    <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                    {t('auth.remember_me', 'Remember me')}
                  </label>
                  {/* Real route (not in-page state) so the form is linkable and survives reloads */}
                  <Link to="/forgot-password" state={{ email: username.includes('@') ? username.trim() : '' }} className="tl-forgot">
                    {t('auth.forgot_password_link')}
                  </Link>
                </div>

                <button type="submit" className="tl-submit" disabled={loading}>
                  {loading ? <span className="lp-spinner" /> : null}
                  {loading ? t('auth.signing_in') : t('auth.sign_in')}
                  {!loading && <ArrowRight className="tl-arrow" width={20} height={20} strokeWidth={2} aria-hidden="true" />}
                </button>
              </form>

              <p className="tl-trial">
                {t('auth.login_new_here', 'New to Traseallo?')}{' '}
                <a href="/signup">{t('signup.start_trial_btn', 'Start free trial')}</a>
              </p>
            </div>
          )}

          {/* ── FORGOT PASSWORD VIEW ── */}
          {view === 'forgot' && (
            <div className="lp-view lp-view-enter">
              <button type="button" className="lp-back-view" onClick={() => navigate('/login')}>
                <ArrowLeft width={14} height={14} /> {t('auth.back_to_sign_in')}
              </button>

              <div className="lp-fp-icon">
                <Mail width={26} height={26} />
              </div>
              <h1 style={{ marginBottom: 8 }}>{t('auth.forgot_password_title')}</h1>
              <p className="lp-subtitle">{t('auth.forgot_password_subtitle')}</p>

              <form onSubmit={handleForgot} className="login-form" style={{ marginTop: 24 }} noValidate>
                {fpError && (
                  <div className="lp-error" role="alert">
                    <WarningTriangle width={16} height={16} />&nbsp;{fpError}
                  </div>
                )}
                <div className="lp-field">
                  <label htmlFor="fp-email">{t('auth.email_address')}</label>
                  <input
                    id="fp-email"
                    type="email"
                    value={fpEmail}
                    onChange={e => { setFpEmail(e.target.value); setFpError(''); }}
                    placeholder={t('auth.email_placeholder')}
                    autoComplete="email"
                    required
                  />
                </div>
                <button type="submit" className="lp-btn-primary" disabled={fpLoading}>
                  {fpLoading ? <span className="lp-spinner" /> : null}
                  {fpLoading ? t('auth.sending') : t('auth.send_reset_link')}
                </button>
              </form>
            </div>
          )}

          {/* ── SENT VIEW ── */}
          {view === 'sent' && (
            <div className="lp-view lp-view-enter lp-sent-view">
              <div className="lp-sent-icon">
                <CheckCircle width={32} height={32} />
              </div>
              <h1 style={{ marginBottom: 8 }}>{t('auth.check_inbox')}</h1>
              <p className="lp-subtitle" style={{ marginBottom: 20 }}
                dangerouslySetInnerHTML={{ __html: t('auth.check_inbox_desc', { email: fpEmail }) }}
              />
              <div className="lp-sent-tips">
                <p style={{ margin: '0 0 8px', fontWeight: 700, fontSize: 13, color: '#374151' }}>{t('auth.didnt_get_email')}</p>
                <ul className="lp-tips-list">
                  <li>{t('auth.check_spam')}</li>
                  <li>{t('auth.check_correct_email')}</li>
                  <li>{t('auth.link_expires')}</li>
                </ul>
              </div>
              <button
                type="button"
                className="lp-btn-primary"
                style={{ marginTop: 20 }}
                onClick={() => navigate('/login')}
              >
                {t('auth.back_to_sign_in')}
              </button>
              <button
                type="button"
                className="lp-back-view"
                style={{ marginTop: 12 }}
                onClick={() => { setView('forgot'); setFpError(''); }}
              >
                {t('auth.try_different_email')}
              </button>
            </div>
          )}

          {/* ── EMAIL VERIFICATION REQUIRED VIEW ── */}
          {view === 'verify' && (
            <div className="lp-view lp-view-enter lp-sent-view">
              <div className="lp-fp-icon" style={{ background: '#fef3c7', color: '#d97706' }}>
                <Mail width={26} height={26} />
              </div>
              <h1 style={{ marginBottom: 8 }}>{t('auth.verify_required_title', 'Email Verification Required')}</h1>
              <p className="lp-subtitle" style={{ marginBottom: 12 }}>
                <Trans
                  i18nKey="auth.verify_required_desc"
                  defaults="Your email <strong>{{email}}</strong> has not been verified yet. Please check your inbox for the verification link."
                  values={{ email: username }}
                  components={{ strong: <strong /> }}
                />
              </p>

              <div className="lp-sent-tips">
                <p style={{ margin: '0 0 8px', fontWeight: 700, fontSize: 13, color: '#374151' }}>{t('auth.didnt_get_email')}</p>
                <ul className="lp-tips-list">
                  <li>{t('auth.check_spam')}</li>
                  <li>{t('auth.check_correct_email')}</li>
                  <li>{t('auth.verify_resend_tip', 'Click the button below to resend the verification')}</li>
                </ul>
              </div>

              {resendMsg && (
                <div role={resendMsg.ok ? 'status' : 'alert'} style={{
                  marginTop: 16, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.5,
                  background: resendMsg.ok ? '#f0fdf4' : '#fef2f2',
                  border: resendMsg.ok ? '1px solid #bbf7d0' : '1px solid #fecaca',
                  color: resendMsg.ok ? '#166534' : '#dc2626',
                }}>
                  {resendMsg.text}
                </div>
              )}

              <button
                type="button"
                className="lp-btn-primary"
                style={{ marginTop: 20, background: '#f94c29', color: '#fff' }}
                onClick={handleResendVerification}
                disabled={resendLoading}
              >
                {resendLoading ? <span className="lp-spinner" /> : <Mail width={16} height={16} />}
                {resendLoading ? t('auth.sending', 'Sending…') : t('merchant.resend_verification', 'Resend verification email')}
              </button>

              <button
                type="button"
                className="lp-back-view"
                style={{ marginTop: 12 }}
                onClick={() => { setView('login'); setError(''); setResendMsg(null); }}
              >
                <ArrowLeft width={14} height={14} /> {t('auth.back_to_sign_in')}
              </button>
            </div>
          )}

          <div className="tl-merchant">
            <a href="/merchant/login">
              <Shop width={26} height={26} aria-hidden="true" />
              <span>{t('auth.merchant_login')}</span>
              <ArrowRight className="tl-arrow" width={18} height={18} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        </div>

        <p className="tl-copy"><bdi dir="ltr">© {new Date().getFullYear()} Traseallo</bdi></p>
      </main>

      {/* ── Brand panel ── */}
      <aside className="tl-panel" aria-hidden="true">
        <div className="tl-panel-text">
          <p className="tl-panel-title">
            <span>{t('auth.login_panel_title_1', 'Your deliveries.')}</span>
            <span className="tl-panel-accent">{t('auth.login_panel_title_2', 'One clear view.')}</span>
          </p>
          <p className="tl-panel-sub">{t('auth.login_panel_text', 'Keep your team connected and every order moving.')}</p>
        </div>
        <div className="tl-panel-art">
          <img src="/assets/images/login/login-map.webp" alt="" width="1470" height="1070" decoding="async" />
        </div>
      </aside>
    </div>
  );
}
