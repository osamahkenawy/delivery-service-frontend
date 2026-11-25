/**
 * TrialBanner.jsx — one-line plan strip at the top of every staff page
 * (Figma "Traseallo Admin Dashboard — Redesign": 42px, dismissible while the
 * trial is still running). Shows for a trial in its last 7 days or ended,
 * a past-due subscription, and a scheduled cancellation.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TriangleAlert, ArrowRight, X } from 'lucide-react';
import usePlanUsage from '../../hooks/usePlanUsage';
import UpgradeModal from './UpgradeModal';
import './TrialBanner.css';

/* Layout remounts on every route change, so a component-state dismiss came back on
   each page. Remember it for the browser session instead — keyed by the days-left
   count, so the reminder returns once the countdown moves to the next day. */
const DISMISS_KEY = 'trial_banner_dismissed';
const readDismissed = () => { try { return sessionStorage.getItem(DISMISS_KEY); } catch { return null; } };

function Strip({ tone, title, message, action, onAction, onDismiss, dismissLabel }) {
  const { t } = useTranslation();
  const sep = t('shell.trial.sep', '. ');
  return (
    <div className={`trial-banner tb tb--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <TriangleAlert className="tb-icon" size={17} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
      <p className="tb-text">
        <strong>{title}</strong>
        {message && <span className="tb-message">{sep}{message}</span>}
      </p>
      <button type="button" className="tb-action" onClick={onAction}>
        {action}
        <ArrowRight className="tb-arrow" size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
      </button>
      {onDismiss && (
        <button type="button" className="tb-close" onClick={onDismiss} title={dismissLabel} aria-label={dismissLabel}>
          <X size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export default function TrialBanner() {
  const { t } = useTranslation();
  const { isTrial, trialDaysRemaining, trialExpired, isPastDue, subscriptionStatus, cancelAtPeriodEnd, cancelAt } = usePlanUsage();
  const [dismissedFor, setDismissedFor] = useState(readDismissed);
  const [upgradeReason, setUpgradeReason] = useState(undefined); // undefined = closed
  const dismissed = dismissedFor !== null && dismissedFor === String(trialDaysRemaining);
  const dismiss = () => {
    const value = String(trialDaysRemaining);
    setDismissedFor(value);
    try { sessionStorage.setItem(DISMISS_KEY, value); } catch { /* storage blocked — hides until next page */ }
  };
  const openPlans = (reason = null) => () => setUpgradeReason(reason);
  const modal = upgradeReason !== undefined && (
    <UpgradeModal onClose={() => setUpgradeReason(undefined)} reason={upgradeReason} />
  );

  // Scheduled cancellation (cancel_at_period_end OR cancel_at set)
  if ((cancelAtPeriodEnd || cancelAt) && subscriptionStatus === 'active') {
    const cancelDate = cancelAt
      ? new Date(cancelAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
      : t('subscription.end_of_billing_period');
    return (
      <>
        <Strip tone="warning" title={t('subscription.cancellation_scheduled')}
          message={t('subscription.cancel_on_date', { date: cancelDate })}
          action={t('subscription.reactivate')} onAction={openPlans('cancel_scheduled')} />
        {modal}
      </>
    );
  }

  if (isPastDue) {
    return (
      <>
        <Strip tone="danger" title={t('subscription.payment_past_due')}
          message={t('subscription.update_billing_warning')}
          action={t('subscription.update_billing')} onAction={openPlans('past_due')} />
        {modal}
      </>
    );
  }

  // Trials: from 7 days left, and once ended
  if (!isTrial || trialDaysRemaining === null) return null;
  if (trialDaysRemaining > 7 && !trialExpired) return null;
  const isExpired = trialExpired || trialDaysRemaining <= 0;
  if (dismissed && !isExpired) return null;

  return (
    <>
      {isExpired ? (
        <Strip tone="danger" title={t('subscription.trial_expired')}
          message={t('subscription.subscribe_to_continue')}
          action={t('subscription.subscribe_now')} onAction={openPlans('trial_expired')} />
      ) : (
        <Strip tone="warning"
          title={t('shell.trial.days_left', '{{count}} days left in your trial', { count: trialDaysRemaining })}
          message={t('shell.trial.keep', 'Upgrade to keep your order history, drivers and reports.')}
          action={t('shell.trial.view_plans', 'View plans')} onAction={openPlans(null)}
          onDismiss={dismiss} dismissLabel={t('subscription.dismiss_for_session', 'Hide for this session')} />
      )}
      {modal}
    </>
  );
}
