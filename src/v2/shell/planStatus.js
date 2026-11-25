/*
 * Plan and trial state for the sidebar chip and the page banner (SYS-1, SPEC §4.6).
 * Built on the existing usePlanUsage data; wording is calm and honest.
 */
import { Hourglass, Timer, CircleAlert, BadgeCheck } from 'lucide-react';
import { fromServerUtc } from '../lib/time';

/**
 * chip: { tone, Icon, label } for Plan/TrialChip
 *   Neutral (> 24 h) status/transit · Amber (< 24 h) status/attention ·
 *   Ended / Payment due status/failed · Active status/done
 * banner: null, or { tone, title, message, dismissKey } for the page banner slot
 */
export function planStatus(plan, { t, timeZone, formatTime }) {
  const {
    loading, isTrial, trialDaysRemaining, trialExpired, isPastDue, isSuspended, planName, trialEnd,
  } = plan;
  if (loading && !plan.planData) return { chip: null, banner: null };

  if (trialExpired || isSuspended) {
    return {
      chip: { tone: 'failed', Icon: Hourglass, label: t('v2.plan.trial_ended', 'Trial ended') },
      banner: {
        tone: 'danger',
        title: t('v2.plan.banner_ended_title', 'Your trial has ended'),
        message: t('v2.plan.banner_ended_msg', 'Choose a plan to keep using your workspace. Your data is kept.'),
      },
    };
  }
  if (isPastDue) {
    return {
      chip: { tone: 'failed', Icon: CircleAlert, label: t('v2.plan.payment_due', 'Payment due') },
      banner: {
        tone: 'danger',
        title: t('v2.plan.banner_due_title', 'Your payment is due'),
        message: t('v2.plan.banner_due_msg', 'Update your payment method to keep your workspace running.'),
      },
    };
  }
  if (isTrial) {
    const days = Number.isFinite(trialDaysRemaining) ? Math.max(0, trialDaysRemaining) : null;
    const end = fromServerUtc(trialEnd);
    const hoursLeft = end ? (end.getTime() - Date.now()) / 3600e3 : (days ?? 99) * 24;
    const soon = hoursLeft <= 24;
    const label = days === null
      ? t('v2.plan.trial', 'Trial')
      : days === 0
        ? t('v2.plan.trial_today', 'Trial · ends today')
        : days === 1
        ? t('v2.plan.trial_one_day', 'Trial · 1 day left')
        : t('v2.plan.trial_days', 'Trial · {{count}} days left', { count: days });
    const chip = { tone: soon ? 'attention' : 'transit', Icon: soon ? Hourglass : Timer, label };
    if (!soon) return { chip, banner: null };
    const endsToday = end && new Intl.DateTimeFormat('en-CA', { timeZone }).format(end)
      === new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    const at = end ? formatTime(end) : null;
    return {
      chip,
      banner: {
        tone: 'warning',
        title: at
          ? (endsToday
            ? t('v2.plan.banner_today_title', 'Your trial ends today at {{time}}', { time: at })
            : t('v2.plan.banner_tomorrow_title', 'Your trial ends tomorrow at {{time}}', { time: at }))
          : t('v2.plan.banner_soon_title', 'Your trial ends soon'),
        message: t('v2.plan.banner_soon_msg', 'Choose a plan to keep creating orders. Your data is kept.'),
        dismissKey: String(trialEnd || days),
      },
    };
  }
  return {
    chip: { tone: 'done', Icon: BadgeCheck, label: t('v2.plan.active', '{{plan}} plan', { plan: planName || 'Active' }) },
    banner: null,
  };
}
