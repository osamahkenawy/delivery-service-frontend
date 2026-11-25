/*
 * Dashboard 2.0 app shell (SH-1). Wraps every staff page while the 2.0
 * preview is on (see ../uiVersion.js). Pages that have a 2.0 version render
 * edge to edge in the content area; today's pages render inside it as they are.
 */
import { useContext, useEffect, useMemo, useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TriangleAlert, CircleAlert } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import CommandPalette from '../../components/CommandPalette';
import UpgradeModal from '../../components/dashboard/UpgradeModal';
import { applyDocumentLanguage } from '../../components/LanguageSwitcher';
import { getNavForRole, iconMap, navSections } from '../../components/Layout';
import usePlanUsage from '../../hooks/usePlanUsage';
import api from '../../lib/api';
import { isRtlLang } from '../../lib/rtl';
import { Banner, Button } from '../components/ui';
import { formatTime } from '../lib/time';
import { navForUser, activeNavKey, V2_NAV } from './nav';
import { planStatus } from './planStatus';
import { ToastProvider } from '../components/overlays';
import SideNav from './SideNav';
import TopBar from './TopBar';
import '../../styles/v2/v2.css';
import './shell.css';

const RAIL_KEY = 'v2_nav_rail';
const BANNER_KEY = 'v2_plan_banner_dismissed';
const FONT_LINK_ID = 'v2-fonts';

