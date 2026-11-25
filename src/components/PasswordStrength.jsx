/**
 * PasswordStrength — strength meter + live checklist for "new password" fields
 * (dispatch signup, merchant register, both reset-password pages).
 *
 * The checklist is the shared policy from src/lib/validation.js (8+ chars, a letter and a
 * number, not a common password), so anything the meter calls Fair or better is accepted by
 * the form and the API. `requireMixedCase` adds the stricter owner-signup rule
 * (upper + lower case), which POST /public/signup also enforces.
 *
 *   <PasswordStrength password={pw} />
 *   <PasswordStrength password={pw} requireMixedCase />
 */
import { useTranslation } from 'react-i18next';
import { Check } from 'iconoir-react';
import { checkPassword, isCommonPassword, PASSWORD_MIN_LENGTH } from '../lib/validation';
import './PasswordStrength.css';

const LEVELS = [
  null,
  { key: 'resetPassword.strength_weak',   fallback: 'Weak',   color: '#dc2626' },
  { key: 'resetPassword.strength_fair',   fallback: 'Fair',   color: '#d97706' },
  { key: 'resetPassword.strength_good',   fallback: 'Good',   color: '#2563eb' },
  { key: 'resetPassword.strength_strong', fallback: 'Strong', color: '#16a34a' },
];

/** 0 = empty, 1 = weak (fails the policy), 2 = fair, 3 = good, 4 = strong. */
export function scorePassword(pw = '', { requireMixedCase = false } = {}) {
  if (!pw) return 0;
  const upper = /[A-Z]/.test(pw);
  const lower = /[a-z]/.test(pw);
  if (checkPassword(pw) || (requireMixedCase && !(upper && lower))) return 1;
  const variety = [upper, lower, /[0-9]/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
  let points = 0;
  if (pw.length >= 12) points++;
  if (variety >= 3) points++;
  if (variety === 4 && pw.length >= 10) points++;
  return Math.min(2 + points, 4);
}

export default function PasswordStrength({ password = '', requireMixedCase = false, className = '' }) {
  const { t } = useTranslation();
  const score = scorePassword(password, { requireMixedCase });
  const level = LEVELS[score];

  const rules = [
    {
      id: 'length',
      met: password.length >= PASSWORD_MIN_LENGTH,
      text: t('passwordStrength.rule_length', 'At least {{count}} characters', { count: PASSWORD_MIN_LENGTH }),
    },
    ...(requireMixedCase
      ? [
          { id: 'case', met: /[A-Z]/.test(password) && /[a-z]/.test(password), text: t('passwordStrength.rule_mixed_case', 'Upper- and lower-case letters') },
          { id: 'number', met: /[0-9]/.test(password), text: t('passwordStrength.rule_number', 'A number') },
        ]
      : [
          { id: 'letter_number', met: /[A-Za-z]/.test(password) && /[0-9]/.test(password), text: t('passwordStrength.rule_letter_number', 'A letter and a number') },
        ]),
    { id: 'common', met: !!password && !isCommonPassword(password), text: t('passwordStrength.rule_not_common', 'Not a common password') },
  ];

  return (
    <div className={`pws${className ? ` ${className}` : ''}`}>
      {level && (
        <div className="pws-meter">
          <div className="pws-bar" aria-hidden="true">
            {[1, 2, 3, 4].map(n => (
              <span key={n} style={n <= score ? { background: level.color } : undefined} />
            ))}
          </div>
          <span className="pws-level" style={{ color: level.color }} aria-live="polite">
            {t('passwordStrength.label', 'Password strength')}: <strong>{t(level.key, level.fallback)}</strong>
          </span>
        </div>
      )}
      <ul className="pws-rules" aria-label={t('passwordStrength.requirements', 'Password requirements')}>
        {rules.map(r => (
          <li key={r.id} className={r.met ? 'met' : ''}>
            <span className="pws-dot" aria-hidden="true">{r.met && <Check width={11} height={11} strokeWidth={2.5} />}</span>
            {r.text}
            {r.met && <span className="pws-sr">{` (${t('passwordStrength.met', 'done')})`}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
