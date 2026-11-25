/*
 * Building blocks of the Reports page, after the Figma "Reports kit" (Components page):
 * Tab, FilterPill (+ its menu), Toggle, InsightRow, StatementRow, Meter, RankRow, report tables.
 * Cards, tiles, chips and buttons come from components/home/HomeKit. Styles: pages/reports/Reports.css.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, Search, ArrowDown, ArrowUp } from 'lucide-react';
import { Card, CardHeader } from '../home/HomeKit';
import { sortRows } from './format';

export const ICON = { strokeWidth: 1.75, absoluteStrokeWidth: true, 'aria-hidden': 'true' };

/** Closes a popover on outside click and Escape; focus returns to the trigger */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('[data-trigger]')?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return { open, setOpen, ref };
}

/** Report section tabs: underline marks the active one; optional count */
export function ReportTabs({ tabs, active, onChange, aside }) {
  return (
    <div className="rp-tabs-wrap">
      <div className="rp-tabs" role="tablist">
        {tabs.map(tab => (
          <button key={tab.key} type="button" role="tab" aria-selected={active === tab.key}
            className={`rp-tab${active === tab.key ? ' is-active' : ''}`} onClick={() => onChange(tab.key)}>
            <span>{tab.label}</span>
            {tab.count != null && <span className="rp-tab-count">{tab.count}</span>}
          </button>
        ))}
      </div>
      {aside && <span className="rp-tabs-aside">{aside}</span>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, id }) {
  return (
    <label className="rp-toggle" htmlFor={id}>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="rp-toggle-track" aria-hidden="true"><span className="rp-toggle-knob" /></span>
      {label && <span className="rp-toggle-label">{label}</span>}
    </label>
  );
}

/**
 * Filter pill with a searchable multi-select menu.
 * options: [{ value, label, hint }]; selected: value[]; onApply(values)
 */
export function FilterMenu({ label, Icon, options, selected, onApply, searchable = options.length > 8 }) {
  const { t } = useTranslation();
  const { open, setOpen, ref } = usePopover();
  const [draft, setDraft] = useState(selected);
  const [q, setQ] = useState('');
  useEffect(() => { if (open) { setDraft(selected); setQ(''); } }, [open, selected]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter(o => String(o.label || '').toLowerCase().includes(s)) : options;
  }, [options, q]);
  const applied = selected.length > 0;
  const value = !applied
    ? t('rpt.filters.all', 'All')
    : selected.length === 1
      ? (options.find(o => o.value === selected[0])?.label || t('rpt.filters.one', '1 selected'))
      : t('rpt.filters.selected', '{{count}} selected', { count: selected.length });
  const toggle = (v) => setDraft(d => (d.includes(v) ? d.filter(x => x !== v) : [...d, v]));
  return (
    <div className="rp-pop-anchor" ref={ref}>
      <button type="button" data-trigger className={`rp-pill${applied ? ' is-applied' : ''}`} aria-haspopup="true" aria-expanded={open}
        onClick={() => setOpen(o => !o)}>
        {Icon && <Icon size={16} {...ICON} />}
        <span className="rp-pill-label">{label}</span>
        <span className="rp-pill-value">{value}</span>
        <ChevronDown size={16} {...ICON} />
      </button>
      {open && (
        <div className="rp-pop rp-pop--menu" role="dialog" aria-label={label}>
          {searchable && (
            <label className="rp-search">
              <Search size={16} {...ICON} />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus
                placeholder={t('rpt.filters.search', 'Search {{count}}', { count: options.length })} />
            </label>
          )}
          <div className="rp-options">
            {shown.length === 0 && <p className="rp-options-empty">{t('rpt.filters.no_match', 'Nothing matches')}</p>}
            {shown.map(o => (
              <label key={o.value} className="rp-option">
                <input type="checkbox" checked={draft.includes(o.value)} onChange={() => toggle(o.value)} />
                <span className="rp-option-box" aria-hidden="true"><Check size={14} {...ICON} /></span>
                <bdi className="rp-option-label">{o.label}</bdi>
                {o.hint && <span className="rp-option-hint">{o.hint}</span>}
              </label>
            ))}
          </div>
          <div className="rp-pop-foot">
            <button type="button" className="rp-link" onClick={() => setDraft([])} disabled={!draft.length}>{t('rpt.filters.clear', 'Clear')}</button>
            <button type="button" className="hm-btn hm-btn--primary hm-btn--sm" onClick={() => { onApply(draft); setOpen(false); }}>
              {draft.length ? t('rpt.filters.apply_n', 'Show {{count}}', { count: draft.length }) : t('rpt.filters.apply_all', 'Show all')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Card with the standard header; `control` sits where the header link would */
export function ReportCard({ title, subtitle, action, control, className = '', children, id }) {
  const headId = id ? `${id}-title` : undefined;
  return (
    <Card className={`rp-card${className ? ` ${className}` : ''}`} aria-labelledby={headId}>
      {control ? (
        <div className="rp-card-head-row">
          <CardHeader id={headId} title={title} subtitle={subtitle} />
          <div className="rp-card-control">{control}</div>
        </div>
      ) : (
        <CardHeader id={headId} title={title} subtitle={subtitle} action={action} />
      )}
      {children}
    </Card>
  );
}

/** One finding: tone tile + title + one sentence (Highlights, Things to check, Follow ups) */
export function InsightRow({ tone = 'info', Icon, title, body }) {
  return (
    <li className="rp-insight">
      <span className={`rp-insight-tile rp-tone--${tone}`}>{Icon && <Icon size={16} {...ICON} />}</span>
      <span className="rp-insight-text">
        <span className="rp-insight-title">{title}</span>
        {body && <span className="rp-insight-body">{body}</span>}
      </span>
    </li>
  );
}

export function Meter({ value, tone }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return <span className={`rp-meter${tone ? ` rp-meter--${tone}` : ''}`} aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>;
}

/** Ranked list with a meter: [{ key, label, value, unit, pct }] */
export function RankList({ rows }) {
  return (
    <ol className="rp-rank-list">
      {rows.map((r, i) => (
        <li key={r.key ?? i} className="rp-rank-row">
          <span className="hm-rank">{i + 1}</span>
          <span className="rp-rank-text">
            <bdi className="rp-rank-label" title={r.label}>{r.label}</bdi>
            <Meter value={r.pct} />
          </span>
          <span className="rp-rank-value">
            <span className="rp-rank-num">{r.value}</span>
            {r.unit && <span className="rp-rank-unit">{r.unit}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Report table. columns: [{ key, label, align: 'end', width, sortable, render(row) }]
 * Sorting is local; numbers align to the end like the design.
 */
export function ReportTable({ columns, rows, rowKey = (r, i) => r.id ?? i, initialSort, caption, footer }) {
  const [sort, setSort] = useState(initialSort || null);
  const sorted = useMemo(() => (sort ? sortRows(rows, sort.key, sort.dir) : rows), [rows, sort]);
  const onSort = (key) => setSort(s => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }));
  return (
    <div className="rp-table-wrap">
      <table className="rp-table">
        {caption && <caption className="hm-sr">{caption}</caption>}
        <colgroup>{columns.map(c => <col key={c.key} style={c.width ? { width: c.width } : undefined} />)}</colgroup>
        <thead>
          <tr>
            {columns.map(c => {
              const active = sort?.key === c.key;
              return (
                <th key={c.key} scope="col" className={c.align === 'end' ? 'is-num' : ''} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sortable ? (
                    <button type="button" className={`rp-sort${active ? ' is-active' : ''}`} onClick={() => onSort(c.key)}>
                      {c.label}
                      {active && (sort.dir === 'asc' ? <ArrowUp size={12} {...ICON} /> : <ArrowDown size={12} {...ICON} />)}
                    </button>
                  ) : c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={rowKey(r, i)}>
              {columns.map(c => (
                <td key={c.key} className={c.align === 'end' ? 'is-num' : ''}>{c.render ? c.render(r) : r[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {footer && <div className="rp-table-foot">{footer}</div>}
    </div>
  );
}

/** Two-line cell: name and a muted line under it */
export function NameCell({ name, sub, muted }) {
  return (
    <span className="rp-name-cell">
      <bdi className={`rp-name${muted ? ' is-muted' : ''}`} title={name}>{name}</bdi>
      {sub && <span className="rp-name-sub">{sub}</span>}
    </span>
  );
}

export function LinkAction({ to, children }) {
  return (
    <Link to={to} className="hm-card-action">
      {children}
      <ChevronRight className="hm-flip" size={16} {...ICON} />
    </Link>
  );
}

export function StatementRow({ kind = 'line', label, value }) {
  return (
    <div className={`rp-stmt rp-stmt--${kind}`}>
      <span className="rp-stmt-label">{label}</span>
      <span className="rp-stmt-value">{value}</span>
    </div>
  );
}

/** Stacked share bar with a legend: parts [{ key, label, value, share, color }] */
export function ShareBreakdown({ parts, total, valueFmt }) {
  return (
    <div className="rp-share">
      <div className="rp-share-bar" role="presentation">
        {parts.filter(p => p.value > 0).map(p => (
          <span key={p.key} style={{ flexGrow: Math.max(p.value / Math.max(total, 1), 0.006), background: p.color }} title={`${p.label}: ${p.share}`} />
        ))}
      </div>
      <ul className="rp-share-legend">
        {parts.map(p => (
          <li key={p.key}>
            <i style={{ background: p.color }} aria-hidden="true" />
            <span className="rp-share-name">{p.label}</span>
            <span className="rp-share-count">{valueFmt(p.value)}</span>
            <span className="rp-share-pct">{p.share}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
