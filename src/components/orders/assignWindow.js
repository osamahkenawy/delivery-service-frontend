/**
 * The assign window's data and ranking (components/orders/DriverPickerModal.jsx).
 *
 * Data: the callers pass the drivers; the window fills in what is missing with existing endpoints only
 *   GET /drivers/live-locations         last positions (drivers that are not offline)
 *   GET /dispatch                       all_drivers: active jobs and cash held per driver (only when the caller's rows
 *                                       did not come from that board already: Dispatch and Live Map pass them)
 *   GET /cod/drivers-cash               cash held, the company's cash limit and who is over it; the server decides who
 *                                       sees money (admins, and dispatcher roles with Cashflow): a refusal hides money
 *   GET /dispatch/drivers/:id/panel     the picked driver: current jobs, done today, last seen, last point
 * Each answer is kept for a short while so opening the window again does not ask again. Any failure leaves the part
 * out (no distance, no cash) and the rest works.
 *
 * Ranking ("Best match"): who can take it now, how near they are to where the job starts, how many jobs they hold,
 * whether they work in the order's zone, and whether they are over the cash limit. With the company's zone rule on, the
 * order's zone is listed first (lib/zoneRule.js), as before.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../lib/api';
import { zoneFit, driverZoneIds } from '../../lib/zoneRule';
import { validGPS, num, haversineKm, timeAgo } from '../livemap/geo';

/** An assign refused because the driver's licence has ended (release 1.9c-b, code LICENCE_ENDED), in the user's language */
export function licenceErrorText(t, r) {
  if (r?.code !== 'LICENCE_ENDED') return null;
  let date = r.ended_on || '';
  try {
    const lang = (typeof document !== 'undefined' && document.documentElement.lang) || 'en';
    if (date) date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  } catch { /* keep the plain date */ }
  return t('assignWindow.err_licence', { name: r.driver_name || '', date,
    defaultValue: "{{name}}'s driving licence ended on {{date}}. Add the new licence on the driver's Papers tab to give them orders again." });
}

/* ── Small cache for the shared lists (one per endpoint) ───────────── */
const TTL_MS = 20000;
const cache = new Map(); // path -> { at, promise }

function cachedGet(path, ttl = TTL_MS) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.promise;
  const promise = api.get(path).catch(() => null);
  cache.set(path, { at: Date.now(), promise });
  // A failed answer is not kept
  promise.then((r) => { if (!r?.success && cache.get(path)?.promise === promise) cache.delete(path); });
  return promise;
}

const byId = (list) => {
  const out = {};
  (list || []).forEach((d) => { if (d && d.id != null) out[d.id] = d; });
  return out;
};

/**
 * The extra data the window reads while it is open.
 * needBoard: the caller's rows have no cash_held (they came from GET /drivers): ask GET /dispatch for the jobs.
 * askMoney: the viewer's role may read the drivers' cash (admin or dispatcher); the server still decides.
 */
export function useAssignData(open, { needBoard, askMoney }) {
  const [state, setState] = useState({ live: {}, board: {}, cash: null, licence: {}, loading: false });
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    Promise.all([
      cachedGet('/drivers/live-locations'),
      needBoard ? cachedGet('/dispatch') : Promise.resolve(null),
      askMoney ? cachedGet('/cod/drivers-cash', 60000) : Promise.resolve(null),
      // Drivers whose driving licence has ended get no new orders (release 1.9c-b, D43): shown greyed out
      cachedGet('/drivers/licence-ended', 60000),
    ]).then(([live, board, cash, licence]) => {
      if (!alive) return;
      const cashData = cash?.success ? cash.data : null;
      setState({
        live: live?.success ? byId(live.data) : {},
        board: board?.success ? byId(board.data?.all_drivers) : {},
        cash: cashData ? {
          currency: cashData.currency || '',
          limit: Number(cashData.limit) > 0 ? Number(cashData.limit) : null,
          byId: Object.fromEntries((cashData.rows || []).map((r) => [r.driver_id, r])),
        } : null,
        licence: licence?.success ? (licence.data?.ended || {}) : {},
        loading: false,
      });
    });
    return () => { alive = false; };
  }, [open, needBoard, askMoney]);
  return state;
}

