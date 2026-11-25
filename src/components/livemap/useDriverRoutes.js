/**
 * Road routes from each driver to where they are heading, through the backend's OSRM (POST /routing/batch-routes,
 * at most 50 per call). A route is fetched again only when the driver or the destination moves ~100 m.
 * Where OSRM has no road (outside its map) the route is a straight line, marked road: false.
 * An optimized multi stop route (POST /routing/optimize-driver) replaces the driver's line until its stops change
 * or 15 minutes pass (it may run through orders the driver has since delivered).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../lib/api';
import { haversineKm } from './geo';

const BATCH = 50;
const RETRY_MS = 60000;           // a route that failed (OSRM down, outside its map) is asked again after this
const OPTIMIZED_MS = 15 * 60000;  // an optimized line is dropped after this, as other orders may have finished
const keyOf = (item) => [item.driverId, item.from[0].toFixed(3), item.from[1].toFixed(3), item.to[0].toFixed(3), item.to[1].toFixed(3)].join(':');

/** items: [{ driverId, from:[lat,lng], to:[lat,lng], stopsKey }] */
export default function useDriverRoutes(items, enabled = true) {
  const [routes, setRoutes] = useState({});
  const fetchedKey = useRef({});      // driverId -> key of the route on screen
  const failedAt = useRef({});        // driverId -> when the road route last failed
  const optimized = useRef({});       // driverId -> { stopsKey, at } the optimized route was made for

  const depKey = items.map(keyOf).join('|');
  // Parked drivers do not change depKey: look again once a minute while a route failed or an optimized line may expire
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      if (Object.keys(failedAt.current).length || Object.keys(optimized.current).length) setTick(n => n + 1);
    }, RETRY_MS);
    return () => clearInterval(timer);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const now = Date.now();
    const todo = items.filter(it => {
      const opt = optimized.current[it.driverId];
      if (opt && opt.stopsKey === it.stopsKey && now - opt.at < OPTIMIZED_MS) return false; // keep the optimized line
      if (opt) { delete optimized.current[it.driverId]; delete fetchedKey.current[it.driverId]; } // back to a plain route
      if (fetchedKey.current[it.driverId] === keyOf(it)) return false;
      return now - (failedAt.current[it.driverId] || 0) >= RETRY_MS;
    });
    // Drivers no longer heading anywhere (or hidden by a filter) lose their line and its state
    const live = new Set(items.map(it => String(it.driverId)));
    setRoutes(prev => {
      const next = {};
      let changed = false;
      Object.entries(prev).forEach(([id, r]) => { if (live.has(id)) next[id] = r; else changed = true; });
      return changed ? next : prev;
    });
    Object.keys(fetchedKey.current).forEach(id => { if (!live.has(id)) delete fetchedKey.current[id]; });
    Object.keys(optimized.current).forEach(id => { if (!live.has(id)) delete optimized.current[id]; });
    Object.keys(failedAt.current).forEach(id => { if (!live.has(id)) delete failedAt.current[id]; });
    if (!todo.length) return undefined;

    (async () => {
      for (let i = 0; i < todo.length && !cancelled; i += BATCH) {
        const chunk = todo.slice(i, i + BATCH);
        let data = [];
        try {
          const res = await api.post('/routing/batch-routes', {
            routes: chunk.map(it => ({ id: it.driverId, from_lat: it.from[0], from_lng: it.from[1], to_lat: it.to[0], to_lng: it.to[1] })),
          });
          if (res?.success && Array.isArray(res.data)) data = res.data;
        } catch { /* straight lines below */ }
        if (cancelled) return;
        const found = {};
        chunk.forEach((it, idx) => {
          const r = data[idx];
          if (r?.success && r.polyline?.length > 1) {
            fetchedKey.current[it.driverId] = keyOf(it);
            delete failedAt.current[it.driverId];
            found[it.driverId] = { coords: r.polyline, distance: Number(r.distance_km) || null, duration: Number(r.duration_min) || null, road: true };
          } else {
            // Straight line for now; the road route is asked again after RETRY_MS
            failedAt.current[it.driverId] = Date.now();
            found[it.driverId] = { coords: [it.from, it.to], distance: haversineKm(it.from[0], it.from[1], it.to[0], it.to[1]), duration: null, road: false };
          }
        });
        setRoutes(prev => ({ ...prev, ...found }));
      }
    })();
    return () => { cancelled = true; };
    // depKey stands for items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey, enabled, tick]);

  /** Show an optimized route (from POST /routing/optimize-driver) for a driver until its stops change */
  const setOptimized = useCallback((driverId, stopsKey, data) => {
    if (!data?.polyline || data.polyline.length < 2) {
      delete optimized.current[driverId];
      delete fetchedKey.current[driverId];
      return;
    }
    optimized.current[driverId] = { stopsKey, at: Date.now() };
    // road: false where the road map can't route the stops (outside the Gulf states and Iraq, Nov 22 2026): the order is by
    // straight line distance, drawn as a straight line with its km, like any other route without a road
    const road = data.road !== false;
    setRoutes(prev => ({
      ...prev,
      [driverId]: { coords: data.polyline, distance: road ? (data.total_distance_km ?? null) : (data.straight_line_km ?? null), duration: road ? (data.total_duration_min ?? null) : null, road, optimized: true },
    }));
  }, []);

  return { routes, setOptimized };
}
