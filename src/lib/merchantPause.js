/**
 * The merchant portal's words for "new orders are paused" (release 1.8d-b1, D126 and D129): the banner on every portal
 * page and the refusal when an order or an upload is sent. `info` is the profile's pause or an ORDERS_PAUSED answer:
 * { company, phone, resume_on }. The team's reason is never sent to the merchant.
 */
// Phones in a left to right isolate, names in a first strong isolate, so they read right inside Arabic text
export const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
export const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;

export function pausedMessage(t, info, lang) {
  const company = info?.company ? iso(info.company) : t('merchantPause.portal_your_courier', 'Your delivery company');
  const parts = [t('merchantPause.portal_paused', { company, defaultValue: '{{company}} paused new orders from you. Orders already with them carry on as normal.' })];
  if (info?.resume_on) {
    const [y, m, d] = String(info.resume_on).slice(0, 10).split('-').map(Number);
    const date = new Intl.DateTimeFormat(lang || 'en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
    parts.push(t('merchantPause.portal_until', { date, defaultValue: 'New orders open again on {{date}}.' }));
  }
  if (info?.phone) parts.push(t('merchantPause.portal_call', { phone: ltr(info.phone), defaultValue: 'Call them on {{phone}}.' }));
  return parts.join(' ');
}

// Release 1.8e (R25, D153): a sign up through the company link waits for the company's OK. `info` below is the profile's
// signup block or a MERCHANT_PENDING / MERCHANT_DECLINED answer: { company, phone }. The team's reason never reaches them.

/** The banner on Addresses and Settings while they wait (in the pause banner's place) */
export function waitingMessage(t, info) {
  const company = info?.company ? iso(info.company) : t('portalSignup.your_company', 'your delivery company');
  return t('portalSignup.banner', 'Waiting for {{company}}’s OK. You can’t send orders yet. Add your pickup addresses now so your first pickup is quick.', { company });
}

/** The sign in page's words for a sign up the company declined; the phone sentence only when the company has one */
export function declinedMessage(t, info) {
  const company = info?.company ? iso(info.company) : t('merchantPause.portal_your_courier', 'Your delivery company');
  const parts = [t('portalSignup.declined', '{{company}} didn’t open a merchant account for you.', { company })];
  if (info?.phone) parts.push(t('portalSignup.declined_call', 'Call them on {{phone}} if you have a question.', { phone: ltr(info.phone) }));
  return parts.join(' ');
}
