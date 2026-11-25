/**
 * driverAvailability.js — ONE rule for "can this driver take an order right now?"
 *
 * Drivers, Dispatch and Live Map all call classifyDriver() so the three screens
 * show the same label and the same explanation for the same driver.
 *
 *   state        label        assignable  reason
 *   ───────────  ───────────  ──────────  ─────────────────────────────────────────────
 *   available    Available    yes         Ready for new orders
 *   no_location  Available    yes         No location shared yet (not on the map; the
 *                                         server switches them to Offline if none arrives)
 *   busy         Busy         yes         On a delivery (N active)
 *   on_break     On Break     no          On break — not taking orders
 *   offline      Offline      no          Offline — app not open
 *   inactive     Deactivated  no          Deactivated — reactivate in Drivers
 *
 * The label always follows the driver's status (so "Available" in the Drivers list is
 * "Available" in Dispatch and on the Live Map too); `state` and `reason` add the nuance.
 *
 * Location is only judged when the row actually carries location fields
 * (last_lat / last_lng / last_ping / current_lat / current_lng). Rows without them
 * (e.g. Dispatch's `all_drivers`) are never classified as "no_location".
 *
 * `t` is react-i18next's t (optional — without it the English text is returned).
 */
import { parseServerDate } from './dates';

/** Drivers whose last GPS ping is older than this are drawn as stale on the Live Map. */
export const LOCATION_STALE_MS = 30 * 60 * 1000;

/** Sort order: who can take an order first, then who can't. */
export const AVAILABILITY_ORDER = ['available', 'no_location', 'busy', 'on_break', 'offline', 'inactive'];

/** Colours per state (bg = pill background, color = text, dot = marker/dot). */
export const AVAILABILITY_META = {
  available:   { bg: '#dcfce7', color: '#16a34a', dot: '#22c55e' },
  no_location: { bg: '#fef3c7', color: '#b45309', dot: '#f59e0b' },
  busy:        { bg: '#fce7f3', color: '#be185d', dot: '#ec4899' },
  on_break:    { bg: '#fef3c7', color: '#d97706', dot: '#f59e0b' },
  offline:     { bg: '#f1f5f9', color: '#64748b', dot: '#94a3b8' },
  inactive:    { bg: '#f1f5f9', color: '#94a3b8', dot: '#cbd5e1' },
};

const tr = (t, key, fallback, vars) => (t ? t(key, { ...(vars || {}), defaultValue: fallback }) : interpolate(fallback, vars));

function interpolate(str, vars) {
  if (!vars) return str;
  return str.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

/** True only for real, non-zero coordinates. */
export function validCoords(lat, lng) {
  const la = parseFloat(lat), lo = parseFloat(lng);
  return Number.isFinite(la) && Number.isFinite(lo) && (la !== 0 || lo !== 0);
}

/**
 * true  = the driver has shared a location
 * false = the row carries location fields and none of them is set
 * null  = unknown (the row has no location fields at all)
 */
export function driverHasLocation(d) {
  if (!d) return null;
  const hasFields = ['last_lat', 'last_lng', 'last_ping', 'current_lat', 'current_lng'].some(k => k in d);
  if (!hasFields) return null;
  if (validCoords(d.last_lat, d.last_lng) || validCoords(d.current_lat, d.current_lng)) return true;
  // The Drivers list only returns last_ping (latest driver_locations row) — a ping means a location was shared.
  if (d.last_ping && !('last_lat' in d)) return true;
  return false;
}

/** Status label shared by every screen (Available / Busy / On Break / Offline / Deactivated). */
export function driverStatusLabel(status, t) {
  switch (status) {
    case 'available': return tr(t, 'driverAvailability.label.available', 'Available');
    case 'busy':      return tr(t, 'driverAvailability.label.busy', 'Busy');
    case 'on_break':  return tr(t, 'driverAvailability.label.on_break', 'On Break');
    case 'inactive':  return tr(t, 'driverAvailability.label.inactive', 'Deactivated');
    default:          return tr(t, 'driverAvailability.label.offline', 'Offline');
  }
}

/**
 * classifyDriver(driver, t?) → {
 *   state, assignable, label, reason, bg, color, dot,
 *   hasLocation (true | false | null), stale (bool)
 * }
 */
export function classifyDriver(d, t) {
  const status = d?.status;
  const inactive = d && (d.is_active === 0 || d.is_active === false || d.is_active === '0');
  const hasLocation = driverHasLocation(d);
  const pingAt = parseServerDate(d?.last_ping);
  const stale = !!(pingAt && (Date.now() - pingAt.getTime()) > LOCATION_STALE_MS);
  const active = parseInt(d?.active_orders, 10) || 0;

  let state;
  if (inactive) state = 'inactive';
  else if (status === 'busy') state = 'busy';
  else if (status === 'on_break') state = 'on_break';
  else if (status === 'available') state = hasLocation === false ? 'no_location' : 'available';
  else state = 'offline';

  let reason;
  switch (state) {
    case 'available':
      reason = tr(t, 'driverAvailability.reason.available', 'Ready for new orders');
      break;
    case 'no_location':
      reason = tr(t, 'driverAvailability.reason.no_location', 'No location shared yet');
      break;
    case 'busy':
      reason = active > 0
        ? tr(t, 'driverAvailability.reason.busy_count', 'On a delivery ({{count}} active)', { count: active })
        : tr(t, 'driverAvailability.reason.busy', 'On a delivery');
      break;
    case 'on_break':
      reason = tr(t, 'driverAvailability.reason.on_break', 'On break — not taking orders');
      break;
    case 'inactive':
      reason = tr(t, 'driverAvailability.reason.inactive', 'Deactivated — reactivate in Drivers');
      break;
    default:
      reason = tr(t, 'driverAvailability.reason.offline', 'Offline — app not open');
  }

  const meta = AVAILABILITY_META[state];
  return {
    state,
    assignable: state === 'available' || state === 'no_location' || state === 'busy',
    label: driverStatusLabel(state === 'no_location' ? 'available' : state, t),
    reason,
    bg: meta.bg,
    color: meta.color,
    dot: meta.dot,
    hasLocation,
    stale,
  };
}

/** Longer explanation for drivers that are not on the map yet (Live Map / Dispatch notes). */
export function noLocationHint(t) {
  return tr(
    t,
    'driverAvailability.no_location_hint',
    "These drivers haven't shared a GPS location yet, so they aren't on the map. They appear once the driver app is open with location turned on. Drivers with no location for a while are switched to Offline automatically.",
  );
}

/** Comparator: assignable first (available → no location → busy), then by workload, then name. */
export function compareByAvailability(a, b) {
  const sa = (a._av || classifyDriver(a)).state;
  const sb = (b._av || classifyDriver(b)).state;
  const d = AVAILABILITY_ORDER.indexOf(sa) - AVAILABILITY_ORDER.indexOf(sb);
  if (d) return d;
  const w = (parseInt(a.active_orders, 10) || 0) - (parseInt(b.active_orders, 10) || 0);
  if (w) return w;
  return String(a.full_name || '').localeCompare(String(b.full_name || ''));
}
