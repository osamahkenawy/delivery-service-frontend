/*
 * Dashboard 2.0 sidebar (SPEC §3.1): 7 items plus the admin "Setup" group.
 *
 * Until each 2.0 page exists, an item opens today's page for that job
 * (Customers → /clients, Money → /cod, Areas & prices → /zones). `match`
 * lists every current route that now lives under the item, so the right
 * item stays active and the old pages are still reachable from it.
 * Visibility uses the same module keys and role fallback as today's sidebar.
 */
import { House, Package, Route, Truck, Store, Wallet, ChartColumn, Map, Settings } from 'lucide-react';

export const V2_NAV = [
  { key: 'home',      label: 'Home',           Icon: House,       to: '/dashboard', match: ['/dashboard', '/home'],                                   modules: ['dashboard'],                    roles: ['admin', 'dispatcher'] },
  { key: 'orders',    label: 'Orders',         Icon: Package,     to: '/orders',    match: ['/orders', '/bulk-import', '/returns', '/shipment-tracking', '/barcode'], modules: ['orders'], roles: ['admin', 'dispatcher'] },
  { key: 'dispatch',  label: 'Dispatch',       Icon: Route,       to: '/dispatch',  match: ['/dispatch', '/live-map'],                                modules: ['dispatch', 'live-map'],         roles: ['admin', 'dispatcher'] },
  { key: 'drivers',   label: 'Drivers',        Icon: Truck,       to: '/drivers',   match: ['/drivers'],                                              modules: ['drivers'],                      roles: ['admin', 'dispatcher'] },
  { key: 'customers', label: 'Customers',      Icon: Store,       to: '/clients',   match: ['/clients', '/customers'],                                modules: ['clients'],                      roles: ['admin', 'dispatcher'] },
  { key: 'money',     label: 'Money',          Icon: Wallet,      to: '/cod',       match: ['/cod', '/wallet', '/invoices', '/driver-earnings', '/money'], modules: ['cod', 'wallet', 'invoices'], roles: ['admin', 'dispatcher'] },
  { key: 'reports',   label: 'Reports',        Icon: ChartColumn, to: '/reports',   match: ['/reports', '/performance'],                              modules: ['reports', 'performance'],       roles: ['admin', 'dispatcher'] },
  { key: 'areas',     label: 'Areas & prices', Icon: Map,         to: '/zones',     match: ['/zones', '/pricing', '/areas'],                          modules: ['zones', 'pricing'],             roles: ['admin'], group: 'setup' },
  { key: 'settings',  label: 'Settings',       Icon: Settings,    to: '/settings',  match: ['/settings', '/notifications', '/api-keys', '/integrations'],              modules: ['settings', 'integrations', 'notifications'], roles: ['admin'], group: 'setup' },
];

const startsWithPath = (pathname, base) => pathname === base || pathname.startsWith(`${base}/`);

export function navForUser(user) {
  const role = user?.role || 'admin';
  const permitted = user?.permitted_modules;
  return V2_NAV.filter((item) => {
    // Setup is admin-only whatever the module list says (the routes are AdminRoute)
    if (item.group === 'setup' && !['admin', 'super_admin'].includes(role)) return false;
    if (Array.isArray(permitted)) return item.modules.some((m) => permitted.includes(m));
    return item.roles.includes(role) || role === 'super_admin';
  });
}

export function activeNavKey(pathname) {
  const item = V2_NAV.find((i) => i.match.some((base) => startsWithPath(pathname, base)));
  return item?.key || null;
}
