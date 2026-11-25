/**
 * How an order is paid (orders.payment_method; backend lib/payment-methods.js). Velora, Nov 16 2026: Credit card, Payment
 * link and Bank transfer next to the four before. Only 'cod' means the driver collects cash at the door.
 */
export const PAY_METHODS = ['cod', 'prepaid', 'credit', 'wallet', 'card', 'payment_link', 'bank_transfer'];
/** The choices on New order and Many orders (wallet stays for the API and imports) */
export const SHEET_PAY_METHODS = ['cod', 'prepaid', 'credit', 'card', 'payment_link', 'bank_transfer'];
/** English words, the default text of orders.payment.<m> */
export const PAY_WORDS = { cod: 'Cash on delivery', prepaid: 'Prepaid', credit: 'Credit', wallet: 'Wallet', card: 'Credit card', payment_link: 'Payment link', bank_transfer: 'Bank transfer' };
/** One label, in the reader's language */
export const payLabel = (t, m) => (m ? t(`orders.payment.${m}`, PAY_WORDS[m] || m) : '');
