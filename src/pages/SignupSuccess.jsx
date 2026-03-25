import { useState } from 'react';
import { Link, useLocation, Navigate } from 'react-router-dom';
import { Mail, CheckCircle, ArrowRight } from 'iconoir-react';
import { useTranslation } from 'react-i18next';
import './SignupSuccess.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function SignupSuccess() {
  const location = useLocation();
  const email = location.state?.email || '';
  const { t } = useTranslation();
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState('');

  // Redirect to signup if accessed directly without email state
  if (!email) {
    return <Navigate to="/signup" replace />;
  }

  const handleResend = async () => {
    if (!email || resending) return;
    setResending(true);
    setResendError('');
    try {
      const res = await fetch(`${API_URL}/public/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (data.success) {
        setResent(true);
        setTimeout(() => setResent(false), 5000);
      } else {
        setResendError(data.message || t('signup_success.resend_error'));
      }
    } catch {
      setResendError(t('signup_success.connection_error'));
    } finally {
      setResending(false);
    }
  };

  const logoSrc = '/assets/images/logos/logo-full-color@3x.png';

  return (
    <div className="ss-page">
      <div className="ss-card">
        <Link to="/login" className="ss-logo">
          <img src={logoSrc} alt="Traseallo" />
        </Link>

        <div className="ss-icon-wrap">
          <div className="ss-icon-circle">
            <Mail width={32} height={32} />
          </div>
        </div>

        <h1>{t('signup_success.title')}</h1>
        <p className="ss-desc">
          {t('signup_success.desc_prefix')}{' '}
          <strong>{email}</strong>.
          <br />
          {t('signup_success.desc_suffix')}
        </p>

        <div className="ss-info-box">
          <p><strong>{t('signup_success.what_next')}</strong></p>
          <ol>
            <li>{t('signup_success.step_1')}</li>
            <li>{t('signup_success.step_2_prefix')} <strong>"{t('signup_success.step_2_btn')}"</strong> {t('signup_success.step_2_suffix')}</li>
            <li>{t('signup_success.step_3')}</li>
          </ol>
        </div>

        <Link to="/login" className="ss-btn-primary">
          {t('signup_success.go_to_login')} <ArrowRight width={16} height={16} />
        </Link>

        <div className="ss-resend">
          <p>{t('signup_success.didnt_receive')}</p>
          {resent ? (
            <span className="ss-resent-ok">
              <CheckCircle width={14} height={14} /> {t('signup_success.resent_ok')}
            </span>
          ) : (
            <button
              type="button"
              className="ss-resend-btn"
              onClick={handleResend}
              disabled={resending}
            >
              {resending ? t('signup_success.sending') : t('signup_success.resend_btn')}
            </button>
          )}
          {resendError && <p className="ss-resend-error">{resendError}</p>}
        </div>

        <div className="ss-tips">
          <p><strong>{t('signup_success.tips_title')}</strong></p>
          <ul>
            <li>{t('signup_success.tip_spam')}</li>
            <li>{t('signup_success.tip_expires')}</li>
            <li>{t('signup_success.tip_email')}</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
