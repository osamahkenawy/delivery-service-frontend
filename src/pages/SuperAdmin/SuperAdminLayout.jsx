import { useState, useEffect } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Menu, LogOut, Home, Building, User, Settings, ShieldCheck,
  Globe, Package, Bell, Search, NavArrowLeft, StatsReport, Activity,
  CreditCard, Megaphone, Mail, DollarCircle, Archive,
  ChatLines, Palette, UserPlus, ClipboardCheck, CheckCircle, QrCode, Suitcase
} from 'iconoir-react';
import SEO from '../../components/SEO';
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
import './SuperAdmin.css';

const SuperAdminLayout = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    const token = localStorage.getItem('superAdminToken');
    if (!token) {
      navigate('/super-admin/login');
      return;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/super-admin/session`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        throw new Error('Session invalid');
      }

      const data = await response.json();
      setUser(data.user);
    } catch (error) {
      localStorage.removeItem('superAdminToken');
      localStorage.removeItem('superAdminUser');
      navigate('/super-admin/login');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('superAdminToken');
    localStorage.removeItem('superAdminUser');
    navigate('/super-admin/login');
  };

  // Grouped & ordered sidebar navigation
  const navSections = [
    {
      label: 'Main',
      items: [
        { path: '/super-admin/dashboard', icon: Home, label: 'Dashboard' },
      ]
    },
    {
      label: 'Tenant Management',
      items: [
        { path: '/super-admin/tenants', icon: Building, label: 'Tenants' },
        { path: '/super-admin/onboarding', icon: UserPlus, label: 'Onboard Tenant' },
        { path: '/super-admin/users', icon: User, label: 'Platform Users' },
        { path: '/super-admin/modules', icon: Package, label: 'Modules' },
      ]
    },
    {
      label: 'Billing & Revenue',
      items: [
        { path: '/super-admin/subscriptions', icon: CreditCard, label: 'Subscriptions' },
        { path: '/super-admin/revenue', icon: DollarCircle, label: 'Revenue' },
      ]
    },
    {
      label: 'Communication',
      items: [
        { path: '/super-admin/announcements', icon: Megaphone, label: 'Announcements' },
        { path: '/super-admin/tickets', icon: ChatLines, label: 'Support Tickets' },
        { path: '/super-admin/email-templates', icon: Mail, label: 'Email Templates' },
        { path: '/super-admin/landing-contacts', icon: ChatLines, label: 'Landing Contacts' },
      ]
    },
    {
      label: 'Customization',
      items: [
        { path: '/super-admin/branding', icon: Palette, label: 'Branding' },
        { path: '/super-admin/barcodes', icon: QrCode, label: 'Barcodes' },
      ]
    },
    {
      label: 'Operations',
      items: [
        { path: '/super-admin/vacancies', icon: Suitcase, label: 'Vacancies' },
        { path: '/super-admin/bulk-operations', icon: CheckCircle, label: 'Bulk Operations' },
      ]
    },
    {
      label: 'System',
      items: [
        { path: '/super-admin/system-health', icon: Activity, label: 'System Health' },
        { path: '/super-admin/analytics', icon: StatsReport, label: 'Analytics' },
        { path: '/super-admin/audit-log', icon: ClipboardCheck, label: 'Audit Log' },
        { path: '/super-admin/backups', icon: Archive, label: 'Backups & Export' },
        { path: '/super-admin/settings', icon: Settings, label: 'Settings' },
      ]
    },
  ];

  if (loading) {
    return (
      <div className="super-admin-loading">
        <div className="loading-spinner large"></div>
        <p>Loading platform...</p>
      </div>
    );
  }

  return (
    <div className={`super-admin-layout ${sidebarOpen ? '' : 'sidebar-collapsed'}`}>
      <SEO 
        title="Super Admin - Trasealla CRM | System Administration" 
        description="Super Admin panel for Trasealla CRM. Manage tenants, users, and system settings."
        noindex={true}
      />
      {/* Sidebar */}
      <aside className={`sa-sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
        <div className="sa-sidebar-header">
          <div className="sa-logo">
            <img src="/assets/images/logos/logo-full-color_white@3x.png" alt="Traseallo" />
          </div>
          <div className="sa-badge">
            <ShieldCheck size={14} />
            <span>Super Admin</span>
          </div>
        </div>
 
        <nav className="sa-nav">
          {navSections.map((section, si) => (
            <div key={si} className="sa-nav-section">
              {section.label !== 'Main' && (
                <div className="sa-nav-section-label">{section.label}</div>
              )}
              {section.items.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`sa-nav-item ${location.pathname.startsWith(item.path) ? 'active' : ''}`}
                >
                  <item.icon size={18} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="sa-sidebar-footer">
          <button className="sa-logout-btn" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="sa-main">
        {/* Topbar */}
        <header className="sa-topbar">
          <div className="sa-topbar-left">
            <button className="sa-menu-toggle" onClick={() => setSidebarOpen(!sidebarOpen)}>
              <Menu size={24} />
            </button>
            <Link to="/dashboard" className="sa-back-to-crm">
              <NavArrowLeft size={18} />
              <span>Back to CRM</span>
            </Link>
          </div>

          <div className="sa-topbar-right">
            <div className="sa-search">
              <Search size={18} />
              <input type="text" placeholder="Search tenants, users..." />
            </div>

            <button className="sa-topbar-btn">
              <Bell size={20} />
            </button>

            <button className="sa-topbar-btn">
              <Globe size={20} />
            </button>

            <div className="sa-user-info">
              <div className="sa-user-avatar">
                {user?.full_name?.charAt(0) || 'A'}
              </div>
              <div className="sa-user-details">
                <span className="sa-user-name">{user?.full_name}</span>
                <span className="sa-user-role">{user?.role?.replace('_', ' ')}</span>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="sa-content">
          <Outlet context={{ user }} />
        </main>
      </div>
    </div>
  );
};

export default SuperAdminLayout;

