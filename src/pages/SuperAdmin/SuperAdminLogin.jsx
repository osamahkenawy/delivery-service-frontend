/* ══════════════════════════════════════════════════════════════
 * SuperAdminLogin.jsx — Platform (super admin) login
 * Route: /super-admin/login
 * Same hero + card layout as the merchant login (ClientAuth.css, cl-* classes)
 * ══════════════════════════════════════════════════════════════ */
import { useState, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Eye, EyeClosed, Lock, WarningTriangle, ShieldCheck, ArrowRight, User,
  Building, CreditCard, Server, Shield, Truck, Activity, DeliveryTruck,
} from 'iconoir-react';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import CapsLockHint, { useCapsLock } from '../../components/CapsLockHint';
import '../ClientPortal/ClientAuth.css';

const API = import.meta.env.VITE_API_URL || '/api';

// Alerts are kept as { key, message? } and translated at render time (a server `message` wins)
const MESSAGE_DEFAULTS = {
  'superAdmin.login.missing_fields':   'Please enter your username or email and your password.',
  'superAdmin.login.invalid':          'Invalid username or password.',
  'superAdmin.login.connection_error': 'Connection error. Please try again.',
  'auth.something_wrong':              'Something went wrong. Please try again.',
};

export default function SuperAdminLogin() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null); // { key, message? }
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  // Second step (SA-D9): after a right password, a 6 digit code from the super admin's email
  const [challenge, setChallenge] = useState(null);
  const [emailHint, setEmailHint] = useState('');
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);
  const usernameRef = useRef(null);
  const passwordRef = useRef(null);
  const pwCaps = useCapsLock();

  const msgText = (m) => (m ? (m.message || t(m.key, MESSAGE_DEFAULTS[m.key])) : '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError({ key: 'superAdmin.login.missing_fields' });
      (username.trim() ? passwordRef : usernameRef).current?.focus();
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API}/super-admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.needs_code && data.challenge) {
        setChallenge(data.challenge);
        setEmailHint(data.email_hint || '');
        setCode('');
        setResent(false);
      } else if (res.ok && data.token) {
        localStorage.setItem('superAdminToken', data.token);
        navigate('/super-admin/dashboard');
      } else if (res.status === 401) {
        // Wrong credentials: next attempt starts from a clean password field
        setError({ key: 'superAdmin.login.invalid' });
        setPassword('');
        setTimeout(() => passwordRef.current?.focus(), 0);
      } else {
        setError({ key: 'auth.something_wrong', message: data.error || data.message });
      }
    } catch {
      setError({ key: 'superAdmin.login.connection_error' });
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (e) => {
    e.preventDefault();
    setError(null);
    if (code.replace(/\D/g, '').length !== 6) {
      setError({ key: 'superAdmin.login.code_missing', message: t('superAdmin.login.code_missing', 'Type the 6 digit code from the email.') });
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API}/super-admin/login/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge, code: code.replace(/\D/g, '') }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.token) {
        localStorage.setItem('superAdminToken', data.token);
        navigate('/super-admin/dashboard');
        return;
      }
      if (data.restart) { setChallenge(null); setPassword(''); }
      setError({ key: 'auth.something_wrong', message: data.error || data.message });
      setCode('');
    } catch {
      setError({ key: 'superAdmin.login.connection_error' });
    } finally {
      setLoading(false);
    }
  };

  const resendCode = async () => {
    setError(null);
    try {
      const res = await fetch(`${API}/super-admin/login/resend`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { setResent(true); if (data.email_hint) setEmailHint(data.email_hint); }
      else { if (data.restart) setChallenge(null); setError({ key: 'auth.something_wrong', message: data.error }); }
    } catch {
      setError({ key: 'superAdmin.login.connection_error' });
    }
  };

  const features = [
    { key: 'tenants',  tone: 'orange', Icon: Building,   title: 'Companies & Users',       desc: 'Onboard delivery companies and manage every account.' },
    { key: 'billing',  tone: 'blue',   Icon: CreditCard, title: 'Subscriptions & Revenue', desc: 'Track plans, renewals, invoices and platform revenue.' },
    { key: 'health',   tone: 'green',  Icon: Server,     title: 'System Health & Backups', desc: 'Watch services, uptime and nightly database backups.' },
    { key: 'security', tone: 'purple', Icon: Shield,     title: 'Audit Log & Security',    desc: 'Review admin activity and keep the platform secure.' },
  ];
  const stats = [
    { key: 'uptime',     Icon: Truck,         num: '97', unit: '%',  label: t('merchant.stat_uptime', 'Platform uptime'), sub: t('merchant.stat_uptime_sub', 'Always reliable.') },
    { key: 'monitoring', Icon: Activity,      num: '24', unit: '/7', label: t('superAdmin.login.stat_monitoring', 'Live monitoring'), sub: t('superAdmin.login.stat_monitoring_sub', 'Real-time platform status.') },
    { key: 'deliveries', Icon: DeliveryTruck, num: '2M', unit: '+',  label: t('superAdmin.login.stat_deliveries', 'Deliveries'), sub: t('superAdmin.login.stat_deliveries_sub', 'Across all companies.') },
  ];

  return (
    <div className="ca-page cl-page">
      <div className="ca-topbar">
        <LanguageSwitcher />
      </div>

      {/* ── HERO (left; hidden ≤1024px) ──────────────────── */}
      <aside className="cl-hero">
        <div className="cl-hero-art" aria-hidden="true" />
        <div className="cl-hero-shade" aria-hidden="true" />

        <div className="cl-hero-inner">
          <div className="cl-hero-col">
            <img src="/assets/images/logos/logo-full-color_white@3x.png" alt="Traseallo" className="cl-hero-logo" />

            <div className="cl-hero-body">
              <div className="cl-hero-badge">{t('superAdmin.login.hero_badge', 'Platform Control Center')}</div>
              <h2 className="cl-hero-title">
                {t('superAdmin.login.hero_title_line1', 'Run the Platform,')}<br />
                {t('superAdmin.login.hero_title_line2', 'Stay in ')}
                <span className="cl-hero-hl">
                  {t('superAdmin.login.hero_title_highlight', 'Control')}
                  <svg className="cl-hero-swoosh" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M2 17 Q 92 1 198 5 Q 104 7 2 17 Z" fill="currentColor" />
                  </svg>
                </span>
              </h2>
              <p className="cl-hero-text">{t('superAdmin.login.hero_text', 'Manage companies, subscriptions, revenue and system health — all from one secure control center.')}</p>

              <div className="cl-feats">
                {features.map(({ key, tone, Icon, title, desc }) => (
                  <div className="cl-feat" key={key}>
                    <span className={`cl-feat-icon cl-tone-${tone}`}><Icon width={22} height={22} /></span>
                    <div>
                      <div className="cl-feat-title">{t(`superAdmin.login.feat_${key}_title`, title)}</div>
                      <div className="cl-feat-desc">{t(`superAdmin.login.feat_${key}_desc`, desc)}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="cl-stats">
                {stats.map(({ key, Icon, num, unit, label, sub }) => (
                  <div className="cl-stat" key={key}>
                    <Icon className="cl-stat-icon" width={28} height={28} strokeWidth={1.6} />
                    <div>
                      <div className="cl-stat-num"><span dir="ltr">{num}<small>{unit}</small></span></div>
                      <div className="cl-stat-label">{label}</div>
                      <div className="cl-stat-sub">{sub}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* ── FORM (right) ─────────────────────────────────── */}
      <main className="cl-side">
        <div className="cl-card">
          <img src="/assets/images/logos/trasealla_with_bg.jpg" alt="Traseallo" className="cl-card-logo" />
          <h1 className="cl-title">{t('superAdmin.login.title', 'Super Admin Access')}</h1>
          <p className="cl-subtitle">{t('superAdmin.login.subtitle', 'Restricted to platform administrators only')}</p>

          {error && (
            <div className="ca-alert ca-alert-error" role="alert">
              <WarningTriangle width={16} height={16} /><span>{msgText(error)}</span>
            </div>
          )}

          {challenge ? (
          <form onSubmit={verifyCode} noValidate>
            <p className="cl-subtitle" style={{ marginTop: 0 }}>
              {t('superAdmin.login.code_sent', 'We sent a 6 digit code to {{email}}. It works for 10 minutes.', { email: emailHint || t('superAdmin.login.your_email', 'your email') })}
            </p>
            <label className="ca-label" htmlFor="sa-login-code">{t('superAdmin.login.code_label', 'Code from your email')}</label>
            <div className="ca-input-wrap">
              <Lock className="ca-input-icon" width={20} height={20} />
              <input id="sa-login-code" name="code" className="ca-input" type="text" inputMode="numeric" autoComplete="one-time-code"
                maxLength={7} value={code} onChange={e => { setCode(e.target.value.replace(/[^\d ]/g, '')); setError(null); }}
                placeholder="123456" autoFocus style={{ letterSpacing: '0.3em', direction: 'ltr' }} />
            </div>
            <button type="submit" className="ca-btn ca-btn-primary" style={{ marginTop: 26 }} disabled={loading}>
              {loading ? <span className="ca-spinner" /> : <>{t('superAdmin.login.code_submit', 'Sign in')} <ArrowRight className="cl-btn-arrow" width={20} height={20} strokeWidth={2.2} /></>}
            </button>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 14, fontSize: 14 }}>
              <button type="button" className="ca-link-btn" style={{ background: 'none', border: 0, padding: 0, color: '#244066', cursor: 'pointer', font: 'inherit' }} onClick={resendCode} disabled={resent}>
                {resent ? t('superAdmin.login.code_resent', 'New code sent') : t('superAdmin.login.code_resend', 'Send a new code')}
              </button>
              <button type="button" style={{ background: 'none', border: 0, padding: 0, color: '#475569', cursor: 'pointer', font: 'inherit' }} onClick={() => { setChallenge(null); setPassword(''); setError(null); }}>
                {t('superAdmin.login.code_back', 'Use another account')}
              </button>
            </div>
          </form>
          ) : (
          <form onSubmit={handleSubmit} noValidate>
            <label className="ca-label" htmlFor="sa-login-username">{t('superAdmin.login.identifier', 'Username or Email')}</label>
            <div className="ca-input-wrap">
              <User className="ca-input-icon" width={20} height={20} />
              <input id="sa-login-username" name="username" ref={usernameRef} className="ca-input" type="text" value={username}
                onChange={e => { setUsername(e.target.value); setError(null); }}
                placeholder="admin@traseallo.com"
                autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
            </div>

            <label className="ca-label" htmlFor="sa-login-password">{t('auth.password', 'Password')}</label>
            <div className="ca-input-wrap">
              <Lock className="ca-input-icon" width={20} height={20} />
              <input id="sa-login-password" name="password" ref={passwordRef} className="ca-input ca-input-eye" type={showPass ? 'text' : 'password'}
                value={password} onChange={e => { setPassword(e.target.value); setError(null); }}
                {...pwCaps.inputProps} aria-describedby={pwCaps.on ? 'sa-login-caps' : undefined}
                placeholder="••••••••" autoComplete="current-password" required />
              <button type="button" className="ca-eye-btn" onClick={() => setShowPass(v => !v)} aria-pressed={showPass}
                aria-label={showPass ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                title={showPass ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}>
                {showPass ? <EyeClosed width={20} height={20} /> : <Eye width={20} height={20} />}
              </button>
            </div>
            <CapsLockHint active={pwCaps.on} id="sa-login-caps" />

            <button type="submit" className="ca-btn ca-btn-primary" style={{ marginTop: 26 }} disabled={loading}>
              {loading
                ? <span className="ca-spinner" />
                : <>{t('superAdmin.login.submit', 'Access Admin Panel')} <ArrowRight className="cl-btn-arrow" width={20} height={20} strokeWidth={2.2} /></>
              }
            </button>
          </form>
          )}

          <div className="ca-trust">
            <ShieldCheck width={16} height={16} />
            {t('merchant.secure_login', 'Secured with 256-bit SSL encryption')}
          </div>

          <div className="cl-divider" />

          <p className="cl-foot cl-foot-staff">
            <User width={18} height={18} />
            <Link to="/login" className="ca-link">{t('merchant.admin_login', 'Admin / Staff Login')}</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
