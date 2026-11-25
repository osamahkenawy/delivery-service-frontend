/**
 * Dispatch v2 (docs/dispatch-v2-2026-11/SPEC.md, Figma RMbN 122:870): the rows under the header.
 * - QuickFilters: today's chip row (no number cards). A chip with a count; the pressed one in navy.
 * - TabsRow: Deliveries · Pickups · Returns · At warehouse on the start side, anything on the end side (the filters).
 * - FilterMenu: a "Zone  All" style button that opens a small popover (Figma's Zone, Merchant, Driver, Date).
 * - SearchBox: the search field (top of the order list, or compact in the tabs row on the board).
 * Every text comes from the caller or t() with an English default. Logical properties only (DispatchV2.css).
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import usePopSide from '../../lib/popSide';
import { pickMatcher } from '../../lib/pickMatch';
import { useTranslation } from 'react-i18next';
import { NavArrowDown, Search, Xmark } from 'iconoir-react';

/** Closes a popover on a click outside it or on Escape */
export function useOutside(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open, setOpen, ref]);
}

const fmtN = (n) => (Number(n) || 0).toLocaleString('en-US');

/** chips: [{ key, label, n, tone: 'attn'|'late'|'fail'|'', title, onClick }]; value: the pressed key ('' = All) */
export function QuickFilters({ chips, value, onPick, label }) {
  return (
    <div className="dv-chips" role="group" aria-label={label}>
      {chips.map(c => {
        const on = !c.onClick && value === c.key;
        return (
          <button key={c.key || 'all'} type="button" aria-pressed={c.onClick ? undefined : on} title={c.title}
            className={`dv-chip${on ? ' on' : ''}${c.tone ? ` is-${c.tone}` : ''}`}
            onClick={() => (c.onClick ? c.onClick() : onPick(on || !c.key ? '' : c.key))}>
            {c.tone === 'late' || c.tone === 'fail' ? <i className="dv-chip-dot" aria-hidden="true" /> : null}
            <span>{c.label}</span>
            <span className="dv-chip-n">{fmtN(c.n)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** tabs: [{ key, label, n, badge, onClick }]; the end side is `children` */
export function TabsRow({ tabs, value, onTab, label, children }) {
  // On a phone the strip scrolls sideways: the chosen tab (one opened from a link, ?dtab=chats) is brought into the strip's
  // view. Only the strip moves, never the page (works in both directions, Arabic too).
  const strip = useRef(null);
  const shape = tabs.map((x) => `${x.key}:${x.n ?? ''}`).join('|');
  useEffect(() => {
    let live = true;
    const show = () => {
      const el = strip.current;
      const btn = el?.querySelector('.dv-tab.on');
      if (!live || !el || !btn || el.scrollWidth <= el.clientWidth) return;
      const s = el.getBoundingClientRect(); const b = btn.getBoundingClientRect();
      if (b.right > s.right) el.scrollBy({ left: b.right - s.right + 12 });
      else if (b.left < s.left) el.scrollBy({ left: b.left - s.left - 12 });
    };
    show();
    document.fonts?.ready?.then(show); // the Arabic font arriving late makes the labels wider
    return () => { live = false; };
  }, [value, shape]);
  return (
    <div className="dv-tabsrow">
      <div className="dv-tabs" role="tablist" aria-label={label} ref={strip}>
        {tabs.map(x => {
          const on = value === x.key;
          return (
            <button key={x.key} type="button" role="tab" aria-selected={on} className={`dv-tab${on ? ' on' : ''}`}
              onClick={() => (x.onClick ? x.onClick() : onTab(x.key))} title={x.title}>
              <span>{x.label}</span>
              {x.n != null && <span className={`dv-tab-n${x.badge ? ' is-badge' : ''}`}>{fmtN(x.n)}</span>}
            </button>
          );
        })}
      </div>
      {children ? <div className="dv-tabs-end">{children}</div> : null}
    </div>
  );
}

/**
 * A filter button with a popover: label, the current value (or "All"), a dot while it filters.
 * children: (close) => content. width: the popover width in px.
 */
export function FilterMenu({ label, value, active, icon, width = 260, children, align = 'end', className = '', open: openProp, onOpenChange }) {
  // Open state of its own, or the caller's (open + onOpenChange: Dispatch's F key opens the Filters menu)
  const [openOwn, setOpenOwn] = useState(false);
  const controlled = typeof openProp === 'boolean';
  const open = controlled ? openProp : openOwn;
  const setOpen = useCallback((v) => {
    const next = typeof v === 'function' ? v(open) : v;
    if (controlled) onOpenChange?.(next); else setOpenOwn(next);
  }, [controlled, onOpenChange, open]);
  const ref = useRef(null);
  const popRef = useRef(null);
  const id = useId();
  useOutside(open, setOpen, ref);
  // The side it opens to: `align` when it fits beside the sidebar, else the other side (lib/popSide.js, Nov 17 2026)
  const side = usePopSide(open, ref, popRef, align);
  return (
    <div className={`dv-fmenu${className ? ` ${className}` : ''}`} ref={ref}>
      <button type="button" className={`dv-fbtn${active ? ' is-on' : ''}${open ? ' is-open' : ''}`} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(o => !o)}>
        {icon}
        <span className="dv-fbtn-label">{label}</span>
        {value != null && value !== '' && <b className="dv-fbtn-value">{value}</b>}
        <NavArrowDown width={14} height={14} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} ref={popRef} className={`dv-pop is-${side}`} role="dialog" aria-label={label} style={{ width }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/**
 * A radio style list inside a FilterMenu: options [{ value, label, sub, keys }].
 * `search` (its placeholder) puts a search box above the list (Nov 17 2026, owner: "i want to search by driver"),
 * matched by lib/pickMatch.js (label, sub, keys: the driver's phone and plate; a phone typed with 0 or without the
 * country code). An option whose value is '' (Any driver) always stays on top. Enter picks the first match.
 * `noMatchText` shows when nothing matches.
 */
export function PickList({ options, value, onPick, close, emptyText, search, noMatchText }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  if (!options.length) return <p className="dv-pop-empty">{emptyText}</p>;
  const match = search ? pickMatcher(q) : null;
  const shown = match ? options.filter(o => o.value === '' || match(o)) : options;
  const hits = shown.filter(o => o.value !== '');
  const list = (
    <ul className="dv-picklist" role="listbox">
      {shown.map(o => {
        const on = String(o.value) === String(value);
        return (
          <li key={o.value || 'all'}>
            <button type="button" role="option" aria-selected={on} className={on ? 'on' : ''}
              onClick={() => { onPick(o.value); close?.(); }}>
              <span className="dv-pick-label">{o.label}</span>
              {o.sub && <span className="dv-pick-sub">{o.sub}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
  if (!search) return list;
  return (
    <>
      <div className="dv-pick-search">
        <Search width={15} height={15} aria-hidden="true" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus placeholder={search} aria-label={search}
          onKeyDown={e => { if (e.key === 'Enter' && match && hits.length) { e.preventDefault(); onPick(hits[0].value); close?.(); } }} />
        {q && <button type="button" onClick={() => setQ('')} aria-label={t('common.clear', 'Clear')}><Xmark width={13} height={13} /></button>}
      </div>
      {list}
      {match && !hits.length && <p className="dv-pop-empty">{noMatchText}</p>}
    </>
  );
}

/** The search field; Enter calls onEnter (a package barcode lookup) */
export function SearchBox({ value, onChange, onEnter, placeholder, compact = false, inputRef }) {
  const { t } = useTranslation();
  return (
    <label className={`dv-search${compact ? ' is-compact' : ''}`}>
      <Search width={16} height={16} aria-hidden="true" />
      <input ref={inputRef} type="search" value={value} placeholder={placeholder} aria-label={placeholder}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && value.trim()) onEnter?.(value.trim()); }} />
      {value && (
        <button type="button" className="dv-search-x" onClick={() => onChange('')} aria-label={t('common.clear', 'Clear')} title={t('common.clear', 'Clear')}>
          <Xmark width={14} height={14} aria-hidden="true" />
        </button>
      )}
    </label>
  );
}
