/**
 * roleAreas.js: what a role opens, in sidebar words (Team, decisions T3 and T4, Nov 10 2026; docs/simplify-2026-11/TEAM.md).
 *
 * A role is still a list of module keys (roles.modules, read by the menu in legacyNav.js and, since T4, by the
 * server in lib/role-areas.js). People choose sidebar items instead of the old 19 module names: switching an item
 * on adds all of its keys, off removes them. Keys the person didn't touch stay as they were.
 * Admin only pages (Settings, Zones, Pricing, Notifications, Integrations) are never in a team role: custom roles are
 * always dispatcher level and the server refuses those pages to dispatchers.
 */
import { Route, Truck, Wallet } from 'lucide-react';
import { StoreIcon, BarChartIcon } from '../shell/icons';
import { shellNavFor } from '../shell/navConfig';

export const AREAS = [
  { key: 'dispatch', path: '/dispatch', Icon: Route, modules: ['dashboard', 'orders', 'dispatch', 'live-map', 'shipment-tracking', 'bulk-import', 'returns'] },
  { key: 'drivers', path: '/drivers', Icon: Truck, modules: ['drivers'] },
  { key: 'merchants', path: '/clients', Icon: StoreIcon, modules: ['clients'] },
  { key: 'cashflow', path: '/cashflow', Icon: Wallet, modules: ['wallet', 'invoices', 'cod'] }, // the sidebar item (navConfig)
  { key: 'reports', path: '/reports', Icon: BarChartIcon, modules: ['reports', 'performance'] },
];
export const ADMIN_ONLY_PATHS = ['/settings', '/zones', '/pricing', '/notifications', '/api-keys', '/integrations'];
const ADMIN_ONLY_MODULES = ['zones', 'pricing', 'notifications', 'settings', 'integrations'];
const KNOWN = new Set([...AREAS.flatMap(a => a.modules), 'barcode']);

export const parseModules = (m) => (Array.isArray(m) ? m : typeof m === 'string' ? (() => { try { return JSON.parse(m) || []; } catch { return []; } })() : []);
/** The module list a team role may hold (same rule as the server's cleanTeamModules) */
export const cleanModules = (m) => [...new Set(parseModules(m).map(String))].filter(k => KNOWN.has(k) && !ADMIN_ONLY_MODULES.includes(k));
export const hasArea = (modules, area) => area.modules.some(m => modules.includes(m));
export function setArea(modules, area, on) {
  const s = new Set(modules);
  for (const m of area.modules) { if (on) s.add(m); else s.delete(m); }
  return [...s];
}
export const areaCount = (modules) => AREAS.filter(a => hasArea(modules, a)).length;

/** A role row is the Admin role (everything) */
export const isAdminRole = (role) => role?.slug === 'admin';

/**
 * The menu someone with this role gets after signing in: the real shell menu (navConfig.shellNavFor), so the preview
 * can't drift from it. Returns the company items, each with `visible` and its visible pages (`routes`).
 */
export function menuFor(role) {
  const admin = isAdminRole(role);
  const modules = admin ? null : cleanModules(role?.modules);
  const user = admin ? { role: 'admin' } : { role: 'dispatcher', permitted_modules: modules };
  const seen = new Map();
  for (const g of shellNavFor(user)) for (const item of g.items) seen.set(item.path, item);
  const all = shellNavFor({ role: 'admin' }).flatMap(g => g.items);
  // full: how many pages the item has for an admin (an item's own path may not be a page: Cashflow, release 1.6d)
  return all.map(item => ({ ...item, full: item.routes.length, visible: seen.has(item.path), routes: seen.get(item.path)?.routes || [] }));
}

/** Plain lines for the preview: what the person can and can't do (i18n keys under team.can / team.cant) */
export function abilities(role) {
  if (isAdminRole(role)) {
    return { can: ['admin_everything', 'admin_pay', 'admin_team'], cant: [] };
  }
  const m = cleanModules(role?.modules);
  const on = Object.fromEntries(AREAS.map(a => [a.key, hasArea(m, a)]));
  const can = [], cant = [];
  for (const a of AREAS) (on[a.key] ? can : cant).push(a.key);
  if (on.cashflow) cant.unshift('pay');
  cant.push('settings', 'team');
  return { can, cant, cashOnDispatch: on.dispatch && !on.cashflow };
}

/** A slug for a new role's name (the server wants one); names in other scripts get a short code */
export function slugFor(name, taken = []) {
  let base = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (!base || ['admin', 'dispatcher', 'driver', 'client'].includes(base)) base = `role-${Date.now().toString(36)}`;
  let slug = base, i = 2;
  while (taken.includes(slug)) slug = `${base}-${i++}`;
  return slug;
}
