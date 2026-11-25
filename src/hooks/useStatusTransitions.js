/**
 * useStatusTransitions — order status state machine from the backend.
 *
 * GET /api/orders/meta/status-transitions
 *   → { success, transitions: { <status>: [<next statuses>] }, at_warehouse: { <status>: [<next statuses>] },
 *       requirements: { <status>: '<why it may be blocked>' } }
 * The team's moves are next step only (docs/status-next-2026-11/RULES.md); an order waiting in a warehouse has the
 * at_warehouse list where there is one (In Transit there goes out before it is delivered): nextFor(order) picks it.
 *
 * Fetched once per page load and shared by every component that uses the hook.
 * If the endpoint can't be reached, `transitions` stays null and `canTransition`
 * returns null ("unknown") so callers fall back to letting the server decide.
 */
import { useEffect, useState, useCallback } from 'react';
import api from '../lib/api';

let _cache = null;
let _pending = null;

function loadTransitions() {
  if (_cache) return Promise.resolve(_cache);
  if (!_pending) {
    _pending = api.get('/orders/meta/status-transitions')
      .then(res => {
        if (res?.success && res.transitions && typeof res.transitions === 'object') {
          _cache = { transitions: res.transitions, atWarehouse: res.at_warehouse || {}, requirements: res.requirements || {} };
          return _cache;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => { _pending = null; });
  }
  return _pending;
}

/* Statuses that end the delivery flow — changing to one of these asks for confirmation */
export const TERMINAL_STATUSES = ['delivered', 'cancelled', 'failed', 'returned'];

/* Waiting in a warehouse now (the server's lib/warehouses.js atWarehouse): In Transit there, or given its delivery
   driver there and not out since */
const later = (a, b) => (b == null || b === '') || (a != null && String(a) > String(b));
export const orderAtWarehouse = (o) => !!o && o.warehouse_id != null
  && (o.status === 'in_transit' || (o.status === 'delivery_assigned' && later(o.warehouse_at, o.out_for_delivery_at)));

export default function useStatusTransitions() {
  const [data, setData] = useState(_cache);

  useEffect(() => {
    if (_cache) return undefined;
    let alive = true;
    loadTransitions().then(d => { if (alive && d) setData(d); });
    return () => { alive = false; };
  }, []);

  const transitions = data?.transitions || null;
  const requirements = data?.requirements || {};
  const atWarehouse = data?.atWarehouse || null;

  /* true / false when the state machine is known, null when it isn't */
  const canTransition = useCallback((from, to) => {
    if (!transitions) return null;
    if (from === to) return true;
    return (transitions[from] || []).includes(to);
  }, [transitions]);

  /* next statuses for `from`, or null when unknown */
  const nextStatuses = useCallback((from) => (transitions ? (transitions[from] || []) : null), [transitions]);

  /* next statuses for this order (its warehouse counts), or null when unknown */
  const nextFor = useCallback((order) => {
    if (!transitions || !order) return null;
    if (atWarehouse?.[order.status] && orderAtWarehouse(order)) return atWarehouse[order.status];
    return transitions[order.status] || [];
  }, [transitions, atWarehouse]);

  /* a status with no way out (e.g. delivered) */
  const isFinal = useCallback((status) => (transitions ? (transitions[status] || []).length === 0 : null), [transitions]);

  return { transitions, requirements, loaded: !!data, canTransition, nextStatuses, nextFor, isFinal };
}
