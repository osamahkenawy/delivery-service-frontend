/*
 * Sidebar of the shell, six items for a company (release 1.5a, docs/simplify-2026-11/ALIGN.md, decisions D1 to D5):
 * Work: Pulse (every page's numbers on one page, Nov 13 2026, docs/pulse-2026-11), Dispatch (map, board and list), Live map (its own item again, Nov 22 2026) and Orders (its own page again, owner
 * Nov 12 2026, Figma "Simplify · Orders": this reverses release 1.4a, where Orders folded into Dispatch); Manage: Drivers,
 * Merchants, Cashflow, Reports, Integrations (its own item since Nov 16 2026: owner, "add the integration tab to be in sidebar
 * outside, not in settings, and make it easy for the user to see what we can do"), Settings (the setup pages are its tabs);
 * Help: Support. Drivers keep their own items.
 *
 * Old addresses keep working (App.jsx redirects). The other pages a company can open live under the
 * item they belong to (`children`): the item stays highlighted on them and the
 * shell shows tabs across the top of the page to move between them. Who may
 * open each page still comes from legacyNav.js.
 */
import {
  LayoutDashboard, Package, Route, Map as MapIcon, Truck, Search, Upload,
  RotateCcw, MapPin, Wallet, ScanBarcode, QrCode, Warehouse, LifeBuoy, Activity, Blocks, PackageSearch,
} from 'lucide-react';
import { StoreIcon, SettingsIcon, BarChartIcon } from './icons';
import { allNavItems, canOpen } from './legacyNav';

export const SHELL_GROUPS = [
  {
    key: 'work',
    items: [
      // Pulse: the whole business at a glance, every page's number cards on one page (owner Nov 13 2026, Figma
      // "Simplify · Pulse", docs/pulse-2026-11). First item, but Dispatch stays the start page (App.jsx homeRouteOf)
      // Named Dashboard (owner, Nov 13 2026: "make it Dashboard"), at /dashboard; /pulse redirects there
      { path: '/dashboard', key: 'dashboard', Icon: Activity },
      // Dispatch is the company's start page: map, board and list of every order (release 1.5a, decisions D1 to D3)
      { path: '/dispatch', key: 'dispatch', Icon: Route, badge: 'dispatch' },
      // Live map: the full screen map with drivers, routes and Optimize Route, its own item again (owner, Nov 22 2026: "add
      // live map in big sidebar outside no one will see it here"); it was only behind Dispatch's More menu
      { path: '/live-map', key: 'live_map', Icon: MapIcon },
      // Orders: every order in one table, Shipday's layout (tabs Current, Scheduled, Completed, Incomplete, History)
      { path: '/orders', key: 'orders', Icon: Package },
      // Tracking: find any order and see where it is (owner, Nov 18 2026: "add tracking page and also in sidebar";
      // Figma "Simplify · Tracking", docs/tracking-staff-2026-11). /tracking/:id keeps it lit
      { path: '/tracking', key: 'tracking', Icon: PackageSearch },
      { path: '/driver/dashboard', key: 'driver_home', Icon: LayoutDashboard },
    ],
  },
  {
    // Drivers only (their routes are driver-only)
    key: 'tools',
    items: [
      { path: '/driver/orders', key: 'my_deliveries', Icon: Package },
      { path: '/driver/scan', key: 'scan_shipment', Icon: ScanBarcode },
      { path: '/barcode', key: 'barcode', Icon: QrCode, onlyRoles: ['driver'] },
    ],
  },
  {
    key: 'manage',
    items: [
      { path: '/drivers', key: 'drivers', Icon: Truck },
      // The badge counts sign ups waiting for an OK (release 1.8e, R11: merchants_waiting from /stats/nav-counts)
      { path: '/clients', key: 'merchants', Icon: StoreIcon, badge: 'merchants' },
      // Cashflow: the money pages, one item with tabs (D5), in the design's order (release 2.1a, Figma C0): Overview,
      // Driver cash, Hub cash (the cash box), Merchant payouts, Invoices, Driver pay, All activity (the wallet ledger).
      // The item has its own path (no page; it opens its first tab). Refunds and claims comes with its own page (C8).
      // Credit notes (Nov 22 2026): right after Invoices
      { path: '/cashflow', key: 'cashflow', Icon: Wallet, children: ['/cashflow/overview', '/cod', '/wallet', '/payouts', '/invoices', '/credit-notes', '/driver-earnings', '/cashflow/activity'] },
      { path: '/reports', key: 'reports', Icon: BarChartIcon }, // Performance is the Drivers tab now
      // Integrations: the catalogue at /integrations and each connection's page (/integrations/:id) under one item of its own
      // (owner, Nov 16 2026); the developer page /api-keys opens from its API card and keeps this item lit
      { path: '/integrations', key: 'integrations', Icon: Blocks, alsoMatch: ['/api-keys'] },
      // Settings holds the setup pages (D4): areas, prices, warehouses, messages
      { path: '/settings', key: 'settings', Icon: SettingsIcon, children: ['/zones', '/pricing', '/warehouses', '/notifications'] },
    ],
  },
  {
    key: 'help',
    items: [
      // Tickets to Traseallo's support team (every staff user; the count is tickets waiting on the company)
      { path: '/support', key: 'support', Icon: LifeBuoy, badge: 'support' },
    ],
  },
];

