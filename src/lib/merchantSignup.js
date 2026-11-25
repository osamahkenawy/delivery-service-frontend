/**
 * merchantSignup.js: what the Add merchant sheet (Figma M6), the OK and Decline dialogs and the merchant's profile share
 * (release 1.8e, docs/release-1.8e-2026-11/CONTRACT.md "Dashboard shared modules"): the seven kinds of business, Paid by,
 * the pickup times in words, the sign up and portal links, wa.me links and the texts sent to a merchant.
 *
 * The OK and decline texts are written in the merchant's sign up language (i18n.getFixedT), else the dashboard's; the
 * portal invite on WhatsApp in the dashboard's (R16). Names sit in an isolate so a name in another script keeps its own
 * direction, phones and times in a left to right one (A3). Links stay bare: WhatsApp can take an isolate mark next to a
 * link as part of it, and a link reads left to right by itself.
 */
import i18n from '../i18n';

export const BUSINESS_KINDS = ['online_shop', 'shop', 'restaurant', 'pharmacy', 'marketplace', 'documents', 'individual'];
export const PAYOUT_METHODS = ['bank_transfer', 'cash', 'other'];

const LANGS = ['en', 'ar', 'ur', 'hi', 'fr', 'es', 'pt', 'tr', 'ja', 'zh', 'tl', 'sw'];
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const ltr = (s) => `${String.fromCharCode(0x2066)}${s ?? ''}${String.fromCharCode(0x2069)}`;
const baseLang = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
const dashboardLang = () => {
  const l = baseLang(i18n.resolvedLanguage || i18n.language);
  return LANGS.includes(l) ? l : 'en';
};
// The merchant's sign up language when it is one of the 12, else the dashboard's
const textsIn = (lang) => i18n.getFixedT(LANGS.includes(baseLang(lang)) ? baseLang(lang) : dashboardLang());
// t() from useTranslation has no fixed language: the dashboard's is the one it writes in
const langOf = (t) => baseLang(t?.lng) || dashboardLang();
const listSep = (lang) => (['ar', 'ur'].includes(lang) ? '، ' : ['ja', 'zh'].includes(lang) ? '、' : ', ');
const SUNDAY = Date.UTC(2026, 10, 8, 12); // Sunday 8 Nov 2026
const dayShort = (d, lang) => {
  try { return new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(new Date(SUNDAY + d * 86400000)); }
  catch { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]; }
};

/** 'Online shop' for online_shop (the M6 chips); '' when there is none */
export function kindLabel(t, kind) {
  const labels = {
    online_shop: t('addMerchant.kind_online_shop', 'Online shop'),
    shop: t('addMerchant.kind_shop', 'Shop'),
    restaurant: t('addMerchant.kind_restaurant', 'Restaurant'),
    pharmacy: t('addMerchant.kind_pharmacy', 'Pharmacy'),
    marketplace: t('addMerchant.kind_marketplace', 'Marketplace seller'),
    documents: t('addMerchant.kind_documents', 'Business documents'),
    individual: t('addMerchant.kind_individual', 'Individual'),
  };
  return labels[kind] || '';
}

/** 'Bank transfer' for bank_transfer (the payout keys Merchant payouts uses); '' when there is none */
export function payoutLabel(t, method) {
  const labels = {
    bank_transfer: t('cod.merchants.method_bank_transfer', 'Bank transfer'),
    cash: t('cod.merchants.method_cash', 'Cash'),
    other: t('cod.merchants.method_other', 'Other'),
  };
  return labels[method] || '';
}

/** A stored plan (object or JSON text) as { days, weekdays, from, to }, or null when it isn't one */
const readPlan = (plan) => {
  let p = plan;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return null; } }
  if (!p || typeof p !== 'object' || !['every_day', 'some_days', 'on_request'].includes(p.days)) return null;
  const weekdays = Array.isArray(p.weekdays) ? [...new Set(p.weekdays.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b) : [];
  return { days: p.days, weekdays, from: typeof p.from === 'string' ? p.from : '', to: typeof p.to === 'string' ? p.to : '' };
};

/** 'Every day · Between 15:00 and 17:00', 'Sun, Tue, Thu · Between 15:00 and 17:00' or 'When they ask'; '' for no plan */
export function pickupPlanText(t, plan) {
  const p = readPlan(plan);
  if (!p) return '';
  if (p.days === 'on_request') return t('addMerchant.plan_on_request', 'When they ask');
  const lang = langOf(t);
  const days = p.days === 'every_day' ? t('addMerchant.plan_every_day', 'Every day')
    : p.weekdays.length ? p.weekdays.map(d => dayShort(d, lang)).join(listSep(lang))
      : t('addMerchant.plan_some_days', 'Some days');
  if (!p.from || !p.to) return days;
  return `${days} · ${t('addMerchant.plan_window', { from: ltr(p.from), to: ltr(p.to), defaultValue: 'Between {{from}} and {{to}}' })}`;
}

const origin = () => (typeof window !== 'undefined' ? window.location.origin : '');
/** The company's sign up link for merchants */
export const signupLink = (slug) => `${origin()}/merchant/register?tenant=${encodeURIComponent(slug || '')}`;
/** The merchant portal's sign in page for the company */
export const portalLoginLink = (slug) => `${origin()}/merchant/login${slug ? `?tenant=${encodeURIComponent(slug)}` : ''}`;

/** A wa.me link for an <a target="_blank"> the click itself opens (a window.open after an await is blocked) */
export function waLink(phone, text) {
  const raw = String(phone || '').trim();
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** The OK email (the server sends it, escaped, under the company's brand) and the WhatsApp from the done state */
export function okMessage({ lang, name, company, link }) {
  const t = textsIn(lang);
  const n = iso(name), c = iso(company);
  return {
    subject: t('signupOk.msg_ok_subject', { company, defaultValue: 'You’re in with {{company}}' }),
    text: t('signupOk.msg_ok_text', { name: n, company: c, defaultValue: 'Hello {{name}}, {{company}} checked your sign up and your account is ready. Sign in and send your first order.' }),
    button: t('signupOk.msg_ok_button', 'Open your portal'),
    whatsapp: t('signupOk.msg_ok_whatsapp', { name: n, company: c, link, defaultValue: 'Hello {{name}}, {{company}} checked your sign up and your account is ready. Sign in and send your first order: {{link}}' }),
  };
}

/** The decline email (never the team's reason) and the same words for WhatsApp; the phone line only with a phone */
export function declineMessage({ lang, name, company, phone }) {
  const t = textsIn(lang);
  const lines = [t('signupOk.msg_decline_text', { name: iso(name), company: iso(company), defaultValue: 'Hello {{name}}, thanks for signing up with {{company}}. We can’t open a merchant account for you right now.' })];
  if (phone) lines.push(t('signupOk.msg_decline_call', { phone: ltr(phone), defaultValue: 'Questions? Call us on {{phone}}.' }));
  const text = lines.join(' ');
  return { subject: t('signupOk.msg_decline_subject', { company, defaultValue: 'Your sign up with {{company}}' }), text, whatsapp: text };
}

/** The portal invite on WhatsApp, with the 7 day set password link (the dashboard's language) */
export function inviteWhatsApp({ name, company, link }) {
  return i18n.t('addMerchant.msg_invite_whatsapp', {
    name: iso(name), company: iso(company), link,
    defaultValue: 'Hello {{name}}, {{company}} set up your merchant account. Set your password with this link, it works for 7 days: {{link}} Then sign in with your email or mobile.',
  });
}