/** The picked driver's panel (GET /dispatch/drivers/:id/panel), asked 250 ms after the pick settles, kept per window */
export function useDriverPanel(open, driverId) {
  const store = useRef(new Map());
  const [, bump] = useState(0);
  useEffect(() => { if (!open) store.current = new Map(); }, [open]);
  const load = useCallback((id) => {
    store.current.set(id, { loading: true });
    bump((n) => n + 1);
    api.get(`/dispatch/drivers/${id}/panel`).catch(() => null).then((r) => {
      store.current.set(id, r?.success ? { data: r.data } : { failed: true });
      bump((n) => n + 1);
    });
  }, []);
  useEffect(() => {
    if (!open || driverId == null || store.current.has(driverId)) return undefined;
    const timer = setTimeout(() => load(driverId), 250);
    return () => clearTimeout(timer);
  }, [open, driverId, load]);
  const entry = driverId == null ? null : store.current.get(driverId) || { loading: true };
  return { ...entry, retry: () => driverId != null && load(driverId) };
}

/* ── Where the job starts ──────────────────────────────────────────── */
const PICKED_UP = ['picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'];

const point = (lat, lng) => (validGPS(lat, lng) ? { lat: num(lat), lng: num(lng) } : null);

/** The order's pickup and drop off points (the drop off of a multi stop order is its first delivery stop with a pin) */
export function orderPoints(o) {
  if (!o) return { pickup: null, drop: null };
  const pickupPt = point(o.sender_lat, o.sender_lng) || point(o.pickup_lat, o.pickup_lng);
  let drop = point(o.recipient_lat, o.recipient_lng);
  if (!drop && Array.isArray(o.stops)) {
    const s = o.stops.find((x) => x && x.stop_type !== 'pickup' && validGPS(x.lat, x.lng));
    if (s) drop = point(s.lat, s.lng);
  }
  return { pickup: pickupPt, drop };
}

/**
 * Where the driver goes first for this leg: the pickup for a pickup driver, and for a delivery driver the pickup
 * while the order still waits there (and no own pickup driver brings it), else the drop off.
 */
export function legTarget(o, pickupLeg) {
  const { pickup, drop } = orderPoints(o);
  if (pickupLeg) return pickup ? { ...pickup, kind: 'pickup' } : drop ? { ...drop, kind: 'drop' } : null;
  const waiting = !PICKED_UP.includes(o?.status) && o?.pickup_status !== 'picked_up';
  const ownPickup = Number(o?.pickup_driver_explicit) === 1 && o?.pickup_driver_id != null;
  if (waiting && !ownPickup && pickup) return { ...pickup, kind: 'pickup' };
  if (drop) return { ...drop, kind: 'drop' };
  return pickup ? { ...pickup, kind: 'pickup' } : null;
}

/** The driver's last known point, or null */
export function driverPoint(d) {
  if (!d) return null;
  return point(d.last_lat, d.last_lng) || point(d.current_lat, d.current_lng);
}

/** The nearest target to a point: { ...target, km }, or null when either side has no point */
export function nearestTarget(p, targets) {
  if (!p || !targets?.length) return null;
  let best = null;
  for (const tg of targets) {
    const km = haversineKm(p.lat, p.lng, tg.lat, tg.lng);
    if (Number.isFinite(km) && (best == null || km < best.km)) best = { ...tg, km };
  }
  return best;
}

/** Straight line km from the driver to the nearest target, or null when either has no point */
export function kmTo(d, targets) {
  const best = nearestTarget(driverPoint(d), targets);
  return best ? best.km : null;
}

/**
 * How the driver sits with the order's zone: 'in', 'out', 'none' (the driver has no zone) or null (nothing to say).
 * With the zone rule on, lib/zoneRule decides ('zone' / 'any' / 'other'); else a plain match of the zone ids.
 */
export function zoneMatch(d, order, rule, zoneId) {
  if (order && rule) {
    const fit = zoneFit(d, order, rule);
    if (fit === 'zone') return 'in';
    if (fit === 'other') return 'out';
    if (fit === 'any') return 'none';
  }
  if (zoneId == null) return null;
  if (d.zone_id == null) return 'none';
  return driverZoneIds(d).some(z => String(z) === String(zoneId)) ? 'in' : 'out';
}

