import { Routes, Route, Navigate, useParams, useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect, useContext, lazy, Suspense } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import Loader from './components/Loader';
import UpgradeListener from './components/dashboard/UpgradeListener';
import TrialExpiredModal from './components/dashboard/TrialExpiredModal';
import { isV2Enabled } from './v2/uiVersion';
import { useTrackingPageViews } from './lib/tracking';
import CookieConsent from './components/CookieConsent';
import { setDisplayTimeZone } from './lib/dates';
import { merchantSignOut } from './lib/api';
import { noteSignedOut } from './lib/authSession';

// Dashboard 2.0 preview (?ui=v2). Lazy, so the current UI never downloads it.
const V2Layout = lazy(() => import('./v2/shell/V2Layout'));
const V2Home = lazy(() => import('./v2/pages/Home'));
const V2Orders = lazy(() => import('./v2/pages/Orders'));

// Delivery Platform Pages
import LoginPage from './pages/LoginPage';
import ResetPassword from './pages/ResetPassword';
import SignupPage from './pages/SignupPage';
import VerifyEmail from './pages/VerifyEmail';
import { shellNavFor } from './components/shell/navConfig';
// pages/Orders.jsx (the old orders page and its 4 step form) retired in release 1.5c: the List view and the New order sheet do it
// The order page is the Dispatch order panel now (pages/OrderDetail.jsx, embedded); /orders/:id redirects
function OrderToDispatch() {
  const { id } = useParams();
  return <Navigate to={`/dispatch?order=${encodeURIComponent(id)}`} replace />;
}
function ReturnsToDispatch() {
  const [sp] = useSearchParams();
  const p = new URLSearchParams(sp);
  p.set('dtab', 'returns');
  return <Navigate to={`/dispatch?${p}`} replace />;
}
// The old Shipment tracking address opens the Tracking page (Nov 18 2026) with what it had searched for
function ShipmentTrackingToTracking() {
  const [sp] = useSearchParams();
  const q = sp.get('q') || sp.get('tracking') || sp.get('search') || '';
  return <Navigate to={`/tracking${q ? `?q=${encodeURIComponent(q)}` : ''}`} replace />;
}
// pages/Imports.jsx and pages/BulkImport.jsx (the Bulk import page) retired in release 1.5d (ALIGN.md step 3): the
// Import window in Dispatch does it all now, packages grouped by reference and printed barcodes too. Old links keep their tab.
const IMPORT_TABS = ['orders', 'merchants', 'drivers', 'history', 'balances'];
function ImportToDispatch() {
  const [sp] = useSearchParams();
  const tab = IMPORT_TABS.includes(sp.get('tab')) ? sp.get('tab') : 'orders';
  return <Navigate to={`/dispatch?import=${tab}`} replace />;
}
import Drivers from './pages/Drivers';
import Dispatch from './pages/Dispatch';
// Pulse: the whole business at a glance, the number cards of every page on one page (owner Nov 13 2026, docs/pulse-2026-11)
import Pulse from './pages/Pulse';
// Orders is its own page again, apart from Dispatch (owner, Nov 12 2026; Figma "Simplify · Orders"): this reverses
// release 1.4a, where /orders opened Dispatch's List view. Old links (?new=, ?highlight=, ?status=) are read there.
import OrdersPage from './pages/OrdersPage';
// Tracking: find any order and see where it is, its own sidebar item (owner, Nov 18 2026; docs/tracking-staff-2026-11)
import Tracking from './pages/Tracking';
import Clients from './pages/Clients';
import ClientStatement from './pages/ClientStatement';
import DriverStatement from './pages/DriverStatement';
import Zones from './pages/Zones';
import Pricing from './pages/Pricing';
import TrackingPublic from './pages/TrackingPublic';
import JoinDriver from './pages/JoinDriver';
import Notifications from './pages/Notifications';
import Wallet from './pages/Wallet';
import CashBox from './pages/CashBox';
import HubCash from './pages/HubCash';
import CashflowOverview from './pages/CashflowOverview';
import Invoices from './pages/Invoices';
import PeriodInvoices from './pages/PeriodInvoices';
import CreditNotes from './pages/CreditNotes';
import DriverEarnings from './pages/DriverEarnings';
import DriverPay from './pages/DriverPay';
import Reports from './pages/reports/ReportsPage';
import LiveMap from './pages/LiveMap';
import Barcode from './pages/Barcode';
import DriverScan from './pages/DriverScan';
import DriverDashboard from './pages/DriverDashboard';
import DriverHome from './pages/DriverHome';
import Settings from './pages/Settings';
import Integrations from './pages/Integrations';
import IntegrationsHub from './pages/IntegrationsHub';
import ConnectAi from './pages/ConnectAi';
import AiApps from './pages/AiApps';
import { pendingConnect, stashConnect, knownBrowser, markKnownBrowser } from './lib/mcpConnect';
import IntegrationPage from './pages/IntegrationPage';
import Warehouses from './pages/Warehouses';
import Support from './pages/Support';
import SupportTicket from './pages/SupportTicket';
// pages/Returns.jsx is Dispatch's Returns tab now (release 1.5b)
import CODReconciliation from './pages/CODReconciliation';
import DriverCash from './pages/DriverCash';
import MerchantPayouts from './pages/MerchantPayouts';
import TeamMemberNew from './pages/TeamMemberNew';

