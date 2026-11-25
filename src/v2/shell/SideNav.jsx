/*
 * Shell/SideNav (SH-1): light sidebar, navy active item, 248 expanded / 72 rail /
 * 300 drawer on phones. Footer: plan chip, Help, user block with its menu.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  PanelLeftClose, PanelLeftOpen, ChevronRight, CircleQuestionMark, EllipsisVertical,
  LogOut, Settings, ArrowLeftRight, X,
} from 'lucide-react';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { initials } from '../components/ui';
import { leaveV2 } from '../uiVersion';

export const HELP_URL = 'https://traseallo.com/support';

function NavItem({ item, active, rail, count, onNavigate, t }) {
  const label = t(`v2.nav.${item.key}`, item.label);
  return (
    <Link
      to={item.to}
      className={`v2-nav__item${active ? ' is-active' : ''}`}
      aria-current={active ? 'page' : undefined}
      title={rail ? label : undefined}
      onClick={onNavigate}
    >
      {active && <span className="v2-nav__indicator" aria-hidden="true" />}
      <item.Icon className="v2-nav__icon" aria-hidden="true" strokeWidth={2} />
      <span className="v2-nav__label">{label}</span>
      {count > 0 && (
        <span className="v2-nav__count v2-num" aria-label={t('v2.nav.to_assign_count', '{{count}} to assign', { count })}>
          {count}
        </span>
      )}
    </Link>
  );
}

export default function SideNav({
  items, activeKey, rail, drawer, onToggleRail, onCloseDrawer, onNavigate,
  companyName, user, roleLabel, planChip, onOpenPlans, ordersCount, canSettings, onLogout,
}) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const main = items.filter((i) => !i.group);
  const setup = items.filter((i) => i.group === 'setup');

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  const userName = user?.full_name || user?.username || '';

  return (
    <aside
      className={`v2-sidenav${rail ? ' is-rail' : ''}${drawer ? ' is-drawer' : ''}`}
      aria-label={t('v2.nav.aria', 'Main menu')}
    >
      <div className="v2-sidenav__header">
        <span className="v2-sidenav__logo" aria-hidden="true">{initials(companyName)}</span>
        <span className="v2-sidenav__company" title={companyName}>{companyName}</span>
        {drawer ? (
          <button type="button" className="v2-iconbtn v2-iconbtn--s v2-iconbtn--muted" onClick={onCloseDrawer}
            aria-label={t('v2.nav.close_menu', 'Close menu')} title={t('v2.nav.close_menu', 'Close menu')}>
            <X aria-hidden="true" strokeWidth={2} />
          </button>
        ) : (
          <button type="button" className="v2-iconbtn v2-iconbtn--s v2-iconbtn--muted v2-sidenav__collapse" onClick={onToggleRail}
            aria-label={rail ? t('v2.nav.expand', 'Expand menu') : t('v2.nav.collapse', 'Collapse menu')}
            title={rail ? t('v2.nav.expand', 'Expand menu') : t('v2.nav.collapse', 'Collapse menu')}
            aria-expanded={!rail}>
            {rail ? <PanelLeftOpen aria-hidden="true" strokeWidth={2} /> : <PanelLeftClose aria-hidden="true" strokeWidth={2} />}
          </button>
        )}
      </div>

      <nav className="v2-nav">
        {main.map((item) => (
          <NavItem key={item.key} item={item} active={activeKey === item.key} rail={rail} t={t}
            count={item.key === 'orders' ? ordersCount : 0} onNavigate={onNavigate} />
        ))}
        {setup.length > 0 && (
          <div className="v2-nav__section" role="presentation">
            <span className="v2-nav__section-label">{t('v2.nav.setup', 'Setup')}</span>
          </div>
        )}
        {setup.map((item) => (
          <NavItem key={item.key} item={item} active={activeKey === item.key} rail={rail} t={t} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="v2-sidenav__spacer" />

      <div className="v2-sidenav__footer">
        {planChip && (
          <button type="button" className={`v2-trialchip v2-tone--${planChip.tone}`} onClick={onOpenPlans}
            title={rail ? planChip.label : undefined}>
            <planChip.Icon className="v2-trialchip__icon" aria-hidden="true" strokeWidth={2} />
            <span className="v2-trialchip__label">{planChip.label}</span>
            <ChevronRight className="v2-trialchip__chevron v2-flip-rtl" aria-hidden="true" strokeWidth={2} />
          </button>
        )}
        <a className="v2-nav__item" href={HELP_URL} target="_blank" rel="noopener noreferrer" title={rail ? t('v2.nav.help', 'Help') : undefined}>
          <CircleQuestionMark className="v2-nav__icon" aria-hidden="true" strokeWidth={2} />
          <span className="v2-nav__label">{t('v2.nav.help', 'Help')}</span>
        </a>
        <div className="v2-sidenav__divider" />
        <div className="v2-user" ref={menuRef}>
          <button type="button" className="v2-user__button" onClick={() => setMenuOpen((o) => !o)}
            aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t('v2.nav.account_menu', 'Account menu')}>
            <span className="v2-avatar" aria-hidden="true">{initials(userName)}</span>
            <span className="v2-user__text">
              <span className="v2-user__name">{userName}</span>
              <span className="v2-user__role">{roleLabel}</span>
            </span>
            <EllipsisVertical className="v2-user__menu-icon" aria-hidden="true" strokeWidth={2} />
          </button>
          {menuOpen && (
            <div className="v2-menu v2-user__menu" role="menu">
              <div className="v2-menu__lang">
                <span className="v2-menu__caption">{t('v2.nav.language', 'Language')}</span>
                <LanguageSwitcher variant="compact" />
              </div>
              {canSettings && (
                <Link to="/settings" className="v2-menu__item" role="menuitem" onClick={() => { setMenuOpen(false); onNavigate?.(); }}>
                  <Settings aria-hidden="true" strokeWidth={2} />{t('v2.nav.settings', 'Settings')}
                </Link>
              )}
              <button type="button" className="v2-menu__item" role="menuitem" onClick={leaveV2}>
                <ArrowLeftRight aria-hidden="true" strokeWidth={2} />{t('v2.nav.back_to_v1', 'Back to the current dashboard')}
              </button>
              <button type="button" className="v2-menu__item" role="menuitem" onClick={onLogout}>
                <LogOut aria-hidden="true" strokeWidth={2} />{t('v2.nav.sign_out', 'Sign out')}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
