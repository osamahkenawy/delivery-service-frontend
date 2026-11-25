/**
 * The Add merchant sheet (release 1.8e, Figma Merchants M6 222:875; docs/release-1.8e-2026-11/DESIGN.md R17 to R23).
 * On the New order sheet's shell (nos-overlay, nos): 580 wide from the inline end (from the left in Arabic), the whole
 * width under 640 px with the footer always in view; focus stays inside; Esc, X and the backdrop ask before typing is lost.
 *
 * The box: the company's sign up link with Copy link, the sign ups waiting for an OK (each name opens them) and how the
 * team hears of a new one (signups.notice from GET /clients/health; R18: the WhatsApp line only once one is really sent).
 * Then the business (phone on the company's dial code), what they sell, the pickup (address search over the company's
 * countries, the map at the company's pin, days and window), prices and Paid by, and the portal invite. Add saves through
 * POST /clients (OK'd at once, D141); a phone or email someone already has says who it is (409 PHONE_TAKEN or EMAIL_TAKEN,
 * R22). "Same as {merchant}" (admins) copies their prices after the save. The done card says where the invite went and
 * opens the WhatsApp from the click itself (R16, R23). "Add and book the first pickup" opens Dispatch's New order sheet
 * with them (D152), for people whose menu has Dispatch.
 *
 * Also exported for the Edit form and the OK dialog: KindChips, PickupPlanField, PaidByField, and the plan helpers
 * readPickupPlan, pickupPlanBody and pickupPlanError.
 */
import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Xmark, Check, Whatsapp, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import { AuthContext } from '../../context/AuthContext';
import useModalA11y from '../../hooks/useModalA11y';
import { useConfirm } from '../ConfirmDialog';
import PhoneInput, { getPhoneCodeForCountry, loadCountries } from '../PhoneInput';
import ClientSearchSelect from '../ClientSearchSelect';
import AddressSearch, { countryIso } from '../orders/AddressSearch';
import OrderLocationMap from '../orders/OrderLocationMap';
import { joinIntl } from '../orders/orderSheet';
import { weekdayName } from '../payouts/payoutDays';
import { phoneProblem } from '../../lib/phone';
import { isValidEmail } from '../../lib/validation';
import { getCountryCenter, getCountryCode, matchRegion, placeCountry } from '../../lib/regions';
import { addressPartsFromOsm, joinAddress, samePlace } from '../../lib/address';
import { formatServerDate } from '../../lib/dates';
import { BUSINESS_KINDS, kindLabel, PAYOUT_METHODS, payoutLabel, signupLink, waLink, inviteWhatsApp } from '../../lib/merchantSignup';
import '../orders/NewOrderSheet.css';
import './AddMerchantSheet.css';
import '../../styles/sheetHead.css';

const EMPTY_PLAN = { days: '', weekdays: [], from: '', to: '' };
const PLAN_DAYS = ['every_day', 'some_days', 'on_request'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ADMIN_ROLES = ['admin', 'superadmin', 'super_admin'];
// A name in another script keeps its own direction inside the sentence (first strong isolate)
const iso = (s) => `${String.fromCharCode(0x2068)}${s ?? ''}${String.fromCharCode(0x2069)}`;
// Private use characters stand in for React nodes in a translated sentence ("Between {{from}} and {{to}}"), so every
// language keeps its own word order around the inputs and links
const SLOT = (i) => String.fromCharCode(0xe000 + i);
function withSlots(text, nodes) {
  const out = [];
  let buf = '';
  for (const ch of String(text)) {
    const i = ch.charCodeAt(0) - 0xe000;
    if (i >= 0 && i < nodes.length) { if (buf) out.push(buf); buf = ''; out.push(nodes[i]); } else buf += ch;
  }
  if (buf) out.push(buf);
  return out.map((p, k) => <Fragment key={k}>{p}</Fragment>);
}

/** The company's week as day numbers (0 = Sunday), from its country's first day; Sunday first when the browser can't tell */
function weekOrder(cc) {
  let first = 0;
  try {
    const loc = new Intl.Locale(`en-${String(cc || '').toUpperCase()}`);
    const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
    if (cc && info?.firstDay) first = info.firstDay % 7;
  } catch { /* no country or an older browser */ }
  return Array.from({ length: 7 }, (_, i) => (first + i) % 7);
}

/** A stored plan (object or JSON text, GET /clients/:id or the overview) as the field holds it */
export function readPickupPlan(value) {
  let p = value;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = null; } }
  if (!p || typeof p !== 'object' || !PLAN_DAYS.includes(p.days)) return { ...EMPTY_PLAN };
  return {
    days: p.days,
    weekdays: Array.isArray(p.weekdays) ? [...new Set(p.weekdays.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : [],
    from: typeof p.from === 'string' ? p.from.slice(0, 5) : '',
    to: typeof p.to === 'string' ? p.to.slice(0, 5) : '',
  };
}

/** The plan as POST and PUT /clients take it: null when no days are chosen; the window only with both times */
export function pickupPlanBody(plan) {
  if (!plan || !PLAN_DAYS.includes(plan.days)) return null;
  const body = { days: plan.days };
  if (plan.days === 'some_days') body.weekdays = [...new Set(plan.weekdays)].sort((a, b) => a - b);
  if (plan.days !== 'on_request' && plan.from && plan.to) Object.assign(body, { from: plan.from, to: plan.to });
  return body;
}

/** Why the server would refuse the plan (400 BAD_PICKUP_PLAN), in words; '' when it is fine */
export function pickupPlanError(t, plan) {
  if (!plan || !PLAN_DAYS.includes(plan.days) || plan.days === 'on_request') return '';
  if (plan.days === 'some_days' && !plan.weekdays.length) return t('addMerchant.plan_need_day', 'Pick at least one day.');
  if (!plan.from && !plan.to) return '';
  if (!HHMM.test(plan.from || '') || !HHMM.test(plan.to || '')) return t('addMerchant.plan_need_both', 'Add both times, or leave both empty.');
  if (plan.from >= plan.to) return t('addMerchant.plan_bad_order', 'Make the start time earlier than the end time.');
  return '';
}

/** The seven M6 kinds as chips, the chosen one in Brand tone (the sheet, and the OK dialog's "What do they sell?") */
export function KindChips({ id, value, onChange, labelledBy, label, invalid = false }) {
  const { t } = useTranslation();
  return (
    <div id={id} className={`ams-chips${invalid ? ' is-bad' : ''}`} role="group" aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : label}>
      {BUSINESS_KINDS.map(k => (
        <button key={k} type="button" className={`ams-chip${value === k ? ' on' : ''}`} aria-pressed={value === k} onClick={() => onChange(k)}>
          {kindLabel(t, k)}
        </button>
      ))}
    </div>
  );
}