// Super Admin Pages
import SuperAdminLogin from './pages/SuperAdmin/SuperAdminLogin';
import SuperAdminLayout from './pages/SuperAdmin/SuperAdminLayout';
import SuperAdminAnnouncements from './pages/SuperAdmin/SuperAdminAnnouncements';
import SuperAdminEmailTemplates from './pages/SuperAdmin/SuperAdminEmailTemplates';
import SuperAdminTicketDetail from './pages/SuperAdmin/SuperAdminTicketDetail';
import SuperAdminOnboarding from './pages/SuperAdmin/SuperAdminOnboarding';
import SuperAdminVacancies from './pages/SuperAdmin/SuperAdminVacancies';
import SuperAdminLegalPages from './pages/SuperAdmin/SuperAdminLegalPages';
import SuperAdminDriverApplications from './pages/SuperAdmin/SuperAdminDriverApplications';
// Super admin console (docs/super-admin-2026-11, Figma page "Super admin")
import SAHome from './pages/SuperAdmin/console/Home';
import SACompanies from './pages/SuperAdmin/console/Companies';
import SACompanyProfile from './pages/SuperAdmin/console/CompanyProfile';
import SAOrders from './pages/SuperAdmin/console/Orders';
import SAInbox from './pages/SuperAdmin/console/Inbox';
import SABilling from './pages/SuperAdmin/console/Billing';
import SASystem from './pages/SuperAdmin/console/SystemPage';
import SAHub from './pages/SuperAdmin/console/Hub';
import ImpersonationBanner from './components/ImpersonationBanner';

// Merchant Portal Pages
import ClientLogin from './pages/ClientPortal/ClientLogin';
import ClientRegister from './pages/ClientPortal/ClientRegister';
import ClientVerifyEmail from './pages/ClientPortal/ClientVerifyEmail';
import ClientResetPassword from './pages/ClientPortal/ClientResetPassword';
import ClientLayout from './pages/ClientPortal/ClientLayout';
import ClientForcePassword from './pages/ClientPortal/ClientForcePassword';
import ClientWaiting, { openWhileWaiting } from './pages/ClientPortal/ClientWaiting';
import ClientDashboard from './pages/ClientPortal/ClientDashboard';
import ClientOrders from './pages/ClientPortal/ClientOrders';
import ClientOrderDetail from './pages/ClientPortal/ClientOrderDetail';
import ClientCreateOrder from './pages/ClientPortal/ClientCreateOrder';
import ClientBulkImport from './pages/ClientPortal/ClientBulkImport';
import ClientBarcodes from './pages/ClientPortal/ClientBarcodes';
import ClientTracking from './pages/ClientPortal/ClientTracking';
import ClientInvoices from './pages/ClientPortal/ClientInvoices';
import ClientPortalStatement from './pages/ClientPortal/ClientStatement';
import ClientWallet from './pages/ClientPortal/ClientWallet';
import ShopAiApps from './pages/ClientPortal/ShopAiApps';
import ClientAddresses from './pages/ClientPortal/ClientAddresses';
import ClientSettings from './pages/ClientPortal/ClientSettings';
import ClientAnalytics from './pages/ClientPortal/ClientAnalytics';

// Components
import Layout from './components/Layout';

// Auth Context — defined in its own module to break the circular import
// (pages import AuthContext from here, and we import the pages above).
// The direct `export … from` form lets Rollup create a live binding that
// resolves to the real definition without re-entering this module.
export { AuthContext } from './context/AuthContext';
import { AuthContext } from './context/AuthContext';

