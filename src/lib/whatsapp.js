/**
 * WhatsApp Share Utility
 * Opens WhatsApp (web or app) with a pre-filled message to the given phone number.
 */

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

/** Build order details message */
export function buildOrderMessage(order, t, baseUrl) {
  const lines = [];

  lines.push(`*${t?.('whatsapp.delivery_scheduled', 'Your Delivery is Scheduled')}*`);
  lines.push('');

  // Greeting with recipient name
  const name = order.recipient_name || '';
  lines.push(`${t?.('whatsapp.hello', 'Hello')} ${name},`);
  lines.push(`${t?.('whatsapp.order_scheduled_msg', 'Your order')} #${order.order_number || '—'} ${t?.('whatsapp.is_scheduled', 'is scheduled for delivery.')}`);
  lines.push('');

  // Address block
  if (order.recipient_address || order.recipient_emirate) {
    lines.push(`*${t?.('whatsapp.address', 'Address')}*`);
    const addressParts = [order.recipient_address, order.recipient_emirate].filter(Boolean);
    if (addressParts.length) lines.push(addressParts.join(', '));
    lines.push('');
  }

  // Financial details
  if (parseFloat(order.cod_amount) > 0)
    lines.push(`${t?.('whatsapp.cod', 'Cash on Delivery')}: AED ${Number(order.cod_amount).toFixed(2)}`);
  if (parseFloat(order.delivery_fee) > 0)
    lines.push(`${t?.('whatsapp.delivery_fee', 'Delivery Fee')}: AED ${Number(order.delivery_fee).toFixed(2)}`);
  lines.push('');

  // Delivery time
  const scheduledDate = order.scheduled_at || order.created_at;
  if (scheduledDate) {
    const d = new Date(scheduledDate);
    const formatted = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
      + ' at ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    lines.push(`*${t?.('whatsapp.delivery_time', 'Delivery Time')}:*`);
    lines.push(formatted);
    lines.push('');
  }

  // Tracking link
  if (order.tracking_token && baseUrl) {
    lines.push(`*${t?.('whatsapp.track_order', 'Track your order in real time')}:*`);
    lines.push(`${baseUrl}/track/${order.tracking_token}`);
    lines.push('');
  }

  lines.push(t?.('whatsapp.thank_you', 'Thank you'));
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