/** Pickup days (Every day, Some days with the weekdays in the company's week, When they ask) and the window. value and
    onChange carry { days, weekdays, from, to } (readPickupPlan); pickupPlanBody gives what the server takes. */
export function PickupPlanField({ value, onChange, idPrefix = 'ams-plan', error = '' }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const plan = value || EMPTY_PLAN;
  const set = (patch) => onChange({ ...plan, ...patch });
  const week = weekOrder(countryIso(tenant?.country) || getCountryCode(tenant?.country));
  const showWindow = plan.days === 'every_day' || plan.days === 'some_days';
  const days = [
    ['every_day', t('addMerchant.plan_every_day', 'Every day')],
    ['some_days', t('addMerchant.plan_some_days', 'Some days')],
    ['on_request', t('addMerchant.plan_on_request', 'When they ask')],
  ];
  const time = (key, label) => (
    <input type="time" className="ams-time" dir="ltr" value={plan[key]} aria-label={label} aria-invalid={!!error || undefined}
      onChange={e => set({ [key]: e.target.value.slice(0, 5) })} />
  );
  return (
    <div id={idPrefix} className={`ams-plan${error ? ' is-bad' : ''}`}>
      <div className="ams-plan-row">
        <div className="ams-chips" role="group" aria-label={t('addMerchant.plan_days', 'Pickup days')}>
          {days.map(([k, label]) => (
            <button key={k} type="button" className={`ams-chip${plan.days === k ? ' on' : ''}`} aria-pressed={plan.days === k}
              onClick={() => set({ days: plan.days === k ? '' : k })}>{label}</button>
          ))}
        </div>
        {showWindow && (
          <div className="ams-window">
            {withSlots(t('addMerchant.plan_window', { from: SLOT(0), to: SLOT(1), defaultValue: 'Between {{from}} and {{to}}' }), [
              time('from', t('addMerchant.plan_from', 'Pickups from')),
              time('to', t('addMerchant.plan_to', 'Pickups until')),
            ])}
          </div>
        )}
      </div>
      {plan.days === 'some_days' && (
        <div className="ams-chips ams-weekdays" role="group" aria-label={t('addMerchant.plan_weekdays', 'Pickup weekdays')}>
          {week.map(d => {
            const on = plan.weekdays.includes(d);
            return (
              <button key={d} type="button" className={`ams-chip${on ? ' on' : ''}`} aria-pressed={on}
                onClick={() => set({ weekdays: on ? plan.weekdays.filter(x => x !== d) : [...plan.weekdays, d] })}>
                {weekdayName(d, lang, 'short')}
              </button>
            );
          })}
        </div>
      )}
      {error && <p className="ams-err" role="alert">{error}</p>}
    </div>
  );
}

