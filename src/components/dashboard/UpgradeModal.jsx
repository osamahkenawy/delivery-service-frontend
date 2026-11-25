/**
 * UpgradeModal.jsx — choose or change a Traseallo plan (Module D.6)
 *
 * Opened when a tenant hits a limit, when the trial ends, or from "Upgrade" / Settings.
 *   - First-time subscription → Stripe Checkout redirect
 *   - Existing subscription   → proration preview, then an in-place upgrade (3-D Secure aware)
 * Plans, prices, limits and capabilities come from GET /api/public/pricing (the same source as
 * the landing page), so this screen never disagrees with the website.
 *
 * Layout (brand: navy #244066 / coral, Poppins + Cairo; styles in UpgradeModal.css, `up-*`):
 *   header — one message for why it opened, plus this tenant's own usage and a recommendation
 *   billing switch — yearly (the default) or monthly, with real prices
 *   pricing v2 (2026-11-10): the API's prices are the launch offer prices and the regular monthly price is
 *   twice that. A new account's first monthly plan is half price for 3 months (crossed out regular price);
 *   accounts that paid before keep their prices (price_list 'legacy'); yearly is 10 × the offer price
 *   three plan cards whose comparison rows line up across cards (CSS subgrid)
 *   footer — cancel anytime, no VAT, what happens at the limit, how to reach sales
 *
 * Props:
 *   onClose()   — close (for a blocking reason it returns to the blocking screen: shown as "Back")
 *   reason      — why it opened: 'trial_expired' | 'suspended' | 'past_due' | 'cancel_scheduled' |
 *                 'limit_orders' | 'limit_users' | 'feature' | null (opened by the user)
 *   triggerReason — optional free text shown under the title (older callers, feature gates)
 */
import { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { loadStripe } from '@stripe/stripe-js/pure';
import usePlanUsage, { invalidatePlanCache } from '../../hooks/usePlanUsage';
import { api } from '../../lib/api';
import './UpgradeModal.css';

const STRIPE_PK = import.meta.env.VITE_STRIPE_PK;
if (!STRIPE_PK) console.error('[Stripe] VITE_STRIPE_PK not set — payments will not work');
// Only when a payment needs it: Stripe.js sets its fraud cookies as soon as it loads, and the plain
// '@stripe/stripe-js' import loaded it on every page, the signup and public tracking links included.
let stripeLoad = null;
const getStripe = () => (stripeLoad ||= loadStripe(STRIPE_PK));

const API_BASE = import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '') : '';

// Yearly = 10 × the offer price; the server (lib/billing-config.js) is the source of truth
const YEARLY_MONTHS_CHARGED = 10;
// Pricing v2: regular monthly = 2 × the offer price; the offer runs for the first 3 monthly payments
const REGULAR_MULTIPLIER = 2;
const OFFER_MONTHS = 3;
const SALES_EMAIL = 'support@traseallo.com';
const SALES_WHATSAPP = '971503920037';
const SALES_WHATSAPP_LABEL = '+971 50 392 0037';
const BLOCKING = ['trial_expired', 'suspended'];

/** 'professional' is the old slug for Growth; plans and subscriptions may use either */
const normSlug = (slug) => (slug === 'professional' ? 'growth' : slug);

/* What each plan unlocks — used when the pricing API is unreachable, and for fields an older API
   doesn't send yet (values mirror PLAN_FEATURES in backend middleware/plan-gate.js). storeIntegrations: D12, store
   integrations a plan may connect (backend lib/integrations/schema.js storeLimitFor; null = no limit). */
const FALLBACK_CAPABILITIES = {
  starter:    { multiStop: false, maxStopsPerOrder: 1,   photosPerStop: 5,  historyDays: 30,   requiredProof: false, apiAccess: true, onboarding: false, storeIntegrations: 1 },
  growth:     { multiStop: true,  maxStopsPerOrder: 50,  photosPerStop: 10, historyDays: 365,  requiredProof: true,  apiAccess: true, onboarding: false, storeIntegrations: 3 },
  enterprise: { multiStop: true,  maxStopsPerOrder: 200, photosPerStop: 10, historyDays: 1825, requiredProof: true,  apiAccess: true, onboarding: true, storeIntegrations: null },
};

/* ── Hardcoded fallback plans (only used when the API is unreachable) ── */
const FALLBACK_PLANS = [
  { slug: 'starter', name: 'Starter', priceNum: 125, ordersLimit: 1000, usersLimit: 5, recommended: false },
  { slug: 'professional', name: 'Growth', priceNum: 225, ordersLimit: 3000, usersLimit: 20, recommended: true },
  { slug: 'enterprise', name: 'Enterprise', priceNum: 415, ordersLimit: 12000, usersLimit: 100, recommended: false },
].map((p) => ({ ...p, regularNum: p.priceNum * REGULAR_MULTIPLIER, yearlyPrice: p.priceNum * YEARLY_MONTHS_CHARGED, capabilities: FALLBACK_CAPABILITIES[normSlug(p.slug)] }));

