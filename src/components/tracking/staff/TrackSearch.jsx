/**
 * TrackSearch: the Tracking page's one box (Nov 18 2026; Figma "Simplify · Tracking" K1 hero and K2 header).
 * It asks GET /api/search, the top bar's search: order number, tracking number, reference, the customer's phone (any way
 * it is written) or name, and a package barcode. Enter opens the order at once when one matches exactly or only one is
 * found (a barcode gun types the code and presses Enter); otherwise the matches show under the box and the arrow keys
 * move through them. A customer opens their orders. Scan opens the camera (TrackScanner).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, ScanLine, X, Package, UserRound, Barcode } from 'lucide-react';
import api from '../../../lib/api';
import { fmtServerDay } from '../../../lib/dates';
import { stageOf } from './journey';
import TrackScanner from './TrackScanner';

const TONE = { waiting: 'amber', going_to_pickup: 'violet', picked_up: 'sky', out_for_delivery: 'coral', delivered: 'green', failed: 'rose', returned: 'slate' };

/** The order a search points at without asking: an exact number, tracking number or reference, a package's own
 *  barcode, or the only match */
function targetOf(data, query) {
  if (!data) return null;
  const exact = data.orders.find(o => o.exact);
  if (exact) return exact.id;
  const up = query.toUpperCase();
  const pkg = data.packages.find(p => String(p.barcode || '').toUpperCase() === up);
  if (pkg) return pkg.order_id;
  if (data.orders.length === 1 && !data.packages.length) return data.orders[0].id;
  if (!data.orders.length && data.packages.length === 1) return data.packages[0].order_id;
  return null;
}

