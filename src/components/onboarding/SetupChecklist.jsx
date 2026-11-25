/**
 * SetupChecklist — "start here" guide for a fresh account.
 *
 * Six steps in the order the platform needs them:
 *   company phone → zone → pricing → driver → merchant → first order
 * Each step's done/not-done state comes from GET /api/dashboard/setup-status
 * (see useSetupStatus). The card hides itself once every step is done, and an
 * admin can hide it earlier — that choice is remembered per tenant.
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Phone, MapPin, DollarCircle, DeliveryTruck, User, Package,
  Check, ArrowRight, Xmark, Rocket
} from 'iconoir-react';
import './SetupChecklist.css';

const DISMISS_PREFIX = 'setup_checklist_dismissed:';

export const SETUP_STEPS = [
  {
    key: 'phone', countKey: 'company_phone', to: '/settings?tab=general', Icon: Phone,
    titleKey: 'onboarding.steps.phone.title', titleDefault: 'Add your company phone',
    descKey: 'onboarding.steps.phone.desc', descDefault: 'Customers can call it from the tracking page, and it fills in on your orders.',
    ctaKey: 'onboarding.steps.phone.cta', ctaDefault: 'Add phone',
  },
  {
    key: 'zone', countKey: 'zones', to: '/zones', Icon: MapPin,
    titleKey: 'onboarding.steps.zone.title', titleDefault: 'Create a delivery zone',
    descKey: 'onboarding.steps.zone.desc', descDefault: 'Mark out where you deliver so orders can be routed and priced.',
    ctaKey: 'onboarding.steps.zone.cta', ctaDefault: 'Create zone',
  },
  {
    key: 'pricing', countKey: 'pricing_rules', to: '/pricing', Icon: DollarCircle,
    titleKey: 'onboarding.steps.pricing.title', titleDefault: 'Set your pricing',
    descKey: 'onboarding.steps.pricing.desc', descDefault: 'Add a pricing rule so delivery fees are calculated automatically.',
    ctaKey: 'onboarding.steps.pricing.cta', ctaDefault: 'Set pricing',
  },
  {
    key: 'driver', countKey: 'drivers', to: '/drivers', Icon: DeliveryTruck,
    titleKey: 'onboarding.steps.driver.title', titleDefault: 'Add a driver',
    descKey: 'onboarding.steps.driver.desc', descDefault: 'Drivers get app credentials to receive and complete deliveries.',
    ctaKey: 'onboarding.steps.driver.cta', ctaDefault: 'Add driver',
  },
  {
    key: 'merchant', countKey: 'merchants', to: '/clients', Icon: User,
    titleKey: 'onboarding.steps.merchant.title', titleDefault: 'Add a merchant',
    descKey: 'onboarding.steps.merchant.desc', descDefault: 'Merchants are the businesses you deliver for.',
    ctaKey: 'onboarding.steps.merchant.cta', ctaDefault: 'Add merchant',
  },
  {
    key: 'order', countKey: 'orders', to: '/orders?new=1', Icon: Package,
    titleKey: 'onboarding.steps.order.title', titleDefault: 'Create your first order',
    descKey: 'onboarding.steps.order.desc', descDefault: 'Put it all together and dispatch your first delivery.',
    ctaKey: 'onboarding.steps.order.cta', ctaDefault: 'Create order',
  },
];

const storageKey = (tenantKey) => `${DISMISS_PREFIX}${tenantKey || 'default'}`;

export function isChecklistDismissed(tenantKey) {
  try { return localStorage.getItem(storageKey(tenantKey)) === '1'; } catch { return false; }
}

export function setChecklistDismissed(tenantKey, dismissed) {
  try {
    if (dismissed) localStorage.setItem(storageKey(tenantKey), '1');
    else localStorage.removeItem(storageKey(tenantKey));
  } catch { /* storage blocked — the choice just won't persist */ }
}

/** The steps that apply: a merchant company ships its own orders, so "Add a merchant" is left out */
export function setupStepsFor(businessType) {
  return businessType === 'merchant' ? SETUP_STEPS.filter(s => s.key !== 'merchant') : SETUP_STEPS;
}

/** The business type chosen on the live map's first-run popup, remembered in this browser per company */
export function cachedBusinessType(tenantKey) {
  try { return localStorage.getItem(`traseallo.businessType:${tenantKey || 'default'}`); } catch { return null; }
}

/** True when every setup step that applies has at least one record. */
export function isSetupComplete(status, businessType = null) {
  return !!status && setupStepsFor(businessType).every(s => (status[s.countKey] || 0) > 0);
}

export default function SetupChecklist({ status, onDismiss }) {
  const { t } = useTranslation();
  if (!status || isSetupComplete(status)) return null;

  const steps = SETUP_STEPS.map(s => ({ ...s, done: (status[s.countKey] || 0) > 0 }));
  const doneCount = steps.filter(s => s.done).length;
  const nextKey = steps.find(s => !s.done)?.key;
  const pct = Math.round((doneCount / steps.length) * 100);
  const hideLabel = t('onboarding.hide', 'Hide setup guide');

  return (
    <section className="setup-checklist" aria-labelledby="setup-checklist-title">
      <div className="setup-checklist-head">
        <span className="setup-checklist-badge" aria-hidden="true"><Rocket width={20} height={20} /></span>
        <div className="setup-checklist-heading">
          <h2 id="setup-checklist-title">{t('onboarding.title', 'Get your delivery operation running')}</h2>
          <p>{t('onboarding.subtitle', 'Finish these steps to take your first delivery end to end.')}</p>
        </div>
        <button
          type="button"
          className="setup-checklist-close"
          onClick={onDismiss}
          title={hideLabel}
          aria-label={hideLabel}
        >
          <Xmark width={18} height={18} />
        </button>
      </div>

      <div className="setup-checklist-progress">
        <div
          className="setup-checklist-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={doneCount}
          aria-label={t('onboarding.progress_label', 'Setup progress')}
        >
          <div className="setup-checklist-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="setup-checklist-count">
          {t('onboarding.progress', '{{done}} of {{total}} done', { done: doneCount, total: steps.length })}
        </span>
      </div>

      <ol className="setup-checklist-steps">
        {steps.map((s, i) => {
          const isNext = s.key === nextKey;
          return (
            <li key={s.key} className={`setup-step ${s.done ? 'done' : ''} ${isNext ? 'next' : ''}`}>
              <span className="setup-step-marker" aria-hidden="true">
                {s.done ? <Check width={16} height={16} strokeWidth={2.5} /> : i + 1}
              </span>
              <div className="setup-step-body">
                <strong>
                  {t(s.titleKey, s.titleDefault)}
                  <span className="setup-sr-only">
                    {' — '}{s.done ? t('onboarding.status_done', 'Done') : t('onboarding.status_todo', 'Not done yet')}
                  </span>
                </strong>
                <span className="setup-step-desc">{t(s.descKey, s.descDefault)}</span>
              </div>
              {s.done ? (
                <span className="setup-step-done-label">{t('onboarding.status_done', 'Done')}</span>
              ) : (
                <Link to={s.to} className={`setup-step-cta ${isNext ? 'primary' : ''}`}>
                  {t(s.ctaKey, s.ctaDefault)}
                  <ArrowRight width={14} height={14} className="setup-flip-rtl" aria-hidden="true" />
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