/** Paid by: Bank transfer, Cash or Other ("Not set" only while nothing is chosen, for merchants made before) */
export function PaidByField({ id, value = '', onChange, className = 'ams-input ams-select' }) {
  const { t } = useTranslation();
  return (
    <select id={id} className={className} value={value || ''} onChange={e => onChange(e.target.value)}>
      {!value && <option value="">{t('settings.not_set', 'Not set')}</option>}
      {PAYOUT_METHODS.map(m => <option key={m} value={m}>{payoutLabel(t, m)}</option>)}
    </select>
  );
}

/* A search result's text without its country and postcode ('Al Seef Village, Al Seef, Dubai') */
const shortPlace = (display) => {
  const parts = String(display || '').split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length >= 3) parts.pop();
  while (parts.length > 1 && /^\d[\d\s]*$/.test(parts[parts.length - 1])) parts.pop();
  return joinAddress([parts.join(', ')]).slice(0, 255);
};
/* The address line without the area, city and region saved beside it, so the merchant's address reads each place once */
const stripTail = (text, places) => {
  const parts = String(text || '').split(',').map(s => s.trim()).filter(Boolean);
  while (parts.length > 1 && places.some(p => p && samePlace(p, parts[parts.length - 1]))) parts.pop();
  return parts.join(', ').slice(0, 255);
};

const FIELD_IDS = { name: 'ams-name', phone: 'ams-phone', email: 'ams-email', kind: 'ams-kinds', pickup: 'ams-pickup', plan: 'ams-plan', prices: 'ams-prices-from', paidBy: 'ams-paid' };
const FIELD_ORDER = ['name', 'phone', 'email', 'kind', 'pickup', 'plan', 'prices', 'paidBy'];

export default function AddMerchantSheet({ open, focusBox = false, signups = null, onClose, onAdded }) {
  if (!open) return null;
  // Mounted while open: every opening starts from a clean form
  return <Sheet focusBox={focusBox} signups={signups} onClose={onClose} onAdded={onAdded} />;
}

