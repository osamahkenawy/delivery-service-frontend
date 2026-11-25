/**
 * ZoneFilter — the zone filter of Dispatch and Orders (owner, Nov 17 2026: "zones in dispatch don't bring all the zones;
 * search with zones and multi-select several zones in a very nice way; in Orders it is shown badly, add zones there too").
 *
 * Every active zone of the company (GET /zones, loaded once per page load), grouped by emirate, with a search box, a tick
 * box per zone and per emirate (all of that emirate), and the number of open orders per zone when the page passes them.
 *
 *   useZones()                   → { zones: [{ id, name, emirate }], loading }
 *   <ZonePicker …/>               the panel itself (Dispatch puts it inside its own filter menu)
 *     zones, value (zone ids as strings), onChange(ids), counts ({ [id]: n }, optional), onDone()
 *     live: true  → every tick applies at once (Dispatch filters the board in the browser)
 *           false → ticks are a draft, applied with the Show button (Orders asks the server)
 *   <ZoneFilter …/>              a button for a row of filters + the panel in a popover (Orders page)
 *     value (ids), onChange(ids), counts, className
 *   zoneFilterText(t, zones, ids) "All" / the zone's name / "3 zones"
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Check, MapPin, NavArrowDown, Xmark } from 'iconoir-react';
import api from '../lib/api';
import usePopSide from '../lib/popSide';
import './ZoneFilter.css';

let cache = null;      // the zones, once loaded
let pending = null;    // the request while it runs

const loadZones = () => {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = api.get('/zones')
      .then(r => {
        cache = (r?.success && Array.isArray(r.data) ? r.data : [])
          .filter(z => z.is_active !== false && z.is_active !== 0)
          .map(z => ({ id: String(z.id), name: String(z.name || '').trim() || `#${z.id}`, emirate: String(z.emirate || '').trim() }));
        return cache;
      })
      .catch(() => [])
      .finally(() => { pending = null; });
  }
  return pending;
};

export function useZones() {
  const [zones, setZones] = useState(cache || []);
  const [loading, setLoading] = useState(!cache);
  useEffect(() => {
    let live = true;
    loadZones().then(z => { if (live) { setZones(z); setLoading(false); } });
    return () => { live = false; };
  }, []);
  return { zones, loading };
}

export function zoneFilterText(t, zones, ids) {
  if (!ids?.length) return t('zoneFilter.all', 'All');
  if (ids.length === 1) return zones.find(z => z.id === String(ids[0]))?.name || t('zoneFilter.one', '1 zone');
  return t('zoneFilter.n', { count: ids.length, defaultValue: '{{count}} zones' });
}

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function ZonePicker({ zones, value = [], onChange, counts, onDone, live = true, loading = false }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState(value.map(String));
  const sel = live ? value.map(String) : draft;
  const set = (ids) => (live ? onChange?.(ids) : setDraft(ids));
  const selSet = useMemo(() => new Set(sel), [sel]);

  // The emirates in order, each with its zones (search on the zone and the emirate)
  const groups = useMemo(() => {
    const s = norm(q.trim());
    const byEm = new Map();
    for (const z of zones) {
      if (s && !norm(z.name).includes(s) && !norm(z.emirate).includes(s)) continue;
      const key = z.emirate || '';
      if (!byEm.has(key)) byEm.set(key, []);
      byEm.get(key).push(z);
    }
    return [...byEm.entries()]
      .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
      .map(([emirate, list]) => ({ emirate, list: list.sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [zones, q]);
  const shownIds = groups.flatMap(g => g.list.map(z => z.id));

  const toggle = (id) => set(selSet.has(id) ? sel.filter(x => x !== id) : [...sel, id]);
  const setGroup = (ids, on) => set(on ? [...new Set([...sel, ...ids])] : sel.filter(x => !ids.includes(x)));
  const count = (id) => (counts ? Number(counts[id] || 0) : null);

  return (
    <div className="zfl-panel">
      <label className="zfl-search">
        <Search width={16} height={16} aria-hidden="true" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus
          placeholder={t('zoneFilter.search', { count: zones.length, defaultValue: 'Search {{count}} zones' })}
          aria-label={t('zoneFilter.search_label', 'Search zones')} />
        {q && <button type="button" className="zfl-search-clear" onClick={() => setQ('')} aria-label={t('common.clear', 'Clear')}><Xmark width={14} height={14} /></button>}
      </label>

      {sel.length > 0 && (
        <div className="zfl-chips" aria-label={t('zoneFilter.chosen', 'Chosen zones')}>
          {sel.slice(0, 6).map(id => (
            <button type="button" key={id} className="zfl-chip" onClick={() => toggle(id)}
              aria-label={t('zoneFilter.remove', { zone: zones.find(z => z.id === id)?.name || id, defaultValue: 'Remove {{zone}}' })}>
              <bdi>{zones.find(z => z.id === id)?.name || id}</bdi><Xmark width={12} height={12} aria-hidden="true" />
            </button>
          ))}
          {sel.length > 6 && <span className="zfl-chip-more">{t('zoneFilter.more', { count: sel.length - 6, defaultValue: '+{{count}} more' })}</span>}
        </div>
      )}

      <div className="zfl-list" role="group" aria-label={t('zoneFilter.label', 'Zone')}>
        {loading && !zones.length && <p className="zfl-empty">{t('zoneFilter.loading', 'Loading the zones…')}</p>}
        {!loading && !zones.length && <p className="zfl-empty">{t('zoneFilter.none', 'No zones yet. Add them in Areas and prices.')}</p>}
        {zones.length > 0 && !groups.length && <p className="zfl-empty">{t('zoneFilter.no_match', { q, defaultValue: 'No zone matches “{{q}}”.' })}</p>}
        {groups.map(g => {
          const ids = g.list.map(z => z.id);
          const on = ids.filter(id => selSet.has(id)).length;
          const open = counts ? g.list.reduce((s, z) => s + (count(z.id) || 0), 0) : null;
          return (
            <div key={g.emirate || '_'} className="zfl-group">
              <label className="zfl-group-head">
                <input type="checkbox" checked={on === ids.length} ref={el => { if (el) el.indeterminate = on > 0 && on < ids.length; }}
                  onChange={e => setGroup(ids, e.target.checked)} />
                <span className="zfl-box" aria-hidden="true"><Check width={12} height={12} /></span>
                <span className="zfl-group-name">{g.emirate || t('zoneFilter.other', 'Other')}</span>
                <span className="zfl-group-n">{open != null && open > 0
                  ? t('zoneFilter.open_n', { count: open, defaultValue: '{{count}} open' })
                  : t('zoneFilter.zones_n', { count: ids.length, defaultValue: '{{count}} zones' })}</span>
              </label>
              {g.list.map(z => {
                const n = count(z.id);
                return (
                  <label key={z.id} className={`zfl-row${selSet.has(z.id) ? ' is-on' : ''}`}>
                    <input type="checkbox" checked={selSet.has(z.id)} onChange={() => toggle(z.id)} />
                    <span className="zfl-box" aria-hidden="true"><Check width={12} height={12} /></span>
                    <bdi className="zfl-name">{z.name}</bdi>
                    {n != null && n > 0 && <span className="zfl-n">{n}</span>}
                  </label>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="zfl-foot">
        <button type="button" className="zfl-link" onClick={() => set([])} disabled={!sel.length}>{t('zoneFilter.clear', 'Clear')}</button>
        {shownIds.length > 0 && q.trim() && (
          <button type="button" className="zfl-link" onClick={() => setGroup(shownIds, true)}>{t('zoneFilter.select_shown', { count: shownIds.length, defaultValue: 'Select these {{count}}' })}</button>
        )}
        <button type="button" className="zfl-done" onClick={() => { if (!live) onChange?.(draft); onDone?.(); }}>
          {live ? t('zoneFilter.done', 'Done')
            : sel.length ? t('zoneFilter.show_n', { count: sel.length, defaultValue: 'Show {{count}} zones' }) : t('zoneFilter.show_all', 'Show all zones')}
        </button>
      </div>
    </div>
  );
}

/** A button for a row of filters (Orders page) with the picker in a popover; applies with the Show button. */
export default function ZoneFilter({ value = [], onChange, counts, className = '' }) {
  const { t } = useTranslation();
  const { zones, loading } = useZones();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const popRef = useRef(null);
  const side = usePopSide(open, ref, popRef, 'end'); // never under the sidebar when the filter row wraps (lib/popSide.js)
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const ids = value.map(String);
  return (
    <div className={`zfl${className ? ` ${className}` : ''}`} ref={ref}>
      <button type="button" className={`zfl-btn${ids.length ? ' is-on' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MapPin width={15} height={15} aria-hidden="true" />
        <span className="zfl-btn-label">{t('zoneFilter.label', 'Zone')}</span>
        <b className="zfl-btn-value">{zoneFilterText(t, zones, ids)}</b>
        <NavArrowDown width={14} height={14} aria-hidden="true" />
      </button>
      {open && (
        <div className={`zfl-pop is-${side}`} ref={popRef} role="dialog" aria-label={t('zoneFilter.label', 'Zone')}>
          <ZonePicker zones={zones} loading={loading} value={ids} counts={counts} live={false}
            onChange={onChange} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
