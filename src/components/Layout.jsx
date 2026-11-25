/*
 * Staff + driver app shell — the redesign in Figma "Traseallo Admin Dashboard —
 * Redesign" (Oct 2026): navy sidebar with four labelled groups and counts on
 * Orders and Dispatch, the user at the foot of the rail, and a top bar with
 * search, live status, language, notifications and help.
 *
 * Widths: full sidebar ≥1180px, icon rail 768–1179px, drawer on phones.
 */
import { useState, useContext, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Search, ChevronDown, CircleHelp, LogOut, Menu, X, PanelLeftClose, PanelLeftOpen,
  BookOpen, BookText, MessageCircle, Mail, LifeBuoy,
} from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import NotificationBell from './NotificationBell';
import AssistantPanel from './ai/AssistantPanel';
import ClaudeMark from './ai/ClaudeMark';
import PlanBadge from './dashboard/PlanBadge';
import TrialBanner from './dashboard/TrialBanner';
import CommandPalette, { shortcutLabel } from './CommandPalette';
import LanguageSwitcher, { applyDocumentLanguage } from './LanguageSwitcher';
import { SettingsIcon } from './shell/icons';
import { shellNavFor, activeShellItem, routeLabel, matchesPath } from './shell/navConfig';
import { useSyncStatus, markSynced, markSyncFailed } from '../lib/syncStatus';
import api from '../lib/api';
import { useStatusLabels } from '../lib/statusLabels';
import { userManualUrl } from '../lib/userManual';
import '../styles/admin-tokens.css';
import './Layout.css';

// Pages that fill the screen under the top bar with no padding (their own CSS sets the layout)
const BLEED_PATHS = ['/live-map'];
// Pages whose bottom corner holds their own controls: no floating Traseallo AI button there (the top bar one stays)
const AI_FAB_HIDDEN = ['/dispatch', '/live-map', '/settings/team/new'];

// Kept for the Dashboard 2.0 preview shell, which reads today's page list from here
export { iconMap, navSections, getNavForRole } from './shell/legacyNav';

const HELP_URL = 'https://traseallo.com/support';
const SUPPORT_WHATSAPP = 'https://wa.me/971503920037';
const SUPPORT_EMAIL = 'mailto:support@traseallo.com';
const RAIL_KEY = 'shell_rail';
const COUNTS_EVERY_MS = 30000;
const SUPPORT_EVERY_MS = 60000;

// Built-in roles get a translated name; a company's own roles show the name it gave them
const ROLE_KEYS = {
  superadmin: 'super_admin',
  super_admin: 'super_admin',
  admin: 'admin',
  dispatcher: 'dispatcher',
  driver: 'driver',
};

const readStore = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const writeStore = (key, value) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* blocked */ } };