function Sheet({ focusBox, signups, onClose, onAdded }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const navigate = useNavigate();
  const { tenant, user } = useContext(AuthContext) || {};
  const { confirm, confirmDialog } = useConfirm();
  const slug = tenant?.slug || '';
  const link = slug ? signupLink(slug) : '';
  const home = getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng);
  // Copying another merchant's prices is for admins (POST /clients/:id/prices/copy answers 403 to the rest)
  const isAdmin = ADMIN_ROLES.includes(user?.role) || !!user?.permissions?.platform_owner;
  const mods = user?.permitted_modules;
  // Booking the first pickup opens Dispatch: for people whose menu has it (R23)
  const canBook = isAdmin || !Array.isArray(mods) || mods.includes('dispatch') || mods.includes('orders');
  const firstCode = useRef(getPhoneCodeForCountry(tenant?.country));
  const [f, setF] = useState(() => ({
    name: '', contact: '', code: firstCode.current, phone: '', email: '', kind: 'online_shop',
    text: '', area: '', city: '', region: '', lat: '', lng: '', plan: { ...EMPTY_PLAN },
    prices: 'standard', fromId: '', fromName: '', paidBy: 'bank_transfer', invite: true,
  }));
  const [errors, setErrors] = useState({});
  const [taken, setTaken] = useState(null);       // { field: 'phone' | 'email', existing } after a 409
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState('');       // '' | 'add' | 'book'
  const [done, setDone] = useState(null);
  const [copied, setCopied] = useState(false);
  const [zones, setZones] = useState([]);
  const savingRef = useRef(false);
  const pinSeq = useRef(0);
  const copyRef = useRef(null);
  const nameRef = useRef(null);
  const doneRef = useRef(null);
  const bodyRef = useRef(null);

  const set = (patch) => setF(p => ({ ...p, ...patch }));
  const clearErr = (...keys) => setErrors(e => (keys.some(k => e[k]) ? Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))) : e));
  const full = joinIntl(f.code, f.phone);
  const hasPin = f.lat !== '' && f.lng !== '' && Number.isFinite(Number(f.lat)) && Number.isFinite(Number(f.lng));
  const dirty = !done && !!(f.name.trim() || f.contact.trim() || f.phone.trim() || f.email.trim() || f.text.trim() || f.lat !== ''
    || f.plan.days || f.kind !== 'online_shop' || f.prices !== 'standard' || f.paidBy !== 'bank_transfer' || !f.invite);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  // The country list can come in after the sheet opened: the dial code follows the company's country until typed in
  useEffect(() => {
    let live = true;
    loadCountries().then(() => {
      const code = getPhoneCodeForCountry(tenant?.country);
      if (live) setF(p => (p.phone || p.code !== firstCode.current ? p : { ...p, code }));
    });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Zones: the address search also covers the countries the company has zones in, and the map draws them
  useEffect(() => {
    let live = true;
    api.get('/zones').then(r => { if (live && r?.success) setZones(r.data || []); }).catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  useEffect(() => {
    if (!done) return;
    bodyRef.current?.scrollTo?.({ top: 0 });
    requestAnimationFrame(() => doneRef.current?.focus());
  }, [done]);

  // Closing (Esc, X, the backdrop, a name in the box) asks first when something was typed
  const leave = async (then) => {
    if (dirtyRef.current) {
      const ok = await confirm({
        title: t('addMerchant.discard_title', 'Throw away this merchant?'),
        message: t('addMerchant.discard_body', 'What you typed isn’t saved yet.'),
        confirmLabel: t('addMerchant.discard_yes', 'Throw it away'),
        cancelLabel: t('addMerchant.discard_no', 'Keep editing'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    onClose?.();
    then?.();
  };
  const requestClose = () => { if (!savingRef.current) leave(); };
  const sheetRef = useModalA11y(true, requestClose, { closeOnEsc: !saving, initialFocus: focusBox && slug ? copyRef : nameRef });
  // A link that leaves the sheet; with Ctrl, Cmd or Shift it opens a new tab and the sheet stays
  const goTo = (e, path, ask = true) => {
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey)) return;
    e?.preventDefault();
    if (ask) leave(() => navigate(path));
    else { onClose?.(); navigate(path); }
  };

  const focusField = (key) => requestAnimationFrame(() => {
    const box = document.getElementById(FIELD_IDS[key]);
    const el = box && (box.matches('input, select, textarea, button') ? box : box.querySelector('input, select, textarea, button'));
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch { document.getElementById('ams-link')?.select(); } // clipboard blocked: the link is selected to copy by hand
  };

  /* The pin's area, city and region from the map (one lookup per pin; a newer pin overtakes one on its way). The
     address text follows the pin only while it is empty: a searched or typed address stays as it is. */
  const lookUp = async (lat, lng, fillText) => {
    const seq = ++pinSeq.current;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${lat}&lon=${lng}`, { headers: { 'Accept-Language': 'en' } });
      const data = r.ok ? await r.json() : null;
      if (seq !== pinSeq.current || !data || data.error) return;
      const { line1, area, city } = addressPartsFromOsm(data.address, data.display_name);
      const region = matchRegion(placeCountry(data.address)?.name || tenant?.country, data.address?.state || '',
        data.address?.city || data.address?.town || data.address?.county || '') || '';
      setF(p => ({ ...p, area, city, region, text: fillText && !p.text.trim() ? joinAddress([line1, area, city]).slice(0, 255) : p.text }));
    } catch { /* the pin stays; the address can be typed */ }
  };
  const pick = ({ lat, lng, display }) => {
    set({ text: shortPlace(display), lat: String(lat), lng: String(lng), area: '', city: '', region: '' });
    clearErr('pickup');
    lookUp(lat, lng, false);
  };
  const setPin = (lat, lng) => {
    set({ lat: String(lat), lng: String(lng) });
    clearErr('pickup');
    lookUp(lat, lng, true);
  };
  const clearPickup = () => {
    pinSeq.current += 1;
    set({ text: '', lat: '', lng: '', area: '', city: '', region: '' });
    requestAnimationFrame(() => document.querySelector('#ams-pickup input')?.focus());
  };

  const check = (book) => {
    const e = {};
    if (!f.name.trim()) e.name = t('orders.quick_merchant.name_needed', 'Type the business name.');
    if (!f.phone.trim() || phoneProblem(full)) e.phone = t('orders.quick_merchant.phone_needed', 'Check the phone number.');
    if (f.email.trim() && !isValidEmail(f.email)) e.email = t('addMerchant.email_check', 'Check the email address.');
    if (book && !f.text.trim() && !hasPin) e.pickup = t('addMerchant.need_pickup', 'Add the pickup address to book a pickup.');
    const planErr = pickupPlanError(t, f.plan);
    if (planErr) e.plan = planErr;
    if (isAdmin && f.prices === 'copy' && !f.fromId) e.prices = t('addMerchant.prices_need_pick', 'Pick the merchant to copy prices from.');
    return e;
  };

  // A refused save, in words beside the field it is about
  const refused = (r) => {
    const code = r?.code;
    const msg = r?.message || '';
    if (code === 'PHONE_TAKEN' || code === 'EMAIL_TAKEN' || (!code && /already exists/i.test(msg))) {
      const field = code === 'EMAIL_TAKEN' ? 'email' : 'phone';
      setTaken({ field, existing: r?.existing || null });
      focusField(field);
      return;
    }
    const field = { BAD_KIND: 'kind', BAD_PICKUP_PLAN: 'plan', BAD_PAYOUT_METHOD: 'paidBy' }[code]
      || (/phone/i.test(msg) ? 'phone' : /email/i.test(msg) ? 'email' : '');
    if (field) {
      setErrors({ [field]: {
        kind: t('addMerchant.kind_bad', 'Choose what they sell.'),
        plan: t('addMerchant.plan_bad', 'Check the pickup days and times.'),
        paidBy: t('addMerchant.paid_bad', 'Choose how they are paid.'),
        phone: t('orders.quick_merchant.phone_needed', 'Check the phone number.'),
        email: t('addMerchant.email_check', 'Check the email address.'),
      }[field] });
      focusField(field);
      return;
    }
    setFormError(msg || t('addMerchant.err_save', 'Couldn’t add the merchant. Try again.'));
  };

  const save = async (book) => {
    if (savingRef.current) return;
    const e = check(book);
    setErrors(e); setFormError('');
    const bad = FIELD_ORDER.find(k => e[k]);
    if (bad) { focusField(bad); return; }
    savingRef.current = true;
    setSaving(book ? 'book' : 'add'); setTaken(null);
    const name = f.name.trim(), contact = f.contact.trim(), email = f.email.trim();
    // Business name and contact person as QuickMerchant saves them; the server sets the price type from the kind (R19)
    const body = {
      full_name: contact || name, company_name: contact ? name : null, phone: full, email: email || null,
      business_kind: f.kind,
      address_line1: stripTail(f.text, [f.area, f.city, f.region]) || null,
      area: f.area || null, city: f.city || null, emirate: f.region || null,
      latitude: hasPin ? Number(f.lat) : null, longitude: hasPin ? Number(f.lng) : null,
      pickup_plan: pickupPlanBody(f.plan), payout_method: f.paidBy,
      ...(f.invite ? { invite: true, invite_link: true } : { invite: false }),
      // A copy of another merchant's prices is the prices/copy call below, which also records it (client.prices_copy)
    };
    const r = await api.post('/clients', body).catch(() => null);
    if (!r?.success || !r.data?.id) {
      savingRef.current = false; setSaving('');
      refused(r);
      return;
    }
    let copyFailed = false;
    if (isAdmin && f.prices === 'copy' && f.fromId) {
      const c = await api.post(`/clients/${r.data.id}/prices/copy`, { from_id: Number(f.fromId) }).catch(() => null);
      copyFailed = !c?.success;
    }
    savingRef.current = false; setSaving('');
    onAdded?.(r.data);
    const invite = f.invite ? (r.invite || { invited: false }) : null;
    const phone = r.data.phone || full;
    const waHref = invite?.link && phone ? waLink(phone, inviteWhatsApp({ name: contact || name, company: tenant?.name || '', link: invite.link })) : '';
    // Straight to the New order sheet, unless a WhatsApp invite or a price warning should be seen first (R23)
    if (book && !waHref && !copyFailed) { onClose?.(); navigate(`/dispatch?new=1&merchant=${r.data.id}`); return; }
    setDone({ id: r.data.id, name, email, invite, waHref, copyFailed, book });
  };

  const fmtDay = (v) => formatServerDate(v, { day: 'numeric', month: 'short' }, lang);
  const takenText = (tk) => {
    const ex = tk.existing;
    if (!ex) return tk.field === 'email' ? t('addMerchant.taken_email', 'This email already belongs to a merchant.') : t('orders.quick_merchant.phone_taken', 'This phone already belongs to a merchant.');
    const vars = { name: iso(ex.name), date: fmtDay(ex.signed_up_at) };
    if (ex.approval === 'declined') return t('addMerchant.taken_declined', { ...vars, defaultValue: '{{name}} signed up on {{date}} and you declined them.' });
    if (ex.approval === 'pending') {
      return tk.field === 'email'
        ? t('addMerchant.taken_email_pending', { ...vars, defaultValue: '{{name}} signed up with this email on {{date}} and waits for your OK.' })
        : t('addMerchant.taken_phone_pending', { ...vars, defaultValue: '{{name}} signed up with this phone on {{date}} and waits for your OK.' });
    }
    return tk.field === 'email'
      ? t('addMerchant.taken_email_approved', { ...vars, defaultValue: '{{name}} already has this email.' })
      : t('addMerchant.taken_phone_approved', { ...vars, defaultValue: '{{name}} already has this phone.' });
  };
  const takenLine = (field) => (taken?.field === field ? (
    <p className="ams-err" role="alert">
      {takenText(taken)}
      {taken.existing?.id && <a href={`/clients/${taken.existing.id}`} onClick={e => goTo(e, `/clients/${taken.existing.id}`, false)}>{t('common.open', 'Open')}</a>}
    </p>
  ) : null);
  const fieldErr = (key) => (errors[key] ? <p className="ams-err" role="alert">{errors[key]}</p> : null);

  // The box's lines (R18): who waits for an OK (three names, then "and N more"), then how the team hears of the next one
  const count = Number(signups?.count) || 0;
  const names = Array.isArray(signups?.names) ? signups.names.slice(0, 3) : [];
  const more = Math.max(0, count - names.length);
  const sep = ['ar', 'ur'].includes(lang.split('-')[0]) ? '، ' : ['ja', 'zh'].includes(lang.split('-')[0]) ? '、' : ', ';
  const waitingNames = (
    <>
      {names.map((n, i) => (
        <Fragment key={n.id}>
          {i > 0 && sep}
          <a href={`/clients/${n.id}`} onClick={e => goTo(e, `/clients/${n.id}`)}><bdi>{n.name}</bdi></a>
        </Fragment>
      ))}
      {more > 0 && (<>{' '}<a href="/clients?tab=attention" onClick={e => goTo(e, '/clients?tab=attention')}>{t('addMerchant.box_more', { count: more, defaultValue: 'and {{count}} more' })}</a></>)}
    </>
  );
  const waiting = count > 0 && names.length > 0
    ? withSlots(t('addMerchant.box_waiting', { count, names: SLOT(0), defaultValue_one: '1 sign up is waiting for your OK: {{names}}.', defaultValue: '{{count}} sign ups are waiting for your OK: {{names}}.' }), [waitingNames])
    : null;
  const notice = signups?.notice?.whatsapp
    ? t('addMerchant.box_notice_whatsapp', 'You get a WhatsApp when someone signs up.')
    : t('addMerchant.box_notice_email', 'You get an email and a notice here when someone signs up.');

  const doneLine = () => {
    const inv = done.invite;
    const email = <bdi dir="ltr">{done.email}</bdi>;
    if (!inv) return t('addMerchant.done_no_invite', 'No portal invite yet.');
    if (inv.reason === 'email_in_use') return withSlots(t('addMerchant.done_email_in_use', { email: SLOT(0), defaultValue: '{{email}} belongs to another Traseallo account, so no invite went out.' }), [email]);
    if (inv.invited && done.email) return withSlots(t('addMerchant.done_emailed', { email: SLOT(0), defaultValue: 'We emailed the invite to {{email}}.' }), [email]);
    if (inv.link && !done.email) return t('addMerchant.done_whatsapp_only', 'No email: send the invite on WhatsApp.');
    return t('addMerchant.done_no_invite', 'No portal invite yet.');
  };
  const waButton = (primary) => (done?.waHref ? (
    <a className={`ams-btn${primary ? ' primary' : ''}`} href={done.waHref} target="_blank" rel="noopener noreferrer">
      <Whatsapp width={17} height={17} aria-hidden="true" /> {t('addMerchant.done_send_wa', 'Send the invite on WhatsApp')}
    </a>
  ) : null);

  return (
    <div className="nos-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
      <aside ref={sheetRef} className="nos ams" role="dialog" aria-modal="true" aria-labelledby="ams-title" aria-describedby="ams-sub">
        <header className="ams-head sheet-head">
          <div className="ams-head-text">
            <h2 id="ams-title">{t('addMerchant.title', 'Add a merchant')}</h2>
            <p id="ams-sub">{t('addMerchant.subtitle', 'Two minutes. They can finish the rest in their portal.')}</p>
          </div>
          <button type="button" className="ams-x" onClick={requestClose} disabled={!!saving}
            aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={16} height={16} aria-hidden="true" />
          </button>
        </header>

        {done ? (<>
          <div className="nos-body ams-body" ref={bodyRef}>
            <div className="ams-done" role="status">
              <span className="ams-done-icon" aria-hidden="true"><Check width={22} height={22} strokeWidth={2.4} /></span>
              <h3 ref={doneRef} tabIndex={-1}>{t('addMerchant.done_title', { name: iso(done.name), defaultValue: '{{name}} is added.' })}</h3>
              <p>{doneLine()}</p>
              {done.copyFailed && <p className="ams-done-warn">{t('addMerchant.done_copy_failed', 'Added, but their prices weren’t copied. Copy them in their Prices tab.')}</p>}
            </div>
          </div>
          <footer className="ams-foot is-done">
            {done.book ? (<>
              {waButton(false)}
              <button type="button" className="ams-btn primary" onClick={() => { onClose?.(); navigate(`/dispatch?new=1&merchant=${done.id}`); }}>
                {t('addMerchant.done_book', 'Book the first pickup')}
              </button>
            </>) : (<>
              {waButton(true)}
              <button type="button" className="ams-btn" onClick={() => { onClose?.(); navigate(`/clients/${done.id}`); }}>
                {t('addMerchant.done_open', 'Open their profile')}
              </button>
              <button type="button" className={`ams-btn${done.waHref ? '' : ' primary'}`} onClick={() => onClose?.()}>{t('addMerchant.done', 'Done')}</button>
            </>)}
          </footer>
        </>) : (<>
          <div className="nos-body ams-body" ref={bodyRef}>
            {/* Or let them sign up themselves (the only place the link lives, R17) */}
            {slug && (
              <div className="ams-box">
                <div className="ams-box-row">
                  <div className="ams-box-text">
                    <label className="ams-box-title" htmlFor="ams-link">{t('addMerchant.box_title', 'Or let them sign up themselves')}</label>
                    <input id="ams-link" className="ams-link" readOnly dir="ltr" value={link} onFocus={e => e.target.select()} />
                  </div>
                  <button ref={copyRef} type="button" className="ams-btn-sm" onClick={copy}>
                    {copied ? t('clients.signup_link.copied', 'Link copied') : t('clients.signup_link.copy', 'Copy link')}
                  </button>
                  <span className="sr-only" role="status">{copied ? t('clients.signup_link.copied', 'Link copied') : ''}</span>
                </div>
                <p className="ams-box-note">{waiting}{waiting ? ' ' : ''}{notice}</p>
              </div>
            )}

            <section className="ams-sec" aria-labelledby="ams-h-business">
              <h3 id="ams-h-business">{t('addMerchant.sec_business', 'The business')}</h3>
              <div className="ams-row">
                <div className={`ams-field${errors.name ? ' is-bad' : ''}`}>
                  <label className="ams-label" htmlFor="ams-name">{t('orders.quick_merchant.business', 'Business name')}</label>
                  <input id="ams-name" ref={nameRef} className="ams-input" value={f.name} maxLength={150} autoComplete="organization"
                    aria-invalid={!!errors.name || undefined} onChange={e => { set({ name: e.target.value }); clearErr('name'); }} />
                  {fieldErr('name')}
                </div>
                <div className="ams-field">
                  <label className="ams-label" htmlFor="ams-contact">{t('orders.quick_merchant.contact', 'Contact person')}</label>
                  <input id="ams-contact" className="ams-input" value={f.contact} maxLength={150} autoComplete="name"
                    onChange={e => set({ contact: e.target.value })} />
                </div>
              </div>
              <div className="ams-row">
                <div className={`ams-field${errors.phone || taken?.field === 'phone' ? ' is-bad' : ''}`}>
                  <label className="ams-label" htmlFor="ams-phone">{t('addMerchant.f_phone', 'Phone and WhatsApp')}</label>
                  <PhoneInput id="ams-phone" value={f.phone} phoneCode={f.code}
                    onChange={v => { set({ phone: v }); clearErr('phone'); if (taken?.field === 'phone') setTaken(null); }}
                    onPhoneCodeChange={c => { set({ code: c }); clearErr('phone'); if (taken?.field === 'phone') setTaken(null); }} />
                  {fieldErr('phone')}
                  {takenLine('phone')}
                </div>
                <div className={`ams-field${errors.email || taken?.field === 'email' ? ' is-bad' : ''}`}>
                  <label className="ams-label" htmlFor="ams-email">{t('addMerchant.f_email', 'Email')}</label>
                  <input id="ams-email" type="email" className="ams-input" dir="ltr" value={f.email} maxLength={150} autoComplete="email"
                    aria-invalid={!!errors.email || taken?.field === 'email' || undefined}
                    onChange={e => { set({ email: e.target.value }); clearErr('email'); if (taken?.field === 'email') setTaken(null); }} />
                  {fieldErr('email')}
                  {takenLine('email')}
                </div>
              </div>
              <span id="ams-kinds-label" className="sr-only">{t('addMerchant.what_they_sell', 'What they sell')}</span>
              <KindChips id="ams-kinds" value={f.kind} labelledBy="ams-kinds-label" invalid={!!errors.kind}
                onChange={k => { set({ kind: k }); clearErr('kind'); }} />
              {fieldErr('kind')}
            </section>

            <section className="ams-sec" aria-labelledby="ams-h-pickup">
              <h3 id="ams-h-pickup">{t('addMerchant.sec_pickup', 'Pickup')}</h3>
              <div id="ams-pickup" className={`ams-field${errors.pickup ? ' is-bad' : ''}`}>
                <span className="ams-label" id="ams-pickup-label">{t('addMerchant.pickup_address', 'Pickup address')}</span>
                {f.text || hasPin ? (
                  <div className="ams-picked">
                    <input className="ams-picked-input" dir="auto" value={f.text} maxLength={255} aria-labelledby="ams-pickup-label"
                      placeholder={t('orders.quick_merchant.address_ph', 'Building, street')}
                      onChange={e => { set({ text: e.target.value }); clearErr('pickup'); }} />
                    <span className={`ams-pin${hasPin ? '' : ' is-warn'}`}>· {hasPin ? t('addMerchant.pin_set', 'pin set') : t('addMerchant.no_pin', 'no pin')}</span>
                    <button type="button" className="ams-change" onClick={clearPickup}>{t('addMerchant.pickup_change', 'Change')}</button>
                  </div>
                ) : (
                  <div className="ow nos-ow ams-ow">
                    <AddressSearch zones={zones} onSelect={pick} placeholder={t('orders.wizard.search_placeholder', 'Search for a building, street or area')} />
                  </div>
                )}
                {errors.pickup ? fieldErr('pickup')
                  : !hasPin && <p className="ams-hint">{t('orders.sheet.no_pin', 'Search the address or tap the map to drop the pin')}</p>}
              </div>
              <div className="ams-map">
                <OrderLocationMap lat={f.lat} lng={f.lng} zones={zones} height={160} showZoneChip={false} fallbackCenter={home}
                  onPick={setPin} label={t('addMerchant.map_label', 'Map: tap to set the pickup pin')} />
              </div>
              <PickupPlanField idPrefix="ams-plan" value={f.plan} error={errors.plan || ''}
                onChange={plan => { set({ plan }); clearErr('plan'); }} />
            </section>

            <section className="ams-sec" aria-labelledby="ams-h-prices">
              <h3 id="ams-h-prices">{t('addMerchant.sec_prices', 'Prices and payouts')}</h3>
              <div className="ams-row">
                <div className="ams-field">
                  {isAdmin ? (<>
                    <label className="ams-label" htmlFor="ams-prices">{t('addMerchant.f_prices', 'Price list')}</label>
                    <select id="ams-prices" className="ams-input ams-select" value={f.prices}
                      onChange={e => { set({ prices: e.target.value }); clearErr('prices'); }}>
                      <option value="standard">{t('addMerchant.prices_standard', 'Your standard prices')}</option>
                      <option value="copy">{f.fromName ? t('addMerchant.prices_same_as', { name: f.fromName, defaultValue: 'Same as {{name}}' }) : t('addMerchant.prices_same_pick', 'Same as another merchant')}</option>
                    </select>
                  </>) : (<>
                    <span className="ams-label">{t('addMerchant.f_prices', 'Price list')}</span>
                    <div className="ams-input ams-fixed">{t('addMerchant.prices_standard', 'Your standard prices')}</div>
                  </>)}
                </div>
                <div className={`ams-field${errors.paidBy ? ' is-bad' : ''}`}>
                  <label className="ams-label" htmlFor="ams-paid">{t('addMerchant.f_paid_by', 'Paid by')}</label>
                  <PaidByField id="ams-paid" value={f.paidBy} onChange={v => { set({ paidBy: v }); clearErr('paidBy'); }} />
                  {fieldErr('paidBy')}
                </div>
              </div>
              {isAdmin && f.prices === 'copy' && (
                <div className={`ams-field ams-copy-from${errors.prices ? ' is-bad' : ''}`}>
                  <label className="ams-label" htmlFor="ams-prices-from">{t('merchantPrices.copy_pick', 'Merchant to copy from')}</label>
                  <ClientSearchSelect id="ams-prices-from" value={f.fromId}
                    onChange={(id, c) => { set({ fromId: id, fromName: c ? (c.company_name || c.full_name || '') : '' }); clearErr('prices'); }} />
                  {fieldErr('prices')}
                </div>
              )}
              {!isAdmin && <p className="ams-hint">{t('addMerchant.prices_admins', 'Admins can give them their own prices later.')}</p>}
            </section>

            <section className="ams-sec" aria-labelledby="ams-h-portal">
              <h3 id="ams-h-portal">{t('addMerchant.sec_portal', 'Their portal')}</h3>
              <label className="ams-switch-row" htmlFor="ams-invite">
                <span id="ams-invite-label">{t('addMerchant.invite_toggle', 'Send a portal invite on WhatsApp and email')}</span>
                <button id="ams-invite" type="button" role="switch" aria-checked={f.invite} aria-labelledby="ams-invite-label"
                  className={`ams-switch${f.invite ? ' on' : ''}`} onClick={() => set({ invite: !f.invite })}><i /></button>
              </label>
              <p className="ams-hint">{t('addMerchant.invite_hint', 'They add more pickup addresses, send orders and see their invoices and statement.')}</p>
              {f.invite && !f.email.trim() && <p className="ams-hint">{t('addMerchant.invite_no_email', 'No email: the invite goes on WhatsApp only.')}</p>}
            </section>
          </div>

          <footer className="ams-foot">
            {formError && <div className="ams-alert" role="alert"><WarningTriangle width={15} height={15} aria-hidden="true" /> {formError}</div>}
            <p className="ams-foot-note">{t('addMerchant.foot_note', 'Prices follow your areas. Change anything later.')}</p>
            <button type="button" className={`ams-btn${canBook ? '' : ' primary'}`} onClick={() => save(false)} disabled={!!saving}>
              {saving === 'add' ? t('common.saving', 'Saving…') : t('common.add', 'Add')}
            </button>
            {canBook && (
              <button type="button" className="ams-btn primary" onClick={() => save(true)} disabled={!!saving}>
                {saving === 'book' ? t('common.saving', 'Saving…') : t('addMerchant.add_book', 'Add and book the first pickup')}
              </button>
            )}
          </footer>
        </>)}
      </aside>
      {confirmDialog}
    </div>
  );
}
