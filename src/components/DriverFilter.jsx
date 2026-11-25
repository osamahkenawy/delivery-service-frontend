/**
 * DriverFilter: the Orders page driver filter (owner, Nov 17 2026: "i want to search by driver"; the Dispatch Driver
 * menu got the same search that morning). A button in the row of filters, styled like ZoneFilter's, opening a popover
 * with a search (lib/pickMatch.js: name, status, phone typed with 0 or without the country code, plate) and the
 * drivers, Any driver on top. One driver at a time: a click, or Enter on the first match, applies and closes.
 * The popover opens on the side that fits beside the sidebar (lib/popSide.js); phones get the bottom sheet.
 *
 *   <DriverFilter drivers={[{ id, full_name, phone, vehicle_plate, status, ... }]} value="12" onChange={id => …} />
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, User, NavArrowDown, Xmark, Check } from 'iconoir-react';
import usePopSide from '../lib/popSide';
import { pickMatcher } from '../lib/pickMatch';
import { classifyDriver, compareByAvailability } from '../lib/driverAvailability';
import './ZoneFilter.css';

export default function DriverFilter({ drivers = [], value = '', onChange, className = '' }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  const popRef = useRef(null);
  const side = usePopSide(open, ref, popRef, 'end');

  useEffect(() => {
    if (!open) { setQ(''); return undefined; }
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  // Ready drivers first, as on Dispatch; the status under each name
  const options = useMemo(() => drivers
    .map(d => ({ ...d, _av: classifyDriver(d, t) }))
    .sort(compareByAvailability)
    .map(d => ({ value: String(d.id), label: d.full_name || `#${d.id}`, sub: d._av?.label || '',
      keys: [d.phone, d.vehicle_plate].filter(Boolean).join(' ') })), [drivers, t]);
  const match = pickMatcher(q);
  const shown = match ? options.filter(match) : options;
  const current = String(value || '');
  const chosen = options.find(o => o.value === current);
  const pick = (v) => { onChange?.(v); setOpen(false); };
  const label = t('dispatch.list.driver', 'Driver');

  return (
    <div className={`zfl${className ? ` ${className}` : ''}`} ref={ref}>
      <button type="button" className={`zfl-btn${current ? ' is-on' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <User width={15} height={15} aria-hidden="true" />
        <span className="zfl-btn-label">{label}</span>
        <b className="zfl-btn-value">{chosen?.label || (current ? t('dispatch.v2.one_driver', 'One driver') : t('dispatch.filter.all', 'All'))}</b>
        <NavArrowDown width={14} height={14} aria-hidden="true" />
      </button>
      {open && (
        <div className={`zfl-pop is-${side}`} ref={popRef} role="dialog" aria-label={label}>
          <div className="zfl-panel">
            <div className="zfl-search">
              <Search width={16} height={16} aria-hidden="true" />
              <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus
                placeholder={t('dispatch.search_drivers', 'Search drivers...')} aria-label={t('dispatch.search_drivers', 'Search drivers...')}
                onKeyDown={e => { if (e.key === 'Enter' && match && shown.length) { e.preventDefault(); pick(shown[0].value); } }} />
              {q && <button type="button" className="zfl-search-clear" onClick={() => setQ('')} aria-label={t('common.clear', 'Clear')}><Xmark width={14} height={14} /></button>}
            </div>
            <ul className="zfl-list zfl-opts" role="listbox" aria-label={label}>
              <li>
                <button type="button" role="option" aria-selected={!current} className={`zfl-opt${!current ? ' is-on' : ''}`} onClick={() => pick('')}>
                  <span className="zfl-opt-main"><span className="zfl-name">{t('dispatch.list.any_driver', 'Any driver')}</span></span>
                  {!current && <Check width={15} height={15} aria-hidden="true" />}
                </button>
              </li>
              {shown.map(o => (
                <li key={o.value}>
                  <button type="button" role="option" aria-selected={o.value === current} className={`zfl-opt${o.value === current ? ' is-on' : ''}`} onClick={() => pick(o.value)}>
                    <span className="zfl-opt-main">
                      <span className="zfl-name"><bdi>{o.label}</bdi></span>
                      {o.sub && <span className="zfl-opt-sub">{o.sub}</span>}
                    </span>
                    {o.value === current && <Check width={15} height={15} aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
            {!options.length && <p className="zfl-empty">{t('dispatch.v2.no_drivers', 'No drivers yet. Add them in Drivers.')}</p>}
            {options.length > 0 && match && !shown.length && <p className="zfl-empty">{t('dispatch.no_drivers_match', 'No drivers match')}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
