/*
 * money.js: amounts in the company's own currency decimals (Kuwait trial K1, Nov 26 2026).
 *
 * KWD, BHD, OMR, JOD, TND and LYD have 3 decimals (1 KWD = 1000 fils); every other currency keeps the 2 decimals
 * the dashboard has always shown (never fewer). With dp 2 every helper here gives exactly what the old code gave,
 * so AED companies see no change: replace a literal 2 with `currencyDecimals(currency)`, nothing else.
 *
 *   const dp = currencyDecimals(currency);                       // 2 or 3
 *   n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })
 *   <input type="number" step={moneyStep(dp, '0.5')} />            // AED keeps its own step
 *   const v = parseMoneyInput(e.target.value);                     // reads ٠١٢٣٤٥٦٧٨٩ and ٫ too
 */

const dpCache = new Map(); // currency code → 2 | 3

/** 3 for currencies whose ISO minor unit is 3 (KWD, BHD, OMR, JOD, TND, LYD), 2 for everything else */
export function currencyDecimals(currency) {
  const code = String(currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return 2;
  if (dpCache.has(code)) return dpCache.get(code);
  let dp = 2;
  try {
    const max = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
    if (max >= 3) dp = 3;
  } catch { /* unknown code: keep 2 */ }
  dpCache.set(code, dp);
  return dp;
}

/** Math.round(v * 10^dp) / 10^dp: with dp 2 exactly the old Math.round(v * 100) / 100 */
export function roundMoney(value, dp = 2) {
  const f = dp === 3 ? 1000 : 100;
  return Math.round(Number(value) * f) / f;
}

/** A fee rounded to the company's "Round delivery fees to" step (K3, M4): the nearest multiple of `step` (0.25,
    0.5, 1 in AED; 0.050, 0.100, 0.250 in KWD), then roundMoney at dp. No step (empty, 0, off) is roundMoney alone.
    Worked in whole units of the currency (fils, cents), so a half step rounds up: 0.150 on 0.100 is 0.200, 1.375 on
    0.250 is 1.500. Same as backend lib/money.js roundFee.
    roundFee(2.386, 0.25, 3) = 2.5; roundFee(2.386, null, 3) = 2.386 */
export function roundFee(fee, step, dp = 2) {
  const s = Number(step);
  if (!(s > 0)) return roundMoney(fee, dp);
  const f = dp === 3 ? 1000 : 100; // roundMoney's factor
  const su = Math.round(s * f);
  if (!(su > 0)) return roundMoney(fee, dp);
  return roundMoney(Math.round(Math.round(Number(fee) * f) / su) * su / f, dp);
}

/** Number(v).toFixed(dp): for every toFixed(2) on an amount */
export function toMoneyString(value, dp = 2) {
  return Number(value).toFixed(dp === 3 ? 3 : 2);
}

/** "1,234.50" / "1,234.125" with Latin digits, like the rest of the dashboard */
export function formatMoneyNumber(value, dp = 2) {
  const n = Number(value) || 0;
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

/** "KWD 1,234.125" / "AED 1,234.50" */
export function formatMoney(value, currency, dp = currencyDecimals(currency)) {
  return `${currency} ${formatMoneyNumber(value, dp)}`;
}

/** The input step for an amount: 0.001 for a 3 decimal currency, otherwise the step the field already had */
export function moneyStep(dp, stepAt2 = '0.01') {
  return dp === 3 ? '0.001' : stepAt2;
}

/** A tolerance written for 2 decimals (0.004, 0.005, 0.01...), scaled to the currency: unchanged for dp 2 */
export function moneyTolerance(dp, toleranceAt2) {
  return dp === 3 ? toleranceAt2 / 10 : toleranceAt2;
}

/** 0.01 or 0.001 */
export function moneyUnit(dp = 2) {
  return dp === 3 ? 0.001 : 0.01;
}

const ARABIC_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

/** "١٢٫٧٥٠" or "12.750" or "12,750.5" → the same text with Latin digits and a dot (empty stays empty) */
export function normalizeMoneyText(text) {
  return String(text ?? '')
    .replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d])
    .replace(/[٫]/g, '.')
    .replace(/[٬،,\s]/g, '')
    .trim();
}

/** A typed amount as a number; NaN when it is not one (callers keep their own empty handling) */
export function parseMoneyInput(text) {
  const t = normalizeMoneyText(text);
  if (t === '' || !/^-?\d*\.?\d*$/.test(t) || t === '.' || t === '-') return NaN;
  return Number(t);
}
