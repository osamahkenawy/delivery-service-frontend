/**
 * PhoneInput — Reusable phone input with country code dropdown
 * Used by SignupPage, Drivers, and anywhere a phone field with country code is needed.
 */
import { useState, useEffect, useRef } from 'react';
import './PhoneInput.css';

export const PHONE_CODES = [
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

export default function PhoneInput({
  value, onChange, phoneCode, onPhoneCodeChange,
  placeholder, id, searchPlaceholder, className = '', required = false,
}) {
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
    <div className={`phone-input-wrap ${className}`} ref={ref}>
      <button type="button" className="phone-code-btn" onClick={() => setOpen(o => !o)}>
        <span className="phone-flag">{selected.flag}</span>
        <span className="phone-code-text">{selected.code}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      {open && (
        <div className="phone-dropdown">
          <input
            type="text"
            className="phone-search"
            placeholder={searchPlaceholder || "Search country..."}
            value={search}
            onChange={e => setSearch(e.target.value)}
            autoFocus
          />
          <div className="phone-list">
            {filtered.map(c => (
              <button
                key={c.code}
                type="button"
                className={`phone-option${c.code === phoneCode ? ' active' : ''}`}
                onClick={() => { onPhoneCodeChange(c.code); setOpen(false); setSearch(''); }}
              >
                <span className="phone-flag">{c.flag}</span>
                <span className="phone-option-name">{c.name}</span>
                <span className="phone-option-code">{c.code}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <input
        id={id}
        type="tel"
        className="phone-number-input"
        value={value}
        onChange={e => onChange(e.target.value.replace(/[^0-9]/g, ''))}
        placeholder={placeholder || 'Phone number'}
        required={required}
      />
    </div>
  );
}
