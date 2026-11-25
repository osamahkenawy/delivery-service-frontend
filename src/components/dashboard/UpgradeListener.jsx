/**
 * UpgradeListener.jsx — Module D.6 — Global listener for plan upgrade events
 * Listens for 'plan-upgrade-required' custom events dispatched by api.js
 * and automatically shows the UpgradeModal with the relevant error message.
 */
import { useState, useEffect, useCallback } from 'react';
import UpgradeModal from './UpgradeModal';

export default function UpgradeListener() {
  const [upgradeInfo, setUpgradeInfo] = useState(null);

  const handleUpgradeRequired = useCallback((e) => {
    const detail = e.detail;
    setUpgradeInfo(detail);
  }, []);

  useEffect(() => {
    window.addEventListener('plan-upgrade-required', handleUpgradeRequired);
    return () => window.removeEventListener('plan-upgrade-required', handleUpgradeRequired);
  }, [handleUpgradeRequired]);

  if (!upgradeInfo) return null;

  return (
    <UpgradeModal
      onClose={() => setUpgradeInfo(null)}
      // limit_type comes from plan-gate's 403 (max_orders_per_month / max_users / max_drivers); anything else is a feature gate
      reason={upgradeInfo.limit_type === 'max_orders_per_month' ? 'limit_orders'
        : (upgradeInfo.limit_type === 'max_users' || upgradeInfo.limit_type === 'max_drivers') ? 'limit_users' : 'feature'}
    />
  );
}