/* Route wrappers live at module level, not inside App: a component defined in App's body is a new
   type on every App render, so React unmounted and remounted the whole layout and page each time
   (every navigation, once the page-view hook below made App re-render on route changes). That reset
   the page's state (?new=1 opened the order wizard, then clearing the param remounted it closed),
   re-ran every list's loading skeleton and reconnected the live socket ("Connecting…"). */
const roleOf = (user) => ({ isDriver: user?.role === 'driver', isClient: user?.role === 'client' });
// A company's start page is Dispatch (release 1.5a, D1), or the first menu page a role may open. Pulse is the first menu
// item (Nov 13 2026) but not the start page: Dispatch stays it (docs/pulse-2026-11/CONTRACT.md §2; the owner may change it)
const homeRouteOf = (user) => {
  const { isDriver, isClient } = roleOf(user);
  if (isClient) return '/merchant/dashboard';
  if (isDriver) return '/driver/dashboard';
  const items = shellNavFor(user).flatMap(g => g.items);
  // The first item the person can open: the Dashboard for staff (owner Nov 13 2026: "once i open the system it should go to
  // dashboard"; this replaces decision D1, Dispatch as the start page)
  return items[0]?.to || '/dispatch';
};

/** Staff pages use the 2.0 shell while the preview is on; `v2` is the page's 2.0 version, if built */
function Shell({ children, v2 }) {
  const { user } = useContext(AuthContext);
  const { isDriver, isClient } = roleOf(user);
  const v2On = isV2Enabled() && !isDriver && !isClient;
  return v2On
    ? (
      <Suspense fallback={<Loader />}>
        <V2Layout page={v2 ? 'v2' : 'legacy'}>{v2 ? <Suspense fallback={null}>{v2}</Suspense> : children}</V2Layout>
      </Suspense>
    )
    : <Layout>{children}</Layout>;
}

/** Any authenticated user */
function PrivateRoute({ children }) {
  const { user } = useContext(AuthContext);
  return user ? <Shell>{children}</Shell> : <Navigate to="/login" />;
}

/** Admin + Dispatcher (staff). Drivers get redirected. */
function StaffRoute({ children, v2 }) {
  const { user } = useContext(AuthContext);
  const { isDriver, isClient } = roleOf(user);
  if (!user) return <Navigate to="/login" />;
  if (isDriver) return <Navigate to="/driver/dashboard" />;
  if (isClient) return <Navigate to="/merchant/dashboard" />;
  return <Shell v2={v2}>{children}</Shell>;
}

/** /connect: the Allow screen for an AI app (Traseallo MCP). Signed out, the request waits in this tab and the person signs in first,
 *  or, on a browser that has never signed in to Traseallo, signs up first (Nov 29 2026); both pages show the Claude banner */
function ConnectRoute() {
  const { user } = useContext(AuthContext);
  const [sp] = useSearchParams();
  if (!user) { stashConnect(sp.get('r')); return <Navigate to={knownBrowser() ? '/login' : '/signup'} replace />; }
  return <ConnectAi />;
}

/** After a sign in, an AI app's request that was waiting in this tab opens again (lib/mcpConnect.js, 15 minutes). The sign in page
 *  sends the person to their start page in the same moment, so this runs again there; the Allow screen drops the request once it
 *  has loaded it, which ends the trips back (Nov 27 2026: dropping it here sent people to the Dashboard instead) */
function ConnectResume() {
  const { user } = useContext(AuthContext);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => { if (user) markKnownBrowser(); }, [user]);
  useEffect(() => {
    if (!user || pathname === '/connect') return;
    const p = pendingConnect();
    if (p) navigate(`/connect?r=${p.r}`, { replace: true });
  }, [user, pathname, navigate]);
  return null;
}

/** Admin only. Dispatchers & drivers get redirected. */
function AdminRoute({ children }) {
  const { user } = useContext(AuthContext);
  if (!user) return <Navigate to="/login" />;
  if (user.role !== 'admin' && user.role !== 'super_admin') return <Navigate to={homeRouteOf(user)} />;
  return <Shell>{children}</Shell>;
}

/** Merchant (client) only */
function MerchantRoute({ children }) {
  const { user } = useContext(AuthContext);
  const { pathname } = useLocation();
  if (!user) return <Navigate to="/merchant/login" />;
  if (!roleOf(user).isClient) return <Navigate to={homeRouteOf(user)} />;
  // A password the courier set: the merchant chooses their own before anything else
  if (user.must_change_password) return <ClientForcePassword />;
  // A sign up waiting for the courier's OK (release 1.8e, R25): every page but Addresses and Settings is the waiting
  // page. The approval comes with the session; ClientLayout follows GET /client-portal/profile and opens the rest once OK'd
  const waiting = user.approval === 'pending' && !openWhileWaiting(pathname);
  return <ClientLayout>{waiting ? <ClientWaiting /> : children}</ClientLayout>;
}

