/**
 * Shared helpers for the live map control room: coordinates, distances, where a driver is heading,
 * where an order sits on the map, and which orders count as "today" in the company's time zone.
 */
import { parseServerDate, getDisplayTimeZone } from '../../lib/dates';
import { normalizeCountry, COUNTRY_CENTERS } from '../../lib/regions';
import { companyDay } from '../assign/DayField';

/* The main city of each market. lib/regions has the geographic middle of a country, which for a company
   with no address yet can be desert or sea; the map and the sample orders start here instead. */
const CITY_CENTERS = {
  'United Arab Emirates': [25.2048, 55.2708], 'Saudi Arabia': [24.7136, 46.6753], 'Kuwait': [29.3759, 47.9774],
  'Bahrain': [26.2235, 50.5876], 'Oman': [23.5880, 58.3829], 'Qatar': [25.2854, 51.5310], 'Jordan': [31.9539, 35.9106],
  'Egypt': [30.0444, 31.2357], 'Iraq': [33.3152, 44.3661], 'Lebanon': [33.8938, 35.5018], 'United States': [40.7128, -74.0060],
  'United Kingdom': [51.5072, -0.1276], 'India': [19.0760, 72.8777], 'Pakistan': [24.8607, 67.0011], 'Turkey': [41.0082, 28.9784],
  'Morocco': [33.5731, -7.5898], 'Tunisia': [36.8065, 10.1815], 'Argentina': [-34.6037, -58.3816], 'Brazil': [-23.5505, -46.6333],
  'Mexico': [19.4326, -99.1332], 'Germany': [52.5200, 13.4050], 'France': [48.8566, 2.3522], 'Spain': [40.4168, -3.7038],
  'Italy': [41.9028, 12.4964], 'Canada': [43.6532, -79.3832], 'Australia': [-33.8688, 151.2093], 'South Africa': [-26.2041, 28.0473],
  'Nigeria': [6.5244, 3.3792], 'Kenya': [-1.2921, 36.8219], 'Japan': [35.6762, 139.6503], 'South Korea': [37.5665, 126.9780],
  'China': [31.2304, 121.4737], 'Indonesia': [-6.2088, 106.8456], 'Malaysia': [3.1390, 101.6869], 'Philippines': [14.5995, 120.9842],
  'Thailand': [13.7563, 100.5018], 'Singapore': [1.3521, 103.8198],
};

/** The main city of a country, or null when we do not know it */
export function cityCenter(country) {
  return CITY_CENTERS[normalizeCountry(country || '')] || null;
}

/**
 * Where the map opens: the company's own location, else its country's main city, else the middle of its
 * country (zoomed out), else the UAE.
 */
export function startView(country, companyLat, companyLng) {
  if (validGPS(companyLat, companyLng)) return { center: [num(companyLat), num(companyLng)], zoom: 12, exact: true };
  const city = cityCenter(country);
  if (city) return { center: city, zoom: 11, exact: false };
  const middle = COUNTRY_CENTERS[normalizeCountry(country || '')];
  if (middle) return { center: middle, zoom: 6, exact: false };
  return { center: CITY_CENTERS['United Arab Emirates'], zoom: 11, exact: false };
}

/** A number from an API value, or NaN */
export const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));

/** True only for real, non-zero coordinates */
export function validGPS(lat, lng) {
  const la = num(lat), lo = num(lng);
  return Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la !== 0 || lo !== 0);
}

/** Straight-line distance in km */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const PICKUP_PHASE = ['assigned', 'accepted', 'pickup_assigned'];
const DELIVERY_PHASE = ['picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery'];

/**
 * Where a driver from /drivers/live-locations is heading next: the pickup before collection,
 * then the active stop of a multi stop order, then the recipient. null when there is no order or no point.
 */
export function driverDestination(d) {
  if (!d || !d.current_order) return null;
  const s = d.order_status;
  const multi = Number(d.is_multi_stop) === 1 || d.is_multi_stop === true;
  if (PICKUP_PHASE.includes(s) && validGPS(d.pickup_lat, d.pickup_lng)) {
    return { lat: num(d.pickup_lat), lng: num(d.pickup_lng), phase: 'pickup', name: d.sender_name || d.sender_phone_num || '', address: d.sender_address || '' };
  }
  if (DELIVERY_PHASE.includes(s) && multi && validGPS(d.active_stop_lat, d.active_stop_lng)) {
    return {
      lat: num(d.active_stop_lat), lng: num(d.active_stop_lng), phase: 'stop',
      name: d.active_stop_name || '', address: d.active_stop_address || '',
      stopNumber: d.active_stop_number, totalStops: d.total_stops, completedStops: d.completed_stops,
    };
  }
  if (validGPS(d.delivery_lat, d.delivery_lng)) {
    return { lat: num(d.delivery_lat), lng: num(d.delivery_lng), phase: 'delivery', name: d.recipient_name || '', address: d.recipient_address || '' };
  }
  return null;
}

