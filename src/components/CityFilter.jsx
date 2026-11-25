/**
 * CityFilter: the one city filter of the dashboard (owner, Nov 16 2026: "filter the city everywhere"). The choices and the
 * label come from lib/orderCities.js (Emirate in the UAE, the country's own division where listed, else City); the page keeps
 * the value in its link and sends it as ?city= (one API parameter, backend lib/order-city.js).
 *
 * Props: value ('' = all, NO_CITY = orders without one), onChange(value), variant:
 *   'pill'   a white pill with a pin, the label and the choice (Dispatch header, Cashflow pages)
 *   'select' a plain select for a row of filters ("Emirate: all" first), takes the row's own look (Orders page, List view)
 *   'map'    the Live map toolbar's select look (lv-top-day)
 * Shows nothing while there is nothing to choose.
 *
 * CityMultiFilter (Orders page, owner, Nov 24 2026: "الاماره ف الطلبات الفلتر يقدر يحدد كذا اماره"): several at once, with
 * tick boxes in a popover like the zone filter (ZoneFilter.css): All when none is ticked, else "Dubai, Sharjah", or the
 * count ("3 emirates") from three. The page sends them as one comma list (?city=Dubai,Sharjah; the server took lists
 * already), so a saved link with one city still works. Ticks are a draft until Done; Clear empties them.
 *   value (array of values, NO_CITY = not set), onChange(array), className
 */
import { useEffect, useMemo, useRef, useState, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, NavArrowDown, Check, Search, Xmark } from 'iconoir-react';
import { useOrderCities, NO_CITY } from '../lib/orderCities';
import { AuthContext } from '../context/AuthContext';
import { COUNTRY_REGION_LABEL, normalizeCountry, getRegions } from '../lib/regions';
import usePopSide from '../lib/popSide';
import './CityFilter.css';
import './ZoneFilter.css';

