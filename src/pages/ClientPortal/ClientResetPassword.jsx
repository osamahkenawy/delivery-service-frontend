/* ══════════════════════════════════════════════════════════════
 * ClientResetPassword.jsx — Password Reset & Merchant Invite Landing
 *
 * Two modes (driven by the ?invite=1 query param):
 *   • reset  — "Reset Password" for an existing merchant
 *   • invite — "Welcome aboard 🎉 / Set up your account" onboarding for a
 *              merchant created by an admin (first-time activation)
 * Both POST to the same /client-portal/auth/reset-password endpoint.
 * ══════════════════════════════════════════════════════════════ */
import { useState, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Lock, CheckCircle, WarningTriangle, EyeClosed, Eye,
  Packages, MapPin, Page, Bell,
} from 'iconoir-react';
import './ClientAuth.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

// Lightweight password strength scoring (0–4)
function scorePassword(pw) {
  let s = 0;
  if (!pw) return 0;
  if (pw.length >= 6) s++;
  if (pw.length >= 10) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(s, 4);
}
const STRENGTH = [
  { label: '', color: '#e2e8f0' },
  { label: 'Weak', color: '#ef4444' },
  { label: 'Fair', color: '#f59e0b' },
  { label: 'Good', color: '#3b82f6' },
  { label: 'Strong', color: '#22c55e' },
];

const PERKS = [
  { icon: Packages, text: 'Create & manage delivery orders' },
  { icon: MapPin,   text: 'Track every shipment in real time' },
  { icon: Page,     text: 'Download invoices & statements' },
  { icon: Bell,     text: 'Instant status notifications' },
];

