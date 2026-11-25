/**
 * validation.js — Shared client-side rules for the auth / signup forms
 * (dispatch signup + register, merchant register, both reset-password pages).
 *
 * Password policy (the backend enforces the same rules):
 *   • at least 8 characters
 *   • at least one letter (A–Z) and one number
 *   • not one of a short list of very common passwords
 *
 * Phone: 7–15 digits once spaces, "+" and "-" are stripped — pass the full
 * number the way PhoneInput composes it (`${phoneCode}${digits}`). Forms that keep
 * the country code separate also pass the local part, which needs 6+ digits (so
 * "+971" + "1234" isn't accepted just because the code adds digits).
 *
 * The *Error() helpers take react-i18next's `t` (optional — without it they
 * return the English text) and return '' when the value is valid.
 */

export const PASSWORD_MIN_LENGTH = 8;

// Lower-case; compared case-insensitively.
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password12', 'password123', 'password1234', 'passw0rd', 'p@ssw0rd', 'pass1234',
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000',
  'qwerty12', 'qwerty123', 'qwerty1234', 'qwe12345', 'asdf1234', '1q2w3e4r', '1qaz2wsx', 'zaq12wsx',
  'abc12345', 'abcd1234', 'abc123456', 'a1234567', 'aa123456', 'test1234', 'admin123', 'admin1234',
  'welcome1', 'welcome123', 'letmein1', 'iloveyou1', 'changeme1', 'trustno1', 'monkey123', 'dragon123',
  'football1', 'baseball1', 'sunshine1', 'princess1', 'master123',
]);

const PASSWORD_MESSAGES = {
  required:      ['validation.password_required', 'Password is required.'],
  too_short:     ['validation.password_too_short', 'Password must be at least 8 characters.'],
  letter_number: ['validation.password_letter_number', 'Password must include at least one letter and one number.'],
  too_common:    ['validation.password_too_common', 'This password is too common. Please choose a less predictable one.'],
};

const translate = (t, key, fallback) => (t ? t(key, fallback) : fallback);

/** True when `pw` is on the common-password list (case-insensitive). */
export function isCommonPassword(pw = '') {
  return COMMON_PASSWORDS.has(String(pw).toLowerCase());
}

/** Returns '' when `pw` meets the policy, otherwise an error code (see PASSWORD_MESSAGES). */
export function checkPassword(pw = '') {
  if (!pw) return 'required';
  if (pw.length < PASSWORD_MIN_LENGTH) return 'too_short';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'letter_number';
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return 'too_common';
  return '';
}

export function passwordError(pw, t) {
  const code = checkPassword(pw);
  if (!code) return '';
  const [key, fallback] = PASSWORD_MESSAGES[code];
  return translate(t, key, fallback);
}

/** Short description of the policy for placeholders / hints under the field. */
export function passwordHint(t) {
  return translate(t, 'validation.password_hint', 'At least 8 characters, with a letter and a number');
}

/** Digits-only form of a phone number (drops spaces, "+" and "-"). */
export function normalizePhone(value = '') {
  return String(value).replace(/[\s+-]/g, '');
}

export function isValidPhone(value, local) {
  if (local !== undefined && normalizePhone(local).length < 6) return false;
  return /^\d{7,15}$/.test(normalizePhone(value));
}

export function phoneError(value, t, local) {
  return isValidPhone(value, local) ? '' : translate(t, 'validation.phone_length', 'Please enter a valid phone number (7–15 digits).');
}

export function isValidEmail(value = '') {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());
}
