import { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { Mail, ArrowRight, Eye, EyeClosed, WarningTriangle, Phone, Whatsapp } from 'iconoir-react';
import { useTranslation } from 'react-i18next';
import { isValidEmail, phoneError } from '../lib/validation';
import Toast, { useToast } from '../components/Toast';
import CapsLockHint, { useCapsLock } from '../components/CapsLockHint';
import { PhoneInput } from './SignupPage';
import CodeBoxes, { CODE_LENGTH } from '../components/CodeBoxes';
import { trackTrialStart } from '../lib/tracking';
import './SignupSuccess.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const RESEND_COOLDOWN_S = 60; // the API also refuses a new code within a minute
// Phone numbers and emails inside Arabic/Urdu sentences: keep them left-to-right (LRI … PDI)
const ltr = (v) => `${String.fromCharCode(0x2066)}${v}${String.fromCharCode(0x2069)}`;

/* ────────────────────────────────────────────────────────────
   Artwork drawn from the owner's mockup (2026-10-26)
   ──────────────────────────────────────────────────────────── */
// Envelope with a green tick, filling the mint circle at the top of the card
const MailSentIcon = (props) => (
  <svg viewBox="0 0 112 112" aria-hidden="true" {...props}>
    <rect x="32.5" y="37.5" width="46" height="38" rx="7" fill="#e6f1fc" stroke="currentColor" strokeWidth="4" />
    <path d="m36.5 43 19 13.6L74.5 43" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="78.5" cy="79.5" r="15.5" fill="#0fa863" stroke="#e3f9ee" strokeWidth="4" />
    <path d="m71.6 80 5 4.9 9-9.4" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
// Big tick for the "verified" card
const VerifiedIcon = (props) => (
  <svg viewBox="0 0 112 112" aria-hidden="true" {...props}>
    <circle cx="56" cy="56" r="29" fill="#0fa863" />
    <path d="m43.5 56.5 8.6 8.4 16.4-17" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
// Orange brush stroke under the headline
const Swoosh = (props) => (
  <svg viewBox="0 0 250 26" preserveAspectRatio="none" aria-hidden="true" {...props}>
    <path d="M4 21.2C70 9.2 160 2.2 245.6 4c2.6.1 2.9 3.3.4 3.6C160 10.6 75 17.6 8.4 23.8c-3.6.3-6.6-1.8-4.4-2.6z" fill="currentColor" />
  </svg>
);
const BulbIcon = (props) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
    <path d="M12 2.4a6.9 6.9 0 0 0-4.2 12.4c.8.6 1.3 1.5 1.3 2.5v.6h5.8v-.6c0-1 .5-1.9 1.3-2.5A6.9 6.9 0 0 0 12 2.4z" fill="currentColor" />
    <path d="M9.4 20.1h5.2M10.4 22.3h3.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);
// Confetti around the badge: offset from its centre (px), angle, colour
const CONFETTI = [
  [-79, -54, 58, '#f26a2b'], [-104, -14, 42, '#17a35a'], [-99, 28, -32, '#f5b324'],
  [79, -53, -56, '#17a35a'], [93, -9, -34, '#f5b324'], [126, 12, -58, '#2563eb'], [97, 36, 44, '#f26a2b'],
];

function Celebration({ verified }) {
  return (
    <div className="ss-badge" aria-hidden="true">
      {CONFETTI.map(([x, y, r, c], i) => (
        <span key={i} className="ss-confetti" style={{ '--x': `${x}px`, '--y': `${y}px`, '--r': `${r}deg`, '--c': c, '--d': `${0.25 + i * 0.05}s` }} />
      ))}
      <span className="ss-badge-circle">
        {verified ? <VerifiedIcon className="ss-badge-art" /> : <MailSentIcon className="ss-badge-art" />}
      </span>
    </div>
  );
}

export default function SignupSuccess() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const { toasts, showToast } = useToast(5000);
  const lang = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  // Arabic and Urdu read right to left (as on the signup page)
  const dir = ['ar', 'ur'].includes(lang) ? 'rtl' : 'ltr';

  // The address the verification email went to — can change via "Wrong email or phone number? Change it"
  const [email, setEmail] = useState(location.state?.email || '');
  // Where the 6-digit code went ({ sent, to }) — from the signup response, updated by a change
  const [whatsapp, setWhatsapp] = useState(location.state?.whatsapp || { sent: false, to: '' });
  const [resending, setResending] = useState('');     // 'whatsapp' | 'email' while a resend runs
  const [resendError, setResendError] = useState('');
  // Seconds until another code may be sent (the divider shows it instead of "Didn't receive the code?")
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);

  /* ── Code entry (POST /public/verify-signup-code) ── */
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [shake, setShake] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const codeRef = useRef(null);

  // Straight to the code on a desktop; on phones the keyboard would cover the page on arrival
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)').matches) codeRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  /* ── Change form: email (POST /public/change-signup-email) or mobile (POST /public/change-signup-phone) ── */
  const [changing, setChanging]       = useState(false);   // form open?
  const [ceTarget, setCeTarget]       = useState('email'); // 'email' | 'phone'
  const [cePassword, setCePassword]   = useState('');
  const [ceNewEmail, setCeNewEmail]   = useState('');
  const [ceNewPhone, setCeNewPhone]   = useState('');
  // The signup form's country for the admin mobile is the likely one again
  const [cePhoneCode, setCePhoneCode] = useState(location.state?.phoneCode || '+971');
  const [cePhoneIso, setCePhoneIso]   = useState(location.state?.phoneIso || 'AE');
  const [ceShowPw, setCeShowPw]       = useState(false);
  const [ceErrors, setCeErrors]       = useState({});      // { password?, new_email?, new_phone?, form? }
  const [ceSaving, setCeSaving]       = useState(false);
  const ceCaps = useCapsLock();
  const passwordRef = useRef(null);
  const newEmailRef = useRef(null);
  const changeLinkRef = useRef(null);

  useEffect(() => {
    if (changing) passwordRef.current?.focus();
  }, [changing]);

  // Redirect to signup if accessed directly without email state
  if (!email) {
    return <Navigate to="/signup" replace />;
  }

  const rateLimited = () => t('signup_success.change_email_rate_limited', 'Too many attempts. Please wait a few minutes and try again.');

  const handleResend = async (channel) => {
    if (!email || resending || cooldown > 0) return;
    setResending(channel);
    setResendError('');
    try {
      const res = await fetch(`${API_URL}/public/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, lang, channel }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) {
        setResendError(rateLimited());
      } else if (data.success) {
        showToast(channel === 'whatsapp'
          ? t('signup_success.resent_whatsapp', 'A new code is on its way to your WhatsApp.')
          : t('signup_success.resent_email', 'A new code is on its way to your email.'), 'success');
        setCode('');
        setCodeError('');
        setCooldown(RESEND_COOLDOWN_S);
      } else {
        setResendError(data.message || t('signup_success.resend_error'));
      }
    } catch {
      setResendError(t('signup_success.connection_error'));
    } finally {
      setResending('');
    }
  };

  const failCode = (message) => {
    setCodeError(message);
    setShake(s => s + 1);
    codeRef.current?.focus();
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    if (verifying) return;
    const value = code.replace(/\D/g, '');
    if (value.length !== CODE_LENGTH) {
      failCode(t('signup_success.code_incomplete', 'Enter all 6 digits of the code.'));
      return;
    }
    setVerifying(true);
    setCodeError('');
    try {
      const res = await fetch(`${API_URL}/public/verify-signup-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        trackTrialStart({ email, verifiedBy: 'code' });
        setVerified(true);
      } else if (res.status === 429) {
        failCode(rateLimited());
      } else {
        failCode(
          data.code === 'CODE_EXPIRED' ? t('signup_success.code_expired', 'This code has expired. Send a new one below.')
            : data.code === 'CODE_LOCKED' ? t('signup_success.code_locked', 'Too many wrong attempts. Send a new code below.')
              : t('signup_success.code_invalid', "That code isn't right. Check it and try again.")
        );
      }
    } catch {
      failCode(t('signup_success.connection_error'));
    } finally {
      setVerifying(false);
    }
  };

  const openChangeForm = () => {
    setChanging(true);
    setCeErrors({});
    setCePassword('');
    setCeNewEmail('');
    setCeNewPhone('');
  };

  const closeChangeForm = () => {
    setChanging(false);
    setCeErrors({});
    setTimeout(() => changeLinkRef.current?.focus(), 0);
  };

  const pickTarget = (target) => {
    setCeTarget(target);
    setCeErrors(({ password }) => (password ? { password } : {}));
  };

  // After either change the API has issued a fresh code (the old one no longer works)
  const afterChange = (nextEmail, nextWhatsapp, extraState = {}) => {
    setEmail(nextEmail);
    setWhatsapp(nextWhatsapp);
    setCode('');
    setCodeError('');
    setResendError('');
    setCooldown(RESEND_COOLDOWN_S);
    // Keep the new details if the page is reloaded
    navigate(location.pathname, { replace: true, state: { ...(location.state || {}), ...extraState, email: nextEmail, whatsapp: nextWhatsapp } });
    setChanging(false);
    setCePassword('');
  };

  const handleChangeEmail = async () => {
    const newEmail = ceNewEmail.trim();
    const errors = {};
    if (!cePassword) errors.password = t('validation.password_required', 'Password is required.');
    if (!newEmail) errors.new_email = t('validation.required', 'This field is required');
    else if (!isValidEmail(newEmail)) errors.new_email = t('validation.email_invalid', 'Please enter a valid email address');
    else if (newEmail.toLowerCase() === email.trim().toLowerCase()) errors.new_email = t('signup_success.change_email_same', 'That is the address we already sent the email to.');
    setCeErrors(errors);
    if (Object.keys(errors).length) {
      (errors.password ? passwordRef : newEmailRef).current?.focus();
      return;
    }

    setCeSaving(true);
    try {
      const res = await fetch(`${API_URL}/public/change-signup-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: cePassword, new_email: newEmail, lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        // The API returns the canonical (trimmed, lower-cased) address it stored
        const finalEmail = (typeof data.email === 'string' && data.email) || newEmail;
        afterChange(finalEmail, data.whatsapp || whatsapp);
        showToast(t('signup_success.change_email_success', 'Email updated — we sent a new verification link to {{email}}.', { email: finalEmail }), 'success');
      } else if (res.status === 429) {
        setCeErrors({ form: rateLimited() });
      } else if (data.field === 'new_email') {
        // Only sent once the password has been proven, so it's safe to say what's wrong with the new address
        const msg = String(data.message || '');
        const reason = data.code || (/already in use/i.test(msg) ? 'EMAIL_TAKEN' : /same/i.test(msg) ? 'EMAIL_SAME' : 'EMAIL_INVALID');
        setCeErrors({
          new_email: reason === 'EMAIL_TAKEN'
            ? t('signup_success.change_email_taken', 'This email is already in use. Use a different address.')
            : reason === 'EMAIL_SAME'
              ? t('signup_success.change_email_same', 'That is the address we already sent the email to.')
              : t('validation.email_invalid', 'Please enter a valid email address'),
        });
        newEmailRef.current?.focus();
      } else {
        // The API answers every failure the same way (no hint whether the account exists)
        setCeErrors({ form: t('signup_success.change_email_failed', 'Could not update the email. Check your details.') });
      }
    } catch {
      setCeErrors({ form: t('signup_success.connection_error') });
    } finally {
      setCeSaving(false);
    }
  };

  const handleChangePhone = async () => {
    const local = ceNewPhone.trim();
    const errors = {};
    if (!cePassword) errors.password = t('validation.password_required', 'Password is required.');
    if (!local) errors.new_phone = t('validation.required', 'This field is required');
    else {
      const phoneMsg = phoneError(`${cePhoneCode}${local}`, t, local);
      if (phoneMsg) errors.new_phone = phoneMsg;
    }
    setCeErrors(errors);
    if (Object.keys(errors).length) {
      (errors.password ? passwordRef.current : document.getElementById('ce-new-phone'))?.focus();
      return;
    }

    setCeSaving(true);
    try {
      const res = await fetch(`${API_URL}/public/change-signup-phone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: cePassword, new_phone: `${cePhoneCode}${local}`, lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const wa = data.whatsapp || { sent: false, to: '' };
        afterChange(email, wa, { phoneCode: cePhoneCode, phoneIso: cePhoneIso });
        if (wa.sent) {
          showToast(t('signup_success.change_phone_success', 'Mobile number updated — we sent a new code to WhatsApp {{phone}}.', { phone: ltr(wa.to) }), 'success');
        } else {
          // Saved, but WhatsApp couldn't take the message (not on WhatsApp, or not reachable)
          showToast(t('signup_success.change_phone_no_whatsapp', 'Number updated, but we couldn’t reach it on WhatsApp. Use the code we emailed you.'), 'warning');
        }
      } else if (res.status === 429) {
        setCeErrors({ form: rateLimited() });
      } else if (data.field === 'new_phone') {
        setCeErrors({
          new_phone: data.code === 'PHONE_SAME'
            ? t('signup_success.change_phone_same', 'That is the number we already sent the code to.')
            : t('validation.phone_length', 'Please enter a valid phone number (7–15 digits).'),
        });
        document.getElementById('ce-new-phone')?.focus();
      } else {
        setCeErrors({ form: t('signup_success.change_phone_failed', 'Could not update the number. Check your details.') });
      }
    } catch {
      setCeErrors({ form: t('signup_success.connection_error') });
    } finally {
      setCeSaving(false);
    }
  };

  const handleChange = (e) => {
    e.preventDefault();
    if (ceSaving) return;
    if (ceTarget === 'phone') handleChangePhone();
    else handleChangeEmail();
  };

  const logoSrc = '/assets/images/logos/logo-full-color@3x.png';
  const pwLabel = ceShowPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password');
  const verifyLabel = t('signup_success.verify_code_btn', 'Verify Code');

  // Shared by both states: the hero (logo, "You're all set!", the delivery scene) beside the card
  const shell = (card) => (
    <div className="ss-page" dir={dir}>
      <Toast toasts={toasts} />

      <header className="ss-hero">
        <Link to="/login" className="ss-logo" aria-label={t('signup.logo_link', 'Traseallo — back to sign in')}>
          <img src={logoSrc} alt="Traseallo" width="720" height="240" />
        </Link>
        <div className="ss-hero-copy">
          <h1 className="ss-hero-title">
            {t('signup_success.hero_title', 'You’re all set!')}
            <Swoosh className="ss-hero-swoosh" />
          </h1>
          <p className="ss-hero-text">{t('signup_success.hero_text', 'Your journey with smarter delivery management starts now.')}</p>
        </div>
        {/* Desktop: the delivery scene fills the space under the headline */}
        <div className="ss-hero-art" aria-hidden="true"><div className="ss-hero-art-img" /></div>
        {/* Phones and tablets: the scene as a strip under the headline */}
        <div className="ss-hero-strip" aria-hidden="true" />
      </header>

      <main className="ss-main">{card}</main>
    </div>
  );

  if (verified) {
    return shell(
      <section className="ss-card ss-card--done" aria-labelledby="ss-title">
        <Celebration verified />
        <h2 id="ss-title" className="ss-title">{t('signup_success.verified_title', 'Your account is verified')}</h2>
        <p className="ss-desc">{t('signup_success.verified_desc', 'Your free trial has started. Log in to set up your workspace.')}</p>
        <Link to="/login" className="ss-btn-primary ss-btn-login">
          {t('signup_success.login_btn', 'Log in')} <ArrowRight className="ss-btn-arrow" width={20} height={20} strokeWidth={2} />
        </Link>
      </section>
    );
  }

  return shell(
    <section className="ss-card" aria-labelledby="ss-title">
      <Celebration />

      <h2 id="ss-title" className="ss-title">{t('signup_success.title')}</h2>
      <p className="ss-desc">
        <span>{t('signup_success.desc_prefix')}</span>
        <strong className="ss-desc-email"><bdi>{email}</bdi></strong>
        <span>{t('signup_success.desc_suffix')}</span>
      </p>

      {/* ── 6-digit code from WhatsApp / email ── */}
      <form className="ss-code-box" onSubmit={handleVerifyCode} noValidate>
        <h3>{t('signup_success.code_title', 'Enter your verification code')}</h3>
        <p className="ss-code-sub">
          {whatsapp.sent
            ? t('signup_success.code_sent_both', 'We sent a 6-digit code to your WhatsApp {{phone}} and to {{email}}.', { phone: ltr(whatsapp.to), email: ltr(email) })
            : t('signup_success.code_sent_email', 'We sent a 6-digit code to {{email}}.', { email: ltr(email) })}
        </p>
        <CodeBoxes
          id="ss-code"
          prefix="ss"
          value={code}
          onChange={(v) => { setCode(v); setCodeError(''); }}
          invalid={!!codeError}
          inputRef={codeRef}
          label={t('signup_success.code_label', '6-digit code')}
          describedBy={codeError ? 'ss-code-error' : undefined}
          shake={shake}
        />
        {codeError && (
          <p className="ss-field-error ss-code-error" id="ss-code-error" role="alert">
            <WarningTriangle width={15} height={15} aria-hidden="true" /> {codeError}
          </p>
        )}
        <button type="submit" className="ss-btn-primary" disabled={verifying}>
          {verifying && <span className="ss-spinner" aria-hidden="true" />}
          <span>{verifying ? t('signup_success.code_verifying', 'Verifying…') : verifyLabel}</span>
          {!verifying && <ArrowRight className="ss-btn-arrow" width={20} height={20} strokeWidth={2} />}
        </button>
      </form>

      {/* ── Didn't receive the code? ── */}
      <div className="ss-resend">
        <p className="ss-divider">
          <span>
            {cooldown > 0
              ? t('signup_success.resend_code_in', 'Send a new code in {{s}}s', { s: cooldown })
              : t('signup_success.didnt_receive_code', 'Didn’t receive the code?')}
          </span>
        </p>
        <div className="ss-resend-row">
          <button type="button" className="ss-resend-btn ss-resend-wa" onClick={() => handleResend('whatsapp')}
            disabled={!!resending || cooldown > 0} aria-busy={resending === 'whatsapp' || undefined}>
            {resending === 'whatsapp' ? <span className="ss-spinner ss-spinner--dark" aria-hidden="true" /> : <Whatsapp width={22} height={22} strokeWidth={1.8} aria-hidden="true" />}
            <span>{t('signup_success.resend_whatsapp', 'Resend via WhatsApp')}</span>
          </button>
          <button type="button" className="ss-resend-btn ss-resend-mail" onClick={() => handleResend('email')}
            disabled={!!resending || cooldown > 0} aria-busy={resending === 'email' || undefined}>
            {resending === 'email' ? <span className="ss-spinner ss-spinner--dark" aria-hidden="true" /> : <Mail width={22} height={22} strokeWidth={1.8} aria-hidden="true" />}
            <span>{t('signup_success.resend_email', 'Resend Email')}</span>
          </button>
        </div>
        {resendError && <p className="ss-resend-error" role="alert">{resendError}</p>}
      </div>

      {/* ── Wrong email or phone number? ── */}
      {!changing ? (
        <p className="ss-wrong">
          {t('signup_success.wrong_contact', 'Wrong email or phone number?')}{' '}
          <button type="button" className="ss-link-btn" onClick={openChangeForm} ref={changeLinkRef}>
            {t('signup_success.change_email', 'Change it')}
          </button>
        </p>
      ) : (
        <form className="ss-change-form" onSubmit={handleChange} noValidate>
          <h3>{t('signup_success.change_contact_title', 'Change your email or mobile number')}</h3>
          <div className="ss-seg" role="group" aria-label={t('signup_success.change_contact_title', 'Change your email or mobile number')}>
            <button type="button" className={`ss-seg-btn${ceTarget === 'email' ? ' is-on' : ''}`} aria-pressed={ceTarget === 'email'} onClick={() => pickTarget('email')}>
              <Mail width={16} height={16} aria-hidden="true" /> {t('signup_success.change_tab_email', 'Email')}
            </button>
            <button type="button" className={`ss-seg-btn${ceTarget === 'phone' ? ' is-on' : ''}`} aria-pressed={ceTarget === 'phone'} onClick={() => pickTarget('phone')}>
              <Phone width={16} height={16} aria-hidden="true" /> {t('signup_success.change_tab_phone', 'Mobile number')}
            </button>
          </div>
          <p className="ss-change-sub">
            {ceTarget === 'phone'
              ? t('signup_success.change_phone_sub', 'Enter the password you just chose and the correct mobile number. We’ll send a new code to it on WhatsApp.')
              : t('signup_success.change_email_sub', 'Enter the password you just chose and the correct email. We’ll send a new verification link there.')}
          </p>

          {ceErrors.form && (
            <div className="ss-form-error" role="alert">
              <WarningTriangle width={15} height={15} aria-hidden="true" /> {ceErrors.form}
            </div>
          )}

          {/* Lets password managers match the saved password to this account */}
          <input type="email" name="username" value={email} readOnly autoComplete="username" tabIndex={-1} aria-hidden="true" className="ss-visually-hidden" />

          <div className="ss-field">
            <label htmlFor="ce-password">{t('auth.password', 'Password')}</label>
            <div className="ss-pw-wrap">
              <input
                id="ce-password"
                ref={passwordRef}
                type={ceShowPw ? 'text' : 'password'}
                value={cePassword}
                onChange={e => { setCePassword(e.target.value); setCeErrors(({ password, form, ...rest }) => rest); }}
                {...ceCaps.inputProps}
                autoComplete="current-password"
                aria-invalid={!!ceErrors.password || undefined}
                aria-describedby={ceErrors.password ? 'ce-password-error' : undefined}
                className={ceErrors.password ? 'ss-input-error' : ''}
              />
              <button type="button" className="ss-pw-eye" onClick={() => setCeShowPw(p => !p)}
                aria-label={pwLabel} title={pwLabel} aria-pressed={ceShowPw}>
                {ceShowPw ? <EyeClosed width={17} height={17} /> : <Eye width={17} height={17} />}
              </button>
            </div>
            <CapsLockHint active={ceCaps.on} />
            {ceErrors.password && <p className="ss-field-error" id="ce-password-error">{ceErrors.password}</p>}
          </div>

          {ceTarget === 'email' ? (
            <div className="ss-field">
              <label htmlFor="ce-new-email">{t('signup_success.new_email', 'New email address')}</label>
              <input
                id="ce-new-email"
                ref={newEmailRef}
                type="email"
                value={ceNewEmail}
                onChange={e => { setCeNewEmail(e.target.value); setCeErrors(({ new_email, form, ...rest }) => rest); }}
                autoComplete="email"
                placeholder="name@company.com"
                aria-invalid={!!ceErrors.new_email || undefined}
                aria-describedby={ceErrors.new_email ? 'ce-new-email-error' : undefined}
                className={ceErrors.new_email ? 'ss-input-error' : ''}
              />
              {ceErrors.new_email && <p className="ss-field-error" id="ce-new-email-error">{ceErrors.new_email}</p>}
            </div>
          ) : (
            <div className="ss-field">
              <label htmlFor="ce-new-phone">{t('signup_success.new_phone', 'New mobile number (WhatsApp)')}</label>
              {/* SignupPage's picker, so it looks and searches the same as on the form before */}
              <div className="sp-field ss-phone-field">
                <PhoneInput
                  id="ce-new-phone"
                  value={ceNewPhone}
                  onChange={v => { setCeNewPhone(v); setCeErrors(({ new_phone, form, ...rest }) => rest); }}
                  phoneCode={cePhoneCode}
                  phoneIso={cePhoneIso}
                  onPhoneCodeChange={(c, iso) => { setCePhoneCode(c); setCePhoneIso(iso); setCeErrors(({ new_phone, form, ...rest }) => rest); }}
                  invalid={!!ceErrors.new_phone}
                  placeholder={t('signup.company_phone_placeholder')}
                  searchPlaceholder={t('signup.search_country')}
                />
              </div>
              {ceErrors.new_phone
                ? <p className="ss-field-error" id="ce-new-phone-error">{ceErrors.new_phone}</p>
                : <p className="ss-field-hint">{t('signup.admin_phone_whatsapp_hint')}</p>}
            </div>
          )}

          <div className="ss-change-actions">
            <button type="button" className="ss-btn-secondary" onClick={closeChangeForm} disabled={ceSaving}>
              {t('common.cancel', 'Cancel')}
            </button>
            <button type="submit" className="ss-btn-primary ss-btn-inline" disabled={ceSaving}>
              {ceSaving && <span className="ss-spinner" aria-hidden="true" />}
              {ceSaving
                ? t('signup_success.change_email_saving', 'Updating…')
                : ceTarget === 'phone'
                  ? t('signup_success.change_phone_submit', 'Update number')
                  : t('signup_success.change_email_submit', 'Update email')}
            </button>
          </div>
        </form>
      )}

      {/* ── What happens next? ── */}
      <div className="ss-next">
        <span className="ss-next-icon" aria-hidden="true"><BulbIcon width={24} height={24} /></span>
        <div className="ss-next-body">
          <h3>{t('signup_success.what_next')}</h3>
          <ol>
            <li>{t('signup_success.step_code_1', 'Enter the 6-digit code from WhatsApp or the email')}</li>
            <li>{t('signup_success.step_click_verify', 'Click “{{btn}}”', { btn: verifyLabel })}</li>
            <li>{t('signup_success.step_code_3', 'Your free trial starts and you can log in')}</li>
          </ol>
        </div>
      </div>
    </section>
  );
}