/** Meta PageView on route changes. Its own component so App itself doesn't re-render on navigation. */
function PageViewTracker() {
  useTrackingPageViews();
  return null;
}

/** /driver-earnings: Driver pay by the week (C7, release 2.1f-a); the old tabs with ?view=old or ?tab= (the Drivers page's
 *  statement and closing links), and when the server has no week */
function DriverPayRoute() {
  const [sp] = useSearchParams();
  return sp.get('view') === 'old' || sp.get('tab') ? <DriverEarnings /> : <DriverPay fallback={<DriverEarnings />} />;
}

/** /invoices: one invoice per merchant per week or month (C6, release 2.1e-a); the per order invoices with ?view=orders
 *  (and when the server has no period invoices) */
function InvoicesRoute() {
  const [sp] = useSearchParams();
  return sp.get('view') === 'orders' ? <Invoices /> : <PeriodInvoices fallback={<Invoices />} />;
}

/** /wallet: Hub cash (C3), or one hub's cash box with ?hub=<id> (release 2.1c, D98) */
function HubCashRoute() {
  const [sp] = useSearchParams();
  const hub = sp.get('hub');
  return hub != null ? <CashBox key={hub} hub={hub} /> : <HubCash />;
}

/** /super-admin/tenants/:id → the company profile (old links in emails and bookmarks) */
function SARedirectCompany() {
  const { id } = useParams();
  return <Navigate to={`/super-admin/companies/${id}`} replace />;
}

