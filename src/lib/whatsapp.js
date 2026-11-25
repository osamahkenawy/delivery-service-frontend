/**
 * WhatsApp Share Utility
 * Opens WhatsApp (web or app) with a pre-filled message to the given phone number.
 */
import { getDisplayTimeZone, parseServerDate } from './dates.js';

/** Clean phone: strip spaces, dashes, parens; ensure international prefix */
export function cleanPhone(phone) {
  if (!phone) return '';
  let p = String(phone).replace(/[\s\-()]/g, '');
  // If it starts with 0 (local UAE), replace with +971
  if (p.startsWith('00')) p = '+' + p.slice(2);
  else if (p.startsWith('0')) p = '+971' + p.slice(1);
  // If no + prefix, assume it's already international digits
  if (!p.startsWith('+')) p = '+' + p;
  // Remove the + for wa.me URL (it only wants digits)
  return p.replace('+', '');
}

/** Open WhatsApp with a pre-filled message to the given phone */
export function shareViaWhatsApp(phone, message) {
  const cleaned = cleanPhone(phone);
  const encoded = encodeURIComponent(message);
  const url = cleaned
    ? `https://wa.me/${cleaned}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * The order message sent by hand (wa.me) to the customer, or to the sender, from the order panel and the merchant portal.
 * Owner, Nov 14 2026: Arabic and English in one message for now, a clear shape, and the money in three lines: the order
 * amount, the delivery fee and the total to pay. Arabic first, then English (each block reads in its own direction).
 * Money (docs/fee-payer-2026-11): when the customer pays the delivery fee (fee_payer 'receiver', a merchant's or a person's
 * order) the cash holds the goods, the fee and its VAT, so the message shows the three lines. When the merchant pays it,
 * the fee line says it is paid by the store (the customer pays the order amount only); the sender's copy
 * (opts.audience 'sender') shows the fee taken from their cash. The merchant portal's order carries the goods as cod_amount and the total as customer_pays.
 * opts: { audience: 'customer' | 'sender', currency } (showFee: true, the old way to ask for the sender's copy, still works).
 */
const n2 = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
const r2 = (v) => Math.round(v * 100) / 100;
export function orderMessageMoney(order) {
  const customerPays = order.fee_payer === 'receiver';
  const feeNet = Math.max(0, r2(n2(order.delivery_fee) - n2(order.discount)));
  const vatAmt = Math.max(0, r2(n2(order.vat_amount)));
  const fee = r2(feeNet + vatAmt);
  const toPay = order.customer_pays != null ? n2(order.customer_pays) : (order.payment_method || 'cod') === 'cod' ? Math.max(0, n2(order.cod_amount)) : 0;
  const goods = !customerPays ? toPay
    : order.customer_pays != null ? n2(order.cod_amount)
      : order.item_price != null && order.item_price !== '' ? n2(order.item_price) : Math.max(0, r2(toPay - fee));
  return { customerPays, goods: r2(goods), fee: r2(fee), feeNet, vat: vatAmt, vatRate: n2(order.vat_rate), toPay: r2(toPay) };
}

function messageDate(value, lang, tz) {
  if (!value) return '';
  const d = parseServerDate(value);
  if (!d) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, ...(tz ? { timeZone: tz } : {}),
    }).format(d);
  } catch { return d.toISOString().slice(0, 16).replace('T', ' '); }
}

export function buildOrderMessage(order, t, baseUrl, opts = {}) {
  const audience = opts.audience || (opts.showFee === true ? 'sender' : 'customer');
  const cur = order.currency || opts.currency || 'AED';
  const m = orderMessageMoney(order);
  const money = (v) => `${cur} ${v.toFixed(2)}`;
  const tz = getDisplayTimeZone();
  const name = String(order.recipient_name || '').trim();
  const num = order.order_number || '';
  const address = [order.recipient_address, order.recipient_area, order.recipient_emirate].filter(Boolean)
    .filter((x, i, a) => a.findIndex(y => String(y).trim().toLowerCase() === String(x).trim().toLowerCase()) === i).join(', ');
  const when = order.scheduled_at || order.created_at;
  const track = order.tracking_token && baseUrl ? `${baseUrl}/track/${order.tracking_token}` : '';

  const block = (L) => {
    const out = [];
    out.push(`📦 *${L.title}*`);
    out.push(name ? L.hello(name) : L.helloNoName);
    out.push(L.scheduled(num));
    out.push('');
    if (address) out.push(`📍 *${L.address}:* ${address}`);
    if (when) out.push(`🕒 *${order.scheduled_at ? L.time : L.ordered}:* ${messageDate(when, L.lang, tz)}`);
    out.push('');
    if (m.customerPays) {
      // Owner, Nov 14: the COD, the delivery fee and the tax, then the total the customer pays
      if (m.goods > 0) out.push(`💵 ${L.amount}: ${money(m.goods)}`);
      if (m.feeNet > 0) out.push(`🚚 ${L.fee}: ${money(m.feeNet)}`);
      if (m.vat > 0) out.push(`🧾 ${L.vat}${m.vatRate > 0 ? ` (${m.vatRate % 1 ? m.vatRate : m.vatRate.toFixed(0)}%)` : ''}: ${money(m.vat)}`);
      out.push(`✅ *${L.total}: ${money(m.toPay)}*`);
    } else {
      // The merchant pays the fee: the customer sees it as paid by the store, the sender sees it taken from their cash
      if (m.toPay > 0) out.push(`💵 ${L.amount}: ${money(m.toPay)}`);
      if (m.fee > 0) out.push(audience === 'sender' ? `🚚 ${L.feeFromCash}: ${money(m.fee)}` : `🚚 ${L.fee}: ${L.feeByStore}`);
      out.push(m.toPay > 0 ? `✅ *${L.total}: ${money(m.toPay)}*` : `✅ *${L.paid}*`);
    }
    return out;
  };
  const AR = {
    lang: 'ar', title: 'طلبك مجدول للتوصيل', hello: (x) => `مرحبا ${x}،`, helloNoName: 'مرحبا،',
    scheduled: (x) => `طلبك رقم *${x}* مجدول للتوصيل.`, address: 'العنوان', time: 'موعد التوصيل', ordered: 'تاريخ الطلب',
    amount: 'قيمة الطلب (الدفع عند الاستلام)', fee: 'رسوم التوصيل', vat: 'الضريبة', total: 'الإجمالي المطلوب',
    paid: 'الطلب مدفوع، ما عليك شي عند الاستلام', feeFromCash: 'رسوم التوصيل، تنخصم من مبالغك', feeByStore: 'مدفوعة من المتجر',
  };
  const EN = {
    lang: 'en', title: 'Your delivery is scheduled', hello: (x) => `Hello ${x},`, helloNoName: 'Hello,',
    scheduled: (x) => `Your order *${x}* is scheduled for delivery.`, address: 'Address', time: 'Delivery time', ordered: 'Order date',
    amount: 'Order amount (cash on delivery)', fee: 'Delivery fee', vat: 'VAT', total: 'Total to pay',
    paid: 'Paid. Nothing to pay at the door', feeFromCash: 'Delivery fee, taken from your cash', feeByStore: 'paid by the store',
  };
  const lines = [...block(AR), '', '• • •', '', ...block(EN)];
  if (track) { lines.push('', '🔗 *تتبع طلبك | Track your order*', track); }
  lines.push('', 'شكرا لك | Thank you');
  return lines.join('\n');
}

/** Build client credentials / portal info message */
export function buildClientMessage(client, t, portalUrl) {
  const lines = [];
  lines.push(`*${t?.('whatsapp.merchant_portal_access', 'Merchant Portal Access')}*`);
  lines.push('');
  lines.push(`${t?.('whatsapp.name', 'Name')}: ${client.full_name || '—'}`);
  if (client.company_name)
    lines.push(`${t?.('whatsapp.company', 'Company')}: ${client.company_name}`);
  lines.push('');
  lines.push(`${t?.('whatsapp.login_email', 'Login Email')}: ${client.email || '—'}`);
  lines.push(`${t?.('whatsapp.login_phone', 'Login Phone')}: ${client.phone || '—'}`);
  if (portalUrl) {
    lines.push('');
    lines.push(`${t?.('whatsapp.portal_link', 'Portal Link')}:`);
    lines.push(portalUrl);
  }
  lines.push('');
  lines.push(`${t?.('whatsapp.login_hint', 'Use your email or phone to log in. If you forgot your password, use the reset link on the login page.')}`);
  lines.push('');
  lines.push(`— ${t?.('whatsapp.powered_by', 'Powered by Trasealla')}`);
  return lines.join('\n');
}
