import { Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import Loader from './components/Loader';
import UpgradeListener from './components/dashboard/UpgradeListener';
import TrialExpiredModal from './components/dashboard/TrialExpiredModal';

// Delivery Platform Pages
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ResetPassword from './pages/ResetPassword';
import SignupPage from './pages/SignupPage';
import SignupSuccess from './pages/SignupSuccess';
import VerifyEmail from './pages/VerifyEmail';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import OrderDetail from './pages/OrderDetail';
import Drivers from './pages/Drivers';
import Dispatch from './pages/Dispatch';
import Clients from './pages/Clients';
import Zones from './pages/Zones';
import Pricing from './pages/Pricing';
import TrackingPublic from './pages/TrackingPublic';
import Notifications from './pages/Notifications';
import Wallet from './pages/Wallet';
import Invoices from './pages/Invoices';
import DriverEarnings from './pages/DriverEarnings';
import Reports from './pages/Reports';
import LiveMap from './pages/LiveMap';
import Barcode from './pages/Barcode';
import DriverScan from './pages/DriverScan';
import DriverDashboard from './pages/DriverDashboard';
import DriverHome from './pages/DriverHome';
import Settings from './pages/Settings';
import Integrations from './pages/Integrations';
import ShipmentTracking from './pages/ShipmentTracking';
import BulkImport from './pages/BulkImport';
import Returns from './pages/Returns';
import CODReconciliation from './pages/CODReconciliation';
import Performance from './pages/Performance';

// Super Admin Pages
import SuperAdminLogin from './pages/SuperAdmin/SuperAdminLogin';
import SuperAdminLayout from './pages/SuperAdmin/SuperAdminLayout';
import SuperAdminDashboard from './pages/SuperAdmin/SuperAdminDashboard';
import SuperAdminTenants from './pages/SuperAdmin/SuperAdminTenants';
import SuperAdminModules from './pages/SuperAdmin/SuperAdminModules';
import SuperAdminUsers from './pages/SuperAdmin/SuperAdminUsers';
import SuperAdminAnalytics from './pages/SuperAdmin/SuperAdminAnalytics';
import SuperAdminSettings from './pages/SuperAdmin/SuperAdminSettings';
import SuperAdminTenantDetail from './pages/SuperAdmin/SuperAdminTenantDetail';
import SuperAdminAuditLog from './pages/SuperAdmin/SuperAdminAuditLog';
import SuperAdminSubscriptions from './pages/SuperAdmin/SuperAdminSubscriptions';
import SuperAdminAnnouncements from './pages/SuperAdmin/SuperAdminAnnouncements';
import SuperAdminSystemHealth from './pages/SuperAdmin/SuperAdminSystemHealth';
import SuperAdminEmailTemplates from './pages/SuperAdmin/SuperAdminEmailTemplates';
import SuperAdminRevenue from './pages/SuperAdmin/SuperAdminRevenue';
import SuperAdminBackups from './pages/SuperAdmin/SuperAdminBackups';
import SuperAdminTickets from './pages/SuperAdmin/SuperAdminTickets';
import SuperAdminOnboarding from './pages/SuperAdmin/SuperAdminOnboarding';
import SuperAdminBranding from './pages/SuperAdmin/SuperAdminBranding';
import SuperAdminBulkOps from './pages/SuperAdmin/SuperAdminBulkOps';
import SuperAdminBarcodes from './pages/SuperAdmin/SuperAdminBarcodes';
import SuperAdminVacancies from './pages/SuperAdmin/SuperAdminVacancies';
import SuperAdminLandingContacts from './pages/SuperAdmin/SuperAdminLandingContacts';
import SuperAdminLegalPages from './pages/SuperAdmin/SuperAdminLegalPages';
import SuperAdminDriverApplications from './pages/SuperAdmin/SuperAdminDriverApplications';

// Merchant Portal Pages
import ClientLogin from './pages/ClientPortal/ClientLogin';
import ClientRegister from './pages/ClientPortal/ClientRegister';
import ClientVerifyEmail from './pages/ClientPortal/ClientVerifyEmail';
import ClientResetPassword from './pages/ClientPortal/ClientResetPassword';
import ClientLayout from './pages/ClientPortal/ClientLayout';
import ClientDashboard from './pages/ClientPortal/ClientDashboard';
import ClientOrders from './pages/ClientPortal/ClientOrders';
import ClientOrderDetail from './pages/ClientPortal/ClientOrderDetail';
import ClientCreateOrder from './pages/ClientPortal/ClientCreateOrder';
import ClientBulkImport from './pages/ClientPortal/ClientBulkImport';
import ClientBarcodes from './pages/ClientPortal/ClientBarcodes';
import ClientTracking from './pages/ClientPortal/ClientTracking';
import ClientInvoices from './pages/ClientPortal/ClientInvoices';
import ClientWallet from './pages/ClientPortal/ClientWallet';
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

function App() {
  const [user, setUser] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkSession();
  }, []);

  const checkSession = async () => {
    const timeout = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Session check timeout')), 8000)
    );
    
    try {
      const token = localStorage.getItem('crm_token');
      if (token) {
        const API_URL = import.meta.env.VITE_API_URL || '/api';
        // Try admin session first, then client session
        const res = await Promise.race([
          fetch(`${API_URL}/auth/session`, {
            headers: { 'Authorization': `Bearer ${token}` },
            credentials: 'include'
          }),
          timeout
        ]);
        let data = await res.json();

        // If admin session failed, try client session
        if (!data.success || !data.data) {
          const clientRes = await Promise.race([
            fetch(`${API_URL}/client-portal/auth/session`, {
              headers: { 'Authorization': `Bearer ${token}` },
              credentials: 'include'
            }),
            timeout
          ]);
          data = await clientRes.json();
        }

        if (data.success && data.data) {
          setUser(data.data);
          setTenant(data.data.tenant);
          localStorage.setItem('crm_user', JSON.stringify(data.data));
          if (data.data.tenant) {
            localStorage.setItem('crm_tenant', JSON.stringify(data.data.tenant));
          }
        } else {
          localStorage.removeItem('crm_token');
          localStorage.removeItem('crm_user');
          localStorage.removeItem('crm_tenant');
        }
      }
    } catch (error) {
      console.error('Session check failed:', error);
      // Clear token on any error to force login
      localStorage.removeItem('crm_token');
      localStorage.removeItem('crm_user');
      localStorage.removeItem('crm_tenant');
    } finally {
      setLoading(false);
    }
  };

  const login = async (username, password) => {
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
          body: JSON.stringify({ username, password }),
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
            setTenant(userData.tenant);
          }
          setUser(userData);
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

  const isDriver = user?.role === 'driver';
  const isClient = user?.role === 'client';
  const homeRoute = isClient ? '/merchant/dashboard' : isDriver ? '/driver/dashboard' : '/dashboard';

  /** Any authenticated user */
  const PrivateRoute = ({ children }) => user ? <Layout>{children}</Layout> : <Navigate to="/login" />;

  /** Admin + Dispatcher (staff). Drivers get redirected. */
  const StaffRoute = ({ children }) => {
    if (!user) return <Navigate to="/login" />;
    if (isDriver) return <Navigate to="/driver/dashboard" />;
    if (isClient) return <Navigate to="/merchant/dashboard" />;
    return <Layout>{children}</Layout>;
  };

  /** Admin only. Dispatchers & drivers get redirected. */
  const AdminRoute = ({ children }) => {
    if (!user) return <Navigate to="/login" />;
    if (user.role !== 'admin' && user.role !== 'super_admin') return <Navigate to={homeRoute} />;
    return <Layout>{children}</Layout>;
  };

  /** Merchant (client) only */
  const MerchantRoute = ({ children }) => {
    if (!user) return <Navigate to="/merchant/login" />;
    if (!isClient) return <Navigate to={homeRoute} />;
    return <ClientLayout>{children}</ClientLayout>;
  };

  return (
    <ErrorBoundary>
      <AuthContext.Provider value={{ user, tenant, login, logout, checkSession, setUser, setTenant }}>
        {/* D.6 — Global upgrade modal listener */}
        <UpgradeListener />
        {/* D.4 — Trial expired / subscription suspended blocking modal */}
        {user && <TrialExpiredModal />}
        <Routes>
        {/* Public routes */}
        <Route path="/login" element={user ? <Navigate to={homeRoute} /> : <LoginPage />} />
        <Route path="/register" element={user ? <Navigate to={homeRoute} /> : <RegisterPage />} />
        <Route path="/signup" element={user ? <Navigate to={homeRoute} /> : <SignupPage />} />
        <Route path="/signup-success" element={<SignupSuccess />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/track/:token" element={<TrackingPublic />} />
        <Route path="/" element={<Navigate to={user ? homeRoute : '/login'} />} />

        {/* Driver routes (accessible by all authenticated users) */}
        <Route path="/driver/dashboard" element={<PrivateRoute><DriverHome /></PrivateRoute>} />
        <Route path="/driver/orders"    element={<PrivateRoute><DriverDashboard /></PrivateRoute>} />
        <Route path="/driver/scan"      element={<PrivateRoute><DriverScan /></PrivateRoute>} />

        {/* Staff routes — Admin + Dispatcher */}
        <Route path="/dashboard"      element={<StaffRoute><Dashboard /></StaffRoute>} />
        <Route path="/orders"         element={<StaffRoute><Orders /></StaffRoute>} />
        <Route path="/orders/:id"     element={<StaffRoute><OrderDetail /></StaffRoute>} />
        <Route path="/drivers"        element={<StaffRoute><Drivers /></StaffRoute>} />
        <Route path="/dispatch"       element={<StaffRoute><Dispatch /></StaffRoute>} />
        <Route path="/clients"        element={<StaffRoute><Clients /></StaffRoute>} />
        <Route path="/live-map"       element={<StaffRoute><LiveMap /></StaffRoute>} />
        <Route path="/barcode"        element={<PrivateRoute><Barcode /></PrivateRoute>} />
        <Route path="/shipment-tracking" element={<StaffRoute><ShipmentTracking /></StaffRoute>} />
        <Route path="/bulk-import"    element={<StaffRoute><BulkImport /></StaffRoute>} />
        <Route path="/returns"        element={<StaffRoute><Returns /></StaffRoute>} />
        <Route path="/driver-earnings" element={<StaffRoute><DriverEarnings /></StaffRoute>} />
        <Route path="/wallet"         element={<StaffRoute><Wallet /></StaffRoute>} />
        <Route path="/invoices"       element={<StaffRoute><Invoices /></StaffRoute>} />
        <Route path="/reports"        element={<StaffRoute><Reports /></StaffRoute>} />
        <Route path="/cod"            element={<StaffRoute><CODReconciliation /></StaffRoute>} />
        <Route path="/performance"    element={<StaffRoute><Performance /></StaffRoute>} />

        {/* Admin-only routes — Configuration & System */}
        <Route path="/zones"          element={<AdminRoute><Zones /></AdminRoute>} />
        <Route path="/pricing"        element={<AdminRoute><Pricing /></AdminRoute>} />
        <Route path="/notifications"  element={<AdminRoute><Notifications /></AdminRoute>} />
        <Route path="/settings"       element={<AdminRoute><Settings /></AdminRoute>} />
        <Route path="/api-keys"       element={<AdminRoute><Integrations /></AdminRoute>} />

        {/* Merchant Portal — Public Routes */}
        <Route path="/merchant/login" element={user && isClient ? <Navigate to="/merchant/dashboard" /> : <ClientLogin />} />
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
        <Route path="/merchant/wallet"       element={<MerchantRoute><ClientWallet /></MerchantRoute>} />
        <Route path="/merchant/addresses"    element={<MerchantRoute><ClientAddresses /></MerchantRoute>} />
        <Route path="/merchant/settings"     element={<MerchantRoute><ClientSettings /></MerchantRoute>} />
        <Route path="/merchant/analytics"    element={<MerchantRoute><ClientAnalytics /></MerchantRoute>} />

        {/* Super Admin Routes */}
        <Route path="/super-admin/login" element={<SuperAdminLogin />} />
        <Route path="/super-admin" element={<SuperAdminLayout />}>
          <Route index element={<Navigate to="/super-admin/dashboard" />} />
          <Route path="dashboard" element={<SuperAdminDashboard />} />
          <Route path="tenants"   element={<SuperAdminTenants />} />
          <Route path="tenants/:id" element={<SuperAdminTenantDetail />} />
          <Route path="modules"  element={<SuperAdminModules />} />
          <Route path="users"    element={<SuperAdminUsers />} />
          <Route path="analytics" element={<SuperAdminAnalytics />} />
          <Route path="settings" element={<SuperAdminSettings />} />
          <Route path="audit-log" element={<SuperAdminAuditLog />} />
          <Route path="subscriptions" element={<SuperAdminSubscriptions />} />
          <Route path="announcements" element={<SuperAdminAnnouncements />} />
          <Route path="system-health" element={<SuperAdminSystemHealth />} />
          <Route path="email-templates" element={<SuperAdminEmailTemplates />} />
          <Route path="revenue" element={<SuperAdminRevenue />} />
          <Route path="backups" element={<SuperAdminBackups />} />
          <Route path="tickets" element={<SuperAdminTickets />} />
          <Route path="onboarding" element={<SuperAdminOnboarding />} />
          <Route path="branding" element={<SuperAdminBranding />} />
          <Route path="bulk-operations" element={<SuperAdminBulkOps />} />
          <Route path="barcodes" element={<SuperAdminBarcodes />} />
          <Route path="vacancies" element={<SuperAdminVacancies />} />
          <Route path="landing-contacts" element={<SuperAdminLandingContacts />} />
          <Route path="legal-pages" element={<SuperAdminLegalPages />} />
          <Route path="driver-applications" element={<SuperAdminDriverApplications />} />
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </AuthContext.Provider>
    </ErrorBoundary>
  );
}

export default App;
