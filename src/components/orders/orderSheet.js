/**
 * orderSheet.js: what the New order sheet (NewOrderSheet) and its Many orders grid (ManyOrders) share (release 1.3):
 * phone joining, the pickup choices, the sender fields of POST /orders and its refusals in words.
 */
import { PHONE_CODES } from '../PhoneInput';

export const SHEET_TYPES = ['standard', 'express', 'same_day', 'scheduled'];
export const FALLBACK_CATEGORIES = ['parcel', 'document', 'food', 'grocery', 'medicine', 'electronics', 'fragile', 'other'];

/** '+971501234567' → { code: '+971', local: '501234567' } (the longest calling code that fits) */
export function splitIntl(full, fallback) {
  const s = String(full || '').replace(/[^\d+]/g, '');
  if (!s.startsWith('+')) return { code: fallback, local: s.replace(/^0+/, '') };
  const hit = [...PHONE_CODES].filter(c => c.code).sort((a, b) => b.code.length - a.code.length).find(c => s.startsWith(c.code));
  return hit ? { code: hit.code, local: s.slice(hit.code.length) } : { code: fallback, local: s };
}
/** A local number typed after the code chip → international: 050 123 4567 with +971 → +971501234567 */
export const joinIntl = (code, local) => {
  const s = String(local || '').trim();
  if (!s) return '';
  if (s.startsWith('+')) return `+${s.replace(/\D/g, '')}`;
  if (s.startsWith('00')) return `+${s.replace(/\D/g, '').slice(2)}`;
  return `${code || ''}${s.replace(/\D/g, '').replace(/^0+/, '')}`;
};

/** Pickup choices: the company's main address and places, or the merchant's address and saved ones */
export function pickupOptions(clientId, merchantPlaces, companyPlaces, t) {
  if (clientId) {
    const list = [...(merchantPlaces?.saved || []).map(p => ({ key: String(p.id), label: p.label, sub: p.address, lat: p.lat, lng: p.lng, phone: p.contact_phone, is_default: p.is_default }))];
    if (merchantPlaces?.main) list.push({ key: 'main', label: t('orders.sheet.merchant_address', 'Merchant address'), sub: merchantPlaces.main.address, lat: merchantPlaces.main.lat, lng: merchantPlaces.main.lng, phone: merchantPlaces.main.contact_phone });
    return list;
  }
  const main = companyPlaces?.main;
  return [
    { key: '', label: t('orders.sheet.main_office', 'Main office'), sub: main?.address || '', lat: main?.lat, lng: main?.lng },
    ...(companyPlaces?.places || []).map(p => ({ key: String(p.id), label: p.name, sub: p.full_address || p.address || '', lat: p.lat, lng: p.lng })),
  ];
}

/** The sender fields of an order from the chosen pickup (POST /orders) */
export function senderFields(clientId, client, pick) {
  if (clientId) {
    return {
      client_id: Number(clientId),
      sender_name: client?.company_name || client?.full_name || undefined,
      sender_phone: pick?.phone || client?.phone || undefined,
      sender_address: pick?.sub || undefined,
      sender_lat: Number.isFinite(Number(pick?.lat)) && pick?.lat != null ? pick.lat : undefined,
      sender_lng: Number.isFinite(Number(pick?.lng)) && pick?.lng != null ? pick.lng : undefined,
    };
  }
  return pick?.key ? { pickup_warehouse_id: Number(pick.key) } : {};
}

/** A failed POST /orders → the words to show (codes the server sends, else its message) */
export function createError(res, t, cur) {
  if (res?.upgrade_required && ['multi_stop', 'max_stops_per_order'].includes(res.feature)) return t('orders.sheet.plan_stops', 'Several stops in one order come with a higher plan. Upgrade in Settings › Subscription, or make each stop its own order.');
  if (res?.upgrade_required) return t('orders.sheet.plan_limit', 'Your plan’s order limit for this month is reached. Upgrade the plan in Settings › Subscription to add more.');
  if (res?.code === 'COD_LIMIT') return t('orders.validation.cod_over_limit', { value: `${cur} ${Number(res.value).toFixed(2)}`, limit: `${cur} ${Number(res.limit).toFixed(2)}`, defaultValue: 'COD of {{value}} is above your limit of {{limit}} for one stop.' });
  if (res?.code === 'PHONE_INVALID') return res.field === 'recipient_phone_alt'
    ? t('orders.sheet.alt_phone_invalid', 'Check the second phone number: it has too few or too many digits for its country.')
    : t('orders.validation.recipient_phone_check', 'Check the recipient’s phone number: it has too few or too many digits for its country.');
  if (res?.code === 'DISCOUNT_ABOVE_FEE') return t('orders.validation.discount_above_fee', { discount: `${cur} ${Number(res.discount).toFixed(2)}`, fee: `${cur} ${Number(res.fee).toFixed(2)}`, defaultValue: 'The discount ({{discount}}) can’t be more than the delivery fee ({{fee}}).' });
  if (res?.code === 'WEIGHT_LIMIT') return t('orders.validation.weight_over_limit', { value: res.value, limit: res.limit, defaultValue: 'A package of {{value}} kg is above your limit of {{limit}} kg.' });
  if (res?.code === 'PICKUP_PLACE_NOT_FOUND') return t('orders.form.place_not_found', 'Choose one of your pickup places');
  // A sign up through the company link takes no orders until it is OK'd (release 1.8e, D142); the name sits in an isolate
  if (res?.code === 'MERCHANT_NOT_APPROVED') {
    const name = res.name ? `${String.fromCharCode(0x2068)}${res.name}${String.fromCharCode(0x2069)}` : t('addMerchant.this_merchant', 'this merchant');
    return t('addMerchant.order_not_approved', { name, defaultValue: 'OK {{name}} first in Merchants.' });
  }
  return res?.message || t('orders.toast.save_failed', 'Could not save the order');
}