export default function CityFilter({ value = '', onChange, variant = 'pill', className = '' }) {
  const { t } = useTranslation();
  const { options, label, noneLabel, hasNone } = useOrderCities();
  const v = String(value || '');
  const known = options.find(o => o.value.toLowerCase() === v.toLowerCase());
  // A city in the link that isn't on the list any more stays shown until it is changed
  const extra = v && v !== NO_CITY && !known ? [{ value: v, label: v }] : [];
  const withNone = hasNone || v === NO_CITY;
  if (!options.length && !extra.length && !withNone) return null;
  const pick = (e) => onChange?.(e.target.value);
  const select = (cls) => (
    <select className={cls || undefined} value={known ? known.value : v} onChange={pick} aria-label={label} title={label}>
      <option value="">{variant === 'pill' ? t('cityFilter.all', 'All') : t('cityFilter.region_all', '{{region}}: all', { region: label })}</option>
      {[...options, ...extra].map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      {withNone && <option value={NO_CITY}>{noneLabel}</option>}
    </select>
  );
  if (variant === 'select') return select(className);
  if (variant === 'map') {
    return (
      <div className={`lv-top-day lv-top-from lv-top-city${v ? ' is-set' : ''}${className ? ` ${className}` : ''}`}>
        <MapPin className="lv-top-day-icon" width={16} height={16} aria-hidden="true" />
        {select('lv-top-day-select lv-top-from-select')}
        <NavArrowDown className="lv-top-day-caret" width={14} height={14} aria-hidden="true" />
      </div>
    );
  }
  return (
    <label className={`cityf${v ? ' is-set' : ''}${className ? ` ${className}` : ''}`}>
      <MapPin width={15} height={15} aria-hidden="true" />
      <span className="cityf-label">{label}</span>
      {select('')}
      <NavArrowDown width={14} height={14} aria-hidden="true" />
    </label>
  );
}

// Letters folded for the list's search (case, accents, Arabic marks)
const fold = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function CityMultiFilter({ value = [], onChange, className = '' }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const { options, label, noneLabel, hasNone, nameOf } = useOrderCities();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState([]);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  const popRef = useRef(null);
  const side = usePopSide(open, ref, popRef, 'end'); // never under the sidebar when the filter row wraps (lib/popSide.js)
  const picked = useMemo(() => [...new Set((value || []).map(String).filter(Boolean))], [value]);
  // The same city in another case is the same city: the list's spelling wins
  const canon = (v) => (v === NO_CITY ? v : options.find(o => o.value.toLowerCase() === String(v).toLowerCase())?.value || v);
  // Cities in the link that aren't on the list any more stay shown until they are unticked
  const extra = picked.filter(v => v !== NO_CITY && !options.some(o => o.value.toLowerCase() === v.toLowerCase())).map(v => ({ value: v, label: v }));
  const withNone = hasNone || picked.includes(NO_CITY);
  const all = [...options, ...extra, ...(withNone ? [{ value: NO_CITY, label: noneLabel }] : [])];

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!all.length) return null;

  // The button's words: All, one or two names, else how many ("3 emirates" in the UAE)
  const emirates = String(COUNTRY_REGION_LABEL[normalizeCountry(tenant?.country)]?.en || '').toLowerCase() === 'emirate' && getRegions(tenant?.country).length > 0;
  const names = picked.map(v => nameOf(v));
  const summary = !picked.length ? t('cityFilter.all', 'All')
    : picked.length <= 2 ? names.join(i18n.dir?.() === 'rtl' ? '، ' : ', ')
    : emirates ? t('cityFilter.n_emirates', { count: picked.length, defaultValue: '{{count}} emirates' })
    : t('cityFilter.n_chosen', { count: picked.length, defaultValue: '{{count}} chosen' });

  const sel = new Set(draft.map(v => v.toLowerCase()));
  const toggle = (v) => setDraft(d => (sel.has(v.toLowerCase()) ? d.filter(x => x.toLowerCase() !== v.toLowerCase()) : [...d, v]));
  const s = fold(q.trim());
  const shown = s ? all.filter(o => fold(o.label).includes(s) || fold(o.value).includes(s)) : all;
  const openIt = () => { setDraft(picked.map(canon)); setQ(''); setOpen(o => !o); };
  const done = () => { onChange?.(all.map(o => o.value).filter(v => sel.has(v.toLowerCase()))); setOpen(false); };

  return (
    <div className={`zfl cityf-multi${className ? ` ${className}` : ''}`} ref={ref}>
      <button type="button" className={`zfl-btn${picked.length ? ' is-on' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={openIt}
        title={picked.length > 2 ? names.join(', ') : undefined}>
        <MapPin width={15} height={15} aria-hidden="true" />
        <span className="zfl-btn-label">{label}</span>
        <b className="zfl-btn-value"><bdi>{summary}</bdi></b>
        <NavArrowDown width={14} height={14} aria-hidden="true" />
      </button>
      {open && (
        <div className={`zfl-pop is-${side}`} ref={popRef} role="dialog" aria-label={label}>
          <div className="zfl-panel">
            {all.length > 10 && (
              <label className="zfl-search">
                <Search width={16} height={16} aria-hidden="true" />
                <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus
                  placeholder={t('cityFilter.search', { region: label, defaultValue: 'Search {{region}}' })} aria-label={t('cityFilter.search', { region: label, defaultValue: 'Search {{region}}' })} />
                {q && <button type="button" className="zfl-search-clear" onClick={() => setQ('')} aria-label={t('common.clear', 'Clear')}><Xmark width={14} height={14} /></button>}
              </label>
            )}
            <div className="zfl-list cityf-list" role="group" aria-label={label}>
              {!shown.length && <p className="zfl-empty">{t('cityFilter.no_match', { q, defaultValue: 'Nothing matches “{{q}}”.' })}</p>}
              {shown.map(o => {
                const on = sel.has(o.value.toLowerCase());
                return (
                  <label key={o.value} className={`zfl-row${on ? ' is-on' : ''}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(o.value)} />
                    <span className="zfl-box" aria-hidden="true"><Check width={12} height={12} /></span>
                    <bdi className="zfl-name">{o.label}</bdi>
                  </label>
                );
              })}
            </div>
            <div className="zfl-foot">
              <button type="button" className="zfl-link" onClick={() => setDraft([])} disabled={!draft.length}>{t('zoneFilter.clear', 'Clear')}</button>
              <button type="button" className="zfl-done" onClick={done}>{t('zoneFilter.done', 'Done')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