export default function TrackSearch({ variant = 'hero', initialQuery = '', autoRun = false, onOpen, placeholder }) {
  const { t, i18n } = useTranslation();
  const listId = useId();
  const [q, setQ] = useState(initialQuery);
  const [res, setRes] = useState(null); // { q, orders, packages, customers, failed }
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [moved, setMoved] = useState(false); // the person picked a line with the arrows
  const [scan, setScan] = useState(false);
  const inputRef = useRef(null);
  const boxRef = useRef(null);
  const seq = useRef(0);

  const run = useCallback(async (text) => {
    const query = String(text || '').trim();
    if (query.length < 2) { setRes(null); setLoading(false); return null; }
    const mine = ++seq.current;
    setLoading(true);
    try {
      const r = await api.get('/search', { params: { q: query } });
      if (mine !== seq.current) return null;
      const data = r?.success
        ? { q: query, orders: r.data?.orders || [], packages: r.data?.packages || [], customers: r.data?.customers || [] }
        : { q: query, orders: [], packages: [], customers: [], failed: true };
      setRes(data); setActive(0); setMoved(false);
      return data;
    } catch {
      if (mine === seq.current) setRes({ q: query, orders: [], packages: [], customers: [], failed: true });
      return null;
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  // As the person types: a quarter second after the last key
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) { seq.current += 1; setRes(null); setLoading(false); return undefined; }
    const timer = setTimeout(() => run(query), 250);
    return () => clearTimeout(timer);
  }, [q, run]);

  // replace: the order opened by itself from a link (?q=), so Back skips the search that opened it
  const go = useCallback((id, { replace = false } = {}) => {
    if (id == null) return;
    setOpen(false);
    if (variant !== 'hero') setQ('');
    onOpen?.(id, { replace });
  }, [onOpen, variant]);

  // Every line of the list, in order, for the arrow keys
  const items = useMemo(() => {
    if (!res) return [];
    return [
      ...res.orders.map(o => ({ kind: 'order', key: `o${o.id}`, id: o.id, o })),
      ...res.packages.map(p => ({ kind: 'package', key: `p${p.id}`, id: p.order_id, p })),
      ...res.customers.map((c, i) => ({ kind: 'customer', key: `c${i}`, c })),
    ];
  }, [res]);

  const choose = (it) => {
    if (!it) return;
    if (it.kind === 'customer') { const phone = it.c.phone || it.c.name || ''; setQ(phone); setOpen(true); run(phone); inputRef.current?.focus(); return; }
    go(it.id);
  };

  const submit = async (text = q, { replace = false } = {}) => {
    const query = String(text || '').trim();
    if (!query) { inputRef.current?.focus(); return; }
    if (moved && open && items[active] && res?.q === query) { choose(items[active]); return; }
    const data = res && res.q === query && !loading ? res : await run(query);
    const id = targetOf(data, query);
    if (id != null) { go(id, { replace }); return; }
    setOpen(true);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setMoved(true); setActive(a => (a + 1) % items.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setMoved(true); setActive(a => (a - 1 + items.length) % items.length); }
  };

  // A link with ?q= (old /shipment-tracking links): search at once and open an exact match
  const autoDone = useRef(false);
  useEffect(() => {
    if (!autoRun || autoDone.current || !initialQuery.trim()) return;
    autoDone.current = true;
    submit(initialQuery, { replace: true });
  }, [autoRun, initialQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close the list on a click elsewhere
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // "/" puts the cursor in the big box (not while typing somewhere else)
  useEffect(() => {
    if (variant !== 'hero') return undefined;
    const onKey = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [variant]);

  const onScanned = useCallback((code) => { setScan(false); setQ(code); submit(code); }, [res, loading, open, moved, items, active]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeScan = useCallback(() => { setScan(false); inputRef.current?.focus(); }, []);

  const query = q.trim();
  const showList = open && query.length >= 2 && (loading || !!res);
  const statusText = (s) => t(`orders.status.${s}`, s);
  let n = -1;
  const optionProps = (it) => {
    n += 1;
    const idx = n;
    return {
      id: `${listId}-${idx}`, role: 'option', 'aria-selected': idx === active,
      className: `trk-sugg-item${idx === active ? ' is-active' : ''}`,
      onMouseEnter: () => setActive(idx), onMouseDown: (e) => e.preventDefault(), onClick: () => choose(it),
    };
  };

  return (
    <div className={`trk-search trk-search--${variant}`} ref={boxRef}>
      <div className="trk-search-box">
        <Search size={variant === 'hero' ? 22 : 18} className="trk-search-ico" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={q}
          onChange={e => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => { if (query.length >= 2) setOpen(true); }}
          onKeyDown={onKeyDown}
          placeholder={placeholder || t('trackPage.search_placeholder', 'Order number, tracking number, phone or name')}
          aria-label={t('trackPage.search_label', 'Find an order')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && items.length ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {q && (
          <button type="button" className="trk-search-clear" onClick={() => { setQ(''); setRes(null); inputRef.current?.focus(); }} aria-label={t('trackPage.clear', 'Clear')}>
            <X size={16} />
          </button>
        )}
        {variant === 'hero' && !q && <kbd className="trk-kbd" title={t('trackPage.slash_hint', 'Press / to search')}>/</kbd>}
        <span className="trk-search-div" aria-hidden="true" />
        <button type="button" className="trk-scan-btn" onClick={() => setScan(true)} title={t('trackPage.scan_title', 'Scan a barcode')}>
          <ScanLine size={18} aria-hidden="true" />
          <span>{t('trackPage.scan', 'Scan')}</span>
        </button>
      </div>

      {showList && (
        <div className="trk-sugg" id={listId} role="listbox" aria-label={t('trackPage.results', 'Matching orders')}>
          {loading && !res && <div className="trk-sugg-empty">{t('trackPage.searching', 'Looking…')}</div>}
          {res?.failed && <div className="trk-sugg-empty">{t('trackPage.search_failed', 'Search did not work. Check your connection and try again.')}</div>}
          {res && !res.failed && !items.length && !loading && (
            <div className="trk-sugg-empty">
              <b>{t('trackPage.none_title', { q: res.q, defaultValue: 'Nothing found for "{{q}}"' })}</b>
              <span>{t('trackPage.none_hint', 'Try the order number, tracking number, phone or name.')}</span>
            </div>
          )}
          {res && res.orders.length > 0 && (
            <div className="trk-sugg-group">
              <div className="trk-sugg-label">{t('trackPage.sugg_orders', 'Orders')}</div>
              {res.orders.map(o => {
                const st = stageOf(o.status);
                return (
                  <div key={`o${o.id}`} {...optionProps({ kind: 'order', id: o.id, o })}>
                    <span className={`trk-sugg-ico tone-${TONE[st] || 'slate'}`}><Package size={16} aria-hidden="true" /></span>
                    <span className="trk-sugg-main">
                      <b dir="ltr">{o.order_number}</b>
                      <small>{[o.recipient_name, o.recipient_area, o.merchant].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className="trk-sugg-side">
                      <span className={`trk-chip tone-${TONE[st] || 'slate'}`}>{statusText(o.status)}</span>
                      <small>{fmtServerDay(o.created_at, i18n.language)}</small>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {res && res.packages.length > 0 && (
            <div className="trk-sugg-group">
              <div className="trk-sugg-label">{t('trackPage.sugg_parcels', 'Parcels')}</div>
              {res.packages.map(p => (
                <div key={`p${p.id}`} {...optionProps({ kind: 'package', id: p.order_id, p })}>
                  <span className="trk-sugg-ico tone-navy"><Barcode size={16} aria-hidden="true" /></span>
                  <span className="trk-sugg-main">
                    <b dir="ltr">{p.barcode}</b>
                    <small>{t('trackPage.parcel_of', { number: p.order_number, defaultValue: 'Parcel of {{number}}' })}{p.recipient_name ? ` · ${p.recipient_name}` : ''}</small>
                  </span>
                </div>
              ))}
            </div>
          )}
          {res && res.customers.length > 0 && (
            <div className="trk-sugg-group">
              <div className="trk-sugg-label">{t('trackPage.sugg_customers', 'Customers')}</div>
              {res.customers.map((c, i) => (
                <div key={`c${i}`} {...optionProps({ kind: 'customer', c })}>
                  <span className="trk-sugg-ico tone-slate"><UserRound size={16} aria-hidden="true" /></span>
                  <span className="trk-sugg-main">
                    <b>{c.name || c.phone}</b>
                    <small><span dir="ltr">{c.phone}</span> · {t('trackPage.customer_orders', { count: c.orders, defaultValue: '{{count}} orders' })}</small>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {scan && <TrackScanner onScan={onScanned} onClose={closeScan} />}
    </div>
  );
}
