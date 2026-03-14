/**
 * TrialBanner.jsx — Module D.5 — Top banner for trial expiry warning
 * Shows when trial is expiring soon or has expired (grace period)
 * Also shows for past_due subscription status
 */
import { useState } from 'react';
import { WarningTriangle, Clock } from 'iconoir-react';
import usePlanUsage from '../../hooks/usePlanUsage';
import UpgradeModal from './UpgradeModal';
import './PlanBadge.css';

export default function TrialBanner() {
  const { isTrial, trialDaysRemaining, trialExpired, isTrialExpiring, isPastDue, subscriptionStatus, planName } = usePlanUsage();
  const [dismissed, setDismissed] = useState(false);
  const [showUpgrade, setShowUpgrade] = useState(false);

  // Show for past_due subscription
  if (isPastDue) {
    return (
      <>
        <div className="trial-banner expired">
          <span className="trial-banner-text">
            <WarningTriangle width={14} height={14} /> Your payment is past due. Please update your billing information to avoid service interruption.
          </span>
          <button className="trial-banner-btn" onClick={() => setShowUpgrade(true)}>
            Update Billing
          </button>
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

  return (
    <>
      <div className={`trial-banner ${isExpired ? 'expired' : ''}`}>
        <span className="trial-banner-text">
          {isExpired
            ? <><WarningTriangle width={14} height={14} /> Your trial has expired. Subscribe to a plan to continue using the platform.</>
            : <><Clock width={14} height={14} /> Your trial expires in {trialDaysRemaining} day{trialDaysRemaining !== 1 ? 's' : ''}. Subscribe now to avoid interruption.</>
          }
        </span>
        <button className="trial-banner-btn" onClick={() => setShowUpgrade(true)}>
          {isExpired ? 'Subscribe Now' : 'View Plans'}
        </button>
        {!isExpired && (
          <button className="trial-banner-close" onClick={() => setDismissed(true)} title="Dismiss">
            &times;
          </button>
        )}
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
