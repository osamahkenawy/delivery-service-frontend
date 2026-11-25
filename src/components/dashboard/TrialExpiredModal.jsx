/**
 * TrialExpiredModal.jsx — full-screen block when the free trial has ended or the
 * subscription is suspended (Scenario 5). The app underneath can't be used until they subscribe.
 *
 * Layout (owner mockup, 2026-10-19): message and actions on the left, the "Deliver without
 * limits" art on the right (on phones the art becomes a banner on top). Styles: TrialExpiredModal.css (`tx-*`).
 *   - "Upgrade now" (or "Update billing" when suspended) opens the plan picker (UpgradeModal);
 *     its Back button returns here.
 *   - "View pricing plans" opens the public pricing page in the user's language.
 *   - The × signs out: while blocked there is nothing else to go back to.
 */
import { useState, useContext } from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { ShieldCheck, DeliveryTruck, Group, Flash, Rocket, NavArrowRight, NavArrowLeft, Headset, Xmark } from 'iconoir-react';
import { AuthContext } from '../../App';
import usePlanUsage from '../../hooks/usePlanUsage';
import UpgradeModal from './UpgradeModal';
import artUrl from '../../assets/images/trial/trial-ended-art.webp';
import './TrialExpiredModal.css';

const SUPPORT_EMAIL = 'support@traseallo.com';
// Languages the marketing site has (it serves English without a prefix)
const SITE_LOCALES = ['ar', 'es', 'fr', 'hi', 'ja', 'pt', 'sw', 'tr', 'ur', 'zh'];

const BrandPin = () => (
  <svg width="30" height="40" viewBox="0 0 30 40" aria-hidden="true" focusable="false">
    <path d="M15 0C6.7 0 0 6.6 0 14.8 0 25.9 15 40 15 40s15-14.1 15-25.2C30 6.6 23.3 0 15 0z" fill="#EB5238" />
    <circle cx="15" cy="14.5" r="6" fill="#fff" />
  </svg>
);

export default function TrialExpiredModal() {
  const { t, i18n } = useTranslation();
  const { subscriptionStatus, loading } = usePlanUsage();
  const { logout } = useContext(AuthContext);
  const [showUpgrade, setShowUpgrade] = useState(false);

  // Only show when the subscription is truly blocked
  const isBlocked = subscriptionStatus === 'trial_expired' || subscriptionStatus === 'suspended';
  if (loading || !isBlocked) return null;

  const isTrialBlock = subscriptionStatus === 'trial_expired';
  const lang = String(i18n.language || 'en').split('-')[0];
  const isRTL = i18n.dir?.() === 'rtl';
  const pricingUrl = `https://traseallo.com/${SITE_LOCALES.includes(lang) ? `${lang}/` : ''}pricing`;

  // While the plan picker is open, this overlay steps aside; its Back button brings it back
  if (showUpgrade) {
    return (
      <UpgradeModal
        onClose={() => setShowUpgrade(false)}
        reason={isTrialBlock ? 'trial_expired' : 'suspended'}
      />
    );
  }

  const accent = { accent: <span className="tx-accent" /> };
  const perks = [
    { icon: <DeliveryTruck width={22} height={22} />, tone: 'coral', text: t('trialExpired.perk_data', 'All your data is preserved') },
    { icon: <Group width={22} height={22} />, tone: 'navy', text: t('trialExpired.perk_setup', 'No setup needed') },
    { icon: <Flash width={22} height={22} />, tone: 'violet', text: t('trialExpired.perk_continue', 'Continue without interruption') },
  ];

  return (
    <div className="tx-overlay" role="dialog" aria-modal="true" aria-labelledby="tx-title" aria-describedby="tx-lead">
      <div className="tx-card">
        <div className="tx-main">
          <div className="tx-brand"><BrandPin /><span>Traseallo</span></div>

          <h2 id="tx-title" className={`tx-title ${isTrialBlock ? 'tx-title--trial' : 'tx-title--suspended'}`}>
            {isTrialBlock
              ? <Trans t={t} i18nKey="trialExpired.headline_trial" defaults="Your free trial has <accent>ended</accent>" components={accent} />
              : <Trans t={t} i18nKey="trialExpired.headline_suspended" defaults="Your subscription is <accent>suspended</accent>" components={accent} />}
          </h2>
          <p id="tx-lead" className="tx-lead">
            {isTrialBlock
              ? t('trialExpired.lead_trial', 'To keep using Traseallo and continue managing your deliveries, choose a paid plan.')
              : t('trialExpired.desc_suspended', 'Your subscription is suspended because of a billing problem. Update your payment details to restore access.')}
          </p>

          <div className="tx-safe">
            <span className="tx-safe__icon"><ShieldCheck width={24} height={24} /></span>
            <div>
              <strong>{t('trialExpired.data_safe', 'Your data is safe')}</strong>
              <p>{t('trialExpired.data_safe_desc', 'Your orders, customers, drivers and settings are all kept. You get everything back as soon as you subscribe.')}</p>
            </div>
          </div>

          <ul className="tx-perks">
            {perks.map((p) => (
              <li key={p.tone}>
                <span className={`tx-perk__icon is-${p.tone}`} aria-hidden="true">{p.icon}</span>
                <span className="tx-perk__text">{p.text}</span>
              </li>
            ))}
          </ul>

          <button type="button" className="tx-btn tx-btn--primary" onClick={() => setShowUpgrade(true)} autoFocus>
            <Rocket width={22} height={22} aria-hidden="true" />
            <span>{isTrialBlock ? t('trialExpired.upgrade_now', 'Upgrade now') : t('subscription.update_billing', 'Update billing')}</span>
            {isRTL ? <NavArrowLeft width={20} height={20} aria-hidden="true" className="tx-btn__chev" /> : <NavArrowRight width={20} height={20} aria-hidden="true" className="tx-btn__chev" />}
          </button>
          <a className="tx-btn tx-btn--outline" href={pricingUrl} target="_blank" rel="noopener noreferrer">
            {t('trialExpired.view_pricing_plans', 'View pricing plans')}
          </a>

          <p className="tx-help">
            <Headset width={20} height={20} aria-hidden="true" />
            <span>{t('trialExpired.help_team', 'Need help? Contact our team at')}</span>
            <a href={`mailto:${SUPPORT_EMAIL}`}><bdi dir="ltr">{SUPPORT_EMAIL}</bdi></a>
          </p>
        </div>

        <div className="tx-art">
          <img src={artUrl} alt="" />
          <button type="button" className="tx-close" onClick={() => { if (logout) logout(); }}
            aria-label={t('trialExpired.log_out', 'Log out')} title={t('trialExpired.log_out', 'Log out')}>
            <Xmark width={20} height={20} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
