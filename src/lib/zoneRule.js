/**
 * zoneRule.js — the company's zone rule (Settings › Automation) where staff assign by hand. They can
 * give an order to anyone: the rule only lists the order's zone first and warns about other zones. A driver with no
 * zone works in every zone (Nov 18 2026, as the backend's lib/auto-assign.js: the nearest wins), so they rank with the
 * order's zone.
 * rule = { mode, zone_ids } from the server. A deactivated zone counts as no zone, as in the
 * backend's lib/auto-assign.js. Off, or an order with no zone: pickers stay as they are.
 */
const isLive = (rule, zoneId) => zoneId != null && !!rule.zone_ids?.includes(zoneId);

/** A driver's zones, the main one first (several per driver since Nov 17 2026: zone_ids from the server, else zone_id) */
export const driverZoneIds = (driver) => (driver?.zone_id == null ? []
  : Array.isArray(driver.zone_ids) ? driver.zone_ids : [driver.zone_id]);

/** "+2 more" when the driver has other zones besides the main one, else '' */
export function zoneMore(driver, t) {
  const n = driverZoneIds(driver).length - 1;
  return n > 0 ? t('zoneFilter.more', { count: n, defaultValue: '+{{count}} more' }) : '';
}

/** "Marina", or "Marina +2 more" when the driver has other zones too; '' with no zone */
export const zoneLabel = (driver, t) => (driver?.zone_name ? [driver.zone_name, zoneMore(driver, t)].filter(Boolean).join(' ') : '');

/** 'zone', 'any' (the driver has no zone), 'other', or null when the rule says nothing about this order */
export function zoneFit(driver, order, rule) {
  if (!rule || rule.mode === 'off' || !order || !isLive(rule, order.zone_id)) return null;
  const live = driverZoneIds(driver).filter(z => isLive(rule, z));
  if (!live.length) return 'any';
  return live.includes(order.zone_id) ? 'zone' : 'other';
}

const RANK = { zone: 0, any: 0, other: 2 };

/** Comparator: the order's zone first. Stable, so each group keeps the order it had. */
export const byZoneFit = (order, rule) => (a, b) => (RANK[zoneFit(a, order, rule)] ?? 0) - (RANK[zoneFit(b, order, rule)] ?? 0);