/** Width class from the Web · Layout breakpoints: desktop ≥1280 · tablet (rail) 768–1279 · phone <768 */
function useViewport() {
  const read = () => (window.innerWidth < 768 ? 'phone' : window.innerWidth < 1280 ? 'tablet' : 'desktop');
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const onResize = () => setVp(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return vp;
}

const readStore = (store, key) => { try { return store.getItem(key); } catch { return null; } };
const writeStore = (store, key, value) => { try { if (value === null) store.removeItem(key); else store.setItem(key, value); } catch { /* blocked */ } };

export default function V2Layout({ children, page = 'legacy' }) {
  const { user, tenant, logout } = useContext(AuthContext);
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const viewport = useViewport();
  const plan = usePlanUsage();

  const [railPref, setRailPref] = useState(() => readStore(localStorage, RAIL_KEY) === '1');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [toAssign, setToAssign] = useState(0);
  const [bannerDismissed, setBannerDismissed] = useState(() => readStore(sessionStorage, BANNER_KEY));

  const timeZone = tenant?.timezone || user?.tenant?.timezone || 'Asia/Dubai';
  const items = useMemo(() => navForUser(user), [user]);
  const activeKey = activeNavKey(location.pathname);
  const rail = viewport === 'tablet' || (viewport === 'desktop' && railPref);
  const isPhone = viewport === 'phone';

  // Tokens and fonts live on <body> so portals (palette, menus, modals) get them too
  useEffect(() => {
    document.body.classList.add('v2-app');
    if (!document.getElementById(FONT_LINK_ID)) {
      const link = document.createElement('link');
      link.id = FONT_LINK_ID;
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&family=Noto+Sans+Arabic:wght@400;500;600&display=swap';
      document.head.appendChild(link);
    }
    return () => document.body.classList.remove('v2-app');
  }, []);

  useEffect(() => { applyDocumentLanguage(i18n.resolvedLanguage || i18n.language); }, [i18n.language, i18n.resolvedLanguage]);
  useEffect(() => { setDrawerOpen(false); }, [location.pathname]);
  // Pages open the plan sheet with window.dispatchEvent(new Event('v2-open-plans'))
  useEffect(() => {
    const open = () => setPlansOpen(true);
    window.addEventListener('v2-open-plans', open);
    return () => window.removeEventListener('v2-open-plans', open);
  }, []);

  // Orders badge = orders waiting to be assigned (pending + confirmed)
  const canSeeOrders = items.some((i) => i.key === 'orders');
  useEffect(() => {
    if (!canSeeOrders) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const res = await api.get('/orders/stats');
        if (alive && res?.success) setToAssign((Number(res.data?.pending) || 0) + (Number(res.data?.confirmed) || 0));
      } catch { /* the badge is a hint; keep the last value */ }
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [canSeeOrders, location.pathname]);

  const toggleRail = useCallback(() => {
    setRailPref((r) => { writeStore(localStorage, RAIL_KEY, r ? null : '1'); return !r; });
  }, []);

  // Command palette: the 2.0 menu first, then every other page the role can open today
  const paletteNav = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      seen.add(item.to);
      out.push({ path: item.to, label: t(`v2.nav.${item.key}`, item.label), section: t('v2.nav.menu', 'Menu'), Icon: item.Icon });
    }
    for (const section of getNavForRole(user?.role || 'admin', user?.permitted_modules)) {
      for (const item of section.items) {
        if (seen.has(item.path) || item.path.startsWith('/driver/')) continue;
        seen.add(item.path);
        out.push({ path: item.path, label: t(`common.${item.labelKey}`), section: t(`common.${section.titleKey}`), Icon: iconMap[item.iconKey] });
      }
    }
    return out;
  }, [items, user?.role, user?.permitted_modules, t, i18n.language]);
  const paletteSources = useMemo(() => {
    const has = (p) => paletteNav.some((n) => n.path === p);
    return { orders: has('/orders'), drivers: has('/drivers'), merchants: has('/clients'), newOrder: has('/orders') };
  }, [paletteNav]);

  // Title: the 2.0 name for the area, else today's page name
  const title = useMemo(() => {
    const exact = V2_NAV.find((i) => i.to === location.pathname);
    if (exact) return t(`v2.nav.${exact.key}`, exact.label);
    const legacy = navSections.flatMap((s) => s.items).find((i) => location.pathname.startsWith(i.path));
    if (legacy) return t(`common.${legacy.labelKey}`);
    const area = V2_NAV.find((i) => i.key === activeKey);
    return area ? t(`v2.nav.${area.key}`, area.label) : '';
  }, [location.pathname, activeKey, t, i18n.language]);

  const status = planStatus(plan, { t, timeZone, formatTime: (d) => formatTime(d, { timeZone }) });
  const banner = status.banner && !(status.banner.dismissKey && bannerDismissed === status.banner.dismissKey)
    ? status.banner : null;
  const dismissBanner = () => {
    writeStore(sessionStorage, BANNER_KEY, status.banner.dismissKey);
    setBannerDismissed(status.banner.dismissKey);
  };

  const role = user?.role;
  const roleLabel = role === 'dispatcher' ? t('v2.role.dispatcher', 'Dispatcher')
    : role === 'super_admin' ? t('roles.super_admin', 'Super admin')
      : t('v2.role.admin', 'Admin');
  const companyName = user?.tenant_name || tenant?.name || 'Traseallo';
  const isRtl = isRtlLang(i18n.language);
  // Toasts centre on the page area, not the sidebar
  const sidebarW = isPhone ? 0 : rail ? 72 : 248;
  useEffect(() => { document.body.style.setProperty('--v2-sidebar-w', `${sidebarW}px`); }, [sidebarW]);

  const handleLogout = async () => { await logout(); navigate('/login'); };

  return (
    <ToastProvider>
    <div className={`v2-shell${rail ? ' is-rail' : ''}${isPhone ? ' is-phone' : ''}`} dir={isRtl ? 'rtl' : 'ltr'}>
      <a className="v2-skip" href="#v2-main">{t('v2.nav.skip', 'Skip to content')}</a>
      {isPhone && drawerOpen && <div className="v2-scrim" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
      {(!isPhone || drawerOpen) && (
        <SideNav
          items={items}
          activeKey={activeKey}
          rail={rail && !isPhone}
          drawer={isPhone}
          onToggleRail={toggleRail}
          onCloseDrawer={() => setDrawerOpen(false)}
          onNavigate={() => isPhone && setDrawerOpen(false)}
          companyName={companyName}
          user={user}
          roleLabel={roleLabel}
          planChip={role === 'dispatcher' ? null : status.chip}
          onOpenPlans={() => setPlansOpen(true)}
          ordersCount={toAssign}
          canSettings={items.some((i) => i.key === 'settings')}
          onLogout={handleLogout}
        />
      )}
      <div className="v2-page">
        <TopBar
          title={title}
          onOpenSearch={() => setPaletteOpen(true)}
          onOpenDrawer={() => setDrawerOpen(true)}
          showMenuButton={isPhone}
        />
        <main id="v2-main" className={`v2-main${page === 'legacy' ? ' v2-main--legacy' : ''}`} tabIndex={-1}>
          {banner && (
            <div className="v2-banner-slot">
              <Banner
                tone={banner.tone}
                icon={banner.tone === 'danger' ? CircleAlert : TriangleAlert}
                title={banner.title}
                action={role === 'dispatcher' ? null : (
                  <Button size="s" onClick={() => setPlansOpen(true)}>{t('v2.plan.choose', 'Choose a plan')}</Button>
                )}
                onDismiss={banner.dismissKey ? dismissBanner : undefined}
                dismissLabel={t('v2.common.dismiss', 'Dismiss')}
              >
                {banner.message}
              </Banner>
            </div>
          )}
          {children}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} navItems={paletteNav} sources={paletteSources} />
      {plansOpen && <UpgradeModal onClose={() => setPlansOpen(false)} />}
    </div>
    </ToastProvider>
  );
}
