/* ══════════════════════════════════════════════════════════════
 * ClientLayout.jsx — Merchant Portal Layout with Sidebar
 * Clean, merchant-focused UI — no admin controls
 * ══════════════════════════════════════════════════════════════ */
import { useState, useContext, useEffect, useCallback, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';
import { pausedMessage, waitingMessage } from '../../lib/merchantPause';
import { AuthContext } from '../../context/AuthContext';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { useStatusLabels } from '../../lib/statusLabels';
import { WaitingContext, openWhileWaiting } from './ClientWaiting';
import {
  HomeSimple, Package, StatsUpSquare, Page, Wallet,
  Menu, LogOut, User, QrCode, Upload, Plus, Settings, Search,
  MapPin, JournalPage, Clock, Sparks
} from 'iconoir-react';
import './ClientLayout.css';

/* Labels are i18n keys + English defaults, resolved with t() at render time. */
const navItems = [
  { path: '/merchant/dashboard',  labelKey: 'merchant.nav.dashboard',  label: 'Dashboard',   icon: HomeSimple,    key: 'dashboard' },
  { path: '/merchant/orders',     labelKey: 'merchant.nav.orders',     label: 'My Orders',   icon: Package,       key: 'orders' },
  { path: '/merchant/create-order', labelKey: 'merchant.nav.newOrder', label: 'New Order',   icon: Plus,          key: 'create' },
  { path: '/merchant/bulk-import', labelKey: 'merchant.nav.bulkImport', label: 'Bulk Import', icon: Upload,       key: 'import' },
  { path: '/merchant/barcodes',   labelKey: 'merchant.nav.barcodes',   label: 'Barcodes',    icon: QrCode,        key: 'barcodes' },
  { path: '/merchant/tracking',   labelKey: 'merchant.nav.tracking',   label: 'Tracking',    icon: Search,        key: 'tracking' },
  { divider: true, labelKey: 'common.finance', label: 'Finance' },
  { path: '/merchant/invoices',   labelKey: 'merchant.nav.invoices',   label: 'Invoices',    icon: Page,          key: 'invoices' },
  { path: '/merchant/statement',  labelKey: 'merchant.nav.statement',  label: 'Statement',   icon: JournalPage,   key: 'statement' },
  { path: '/merchant/wallet',     labelKey: 'merchant.nav.wallet',     label: 'Wallet & COD', icon: Wallet,       key: 'wallet' },
  { path: '/merchant/analytics',  labelKey: 'common.analytics',        label: 'Analytics',   icon: StatsUpSquare, key: 'analytics' },
  { divider: true, labelKey: 'common.account', label: 'Account', key: 'account' },
  { path: '/merchant/addresses',  labelKey: 'merchant.nav.addresses',  label: 'Addresses',   icon: MapPin,        key: 'addresses' },
  { path: '/merchant/ai-apps',    labelKey: 'shopNav.ai_apps',         label: 'AI apps',     icon: Sparks,        key: 'ai' },
  { path: '/merchant/settings',   labelKey: 'merchant.nav.settings',   label: 'Settings',    icon: Settings,      key: 'settings' },
];
// While a sign up waits for the courier's OK the menu keeps Home (the waiting page), Addresses and Settings (release 1.8e)
const WAITING_MENU = new Set(['dashboard', 'account', 'addresses', 'settings']);

export default function ClientLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isMobile, setIsMobile]       = useState(false);
  const { user, tenant, logout, setUser } = useContext(AuthContext);
  // The courier company's own names for the order statuses
  useStatusLabels(tenant?.id || user?.tenant_id || null);
  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  // New orders paused by the courier (release 1.8d-b1): a banner on every page while it lasts
  const [pause, setPause] = useState(null);
  // A sign up waiting for the courier's OK (release 1.8e, R25): the waiting page and banner read the profile's signup
  // block, and the session's approval follows it, so the full portal opens once the courier OKs them
  const [profile, setProfile] = useState({ loaded: false, signup: null, merchant: null });
  const live = useRef(true);
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);
  const readProfile = useCallback(() => api.get('/client-portal/profile').then(r => {
    if (!live.current) return;
    if (!r?.success) { setProfile(p => ({ ...p, loaded: true })); return; }
    setPause(r.data?.pause?.paused ? r.data.pause : null);
    const signup = r.data?.signup || null;
    setProfile({ loaded: true, signup, merchant: { company_name: r.data?.company_name || null, full_name: r.data?.full_name || null } });
    const u = userRef.current;
    if (signup?.approval && u && u.approval !== signup.approval) {
      const next = { ...u, approval: signup.approval };
      try { localStorage.setItem('crm_user', JSON.stringify(next)); } catch { /* ignore */ }
      setUser?.(next);
    }
  }).catch(() => { if (live.current) setProfile(p => ({ ...p, loaded: true })); }), [setUser]);
  useEffect(() => {
    live.current = true;
    readProfile();
    return () => { live.current = false; };
  }, [readProfile]);

  const pending = user?.approval === 'pending';
  const onWaitingPage = pending && !openWhileWaiting(location.pathname);
  // While they wait, coming back to the tab reads it again: the courier may have OK'd them meanwhile
  useEffect(() => {
    if (!pending) return undefined;
    let last = Date.now();
    const again = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < 5000) return;
      last = Date.now();
      readProfile();
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, [pending, readProfile]);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 992;
      setIsMobile(mobile);
      if (mobile) setSidebarOpen(false);
      else setSidebarOpen(true);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleLogout = async () => {
    try {
      const API_URL = import.meta.env.VITE_API_URL || '/api';
      const token = localStorage.getItem('crm_token');
      await fetch(`${API_URL}/client-portal/auth/logout`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        credentials: 'include',
      });
    } catch { /* ignore */ }
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    localStorage.removeItem('crm_tenant');
    if (logout) await logout();
    navigate('/merchant/login');
  };

  // The courier's own logo; without one, a tile with the courier's initials. Never Traseallo's
  // (or the old Trasealla) brand: merchants see their courier's portal (release 1.0, Q12).
  const rawLogo = tenant?.logo_url;
  const logoSrc = rawLogo
    ? '/api/file?path=' + encodeURIComponent(rawLogo.replace(/^\/uploads\//, ''))
    : null;
  const courierName = tenant?.name || '';
  const courierInitials = courierName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase() || '•';

  const roleLabel  = t('merchant.layout.role', 'Merchant');
  const clientName = user?.full_name || user?.company_name || roleLabel;

  return (
    <div className={`cl-container ${sidebarOpen ? 'cl-sidebar-open' : 'cl-sidebar-closed'}`}>
      {/* SIDEBAR */}
      <aside className={`cl-sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
        <div className="cl-sidebar-header">
          {logoSrc
            ? <img src={logoSrc} alt="" className="cl-sidebar-logo" />
            : <span className="cl-sidebar-logo cl-sidebar-logo-letters" aria-hidden="true">{courierInitials}</span>}
          {sidebarOpen && courierName && <span className="cl-sidebar-brand">{courierName}</span>}
        </div>

        <nav className="cl-nav">
          {(pending ? navItems.filter(item => WAITING_MENU.has(item.key)) : navItems).map((item, i) => {
            const home = pending && item.key === 'dashboard';
            const label = home ? t('portalSignup.nav_home', 'Home') : t(item.labelKey, item.label);
            if (item.divider) {
              return sidebarOpen ? (
                <div key={i} className="cl-nav-divider">{label}</div>
              ) : <div key={i} className="cl-nav-divider-dot" />;
            }
            const Icon = item.icon;
            const active = home ? onWaitingPage : location.pathname === item.path || (item.path !== '/merchant/dashboard' && location.pathname.startsWith(item.path));
            return (
              <Link
                key={item.key}
                to={item.path}
                className={`cl-nav-item ${active ? 'active' : ''}`}
                onClick={() => isMobile && setSidebarOpen(false)}
                title={!sidebarOpen ? label : undefined}
                aria-label={!sidebarOpen ? label : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon width={20} height={20} strokeWidth={1.5} aria-hidden="true" />
                {sidebarOpen && <span>{label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="cl-sidebar-footer">
          <button type="button" className="cl-nav-item cl-logout-btn" onClick={handleLogout}
            title={!sidebarOpen ? t('common.logout', 'Logout') : undefined}
            aria-label={!sidebarOpen ? t('common.logout', 'Logout') : undefined}>
            <LogOut width={20} height={20} strokeWidth={1.5} aria-hidden="true" />
            {sidebarOpen && <span>{t('common.logout', 'Logout')}</span>}
          </button>
        </div>
      </aside>

      {/* OVERLAY (mobile) */}
      {isMobile && sidebarOpen && (
        <div className="cl-overlay" onClick={() => setSidebarOpen(false)} />
      )}

      {/* MAIN CONTENT */}
      <div className="cl-main">
        {/* TOP BAR */}
        <header className="cl-topbar">
          <button type="button" className="cl-menu-btn" onClick={() => setSidebarOpen(o => !o)}
            title={sidebarOpen ? t('merchant.layout.collapse_menu', 'Collapse menu') : t('merchant.layout.expand_menu', 'Expand menu')}
            aria-label={sidebarOpen ? t('merchant.layout.collapse_menu', 'Collapse menu') : t('merchant.layout.expand_menu', 'Expand menu')}
            aria-expanded={sidebarOpen}>
            <Menu width={22} height={22} aria-hidden="true" />
          </button>

          <div className="cl-topbar-right">
            {/* Always mounted, so it also keeps <html dir/lang> in sync with i18n — on
                mount and whenever the language changes (Arabic + Urdu are RTL). */}
            <LanguageSwitcher variant="compact" className="cl-topbar-lang" />
            <div className="cl-user-info">
              <div className="cl-avatar">{clientName.charAt(0).toUpperCase()}</div>
              <div className="cl-user-meta">
                <span className="cl-user-name">{clientName}</span>
                <span className="cl-user-role">{roleLabel}</span>
              </div>
            </div>
          </div>
        </header>

        {/* PAGE CONTENT */}
        <main className="cl-content">
          {/* While they wait, Addresses and Settings say so where the pause banner sits (the other pages are the waiting page) */}
          {pending
            ? !onWaitingPage && (
              <div className="cw-banner" role="status">
                <Clock width={18} height={18} aria-hidden="true" />
                <span>{waitingMessage(t, { ...profile.signup, company: profile.signup?.company || tenant?.name || null })}</span>
              </div>
            )
            : pause && <div className="cl-paused" role="status">{pausedMessage(t, pause, i18n.resolvedLanguage || i18n.language)}</div>}
          <WaitingContext.Provider value={profile}>{children}</WaitingContext.Provider>
        </main>
      </div>
    </div>
  );
}
