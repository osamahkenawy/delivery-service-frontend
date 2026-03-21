/**
 * TrialBanner.jsx — Module D.5 — Top banner for trial expiry warning
 * Shows when trial is expiring soon or has expired (grace period)
 * Also shows for past_due subscription status
 */
import { useState } from 'react';
import { WarningTriangle, Clock, RocketIcon } from 'iconoir-react';
import usePlanUsage from '../../hooks/usePlanUsage';
import UpgradeModal from './UpgradeModal';
import './PlanBadge.css';

export default function TrialBanner() {
  const { isTrial, trialDaysRemaining, trialExpired, isTrialExpiring, isPastDue, subscriptionStatus, planName, cancelAtPeriodEnd, cancelAt } = usePlanUsage();
  const [dismissed, setDismissed] = useState(false);
  const [showUpgrade, setShowUpgrade] = useState(false);

  // Show for scheduled cancellation (cancel_at_period_end OR cancel_at set)
  if ((cancelAtPeriodEnd || cancelAt) && subscriptionStatus === 'active') {
    const cancelDate = cancelAt
      ? new Date(cancelAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : 'the end of your billing period';
    return (
      <>
        <div className="trial-banner expired">
          <div className="trial-banner-inner">
            <span className="trial-banner-icon-wrap expired-icon">
              <WarningTriangle width={16} height={16} />
            </span>
            <span className="trial-banner-text">
              <strong>Cancellation Scheduled</strong>&nbsp;&mdash;&nbsp;Your subscription will cancel on {cancelDate}. Reactivate to keep access.
            </span>
          </div>
          <div className="trial-banner-actions">
            <button className="trial-banner-btn" onClick={() => setShowUpgrade(true)}>
              Reactivate <span className="btn-arrow">&rarr;</span>
            </button>
          </div>
        </div>
        {showUpgrade && (
          <UpgradeModal onClose={() => setShowUpgrade(false)} triggerReason="Your subscription is scheduled for cancellation." />
        )}
      </>
    );
  }

  // Show for past_due subscription
  if (isPastDue) {
    return (
      <>
        <div className="trial-banner expired">
          <div className="trial-banner-inner">
            <span className="trial-banner-icon-wrap expired-icon">
              <WarningTriangle width={16} height={16} />
            </span>
            <span className="trial-banner-text">
              <strong>Payment Past Due</strong>&nbsp;&mdash;&nbsp;Update your billing information to avoid service interruption.
            </span>
          </div>
          <div className="trial-banner-actions">
            <button className="trial-banner-btn" onClick={() => setShowUpgrade(true)}>
              Update Billing <span className="btn-arrow">&rarr;</span>
            </button>
          </div>
        </div>
        {showUpgrade && (
          <UpgradeModal onClose={() => setShowUpgrade(false)} triggerReason="Payment past due — update your billing." />
        )}
      </>
    );
  }

  // Only show for trial users with expiry info
  if (!isTrial || trialDaysRemaining === null) return null;
  // Don't show if more than 7 days remaining
  if (trialDaysRemaining > 7 && !trialExpired) return null;
  // Allow dismiss only for non-expired trials
  if (dismissed && !trialExpired) return null;

  const isExpired = trialExpired || trialDaysRemaining <= 0;
  const urgency = !isExpired && trialDaysRemaining <= 2 ? 'urgent' : '';

  return (
    <>
      <div className={`trial-banner ${isExpired ? 'expired' : ''} ${urgency}`}>
        <div className="trial-banner-shimmer" />
        <div className="trial-banner-inner">
          {isExpired ? (
            <span className="trial-banner-icon-wrap expired-icon">
              <WarningTriangle width={16} height={16} />
            </span>
          ) : (
            <span className="trial-banner-countdown">
              <span className="countdown-number">{trialDaysRemaining}</span>
              <span className="countdown-label">day{trialDaysRemaining !== 1 ? 's' : ''}</span>
            </span>
          )}
          <span className="trial-banner-text">
            {isExpired
              ? <><strong>Trial Expired</strong>&nbsp;&mdash;&nbsp;Subscribe to a plan to continue using the platform.</>
              : <><strong>Trial ending soon!</strong>&nbsp;&mdash;&nbsp;Upgrade now to keep all your data and features.</>
            }
          </span>
        </div>
        <div className="trial-banner-actions">
          <button className="trial-banner-btn" onClick={() => setShowUpgrade(true)}>
            {isExpired ? 'Subscribe Now' : 'View Plans'} <span className="btn-arrow">&rarr;</span>
          </button>
          {!isExpired && (
            <button className="trial-banner-close" onClick={() => setDismissed(true)} title="Dismiss">
              &times;
            </button>
          )}
        </div>
      </div>

      {showUpgrade && (
        <UpgradeModal
          onClose={() => setShowUpgrade(false)}
          triggerReason={isExpired ? 'Your trial period has ended.' : null}
        />
      )}
    </>
  );
}