/** 'desktop' ≥1180 · 'tablet' (icon rail) 768–1179 · 'phone' <768 */
function useViewport() {
  const read = () => (window.innerWidth < 768 ? 'phone' : window.innerWidth < 1180 ? 'tablet' : 'desktop');
  const [viewport, setViewport] = useState(read);
  useEffect(() => {
    const onResize = () => setViewport(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return viewport;
}

/** Closes a popover on an outside click or Escape */
function useDismiss(open, ref, close) {
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, ref, close]);
}

const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase() || 'U';

function NavItem({ item, active, rail, count, countLabel, label, onNavigate }) {
  const Icon = item.Icon;
  return (
    <Link
      to={item.to}
      className={`sh-item${active ? ' is-active' : ''}`}
      aria-current={active ? 'page' : undefined}
      title={rail ? (count > 0 ? `${label} · ${countLabel}` : label) : undefined}
      onClick={onNavigate}
    >
      <Icon className="sh-item-icon" size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
      <span className="sh-item-label">{label}</span>
      {count > 0 && (
        <span className="sh-badge" title={countLabel}>
          <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
          <span className="sh-sr">{countLabel}</span>
        </span>
      )}
    </Link>
  );
}

/** Green while the data keeps refreshing; grey once it has gone quiet; red when refreshes fail */
function LiveChip() {
  const { t } = useTranslation();
  const { lastSync, failing } = useSyncStatus();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  let tone = 'neutral';
  let text = t('shell.live.connecting', 'Connecting…');
  if (failing) {
    tone = 'danger';
    text = t('shell.live.offline', 'Offline · retrying');
  } else if (lastSync) {
    const secs = Math.max(0, Math.round((now - lastSync) / 1000));
    const mins = Math.round(secs / 60);
    if (secs <= 90) {
      tone = 'success';
      text = secs < 60
        ? t('shell.live.synced_seconds', 'Live · synced {{count}}s ago', { count: secs })
        : t('shell.live.synced_minutes', 'Live · synced {{count}} min ago', { count: mins });
    } else {
      text = t('shell.live.stale', 'Synced {{count}} min ago', { count: mins });
    }
  }
  return (
    <span className={`sh-live sh-live--${tone}`} title={text}>
      <span className="sh-live-dot" aria-hidden="true" />
      <span className="sh-live-text">{text}</span>
    </span>
  );
}

function HelpMenu({ staff }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  const label = t('shell.help.title', 'Help');
  return (
    <div className="sh-pop-anchor" ref={ref}>
      <button type="button" className="sh-iconbtn" onClick={() => setOpen(o => !o)}
        aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}>
        <CircleHelp size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
      </button>
      {open && (
        <div className="sh-menu sh-menu--end" role="menu">
          {staff && (
            <a className="sh-menu-item" role="menuitem" href={userManualUrl(i18n.resolvedLanguage || i18n.language)} target="_blank" rel="noopener noreferrer" onClick={close}>
              <BookText size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
              {t('shell.help.manual', 'User manual')}
            </a>
          )}
          {staff && (
            <Link className="sh-menu-item" role="menuitem" to="/support?new=1" onClick={close}>
              <LifeBuoy size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
              {t('shell.help.ticket', 'Open a support ticket')}
            </Link>
          )}
          <a className="sh-menu-item" role="menuitem" href={HELP_URL} target="_blank" rel="noopener noreferrer" onClick={close}>
            <BookOpen size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
            {t('shell.help.center', 'Help centre')}
          </a>
          <a className="sh-menu-item" role="menuitem" href={SUPPORT_WHATSAPP} target="_blank" rel="noopener noreferrer" onClick={close}>
            <MessageCircle size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
            {t('shell.help.whatsapp', 'Chat with support on WhatsApp')}
          </a>
          <a className="sh-menu-item" role="menuitem" href={SUPPORT_EMAIL} onClick={close}>
            <Mail size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
            {t('shell.help.email', 'Email support')}
          </a>
          <div className="sh-menu-note">
            {t('shell.help.shortcut', 'Press {{shortcut}} to search anywhere', { shortcut: shortcutLabel() })}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Layout({ children }) {
  const { user, tenant, logout } = useContext(AuthContext);
  // The company's own names for the order statuses (Settings › Order statuses)
  useStatusLabels(tenant?.id || user?.tenant_id || null);
  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const viewport = useViewport();
  const isPhone = viewport === 'phone';
  const [railPref, setRailPref] = useState(() => readStore(RAIL_KEY) === '1');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [counts, setCounts] = useState({ orders: 0, dispatch: 0 });
  const [supportCount, setSupportCount] = useState(0);
  const userRef = useRef(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, userRef, closeMenu);

  const rail = !isPhone && (viewport === 'tablet' || railPref);
  const groups = useMemo(() => shellNavFor(user), [user]);
  const activeItem = activeShellItem(groups, location.pathname);
  const visiblePaths = useMemo(() => groups.flatMap(g => g.items.map(i => i.path)), [groups]);
  // The Traseallo AI panel opens only pages this person can open: each item's page and its allowed tabs (Cashflow › Driver cash is /cod)
  const aiPaths = useMemo(() => [...new Set(groups.flatMap(g => g.items.flatMap(i => [i.path, ...(i.routes || [])])))], [groups]);
  // Release 1.8e: the Merchants item shows the sign ups waiting for an OK
  const showCounts = visiblePaths.includes('/orders') || visiblePaths.includes('/dispatch') || visiblePaths.includes('/clients');
  const homePath = groups[0]?.items[0]?.to || '/dashboard';

  // Mirror the shell before the first paint (Arabic/Urdu), not after the language picker mounts
  useLayoutEffect(() => { applyDocumentLanguage(i18n.resolvedLanguage || i18n.language); }, [i18n.language, i18n.resolvedLanguage]);
  useEffect(() => { setDrawerOpen(false); setMenuOpen(false); }, [location.pathname]);

  // Sidebar counts — also the heartbeat behind the top bar's live status
  useEffect(() => {
    if (!showCounts) return undefined;
    let alive = true;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await api.get('/stats/nav-counts');
        if (!alive) return;
        if (res?.success) {
          setCounts({ orders: Number(res.data?.orders_failed) || 0, dispatch: Number(res.data?.dispatch_unassigned) || 0, merchants: Number(res.data?.merchants_waiting) || 0 });
          markSynced();
        } else {
          markSyncFailed();
        }
      } catch {
        if (alive) markSyncFailed();
      }
    };
    load();
    const id = setInterval(load, COUNTS_EVERY_MS);
    document.addEventListener('visibilitychange', load);
    window.addEventListener('online', load);
    // Release 1.8e: OK and Decline refresh the Merchants number at once
    window.addEventListener('nav-counts-changed', load);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('online', load);
      window.removeEventListener('nav-counts-changed', load);
    };
  }, [showCounts, location.pathname]);

  // Support tickets waiting on the company (or with a reply nobody read yet)
  const showSupport = visiblePaths.includes('/support');

  // Traseallo AI assistant (AI-6a, D215 to D220): staff only. Opens by itself once for a new company's admin, right
  // after the Live map first run dialog (never on top of it, never on phones); everyone else gets a one time New dot.
  const aiStaff = ['admin', 'dispatcher'].includes(user?.role);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInfo, setAiInfo] = useState(null);
  const [aiDot, setAiDot] = useState(false);
  const aiKey = (k) => `tr_ai_${k}_${user?.id || 0}`;
  useEffect(() => {
    if (!aiStaff) return undefined;
    let on = true;
    api.get('/ai/assistant/state').then((res) => { if (on && res?.success) setAiInfo(res.data); }).catch(() => {});
    return () => { on = false; };
  }, [aiStaff, user?.id]);
  const aiReady = !!(aiInfo?.available && aiInfo.enabled && aiInfo.features?.assistant_chat);
  const openAi = useCallback(() => {
    setAiOpen(true); setAiDot(false);
    try { localStorage.setItem(aiKey('seen'), '1'); localStorage.setItem(aiKey('intro'), '1'); } catch { /* private window */ }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!aiReady) return undefined;
    const flag = (k) => { try { return !!localStorage.getItem(aiKey(k)); } catch { return true; } };
    setAiDot(!flag('seen'));
    if (!flag('intro') && !isPhone && user?.role === 'admin' && aiInfo.company_new && aiInfo.onboarding_seen) openAi();
    const onFirstRun = () => { if (!flag('intro') && !isPhone) openAi(); };
    window.addEventListener('tr:first-run-done', onFirstRun);
    return () => window.removeEventListener('tr:first-run-done', onFirstRun);
  }, [aiReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!showSupport) return undefined;
    let alive = true;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      const res = await api.get('/support/summary').catch(() => null);
      if (alive && res?.success) setSupportCount(Number(res.data?.attention) || 0);
    };
    load();
    const id = setInterval(load, SUPPORT_EVERY_MS);
    document.addEventListener('visibilitychange', load);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', load); };
  }, [showSupport, location.pathname]);

  useEffect(() => {
    if (!isPhone || !drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isPhone, drawerOpen]);

  const toggleRail = () => setRailPref((r) => { writeStore(RAIL_KEY, r ? null : '1'); return !r; });

  /* Command palette: every page the sidebar can reach, child pages included */
  const paletteNav = useMemo(() => groups.flatMap(group => group.items.flatMap(item => item.routes.map(path => ({
    path,
    label: routeLabel(t, path),
    section: t(`shell.groups.${group.key}`, group.key),
    Icon: path === item.path ? item.Icon : undefined,
  })))), [groups, t, i18n.language]);
  const paletteSources = useMemo(() => {
    const has = (path) => paletteNav.some(item => item.path === path);
    return { orders: has('/orders'), drivers: has('/drivers'), merchants: has('/clients'), newOrder: has('/orders') };
  }, [paletteNav]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const userName = user?.full_name || user?.username || '';
  const roleLabel = ROLE_KEYS[user?.role] ? t(`shell.roles.${ROLE_KEYS[user.role]}`) : (user?.role_name || user?.role || '');
  const canAccessSettings = ['admin', 'super_admin'].includes(user?.role) && visiblePaths.includes('/settings');
  const countLabels = {
    orders: t('shell.nav.orders_count', '{{count}} failed orders need a decision', { count: counts.orders }),
    dispatch: t('shell.nav.dispatch_count', '{{count}} waiting for a driver', { count: counts.dispatch }),
    merchants: t('signupOk.a_many', '{{count}} sign ups wait for your OK', { count: counts.merchants || 0 }),
    support: t('shell.nav.support_count', 'Tickets that need your attention: {{count}}', { count: supportCount }),
  };
  const navCounts = { ...counts, support: supportCount };

  // Company logo (white version for the navy rail), else the Traseallo logo
  const tenantLogo = user?.tenant_logo_white || tenant?.logo_url_white;
  const logoSrc = tenantLogo
    ? '/api/file?path=' + encodeURIComponent(tenantLogo.replace(/^\/uploads\//, ''))
    : '/assets/images/logos/logo-full-color_white@3x.png';
  const companyName = user?.tenant_name || tenant?.name || 'Traseallo';

  // Pages that live under one sidebar item get tabs to move between them
  const sectionTabs = activeItem && activeItem.routes.length > 1 ? activeItem.routes : null;

  const shellClass = [
    'sh-shell',
    rail ? 'is-rail' : '',
    isPhone ? 'is-phone' : '',
    isPhone && drawerOpen ? 'is-drawer-open' : '',
    // Traseallo AI panel v2 (AI-7a): the page moves over while the panel is open (AssistantPanel.css, wide screens)
    aiOpen && !isPhone ? 'is-ai-docked' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <a className="sh-skip" href="#sh-main">{t('shell.skip', 'Skip to content')}</a>
      {isPhone && drawerOpen && <div className="sh-scrim" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}

      <aside className="sh-sidebar" aria-label={t('shell.nav.aria', 'Main menu')}>
        <div className="sh-brand">
          <Link to={homePath} className="sh-brand-link" title={companyName}>
            <img
              className={`sh-logo${tenantLogo ? ' sh-logo--tenant' : ''}`}
              src={logoSrc}
              alt={companyName}
              onError={e => {
                const fallback = '/assets/images/logos/logo-full-color_white@3x.png';
                if (!e.currentTarget.src.endsWith(fallback)) e.currentTarget.src = fallback;
              }}
            />
            <img className="sh-logo-mark" src="/assets/images/logos/traseallo-icon.png" alt="" aria-hidden="true" />
          </Link>
          {isPhone ? (
            <button type="button" className="sh-railbtn" onClick={() => setDrawerOpen(false)}
              aria-label={t('shell.nav.close_menu', 'Close menu')} title={t('shell.nav.close_menu', 'Close menu')}>
              <X size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
            </button>
          ) : viewport === 'desktop' && (
            <button type="button" className="sh-railbtn" onClick={toggleRail}
              aria-label={rail ? t('shell.nav.expand', 'Expand menu') : t('shell.nav.collapse', 'Collapse menu')}
              title={rail ? t('shell.nav.expand', 'Expand menu') : t('shell.nav.collapse', 'Collapse menu')}
              aria-expanded={!rail}>
              {rail
                ? <PanelLeftOpen size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
                : <PanelLeftClose size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />}
            </button>
          )}
        </div>

        <nav className="sh-nav">
          {groups.map(group => (
            <div key={group.key} className="sh-group" role="group" aria-label={t(`shell.groups.${group.key}`, group.key)}>
              <div className="sh-group-label" aria-hidden="true">{t(`shell.groups.${group.key}`, group.key)}</div>
              {group.items.map(item => (
                <NavItem
                  key={item.path}
                  item={item}
                  label={routeLabel(t, item.path)}
                  active={activeItem?.path === item.path}
                  rail={rail}
                  count={item.badge ? navCounts[item.badge] : 0}
                  countLabel={item.badge ? countLabels[item.badge] : ''}
                  onNavigate={() => isPhone && setDrawerOpen(false)}
                />
              ))}
            </div>
          ))}
        </nav>

        <div className="sh-user" ref={userRef}>
          <button type="button" className="sh-user-btn" onClick={() => setMenuOpen(o => !o)}
            aria-haspopup="menu" aria-expanded={menuOpen}
            aria-label={t('layout.account_menu', 'Account menu')} title={rail ? userName : undefined}>
            <span className="sh-avatar" aria-hidden="true">{initials(userName)}</span>
            <span className="sh-user-text">
              <span className="sh-user-name">{userName}</span>
              {roleLabel && <span className="sh-user-role">{roleLabel}</span>}
            </span>
            <ChevronDown className="sh-user-chevron" size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="sh-menu sh-menu--user" role="menu">
              <div className="sh-menu-head">
                <span className="sh-avatar" aria-hidden="true">{initials(userName)}</span>
                <span className="sh-menu-head-text">
                  <strong>{userName}</strong>
                  {user?.email && <span>{user.email}</span>}
                  {roleLabel && <span className="sh-menu-role">{roleLabel}</span>}
                </span>
              </div>
              {user?.role !== 'driver' && <div className="sh-menu-plan"><PlanBadge /></div>}
              {canAccessSettings && (
                <Link to="/settings" className="sh-menu-item" role="menuitem" onClick={closeMenu}>
                  <SettingsIcon size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
                  {t('common.settings')}
                </Link>
              )}
              <button type="button" className="sh-menu-item sh-menu-item--danger" role="menuitem" onClick={handleLogout}>
                <LogOut size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
                {t('common.logout')}
              </button>
            </div>
          )}
        </div>
      </aside>

      <header className="sh-topbar">
        {isPhone && (
          <button type="button" className="sh-iconbtn" onClick={() => setDrawerOpen(true)}
            aria-label={t('layout.toggle_menu', 'Toggle menu')} title={t('layout.toggle_menu', 'Toggle menu')} aria-expanded={drawerOpen}>
            <Menu size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
          </button>
        )}
        <button type="button" className="sh-search" onClick={() => setPaletteOpen(true)}
          aria-label={t('commandPalette.open_label', 'Search and jump to ({{shortcut}})', { shortcut: shortcutLabel() })}
          aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
          <Search className="sh-search-icon" size={17} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
          <span className="sh-search-text">{t('shell.top.search', 'Search orders, drivers, merchants…')}</span>
          <kbd className="sh-kbd" aria-hidden="true">{shortcutLabel()}</kbd>
        </button>
        <div className="sh-topbar-gap" />
        {showCounts && <LiveChip />}
        <LanguageSwitcher variant="shell" />
        {aiStaff && aiReady && (
          <button type="button" className="sh-iconbtn sh-ai-btn" onClick={() => (aiOpen ? setAiOpen(false) : openAi())}
            aria-label={t('aiPanel.title', 'Traseallo AI')} title={t('aiPanel.title', 'Traseallo AI')} aria-expanded={aiOpen}>
            <ClaudeMark size={19} />
            {aiDot && <span className="sh-ai-dot" aria-hidden="true" />}
          </button>
        )}
        <NotificationBell variant="shell" />
        <HelpMenu staff={showSupport} />
      </header>

      {/* Full-bleed pages (the live map) fill the area under the top bar edge to edge */}
      <main id="sh-main" className={`main-content sh-main${BLEED_PATHS.includes(location.pathname.replace(/\/+$/, '')) ? ' sh-main--bleed' : ''}`} tabIndex={-1}>
        <TrialBanner />
        {sectionTabs && (
          <nav className="sh-tabs" aria-label={routeLabel(t, activeItem.path)}>
            {sectionTabs.map(path => {
              const current = matchesPath(location.pathname, path);
              return (
                <Link key={path} to={path} className={`sh-tab${current ? ' is-active' : ''}`} aria-current={current ? 'page' : undefined}>
                  {routeLabel(t, path)}
                </Link>
              );
            })}
          </nav>
        )}
        {children}
      </main>

      {aiStaff && aiReady && (
        <AssistantPanel open={aiOpen} onClose={() => setAiOpen(false)} user={user} info={aiInfo} allowedPaths={aiPaths} isPhone={isPhone} />
      )}
      {/* The floating Claude button (owner, Nov 14: "add claude icon as virtual button like this", the landing page's
          WhatsApp button): opens the same panel; hidden while the panel is open */}
      {aiStaff && aiReady && !aiOpen && !AI_FAB_HIDDEN.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`)) && (
        <button type="button" className="ai-fab" onClick={openAi} aria-label={t('aiPanel.title', 'Traseallo AI')} title={t('aiPanel.title', 'Traseallo AI')}>
          <ClaudeMark size={26} />
          <span className="ai-fab-label">{t('aiPanel.title', 'Traseallo AI')}</span>
          {aiDot && <span className="ai-fab-dot" aria-hidden="true" />}
        </button>
      )}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        navItems={paletteNav}
        sources={paletteSources}
      />
    </div>
  );
}
