import {
  HomeSimple, Package, DeliveryTruck, Map, User, MapPin,
  DollarCircle, Bell, Wallet, Page, StatsUpSquare, Settings,
  Network, Upload, RefreshDouble, CreditCard, Medal, Search, QrCode, ScanBarcode, Building, HeadsetHelp, Activity
} from 'iconoir-react';

/*
 * Every staff/driver page with who may open it. The sidebar (shell/navConfig.js)
 * groups these as the redesign shows; the visibility rules stay here so the
 * Dashboard 2.0 preview (v2/shell) and the command palette read the same list.
 */

export const iconMap = {
  'dashboard':        HomeSimple,
  'pulse':            Activity,
  'orders':           Package,
  'drivers':          DeliveryTruck,
  'dispatch':         Map,
  'live-map':         Map,
  'barcode':          QrCode,
  'driver-scan':      ScanBarcode,
  'my-deliveries':    Package,
  'driver-dashboard': HomeSimple,
  'my-orders':        Package,
  'clients':          User,
  'zones':            MapPin,
  'pricing':          DollarCircle,
  'notifications':    Bell,
  'wallet':           Wallet,
  'invoices':         Page,
  'reports':          StatsUpSquare,
  'settings':         Settings,
  'api-keys':         Network,
  'shipment-tracking': Search,
  'bulk-import':      Upload,
  'returns':          RefreshDouble,
  'warehouses':       Building,
  'cod':              CreditCard,
  'performance':      Medal,
  'support':          HeadsetHelp,
};

/*
 * ═══════════════════════════════════════════════════════════
 * ROLE-BASED NAVIGATION
 *
 * Each nav item has a `roles` array defining who can see it.
 * Roles: admin, dispatcher (staff), driver
 *
 * Admin        → Full access to everything
 * Dispatcher   → Operations + Finance (no config/system)
 * Driver       → Only driver-specific pages
 * ═══════════════════════════════════════════════════════════
 */

