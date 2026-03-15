import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeClosed, WarningTriangle, ArrowLeft, ArrowRight, Check, Building, User, Phone, Mail, Lock, Globe } from 'iconoir-react';
import './SignupPage.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

/* ────────────────────────────────────────────────────────────
   Country phone codes — modern dropdown with flags
   ──────────────────────────────────────────────────────────── */
const PHONE_CODES = [
  { code: '+971', flag: '🇦🇪', name: 'UAE' },
  { code: '+966', flag: '🇸🇦', name: 'Saudi Arabia' },
  { code: '+973', flag: '🇧🇭', name: 'Bahrain' },
  { code: '+968', flag: '🇴🇲', name: 'Oman' },
  { code: '+965', flag: '🇰🇼', name: 'Kuwait' },
  { code: '+974', flag: '🇶🇦', name: 'Qatar' },
  { code: '+962', flag: '🇯🇴', name: 'Jordan' },
  { code: '+961', flag: '🇱🇧', name: 'Lebanon' },
  { code: '+20',  flag: '🇪🇬', name: 'Egypt' },
  { code: '+91',  flag: '🇮🇳', name: 'India' },
  { code: '+92',  flag: '🇵🇰', name: 'Pakistan' },
  { code: '+63',  flag: '🇵🇭', name: 'Philippines' },
  { code: '+44',  flag: '🇬🇧', name: 'United Kingdom' },
  { code: '+1',   flag: '🇺🇸', name: 'United States' },
  { code: '+49',  flag: '🇩🇪', name: 'Germany' },
  { code: '+33',  flag: '🇫🇷', name: 'France' },
  { code: '+90',  flag: '🇹🇷', name: 'Turkey' },
  { code: '+234', flag: '🇳🇬', name: 'Nigeria' },
  { code: '+27',  flag: '🇿🇦', name: 'South Africa' },
  { code: '+55',  flag: '🇧🇷', name: 'Brazil' },
  { code: '+86',  flag: '🇨🇳', name: 'China' },
  { code: '+81',  flag: '🇯🇵', name: 'Japan' },
  { code: '+82',  flag: '🇰🇷', name: 'South Korea' },
  { code: '+61',  flag: '🇦🇺', name: 'Australia' },
  { code: '+60',  flag: '🇲🇾', name: 'Malaysia' },
  { code: '+65',  flag: '🇸🇬', name: 'Singapore' },
  { code: '+62',  flag: '🇮🇩', name: 'Indonesia' },
];

/* ────────────────────────────────────────────────────────────
   Phone Input with Country Code Dropdown
   ──────────────────────────────────────────────────────────── */