/** Map an API plan object to the shape we render */
// Monthly plan prices in the other billing currencies (AED is the plan's own price). Sent by
// /api/public/pricing as local_prices (backend lib/billing-config.js); this copy is the fallback.
const FALLBACK_LOCAL_PRICES = {
  SAR: { starter: 125, professional: 225, enterprise: 415 },
  USD: { starter: 35, professional: 60, enterprise: 115 },
  GBP: { starter: 25, professional: 45, enterprise: 85 },
  EUR: { starter: 30, professional: 55, enterprise: 100 },
};

function apiPlanToLocal(p) {
  const priceNum = Number(p.base) || 0;
  return {
    slug: p.key,
    name: p.name,
    priceNum,
    regularNum: Number(p.regular) || priceNum * REGULAR_MULTIPLIER,
    yearlyPrice: p.yearlyPrice ? Number(p.yearlyPrice) : priceNum * YEARLY_MONTHS_CHARGED,
    recommended: !!p.featured,
    ordersLimit: Number(p.limits?.maxOrdersPerMonth ?? p.baseStops) || 0,
    usersLimit: Number(p.limits?.maxUsers) || 0,
    capabilities: p.capabilities
      ? { ...FALLBACK_CAPABILITIES[normSlug(p.key)], ...p.capabilities }
      : FALLBACK_CAPABILITIES[normSlug(p.key)] || null,
  };
}

/* ── Small icons (one family: 24px stroke) ── */
const Icon = {
  check: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>,
  dash: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><line x1="6" y1="12" x2="18" y2="12" /></svg>,
  close: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>,
  back: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="up-flip"><polyline points="15 18 9 12 15 6" /></svg>,
  lock: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>,
  spark: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /></svg>,
  mail: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2" /><polyline points="22,6 12,13 2,6" /></svg>,
  chat: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.5A8.5 8.5 0 1 1 21 11.5z" /></svg>,
};

