/* ══════════════════════════════════════════════════════════════
 * ClientLogin.jsx — Merchant Portal Login Page
 * Routes: /merchant/login, /merchant/forgot-password (initialView="forgot")
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Eye, EyeClosed, Mail, Lock, WarningTriangle, ShieldCheck, ArrowRight,
  Upload, Printer, DeliveryTruck, Wallet, User,
} from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import { isValidEmail } from '../../lib/validation';
import { rememberSession, peekSignedOutReason, clearSignedOutReason } from '../../lib/authSession';
import { declinedMessage } from '../../lib/merchantPause';
import { SignupSteps } from './ClientWaiting';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import CapsLockHint, { useCapsLock } from '../../components/CapsLockHint';
import './ClientAuth.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// Alerts are kept in state as { key, message? } and translated at render time, so a
// message that's already showing follows a language switch (a server `message` wins).
const MESSAGE_DEFAULTS = {
  'merchant.login_missing_fields': 'Please enter your email or phone and your password.',
  'auth.invalid_credentials':      'Invalid email or password',
  'auth.error_occurred':           'An error occurred. Please try again.',
  'auth.network_error':            'Network error. Please try again.',
  'auth.something_wrong':          'Something went wrong. Please try again.',
  'validation.email_invalid':      'Please enter a valid email address',
  'merchant.resend_failed':        'Failed to send. Please try again.',
  'merchant.resend_error':         'Connection error. Please try again.',
  'merchant.login.deactivated':    'Your account is deactivated. Please contact your delivery company.',
};

export default function ClientLogin({ initialView = 'login' }) {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();

  // Sent here by lib/api.js when the portal refused the session: ?reason=unverified | inactive | declined
  const signOutReason = new URLSearchParams(location.search).get('reason');
  const [email, setEmail]       = useState(() => {
    if (signOutReason !== 'unverified') return '';
    try { return sessionStorage.getItem('merchant_reauth_email') || ''; } catch { return ''; }
  });
  const [password, setPassword] = useState('');
  const [showPw, setShowPw]     = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading]   = useState(false);
  // { key, message? }, or { declined: { company, phone } } for a sign up the company declined (release 1.8e): lib/api.js
  // and the session check keep the company and its phone for this page
  const [error, setError]       = useState(() => {
    if (signOutReason === 'inactive') return { key: 'merchant.login.deactivated' };
    let declined = null;
    try { declined = JSON.parse(sessionStorage.getItem('merchant_declined') || 'null'); } catch { /* ignore */ }
    return declined || signOutReason === 'declined' ? { declined: declined || {} } : null;
  });
  const [unverified, setUnverified] = useState(signOutReason === 'unverified');
  // Why the last session ended (30 minutes without use, or ended on the server): said once, then cleared
  const [signedOut] = useState(() => peekSignedOutReason());
  useEffect(() => { clearSignedOutReason(); }, []);
  useEffect(() => { try { ['merchant_reauth_email', 'merchant_declined'].forEach(k => sessionStorage.removeItem(k)); } catch { /* ignore */ } }, []);
  const emailRef    = useRef(null);
  const passwordRef = useRef(null);
  const pwCaps = useCapsLock();

  // Declined: "{company} didn't open a merchant account for you", and the company's phone when it has one. tooMany:
  // the 5 resends per address in 15 minutes (D154), in their language rather than the server's English. sent: the
  // server answers yes whether or not an email went (one inbox gets 5 in 15 minutes, and nothing says which addresses
  // exist), so the line promises no new email: the newest one's link works either way
  const msgText = (m) => (m
    ? (m.declined ? declinedMessage(t, { company: m.declined.company || linkCompany, phone: m.declined.phone })
      : m.sent ? t('portalSignup.resend_check', 'Check your inbox and spam for our newest email and open its link. Nothing there? Wait a few minutes and try again.')
        : m.tooMany ? t('portalSignup.resend_too_many', 'Too many requests for this email. Wait a few minutes and try again.')
          : (m.message || t(m.key, MESSAGE_DEFAULTS[m.key])))
    : '');
  // (page direction / <html lang> are kept in sync by LanguageSwitcher)

  const [resendLoading, setResendLoading] = useState(false);
  const [resendMsg, setResendMsg] = useState(null); // { key, message? }, { sent: true } or { tooMany: true }
  const [view, setView]         = useState(initialView);
  const [fpEmail, setFpEmail]   = useState(location.state?.email || '');
  const [fpLoading, setFpLoading] = useState(false);
  const [fpError, setFpError]   = useState(null); // { key, message? }
  const [branding, setBranding] = useState(null);
  // A company's merchant link (/merchant/login?tenant=<company>) shows that company's branding and
  // carries the company over to "Register"
  const tenantSlug = (new URLSearchParams(location.search).get('tenant') || '').trim().toLowerCase();
  // That company's name (the platform's own branding has no country field), for words that name it
  const linkCompany = tenantSlug && branding && 'country' in branding ? branding.name || null : null;

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/branding${tenantSlug ? `?slug=${encodeURIComponent(tenantSlug)}` : ''}`);
        const data = await res.json();
        if (data.success && data.data) setBranding(data.data);
      } catch { /* fallback */ }
    })();
  }, []);

  useEffect(() => {
    if (user && user.role === 'client') navigate('/merchant/dashboard');
  }, [user, navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setUnverified(false);
    setResendMsg(null);
    if (!email.trim() || !password) {
      setError({ key: 'merchant.login_missing_fields' });
      (email.trim() ? passwordRef : emailRef).current?.focus();
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), password, remember: !!remember, ...(tenantSlug ? { tenant_slug: tenantSlug } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        localStorage.setItem('crm_token', data.data.token);
        localStorage.setItem('crm_user', JSON.stringify(data.data));
        if (data.data.tenant) localStorage.setItem('crm_tenant', JSON.stringify(data.data.tenant));
        // "Remember me" unchecked → this sign-in ends when the browser closes (lib/authSession.js)
        rememberSession(remember);
        window.location.href = '/merchant/dashboard';
      } else {
        // Known refusals get the translated banner/message, not the server's English text
        if (data.code === 'EMAIL_NOT_VERIFIED') setUnverified(true);
        else setError(res.status === 401
          ? { key: 'auth.invalid_credentials' }
          : data.code === 'MERCHANT_INACTIVE'
            ? { key: 'merchant.login.deactivated' }
            : data.code === 'MERCHANT_DECLINED'
              ? { declined: { company: data.company || null, phone: data.phone || null } }
              : { key: 'auth.error_occurred', message: data.message });
        if (res.status === 401) {
          // Wrong credentials: next attempt starts from a clean password field
          setPassword('');
          setTimeout(() => passwordRef.current?.focus(), 0);
        }
      }
    } catch {
      setError({ key: 'auth.network_error' });
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    if (!isValidEmail(fpEmail)) { setFpError({ key: 'validation.email_invalid' }); return; }
    setFpError(null);
    setFpLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fpEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) setView('sent');
      else setFpError({ key: 'auth.something_wrong', message: data.message });
    } catch { setFpError({ key: 'auth.network_error' }); } finally { setFpLoading(false); }
  };

  const handleResendVerification = async () => {
    if (!email || resendLoading) return;
    setResendLoading(true);
    setResendMsg(null);
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      setResendMsg(data.success
        ? { sent: true }
        : data.code === 'RATE_LIMITED' ? { tooMany: true }
          : { key: 'merchant.resend_failed', message: data.message });
    } catch {
      setResendMsg({ key: 'merchant.resend_error' });
    } finally { setResendLoading(false); }
  };

  const fileUrl = (p) => '/api/file?path=' + encodeURIComponent(p.replace(/^\/uploads\//, ''));
  const brandName = branding?.name || 'Traseallo';
  // Card sits on white → colour logo; hero sits on navy → white logo (same fallbacks as Layout.jsx)
  const logoUrl = branding?.logo_url ? fileUrl(branding.logo_url) : '/assets/images/logos/logo-full-color@3x.png' /* approved Traseallo logo, not the old Trasealla one */;
  const heroLogoUrl = branding?.logo_url_white ? fileUrl(branding.logo_url_white) : '/assets/images/logos/logo-full-color_white@3x.png';

  const cardLogo = <img src={logoUrl} alt={brandName} className="cl-card-logo" />;

  // The hero says how it works and what the portal does, with the sign up page's words: no numbers and no claims the
  // product doesn't keep (release 1.8e review). Each word written out, so the strings check finds it
  const features = [
    { key: 'send',   tone: 'orange', Icon: Upload,        label: t('portalSignup.feat_send', 'Send orders one by one or upload a file') },
    { key: 'labels', tone: 'blue',   Icon: Printer,       label: t('portalSignup.feat_labels', 'Print labels') },
    { key: 'follow', tone: 'green',  Icon: DeliveryTruck, label: t('portalSignup.feat_follow', 'Follow every delivery') },
    { key: 'cash',   tone: 'purple', Icon: Wallet,        label: t('portalSignup.feat_cash', 'See your cash and statement') },
  ];

  return (
    <div className="ca-page cl-page">
      {/* Language switcher — page level (same component as the dispatch login) */}
      <div className="ca-topbar">
        <LanguageSwitcher />
      </div>

      {/* ── HERO (left; hidden ≤1024px) ──────────────────── */}
      <aside className="cl-hero">
        <div className="cl-hero-art" aria-hidden="true" />
        <div className="cl-hero-shade" aria-hidden="true" />

        <div className="cl-hero-inner">
          <div className="cl-hero-col">
            <img src={heroLogoUrl} alt={brandName} className="cl-hero-logo" />

            <div className="cl-hero-body">
              <div className="cl-hero-badge">{t('merchant.hero_badge', 'Merchant Portal')}</div>
              <h2 className="cl-hero-title">{t('portalSignup.hero_title', 'How it works')}</h2>
              <SignupSteps company={linkCompany} />

              <div className="cl-feats">
                {features.map(({ key, tone, Icon, label }) => (
                  <div className="cl-feat cl-feat-one" key={key}>
                    <span className={`cl-feat-icon cl-tone-${tone}`}><Icon width={22} height={22} /></span>
                    <div className="cl-feat-title">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* ── FORM (right) ─────────────────────────────────── */}
      <main className="cl-side">
        {view === 'login' && (
          <div className="cl-card">
            {cardLogo}
            <h1 className="cl-title">{t('merchant.login.title', 'Merchant Portal')}</h1>
            <p className="cl-subtitle">{t('merchant.login.subtitle', 'Sign in to manage your shipments')}</p>

            {signedOut && !error && (
              <div className="ca-alert ca-alert-warning" role="status"><span>{signedOut === 'idle'
                ? t('auth.signed_out_idle', 'You were signed out after 30 minutes without use. Sign in again to continue.')
                : t('auth.signed_out_ended', 'Your session has ended. Please sign in again.')}</span></div>
            )}
            {error && (
              <div className={`ca-alert ${error.declined ? 'ca-alert-warning' : 'ca-alert-error'}`} role="alert">
                <WarningTriangle width={16} height={16} /><span>{msgText(error)}</span>
              </div>
            )}
            {unverified && (
              <div className="ca-alert ca-alert-warning">
                <Mail width={16} height={16} />
                <div style={{ flex: 1 }}>
                  <span>{t('merchant.verify_email_prompt', 'Please verify your email.')}</span>
                  <div style={{ marginTop: 6 }}>
                    {resendMsg && <span style={{ display: 'block', fontSize: 13 }}>{msgText(resendMsg)}</span>}
                    {/* After "too many" or an error the button stays under the line, so they can try again where it says so */}
                    {!resendMsg?.sent && (
                      <button type="button" className="ca-link" style={{ fontSize: 13, ...(resendMsg ? { marginTop: 4 } : {}) }}
                        onClick={handleResendVerification} disabled={resendLoading}>
                        {resendLoading ? t('merchant.resending', 'Sending...') : t('merchant.resend_verification', 'Resend verification email')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleLogin} noValidate>
              <label className="ca-label" htmlFor="merchant-login-email">{t('merchant.email', 'Email or Phone')}</label>
              <div className="ca-input-wrap">
                <Mail className="ca-input-icon" width={20} height={20} />
                <input id="merchant-login-email" name="username" ref={emailRef} className="ca-input" type="text" value={email}
                  onChange={e => { setEmail(e.target.value); setError(null); setResendMsg(null); }}
                  placeholder="merchant@company.com" autoComplete="username" required autoFocus />
              </div>

              <label className="ca-label" htmlFor="merchant-login-password">{t('merchant.login.password', 'Password')}</label>
              <div className="ca-input-wrap">
                <Lock className="ca-input-icon" width={20} height={20} />
                <input id="merchant-login-password" name="password" ref={passwordRef} className="ca-input ca-input-eye" type={showPw ? 'text' : 'password'}
                  value={password} onChange={e => { setPassword(e.target.value); setError(null); }}
                  {...pwCaps.inputProps} aria-describedby={pwCaps.on ? 'merchant-login-caps' : undefined}
                  placeholder="••••••••" autoComplete="current-password" required />
                <button type="button" className="ca-eye-btn" onClick={() => setShowPw(p => !p)} aria-pressed={showPw}
                  aria-label={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                  title={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}>
                  {showPw ? <EyeClosed width={20} height={20} /> : <Eye width={20} height={20} />}
                </button>
              </div>
              <CapsLockHint active={pwCaps.on} id="merchant-login-caps" />

              <div className="ca-options-row">
                <label className="ca-checkbox">
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                  {t('merchant.remember_me', 'Remember me')}
                </label>
                {/* Real route (not in-page state) so the form is linkable and survives reloads */}
                <Link to="/merchant/forgot-password" state={{ email: email.includes('@') ? email.trim() : '' }} className="ca-link">
                  {t('merchant.login.forgotPassword', 'Forgot password?')}
                </Link>
              </div>

              <button type="submit" className="ca-btn ca-btn-primary" disabled={loading}>
                {loading
                  ? <span className="ca-spinner" />
                  : <>{t('merchant.login.signIn', 'Sign In')} <ArrowRight className="cl-btn-arrow" width={20} height={20} strokeWidth={2.2} /></>
                }
              </button>
            </form>

            <div className="ca-trust">
              <ShieldCheck width={16} height={16} />
              {t('portalSignup.secure', 'Your details travel over a secure connection.')}
            </div>

            <div className="cl-divider" />

            <p className="cl-foot">
              {t('merchant.login.noAccount', "Don't have an account?")}{' '}
              <Link to={`/merchant/register${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ''}`} className="ca-link">{t('merchant.login.register', 'Register')}</Link>
            </p>

            <div className="cl-divider" />

            <p className="cl-foot cl-foot-staff">
              <User width={18} height={18} />
              <Link to="/login" className="ca-link">{t('merchant.admin_login', 'Admin / Staff Login')}</Link>
            </p>
          </div>
        )}

        {view === 'forgot' && (
          <div className="cl-card">
            {cardLogo}
            <h1 className="cl-title">{t('auth.forgot_password_title', 'Forgot Password?')}</h1>
            <p className="cl-subtitle">{t('auth.forgot_password_subtitle', "Enter your email and we'll send you a reset link.")}</p>
            {fpError && (
              <div className="ca-alert ca-alert-error" role="alert"><WarningTriangle width={16} height={16} /><span>{msgText(fpError)}</span></div>
            )}
            <form onSubmit={handleForgot} noValidate>
              <label className="ca-label" htmlFor="merchant-fp-email">{t('auth.email_address', 'Email Address')}</label>
              <div className="ca-input-wrap">
                <Mail className="ca-input-icon" width={20} height={20} />
                <input id="merchant-fp-email" className="ca-input" type="email" value={fpEmail}
                  onChange={e => { setFpEmail(e.target.value); setFpError(null); }} placeholder="merchant@company.com" autoComplete="email" required autoFocus />
              </div>
              <button type="submit" className="ca-btn ca-btn-primary" style={{ marginTop: 24 }} disabled={fpLoading}>
                {fpLoading ? <span className="ca-spinner" /> : t('auth.send_reset_link', 'Send Reset Link')}
              </button>
            </form>
            <div className="cl-divider" />
            <p className="cl-foot">
              <Link to="/merchant/login" className="ca-link">{t('auth.back_to_sign_in', 'Back to Sign In')}</Link>
            </p>
          </div>
        )}

        {view === 'sent' && (
          <div className="cl-card" style={{ textAlign: 'center' }}>
            {cardLogo}
            <div className="ca-success-icon"><Mail width={28} height={28} /></div>
            <h1 className="cl-title">{t('auth.check_inbox', 'Check your inbox')}</h1>
            <p className="cl-subtitle">{t('merchant.reset_sent', "If that email is registered, you'll receive a reset link shortly.")}</p>
            <button type="button" className="ca-btn ca-btn-outline" onClick={() => navigate('/merchant/login')}>
              {t('auth.back_to_sign_in', 'Back to Sign In')}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
