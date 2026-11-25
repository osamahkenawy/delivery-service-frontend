/* ══════════════════════════════════════════════════════════════
 * ClientVerifyEmail.jsx — Email Verification Landing Page
 * A sign up through the company link is then checked by the company
 * (release 1.8e, R25): the answer says so, and the page tells them.
 * ══════════════════════════════════════════════════════════════ */
import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, WarningTriangle, Mail } from 'iconoir-react';
import { iso, declinedMessage } from '../../lib/merchantPause';
import { isRtlLang } from '../../lib/rtl';
import './ClientAuth.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function ClientVerifyEmail() {
  const [params] = useSearchParams();
  // Verification links carry the company (?tenant=) so the login page shows that company's branding
  const tenantSlug = (params.get('tenant') || '').trim().toLowerCase();
  const loginHref = tenantSlug ? `/merchant/login?tenant=${encodeURIComponent(tenantSlug)}` : '/merchant/login';
  const navigate  = useNavigate();
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState('');
  // { approval, company } from the answer: a sign up waiting for the company's OK reads what comes next
  const [result, setResult] = useState(null);
  const [logo, setLogo] = useState(null);

  // The confirm link opens a fresh page that is still dir="ltr" from index.html: keep the direction and lang in step with
  // the language (same rule as the sign up page), apart from the verify effect so a language change never sends the token again
  useEffect(() => {
    document.documentElement.dir = isRtlLang(i18n.language) ? 'rtl' : 'ltr';
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  /* `t` is deliberately not a dependency: a language change must not re-send the
     one-time token (a second POST would fail and flip the page to "failed"). */
  useEffect(() => {
    const token = params.get('token');
    if (!token) { setStatus('error'); setMessage(t('merchant.verifyEmail.missing_token', 'Missing verification token.')); return; }

    (async () => {
      try {
        const res = await fetch(`${API_URL}/client-portal/auth/verify-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = await res.json();
        if (data.success) { setResult({ approval: data.data?.approval || null, company: data.data?.company?.name || '', phone: data.data?.company?.phone || null }); setStatus('success'); }
        else { setStatus('error'); setMessage(data.message || t('verify_email.failed_title', 'Verification Failed')); }
      } catch { setStatus('error'); setMessage(t('merchant.verifyEmail.request_failed', 'Verification request failed')); }
    })();
  }, [params]);

  // The company's own logo from the link, as on its sign up page
  useEffect(() => {
    if (!tenantSlug) return;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/branding?slug=${encodeURIComponent(tenantSlug)}`);
        const data = await res.json();
        if (data.success && data.data?.logo_url) setLogo('/api/file?path=' + encodeURIComponent(data.data.logo_url.replace(/^\/uploads\//, '')));
      } catch { /* the platform logo stays */ }
    })();
  }, [tenantSlug]);

  const pending = result?.approval === 'pending';
  // Declined before they confirmed: the sign in would refuse them, so the page says so instead of sending them there
  const declined = result?.approval === 'declined';
  const company = result?.company ? iso(result.company) : t('merchantPause.portal_your_courier', 'Your delivery company');

  return (
    <div className="ca-page">
      <div className="ca-left">
        <div className="ca-logo-box"><img src={logo || '/assets/images/logos/logo-full-color@3x.png' /* approved Traseallo logo */} alt="" className="ca-logo" /></div>
        <div className="ca-form cw-center">
          {status === 'loading' && (
            <>
              <span className="ca-spinner cw-spin" aria-hidden="true" />
              <h1 className="ca-title">{t('verify_email.verifying', 'Verifying your email...')}</h1>
            </>
          )}
          {status === 'success' && (
            <>
              <div className="ca-success-icon"><Check width={32} height={32} strokeWidth={2.4} /></div>
              <h1 className="ca-title">{pending || declined ? t('portalSignup.verified_title', 'Email confirmed') : t('verify_email.verified_title', 'Email Verified!')}</h1>
              <p className="ca-subtitle">{declined ? declinedMessage(t, { company: result.company, phone: result.phone })
                : pending
                ? t('portalSignup.verified_pending', '{{company}} checks your sign up next. Sign in now and add your pickup addresses while you wait.', { company })
                : t('merchant.verifyEmail.verified_msg', 'Your email has been verified!')}</p>
              {!declined && (
                <button type="button" className="ca-btn ca-btn-primary" onClick={() => navigate(loginHref)}>
                  <Mail width={18} height={18} /> {t('merchant.go_to_login', 'Go to Login')}
                </button>
              )}
            </>
          )}
          {status === 'error' && (
            <>
              <div className="cw-error-icon"><WarningTriangle width={30} height={30} /></div>
              <h1 className="ca-title">{t('verify_email.failed_title', 'Verification Failed')}</h1>
              <p className="ca-subtitle">{message}</p>
              <button type="button" className="ca-btn ca-btn-outline" onClick={() => navigate(loginHref)}>
                {t('verify_email.back_to_login', 'Back to Login')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
