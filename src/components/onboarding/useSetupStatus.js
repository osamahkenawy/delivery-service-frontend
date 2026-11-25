/**
 * useSetupStatus — live "is this account set up yet?" counts for the dashboard.
 *
 * GET /api/dashboard/setup-status
 *   -> { success, company_phone, zones, pricing_rules, drivers, merchants, orders }
 *
 * Returns { status, refresh }. `status` stays null until the first successful
 * response, so callers never flash a checklist of "not done" steps while loading.
 * If the endpoint is unavailable (older API) the hook stops asking and the
 * dashboard simply renders without the setup guide.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../../lib/api';

const COUNT_KEYS = ['company_phone', 'zones', 'pricing_rules', 'drivers', 'merchants', 'orders'];

export default function useSetupStatus(enabled = true) {
  const [status, setStatus] = useState(null);
  const unavailable = useRef(false);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    if (!enabled || unavailable.current) return null;
    try {
      const res = await api.get('/dashboard/setup-status');
      if (res?.success) {
        const src = res.data && typeof res.data === 'object' ? res.data : res;
        const next = COUNT_KEYS.reduce((acc, k) => ({ ...acc, [k]: Number(src[k]) || 0 }), {});
        if (mounted.current) setStatus(next);
        return next;
      }
    } catch {
      // Non-JSON reply (e.g. 404 page from an API without this route) — stop polling it.
      unavailable.current = true;
    }
    return null;
  }, [enabled]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => { mounted.current = false; };
  }, [refresh]);

  return { status, refresh };
}