export default function UpgradeModal({ onClose, reason = null, triggerReason = null }) {
  const { t, i18n } = useTranslation();
  const { plan: currentPlan, planName, usage, refresh, billingCycle: currentCycle, hasStripe, planData, isTrial } = usePlanUsage();
  const lang = String(i18n.language || 'en').split('-')[0];
  const locale = `${lang}-u-nu-latn`;
  const fmt = (n) => Number(n || 0).toLocaleString(locale);
  // What this tenant is charged in: its subscription's currency, or a first checkout's
  // (GET /plan-usage billing_currency: AED, SAR, USD, GBP or EUR)
  const billingCurrency = String(planData?.billing_currency || 'AED').toUpperCase();
  const money = (n, digits = 0, currency = billingCurrency) => new Intl.NumberFormat(locale, {
    style: 'currency', currency, currencyDisplay: lang === 'ar' ? 'symbol' : 'code',
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(Number(n) || 0);
  const dateText = (d) => new Date(d).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
  // Server messages are English: show them to English users, a translated message to everyone else
  const isEnglish = lang === 'en';
  const apiMsg = (msg, fallback) => (isEnglish && msg) || fallback;
  const planLabel = (slug, fallback) => t(`subscription.plan_names.${normSlug(slug)}`, fallback || slug);
  const blocking = BLOCKING.includes(reason);
  // Pricing v2 (GET /plan-usage): 'legacy' accounts keep the old prices; a new account's first monthly plan
  // gets the launch offer; offerEnds is set while a subscription is on it
  const legacy = planData?.price_list === 'legacy';
  const offerEligible = !legacy && !!planData?.intro_offer?.eligible;
  const offerEnds = !legacy && planData?.intro_offer?.ends_at && new Date(planData.intro_offer.ends_at) > new Date()
    ? planData.intro_offer.ends_at : null;

  const [loadingPlan, setLoadingPlan] = useState(null);
  const [error, setError] = useState('');
  const [showAllPlans, setShowAllPlans] = useState(false);

  /* ── Plans from the same API the landing page uses ── */
  const [apiPlans, setApiPlans] = useState(null);
  const [localPrices, setLocalPrices] = useState(FALLBACK_LOCAL_PRICES);
  const [localRegular, setLocalRegular] = useState(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/public/pricing`, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error('API error');
        const data = await res.json();
        if (!cancelled && data.success && data.plans?.length) {
          setApiPlans(data.plans.map(apiPlanToLocal));
          if (data.local_prices && typeof data.local_prices === 'object') setLocalPrices(data.local_prices);
          if (data.local_regular_prices && typeof data.local_regular_prices === 'object') setLocalRegular(data.local_regular_prices);
        }
      } catch { /* keep the fallback */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const PLANS = useMemo(() => [...(apiPlans || FALLBACK_PLANS)].sort((a, b) => a.priceNum - b.priceNum), [apiPlans]);
  // A plan's prices in the billing currency: offer (the launch offer price), regular (monthly from month 4),
  // monthly (what this account's monthly plan costs: the offer price on the legacy list, else the regular one)
  // and yearly (YEARLY_MONTHS_CHARGED × the offer price). A plan with no price in that currency is charged in
  // AED (as the backend does).
  const priceIn = (p) => {
    const key = normSlug(p.slug) === 'growth' ? 'professional' : p.slug;
    const local = billingCurrency === 'AED' ? null : localPrices[billingCurrency]?.[key];
    const price = local == null
      ? { offer: p.priceNum, regular: p.regularNum, yearly: p.yearlyPrice, currency: 'AED' }
      : { offer: Number(local), regular: Number(localRegular?.[billingCurrency]?.[key]) || Number(local) * REGULAR_MULTIPLIER,
        yearly: Number(local) * YEARLY_MONTHS_CHARGED, currency: billingCurrency };
    return { ...price, monthly: legacy ? price.offer : price.regular };
  };

  // Yearly is the default; a subscriber opens on the cycle they already pay so their plan reads as current
  const [billingCycle, setBillingCycle] = useState('yearly');
  useEffect(() => { if (currentCycle) setBillingCycle(currentCycle); }, [currentCycle]);

  /* ── This tenant's usage → the plan we recommend ── */
  // Plans store "no limit" as a huge number (999999); show it as Unlimited
  const isUnlimited = (n) => !n || Number(n) >= 99999;
  const ordersUsed = Number(usage?.orders_this_month) || 0;
  const usersUsed = Number(usage?.active_users) || 0;
  const ordersLimitNow = Number(usage?.orders_limit) || 0;
  const usersLimitNow = Number(usage?.users_limit) || 0;
  const trialDays = Number(planData?.trial_days) || 3;
  const trialElapsed = Math.min(trialDays, Math.max(1, trialDays - Math.max(0, Number(planData?.trial_days_remaining) || 0)));
  const currentIndex = PLANS.findIndex((p) => normSlug(p.slug) === normSlug(currentPlan));
  const recommendedSlug = useMemo(() => {
    const hasSignal = ordersUsed > 0 || usersUsed > 1;
    if (!hasSignal && reason !== 'limit_orders' && reason !== 'limit_users') {
      return (PLANS.find((p) => p.recommended) || PLANS[1] || PLANS[0])?.slug;
    }
    // A trial's orders are a few days' worth: project them to a month, with 20% headroom
    const monthlyOrders = isTrial ? Math.round((ordersUsed / trialElapsed) * 30) : ordersUsed;
    const needOrders = Math.max(Math.round(monthlyOrders * 1.2), reason === 'limit_orders' ? ordersLimitNow + 1 : 0);
    const needUsers = Math.max(usersUsed, reason === 'limit_users' ? usersLimitNow + 1 : 0);
    const fits = PLANS.filter((p, i) => (!p.ordersLimit || p.ordersLimit >= needOrders)
      && (!p.usersLimit || p.usersLimit >= needUsers)
      && (isTrial || currentIndex < 0 || i >= currentIndex));
    return (fits[0] || PLANS[PLANS.length - 1])?.slug;
  }, [PLANS, ordersUsed, usersUsed, isTrial, trialElapsed, reason, ordersLimitNow, usersLimitNow, currentIndex]);
  const recommendedPlan = PLANS.find((p) => p.slug === recommendedSlug);

  /* ── Proration state ── */
  const [prorationPreview, setProrationPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmingUpgrade, setConfirmingUpgrade] = useState(false);

  /** Fallback: redirect to Stripe Checkout for a first-time subscription */
  const handleFirstTimeCheckout = useCallback(async (planSlug) => {
    try {
      const res = await api.post('/stripe/create-checkout-session', { plan: planSlug, billing_cycle: billingCycle, estimated_deliveries: 0 });
      if (res.url) window.location.href = res.url;
    } catch { /* ignore */ }
  }, [billingCycle]);

  /**
   * Step 1: "Choose plan".
   * - No Stripe subscription yet → Stripe Checkout
   * - Existing subscription → proration preview first
   */
  const handleUpgrade = useCallback(async (planSlug) => {
    setLoadingPlan(planSlug);
    setError('');
    setProrationPreview(null);
    try {
      const res = await api.post('/stripe/create-checkout-session', { plan: planSlug, billing_cycle: billingCycle, estimated_deliveries: 0 });
      if (res.success && res.has_subscription) {
        setPreviewLoading(true);
        setLoadingPlan(null);
        const preview = await api.post('/stripe/preview-upgrade', { plan: planSlug, billing_cycle: billingCycle, estimated_deliveries: 0 });
        if (preview.success && preview.has_subscription) {
          setProrationPreview(preview);
        } else if (preview.success && !preview.has_subscription) {
          setError(t('upgrade.err_recreate', 'Your subscription needs to be set up again. Opening checkout…'));
          setTimeout(() => handleFirstTimeCheckout(planSlug), 1500);
        } else if (preview.offer_yearly_blocked) {
          setError(apiMsg(preview.message, t('upgrade.yearly_wait_note', 'Your launch offer price runs until {{date}}. You can switch to yearly after that.', { date: dateText(preview.offer_ends_at) })));
        } else {
          setError(apiMsg(preview.message, t('upgrade.err_preview', 'Couldn’t calculate the upgrade price. Try again.')));
        }
        setPreviewLoading(false);
        return;
      }
      if (res.success && res.url) {
        window.location.href = res.url;
      } else if (res.success && res.sessionId) {
        const stripe = await getStripe();
        const { error: stripeError } = await stripe.redirectToCheckout({ sessionId: res.sessionId });
        if (stripeError) setError(stripeError.message);
      } else {
        setError(apiMsg(res.message, t('upgrade.err_checkout', 'Couldn’t open checkout. Try again or contact support.')));
      }
    } catch {
      setError(t('upgrade.err_connect', 'Couldn’t reach the payment service. Try again or contact support.'));
    }
    setLoadingPlan(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingCycle, handleFirstTimeCheckout, t, isEnglish]);

  /** Step 2: confirm the proration → upgrade in place (no redirect) */
  const handleConfirmUpgrade = useCallback(async () => {
    if (!prorationPreview) return;
    setConfirmingUpgrade(true);
    setError('');
    const body = {
      plan: prorationPreview.new_plan,
      billing_cycle: prorationPreview.billing_cycle,
      proration_date: prorationPreview.proration_date,
      estimated_deliveries: 0,
    };
    const done = () => {
      invalidatePlanCache();
      refresh();
      setProrationPreview(null);
      setError('');
      alert(t('upgrade.success', 'Your plan is updated.'));
      onClose();
    };
    try {
      const res = await api.post('/stripe/upgrade-subscription', body);
      if (res.success) {
        done();
      } else if (res.requires_action && res.payment_intent_client_secret) {
        // 3-D Secure / SCA authentication required
        try {
          const stripe = await getStripe();
          const { error: confirmError } = await stripe.confirmCardPayment(res.payment_intent_client_secret);
          if (confirmError) {
            setError(confirmError.message || t('upgrade.err_auth', 'Payment authentication failed. Try again.'));
          } else {
            const retry = await api.post('/stripe/upgrade-subscription', body);
            if (retry.success) done();
            else setError(apiMsg(retry.message, t('upgrade.err_after_auth', 'The payment was verified but the upgrade didn’t finish. Try again.')));
          }
        } catch {
          setError(t('upgrade.err_auth', 'Payment authentication failed. Try again.'));
        }
      } else if (res.payment_failed) {
        setError(apiMsg(res.message, t('upgrade.err_payment', 'The payment failed. Update your payment method in Manage billing, then try again.')));
      } else if (res.needs_checkout) {
        setError(t('upgrade.err_needs_checkout', 'This change needs checkout. Opening checkout…'));
        setTimeout(() => handleFirstTimeCheckout(prorationPreview.new_plan), 1500);
      } else {
        setError(apiMsg(res.message, t('upgrade.err_upgrade', 'The upgrade failed. Try again.')));
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || '';
      if (msg.includes('Payment failed') || msg.includes('declined')) {
        setError(apiMsg(msg, t('upgrade.err_payment', 'The payment failed. Update your payment method in Manage billing, then try again.')));
      } else {
        setError(t('upgrade.err_process', 'Couldn’t process the upgrade. Contact support.'));
      }
    }
    setConfirmingUpgrade(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prorationPreview, onClose, refresh, handleFirstTimeCheckout, t, isEnglish]);

  const closeButton = (onClick) => (blocking ? (
    <button type="button" className="up-back" onClick={onClick}>{Icon.back}<span>{t('upgrade.back', 'Back')}</span></button>
  ) : (
    <button type="button" className="up-close" onClick={onClick} aria-label={t('common.close', 'Close')}>{Icon.close}</button>
  ));

  const trustFooter = (
    <div className="up-footer">
      <ul className="up-trust">
        <li>{Icon.check}{t('upgrade.trust_cancel', 'Cancel anytime')}</li>
        <li>{Icon.check}{t('upgrade.trust_no_vat', 'No VAT added')}</li>
        <li>{Icon.check}{t('upgrade.trust_data', 'Your data stays saved')}</li>
        <li className="up-trust__stripe">{Icon.lock}{t('upgrade.secured', 'Payments secured by Stripe')}</li>
      </ul>
    </div>
  );

  // ──────────────────────────────────────────
  // Proration confirmation view
  // ──────────────────────────────────────────
  if (prorationPreview) {
    const p = prorationPreview;
    const cur = p.currency || 'AED';
    const amt = (n) => new Intl.NumberFormat(locale, { style: 'currency', currency: cur, currencyDisplay: lang === 'ar' ? 'symbol' : 'code', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(Number(n) || 0));
    const currentName = planLabel(p.current_plan, p.current_plan_name);
    const newName = planLabel(p.new_plan, p.new_plan_name);
    const isYearly = p.billing_cycle === 'yearly';
    const cycleWord = isYearly ? t('upgrade.cycle_yearly', 'yearly') : t('upgrade.cycle_monthly', 'monthly');
    const nextDate = p.next_cycle?.date ? dateText(p.next_cycle.date) : t('upgrade.next_cycle', 'next billing cycle');
    const back = () => { setProrationPreview(null); setError(''); };
    return (
      <div className="up-overlay" onClick={(e) => e.target === e.currentTarget && back()}>
        <div className="up-modal up-modal--narrow" role="dialog" aria-modal="true" aria-labelledby="up-confirm-title">
          <div className="up-head">
            <div className="up-head__bar">
              <button type="button" className="up-back" onClick={back}>{Icon.back}<span>{t('upgrade.back', 'Back')}</span></button>
            </div>
            <h2 id="up-confirm-title" className="up-title">{p.is_upgrade ? t('upgrade.confirm_upgrade_title', 'Confirm plan upgrade') : t('upgrade.confirm_change_title', 'Confirm plan change')}</h2>
            <p className="up-sub">{currentName} <span aria-hidden="true" className="up-flip-arrow">→</span> <strong>{newName}</strong></p>
          </div>

          <div className="up-body">
            <p className="up-note">
              {p.cycle_change
                ? (isYearly
                  ? t('upgrade.cycle_switch_yearly', 'Your billing switches to yearly today. You pay for the new year now, minus a credit for the unused time on your current plan.')
                  : t('upgrade.cycle_switch_monthly', 'Your billing switches to monthly today. You pay for the new month now, minus a credit for the unused time on your current plan.'))
                : t('upgrade.proration_msg', 'Your plan changes right away. Today you only pay the difference for the rest of this billing period. The full new price starts at your next renewal.')}
            </p>

            <div className="up-bill">
              {p.line_items?.length > 0 && (
                <>
                  <div className="up-bill__label">{t('upgrade.billing_details', 'Billing details')}</div>
                  <ul className="up-bill__items">
                    {p.line_items.map((item, i) => (
                      <li key={i} className={item.discount ? 'is-offer' : (item.proration ? '' : 'is-strong')}>
                        <span>{item.discount ? t('upgrade.offer_line', 'Launch offer, 50% off') : item.description}</span>
                        <bdi dir="ltr" className={item.amount < 0 ? 'is-credit' : ''}>{item.amount < 0 ? '−' : ''}{amt(item.amount)}</bdi>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="up-bill__total">
                <span>{p.cycle_change ? t('upgrade.due_now', 'Due now') : t('upgrade.due_now_prorated', 'Due now (prorated)')}</span>
                <bdi dir="ltr">{amt(p.proration.amount_due_now)}</bdi>
              </div>
              {p.proration.credit < 0 && (
                <div className="up-bill__line is-credit">{t('upgrade.credit_unused', 'Credit for unused {{plan}}', { plan: currentName })}: <bdi dir="ltr">{amt(p.proration.credit)}</bdi></div>
              )}
              {p.proration.charge > 0 && (
                <div className="up-bill__line">
                  {p.cycle_change
                    ? t('upgrade.charge_cycle', 'Charge for {{plan}} ({{cycle}})', { plan: newName, cycle: cycleWord })
                    : t('upgrade.charge_remaining', 'Charge for the rest of the period on {{plan}}', { plan: newName })}: <bdi dir="ltr">{amt(p.proration.charge)}</bdi>
                </div>
              )}
              {p.proration.discount > 0 && (
                <div className="up-bill__line is-credit">{t('upgrade.offer_line', 'Launch offer, 50% off')}: <bdi dir="ltr">−{amt(p.proration.discount)}</bdi></div>
              )}
              <div className="up-bill__next">
                <span>{t('upgrade.next_renewal', 'Next renewal ({{date}})', { date: nextDate })}</span>
                <span><bdi dir="ltr">{amt(p.next_cycle.amount)}</bdi> {isYearly ? t('upgrade.per_year', '/yr') : t('upgrade.per_month', '/mo')}</span>
              </div>
              {p.next_cycle?.on_offer && p.intro_offer?.ends_at && (
                <div className="up-bill__line up-bill__line--offer">
                  {t('upgrade.offer_then', 'Launch offer price until {{date}}, then {{amount}} a month', { date: dateText(p.intro_offer.ends_at), amount: amt(p.next_cycle.regular_amount) })}
                </div>
              )}
            </div>

            {error && <div className="up-error" role="alert">{error}</div>}

            <div className="up-confirm-actions">
              <button type="button" className="up-btn up-btn--ghost" onClick={back}>{t('upgrade.back', 'Back')}</button>
              <button type="button" className="up-btn up-btn--primary" onClick={handleConfirmUpgrade} disabled={confirmingUpgrade}>
                {confirmingUpgrade
                  ? <><span className="up-spinner" aria-hidden="true" />{t('upgrade.processing', 'Processing…')}</>
                  : (p.is_upgrade
                    ? t('upgrade.confirm_pay_upgrade', 'Confirm upgrade and pay {{amount}}', { amount: amt(p.proration.amount_due_now) })
                    : t('upgrade.confirm_pay_change', 'Confirm change and pay {{amount}}', { amount: amt(p.proration.amount_due_now) }))}
              </button>
            </div>
          </div>
          {trustFooter}
        </div>
      </div>
    );
  }

  // ──────────────────────────────────────────
  // Plan selection view
  // ──────────────────────────────────────────
  const nextMonth = new Date();
  nextMonth.setMonth(nextMonth.getMonth() + 1, 1);
  const titles = {
    trial_expired: [t('upgrade.title_trial_ended', 'Your free trial has ended'),
      t('upgrade.sub_trial_ended', 'Everything you set up is saved: drivers, merchants, orders and settings. Choose a plan to pick up where you left off.')],
    suspended: [t('upgrade.title_suspended', 'Reactivate your subscription'),
      t('upgrade.sub_suspended', 'Your data is safe. Choose a plan to restore access.')],
    past_due: [t('upgrade.title_payment_due', 'Your last payment didn’t go through'),
      t('subscription.past_due_reason', 'Update your payment method to keep your plan.')],
    cancel_scheduled: [t('upgrade.title_keep_plan', 'Keep your plan'),
      t('subscription.scheduled_for_cancellation', 'Your subscription is set to cancel at the end of this period.')],
    limit_orders: [t('upgrade.title_limit_orders', 'You’ve reached this month’s order limit'),
      t('upgrade.sub_limit_orders', 'New orders are paused until you upgrade or the limit resets on {{date}}. Nothing is deleted.', { date: dateText(nextMonth) })],
    limit_users: [t('upgrade.title_limit_users', 'You’ve reached your team limit'),
      t('upgrade.sub_limit_users', 'Upgrade to add more users and drivers. Everyone you’ve added stays.')],
    feature: [t('upgrade.title_feature', 'This feature needs a higher plan'), null],
  };
  const voluntarySub = isTrial
    ? (planData?.trial_end
      ? t('upgrade.sub_trial_active', 'Your free trial ends on {{date}}. Choose a plan now and keep everything you set up.', { date: dateText(planData.trial_end) })
      : t('upgrade.sub_trial_active_nodate', 'Choose a plan now and keep everything you set up in your trial.'))
    : t('upgrade.current_on', 'You’re on the {{plan}} plan. Compare the options below.', { plan: planName });
  const [title, subtitle] = titles[reason] || [t('upgrade.title_choose', 'Choose your plan'), voluntarySub];
  const note = triggerReason && (!reason || reason === 'feature') ? triggerReason : null;

  const usageLine = isTrial
    ? t('upgrade.usage_trial', 'During your trial: {{orders}} orders · {{users}} team members', { orders: fmt(ordersUsed), users: fmt(usersUsed) })
    : (isUnlimited(usersLimitNow)
      ? t('upgrade.usage_month_open', 'This month: {{orders}} of {{limit}} orders · {{users}} team members',
        { orders: fmt(ordersUsed), limit: fmt(ordersLimitNow), users: fmt(usersUsed) })
      : t('upgrade.usage_month', 'This month: {{orders}} of {{limit}} orders · {{users}} of {{usersLimit}} team members',
        { orders: fmt(ordersUsed), limit: fmt(ordersLimitNow), users: fmt(usersUsed), usersLimit: fmt(usersLimitNow) }));
  const showUsage = planData && (ordersUsed > 0 || usersUsed > 0);

  const savingPct = Math.round((1 - YEARLY_MONTHS_CHARGED / 12) * 100);
  // While the launch offer runs, yearly waits until it ends (the server refuses it: 50% off a whole year)
  const yearlyLocked = !!offerEnds && hasStripe && billingCycle === 'yearly';
  const historyText = (days) => {
    if (!days) return null;
    if (days >= 365) {
      const years = Math.round(days / 365);
      return years === 1 ? t('upgrade.history_1y', '1 year') : t('upgrade.history_years', '{{years}} years', { years: fmt(years) });
    }
    return t('upgrade.history_days', '{{days}} days', { days: fmt(days) });
  };
  const yes = (on) => (on
    ? <span className="up-yes">{Icon.check}<span className="up-sr">{t('upgrade.included', 'Included')}</span></span>
    : <span className="up-no">{Icon.dash}<span className="up-sr">{t('upgrade.not_included', 'Not included')}</span></span>);
  const ROWS = [
    { key: 'orders', label: t('upgrade.row_orders', 'Orders a month'), value: (p) => <strong>{isUnlimited(p.ordersLimit) ? t('common.unlimited', 'Unlimited') : fmt(p.ordersLimit)}</strong> },
    { key: 'users', label: t('upgrade.row_users', 'Team members (drivers included)'), value: (p) => <strong>{isUnlimited(p.usersLimit) ? t('common.unlimited', 'Unlimited') : fmt(p.usersLimit)}</strong> },
    { key: 'multistop', label: t('upgrade.row_multistop', 'Multi-stop orders'), value: (p) => (p.capabilities?.multiStop
      ? <span className="up-yes">{Icon.check}<span>{t('upgrade.up_to_stops', 'Up to {{stops}} stops', { stops: fmt(p.capabilities.maxStopsPerOrder) })}</span></span>
      : yes(false)) },
    { key: 'photos', label: t('upgrade.row_photos', 'Proof photos per stop'), value: (p) => <strong>{fmt(p.capabilities?.photosPerStop)}</strong> },
    { key: 'proof', label: t('upgrade.row_proof', 'Required photo or signature proof'), value: (p) => yes(p.capabilities?.requiredProof) },
    { key: 'history', label: t('upgrade.row_history', 'Report history'), value: (p) => <strong>{historyText(p.capabilities?.historyDays)}</strong> },
    // Settings › Notifications › Sender name works on every plan
    { key: 'sender', label: t('upgrade.row_sender', 'Email sender name'), value: () => yes(true) },
    { key: 'api', label: t('upgrade.row_api', 'API & integrations'), value: (p) => yes(p.capabilities?.apiAccess) },
    // D12 (release I1): Shopify and WooCommerce stores a plan may connect; Enterprise has no limit
    { key: 'stores', label: t('upgrade.row_stores', 'Store integrations (Shopify, WooCommerce)'), value: (p) => <strong>{p.capabilities?.storeIntegrations == null ? t('common.unlimited', 'Unlimited') : fmt(p.capabilities.storeIntegrations)}</strong> },
    { key: 'onboarding', label: t('upgrade.row_onboarding', 'Onboarding & account manager'), value: (p) => yes(p.capabilities?.onboarding) },
  ].filter((r) => PLANS.every((p) => p.capabilities) || ['orders', 'users'].includes(r.key));

  const renderCard = (p, i) => {
    const slug = normSlug(p.slug);
    const isCurrentPlan = slug === normSlug(currentPlan);
    // A Stripe subscriber can move their own plan between monthly and yearly
    const isCycleSwitch = isCurrentPlan && hasStripe && !!currentCycle && billingCycle !== currentCycle;
    const isCurrent = isCurrentPlan && !isCycleSwitch;
    const isDowngrade = !isTrial && currentIndex >= 0 && i < currentIndex;
    const isRecommended = p.slug === recommendedSlug && !isCurrentPlan;
    const yearly = billingCycle === 'yearly';
    const price = priceIn(p);
    // Monthly on the launch offer: a new account (offerEligible), or a subscriber still in its offer months
    const onOffer = !yearly && !legacy && (offerEligible || !!offerEnds);
    const perMonth = yearly ? price.yearly / 12 : (onOffer ? price.offer : price.monthly);
    const saving = price.monthly * 12 - price.yearly;

    let cta;
    if (yearlyLocked && !isCurrent && !isDowngrade) {
      cta = <div className="up-current-label up-locked">{Icon.lock}{t('upgrade.yearly_after_offer', 'Yearly opens after {{date}}', { date: dateText(offerEnds) })}</div>;
    } else if (isCurrent) {
      cta = <div className="up-current-label">{Icon.check}{t('upgrade.your_current_plan', 'Your current plan')}</div>;
    } else if (isDowngrade) {
      cta = (
        <a className="up-btn up-btn--outline" href={`mailto:${SALES_EMAIL}?subject=${encodeURIComponent(`Plan change to ${p.name}`)}`}>
          {t('upgrade.downgrade', 'Contact support to downgrade')}
        </a>
      );
    } else {
      cta = (
        <button type="button" className={`up-btn ${isRecommended ? 'up-btn--primary' : 'up-btn--outline'}`}
          onClick={() => handleUpgrade(p.slug)} disabled={!!loadingPlan}>
          {loadingPlan === p.slug
            ? <><span className="up-spinner" aria-hidden="true" />{t('upgrade.processing', 'Processing…')}</>
            : (isCycleSwitch
              ? (yearly ? t('upgrade.switch_yearly', 'Switch to yearly') : t('upgrade.switch_monthly', 'Switch to monthly'))
              : t('upgrade.choose_plan', 'Choose {{plan}}', { plan: planLabel(p.slug, p.name) }))}
        </button>
      );
    }

    return (
      <article key={p.slug} className={`up-plan${isRecommended ? ' is-recommended' : ''}${isCurrent ? ' is-current' : ''}${p.slug === recommendedSlug ? ' is-first' : ''}`}
        style={{ gridRow: `span ${4 + ROWS.length}` }} aria-label={planLabel(p.slug, p.name)}>
        <div className="up-plan__tag">
          {isRecommended && <span className="up-tag up-tag--coral">{Icon.spark}{showUsage ? t('upgrade.recommended', 'Recommended for you') : t('upgrade.most_popular', 'Most popular')}</span>}
          {isCurrent && <span className="up-tag up-tag--navy">{t('upgrade.your_plan', 'Your plan')}</span>}
          {isCycleSwitch && <span className="up-tag up-tag--navy">{currentCycle === 'yearly' ? t('upgrade.current_plan_yearly', 'Current plan (yearly)') : t('upgrade.current_plan_monthly', 'Current plan (monthly)')}</span>}
        </div>
        <div className="up-plan__head">
          <h3 className="up-plan__name">{planLabel(p.slug, p.name)}</h3>
          <p className="up-plan__tagline">{t(`upgrade.tagline_${slug}`, { starter: 'For small teams getting started', growth: 'For growing delivery fleets', enterprise: 'For large operations' }[slug] || '')}</p>
        </div>
        <div className="up-plan__price">
          {onOffer && (
            <div className="up-price__was">
              <span className="up-sr">{t('upgrade.regular_price', 'Regular price')}</span>
              <s><bdi>{money(price.regular, 0, price.currency)}</bdi></s>
              <span className="up-offer-chip">{t('upgrade.offer_chip', '50% off')}</span>
            </div>
          )}
          <div className="up-price">
            <bdi className="up-price__amount">{money(perMonth, 0, price.currency)}</bdi>
            <span className="up-price__unit">{t('upgrade.per_month_unit', '/ month')}</span>
          </div>
          {yearly ? (
            legacy ? (
              <p className="up-price__meta">
                <s><bdi>{money(price.monthly, 0, price.currency)}</bdi></s>{' '}
                {t('upgrade.billed_yearly_save', 'Billed {{total}} yearly · save {{saving}}', { total: money(price.yearly, 0, price.currency), saving: money(saving, 0, price.currency) })}
              </p>
            ) : (
              <p className="up-price__meta">{t('upgrade.billed_yearly_offer', 'Billed {{total}} yearly · the offer price all year', { total: money(price.yearly, 0, price.currency) })}</p>
            )
          ) : onOffer ? (
            <p className="up-price__meta up-price__meta--offer">
              {offerEnds
                ? t('upgrade.offer_until', 'Offer price until {{date}}, then {{amount}} a month', { date: dateText(offerEnds), amount: money(price.regular, 0, price.currency) })
                : t('upgrade.offer_first_months', 'For your first {{months}} months, then {{amount}} a month', { months: OFFER_MONTHS, amount: money(price.regular, 0, price.currency) })}
            </p>
          ) : (
            <p className="up-price__meta">{legacy
              ? t('upgrade.billed_monthly', 'Billed monthly · switch to yearly to get 2 months free')
              : t('upgrade.billed_monthly_plain', 'Billed monthly · cancel anytime')}</p>
          )}
        </div>
        <div className="up-plan__cta">
          {cta}
          {slug === 'enterprise' && !isCurrent && (
            <a className="up-sales" href={`https://wa.me/${SALES_WHATSAPP}`} target="_blank" rel="noopener noreferrer">
              {t('upgrade.talk_to_sales', 'Talk to sales')}
            </a>
          )}
        </div>
        {ROWS.map((r) => (
          <div key={r.key} className="up-row">
            <span className="up-row__label">{r.label}</span>
            <span className="up-row__value">{r.value(p)}</span>
          </div>
        ))}
      </article>
    );
  };

  return (
    <div className="up-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="up-modal" role="dialog" aria-modal="true" aria-labelledby="up-title">
        <div className="up-head">
          <div className="up-head__bar">{closeButton(onClose)}</div>
          <h2 id="up-title" className="up-title">{title}</h2>
          {subtitle && <p className="up-sub">{subtitle}</p>}
          {note && <p className="up-sub up-sub--note">{note}</p>}
          {offerEnds && <p className="up-offer-tag"><span className="up-offer-chip">{t('upgrade.offer_chip', '50% off')}</span>{t('upgrade.offer_running', 'Launch offer price until {{date}}', { date: dateText(offerEnds) })}</p>}
          {showUsage && (
            <div className="up-usage">
              <span className="up-usage__line">{usageLine}</span>
              {recommendedPlan && normSlug(recommendedPlan.slug) !== normSlug(currentPlan) && (
                <span className="up-usage__fit">{Icon.spark}{t('upgrade.fits_you', '{{plan}} fits how you work.', { plan: planLabel(recommendedPlan.slug, recommendedPlan.name) })}</span>
              )}
            </div>
          )}
        </div>

        <div className="up-body">
          <div className="up-cycle" role="radiogroup" aria-label={t('upgrade.billing_cycle', 'Billing cycle')}>
            {['yearly', 'monthly'].map((cycle) => (
              <button key={cycle} type="button" role="radio" aria-checked={billingCycle === cycle}
                className={`up-cycle__opt${billingCycle === cycle ? ' is-on' : ''}`} onClick={() => setBillingCycle(cycle)}>
                {cycle === 'yearly' ? t('upgrade.yearly', 'Yearly') : t('upgrade.monthly', 'Monthly')}
                {cycle === 'yearly' && <span className="up-cycle__badge">{legacy ? t('upgrade.yearly_free', '2 months free') : t('upgrade.yearly_offer_badge', 'Offer price all year')}</span>}
                {cycle === 'monthly' && offerEligible && <span className="up-cycle__badge up-cycle__badge--coral">{t('upgrade.monthly_offer_badge', 'Half price for 3 months')}</span>}
              </button>
            ))}
          </div>
          {legacy && <span className="up-sr">{t('upgrade.yearly_saving', 'Yearly saves about {{pct}}%', { pct: savingPct })}</span>}
          {yearlyLocked && (
            <p className="up-offer-note" role="note">{t('upgrade.yearly_wait_note', 'Your launch offer price runs until {{date}}. You can switch to yearly after that.', { date: dateText(offerEnds) })}</p>
          )}

          {error && <div className="up-error" role="alert">{error}</div>}
          {previewLoading && <div className="up-loading"><span className="up-spinner up-spinner--dark" aria-hidden="true" />{t('upgrade.calculating', 'Calculating the price…')}</div>}

          <div className={`up-plans${showAllPlans ? ' show-all' : ''}`} style={{ '--up-rows': 4 + ROWS.length }}>
            {/* Price order everywhere; on phones the recommended card moves first (.is-first) and the rest wait behind "Compare all plans" */}
            {PLANS.map((p, i) => renderCard(p, i))}
          </div>
          {PLANS.length > 1 && (
            <button type="button" className="up-more" onClick={() => setShowAllPlans((v) => !v)} aria-expanded={showAllPlans}>
              {showAllPlans ? t('upgrade.show_fewer', 'Show fewer plans') : t('upgrade.compare_all', 'Compare all plans')}
            </button>
          )}

          <p className="up-policy">{t('upgrade.limit_policy', 'At your monthly order limit, new orders pause until you upgrade or the month resets. Nothing is deleted.')}</p>
          <p className="up-help">
            <span>{t('upgrade.questions', 'Questions about plans?')}</span>
            <a href={`mailto:${SALES_EMAIL}`}>{Icon.mail}<bdi dir="ltr">{SALES_EMAIL}</bdi></a>
            <a href={`https://wa.me/${SALES_WHATSAPP}`} target="_blank" rel="noopener noreferrer">{Icon.chat}<bdi dir="ltr">{SALES_WHATSAPP_LABEL}</bdi></a>
          </p>
        </div>
        {trustFooter}
      </div>
    </div>
  );
}
