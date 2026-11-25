/**
 * A zone's drivers (Zones page): see who works there, add drivers, move them to another zone or take
 * them out of it. Every change goes through MoveZoneDialog. onMoved(reply) lets the page reload.
 * Several zones per driver (Nov 17 2026): drivers who have this zone besides their main one are listed too, but only
 * those whose main zone it is can be moved or taken out here (a move changes the main zone); the others change their
 * zones in Edit driver.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, Search, Plus, NavArrowLeft, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import { fmtServerDateTime } from '../../lib/dates';
import useModalA11y from '../../hooks/useModalA11y';
import MoveZoneDialog from './MoveZoneDialog';
import './DriverZones.css';

const zonesOf = (d) => (Array.isArray(d.zone_ids) ? d.zone_ids : d.zone_id != null ? [d.zone_id] : []).map(String);

export default function ZoneDriversDialog({ zone, zones = [], onClose, onMoved }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [list, setList] = useState(null);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState([]);
  const [move, setMove] = useState(null); // { initialZone, lockZone } while the Move dialog is open
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const ref = useModalA11y(!!zone, onClose);

  const zoneId = zone?.id;
  useEffect(() => { setAdding(false); setSearch(''); setPicked([]); setMove(null); }, [zoneId]);

  useEffect(() => {
    if (!zoneId) return undefined;
    let stale = false;
    const params = new URLSearchParams({ is_active: 'true', limit: 200, sort: 'name' });
    if (!adding) params.append('zone_id', zoneId);
    if (search.trim()) params.append('search', search.trim());
    const timer = setTimeout(async () => {
      try {
        const r = await api.get(`/drivers?${params}`);
        if (stale) return;
        if (r?.success) { setList((r.data || []).filter(d => !adding || !zonesOf(d).includes(String(zoneId)))); setError(''); }
        else setError(r?.message || t('zones.drivers.load_failed', 'Could not load the drivers'));
      } catch {
        if (!stale) setError(t('zones.drivers.load_failed', 'Could not load the drivers'));
      }
    }, search ? 250 : 0);
    return () => { stale = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneId, adding, search, reload]);

  if (!zone) return null;

  const toggle = (id) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const switchView = (next) => { setAdding(next); setSearch(''); setPicked([]); setList(null); };
  const pickedDrivers = (list || []).filter(d => picked.includes(d.id));
  const moved = (r) => {
    setMove(null); setPicked([]); setAdding(false); setSearch(''); setList(null);
    setReload(n => n + 1);
    onMoved(r);
  };

  return (
    <>
      <div className="dz-overlay" onClick={onClose}>
        <div ref={ref} className="dz-dialog wide" role="dialog" aria-modal="true" aria-labelledby="dz-zone-title"
          onClick={e => e.stopPropagation()}>
          <div className="dz-head">
            <div className="dz-head-text">
              <h3 id="dz-zone-title">{adding
                ? t('zones.drivers.add_title', { zone: zone.name, defaultValue: 'Add drivers to {{zone}}' })
                : t('zones.drivers.title', { zone: zone.name, defaultValue: 'Drivers in {{zone}}' })}</h3>
              <p>{adding
                ? t('zones.drivers.add_sub', 'Choose who should work in this zone')
                : t('zones.drivers.sub', 'Who works in this zone now')}</p>
            </div>
            <button type="button" className="dz-close" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}>
              <Xmark width={14} height={14} />
            </button>
          </div>

          <div className="dz-search">
            <Search width={14} height={14} />
            <input type="text" value={search} onChange={e => setSearch(e.target.value)}
              placeholder={t('zones.drivers.search', 'Search by name or phone')}
              aria-label={t('zones.drivers.search', 'Search by name or phone')} />
          </div>

          <div className="dz-list">
            {error && <div role="alert" className="dz-error"><WarningTriangle width={14} height={14} /> {error}</div>}
            {!error && list === null && <p className="dz-note">{t('common.loading', 'Loading…')}</p>}
            {!error && list?.length === 0 && (
              <p className="dz-note">{search
                ? t('zones.drivers.no_match', 'No drivers found')
                : adding ? t('zones.drivers.none_to_add', 'Every active driver is already in this zone')
                  : t('zones.drivers.empty', 'No drivers in this zone yet')}</p>
            )}
            {(list || []).map(d => {
              const alsoHere = !adding && String(d.zone_id) !== String(zoneId); // this zone is one of their other zones
              return (
              <label key={d.id} className={`dz-row ${picked.includes(d.id) ? 'picked' : ''}${alsoHere ? ' is-also' : ''}`}>
                <input type="checkbox" checked={picked.includes(d.id)} onChange={() => toggle(d.id)} disabled={alsoHere}
                  aria-label={d.full_name} />
                <span className="dz-avatar">{d.full_name?.charAt(0)}</span>
                <span className="dz-row-text">
                  <span className="dz-row-name">{d.full_name}</span>
                  <span className="dz-row-sub">
                    {adding
                      ? d.zone_name || t('drivers.no_zone_assigned')
                      : [d.phone, t(`drivers.status.${d.status}`, { defaultValue: d.status })].filter(Boolean).join(' · ')}
                  </span>
                  {d.return_at && (
                    <span className="dz-row-sub">{t('drivers.cover_until', { time: fmtServerDateTime(d.return_at, 'en-AE'), defaultValue: 'On cover until {{time}}' })}</span>
                  )}
                  {alsoHere && (
                    <span className="dz-row-sub">{t('zones.drivers.other_zone', { zone: d.zone_name || '', defaultValue: 'Works here too. Main zone: {{zone}}. Change their zones on the Drivers page.' })}</span>
                  )}
                </span>
              </label>
              );
            })}
          </div>

          <div className="dz-foot">
            {adding ? (
              <>
                <button type="button" className="module-btn module-btn-outline on-light dz-foot-start" onClick={() => switchView(false)}>
                  <NavArrowLeft width={14} height={14} className="dz-flip" /> {t('common.back')}
                </button>
                <button type="button" className="module-btn module-btn-primary" disabled={!pickedDrivers.length}
                  onClick={() => setMove({ initialZone: zone.id, lockZone: true })}>
                  {t('zones.drivers.add_selected', 'Add selected')}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="module-btn module-btn-outline on-light dz-foot-start" onClick={() => switchView(true)}>
                  <Plus width={14} height={14} /> {t('zones.drivers.add', 'Add drivers')}
                </button>
                <button type="button" className="module-btn module-btn-outline on-light" disabled={!pickedDrivers.length}
                  onClick={() => setMove({ initialZone: 'none', lockZone: true })}>
                  {t('zones.drivers.remove', 'Remove from zone')}
                </button>
                <button type="button" className="module-btn module-btn-primary" disabled={!pickedDrivers.length}
                  onClick={() => setMove({ initialZone: '', lockZone: false })}>
                  {t('zones.drivers.move', 'Move selected')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <MoveZoneDialog open={!!move} drivers={pickedDrivers} zones={zones}
        initialZone={move?.initialZone} lockZone={move?.lockZone} hideZoneId={adding ? null : zone.id}
        onClose={() => setMove(null)} onMoved={moved} />
    </>
  );
}
