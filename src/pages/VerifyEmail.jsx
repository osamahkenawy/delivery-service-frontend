import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle, WarningTriangle, ArrowRight } from 'iconoir-react';
import { useTranslation } from 'react-i18next';
import { trackTrialStart } from '../lib/tracking';
import './VerifyEmail.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const { t } = useTranslation();
  const [status, setStatus] = useState('loading'); // loading | success | already | error
  const [message, setMessage] = useState('');
  const verifiedRef = useRef(false);

  useEffect(() => {
    // Back here after verifying (reload, back button): the token was taken out of the URL
    if (!token && searchParams.get('verified') === '1') {
      setStatus('already');
      return;
    }
    if (!token) {
      setStatus('error');
      setMessage(t('verify_email.no_token'));
      return;
    }
    // Guard against StrictMode double-fire
    if (verifiedRef.current) return;
    verifiedRef.current = true;
    verify();
  }, [token]);

  const verify = async () => {
    try {
      const res = await fetch(`${API_URL}/public/verify-email?token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (data.success) {
        if (!data.already_verified) {
          // The token is spent: drop it from the address bar and history, so it never reaches
          // the analytics tag, then report the trial start (lib/tracking.js)
          window.history.replaceState(window.history.state, '', `${window.location.pathname}?verified=1`);
          trackTrialStart({ verifiedBy: 'link' });
        }
        setStatus(data.already_verified ? 'already' : 'success');
        setMessage(data.message);
      } else {
        setStatus('error');
        setMessage(data.message || t('verify_email.failed'));
      }
    } catch {
      setStatus('error');
      setMessage(t('verify_email.connection_error'));
    }
  };

  const logoSrc = '/assets/images/logos/logo-full-color@3x.png';

  return (
    <div className="ve-page">
      <div className="ve-card">
        <Link to="/login" className="ve-logo">
          <img src={logoSrc} alt="Traseallo" />
        </Link>

        {status === 'loading' && (
          <div className="ve-loading">
            <div className="ve-spinner" />
            <p>{t('verify_email.verifying')}</p>
          </div>
        )}

        {(status === 'success' || status === 'already') && (
          <div className="ve-success ve-fade-in">
            <div className="ve-icon-circle ve-icon-success">
              <CheckCircle width={32} height={32} />
            </div>
            <h1>{t('verify_email.verified_title')}</h1>
            <p className="ve-message">
              {status === 'already'
                ? t('verify_email.already_verified_msg')
                : t('verify_email.verified_msg')}
            </p>
            <Link to="/login" className="ve-btn-primary">
              {t('verify_email.login_btn')} <ArrowRight width={16} height={16} />
            </Link>
          </div>
        )}

        {status === 'error' && (
          <div className="ve-error ve-fade-in">
            <div className="ve-icon-circle ve-icon-error">
              <WarningTriangle width={32} height={32} />
            </div>
            <h1>{t('verify_email.failed_title')}</h1>
            <p className="ve-message">{message}</p>
            <div className="ve-error-actions">
              <Link to="/login" className="ve-btn-secondary">
                {t('verify_email.back_to_login')}
              </Link>
              <Link to="/signup" className="ve-btn-link">
                {t('verify_email.create_new_account')}
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
