/**
 * Imports.jsx — Operations › Import (/bulk-import): a company brings what it has from its previous
 * system, from CSV or Excel files, each checked before anything is saved. Tabs: Open orders
 * (BulkImport), Merchants, Drivers, Past orders, Opening balances (ImportWizard); the last two are
 * admin only. ?tab= opens one; a tab keeps its file while another one is open.
 */
import { useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Upload, Package, Archive, Shop, Truck, Coins, Lock } from 'iconoir-react';
import { api } from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import BulkImport from './BulkImport';
import ImportWizard from '../components/imports/ImportWizard';
import './Imports.css';

const TABS = [
  { key: 'orders', Icon: Package, label: 'Open orders', sub: 'Orders still to deliver, with their recipients, packages and cash on delivery. They go to dispatch like any new order.' },
  { key: 'merchants', Icon: Shop, label: 'Shippers', sub: 'Your shippers with their contacts, addresses, zones, delivery fees and portal access.' },
  { key: 'drivers', Icon: Truck, label: 'Drivers', sub: 'Your drivers with their vehicles, zones and commissions. Each one gets a driver app login.' },
  { key: 'history', Icon: Archive, label: 'Past orders', sub: 'Orders already delivered, failed, returned or cancelled, for your reports and search. Saved as they were.', admin: true },
  { key: 'balances', Icon: Coins, label: 'Opening balances', sub: 'What you owed each merchant, or each merchant owed you, when you left your previous system.', admin: true },
];

export default function Imports() {
  const { t } = useTranslation();
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(x => x.key === params.get('tab')) ? params.get('tab') : 'orders';
  const [visited, setVisited] = useState(() => new Set([tab]));
  const [runs, setRuns] = useState([]);

  const loadRuns = useCallback(() => {
    api.get('/imports/runs', { params: { limit: 50 } })
      .then(r => { if (r?.success) setRuns(r.data || []); })
      .catch(() => {});
  }, []);
  useEffect(() => { loadRuns(); }, [loadRuns]);
  useEffect(() => { setVisited(v => (v.has(tab) ? v : new Set([...v, tab]))); }, [tab]);

  const open = (key) => setParams(p => {
    const next = new URLSearchParams(p);
    if (key === 'orders') next.delete('tab'); else next.set('tab', key);
    return next;
  }, { replace: true });
  const current = TABS.find(x => x.key === tab);

  return (
    <div className="blk-page imp-page">
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><Upload width={26} height={26} /></div>
          <div>
            <h1 className="module-hero-title">{t('imports.title', 'Import')}</h1>
            <p className="module-hero-sub">{t('imports.subtitle', 'Bring your orders, merchants, drivers and balances from your previous system, from CSV or Excel files. Every file is checked before anything is saved.')}</p>
          </div>
        </div>
      </div>

      <div className="imp-tabs" role="tablist" aria-label={t('imports.title', 'Import')}>
        {TABS.map(x => (
          <button key={x.key} type="button" role="tab" id={`imp-tab-${x.key}`} aria-selected={tab === x.key} aria-controls={`imp-panel-${x.key}`}
            className={`imp-tab${tab === x.key ? ' is-active' : ''}`} onClick={() => open(x.key)}>
            <x.Icon width={16} height={16} aria-hidden="true" />
            <span>{t(`imports.tabs.${x.key}`, x.label)}</span>
            {x.admin && !isAdmin && <Lock width={13} height={13} aria-label={t('imports.admin_only_short', 'Admin only')} />}
          </button>
        ))}
      </div>
      <p className="imp-tab-sub">{t(`imports.tab_sub.${tab}`, current.sub)}</p>

      {TABS.filter(x => visited.has(x.key)).map(x => (
        <div key={x.key} role="tabpanel" id={`imp-panel-${x.key}`} aria-labelledby={`imp-tab-${x.key}`} hidden={tab !== x.key}>
          {x.key === 'orders' ? <BulkImport embedded />
            : x.admin && !isAdmin ? (
              <div className="imp-locked">
                <Lock width={18} height={18} aria-hidden="true" />
                {t('imports.admin_only', 'Only an admin can import past orders and opening balances. Ask an admin of your account.')}
              </div>
            ) : <ImportWizard kind={x.key} runs={runs} onImported={loadRuns} />}
        </div>
      ))}
    </div>
  );
}
