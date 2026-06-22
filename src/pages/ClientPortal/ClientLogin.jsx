/* ══════════════════════════════════════════════════════════════
 * ClientLogin.jsx — Merchant Portal Login Page
 * Route: /merchant/login
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Eye, EyeClosed, Mail, Lock, Language, WarningTriangle, ShieldCheck,
  Package, Wifi, Flash, PageEdit, MapPin, StatsUpSquare, User,
} from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import './ClientAuth.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ClientLogin() {
  const { t, i18n } = useTranslation();
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();

  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw]     = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [unverified, setUnverified] = useState(false);

  const toggleLang = () => {
    const next = i18n.language === 'ar' ? 'en' : 'ar';
    i18n.changeLanguage(next);
    try { localStorage.setItem('i18nextLng', next); } catch { /* ignore */ }
  };

  const [resendLoading, setResendLoading] = useState(false);
  const [resendMsg, setResendMsg] = useState('');
  const [view, setView]         = useState('login');
  const [fpEmail, setFpEmail]   = useState('');
  const [fpLoading, setFpLoading] = useState(false);
  const [fpError, setFpError]   = useState('');
  const [branding, setBranding] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/branding`);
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
    setError('');
    setUnverified(false);
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (data.success) {
        localStorage.setItem('crm_token', data.data.token);
        localStorage.setItem('crm_user', JSON.stringify(data.data));
        if (data.data.tenant) localStorage.setItem('crm_tenant', JSON.stringify(data.data.tenant));
        window.location.href = '/merchant/dashboard';
      } else {
        if (data.code === 'EMAIL_NOT_VERIFIED') setUnverified(true);
        setError(data.message || 'Login failed');
      }
    } catch {
      setError('Connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setFpError('');
    setFpLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fpEmail }),
      });
      const data = await res.json();
      if (data.success) setView('sent');
      else setFpError(data.message);
    } catch { setFpError('Network error'); } finally { setFpLoading(false); }
  };

  const handleResendVerification = async () => {
    if (!email || resendLoading) return;
    setResendLoading(true);
    setResendMsg('');
    try {
      const res = await fetch(`${API_URL}/public/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      setResendMsg(data.success
        ? t('merchant.resend_success', 'Verification email sent! Check your inbox.')
        : (data.message || t('merchant.resend_failed', 'Failed to send. Please try again.')));
    } catch {
      setResendMsg(t('merchant.resend_error', 'Connection error. Please try again.'));
    } finally { setResendLoading(false); }
  };

  const logoUrl = branding?.logo_url
    ? '/api/file?path=' + encodeURIComponent(branding.logo_url.replace(/^\/uploads\//, ''))
    : '/assets/images/logos/trasealla_with_bg.jpg';

  return (
    <div className="ca-page ca-page-gray">
      {/* Language toggle — page level */}
      <div className="ca-topbar">
        <button type="button" className="ca-lang-switch" onClick={toggleLang}
          title={i18n.language === 'ar' ? 'English' : 'العربية'}>
          <Language width={15} height={15} />
          {i18n.language === 'ar' ? 'EN' : 'عربي'}
        </button>
      </div>

      {/* ── LEFT ─────────────────────────────────────────── */}
      <div className="ca-left ca-left-gray">
        <div className="ca-logo-box">
          <img src={logoUrl} alt={branding?.name || 'Traseallo'} className="ca-logo" />
        </div>

        {view === 'login' && (
          <div className="ca-card">
            <h1 className="ca-title">{t('merchant.login_title', 'Merchant Portal')}</h1>
            <p className="ca-subtitle">{t('merchant.login_subtitle', 'Sign in to manage your shipments')}</p>

            {error && (
              <div className="ca-alert ca-alert-error">
                <WarningTriangle width={16} height={16} /><span>{error}</span>
              </div>
            )}
            {unverified && (
              <div className="ca-alert ca-alert-warning">
                <Mail width={16} height={16} />
                <div style={{ flex: 1 }}>
                  <span>{t('merchant.verify_email_prompt', 'Please verify your email.')}</span>
                  <div style={{ marginTop: 6 }}>
                    {resendMsg ? (
                      <span style={{ fontSize: 13 }}>{resendMsg}</span>
                    ) : (
                      <button type="button" className="ca-link" style={{ fontSize: 13 }}
                        onClick={handleResendVerification} disabled={resendLoading}>
                        {resendLoading ? t('merchant.resending', 'Sending...') : t('merchant.resend_verification', 'Resend verification email')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleLogin}>
              <label className="ca-label">{t('merchant.email', 'Email or Phone')}</label>
              <div className="ca-input-wrap">
                <Mail className="ca-input-icon" width={18} height={18} />
                <input className="ca-input" type="text" value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="merchant@company.com" required autoFocus />
              </div>

              <label className="ca-label">{t('merchant.password', 'Password')}</label>
              <div className="ca-input-wrap">
                <Lock className="ca-input-icon" width={18} height={18} />
                <input className="ca-input ca-input-eye" type={showPw ? 'text' : 'password'}
                  value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••" required />
                <button type="button" className="ca-eye-btn" onClick={() => setShowPw(p => !p)}>
                  {showPw ? <EyeClosed width={18} height={18} /> : <Eye width={18} height={18} />}
                </button>
              </div>

              <div className="ca-options-row">
                <label className="ca-checkbox">
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                  {t('merchant.remember_me', 'Remember me')}
                </label>
                <button type="button" className="ca-link"
                  onClick={() => { setView('forgot'); setFpEmail(email); }}>
                  {t('merchant.forgot_password', 'Forgot password?')}
                </button>
              </div>

              <button type="submit" className="ca-btn ca-btn-primary" disabled={loading}>
                {loading
                  ? <span className="ca-spinner" />
                  : <>{t('merchant.sign_in', 'Sign In')} <span style={{ fontSize: 18, lineHeight: 1, marginLeft: 4 }}>→</span></>
                }
              </button>
            </form>

            <div className="ca-trust" style={{ marginTop: 18 }}>
              <ShieldCheck width={14} height={14} />
              {t('merchant.secure_login', 'Secured with 256-bit SSL encryption')}
            </div>

            <p className="ca-footer-text" style={{ marginTop: 18 }}>
              {t('merchant.no_account', "Don't have an account?")}{' '}
              <Link to="/merchant/register" className="ca-link">{t('merchant.register_now', 'Register Now')}</Link>
            </p>

            <div className="ca-divider" />

            <p className="ca-footer-text" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: '#94a3b8' }}>
              <User width={15} height={15} style={{ color: '#f97316' }} />
              <Link to="/login" className="ca-link">{t('merchant.admin_login', 'Admin / Staff Login')}</Link>
            </p>
          </div>
        )}

        {view === 'forgot' && (
          <div className="ca-card">
            <h1 className="ca-title">{t('merchant.reset_title', 'Reset Password')}</h1>
            <p className="ca-subtitle">{t('merchant.reset_subtitle', "Enter your email and we'll send a reset link")}</p>
            {fpError && (
              <div className="ca-alert ca-alert-error"><WarningTriangle width={16} height={16} /><span>{fpError}</span></div>
            )}
            <form onSubmit={handleForgot}>
              <label className="ca-label">Email</label>
              <div className="ca-input-wrap">
                <Mail className="ca-input-icon" width={18} height={18} />
                <input className="ca-input" type="email" value={fpEmail}
                  onChange={e => setFpEmail(e.target.value)} placeholder="merchant@company.com" required autoFocus />
              </div>
              <button type="submit" className="ca-btn ca-btn-primary" style={{ marginTop: 20 }} disabled={fpLoading}>
                {fpLoading ? <span className="ca-spinner" /> : t('merchant.send_reset', 'Send Reset Link')}
              </button>
            </form>
            <button type="button" className="ca-link"
              style={{ marginTop: 20, textAlign: 'center', display: 'block', width: '100%' }}
              onClick={() => setView('login')}>
              {t('merchant.back_to_login', 'Back to Login')}
            </button>
          </div>
        )}

        {view === 'sent' && (
          <div className="ca-card" style={{ textAlign: 'center' }}>
            <div className="ca-success-icon"><Mail width={28} height={28} /></div>
            <h1 className="ca-title">{t('merchant.check_email', 'Check Your Email')}</h1>
            <p className="ca-subtitle">{t('merchant.reset_sent', "If that email is registered, you'll receive a reset link shortly.")}</p>
            <button type="button" className="ca-btn ca-btn-outline" onClick={() => setView('login')}>
              {t('merchant.back_to_login', 'Back to Login')}
            </button>
          </div>
        )}
      </div>

      {/* ── RIGHT ────────────────────────────────────────── */}
      <div className="ca-right">
        <div className="ca-right-grid" />

        <div className="ca-hero-content">
          <div className="ca-hero-badge">{t('merchant.hero_badge', 'Merchant Portal')}</div>
          <h2 className="ca-hero-title">
            {t('merchant.hero_title_line1', 'Ship Smarter,')}<br />
            {t('merchant.hero_title_line2', 'Grow ')}<span className="ca-hero-orange">{t('merchant.hero_title_highlight', 'Faster')}</span>
          </h2>
          <p className="ca-hero-text">{t('merchant.hero_text', 'Create orders, print labels, track shipments, and manage invoices — all from one powerful dashboard.')}</p>

          <div className="ca-feat-cards">
            <div className="ca-feat-card">
              <div className="ca-feat-icon-wrap"><Package width={20} height={20} /></div>
              <div>
                <div className="ca-feat-title">{t('merchant.feat_card_orders_title', 'Create & Track Orders')}</div>
                <div className="ca-feat-desc">{t('merchant.feat_card_orders_desc', 'Create, manage, and monitor orders in real time.')}</div>
              </div>
            </div>
            <div className="ca-feat-card">
              <div className="ca-feat-icon-wrap"><PageEdit width={20} height={20} /></div>
              <div>
                <div className="ca-feat-title">{t('merchant.feat_card_labels_title', 'Print Shipping Labels')}</div>
                <div className="ca-feat-desc">{t('merchant.feat_card_labels_desc', 'Generate and print professional labels instantly.')}</div>
              </div>
            </div>
            <div className="ca-feat-card">
              <div className="ca-feat-icon-wrap"><StatsUpSquare width={20} height={20} /></div>
              <div>
                <div className="ca-feat-title">{t('merchant.feat_card_dashboard_title', 'Real-time Dashboard')}</div>
                <div className="ca-feat-desc">{t('merchant.feat_card_dashboard_desc', 'Track performance and delivery status live.')}</div>
              </div>
            </div>
            <div className="ca-feat-card">
              <div className="ca-feat-icon-wrap"><MapPin width={20} height={20} /></div>
              <div>
                <div className="ca-feat-title">{t('merchant.feat_card_cod_title', 'COD & Invoice Management')}</div>
                <div className="ca-feat-desc">{t('merchant.feat_card_cod_desc', 'Manage COD collections and invoices seamlessly.')}</div>
              </div>
            </div>
          </div>

          <div className="ca-hero-stats">
            <div className="ca-stat">
              <div className="ca-stat-icon-wrap"><ShieldCheck width={18} height={18} /></div>
              <span className="ca-stat-num">99.9<span>%</span></span>
              <span className="ca-stat-label">{t('merchant.stat_uptime', 'Platform Uptime')}</span>
              <span className="ca-stat-sub">{t('merchant.stat_uptime_sub', 'Always reliable.')}</span>
            </div>
            <div className="ca-stat">
              <div className="ca-stat-icon-wrap"><Wifi width={18} height={18} /></div>
              <span className="ca-stat-num">24<span>/7</span></span>
              <span className="ca-stat-label">{t('merchant.stat_tracking', 'Live Tracking')}</span>
              <span className="ca-stat-sub">{t('merchant.stat_tracking_sub', 'Real-time visibility.')}</span>
            </div>
            <div className="ca-stat">
              <div className="ca-stat-icon-wrap"><Flash width={18} height={18} /></div>
              <span className="ca-stat-num">2<span>min</span></span>
              <span className="ca-stat-label">{t('merchant.stat_setup', 'Quick Order Setup')}</span>
              <span className="ca-stat-sub">{t('merchant.stat_setup_sub', 'Get started in minutes.')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
