/* ══════════════════════════════════════════════════════════════
 * ClientWaiting.jsx: the portal while a sign up waits for the company's OK
 * (release 1.8e, R25 and D153). MerchantRoute (App.jsx) shows it on every
 * portal page but Addresses and Settings. ClientLayout reads the profile's
 * signup block and hands it down through WaitingContext, and opens the full
 * portal once the company OKs them. Styles: the cw-* rules in ClientLayout.css
 * (the layout always wraps this page) and, for the hero steps, ClientAuth.css.
 * ══════════════════════════════════════════════════════════════ */
import { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Clock, MapPin, User, Phone, Whatsapp, Check } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import { getPhoneCodeForCountry } from '../../components/PhoneInput';
import { formatServerDate } from '../../lib/dates';
import { ltr, iso } from '../../lib/merchantPause';
import './ClientPages.css';

/** The pages a waiting merchant still opens to get ready (the server lets the same through, R7) */
export const OPEN_WHILE_WAITING = ['/merchant/addresses', '/merchant/settings'];
export const openWhileWaiting = (pathname) => OPEN_WHILE_WAITING.some(p => pathname === p || pathname.startsWith(`${p}/`));

/** From ClientLayout: { loaded, signup: { approval, company, phone, signed_up_at } | null, merchant: { company_name, full_name } | null } */
export const WaitingContext = createContext(null);

/** wa.me takes the number with its country code, digits only; a local 0… number takes the company's own dial code */
function waNumber(phone, country) {
  const s = String(phone || '').trim();
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) return digits;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `${getPhoneCodeForCountry(country).replace(/\D/g, '')}${digits.replace(/^0+/, '')}`;
  return digits;
}

/**
 * The three steps of a sign up (R25): on the sign up page's hero and on this page. `done` steps are ticked; with
 * `current` the next one is marked as the step they are on.
 */
export function SignupSteps({ company, done = 0, current = false, className = '' }) {
  const { t } = useTranslation();
  const who = company ? iso(company) : t('merchantPause.portal_your_courier', 'Your delivery company');
  // Each word written out, so the strings check finds it
  const steps = [
    t('portalSignup.step_signup', 'Sign up'),
    t('portalSignup.step_ok', '{{company}} gives you the OK', { company: who }),
    t('portalSignup.step_orders', 'Send your first orders'),
  ];
  return (
    <ol className={`cw-steps${className ? ` ${className}` : ''}`}>
      {steps.map((label, i) => {
        const isDone = i < done;
        const isNow = current && i === done;
        return (
          <li key={i} className={`cw-step${isDone ? ' cw-done' : ''}${isNow ? ' cw-now' : ''}`} aria-current={isNow ? 'step' : undefined}>
            <span className="cw-step-dot" aria-hidden="true">{isDone ? <Check width={16} height={16} strokeWidth={2.4} /> : i + 1}</span>
            <span className="cw-step-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function ClientWaiting() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const waiting = useContext(WaitingContext);
  if (!waiting?.loaded) return <div className="cp-loading"><span className="cp-spinner" /></div>;

  const info = waiting.signup || {};
  const name = info.company || tenant?.name || '';
  // The company's name inside a sentence and at its start ("your delivery company" when we don't have it)
  const company = name ? iso(name) : t('portalSignup.your_company', 'your delivery company');
  const companyStart = name ? iso(name) : t('merchantPause.portal_your_courier', 'Your delivery company');
  const day = formatServerDate(info.signed_up_at, { day: 'numeric', month: 'long', year: 'numeric' }, i18n.resolvedLanguage || i18n.language);
  const text = [
    day && t('portalSignup.waiting_since', 'You signed up on {{date}}.', { date: iso(day) }),
    t('portalSignup.waiting_text', '{{company}} checks every new merchant before the first order. You can send orders once they OK you.', { company: companyStart }),
  ].filter(Boolean).join(' ');

  // Call and WhatsApp only when the company has a phone; the WhatsApp opens on the merchant's phone, ready to send
  const phone = String(info.phone || '').trim();
  const business = waiting.merchant?.company_name || waiting.merchant?.full_name || user?.company_name || user?.full_name || '';
  const waText = t('portalSignup.wa_text', 'Hello {{company}}, I signed up as {{name}} to send my orders with you. Please check my details when you can.', { company: name, name: business });

  return (
    <div className="cp-page cw-page">
      <section className="cw-card" aria-labelledby="cw-title">
        <span className="cw-icon" aria-hidden="true"><Clock width={30} height={30} strokeWidth={1.8} /></span>
        <h1 className="cw-title" id="cw-title">{t('portalSignup.waiting_title', 'Waiting for {{company}}’s OK', { company })}</h1>
        <p className="cw-text">{text}</p>

        <SignupSteps company={name} done={1} current />

        <div className="cw-actions">
          <Link to="/merchant/addresses" className="cp-btn cp-btn-primary">
            <MapPin width={16} height={16} aria-hidden="true" />{t('portalSignup.add_addresses', 'Add your pickup addresses')}
          </Link>
          <Link to="/merchant/settings" className="cp-btn cp-btn-outline">
            <User width={16} height={16} aria-hidden="true" />{t('portalSignup.check_details', 'Check your details')}
          </Link>
        </div>

        {phone && (
          <div className="cw-contact">
            <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="cp-btn cp-btn-outline">
              <Phone width={16} height={16} aria-hidden="true" />{t('portalSignup.call', 'Call them on {{phone}}', { phone: ltr(phone) })}
            </a>
            <a href={`https://wa.me/${waNumber(phone, tenant?.country)}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" className="cp-btn cp-btn-outline cw-wa">
              <Whatsapp width={16} height={16} aria-hidden="true" />{t('portalSignup.whatsapp', 'WhatsApp {{company}}', { company })}
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
