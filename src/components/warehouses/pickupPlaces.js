/**
 * Where a company's own orders leave from: its main address (Settings) and the warehouses marked
 * "Orders leave from here" (GET /warehouses/places, admins and dispatchers). Loaded once per company
 * per page load and shared by every caller; reloadPickupPlaces() after a change.
 * usePickupPlaces() is null while loading and { main: null, places: [], failed: true } when the request fails
 * (a failed answer is not kept: the next caller asks again).
 */
import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../lib/api';

const EMPTY = Object.freeze({ main: null, places: [] });
const FAILED = Object.freeze({ main: null, places: [], failed: true });
let cache = null;          // { tenantId, data }
let pending = null;        // { tenantId, promise }
let lastTenant = null;     // the company asked for last (a reload asks for it again)
let latest = 0;            // only the newest request may fill the cache
const listeners = new Set();

function load(tenantId, force = false) {
  lastTenant = tenantId;
  if (!force && cache && cache.tenantId === tenantId) return Promise.resolve(cache.data);
  if (!force && pending && pending.tenantId === tenantId) return pending.promise;
  const mine = ++latest;
  const promise = api.get('/warehouses/places')
    .then(r => {
      const kept = cache && cache.tenantId === tenantId ? cache.data : null;
      const d = r?.success && r.data ? r.data : null;
      if (!d) return kept || FAILED; // refused or failed: not kept, the next caller asks again
      const data = { main: d.main || null, places: Array.isArray(d.places) ? d.places : [] };
      if (mine !== latest) return kept || data; // a newer request (reload, other company) answers for the cache
      cache = { tenantId, data };
      listeners.forEach(f => f(tenantId, data));
      return data;
    })
    .catch(() => (cache && cache.tenantId === tenantId ? cache.data : FAILED))
    .finally(() => { if (pending?.promise === promise) pending = null; });
  pending = { tenantId, promise };
  return promise;
}

/** Fetch the places again (after a warehouse is added or changed), also while the first load is still out */
export const reloadPickupPlaces = () => (lastTenant != null ? load(lastTenant, true) : Promise.resolve(EMPTY));

export function usePickupPlaces(enabled = true) {
  const { tenant, user } = useContext(AuthContext) || {};
  const tenantId = tenant?.id ?? user?.tenant_id ?? null;
  const [state, setState] = useState(() => (cache && cache.tenantId === tenantId ? cache.data : null));

  useEffect(() => {
    if (!enabled || tenantId == null) return undefined;
    let alive = true;
    const listener = (id, data) => { if (alive && id === tenantId) setState(data); };
    listeners.add(listener);
    setState(cache && cache.tenantId === tenantId ? cache.data : null);
    load(tenantId).then(data => { if (alive) setState(data); });
    return () => { alive = false; listeners.delete(listener); };
  }, [enabled, tenantId]);

  return enabled ? state : null;
}

/** The pickup place with this id (number or string), or null */
export function placeById(data, id) {
  if (!data || id === '' || id == null) return null;
  return (data.places || []).find(p => String(p.id) === String(id)) || null;
}
