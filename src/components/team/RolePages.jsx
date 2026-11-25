/**
 * RolePages: the pages a role opens, as sidebar items with a switch each (Team T3, Figma "Simplify · Team" A2
 * 315:280). Admin only pages sit in one locked row. Used by Add a team member (new role) and Settings › Roles.
 *
 *   <RolePages modules={modules} onChange={setModules} />
 */
import { useTranslation } from 'react-i18next';
import { Lock } from 'iconoir-react';
import { routeLabel } from '../shell/navConfig';
import { AREAS, ADMIN_ONLY_PATHS, hasArea, setArea } from './roleAreas';
import './team.css';

const DESC = {
  dispatch: 'Find any order on the map, board and list, see who has it, assign drivers',
  drivers: 'The driver list, adding drivers and each driver’s details',
  merchants: 'The merchant list, adding merchants and each merchant’s details',
  cashflow: 'Wallet, Invoices, COD reconciliation, Merchant payouts and Driver earnings',
  reports: 'Numbers for any dates, with downloads',
};

export const listText = (items, lang) => {
  try { return new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(items); }
  catch { return items.join(', '); }
};

export default function RolePages({ modules, onChange, disabled = false }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="tm-pages">
      {AREAS.map(a => {
        const on = hasArea(modules, a);
        const Icon = a.Icon;
        const label = routeLabel(t, a.path);
        return (
          <div key={a.key} className={`tm-page${on ? ' is-on' : ''}`}>
            <span className="tm-page-icon"><Icon size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" /></span>
            <span className="tm-page-text">
              <b>{label}</b>
              <small>{t(`team.area.${a.key}`, DESC[a.key])}</small>
            </span>
            <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
              className={`tm-switch${on ? ' is-on' : ''}`} onClick={() => onChange(setArea(modules, a, !on))}>
              <span aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <div className="tm-page is-admin">
        <span className="tm-page-icon"><Lock width={17} height={17} aria-hidden="true" /></span>
        <span className="tm-page-text">
          <b>{listText(ADMIN_ONLY_PATHS.map(p => routeLabel(t, p)), i18n.language)}</b>
          <small>{t('team.area.admin_only', 'Only admins open these, so they are not part of a role')}</small>
        </span>
        <span className="tm-chip">{t('team.admins_only', 'Admins only')}</span>
      </div>
    </div>
  );
}
