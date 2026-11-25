/**
 * Orders for the live map, from GET /dispatch (the same board Dispatch uses):
 *   waiting  = no delivery driver yet (pending, confirmed, pickup assigned) plus collected orders waiting for one
 *   moving   = with a driver and not finished
 *   done     = finished today (server day)
 * Also the full driver list (with active order counts) for the driver picker and the bulk bar, and the zone rule.
 * Refreshed every 30 s and whenever refresh() is called (socket order events, after an assign).
 * city: the page's city filter (Nov 16 2026), sent as /dispatch?city= like Dispatch does; a new city loads again.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../lib/api';

const POLL_MS = 30000;
const EMPTY = { waiting: [], moving: [], done: [], drivers: [], zoneRule: null };

export default function useMapOrders(enabled = true, city = '') {
  const [board, setBoard] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    // Socket events can arrive in bursts: run one fetch at a time and one more after it
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    try {
      const res = await api.get(city ? `/dispatch?city=${encodeURIComponent(city)}` : '/dispatch');
      if (res?.success && res.data) {
        const d = res.data;
        const seen = new Set();
        const waiting = [...(d.awaiting_delivery || []), ...(d.unassigned || [])].filter(o => (seen.has(o.id) ? false : seen.add(o.id)));
        const moving = (d.active_deliveries || []).filter(o => !seen.has(o.id));
        setBoard({
          waiting,
          moving,
          done: d.completed_today || [],
          drivers: d.all_drivers || [],
          zoneRule: d.zone_rule || null,
        });
        setError('');
      } else {
        setError(res?.message || 'load_failed');
      }
    } catch {
      setError('load_failed');
    } finally {
      inFlight.current = false;
      setLoaded(true);
      if (again.current) { again.current = false; refresh(); }
    }
  }, [enabled, city]);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  return { ...board, loaded, error, refresh };
}