function PhoneInput({ value, onChange, phoneCode, onPhoneCodeChange, placeholder, id }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef(null);
  const selected = PHONE_CODES.find(c => c.code === phoneCode) || PHONE_CODES[0];

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = search
    ? PHONE_CODES.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.code.includes(search))
    : PHONE_CODES;

  return (
    <div className="sp-phone-wrap" ref={ref}>
      <button type="button" className="sp-phone-code-btn" onClick={() => setOpen(o => !o)}>
        <span className="sp-phone-flag">{selected.flag}</span>
        <span className="sp-phone-code-text">{selected.code}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      {open && (
        <div className="sp-phone-dropdown">
          <input
            type="text"
            className="sp-phone-search"
            placeholder="Search country..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            autoFocus
          />
          <div className="sp-phone-list">
            {filtered.map(c => (
              <button
                key={c.code}
                type="button"
                className={`sp-phone-option${c.code === phoneCode ? ' active' : ''}`}
                onClick={() => { onPhoneCodeChange(c.code); setOpen(false); setSearch(''); }}
              >
                <span className="sp-phone-flag">{c.flag}</span>
                <span className="sp-phone-option-name">{c.name}</span>
                <span className="sp-phone-option-code">{c.code}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <input
        id={id}
        type="tel"
        className="sp-phone-input"
        value={value}
        onChange={e => onChange(e.target.value.replace(/[^0-9]/g, ''))}
        placeholder={placeholder || 'Phone number'}
      />
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   Signup Page Component
   ──────────────────────────────────────────────────────────── */
export default function SignupPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  // Step 1 — Company Info
  const [companyName, setCompanyName] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyPhoneCode, setCompanyPhoneCode] = useState('+971');

  // Step 2 — Admin Info
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPhoneCode, setAdminPhoneCode] = useState('+971');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showCpw, setShowCpw] = useState(false);

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const clearFieldError = (field) => {
    setFieldErrors(prev => { const n = { ...prev }; delete n[field]; return n; });
  };

  /* ── Step 1 Validation ── */
  const validateStep1 = () => {
    const errors = {};
    if (!companyName.trim()) errors.company_name = 'Company name is required.';
    if (!companyEmail.trim()) errors.company_email = 'Company email is required.';
    else if (!emailRegex.test(companyEmail.trim())) errors.company_email = 'Invalid email address.';
    if (!companyPhone.trim()) errors.company_phone = 'Company phone is required.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  /* ── Step 1: Check availability before moving to step 2 ── */
  const handleNextStep = async () => {
    if (!validateStep1()) return;
    setLoading(true);
    setGlobalError('');
    try {
      const res = await fetch(`${API_URL}/public/check-availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim(),
          company_email: companyEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setGlobalError('Failed to check availability. Please try again.');
        return;
      }
      if (!data.available) {
        setFieldErrors(data.errors || {});
        return;
      }
      setStep(2);
    } catch {
      setGlobalError('Connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  /* ── Step 2 Validation ── */
  const validateStep2 = () => {
    const errors = {};
    if (!adminName.trim()) errors.admin_full_name = 'Admin name is required.';
    if (!adminEmail.trim()) errors.admin_email = 'Admin email is required.';
    else if (!emailRegex.test(adminEmail.trim())) errors.admin_email = 'Invalid email address.';
    if (!password) errors.password = 'Password is required.';
    if (!confirmPassword) errors.confirm_password = 'Please confirm your password.';
    else if (password !== confirmPassword) errors.confirm_password = 'Passwords do not match.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  /* ── Submit Signup ── */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateStep2()) return;
    setLoading(true);
    setGlobalError('');
    try {
      const res = await fetch(`${API_URL}/public/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim(),
          company_email: companyEmail.trim(),
          company_phone: `${companyPhoneCode}${companyPhone.trim()}`,
          admin_full_name: adminName.trim(),
          admin_email: adminEmail.trim(),
          admin_phone: adminPhone.trim() ? `${adminPhoneCode}${adminPhone.trim()}` : null,
          password,
        }),
      });
      const data = await res.json();
      if (data.success) {
        navigate('/signup-success', { state: { email: adminEmail.trim() } });
      } else {
        if (data.field) {
          setFieldErrors({ [data.field]: data.message });
          // Go back to step 1 if the error is on a step 1 field
          if (['company_name', 'company_email', 'company_phone'].includes(data.field)) {
            setStep(1);
          }
        } else {
          setGlobalError(data.message || 'Signup failed. Please try again.');
        }
      }
    } catch {
      setGlobalError('Connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const logoSrc = '/assets/images/logos/logo-full-color@3x.png';

  return (
    <div className="sp-page">
      <div className="sp-left">
        <div className="sp-content">
          <div className="sp-header">
            <Link to="/login" className="sp-logo">
              <img src={logoSrc} alt="Traseallo" />
            </Link>
          </div>

          {/* ── Step Indicator ── */}
          <div className="sp-steps">
            <div className={`sp-step-item${step >= 1 ? ' active' : ''}${step > 1 ? ' done' : ''}`}>
              <div className="sp-step-circle">
                {step > 1 ? <Check width={14} height={14} /> : '1'}
              </div>
              <span className="sp-step-label">Company Info</span>
            </div>
            <div className="sp-step-line" />
            <div className={`sp-step-item${step >= 2 ? ' active' : ''}`}>
              <div className="sp-step-circle">2</div>
              <span className="sp-step-label">Admin Info</span>
            </div>
          </div>

          {globalError && (
            <div className="sp-error-global">
              <WarningTriangle width={16} height={16} />&nbsp;{globalError}
            </div>
          )}

          {/* ══════════ STEP 1 — Company Info ══════════ */}
          {step === 1 && (
            <div className="sp-form-section sp-fade-in">
              <h1>Start your free trial</h1>
              <p className="sp-subtitle">Set up your company workspace in Traseallo — no credit card required.</p>

              <div className="sp-field">
                <label htmlFor="companyName">
                  <Building width={14} height={14} /> Company Name <span className="sp-req">*</span>
                </label>
                <input
                  id="companyName"
                  type="text"
                  value={companyName}
                  onChange={e => { setCompanyName(e.target.value); clearFieldError('company_name'); }}
                  placeholder="e.g. Falcon Express Delivery"
                  className={fieldErrors.company_name ? 'sp-input-error' : ''}
                />
                {fieldErrors.company_name && <p className="sp-field-error">{fieldErrors.company_name}</p>}
              </div>

              <div className="sp-field">
                <label htmlFor="companyEmail">
                  <Mail width={14} height={14} /> Company Email <span className="sp-req">*</span>
                </label>
                <input
                  id="companyEmail"
                  type="email"
                  value={companyEmail}
                  onChange={e => { setCompanyEmail(e.target.value); clearFieldError('company_email'); }}
                  placeholder="e.g. info@yourcompany.com"
                  className={fieldErrors.company_email ? 'sp-input-error' : ''}
                />
                {fieldErrors.company_email && <p className="sp-field-error">{fieldErrors.company_email}</p>}
              </div>

              <div className="sp-field">
                <label htmlFor="companyPhone">
                  <Phone width={14} height={14} /> Company Phone <span className="sp-req">*</span>
                </label>
                <PhoneInput
                  id="companyPhone"
                  value={companyPhone}
                  onChange={v => { setCompanyPhone(v); clearFieldError('company_phone'); }}
                  phoneCode={companyPhoneCode}
                  onPhoneCodeChange={setCompanyPhoneCode}
                  placeholder="50 123 4567"
                />
                {fieldErrors.company_phone && <p className="sp-field-error">{fieldErrors.company_phone}</p>}
              </div>

              <button type="button" className="sp-btn-primary" onClick={handleNextStep} disabled={loading}>
                {loading ? <span className="sp-spinner" /> : null}
                {loading ? 'Checking...' : 'Continue'}
                {!loading && <ArrowRight width={16} height={16} />}
              </button>

              <p className="sp-login-link">
                Already have an account?{' '}
                <Link to="/login">Sign in</Link>
              </p>
            </div>
          )}

          {/* ══════════ STEP 2 — Admin Info ══════════ */}
          {step === 2 && (
            <form className="sp-form-section sp-fade-in" onSubmit={handleSubmit}>
              <button type="button" className="sp-back-btn" onClick={() => { setStep(1); setFieldErrors({}); setGlobalError(''); }}>
                <ArrowLeft width={14} height={14} /> Back to company info
              </button>

              <h1>Create your admin account</h1>
              <p className="sp-subtitle">This will be the owner account for <strong>{companyName}</strong>.</p>

              <div className="sp-field">
                <label htmlFor="adminName">
                  <User width={14} height={14} /> Admin Full Name <span className="sp-req">*</span>
                </label>
                <input
                  id="adminName"
                  type="text"
                  value={adminName}
                  onChange={e => { setAdminName(e.target.value); clearFieldError('admin_full_name'); }}
                  placeholder="e.g. Ahmed Al Maktoum"
                  className={fieldErrors.admin_full_name ? 'sp-input-error' : ''}
                />
                {fieldErrors.admin_full_name && <p className="sp-field-error">{fieldErrors.admin_full_name}</p>}
              </div>

              <div className="sp-field">
                <label htmlFor="adminEmail">
                  <Mail width={14} height={14} /> Admin Email <span className="sp-req">*</span>
                </label>
                <input
                  id="adminEmail"
                  type="email"
                  value={adminEmail}
                  onChange={e => { setAdminEmail(e.target.value); clearFieldError('admin_email'); }}
                  placeholder="e.g. admin@yourcompany.com"
                  className={fieldErrors.admin_email ? 'sp-input-error' : ''}
                />
                {fieldErrors.admin_email && <p className="sp-field-error">{fieldErrors.admin_email}</p>}
              </div>

              <div className="sp-field">
                <label htmlFor="adminPhone">
                  <Phone width={14} height={14} /> Admin Phone <span className="sp-optional">(optional)</span>
                </label>
                <PhoneInput
                  id="adminPhone"
                  value={adminPhone}
                  onChange={setAdminPhone}
                  phoneCode={adminPhoneCode}
                  onPhoneCodeChange={setAdminPhoneCode}
                  placeholder="50 123 4567"
                />
              </div>

              <div className="sp-field">
                <label htmlFor="password">
                  <Lock width={14} height={14} /> Password <span className="sp-req">*</span>
                </label>
                <div className="sp-pw-wrap">
                  <input
                    id="password"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={e => { setPassword(e.target.value); clearFieldError('password'); clearFieldError('confirm_password'); }}
                    placeholder="Create a strong password"
                    className={fieldErrors.password ? 'sp-input-error' : ''}
                  />
                  <button type="button" className="sp-pw-eye" onClick={() => setShowPw(p => !p)}>
                    {showPw ? <EyeClosed width={16} height={16} /> : <Eye width={16} height={16} />}
                  </button>
                </div>
                {fieldErrors.password && <p className="sp-field-error">{fieldErrors.password}</p>}
              </div>

              <div className="sp-field">
                <label htmlFor="confirmPassword">
                  <Lock width={14} height={14} /> Confirm Password <span className="sp-req">*</span>
                </label>
                <div className="sp-pw-wrap">
                  <input
                    id="confirmPassword"
                    type={showCpw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={e => { setConfirmPassword(e.target.value); clearFieldError('confirm_password'); }}
                    placeholder="Repeat your password"
                    className={fieldErrors.confirm_password ? 'sp-input-error' : ''}
                  />
                  <button type="button" className="sp-pw-eye" onClick={() => setShowCpw(p => !p)}>
                    {showCpw ? <EyeClosed width={16} height={16} /> : <Eye width={16} height={16} />}
                  </button>
                </div>
                {fieldErrors.confirm_password && <p className="sp-field-error">{fieldErrors.confirm_password}</p>}
              </div>

              <button type="submit" className="sp-btn-primary" disabled={loading}>
                {loading ? <span className="sp-spinner" /> : null}
                {loading ? 'Creating account...' : 'Start Free Trial'}
              </button>

              <p className="sp-terms">
                By signing up, you agree to our{' '}
                <a href="https://traseallo.com/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>{' '}
                and{' '}
                <a href="https://traseallo.com/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
              </p>
            </form>
          )}
        </div>
      </div>

      <div className="sp-right" aria-hidden="true">
        <div className="sp-right-content">
          <h2>Deliver without limits</h2>
          <p>Join hundreds of businesses using Traseallo to manage deliveries, track drivers, and delight customers.</p>
          <div className="sp-features">
            <div className="sp-feature-item">
              <div className="sp-feature-icon">&#128666;</div>
              <div>
                <strong>Real-time tracking</strong>
                <span>Live driver & delivery tracking</span>
              </div>
            </div>
            <div className="sp-feature-item">
              <div className="sp-feature-icon">&#128241;</div>
              <div>
                <strong>Driver App</strong>
                <span>Free iOS & Android app</span>
              </div>
            </div>
            <div className="sp-feature-item">
              <div className="sp-feature-icon">&#128200;</div>
              <div>
                <strong>Smart Reports</strong>
                <span>Analytics & performance insights</span>
              </div>
            </div>
            <div className="sp-feature-item">
              <div className="sp-feature-icon">&#9889;</div>
              <div>
                <strong>7-day free trial</strong>
                <span>No credit card required</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