export default function ClientResetPassword() {
  const [params] = useSearchParams();
  const navigate  = useNavigate();
  const token     = params.get('token') || '';
  const isInvite  = params.get('invite') === '1';

  const [password, setPassword]   = useState('');
  const [confirm, setConfirm]     = useState('');
  const [showPw, setShowPw]       = useState(false);
  const [loading, setLoading]     = useState(false);
  const [status, setStatus]       = useState('form'); // form | success | error
  const [message, setMessage]     = useState('');

  const strength = useMemo(() => scorePassword(password), [password]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirm) { setMessage('Passwords do not match'); return; }
    if (password.length < 6) { setMessage('Password must be at least 6 characters'); return; }
    setLoading(true); setMessage('');

    try {
      const res = await fetch(`${API_URL}/client-portal/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: password }),
      });
      const data = await res.json();
      if (data.success) setStatus('success');
      else { setStatus('error'); setMessage(data.message || 'Something went wrong'); }
    } catch { setStatus('error'); setMessage('Request failed'); }
    setLoading(false);
  };

  const accent = '#f97316';

  return (
    <div className="ca-page">
      <div className="ca-panel-form" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', width: '100%', maxWidth: '100%' }}>
        <div className="ca-form-container" style={{ maxWidth: 440 }}>

          {/* ── Missing token ── */}
          {!token && (
            <div style={{ textAlign: 'center' }}>
              <WarningTriangle width={56} height={56} style={{ color: '#ef4444', margin: '0 auto 16px' }} />
              <h2>Invalid Link</h2>
              <p className="ca-subtitle">This link is invalid or has expired.</p>
              <button className="ca-btn" onClick={() => navigate('/merchant/login')} style={{ marginTop: 24 }}>Back to Login</button>
            </div>
          )}

          {/* ── Form ── */}
          {token && status === 'form' && (
            <>
              {isInvite ? (
                <div style={{ textAlign: 'center', marginBottom: 22 }}>
                  <div style={{
                    width: 64, height: 64, borderRadius: 18, margin: '0 auto 16px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'linear-gradient(135deg, #fb923c 0%, #f97316 100%)',
                    boxShadow: '0 10px 28px rgba(249,115,22,0.35)',
                  }}>
                    <CheckCircle width={32} height={32} color="#fff" />
                  </div>
                  <h2 style={{ color: '#0f172a', margin: 0, fontSize: 24 }}>Welcome aboard! 🎉</h2>
                  <p className="ca-subtitle" style={{ marginTop: 6 }}>
                    Set a password to activate your merchant account
                  </p>
                </div>
              ) : (
                <div style={{ textAlign: 'center', marginBottom: 24 }}>
                  <Lock width={40} height={40} style={{ color: accent, margin: '0 auto 12px' }} />
                  <h2 style={{ color: '#0f172a', margin: 0 }}>Reset Password</h2>
                  <p className="ca-subtitle">Enter your new password below</p>
                </div>
              )}

              {/* Perks (invite only) */}
              {isInvite && (
                <div style={{
                  background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 14,
                  padding: '14px 16px', margin: '0 0 22px',
                }}>
                  {PERKS.map(({ icon: Icon, text }, i) => (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '6px 0', fontSize: 13.5, color: '#7c2d12', fontWeight: 500,
                    }}>
                      <span style={{
                        width: 26, height: 26, borderRadius: 8, flexShrink: 0,
                        background: '#fff', border: '1px solid #fed7aa',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                        <Icon width={15} height={15} color={accent} />
                      </span>
                      {text}
                    </div>
                  ))}
                </div>
              )}

              {message && <div className="ca-alert ca-alert-error"><WarningTriangle width={16} height={16} />{message}</div>}

              <form onSubmit={handleSubmit}>
                <div className="ca-field">
                  <label className="ca-label">{isInvite ? 'Create Password' : 'New Password'}</label>
                  <div className="ca-input-wrap">
                    <Lock width={18} height={18} />
                    <input type={showPw ? 'text' : 'password'} className="ca-input" placeholder="••••••••"
                      value={password} onChange={e => setPassword(e.target.value)} required autoFocus />
                    <button type="button" className="ca-eye-btn" onClick={() => setShowPw(!showPw)}>
                      {showPw ? <EyeClosed width={18} height={18} /> : <Eye width={18} height={18} />}
                    </button>
                  </div>

                  {/* Strength meter */}
                  {password && (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {[1, 2, 3, 4].map(n => (
                          <div key={n} style={{
                            flex: 1, height: 4, borderRadius: 2,
                            background: n <= strength ? STRENGTH[strength].color : '#e2e8f0',
                            transition: 'background 0.2s',
                          }} />
                        ))}
                      </div>
                      {STRENGTH[strength].label && (
                        <p style={{ margin: '6px 0 0', fontSize: 12, color: STRENGTH[strength].color, fontWeight: 600 }}>
                          {STRENGTH[strength].label} password
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="ca-field">
                  <label className="ca-label">Confirm Password</label>
                  <div className="ca-input-wrap">
                    <Lock width={18} height={18} />
                    <input type={showPw ? 'text' : 'password'} className="ca-input" placeholder="••••••••"
                      value={confirm} onChange={e => setConfirm(e.target.value)} required />
                  </div>
                  {confirm && confirm !== password && (
                    <p style={{ margin: '6px 0 0', fontSize: 12, color: '#ef4444', fontWeight: 500 }}>
                      Passwords don't match
                    </p>
                  )}
                </div>

                <button type="submit" className="ca-btn" disabled={loading}>
                  {loading ? <span className="ca-spinner" style={{ width: 20, height: 20 }} />
                    : (isInvite ? 'Activate My Account' : 'Reset Password')}
                </button>
              </form>
            </>
          )}

          {/* ── Success ── */}
          {status === 'success' && (
            <div style={{ textAlign: 'center' }}>
              <CheckCircle width={56} height={56} style={{ color: '#22c55e', margin: '0 auto 16px' }} />
              <h2 style={{ color: '#0f172a' }}>{isInvite ? "You're all set! 🎉" : 'Password Reset!'}</h2>
              <p className="ca-subtitle">
                {isInvite
                  ? 'Your merchant account is now active. Log in to get started.'
                  : 'Your password has been updated. You can now log in.'}
              </p>
              <button className="ca-btn" onClick={() => navigate('/merchant/login')} style={{ marginTop: 24 }}>
                {isInvite ? 'Go to My Portal' : 'Go to Login'}
              </button>
            </div>
          )}

          {/* ── Error ── */}
          {status === 'error' && (
            <div style={{ textAlign: 'center' }}>
              <WarningTriangle width={56} height={56} style={{ color: '#ef4444', margin: '0 auto 16px' }} />
              <h2 style={{ color: '#0f172a' }}>{isInvite ? 'Activation Failed' : 'Reset Failed'}</h2>
              <p className="ca-subtitle">{message}</p>
              <button className="ca-btn" onClick={() => navigate('/merchant/login')} style={{ marginTop: 24 }}>Back to Login</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
