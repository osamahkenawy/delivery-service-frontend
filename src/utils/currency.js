/**
 * Format a numeric value with a currency prefix.
 * @param {number|string} value    — the amount
 * @param {string}        currency — e.g. 'AED', 'SAR', 'USD'  (defaults to 'AED')
 * @returns {string}  e.g. "AED 1,234.00"
 */
export function fmtCurrency(value, currency = 'AED') {
  const n = parseFloat(value || 0);
  if (isNaN(n)) return `${currency} 0.00`;
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Shorter format — no decimals, used for compact display.
 */
export function fmtCurrencyShort(value, currency = 'AED') {
  const n = parseFloat(value || 0);
  if (isNaN(n)) return `${currency} 0`;
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}
