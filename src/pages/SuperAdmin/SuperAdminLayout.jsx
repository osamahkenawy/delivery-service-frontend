/**
 * Super admin frame (Figma RMbNWDCmzpG8aAZkVjf0zA, page "Super admin": SuperAdmin/Sidebar 373:283 and
 * SuperAdmin/Topbar 373:324; docs/super-admin-2026-11). Navy sidebar in two groups (WORK: Home, Companies, Orders,
 * Inbox; MANAGE: Billing, Messages, Website, System), a top bar with the company search (Cmd+K), the system status,
 * the bell with real events, and help. The session is checked every 5 minutes.
 * A limited super admin (Nov 23 2026, server lib/super-admin-scope.js) sees only Companies: the companies given to them,
 * no orders and no billing; any other page sends them back to Companies.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { Outlet, Link, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Building2, Package, Inbox, Wallet, Megaphone, Globe, Server, Search, Bell, CircleHelp,
  ChevronDown, LogOut, Menu, Users, MessageCircle, CreditCard, Clock, UserPlus, Truck, CircleCheck, ShieldCheck,
} from 'lucide-react';
import SEO from '../../components/SEO';
import { SAToastProvider } from './SAToastContext';
import { SAConfirmProvider } from './components';
import { api, ago, initials, useDismiss, ConsoleProvider } from './console/kit';
import '../../styles/admin-tokens.css';
import './SuperAdmin.css';
import './console/console.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const SESSION_CHECK_INTERVAL = 5 * 60 * 1000;
const SEEN_KEY = 'sx_alerts_seen_at';

const NAV = [
  {
    head: 'WORK',
    items: [
      { to: '/super-admin/dashboard', label: 'Home', icon: LayoutDashboard },
      { to: '/super-admin/companies', label: 'Companies', icon: Building2, badge: 'companies' },
      { to: '/super-admin/orders', label: 'Orders', icon: Package },
      { to: '/super-admin/inbox', label: 'Inbox', icon: Inbox, badge: 'inbox' },
    ],
  },
  {
    head: 'MANAGE',
    items: [
      { to: '/super-admin/billing', label: 'Billing', icon: Wallet },
      { to: '/super-admin/messages', label: 'Messages', icon: Megaphone },
      { to: '/super-admin/website', label: 'Website', icon: Globe },
      { to: '/super-admin/system', label: 'System', icon: Server },
    ],
  },
];

// A limited super admin: Companies only (the server refuses the rest), and only these addresses
const LIMITED_NAV = [{ head: 'WORK', items: [{ to: '/super-admin/companies', label: 'Companies', icon: Building2, badge: 'companies' }] }];
const LIMITED_PATH = /^\/super-admin\/companies(\/\d+)?\/?$/;

const ALERT_ICON = {
  signup: [UserPlus, 'info'], payment_failed: [CreditCard, 'danger'], trial_ended: [Clock, 'warning'],
  ticket: [Inbox, 'brand'], message: [MessageCircle, 'accent'], driver_application: [Truck, 'neutral'],
};

function readSeen() {
  try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; }
}

const SuperAdminLayout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [open, setOpen] = useState(false); // phone drawer
  const [counts, setCounts] = useState({ companies: 0, inbox: 0, system_ok: true });
  const [alerts, setAlerts] = useState([]);
  const [seenAt, setSeenAt] = useState(readSeen);
  const [bellOpen, setBellOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const bellRef = useDismiss(bellOpen, setBellOpen);
  const userRef = useDismiss(userOpen, setUserOpen);

  // Search
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchRef = useRef(null);
  const searchBoxRef = useDismiss(searchOpen, setSearchOpen);
  const timerRef = useRef(null);

  const expireSession = useCallback(() => {
    localStorage.removeItem('superAdminToken');
    setSessionExpired(true);
    setTimeout(() => navigate('/super-admin/login'), 2000);
  }, [navigate]);

  useEffect(() => {
    const token = localStorage.getItem('superAdminToken');
    if (!token) { navigate('/super-admin/login'); return; }
    fetch(`${API_BASE_URL}/super-admin/session`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Session invalid'))))
      .then((d) => setUser(d.user))
      .catch(() => { localStorage.removeItem('superAdminToken'); navigate('/super-admin/login'); })
      .finally(() => setLoading(false));
  }, [navigate]);

  useEffect(() => {
    if (!user) return undefined;
    const id = setInterval(async () => {
      const token = localStorage.getItem('superAdminToken');
      if (!token) { expireSession(); return; }
      try {
        const r = await fetch(`${API_BASE_URL}/super-admin/session`, { headers: { Authorization: `Bearer ${token}` } });
        if (r.status === 401 || r.status === 403) expireSession();
      } catch { /* offline for a moment: keep the session */ }
    }, SESSION_CHECK_INTERVAL);
    return () => clearInterval(id);
  }, [user, expireSession]);

  // Sidebar numbers, status chip and the bell: on load, on every page change, and every minute
  const loadCounts = useCallback(async () => {
    if (document.visibilityState === 'hidden') return;
    try { const r = await api('/console/nav-counts'); setCounts(r.data); } catch { /* keep the last numbers */ }
    try { const r = await api('/console/alerts'); setAlerts(r.data || []); } catch { /* keep the last list */ }
  }, []);
  useEffect(() => {
    if (!user) return undefined;
    loadCounts();
    const id = setInterval(loadCounts, 60000);
    return () => clearInterval(id);
  }, [user, loadCounts, location.pathname]);

  useEffect(() => { setOpen(false); setSearchOpen(false); setBellOpen(false); setUserOpen(false); }, [location.pathname, location.search]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onSearch = (value) => {
    setQ(value);
    setSearchOpen(true);
    clearTimeout(timerRef.current);
    if (value.trim().length < 2) { setResults(null); return; }
    setSearching(true);
    timerRef.current = setTimeout(async () => {
      try { setResults(await api(`/search?q=${encodeURIComponent(value.trim())}`)); } catch { setResults({}); }
      setSearching(false);
    }, 300);
  };

  const logout = () => { localStorage.removeItem('superAdminToken'); navigate('/super-admin/login'); };
  const unread = alerts.filter((a) => new Date(a.at).getTime() > seenAt).length;
  const markRead = () => {
    const now = Date.now();
    try { localStorage.setItem(SEEN_KEY, String(now)); } catch { /* private window */ }
    setSeenAt(now);
  };

  if (loading) return <div className="sx-loading-screen">Loading the platform…</div>;
  const limited = !!user?.limited;
  if (limited && !LIMITED_PATH.test(location.pathname)) return <Navigate to="/super-admin/companies" replace />;
  const nav = limited ? LIMITED_NAV : NAV;

  const found = results && ((results.tenants?.length || 0) + (results.users?.length || 0) + (results.tickets?.length || 0));

  return (
    <div className={`sx-shell${open ? ' is-open' : ''}`}>
      <SEO title="Super admin · Traseallo" description="Traseallo platform administration" noindex />
      {open && <div className="sx-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}

      <aside className="sx-side" aria-label="Super admin menu">
        <div className="sx-side-logo">
          <img src="/assets/images/logos/logo-full-color_white@3x.png" alt="Traseallo" />
          <span className="sx-pill">Platform admin</span>
        </div>
        <nav className="sx-nav">
          {nav.map((g) => (
            <div className="sx-nav-group" key={g.head}>
              <div className="sx-nav-head">{g.head}</div>
              {g.items.map((it) => {
                const n = it.badge ? Number(counts[it.badge]) || 0 : 0;
                return (
                  <NavLink key={it.to} to={it.to} className={({ isActive }) => `sx-nav-item${isActive ? ' is-active' : ''}`}>
                    <it.icon size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span>{it.label}</span>
                    {n > 0 && <em className="sx-nav-badge" aria-label={`${n} need you`}>{n > 99 ? '99+' : n}</em>}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sx-side-user" ref={userRef}>
          <button type="button" className="sx-side-user-btn" onClick={() => setUserOpen((v) => !v)} aria-expanded={userOpen}>
            <span className="sx-avatar">{initials(user?.full_name || user?.username)}</span>
            <span className="sx-side-user-t">
              <b>{user?.full_name || user?.username}</b>
              <small>{limited ? `Company access, ${user.companies || 0} ${user.companies === 1 ? 'company' : 'companies'}` : 'Super admin'}</small>
            </span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {userOpen && (
            <div className="sx-menu" role="menu">
              {!limited && <>
                <Link to="/super-admin/system?tab=settings" role="menuitem"><Server size={16} /> Settings</Link>
                <Link to="/super-admin/system?tab=admins" role="menuitem"><ShieldCheck size={16} /> Super admins</Link>
                <Link to="/super-admin/system?tab=team" role="menuitem"><Users size={16} /> Platform team</Link>
                <hr />
              </>}
              <button type="button" className="is-danger" role="menuitem" onClick={logout}><LogOut size={16} /> Sign out</button>
            </div>
          )}
        </div>
      </aside>

      <div className="sx-main">
        <header className="sx-top">
          <button type="button" className="sx-icon-btn sx-burger" aria-label="Open the menu" onClick={() => setOpen(true)}><Menu size={18} /></button>
          <div className="sx-search" ref={searchBoxRef}>
            <label className="sx-search-box">
              <Search size={17} strokeWidth={1.75} aria-hidden="true" />
              <input ref={searchRef} type="search" value={q} placeholder="Company, owner, email or phone…" aria-label={limited ? 'Search your companies and their people' : 'Search companies, people and tickets'}
                onChange={(e) => onSearch(e.target.value)} onFocus={() => setSearchOpen(true)} />
              <span className="sx-kbd">⌘K</span>
            </label>
            {searchOpen && q.trim().length >= 2 && (
              <div className="sx-menu sx-search-pop">
                {searching && !results ? <div className="sx-empty-line">Searching…</div> : !found ? (
                  <div className="sx-empty-line">Nothing found for “{q.trim()}”</div>
                ) : (
                  <>
                    {results.tenants?.length > 0 && <h6>Companies</h6>}
                    {results.tenants?.map((t) => (
                      <Link key={`t${t.id}`} to={`/super-admin/companies/${t.id}`}><Building2 size={16} /><span><b>{t.name}</b><small>{t.email}</small></span></Link>
                    ))}
                    {results.users?.length > 0 && <h6>People</h6>}
                    {results.users?.map((u) => (
                      <Link key={`u${u.id}`} to={u.tenant_id ? `/super-admin/companies/${u.tenant_id}` : '/super-admin/companies'}><Users size={16} /><span><b>{u.full_name || u.username}</b><small>{u.email}</small></span></Link>
                    ))}
                    {results.tickets?.length > 0 && <h6>Tickets</h6>}
                    {results.tickets?.map((t) => (
                      <Link key={`k${t.id}`} to={`/super-admin/tickets/${t.id}`}><Inbox size={16} /><span><b>{t.subject}</b><small>{t.tenant_name}</small></span></Link>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="sx-top-sp" />
          {!limited && (
            <Link to="/super-admin/system" className={`sx-chip sx-status-chip has-dot ${counts.system_ok === false ? 'sx-tone-danger' : 'sx-tone-success'}`} style={{ textDecoration: 'none' }}>
              {counts.system_ok === false ? 'Check the system' : 'All systems normal'}
            </Link>
          )}
          <div className="sx-bell" ref={bellRef}>
            <button type="button" className="sx-icon-btn" aria-label={unread ? `${unread} new alerts` : 'Alerts'} aria-expanded={bellOpen}
              onClick={() => { setBellOpen((v) => !v); setUserOpen(false); }}>
              <Bell size={18} strokeWidth={1.75} />
              {unread > 0 && <span className="sx-dot" />}
            </button>
            {bellOpen && (
              <div className="sx-menu" role="dialog" aria-label="Alerts">
                <div className="sx-bell-head">
                  <b>Alerts</b>
                  {unread > 0 && <button type="button" className="sx-btn is-ghost is-sm" style={{ width: 'auto' }} onClick={markRead}>Mark all as read</button>}
                </div>
                {alerts.length === 0 ? <div className="sx-empty-line" style={{ padding: 16 }}>Nothing new in the last 14 days</div> : alerts.map((a) => {
                  const [Icon, tone] = ALERT_ICON[a.kind] || [CircleCheck, 'neutral'];
                  return (
                    <Link key={a.id} to={a.link} className={`sx-bell-item${new Date(a.at).getTime() > seenAt ? ' is-new' : ''}`}>
                      <span className={`sx-tile sx-tone-${tone}`}><Icon size={16} /></span>
                      <span style={{ minWidth: 0 }}><b>{a.title}</b>{a.sub && <small>{a.sub}</small>}<time>{ago(a.at)}</time></span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
          <a className="sx-icon-btn sx-help" href="https://traseallo.com/contact" target="_blank" rel="noreferrer" aria-label="Help"><CircleHelp size={18} strokeWidth={1.75} /></a>
        </header>

        <main className="sx-content">
          <ConsoleProvider>
            <SAToastProvider>
              <SAConfirmProvider>
                <Outlet context={{ user, refreshCounts: loadCounts }} />
              </SAConfirmProvider>
            </SAToastProvider>
          </ConsoleProvider>
        </main>
      </div>

      {sessionExpired && (
        <div className="sx-session" role="alertdialog" aria-live="assertive">
          <div><h3>Signed out</h3><p>Your session ended. Taking you to the sign in page…</p></div>
        </div>
      )}
    </div>
  );
};

export default SuperAdminLayout;