/* ── Score: lower is better. Roughly: 1 km = 0.6, a job = 1.5 (about 2.5 km), busy = 4, another zone = 5,
      over the cash limit = 8. Drivers who can't take it now sit far below. ── */
const STATE_BASE = { available: 0, no_location: 2, busy: 4, on_break: 30, offline: 40, inactive: 1000 };

export function scoreOf(row, anyKm) {
  let s = STATE_BASE[row._av.state] ?? 40;
  s += row._jobs * 1.5;
  if (row._km != null) s += Math.min(row._km, 60) * 0.6;
  else if (anyKm) s += 6;
  if (row._zone === 'in' || row._fit === 'any') s -= 1; // with the zone rule on, a driver with no zone counts as in it
  else if (row._zone === 'out') s += 5;
  if (row._over) s += 8;
  return s;
}

// A driver with no zone ranks with the order's zone (Nov 18 2026: they work in every zone, the nearest wins)
const FIT_RANK = { zone: 0, any: 0, other: 2 };
const byName = (a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''));

/** Sort comparators. ruleOn: the zone rule lists the order's zone first in Best match */
export function sorter(sort, { ruleOn }) {
  if (sort === 'near') return (a, b) => ((a._km ?? 1e9) - (b._km ?? 1e9)) || (a._score - b._score) || byName(a, b);
  if (sort === 'jobs') return (a, b) => (a._dead - b._dead) || (a._jobs - b._jobs) || (a._score - b._score) || byName(a, b);
  if (sort === 'name') return byName;
  return (a, b) => (ruleOn ? (FIT_RANK[a._fit] ?? 0) - (FIT_RANK[b._fit] ?? 0) : 0) || (a._score - b._score) || byName(a, b);
}

/** Distance as people read it: 850 m, 1.2 km, 14 km */
export function fmtKm(km, t) {
  if (km == null) return '';
  if (km < 1) return t('assignWindow.m', { m: Math.max(50, Math.round((km * 1000) / 50) * 50), defaultValue: '{{m}} m' });
  const v = km < 10 ? Math.round(km * 10) / 10 : Math.round(km);
  return t('liveMap.distance_km', { distance: v, defaultValue: '{{distance}} km' });
}

/** Initials for the avatar */
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';

/** Money in the company's currency */
export const fmtMoney = (cur, v) => `${cur || ''} ${(Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim();

/** The phone as digits for wa.me (no country is guessed) */
export const waDigits = (phone) => String(phone || '').replace(/\D/g, '').replace(/^00/, '');

/** "3 jobs", "1 job", "No jobs" */
export const jobsText = (n, t) => (n > 0
  ? t('assignWindow.jobs', { count: n, defaultValue_one: '{{count}} job', defaultValue: '{{count}} jobs' })
  : t('assignWindow.no_jobs', 'No jobs'));

/** The status pill: Available, Busy · 3 jobs, On Break, Offline · 2h ago, Deactivated */
export function statusText(r, t) {
  const st = r._av.state;
  if (st === 'busy' && r._jobs > 0) return `${r._av.label} · ${jobsText(r._jobs, t)}`;
  if (st === 'offline' && r.last_ping) {
    const ago = timeAgo(r.last_ping, t);
    return ago ? `${r._av.label} · ${ago}` : r._av.label;
  }
  return r._av.label;
}

export const vehicleText = (v, t) => (v ? t(`drivers.vehicle.${v}`, String(v).replace(/_/g, ' ')) : '');

/** The live map's marker colours per state (a location older than 30 min draws grey) */
const TONE = { available: 'available', no_location: 'available', busy: 'busy', on_break: 'break', offline: 'offline', inactive: 'offline' };
export const toneOf = (r) => (r._av.stale ? 'offline' : TONE[r._av.state] || 'offline');

/** Near: within this many km of where the job starts */
export const NEAR_KM = 5;

/** The first name, for the button ("Assign to Omar") */
export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
