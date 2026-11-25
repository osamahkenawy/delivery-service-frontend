/**
 * Which warehouse an order is in: asked when the team puts orders In Transit and the company has
 * hubs (Logistics › Warehouses). useWarehouses() is the company's active hubs, loaded once per page
 * load and shared (null while loading, [] when it has none). A warehouse that is only a pickup place
 * ("Orders leave from here") is never one of them.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Xmark, Building, Check } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import './WarehousePicker.css';

let cache = null;
let pending = null;
const listeners = new Set();
// The server sends hubs by default (and when asked); rows from it are checked again here
const isHub = (w) => !!w && w.is_hub !== false;

function load(force = false) {
  if (cache && !force) return Promise.resolve(cache);
  if (!pending) {
    pending = api.get('/warehouses', { params: { use: 'hub' } })
      .then(r => { cache = r?.success && Array.isArray(r.data) ? r.data.filter(isHub) : (cache || []); listeners.forEach(f => f(cache)); return cache; })
      .catch(() => cache || [])
      .finally(() => { pending = null; });
  }
  return pending;
}

/** Reload after warehouses change (the Warehouses page, or a WAREHOUSE_REQUIRED answer) */
export const reloadWarehouses = () => load(true);

export function useWarehouses() {
  const [list, setList] = useState(cache);
  useEffect(() => {
    listeners.add(setList);
    load().then(setList);
    return () => { listeners.delete(setList); };
  }, []);
  return list;
}

/**
 * open, count (orders being moved), current (the warehouse the order is in now, if any),
 * isAdmin (offers "Manage warehouses"), onPick(warehouse), onClose()
 */
export default function WarehousePicker({ open, count = 1, current = null, isAdmin = false, busy = false, onPick, onClose }) {
  const { t } = useTranslation();
  const list = useWarehouses();
  const [chosen, setChosen] = useState(null);
  const dialogRef = useModalA11y(open, onClose);

  useEffect(() => {
    if (!open) return;
    reloadWarehouses(); // what each holds now, fresh
    setChosen(null);
  }, [open]);

  if (!open) return null;
  const choices = (list || []).filter(w => w.is_active !== false && isHub(w));
  const pick = choices.find(w => w.id === chosen);

  return (
    <div className="whp-overlay" onClick={onClose}>
      <div ref={dialogRef} className="whp-modal" role="dialog" aria-modal="true" aria-labelledby="whp-title" onClick={e => e.stopPropagation()}>
        <div className="whp-header">
          <div className="whp-header-icon" aria-hidden="true"><Building width={22} height={22} /></div>
          <div>
            <h3 id="whp-title" className="whp-title">{t('warehouses.picker.title', 'Which warehouse is it in?')}</h3>
            <p className="whp-subtitle">
              {count > 1
                ? t('warehouses.picker.sub_many', '{{count}} orders go In Transit at the warehouse you choose.', { count })
                : t('warehouses.picker.sub_one', 'The order goes In Transit at the warehouse you choose.')}
            </p>
          </div>
          <button type="button" className="whp-close" onClick={onClose} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={18} height={18} aria-hidden="true" />
          </button>
        </div>

        <div className="whp-list" role="radiogroup" aria-labelledby="whp-title">
          {list === null && <p className="whp-empty">{t('common.loading', 'Loading…')}</p>}
          {list !== null && !choices.length && (
            <p className="whp-empty">{t('warehouses.picker.none', 'Your company has no warehouses yet.')}</p>
          )}
          {choices.map(w => {
            const here = current != null && Number(current) === Number(w.id);
            const place = [w.area, w.city].filter(Boolean).join(', ');
            return (
              <button key={w.id} type="button" role="radio" aria-checked={chosen === w.id} disabled={here}
                className={`whp-item${chosen === w.id ? ' active' : ''}${here ? ' here' : ''}`} onClick={() => setChosen(w.id)}>
                <span className="whp-radio" aria-hidden="true">{chosen === w.id && <Check width={12} height={12} />}</span>
                <span className="whp-item-main">
                  <span className="whp-item-name">{w.name}{w.code ? <span className="whp-code">{w.code}</span> : null}</span>
                  {place && <span className="whp-item-place">{place}</span>}
                </span>
                <span className="whp-item-count">
                  {here ? t('warehouses.picker.here', 'It is here now') : t('warehouses.picker.holds', '{{count}} in it now', { count: w.now_count || 0 })}
                </span>
              </button>
            );
          })}
        </div>

        <div className="whp-actions">
          {isAdmin && <Link to="/warehouses" className="whp-manage" onClick={onClose}>{t('warehouses.picker.manage', 'Manage warehouses')}</Link>}
          <span style={{ flex: 1 }} />
          <button type="button" className="whp-cancel" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
          <button type="button" data-modal-primary className="whp-confirm" disabled={!pick || busy} onClick={() => pick && onPick(pick)}>
            {count > 1
              ? t('warehouses.picker.confirm_many', 'Put {{count}} orders here', { count })
              : t('warehouses.picker.confirm_one', 'Put it here')}
          </button>
        </div>
      </div>
    </div>
  );
}
