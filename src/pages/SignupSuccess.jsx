import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mail, CheckCircle, ArrowRight } from 'iconoir-react';
import './SignupSuccess.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function SignupSuccess() {
  const location = useLocation();
  const email = location.state?.email || '';
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState('');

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
        setResendError(data.message || 'Failed to resend.');
      }
    } catch {
      setResendError('Connection error. Please try again.');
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

        <h1>Your account has been created successfully!</h1>
        <p className="ss-desc">
          We have sent a verification email to{' '}
          {email ? <strong>{email}</strong> : 'your inbox'}.
          <br />
          Please verify your email before logging in.
        </p>

        <div className="ss-info-box">
          <p><strong>What happens next?</strong></p>
          <ol>
            <li>Open the verification email in your inbox</li>
            <li>Click the <strong>"Verify My Email"</strong> button</li>
            <li>You'll be redirected to the login page</li>
          </ol>
        </div>

        <Link to="/login" className="ss-btn-primary">
          Go to Login <ArrowRight width={16} height={16} />
        </Link>

        {email && (
          <div className="ss-resend">
            <p>Didn't receive the email?</p>
            {resent ? (
              <span className="ss-resent-ok">
                <CheckCircle width={14} height={14} /> Verification email sent!
              </span>
            ) : (
              <button
                type="button"
                className="ss-resend-btn"
                onClick={handleResend}
                disabled={resending}
              >
                {resending ? 'Sending...' : 'Resend verification email'}
              </button>
            )}
            {resendError && <p className="ss-resend-error">{resendError}</p>}
          </div>
        )}

        <div className="ss-tips">
          <p><strong>Tips:</strong></p>
          <ul>
            <li>Check your spam/junk folder</li>
            <li>The verification link expires in 24 hours</li>
            <li>Make sure the email address is correct</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
