/**
 * ZoneMultiSelect — the zones a driver works in (owner, Nov 17 2026: "Option to Search and select multiple zones for driver").
 * Add and Edit driver, and Approve on the Joining tab. Type to search the company's zones (name or emirate), pick several,
 * remove one with its ×. The first zone is the main one (drivers.zone_id on the server, what lists and reports show); a
 * click on another chip makes it the main one. Empty = No zone: the driver works anywhere.
 *
 *   zones      [{ id, name, emirate }]  the company's active zones
 *   value      [id, …]                  the chosen ones, main first
 *   onChange   (ids) => void
 *   names      { [id]: name }           names of chosen zones that are not in zones (deactivated since), optional
 *   inputId, labelledBy                 for the field's label
 *
 * Keyboard: arrows move in the list, Enter picks or drops, Backspace in an empty box drops the last zone, Esc closes
 * the list only (the sheet stays open). Styles: ZoneMultiSelect.css (zms-).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, MapPin, Search, Xmark } from 'iconoir-react';
import './ZoneMultiSelect.css';

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export default function ZoneMultiSelect({ zones = [], value = [], onChange, names = {}, inputId, labelledBy, disabled = false }) {
  const { t } = useTranslation();
  const uid = useId();
  const listId = `zms-list-${uid}`;
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const chosen = useMemo(() => value.map(String), [value]);
  const chosenSet = useMemo(() => new Set(chosen), [chosen]);
  const byId = useMemo(() => new Map(zones.map(z => [String(z.id), z])), [zones]);
  const nameOf = (id) => byId.get(id)?.name || names[id] || names[Number(id)] || `#${id}`;

  // The zones that match the search: emirate, then name
  const shown = useMemo(() => {
    const s = norm(q.trim());
    return zones
      .filter(z => !s || norm(z.name).includes(s) || norm(z.emirate).includes(s))
      .sort((a, b) => String(a.emirate || '').localeCompare(String(b.emirate || '')) || String(a.name).localeCompare(String(b.name)));
  }, [zones, q]);

  // The highlighted row, always inside the list shown (the list changes with the search; never left to an effect, so a
  // quick "type then Enter" picks the row on screen)
  const cur = Math.min(active, Math.max(shown.length - 1, 0));
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  // Keep the active option in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cur, open]);

  const set = (ids) => onChange?.(ids.map(String));
  const toggle = (id) => {
    const k = String(id);
    set(chosenSet.has(k) ? chosen.filter(x => x !== k) : [...chosen, k]);
    setQ('');
    setActive(0);
    inputRef.current?.focus();
  };
  const remove = (id) => { set(chosen.filter(x => x !== id)); inputRef.current?.focus(); };
  const makeMain = (id) => set([id, ...chosen.filter(x => x !== id)]);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else setActive(Math.min(cur + 1, Math.max(shown.length - 1, 0))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(cur - 1, 0)); }
    else if (e.key === 'Enter') {
      e.preventDefault(); // never sends the driver form from here
      if (open && shown[cur]) toggle(shown[cur].id);
      else setOpen(true);
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    } else if (e.key === 'Backspace' && !q && chosen.length) {
      set(chosen.slice(0, -1));
    }
  };

  const placeholder = chosen.length ? t('drivers.zones_pick.add_more', 'Add another zone')
    : t('drivers.zones_pick.none', 'No zone, works anywhere. Type to search');
  const activeId = open && shown[cur] ? `${listId}-${cur}` : undefined;

  return (
    <div ref={rootRef} className={`zms${open ? ' is-open' : ''}${disabled ? ' is-off' : ''}`}>
      <div className="zms-box" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); inputRef.current?.focus(); setOpen(true); } }}>
        {chosen.map((id, i) => (
          <span key={id} className={`zms-chip${i === 0 ? ' is-main' : ''}`}>
            {i === 0 && chosen.length > 1 && <span className="zms-main">{t('drivers.zones_pick.main', 'Main')}</span>}
            {i === 0 ? <bdi>{nameOf(id)}</bdi> : (
              <button type="button" className="zms-chip-name" onClick={() => makeMain(id)} disabled={disabled}
                title={t('drivers.zones_pick.make_main', { zone: nameOf(id), defaultValue: 'Make {{zone}} the main zone' })}>
                <bdi>{nameOf(id)}</bdi>
              </button>
            )}
            <button type="button" className="zms-chip-x" onClick={() => remove(id)} disabled={disabled}
              aria-label={t('zoneFilter.remove', { zone: nameOf(id), defaultValue: 'Remove {{zone}}' })}>
              <Xmark width={12} height={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        <span className="zms-type">
          {!chosen.length && <Search width={15} height={15} aria-hidden="true" />}
          <input ref={inputRef} id={inputId} type="text" role="combobox" autoComplete="off" disabled={disabled}
            aria-labelledby={labelledBy} aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={activeId}
            value={q} placeholder={placeholder}
            onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
            onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKeyDown} />
        </span>
      </div>

      {open && (
        <ul ref={listRef} id={listId} className="zms-list" role="listbox" aria-multiselectable="true" aria-labelledby={labelledBy}>
          {!zones.length && <li className="zms-empty" role="presentation">{t('zoneFilter.none', 'No zones yet. Add them in Areas and prices.')}</li>}
          {zones.length > 0 && !shown.length && (
            <li className="zms-empty" role="presentation">{t('zoneFilter.no_match', { q, defaultValue: 'No zone matches “{{q}}”.' })}</li>
          )}
          {shown.map((z, i) => {
            const on = chosenSet.has(String(z.id));
            const n = on ? chosen.indexOf(String(z.id)) : -1;
            return (
              <li key={z.id} id={`${listId}-${i}`} data-i={i} role="option" aria-selected={on}
                className={`zms-opt${on ? ' is-on' : ''}${i === cur ? ' is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => toggle(z.id)}>
                <span className="zms-tick" aria-hidden="true">{on && <Check width={12} height={12} />}</span>
                <span className="zms-opt-main">
                  <bdi className="zms-opt-name">{z.name}</bdi>
                  {z.emirate && <span className="zms-opt-sub"><MapPin width={11} height={11} aria-hidden="true" /> {z.emirate}</span>}
                </span>
                {n === 0 && chosen.length > 1 && <span className="zms-opt-tag">{t('drivers.zones_pick.main', 'Main')}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
