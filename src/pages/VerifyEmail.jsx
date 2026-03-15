import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle, WarningTriangle, ArrowRight } from 'iconoir-react';
import './VerifyEmail.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState('loading'); // loading | success | already | error
  const [message, setMessage] = useState('');
  const verifiedRef = useRef(false);

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage('Invalid verification link — no token provided.');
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
        setStatus(data.already_verified ? 'already' : 'success');
        setMessage(data.message);
      } else {
        setStatus('error');
        setMessage(data.message || 'Verification failed.');
      }
    } catch {
      setStatus('error');
      setMessage('Connection error. Please try again.');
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
            <p>Verifying your email...</p>
          </div>
        )}

        {(status === 'success' || status === 'already') && (
          <div className="ve-success ve-fade-in">
            <div className="ve-icon-circle ve-icon-success">
              <CheckCircle width={32} height={32} />
            </div>
            <h1>Email Verified!</h1>
            <p className="ve-message">
              {status === 'already'
                ? 'Your email was already verified. You can log in to your account.'
                : 'Email verified successfully. You can now log in to Traseallo.'}
            </p>
            <Link to="/login" className="ve-btn-primary">
              Log In to Your Dashboard <ArrowRight width={16} height={16} />
            </Link>
          </div>
        )}

        {status === 'error' && (
          <div className="ve-error ve-fade-in">
            <div className="ve-icon-circle ve-icon-error">
              <WarningTriangle width={32} height={32} />
            </div>
            <h1>Verification Failed</h1>
            <p className="ve-message">{message}</p>
            <div className="ve-error-actions">
              <Link to="/login" className="ve-btn-secondary">
                Back to Login
              </Link>
              <Link to="/signup" className="ve-btn-link">
                Create a new account
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
