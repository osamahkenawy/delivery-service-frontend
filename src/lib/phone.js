/**
 * Phone numbers by country, as the API checks them (lib/validation.js phoneProblem): with a
 * country code, the national number's length for the markets the product serves, so a UAE mobile
 * needs its 9 digits ("+971 123" was accepted). A leading 0 after the code is forgiven. Without a
 * code: 7 to 15 digits. Returns null when fine, else { code, digits, min, max }.
 */
const NATIONAL_LENGTH = {
  971: [8, 9], 966: [8, 9], 965: [8, 8], 974: [8, 8], 973: [8, 8], 968: [8, 8], 964: [8, 10],
  962: [8, 9], 961: [7, 8], 20: [9, 10], 27: [9, 9], 44: [9, 10], 91: [10, 10], 92: [9, 10], 1: [10, 10],
};

export function phoneProblem(phone) {
  const raw = String(phone ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!raw.startsWith('+') && !raw.startsWith('00')) {
    return digits.length >= 7 && digits.length <= 15 ? null : { code: '', digits: digits.length, min: 7, max: 15 };
  }
  const intl = raw.startsWith('00') ? digits.slice(2) : digits;
  const code = [3, 2, 1].map(n => intl.slice(0, n)).find(c => NATIONAL_LENGTH[c]);
  if (!code) return intl.length >= 8 && intl.length <= 15 ? null : { code: '', digits: intl.length, min: 8, max: 15 };
  let national = intl.slice(code.length);
  if (national.length > 1 && national.startsWith('0')) national = national.slice(1);
  const [min, max] = NATIONAL_LENGTH[code];
  if (national.length < min || national.length > max) return { code: `+${code}`, digits: national.length, min, max };
  if (code === '971' && national.length === 9 && !national.startsWith('5')) return { code: '+971', digits: 9, min, max, mobile: true };
  return null;
}