function App() {
  const [user, setUser] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [loading, setLoading] = useState(true);
  // Dates on every screen in the company's time zone (Settings › General)
  setDisplayTimeZone(tenant?.timezone);

  useEffect(() => {
    checkSession();
  }, []);

  const checkSession = async () => {
    const token = localStorage.getItem('crm_token');
    if (!token) {
      setLoading(false);
      return;
    }

    // 8s budget for the whole check. Aborting the fetches (instead of racing a
    // rejecting timer promise) leaves no stray rejection behind — the old timer
    // fired on every page load and surfaced as an uncaught "Session check timeout".
    const API_URL = import.meta.env.VITE_API_URL || '/api';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let leaving = false; // a refused merchant session goes to the merchant login page (merchantSignOut)
    const getSession = async (path) => {
      const res = await fetch(`${API_URL}${path}`, {
        headers: { 'Authorization': `Bearer ${token}` },
        credentials: 'include',
        signal: controller.signal,
      });
      // Server down / proxy error: we can't tell whether the session is valid
      if (res.status >= 500) throw new Error(`Session check failed (${res.status})`);
      // Any other reply is the API's answer — one that isn't JSON (e.g. a proxy's HTML 4xx page)
      // counts as "not a valid session", same as a JSON rejection
      return res.json().catch(err => {
        if (err.name === 'AbortError') throw err; // timed out mid-body → still "unknown"
        return { success: false };
      });
    };

    try {
      // Try admin session first, then client session
      let data = await getSession('/auth/session');
      if (!data?.success || !data?.data) {
        data = await getSession('/client-portal/auth/session');
      }

      if (data?.success && data?.data) {
        setUser(data.data);
        setTenant(data.data.tenant);
        localStorage.setItem('crm_user', JSON.stringify(data.data));
        if (data.data.tenant) {
          localStorage.setItem('crm_tenant', JSON.stringify(data.data.tenant));
        }
      } else {
        // A merchant the courier deactivated or declined, or whose email isn't confirmed (release 1.8e), opening a portal
        // page: the merchant login page says why in the company's look, as after a refused portal call (lib/api.js
        // merchantSignOut). The page is leaving, so the loader stays up instead of MerchantRoute's own bare redirect
        const portalPage = /^\/merchant\/(?!login|forgot-password|register|verify-email|reset-password)/.test(window.location.pathname);
        if (portalPage && merchantSignOut(data)) { leaving = true; return; }
        // A sign up the courier declined, on any other page: the merchant login page says so when they get there
        if (data?.code === 'MERCHANT_DECLINED') {
          try { sessionStorage.setItem('merchant_declined', JSON.stringify({ company: data.company || null, phone: data.phone || null })); } catch { /* ignore */ }
        }
        // The API rejected the token — force a fresh login (an ended session: the login page says why)
        if (data?.code === 'SESSION_EXPIRED') noteSignedOut(data.reason);
        localStorage.removeItem('crm_token');
        localStorage.removeItem('crm_user');
        localStorage.removeItem('crm_tenant');
      }
    } catch (error) {
      // Timeout (AbortError) / network (TypeError) / 5xx: the session is unknown, not invalid.
      // Keep the token and fall back to the cached user rather than logging out;
      // any API call made with a bad token still gets a 401 and redirects to login.
      console.warn('Session check did not complete:', error.name === 'AbortError' ? 'timed out' : error.message);
      try {
        const cachedUser = JSON.parse(localStorage.getItem('crm_user') || 'null');
        if (cachedUser) {
          setUser(cachedUser);
          setTenant(cachedUser.tenant || JSON.parse(localStorage.getItem('crm_tenant') || 'null'));
        }
      } catch { /* corrupt cache — stay logged out for this load */ }
    } finally {
      clearTimeout(timer);
      if (!leaving) setLoading(false);
    }
  };

  // leavingPage: the caller loads a new page next, so the session is only stored. Setting the user
  // would start the dashboard here too, and it would flash and load twice.
  // remember: the login page's "Remember me" (the server ends an unremembered sign in after 30 minutes without use)
  const login = async (username, password, { leavingPage = false, remember = true } = {}) => {
    try {
      const API_URL = import.meta.env.VITE_API_URL || '/api';
      const loginTimeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Login request timed out')), 10000)
      );
      const res = await Promise.race([
        fetch(`${API_URL}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ username, password, remember: !!remember }),
        }),
        loginTimeout
      ]);
      const data = await res.json();
      if (data.success) {
        const token = data.token || data.data?.token;
        const userData = data.user || data.data;
        if (token && userData) {
          localStorage.setItem('crm_token', token);
          localStorage.setItem('crm_user', JSON.stringify(userData));
          if (userData.tenant) {
            localStorage.setItem('crm_tenant', JSON.stringify(userData.tenant));
            if (!leavingPage) setTenant(userData.tenant);
          }
          if (!leavingPage) setUser(userData);
          return { success: true, role: userData.role };
        }
      }
      return { success: false, message: data.message || 'Login failed', code: data.code || null };
    } catch (err) {
      console.error('[login error]', err);
      return { success: false, message: err.message === 'Login request timed out' ? 'Server not responding. Please try again.' : 'Connection error. Please try again.' };
    }
  };

  const logout = async () => {
    try {
      const token = localStorage.getItem('crm_token');
      const API_URL = import.meta.env.VITE_API_URL || '/api';
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        credentials: 'include'
      });
    } catch (e) { /* ignore */ }
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    localStorage.removeItem('crm_tenant');
    setUser(null);
    setTenant(null);
  };

  if (loading) {
    return <Loader />;
  }

  const { isDriver, isClient } = roleOf(user);
  const homeRoute = homeRouteOf(user);

  return (
    <ErrorBoundary>
      <AuthContext.Provider value={{ user, tenant, login, logout, checkSession, setUser, setTenant }}>
        {/* D.6 — Global upgrade modal listener, and D.4 — trial expired / subscription suspended
            blocking modal. Only the company's staff can upgrade, so merchants and drivers never see them. */}
        {user && !isClient && !isDriver && <UpgradeListener />}
        {user && !isClient && !isDriver && <TrialExpiredModal />}
        <PageViewTracker />
        <ConnectResume />
        <CookieConsent />
        <ImpersonationBanner />
        <Routes>
        {/* Public routes */}
        <Route path="/connect" element={<ConnectRoute />} />
        <Route path="/login" element={user ? <Navigate to={homeRoute} /> : <LoginPage key="login" />} />
        {/* Own key so switching between /login and /forgot-password remounts with the right view */}
        <Route path="/forgot-password" element={user ? <Navigate to={homeRoute} /> : <LoginPage key="forgot" initialView="forgot" />} />
        {/* Legacy CRM registration page (untranslated) — the real signup is /signup */}
        <Route path="/register" element={user ? <Navigate to={homeRoute} /> : <Navigate to="/signup" replace />} />
        <Route path="/signup" element={user ? <Navigate to={homeRoute} /> : <SignupPage />} />
        {/* Replaced by the three step signup, which takes over accounts left unverified */}
        <Route path="/signup-success" element={<Navigate to="/signup" replace />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/track/:token" element={<TrackingPublic />} />
        {/* A company's driver join link (release 1.9c-a, D42): public */}
        <Route path="/join/:slug" element={<JoinDriver />} />
        <Route path="/" element={<Navigate to={user ? homeRoute : '/login'} />} />

        {/* Driver routes (accessible by all authenticated users) */}
        <Route path="/driver/dashboard" element={<PrivateRoute><DriverHome /></PrivateRoute>} />
        <Route path="/driver/orders"    element={<PrivateRoute><DriverDashboard /></PrivateRoute>} />
        <Route path="/driver/scan"      element={<PrivateRoute><DriverScan /></PrivateRoute>} />

        {/* Staff routes — Admin + Dispatcher */}
        {/* Home is Dispatch now (release 1.5a, D1); /dashboard keeps working */}
        <Route path="/dashboard"      element={<StaffRoute v2={<V2Home />}><Pulse /></StaffRoute>} />
        {/* The Dashboard was named Pulse for a day (Nov 13 2026): old links still land on it */}
        <Route path="/pulse"          element={<Navigate to="/dashboard" replace />} />
        <Route path="/orders"         element={<StaffRoute v2={<V2Orders />}><OrdersPage /></StaffRoute>} />
        {/* Today's orders page, kept for the 2.0 preview until New order (ORD-3) is rebuilt */}
        {/* The old 4 step order page retired (release 1.5c): the New order sheet takes several stops and printed barcodes */}
        <Route path="/orders/classic" element={<StaffRoute><Navigate to="/dispatch?view=list" replace /></StaffRoute>} />
        {/* Release 1.2 (build choice P4): an order opens in the Dispatch panel; old links land there */}
        <Route path="/orders/:id"     element={<StaffRoute><OrderToDispatch /></StaffRoute>} />
        <Route path="/drivers"        element={<StaffRoute><Drivers /></StaffRoute>} />
        {/* One driver's page (release 1.9b, D2): the Drivers page shows the profile for /drivers/:id */}
        <Route path="/drivers/:id"    element={<StaffRoute><Drivers /></StaffRoute>} />
        {/* A driver's statement of account for any dates (Nov 19 2026) */}
        <Route path="/drivers/:id/statement" element={<StaffRoute><DriverStatement /></StaffRoute>} />
        <Route path="/dispatch"       element={<StaffRoute><Dispatch /></StaffRoute>} />
        <Route path="/clients"        element={<StaffRoute><Clients /></StaffRoute>} />
        <Route path="/clients/:id" element={<StaffRoute><Clients /></StaffRoute>} />
        <Route path="/clients/:id/statement" element={<StaffRoute><ClientStatement /></StaffRoute>} />
        <Route path="/live-map"       element={<StaffRoute><LiveMap /></StaffRoute>} />
        <Route path="/barcode"        element={<PrivateRoute><Barcode /></PrivateRoute>} />
        {/* Tracking (Nov 18 2026, Figma "Simplify · Tracking"): the search, Today's journey and one order's journey */}
        <Route path="/tracking"       element={<StaffRoute><Tracking /></StaffRoute>} />
        <Route path="/tracking/:id"   element={<StaffRoute><Tracking /></StaffRoute>} />
        {/* The old Shipment tracking page's address lands on Tracking with what it had searched for */}
        <Route path="/shipment-tracking" element={<StaffRoute><ShipmentTrackingToTracking /></StaffRoute>} />
        {/* The Bulk import page retired in release 1.5d: Dispatch's Import window takes grouped packages and printed barcodes */}
        <Route path="/bulk-import"    element={<StaffRoute><ImportToDispatch /></StaffRoute>} />
        {/* Returns is a Dispatch tab now (release 1.5b, ALIGN.md step 2); old links keep their parameters */}
        <Route path="/returns"        element={<StaffRoute><ReturnsToDispatch /></StaffRoute>} />
        <Route path="/warehouses"     element={<StaffRoute><Warehouses /></StaffRoute>} />
        <Route path="/support"        element={<StaffRoute><Support /></StaffRoute>} />
        <Route path="/support/:id"    element={<StaffRoute><SupportTicket /></StaffRoute>} />
        <Route path="/driver-earnings" element={<StaffRoute><DriverPayRoute /></StaffRoute>} />
        {/* Cashflow (release 2.1a, Figma C0 and C1): Overview first; the cash box is Hub cash; the wallet ledger is All activity */}
        <Route path="/cashflow"          element={<Navigate to="/cashflow/overview" replace />} />
        <Route path="/cashflow/overview" element={<StaffRoute><CashflowOverview /></StaffRoute>} />
        <Route path="/cashflow/activity" element={<StaffRoute><Wallet /></StaffRoute>} />
        {/* Cashflow › Hub cash (release 2.1c, Figma C3); one hub's cash box at /wallet?hub=<id> (D98) */}
        <Route path="/wallet"         element={<StaffRoute><HubCashRoute /></StaffRoute>} />
        <Route path="/wallet/ledger"  element={<Navigate to="/cashflow/activity" replace />} />
        <Route path="/invoices"       element={<StaffRoute><InvoicesRoute /></StaffRoute>} />
        <Route path="/credit-notes"   element={<StaffRoute><CreditNotes /></StaffRoute>} />
        <Route path="/reports"        element={<StaffRoute><Reports /></StaffRoute>} />
        {/* Cashflow › Driver cash (release 2.1b, Figma C2); the old COD lists stay at /cod?tab=orders (and ?tab=merchants forwards) */}
        <Route path="/cod"            element={<StaffRoute><DriverCash fallback={<CODReconciliation />} /></StaffRoute>} />
        {/* Cashflow › Merchant payouts (release 1.6b, Figma Cashflow C4): COD reconciliation's Merchants tab moved here */}
        <Route path="/payouts"        element={<StaffRoute><MerchantPayouts /></StaffRoute>} />
        <Route path="/performance"    element={<Navigate to="/reports?tab=drivers" replace />} />

        {/* Admin-only routes — Configuration & System */}
        <Route path="/zones"          element={<AdminRoute><Zones /></AdminRoute>} />
        <Route path="/pricing"        element={<AdminRoute><Pricing /></AdminRoute>} />
        <Route path="/notifications"  element={<AdminRoute><Notifications /></AdminRoute>} />
        <Route path="/settings"       element={<AdminRoute><Settings /></AdminRoute>} />
        {/* Add a team member on one page (Team T1, Nov 10 2026): replaces the Team and roles popup */}
        <Route path="/settings/team/new" element={<AdminRoute><TeamMemberNew key="new" /></AdminRoute>} />
        <Route path="/settings/team/:id" element={<AdminRoute><TeamMemberNew key="edit" /></AdminRoute>} />
        <Route path="/api-keys"       element={<AdminRoute><Integrations /></AdminRoute>} />
        {/* Integrations catalogue and one connected store (release I1, docs/integrations-2026-11) */}
        <Route path="/integrations"     element={<AdminRoute><IntegrationsHub /></AdminRoute>} />
        <Route path="/integrations/ai-apps" element={<AdminRoute><AiApps /></AdminRoute>} />
        <Route path="/integrations/:id" element={<AdminRoute><IntegrationPage /></AdminRoute>} />

        {/* Merchant Portal — Public Routes */}
        <Route path="/merchant/login" element={user && isClient ? <Navigate to="/merchant/dashboard" /> : <ClientLogin key="login" />} />
        <Route path="/merchant/forgot-password" element={user && isClient ? <Navigate to="/merchant/dashboard" /> : <ClientLogin key="forgot" initialView="forgot" />} />
        <Route path="/merchant/register" element={user && isClient ? <Navigate to="/merchant/dashboard" /> : <ClientRegister />} />
        <Route path="/merchant/verify-email" element={<ClientVerifyEmail />} />
        <Route path="/merchant/reset-password" element={<ClientResetPassword />} />

        {/* Merchant Portal — Authenticated Routes */}
        <Route path="/merchant/dashboard"    element={<MerchantRoute><ClientDashboard /></MerchantRoute>} />
        <Route path="/merchant/orders"       element={<MerchantRoute><ClientOrders /></MerchantRoute>} />
        <Route path="/merchant/orders/:id"   element={<MerchantRoute><ClientOrderDetail /></MerchantRoute>} />
        <Route path="/merchant/create-order" element={<MerchantRoute><ClientCreateOrder /></MerchantRoute>} />
        <Route path="/merchant/bulk-import"  element={<MerchantRoute><ClientBulkImport /></MerchantRoute>} />
        <Route path="/merchant/barcodes"     element={<MerchantRoute><ClientBarcodes /></MerchantRoute>} />
        <Route path="/merchant/tracking"     element={<MerchantRoute><ClientTracking /></MerchantRoute>} />
        <Route path="/merchant/invoices"     element={<MerchantRoute><ClientInvoices /></MerchantRoute>} />
        <Route path="/merchant/statement"    element={<MerchantRoute><ClientPortalStatement /></MerchantRoute>} />
        <Route path="/merchant/wallet"       element={<MerchantRoute><ClientWallet /></MerchantRoute>} />
        {/* My shop › AI apps (Traseallo MCP). Live it is /shop/ai-apps; this branch's portal still lives at /merchant */}
        <Route path="/merchant/ai-apps"      element={<MerchantRoute><ShopAiApps /></MerchantRoute>} />
        <Route path="/merchant/addresses"    element={<MerchantRoute><ClientAddresses /></MerchantRoute>} />
        <Route path="/merchant/settings"     element={<MerchantRoute><ClientSettings /></MerchantRoute>} />
        <Route path="/merchant/analytics"    element={<MerchantRoute><ClientAnalytics /></MerchantRoute>} />

        {/* Super Admin Routes */}
        <Route path="/super-admin/login" element={<SuperAdminLogin />} />
        <Route path="/super-admin" element={<SuperAdminLayout />}>
          <Route index element={<Navigate to="/super-admin/dashboard" replace />} />
          <Route path="dashboard" element={<SAHome />} />
          <Route path="companies" element={<SACompanies />} />
          <Route path="companies/new" element={<div className="sx-legacy"><SuperAdminOnboarding /></div>} />
          <Route path="companies/:id" element={<SACompanyProfile />} />
          <Route path="orders" element={<SAOrders />} />
          <Route path="inbox" element={<SAInbox />} />
          <Route path="billing" element={<SABilling />} />
          <Route path="messages" element={<SAHub title="Messages" sub="Tell every company about news, or email the ones you pick" tabs={[
            { key: 'announcements', label: 'Announcements', element: <SuperAdminAnnouncements /> },
            { key: 'emails', label: 'Emails to companies', element: <SuperAdminEmailTemplates /> },
          ]} />} />
          <Route path="website" element={<SAHub title="Website" sub="Pages on traseallo.com that you change from here" tabs={[
            { key: 'legal', label: 'Legal pages', element: <SuperAdminLegalPages /> },
            { key: 'vacancies', label: 'Vacancies', element: <SuperAdminVacancies /> },
          ]} />} />
          <Route path="system" element={<SASystem />} />
          <Route path="tickets/:id" element={<div className="sx-legacy"><SuperAdminTicketDetail /></div>} />
          <Route path="driver-applications" element={<div className="sx-legacy"><SuperAdminDriverApplications /></div>} />
          {/* Old addresses (bookmarks, emails) go to their new place */}
          <Route path="tenants" element={<Navigate to="/super-admin/companies" replace />} />
          <Route path="tenants/:id" element={<SARedirectCompany />} />
          <Route path="onboarding" element={<Navigate to="/super-admin/companies/new" replace />} />
          <Route path="modules" element={<Navigate to="/super-admin/companies" replace />} />
          <Route path="branding" element={<Navigate to="/super-admin/companies" replace />} />
          <Route path="barcodes" element={<Navigate to="/super-admin/companies" replace />} />
          <Route path="bulk-operations" element={<Navigate to="/super-admin/companies" replace />} />
          <Route path="analytics" element={<Navigate to="/super-admin/dashboard" replace />} />
          <Route path="tickets" element={<Navigate to="/super-admin/inbox?tab=support" replace />} />
          <Route path="landing-contacts" element={<Navigate to="/super-admin/inbox?tab=website" replace />} />
          <Route path="subscriptions" element={<Navigate to="/super-admin/billing?tab=subscriptions" replace />} />
          <Route path="revenue" element={<Navigate to="/super-admin/billing" replace />} />
          <Route path="announcements" element={<Navigate to="/super-admin/messages?tab=announcements" replace />} />
          <Route path="email-templates" element={<Navigate to="/super-admin/messages?tab=emails" replace />} />
          <Route path="legal-pages" element={<Navigate to="/super-admin/website?tab=legal" replace />} />
          <Route path="vacancies" element={<Navigate to="/super-admin/website?tab=vacancies" replace />} />
          <Route path="system-health" element={<Navigate to="/super-admin/system" replace />} />
          <Route path="backups" element={<Navigate to="/super-admin/system?tab=backups" replace />} />
          <Route path="audit-log" element={<Navigate to="/super-admin/system?tab=audit" replace />} />
          <Route path="settings" element={<Navigate to="/super-admin/system?tab=settings" replace />} />
          <Route path="users" element={<Navigate to="/super-admin/system?tab=team" replace />} />
          <Route path="*" element={<Navigate to="/super-admin/dashboard" replace />} />
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </AuthContext.Provider>
    </ErrorBoundary>
  );
}

export default App;