/** Label key per route, for tabs and the command palette (shell.nav.<key>) */
export const ROUTE_KEYS = {
  '/dashboard': 'dashboard',
  '/driver/dashboard': 'driver_home',
  '/orders': 'orders',
  '/dispatch': 'dispatch',
  '/live-map': 'live_map',
  '/drivers': 'drivers',
  '/clients': 'merchants',
  '/driver/orders': 'my_deliveries',
  '/driver/scan': 'scan_shipment',
  '/barcode': 'barcode',
  '/tracking': 'tracking',
  '/shipment-tracking': 'tracking',
  '/bulk-import': 'bulk_import',
  '/returns': 'returns',
  '/warehouses': 'warehouses',
  '/zones': 'zones',
  '/pricing': 'pricing',
  '/cashflow': 'cashflow', // Cashflow (release 1.5a, D5): the sidebar item
  '/cashflow/overview': 'cashflow_overview', // Cashflow's tabs, named as in the design (release 2.1a, Figma C0)
  '/cod': 'driver_cash',
  '/wallet': 'hub_cash', // the cash box (release 1.6d)
  '/payouts': 'payouts',
  '/invoices': 'invoices',
  '/credit-notes': 'credit_notes',
  '/driver-earnings': 'driver_pay',
  '/cashflow/activity': 'all_activity', // the wallet ledger
  '/reports': 'reports',
  '/performance': 'performance',
  '/settings': 'settings',
  '/notifications': 'notifications',
  '/api-keys': 'api_webhooks',
  '/integrations': 'integrations',
  '/support': 'support',
};

const legacyByPath = new Map(allNavItems.map(item => [item.path, item]));

export const matchesPath = (pathname, base) => pathname === base || pathname.startsWith(`${base}/`);

/** Label for a route: the redesign's wording, else today's page name */
export function routeLabel(t, path) {
  const legacy = legacyByPath.get(path);
  // defaultLabel: a page newer than the common.* names (Pulse) reads in English until its strings are merged
  const fallback = legacy ? t(`common.${legacy.labelKey}`, legacy.defaultLabel) : path;
  return t(`shell.nav.${ROUTE_KEYS[path] || path}`, fallback);
}

/**
 * The groups this user sees. Each item gets `routes` (its own page plus the child
 * pages the user may open, in order) and `to` (the first of them).
 */
export function shellNavFor(user) {
  const role = user?.role || 'admin';
  const permitted = user?.permitted_modules;
  const allowed = (path) => {
    const legacy = legacyByPath.get(path);
    return !!legacy && canOpen(legacy, role, permitted);
  };
  return SHELL_GROUPS
    .map(group => ({
      ...group,
      items: group.items
        .filter(item => !item.onlyRoles || item.onlyRoles.includes(role))
        .map(item => {
          const routes = [item.path, ...(item.children || [])].filter(allowed);
          // alsoMatch: pages that keep this item lit without a tab of their own (the developer page under Integrations)
          const match = [...routes, ...(item.alsoMatch || []).filter(allowed)];
          return routes.length ? { ...item, routes, match, to: routes[0] } : null;
        })
        .filter(Boolean),
    }))
    .filter(group => group.items.length > 0);
}

/** The visible item whose pages include `pathname` */
export function activeShellItem(groups, pathname) {
  for (const group of groups) {
    for (const item of group.items) {
      if ((item.match || item.routes).some(route => matchesPath(pathname, route))) return item;
    }
  }
  return null;
}
