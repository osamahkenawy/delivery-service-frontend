/* ══════════════════════════════════════════════════════════════
 * ClientRegister.jsx — Merchant Self-Registration
 * Route: /merchant/register
 * Release 1.8e (R25, D153): a sign up waits for the company's OK, so the
 * page says so; business name first; the company's own phone code; no
 * claims the product doesn't keep (no UAE lines, no numbers).
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect, useContext, useRef } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isRtlLang } from '../../lib/rtl';
import { getRegions, getRegionLabel, regionDisplayName } from '../../lib/regions';
import { Eye, EyeClosed, WarningTriangle, Check, Building, User, MapPin, Lock, Mail, ShieldCheck, InfoCircle, Upload, Printer, DeliveryTruck, Wallet } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import { passwordError, isValidEmail } from '../../lib/validation';
import { phoneProblem } from '../../lib/phone';
import { iso, ltr } from '../../lib/merchantPause';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import PasswordStrength from '../../components/PasswordStrength';
import CapsLockHint, { useCapsLock } from '../../components/CapsLockHint';
import PhoneInput, { getPhoneCodeForCountry, loadCountries } from '../../components/PhoneInput';
import { SignupSteps } from './ClientWaiting';
import './ClientAuth.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// The number typed after the code chip, made international: +966 and 0501234567 give +966501234567
const fullPhone = (code, local) => {
  const digits = String(local || '').replace(/\D/g, '').replace(/^0+/, '');
  return digits ? `${code || ''}${digits}` : '';
};

/** The hero beside the form: how a sign up goes, then what the portal does. Nothing it doesn't do, no numbers */
function SignupHero({ company, done = 0 }) {
  const { t } = useTranslation();
  // Each word written out, so the strings check finds it
  const features = [
    { key: 'send',   Icon: Upload,        label: t('portalSignup.feat_send', 'Send orders one by one or upload a file') },
    { key: 'labels', Icon: Printer,       label: t('portalSignup.feat_labels', 'Print labels') },
    { key: 'follow', Icon: DeliveryTruck, label: t('portalSignup.feat_follow', 'Follow every delivery') },
    { key: 'cash',   Icon: Wallet,        label: t('portalSignup.feat_cash', 'See your cash and statement') },
  ];
  return (
    <div className="ca-right">
      <div className="ca-right-grid" />
      <div className="ca-hero-content">
        <div className="ca-hero-badge">{t('merchant.register_badge', 'Merchant Portal')}</div>
        <h2 className="ca-hero-title">{t('portalSignup.hero_title', 'How it works')}</h2>
        <SignupSteps company={company} done={done} current={done > 0} />
        <div className="ca-hero-features cw-feats">
          {features.map(({ key, Icon, label }) => (
            <div className="ca-hero-feature" key={key}><span className="ca-feature-icon"><Icon width={18} height={18} /></span> {label}</div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ClientRegister() {
  const { t, i18n } = useTranslation();
  const { user, setUser, setTenant } = useContext(AuthContext);
  // Merchants sign up through their delivery company's link: /merchant/register?tenant=<company>
  const [searchParams] = useSearchParams();
  const tenantSlug = (searchParams.get('tenant') || searchParams.get('company') || '').trim().toLowerCase();
  // Login keeps the company link: that company's branding, and the right account if the email is with several
  const loginHref = tenantSlug ? `/merchant/login?tenant=${encodeURIComponent(tenantSlug)}` : '/merchant/login';
  const navigate = useNavigate();
  const pwCaps  = useCapsLock();
  const cpwCaps = useCapsLock();

  // Keep the page direction in sync with the language (same rule as Layout)
  useEffect(() => {
    document.documentElement.dir = isRtlLang(i18n.language) ? 'rtl' : 'ltr';
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  // Business name first: it is the name the company knows them by (release 1.8e)
  const [form, setForm] = useState({
    company_name: '', full_name: '', email: '', phone: '', password: '', confirm_password: '',
    address_line1: '', area: '', city: '', emirate: '',
  });
  const [showPw, setShowPw]     = useState(false);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null); // { text, signIn? }
  const [fieldErrors, setFieldErrors] = useState({});
  const [success, setSuccess]   = useState(null); // { company, email } once they signed up
  const [branding, setBranding] = useState(null);
  const [brandingDone, setBrandingDone] = useState(false);
  // Phone and WhatsApp start on the company's dial code (its country), set once that is known
  const [phoneCode, setPhoneCode] = useState('');
  // Regions of the delivery company's country (from its branding); free text when we have no list
  const regionOptions = getRegions(branding?.country);
  const regionLabel = String(i18n.language || '').startsWith('ar')
    ? getRegionLabel(branding?.country, 'ar')
    : t(`settings.region_types.${getRegionLabel(branding?.country, 'en').toLowerCase()}`, getRegionLabel(branding?.country, 'en'));
  const formRef  = useRef(null);
  const alertRef = useRef(null);

  // The company of the link (the platform's own branding, for a link that isn't valid, has no country field), named
  // inside a sentence and at the start of one
  const company = branding && 'country' in branding ? branding.name || '' : '';
  const companyMid = company ? iso(company) : t('portalSignup.your_company', 'your delivery company');
  const companyStart = company ? iso(company) : t('merchantPause.portal_your_courier', 'Your delivery company');

  // The submit button is at the bottom of a long form — bring server errors into view
  useEffect(() => {
    if (error) alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  useEffect(() => {
    if (user && user.role === 'client') navigate('/merchant/dashboard');
  }, [user, navigate]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/branding${tenantSlug ? `?slug=${encodeURIComponent(tenantSlug)}` : ''}`);
        const data = await res.json();
        if (data.success && data.data) setBranding(data.data);
      } catch { /* */ }
      setBrandingDone(true);
    })();
  }, [tenantSlug]);

  // The dial code once the company's country and the country list are in (a choice they made stays)
  useEffect(() => {
    if (!brandingDone) return undefined;
    let live = true;
    loadCountries().then(() => { if (live) setPhoneCode(code => code || getPhoneCodeForCountry(branding?.country)); });
    return () => { live = false; };
  }, [brandingDone, branding]);

  const update = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    // Clear that field's inline error while the user edits it
    setFieldErrors(prev => {
      const n = { ...prev };
      delete n[k];
      if (k === 'password') delete n.confirm_password;
      return n;
    });
  };

  const phone = fullPhone(phoneCode, form.phone);
  // Jump to the first field that needs fixing (after the error styles render)
  const focusFirstError = () => setTimeout(() => formRef.current?.querySelector('.ca-input-error, .cw-phone-error input')?.focus(), 0);

  /* ── Inline validation (same pattern as the dispatch SignupPage) ── */
  const validate = () => {
    const errors = {};
    const required = t('validation.required', 'This field is required');
    if (!form.company_name.trim()) errors.company_name = required;
    if (!form.full_name.trim()) errors.full_name = required;
    if (!form.email.trim()) errors.email = required;
    else if (!isValidEmail(form.email)) errors.email = t('validation.email_invalid', 'Please enter a valid email address');
    if (!form.phone.trim()) errors.phone = required;
    else if (phoneProblem(phone)) errors.phone = t('portalSignup.phone_check', 'Check the phone number.');
    const pwError = passwordError(form.password, t);
    if (pwError) errors.password = pwError;
    if (!form.confirm_password) errors.confirm_password = required;
    else if (form.password !== form.confirm_password) errors.confirm_password = t('validation.password_mismatch', 'Passwords do not match');
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!validate()) {
      focusFirstError();
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/client-portal/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        // lang: the page's language, so their emails come in it
        body: JSON.stringify({
          ...form, company_name: form.company_name.trim(), full_name: form.full_name.trim(), email: form.email.trim(), phone,
          tenant_slug: tenantSlug, lang: String(i18n.resolvedLanguage || i18n.language || 'en').split('-')[0],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        // No session yet: they confirm the email, then the company checks their details
        setSuccess({ company: data.data?.tenant?.name || company, email: data.data?.email || form.email.trim() });
      } else if (res.status === 429) {
        setError({ text: t('portalSignup.too_many', 'Too many sign ups from here. Wait a little and try again.') });
      } else if (data.code === 'TENANT_NOT_FOUND') {
        setError({ text: t('portalSignup.link_not_valid', 'This sign up link isn’t valid. Ask your delivery company for a new one.') });
      } else if (data.code === 'ALREADY_SIGNED_UP') {
        setError({ text: t('portalSignup.already', 'You already signed up with this email or phone. Sign in to see where it stands.'), signIn: true });
      } else if (data.code === 'SIGNUPS_CLOSED') {
        setError({ text: t('portalSignup.closed', '{{company}} isn’t taking new merchants right now.', { company: companyStart }) });
      } else if (data.code === 'BUSINESS_NAME_NEEDED') {
        setFieldErrors(f => ({ ...f, company_name: t('validation.required', 'This field is required') }));
        focusFirstError();
      } else if (res.status === 409) {
        // The email has an account elsewhere on the platform
        setError({ text: t('portalSignup.email_taken', 'This email is already used by another account. Use another email.') });
      } else {
        setError({ text: data.message || t('auth.error_occurred', 'An error occurred. Please try again.') });
      }
    } catch {
      setError({ text: t('auth.network_error', 'Network error. Please try again.') });
    } finally {
      setLoading(false);
    }
  };

  const logoUrl = branding?.logo_url
    ? '/api/file?path=' + encodeURIComponent(branding.logo_url.replace(/^\/uploads\//, ''))
    : '/assets/images/logos/logo-full-color@3x.png' /* approved Traseallo logo, not the old Trasealla one */;

  if (success) {
    const who = success.company ? iso(success.company) : t('portalSignup.your_company', 'your delivery company');
    return (
      <div className="ca-page">
        <div className="ca-left">
          <div className="ca-logo-box"><img src={logoUrl} alt="" className="ca-logo" /></div>
          <div className="ca-form cw-center">
            <div className="ca-success-icon">
              <Check width={32} height={32} strokeWidth={2.4} />
            </div>
            <h1 className="ca-title">{t('portalSignup.done_title', 'You’re signed up')}</h1>
            <p className="ca-subtitle">{t('portalSignup.done_text', 'Two steps left: confirm your email, then {{company}} checks your details. You can send orders once they OK you.', { company: who })}</p>
            {success.email && <p className="ca-subtitle cw-sent">{t('portalSignup.done_sent_to', 'We sent the link to {{email}}.', { email: ltr(success.email) })}</p>}
            <Link to={loginHref} className="ca-btn ca-btn-primary">
              {t('merchant.go_to_login', 'Go to Login')}
            </Link>
          </div>
        </div>
        <SignupHero company={success.company} done={1} />
      </div>
    );
  }

  // Without a company link there is no company to register with: explain instead of showing the form
  if (!tenantSlug) {
    return (
      <div className="ca-page">
        <div className="ca-left">
          <div className="ca-topbar"><LanguageSwitcher /></div>
          <div className="ca-logo-box"><img src={logoUrl} alt="" className="ca-logo" /></div>
          <div className="ca-form cw-center">
            <h1 className="ca-title">{t('portalSignup.link_needed_title', 'Use your delivery company’s sign up link')}</h1>
            <p className="ca-subtitle">{t('portalSignup.link_needed_text', 'Your delivery company gives you a link to sign up, so your orders reach the right company. Ask them for it, or sign in if you already have an account.')}</p>
            <Link to="/merchant/login" className="ca-btn ca-btn-primary">
              {t('merchant.go_to_login', 'Go to Login')}
            </Link>
          </div>
        </div>
        <div className="ca-right">
          <div className="ca-right-grid" />
          <div className="ca-hero-content">
            <h2 className="ca-hero-title">{t('merchant.register.title', 'Create Merchant Account')}</h2>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ca-page">
      <div className="ca-left ca-left-scroll">
        {/* LANGUAGE SWITCH — same component as the merchant + dispatch logins */}
        <div className="ca-topbar">
          <LanguageSwitcher />
        </div>

        <div className="ca-logo-box"><img src={logoUrl} alt="" className="ca-logo" /></div>

        <form className="ca-form" onSubmit={handleSubmit} noValidate ref={formRef}>
          <h1 className="ca-title">{t('merchant.register.title', 'Create Merchant Account')}</h1>
          <p className="ca-subtitle">{t('portalSignup.subtitle', 'Sign up to send your orders with {{company}}.', { company: companyMid })}</p>

          {error && (
            <div className="ca-alert ca-alert-error" ref={alertRef} role="alert">
              <WarningTriangle width={16} height={16} />
              <span>
                {error.text}
                {error.signIn && <Link to={loginHref} className="ca-link cw-alert-link">{t('merchant.register.login', 'Sign In')}</Link>}
              </span>
            </div>
          )}

          <div className="ca-grid-2">
            <div>
              <label className="ca-label" htmlFor="reg-company">{t('merchant.register.businessName', 'Business Name')} *</label>
              <div className="ca-input-wrap">
                <Building className="ca-input-icon" width={18} height={18} />
                <input id="reg-company" className={`ca-input${fieldErrors.company_name ? ' ca-input-error' : ''}`} value={form.company_name} onChange={e => update('company_name', e.target.value)} placeholder={t('merchant.register.company_placeholder', 'Your business name')} autoComplete="organization" required />
              </div>
              {fieldErrors.company_name && <p className="ca-field-error">{fieldErrors.company_name}</p>}
            </div>
            <div>
              <label className="ca-label" htmlFor="reg-full-name">{t('merchant.full_name', 'Full Name')} *</label>
              <div className="ca-input-wrap">
                <User className="ca-input-icon" width={18} height={18} />
                <input id="reg-full-name" className={`ca-input${fieldErrors.full_name ? ' ca-input-error' : ''}`} value={form.full_name} onChange={e => update('full_name', e.target.value)} placeholder={t('merchant.register.name_placeholder', 'Your full name')} autoComplete="name" required />
              </div>
              {fieldErrors.full_name && <p className="ca-field-error">{fieldErrors.full_name}</p>}
            </div>
          </div>

          <div className="ca-grid-2">
            <div>
              <label className="ca-label" htmlFor="reg-email">{t('merchant.register.email', 'Email')} *</label>
              <div className="ca-input-wrap">
                <Mail className="ca-input-icon" width={18} height={18} />
                <input id="reg-email" className={`ca-input${fieldErrors.email ? ' ca-input-error' : ''}`} type="email" value={form.email} onChange={e => update('email', e.target.value)} placeholder="merchant@company.com" autoComplete="email" required />
              </div>
              {fieldErrors.email && <p className="ca-field-error">{fieldErrors.email}</p>}
            </div>
            <div>
              <label className="ca-label" htmlFor="reg-phone">{t('portalSignup.phone', 'Phone and WhatsApp')} *</label>
              {phoneCode ? (
                <PhoneInput id="reg-phone" className={`cw-phone${fieldErrors.phone ? ' cw-phone-error' : ''}`} required
                  value={form.phone} onChange={v => update('phone', v)}
                  phoneCode={phoneCode} onPhoneCodeChange={c => { setPhoneCode(c); setFieldErrors(({ phone: _was, ...rest }) => rest); }} />
              ) : <div className="ca-input cw-phone-wait" aria-hidden="true" />}
              {fieldErrors.phone && <p className="ca-field-error">{fieldErrors.phone}</p>}
            </div>
          </div>

          <div className="ca-grid-2">
            <div>
              <label className="ca-label" htmlFor="reg-password">{t('merchant.register.password', 'Password')} *</label>
              <div className="ca-input-wrap">
                <Lock className="ca-input-icon" width={18} height={18} />
                <input id="reg-password" name="new-password" className={`ca-input ca-input-eye${fieldErrors.password ? ' ca-input-error' : ''}`} type={showPw ? 'text' : 'password'} value={form.password} onChange={e => update('password', e.target.value)} {...pwCaps.inputProps} placeholder="••••••••" autoComplete="new-password" required />
                <button type="button" className="ca-eye-btn" onClick={() => setShowPw(p => !p)} aria-pressed={showPw}
                  aria-label={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                  title={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}>
                  {showPw ? <EyeClosed width={18} height={18} /> : <Eye width={18} height={18} />}
                </button>
              </div>
              <CapsLockHint active={pwCaps.on} />
              {fieldErrors.password && <p className="ca-field-error">{fieldErrors.password}</p>}
              <PasswordStrength password={form.password} />
            </div>
            <div>
              <label className="ca-label" htmlFor="reg-confirm-password">{t('merchant.register.confirmPassword', 'Confirm Password')} *</label>
              <div className="ca-input-wrap">
                <Lock className="ca-input-icon" width={18} height={18} />
                <input id="reg-confirm-password" className={`ca-input${fieldErrors.confirm_password ? ' ca-input-error' : ''}`} type={showPw ? 'text' : 'password'} value={form.confirm_password} onChange={e => update('confirm_password', e.target.value)} {...cpwCaps.inputProps} placeholder="••••••••" autoComplete="new-password" required />
              </div>
              <CapsLockHint active={cpwCaps.on} />
              {fieldErrors.confirm_password && <p className="ca-field-error">{fieldErrors.confirm_password}</p>}
            </div>
          </div>

          <div className="ca-divider" />

          {/* No business-type picker: the type sets the courier's pricing, so the courier chooses it */}
          <label className="ca-label" htmlFor="reg-address">{t('merchant.address', 'Pickup Address')}</label>
          <div className="ca-input-wrap">
            <MapPin className="ca-input-icon" width={18} height={18} />
            <input id="reg-address" className="ca-input" value={form.address_line1} onChange={e => update('address_line1', e.target.value)} placeholder={t('merchant.register.address_placeholder', 'Street, building, unit')} autoComplete="address-line1" />
          </div>

          <div className="ca-grid-3">
            <div>
              <label className="ca-label" htmlFor="reg-area">{t('merchant.register.area', 'Area')}</label>
              <input id="reg-area" className="ca-input" value={form.area} onChange={e => update('area', e.target.value)} autoComplete="address-level3" />
            </div>
            <div>
              <label className="ca-label" htmlFor="reg-city">{t('merchant.city', 'City')}</label>
              <input id="reg-city" className="ca-input" value={form.city} onChange={e => update('city', e.target.value)} autoComplete="address-level2" />
            </div>
            <div>
              {/* The delivery company's country decides the list (UAE emirates, Saudi provinces, …) */}
              <label className="ca-label" htmlFor="reg-emirate">{regionLabel}</label>
              {regionOptions.length ? (
                <select id="reg-emirate" className="ca-input" value={form.emirate} onChange={e => update('emirate', e.target.value)}>
                  <option value="">{t('settings.general.select_region', 'Select {{region}}', { region: regionLabel })}</option>
                  {regionOptions.map(em => (
                    <option key={em} value={em}>{regionDisplayName(em, i18n.language)}</option>
                  ))}
                </select>
              ) : (
                <input id="reg-emirate" className="ca-input" value={form.emirate} onChange={e => update('emirate', e.target.value)} autoComplete="address-level1" />
              )}
            </div>
          </div>

          {/* What happens after Create Account: the company OKs every new merchant before the first order */}
          <p className="cw-note">
            <InfoCircle width={18} height={18} aria-hidden="true" />
            <span>{t('portalSignup.ok_note', '{{company}} checks every new merchant. You can send orders once they OK you.', { company: companyStart })}</span>
          </p>

          <button type="submit" className="ca-btn ca-btn-primary" disabled={loading}>
            {loading ? <span className="ca-spinner" /> : t('merchant.register.submit', 'Create Account')}
          </button>

          <div className="ca-trust">
            <ShieldCheck width={14} height={14} />
            {t('portalSignup.secure', 'Your details travel over a secure connection.')}
          </div>

          <p className="ca-footer-text">
            {t('merchant.register.haveAccount', 'Already have an account?')}{' '}
            <Link to={loginHref} className="ca-link">{t('merchant.register.login', 'Sign In')}</Link>
          </p>
        </form>
      </div>

      <SignupHero company={company} />
    </div>
  );
}
