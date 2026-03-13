/**
 * UpgradeModal.jsx — Module D.6 — In-app plan upgrade flow
 * Shows plan comparison when user hits a limit or clicks "Upgrade"
 * Integrates Stripe Checkout for payment processing
 */
import { useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import usePlanUsage from '../../hooks/usePlanUsage';
import { api } from '../../lib/api';
import './PlanBadge.css';

const STRIPE_PK = import.meta.env.VITE_STRIPE_PK || 'pk_test_51T1VuKFGyYX2R22L4J7ZBjuZ0xjR1z93LNF1I1fbDIavs2U0q9H2lklkMmP2DNwbBRTX9j5RSpHu6hkfHueOeGSm00649E7Puf';
const stripePromise = loadStripe(STRIPE_PK);

const PLANS = [
  {
    slug: 'starter',
    name: 'Starter',
    price: '750',
    currency: 'AED',
    period: '/month',
    limits: { drivers: 10, users: 5, orders: '1,000/mo' },
    features: [
      'Dedicated Company Portal',
      'Basic Dashboard',
      'General Reporting',
      'Barcode / QR Management',
      'Basic Map Integration',
      'Standard Support',
    ],
  },
  {
    slug: 'professional',
    name: 'Pro',
    price: '1,350',
    currency: 'AED',
    period: '/month',
    recommended: true,
    limits: { drivers: 50, users: 15, orders: '5,000/mo' },
    features: [
      'Everything in Starter',
      'Advanced Reporting & Analytics',
      'Route Optimization',
      'Custom SMS Sender',
      'Branded Tracking Page',
      'API Access & Webhooks',
      'Priority Support',
    ],
  },
  {
    slug: 'enterprise',
    name: 'Enterprise',
    price: '2,500',
    currency: 'AED',
    period: '/month',
    limits: { drivers: 'Unlimited', users: 'Unlimited', orders: 'Unlimited' },
    features: [
      'Everything in Pro',
      'Mobile App for Drivers',
      'Live Tracking',
      'Full Branding Customization',
      'API Integration',
      'Dedicated Account Manager',
      'SLA Priority Support',
    ],
  },
];

export default function UpgradeModal({ onClose, triggerReason = null, supportInfo = null }) {
  const { plan: currentPlan, planName, usage } = usePlanUsage();
  const [loadingPlan, setLoadingPlan] = useState(null);
  const [error, setError] = useState('');

  const handleUpgrade = async (planSlug) => {
    setLoadingPlan(planSlug);
    setError('');
    try {
      const res = await api.post('/stripe/create-checkout-session', {
        plan: planSlug,
        billing_cycle: 'monthly',
      });

      if (res.success && res.url) {
        // Redirect to Stripe Checkout
        window.location.href = res.url;
      } else if (res.success && res.sessionId) {
        // Fallback: use Stripe.js redirect
        const stripe = await stripePromise;
        const { error: stripeError } = await stripe.redirectToCheckout({ sessionId: res.sessionId });
        if (stripeError) setError(stripeError.message);
      } else {
        setError(res.message || 'Failed to start checkout. Please try again or contact support.');
      }
    } catch (err) {
      setError('Unable to connect to payment service. Please contact support.');
    }
    setLoadingPlan(null);
  };

  return (
    <div className="upgrade-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="upgrade-modal" style={{ position: 'relative' }}>
        <button className="upgrade-close" onClick={onClose}>&times;</button>

        <div className="upgrade-modal-header">
          <h2>{triggerReason ? '⚠️ Upgrade Required' : 'Choose Your Plan'}</h2>
          <p>
            {triggerReason
              ? `You've reached the limit on your ${planName} plan. Upgrade to unlock more.`
              : `You're currently on the ${planName} plan. Compare options below.`}
          </p>
          {triggerReason && (
            <p style={{ color: '#dc2626', fontWeight: 600, marginTop: 8, fontSize: 13 }}>
              {triggerReason}
            </p>
          )}
        </div>

        {error && (
          <div style={{ padding: '10px 16px', margin: '0 24px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#dc2626', fontSize: 13 }}>
            {error}
          </div>
        )}

        <div className="upgrade-plans-grid">
          {PLANS.map((p) => {
            const isCurrent = p.slug === currentPlan;
            const isRecommended = p.recommended && !isCurrent;
            const isDowngrade = PLANS.findIndex(x => x.slug === p.slug) < PLANS.findIndex(x => x.slug === currentPlan);

            return (
              <div
                key={p.slug}
                className={`upgrade-plan-card ${isCurrent ? 'current' : ''} ${isRecommended ? 'recommended' : ''}`}
              >
                {isCurrent && <div className="upgrade-plan-current-tag">Current Plan</div>}
                <div className="upgrade-plan-name">{p.name}</div>
                <div className="upgrade-plan-price">
                  {p.currency} {p.price} <span>{p.period}</span>
                </div>

                <div className="upgrade-plan-limits">
                  <div><strong>{p.limits.drivers}</strong> Drivers</div>
                  <div><strong>{p.limits.users}</strong> Users</div>
                  <div><strong>{p.limits.orders}</strong> Orders</div>
                </div>

                <div className="upgrade-plan-features">
                  {p.features.map((f, i) => (
                    <div key={i}>{f}</div>
                  ))}
                </div>

                {isCurrent ? (
                  <button className="upgrade-plan-btn current-btn" disabled>
                    Current Plan
                  </button>
                ) : isDowngrade ? (
                  <button className="upgrade-plan-btn secondary" disabled style={{ opacity: 0.5 }}>
                    N/A
                  </button>
                ) : (
                  <button
                    className={`upgrade-plan-btn ${isRecommended ? 'primary' : 'secondary'}`}
                    onClick={() => handleUpgrade(p.slug)}
                    disabled={loadingPlan === p.slug}
                  >
                    {loadingPlan === p.slug ? (
                      <><span className="upgrade-btn-spinner" /> Processing...</>
                    ) : (
                      isRecommended ? '🚀 Upgrade Now' : 'Select Plan'
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Support Contact Section */}
        <div className="upgrade-support-section">
          <div className="upgrade-support-title">Need help or want a custom plan?</div>
          <div className="upgrade-support-contacts">
            <a href="mailto:support@traseallo.com" className="upgrade-support-link">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
              support@traseallo.com
            </a>
            <a href="mailto:info@trasealla.com" className="upgrade-support-link">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
              info@trasealla.com
            </a>
            <a href="https://wa.me/971503920037" target="_blank" rel="noopener noreferrer" className="upgrade-support-link whatsapp">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.11.546 4.093 1.502 5.816L.057 23.64l5.985-1.57A11.946 11.946 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.82c-1.88 0-3.63-.5-5.14-1.376l-.37-.218-3.822 1.002 1.02-3.726-.24-.38A9.784 9.784 0 012.18 12c0-5.422 4.398-9.82 9.82-9.82 5.422 0 9.82 4.398 9.82 9.82 0 5.422-4.398 9.82-9.82 9.82z"/></svg>
              WhatsApp: +971 50 392 0037
            </a>
          </div>
        </div>

        <div className="upgrade-modal-footer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>Payments secured by <strong>Stripe</strong></span>
        </div>
      </div>
    </div>
  );
}

