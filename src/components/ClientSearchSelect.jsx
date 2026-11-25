import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Xmark, Plus, Shop } from 'iconoir-react';
import api from '../lib/api';
import './ClientSearchSelect.css';

/* Merchant picker with search: name, company, email or phone (050 222 3344 finds +971502223344).
   Asks the server as you type, so every merchant can be found, not only the first page of a
   preloaded list. onChange(id, client) hands back the whole merchant (for sender autofill);
   emptyLabel adds a first choice that clears it ("No client (walk-in order)", "All merchants").
   onCreate(name) adds a last choice, "Add a new merchant" (with what was typed), and a friendly empty state when
   the company has no merchants yet; the parent opens its own quick form (New order sheet, Nov 10 2026). */
const LIMIT = 20;
const CREATE = { create: true }; // the "Add a new merchant" choice
// The business beside the person, after a middle dot (no dashes in what people read); left out when it is the same name
const companyOf = (c) => (c?.company_name && c.company_name !== c.full_name ? c.company_name : '');
const label = (c) => (c ? `${c.full_name || ''}${companyOf(c) ? ` · ${companyOf(c)}` : ''}` : '');

export default function ClientSearchSelect({
  value, onChange, selected = null, emptyLabel = '', placeholder = '', activeOnly = false,
  size = 'md', id, ariaLabel, autoFocus = false, onCreate = null,
}) {
  const { t } = useTranslation();
  const listId = useId();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [current, setCurrent] = useState(selected);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const timer = useRef(null);
  const reqId = useRef(0);

  // The chosen merchant's name: from the parent when it has it, else looked up once by id
  useEffect(() => {
    if (!value) { setCurrent(null); return; }
    if (selected && String(selected.id) === String(value)) { setCurrent(selected); return; }
    if (current && String(current.id) === String(value)) return;
    let gone = false;
    api.get(`/clients?lite=1&ids=${encodeURIComponent(value)}&limit=1`).then(r => {
      if (!gone && r.success && r.data?.[0]) setCurrent(r.data[0]);
    }).catch(() => {});
    return () => { gone = true; };
  }, [value, selected]);

  useEffect(() => {
    const h = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) close(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const fetchRows = async (term) => {
    const id = ++reqId.current;
    setLoading(true);
    try {
      const r = await api.get(`/clients?lite=1&limit=${LIMIT}${activeOnly ? '&active=1' : ''}${term ? `&search=${encodeURIComponent(term)}` : ''}`);
      if (id !== reqId.current) return; // a newer search superseded this one
      setRows(r.success ? r.data || [] : []);
      setTotal(r.success ? r.pagination?.total || 0 : 0);
    } catch {
      if (id === reqId.current) { setRows([]); setTotal(0); }
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  };

  const openList = () => {
    if (!open) { setOpen(true); setActive(0); fetchRows(editing ? q.trim() : ''); }
  };
  const close = () => { setOpen(false); setEditing(false); setQ(''); };

  const type = (val) => {
    setQ(val); setEditing(true); setOpen(true); setActive(0);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => fetchRows(val.trim()), 250);
  };

  // The list: the "none" choice first (when there is one), then the merchants, then "Add a new merchant"
  const typed = editing ? q.trim() : '';
  const options = [...(emptyLabel ? [null] : []), ...rows, ...(onCreate && !loading ? [CREATE] : [])];
  const noneYet = !!onCreate && !loading && !typed && rows.length === 0 && total === 0;
  const createAt = options.length - 1; // shown last, under the notes
  const pick = (c) => {
    if (c === CREATE) { close(); inputRef.current?.blur(); onCreate(typed); return; }
    setCurrent(c);
    onChange(c ? String(c.id) : '', c);
    close();
    inputRef.current?.blur();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); else setActive(a => Math.min(a + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && options.length) pick(options[Math.min(active, options.length - 1)]); }
    // Esc closes the list only (preventDefault keeps a surrounding dialog open)
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close();
  };

  const shown = editing ? q : label(current);
  const optId = (i) => `${listId}-o${i}`;

  return (
    <div ref={wrapRef} className={`css-wrap css-${size}`}>
      <span className="css-icon" aria-hidden="true"><Search width={16} height={16} /></span>
      <input
        ref={inputRef} id={id} className="css-input" value={shown} autoComplete="off" autoFocus={autoFocus}
        placeholder={current ? '' : (emptyLabel || placeholder || t('clientPicker.placeholder', 'Search by name, company or phone'))}
        onChange={e => type(e.target.value)} onFocus={openList} onClick={openList} onKeyDown={onKeyDown}
        role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={open && options.length ? optId(Math.min(active, options.length - 1)) : undefined}
        aria-label={ariaLabel || placeholder || t('clientPicker.placeholder', 'Search by name, company or phone')}
      />
      {current && !editing && (
        <button type="button" className="css-clear" onClick={() => pick(null)}
          aria-label={t('clientPicker.clear', 'Clear the merchant')}>
          <Xmark width={14} height={14} />
        </button>
      )}
      {open && (
        <ul id={listId} role="listbox" className="css-list">
          {noneYet && (
            <li className="css-empty" role="presentation">
              <span className="css-empty-art" aria-hidden="true"><Shop width={22} height={22} /></span>
              <b>{t('clientPicker.none_yet', 'No merchants yet')}</b>
              <span>{t('clientPicker.none_yet_sub', 'Add the shops you deliver for. Their orders, cash and invoices then sit under their name.')}</span>
            </li>
          )}
          {options.map((c, i) => c === CREATE ? null : (
            <li key={c ? c.id : 'none'} id={optId(i)} role="option" aria-selected={i === active}
              className={`css-opt${i === active ? ' is-active' : ''}${c ? '' : ' is-none'}`}
              onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(c)}>
              {c ? (
                <>
                  <div className="css-main">
                    {c.full_name}{companyOf(c) ? <span className="css-company"> · {companyOf(c)}</span> : null}
                    {!c.is_active && <span className="css-badge">{t('clientPicker.inactive', 'Inactive')}</span>}
                  </div>
                  <div className="css-sub" dir="auto">{[c.phone, c.email].filter(Boolean).join(' · ')}</div>
                </>
              ) : <div className="css-main">{emptyLabel}</div>}
            </li>
          ))}
          {loading && !rows.length && <li className="css-note" role="presentation">{t('common.loading', 'Loading…')}</li>}
          {!loading && !rows.length && (editing && q.trim()) && (
            <li className="css-note" role="presentation">{t('clientPicker.no_results', 'No merchant matches “{{q}}”', { q: q.trim() })}</li>
          )}
          {!loading && total > rows.length && (
            <li className="css-note" role="presentation">{t('clientPicker.more', 'Showing {{shown}} of {{total}}. Type to narrow it down.', { shown: rows.length, total })}</li>
          )}
          {options[createAt] === CREATE && (
            <li key="create" id={optId(createAt)} role="option" aria-selected={createAt === active}
              className={`css-opt css-create${createAt === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(createAt)} onMouseDown={e => e.preventDefault()} onClick={() => pick(CREATE)}>
              <span className="css-create-icon" aria-hidden="true"><Plus width={16} height={16} /></span>
              <span className="css-create-text">
                <span className="css-main">{typed
                  ? t('clientPicker.add_named', { name: typed, defaultValue: 'Add “{{name}}” as a new merchant' })
                  : noneYet ? t('clientPicker.add_first', 'Add your first merchant') : t('clientPicker.add', 'Add a new merchant')}</span>
                <span className="css-sub">{t('clientPicker.add_sub', 'Name, phone and pickup address. It takes a few seconds.')}</span>
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