export const navSections = [
  /* ── MAIN ─────────────────────────────────────────── */
  {
    titleKey: 'main',
    items: [
      { path: '/dashboard',          labelKey: 'dashboard',       iconKey: 'pulse',            moduleKey: 'dashboard',         roles: ['admin', 'dispatcher'] },
      { path: '/driver/dashboard',   labelKey: 'driver_home',     iconKey: 'driver-dashboard', moduleKey: 'driver-dashboard',  roles: ['driver'] },
    ]
  },
  /* ── OPERATIONS ───────────────────────────────────── */
  {
    titleKey: 'operations',
    items: [
      { path: '/orders',             labelKey: 'orders',          iconKey: 'orders',           moduleKey: 'orders',            roles: ['admin', 'dispatcher'] },
      { path: '/clients',            labelKey: 'clients',         iconKey: 'clients',          moduleKey: 'clients',           roles: ['admin', 'dispatcher'] },
      { path: '/drivers',            labelKey: 'drivers',         iconKey: 'drivers',          moduleKey: 'drivers',           roles: ['admin', 'dispatcher'] },
      { path: '/dispatch',           labelKey: 'dispatch',        iconKey: 'dispatch',         moduleKey: 'dispatch',          roles: ['admin', 'dispatcher'] },
      { path: '/live-map',           labelKey: 'livemap',         iconKey: 'live-map',         moduleKey: 'live-map',          roles: ['admin', 'dispatcher'] },
      // The Tracking page (Nov 18 2026; /shipment-tracking redirects here): the Shipment tracking module, which every
      // admin, dispatcher and team role with the Dispatch area already holds
      { path: '/tracking',           labelKey: 'tracking',        iconKey: 'shipment-tracking', moduleKey: 'shipment-tracking', roles: ['admin', 'dispatcher'] },
      { path: '/bulk-import',        labelKey: 'bulk_import',     iconKey: 'bulk-import',      moduleKey: 'bulk-import',       roles: ['admin', 'dispatcher'] },
      { path: '/returns',            labelKey: 'returns',         iconKey: 'returns',          moduleKey: 'returns',           roles: ['admin', 'dispatcher'] },
      // (part of the orders module: every role that may open Orders may open it)
      { path: '/warehouses',         labelKey: 'warehouses',      iconKey: 'warehouses',       moduleKey: 'orders',            roles: ['admin', 'dispatcher'] },
    ]
  },
  /* ── DRIVER TOOLS ─────────────────────────────────── */
  {
    titleKey: 'tools',
    items: [
      { path: '/driver/orders',      labelKey: 'my_deliveries',   iconKey: 'my-deliveries',    moduleKey: 'my-deliveries',     roles: ['driver'] },
      { path: '/driver/scan',        labelKey: 'scan_shipment',   iconKey: 'driver-scan',      moduleKey: 'driver-scan',       roles: ['driver'] },
      { path: '/barcode',            labelKey: 'barcode',         iconKey: 'barcode',          moduleKey: 'barcode',           roles: ['admin', 'dispatcher', 'driver'] },
    ]
  },
  /* ── CONFIGURATION (admin-only) ───────────────────── */
  {
    titleKey: 'config',
    items: [
      { path: '/zones',              labelKey: 'zones',           iconKey: 'zones',            moduleKey: 'zones',             roles: ['admin'] },
      { path: '/pricing',            labelKey: 'pricing',         iconKey: 'pricing',          moduleKey: 'pricing',           roles: ['admin'] },
    ]
  },
  /* ── FINANCE ──────────────────────────────────────── */
  {
    titleKey: 'finance',
    items: [
      { path: '/driver-earnings',    labelKey: 'driver_earnings', iconKey: 'wallet',           moduleKey: 'wallet',            roles: ['admin'] },
      { path: '/wallet',             labelKey: 'wallet',          iconKey: 'wallet',           moduleKey: 'wallet',            roles: ['admin', 'dispatcher'] },
      { path: '/invoices',           labelKey: 'invoices',        iconKey: 'invoices',         moduleKey: 'invoices',          roles: ['admin', 'dispatcher'] },
      { path: '/credit-notes',       labelKey: 'credit_notes',    iconKey: 'invoices',         moduleKey: 'invoices',          roles: ['admin', 'dispatcher'], defaultLabel: 'Credit notes' },
      { path: '/cod',                labelKey: 'cod_reconciliation', iconKey: 'cod',            moduleKey: 'cod',               roles: ['admin', 'dispatcher'] },
      { path: '/payouts',            labelKey: 'merchant_payouts', iconKey: 'cod',              moduleKey: 'cod',               roles: ['admin', 'dispatcher'] },
      // Cashflow's Overview and All activity tabs (release 2.1a, Figma C0 and C1)
      { path: '/cashflow/overview',  labelKey: 'cashflow_overview', iconKey: 'wallet',          moduleKey: 'wallet',            roles: ['admin', 'dispatcher'] },
      { path: '/cashflow/activity',  labelKey: 'all_activity',    iconKey: 'wallet',           moduleKey: 'wallet',            roles: ['admin', 'dispatcher'] },
    ]
  },
  /* ── ANALYTICS ────────────────────────────────────── */
  {
    titleKey: 'analytics',
    items: [
      { path: '/reports',            labelKey: 'reports',         iconKey: 'reports',          moduleKey: 'reports',           roles: ['admin', 'dispatcher'] },
      { path: '/performance',        labelKey: 'performance',     iconKey: 'performance',      moduleKey: 'performance',       roles: ['admin', 'dispatcher'] },
    ]
  },
  /* ── SYSTEM (admin-only) ──────────────────────────── */
  {
    titleKey: 'system',
    items: [
      { path: '/notifications',      labelKey: 'notifications',   iconKey: 'notifications',    moduleKey: 'notifications',     roles: ['admin'] },
      { path: '/settings',           labelKey: 'settings',        iconKey: 'settings',         moduleKey: 'settings',          roles: ['admin'] },
      { path: '/api-keys',           labelKey: 'integrations',    iconKey: 'api-keys',         moduleKey: 'integrations',      roles: ['admin'] },
      // The integrations catalogue (release I1): stores, messages, API; the same module and roles as the developer page
      { path: '/integrations',       labelKey: 'integrations',    iconKey: 'api-keys',         moduleKey: 'integrations',      roles: ['admin'] },
      // Support tickets: every staff user, whatever modules their role has (`always`)
      { path: '/support',            labelKey: 'support',         iconKey: 'support',          moduleKey: 'support',           roles: ['admin', 'dispatcher'], always: true },
    ]
  },
];

/**
 * Filter nav sections based on user's permitted modules (dynamic roles).
 * If permittedModules is null/undefined → unrestricted (show all for that legacy role).
 * If permittedModules is an array → show only items whose moduleKey is included.
 * Falls back to legacy role-based filtering when no permittedModules.
 */
export function getNavForRole(role, permittedModules) {
  return navSections
    .map(section => ({
      ...section,
      items: section.items.filter(item => canOpen(item, role, permittedModules)),
    }))
    .filter(section => section.items.length > 0);
}

/** One page's visibility: the module list when the user has one, else the role (super admins as admins) */
export function canOpen(item, role, permittedModules) {
  if (item.always) return item.roles.includes(role === 'super_admin' ? 'admin' : role);
  // A driver only page (its route is DriverRoute) never shows for office staff, whatever the module list says (Nov 13 2026:
  // an admin whose role listed the driver modules saw Home, My deliveries and Scan shipment, which refuse them)
  if (item.roles.length === 1 && item.roles[0] === 'driver' && role !== 'driver') return false;
  if (Array.isArray(permittedModules)) return permittedModules.includes(item.moduleKey);
  return item.roles.includes(role === 'super_admin' ? 'admin' : role);
}

export const allNavItems = navSections.flatMap(s => s.items);