/** Straight-line km from a driver to its destination, or null */
export function driverDistanceKm(d, dest = driverDestination(d)) {
  if (!dest || !validGPS(d.last_lat, d.last_lng)) return null;
  return haversineKm(num(d.last_lat), num(d.last_lng), dest.lat, dest.lng);
}

/**
 * The point an order from GET /dispatch is drawn at: its first open stop, then its first package,
 * then the recipient. Waiting orders that have no drop off point fall back to the pickup.
 */
export function orderPoint(o) {
  if (!o) return null;
  const stops = Array.isArray(o.stops) ? o.stops : [];
  const openStop = stops.find(s => !['delivered', 'failed', 'returned', 'cancelled'].includes(s.status) && validGPS(s.lat ?? s.latitude, s.lng ?? s.longitude));
  if (openStop) return [num(openStop.lat ?? openStop.latitude), num(openStop.lng ?? openStop.longitude)];
  const pkg = (Array.isArray(o.packages) ? o.packages : []).find(p => validGPS(p.lat ?? p.latitude, p.lng ?? p.longitude));
  if (pkg) return [num(pkg.lat ?? pkg.latitude), num(pkg.lng ?? pkg.longitude)];
  if (validGPS(o.recipient_lat, o.recipient_lng)) return [num(o.recipient_lat), num(o.recipient_lng)];
  if (validGPS(o.sender_lat, o.sender_lng)) return [num(o.sender_lat), num(o.sender_lng)];
  return null;
}

/**
 * Where an order leaves from, for the map's From filter: the pickup place id (as a string) when it leaves from
 * one of the company's warehouses, 'merchant' for a merchant's order, 'main' when the company sends it from its
 * main address, 'other' for a company order picked up somewhere else (a walk in order pinned elsewhere: more
 * than 200 m from the main address pin).
 */
export function orderFrom(o, main = null) {
  if (!o) return 'merchant';
  if (o.pickup_warehouse_id != null && o.pickup_warehouse_id !== '') return String(o.pickup_warehouse_id);
  if (o.client_id) return 'merchant';
  if (main && validGPS(main.lat, main.lng) && validGPS(o.sender_lat, o.sender_lng)
    && haversineKm(num(o.sender_lat), num(o.sender_lng), num(main.lat), num(main.lng)) > 0.2) return 'other';
  return 'main';
}

/** Cash to collect on an order (COD amount, plus stop amounts for multi stop), 0 when paid or none */
export function orderCash(o) {
  if (!o) return 0;
  const stops = Array.isArray(o.stops) ? o.stops : [];
  const stopCash = stops.reduce((sum, s) => sum + (Number(s.cod_amount) || 0), 0);
  if (stopCash > 0) return stopCash;
  return o.payment_method === 'cod' ? (Number(o.cod_amount) || 0) : 0;
}

/** YYYY-MM-DD of a server timestamp in the company's time zone */
export function companyDateOf(value) {
  const d = parseServerDate(value);
  if (!d) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: getDisplayTimeZone() || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** True when an order is planned for today, or was created today when it has no planned day */
export function isOrderToday(o) {
  const today = companyDay(0);
  const planned = o.delivery_date ? String(o.delivery_date).slice(0, 10) : '';
  if (planned) return planned === today;
  return companyDateOf(o.scheduled_at || o.created_at) === today;
}

/** Point in polygon (ray casting) on [lat, lng] pairs */
export function pointInPolygon([lat, lng], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

/** "3 min ago" style age of a server timestamp; '' when there is none */
export function timeAgo(value, t) {
  const d = parseServerDate(value);
  if (!d) return '';
  const diff = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (diff < 60) return t('liveMap.seconds_ago', { count: Math.floor(diff) });
  if (diff < 3600) return t('liveMap.minutes_ago', { count: Math.floor(diff / 60) });
  if (diff < 86400) return t('liveMap.hours_ago', { count: Math.floor(diff / 3600) });
  return t('liveMap.days_ago', { count: Math.floor(diff / 86400), defaultValue: '{{count}} d ago' });
}

/** Statuses that GET /dispatch puts in each group */
export const WAITING_STATUSES = ['pending', 'confirmed', 'pickup_assigned'];
/** An order with its own pickup driver who has not collected yet (backend lib/pickup-assignment isSplitOpen) */
const splitOpen = (o) => Number(o.pickup_driver_explicit) === 1 && o.pickup_driver_id != null
  && (o.driver_id == null || String(o.driver_id) !== String(o.pickup_driver_id))
  && (o.pickup_status || 'none') !== 'picked_up';
/** What POST /dispatch/auto-assign-all takes: pending or confirmed, no driver, no open pickup leg */
export const autoAssignable = (o) => ['pending', 'confirmed'].includes(o.status) && !o.driver_id && !splitOpen(o);
