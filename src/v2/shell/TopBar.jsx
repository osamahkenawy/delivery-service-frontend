/*
 * Shell/TopBar (SH-1): 64 high. Title · search (opens the command palette,
 * Ctrl K / ⌘K) · Scan · bell · help. On phones the menu button opens the
 * sidebar drawer and search collapses to an icon.
 */
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Menu, Search, ScanBarcode, CircleQuestionMark } from 'lucide-react';
import NotificationBell from '../../components/NotificationBell';
import { shortcutLabel } from '../../components/CommandPalette';
import { IconButton, Kbd } from '../components/ui';
import { HELP_URL } from './SideNav';

export default function TopBar({ title, onOpenSearch, onOpenDrawer, showMenuButton }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const searchLabel = t('v2.top.search', 'Search orders, phones, drivers, customers…');

  return (
    <header className="v2-topbar">
      {showMenuButton && (
        <IconButton icon={Menu} label={t('v2.nav.open_menu', 'Open menu')} onClick={onOpenDrawer} />
      )}
      <div className="v2-topbar__title-area">
        <h1 className="v2-topbar__title">{title}</h1>
      </div>
      <button type="button" className="v2-searchfield" onClick={onOpenSearch} aria-label={searchLabel} aria-keyshortcuts="Control+K Meta+K">
        <Search className="v2-searchfield__icon" aria-hidden="true" strokeWidth={2} />
        <span className="v2-searchfield__text">{searchLabel}</span>
        <Kbd>{shortcutLabel()}</Kbd>
      </button>
      <IconButton icon={Search} label={searchLabel} className="v2-topbar__search-icon" onClick={onOpenSearch} />
      <button type="button" className="v2-btn v2-btn--secondary v2-topbar__scan" onClick={() => navigate('/barcode')}>
        <ScanBarcode aria-hidden="true" strokeWidth={2} />
        <span>{t('v2.top.scan', 'Scan')}</span>
      </button>
      <NotificationBell variant="v2" />
      <IconButton icon={CircleQuestionMark} label={t('v2.nav.help', 'Help')}
        onClick={() => window.open(HELP_URL, '_blank', 'noopener,noreferrer')} className="v2-topbar__help" />
    </header>
  );
}
