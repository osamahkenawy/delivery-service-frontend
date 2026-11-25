/**
 * CommandPalette — global "jump to" search (Cmd/Ctrl+K or the topbar search button).
 *
 *  - Pages: the same role/module-filtered items as the sidebar (passed in by Layout).
 *  - One search (release 1.4a, Figma 06): GET /search, debounced 300ms: orders (number, tracking token, reference,
 *    phone, name), package barcodes, customers, drivers and merchants. Enter opens the first one, so a barcode
 *    scanner (which types the code and presses Enter) opens its order in the Dispatch panel.
 *  - Keyboard: ↑/↓ move, Enter opens, Esc closes; focus stays inside the dialog
 *    and returns to where it was on close. Layout direction follows <html dir>.
 */
import { useState, useEffect, useRef, useMemo, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, Xmark, Package, DeliveryTruck, User, Plus, NavArrowRight, ScanBarcode, Shop } from 'iconoir-react';
import { apiFetch } from '../lib/api';
import './CommandPalette.css';

const MIN_QUERY = 2;
const DEBOUNCE_MS = 300;
const RESULT_LIMIT = 5;
const EMPTY_RESULTS = { orders: [], packages: [], customers: [], drivers: [], merchants: [] };

const isMac = () => typeof navigator !== 'undefined'
  && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
export const shortcutLabel = () => (isMac() ? '⌘K' : 'Ctrl K');

/** Topbar button that opens the palette. */
export function CommandPaletteTrigger({ onClick }) {
  const { t } = useTranslation();
  const label = t('commandPalette.open_label', 'Search and jump to ({{shortcut}})', { shortcut: shortcutLabel() });
  return (
    <button
      type="button"
      className="cmdk-trigger"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
    >
      <Search width={18} height={18} aria-hidden="true" />
      <span className="cmdk-trigger-text">{t('commandPalette.trigger', 'Search…')}</span>
      <kbd className="cmdk-trigger-kbd" aria-hidden="true">{shortcutLabel()}</kbd>
    </button>
  );
}

export default function CommandPalette({ open, onOpenChange, navItems = [], sources = {} }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const listRef = useRef(null);
  const restoreFocusRef = useRef(null);

  const canSearchOrders = !!sources.orders;
  const canSearchDrivers = !!sources.drivers;
  const canSearchMerchants = !!sources.merchants;
  const canSearchEntities = canSearchOrders || canSearchDrivers || canSearchMerchants;

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  /* Global shortcut: Cmd/Ctrl+K toggles */
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  /* Open/close side effects: reset, focus, scroll lock, focus restore */
  useEffect(() => {
    if (!open) return undefined;
    restoreFocusRef.current = document.activeElement;
    setQuery('');
    setResults(EMPTY_RESULTS);
    setSearchError(false);
    setLoading(false);
    setActive(0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      const el = restoreFocusRef.current;
      if (el && typeof el.focus === 'function' && document.contains(el)) el.focus();
    };
  }, [open]);

  /* Debounced entity search against the existing list endpoints */
  useEffect(() => {
    if (!open) return undefined;
    const q = query.trim();
    if (q.length < MIN_QUERY || !canSearchEntities) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      setSearchError(false);
      return undefined;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await apiFetch(`/search?q=${encodeURIComponent(q)}`, { method: 'GET', signal: controller.signal }).catch(() => null);
      if (controller.signal.aborted) return;
      const failed = !res?.success;
      const d = res?.success ? res.data || {} : {};
      const list = (v, ok) => (ok && Array.isArray(v) ? v.slice(0, RESULT_LIMIT + 1) : []);
      setResults({
        orders: list(d.orders, canSearchOrders), packages: list(d.packages, canSearchOrders), customers: list(d.customers, canSearchOrders),
        drivers: list(d.drivers, canSearchDrivers), merchants: list(d.merchants, canSearchMerchants),
      });
      setSearchError(failed);
      setLoading(false);
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, open, canSearchEntities, canSearchOrders, canSearchDrivers, canSearchMerchants]);

  /* Build grouped, flat-indexed items */
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (...fields) => !q || fields.some(f => f && String(f).toLowerCase().includes(q));
    const out = [];

    const actions = [];
    if (sources.newOrder) {
      const label = t('dashboard.new_order', 'New Order');
      const sub = t('commandPalette.new_order_sub', 'Open the create-order form');
      if (matches(label, sub)) {
        actions.push({ id: 'action-new-order', Icon: Plus, label, sub, to: '/orders?new=1' });
      }
    }
    if (actions.length) out.push({ key: 'actions', title: t('commandPalette.section_actions', 'Quick actions'), items: actions });

    const pages = navItems
      .filter(n => matches(n.label, n.section))
      .map(n => ({ id: `page-${n.path}`, Icon: n.Icon, label: n.label, sub: n.section, to: n.path }));
    if (pages.length) out.push({ key: 'pages', title: t('commandPalette.section_pages', 'Pages'), items: pages });

    if (results.orders.length) {
      out.push({
        key: 'orders', title: t('common.orders', 'Orders'),
        items: results.orders.map(o => ({
          id: `order-${o.id}`, Icon: Package,
          label: o.order_number || `#${o.id}`,
          sub: [o.reference_id ? `${t('orders.sheet.reference', 'Reference number')} ${o.reference_id}` : null, o.recipient_name, o.recipient_area, o.merchant,
            o.status ? t(`statuses.${o.status}`, o.status) : null].filter(Boolean).join(' · '),
          to: `/dispatch?order=${o.id}`,
        })),
      });
    }
    if (results.packages.length) {
      out.push({
        key: 'packages', title: t('commandPalette.section_packages', 'Barcodes and packages'),
        items: results.packages.map(p => ({
          id: `package-${p.id}`, Icon: ScanBarcode,
          label: t('commandPalette.package_of', { barcode: p.barcode, order: p.order_number, defaultValue: 'Package {{barcode}} of {{order}}' }),
          sub: [p.recipient_name, p.status ? t(`statuses.${p.status}`, p.status) : null].filter(Boolean).join(' · '),
          to: `/dispatch?order=${p.order_id}`,
        })),
      });
    }
    if (results.customers.length) {
      out.push({
        key: 'customers', title: t('commandPalette.section_customers', 'Customers'),
        items: results.customers.map(c => ({
          id: `customer-${c.phone}`, Icon: User,
          label: c.name || c.phone,
          sub: [c.phone, t('commandPalette.customer_orders', { count: c.orders, defaultValue: '{{count}} orders' })].join(' · '),
          to: `/dispatch?view=list&lq=${encodeURIComponent(c.phone || c.name || '')}`,
        })),
      });
    }
    if (results.drivers.length) {
      out.push({
        key: 'drivers', title: t('common.drivers', 'Drivers'),
        items: results.drivers.map(d => ({
          id: `driver-${d.id}`, Icon: DeliveryTruck,
          label: d.full_name || d.username || `#${d.id}`,
          sub: [d.phone, d.vehicle_plate, d.status ? t(`drivers.status.${d.status}`, d.status) : null].filter(Boolean).join(' · '),
          to: `/drivers?search=${encodeURIComponent(d.full_name || d.phone || '')}&id=${d.id}`,
        })),
      });
    }
    if (results.merchants.length) {
      out.push({
        key: 'merchants', title: t('common.clients', 'Merchants'),
        items: results.merchants.map(m => ({
          id: `merchant-${m.id}`, Icon: Shop,
          label: m.company_name || m.full_name || `#${m.id}`,
          sub: [m.company_name ? m.full_name : null, m.phone].filter(Boolean).join(' · '),
          to: `/clients?search=${encodeURIComponent(m.company_name || m.full_name || '')}&id=${m.id}`,
        })),
      });
    }
    return out;
  }, [query, results, navItems, sources.newOrder, t]);

  const flat = useMemo(() => sections.flatMap(s => s.items), [sections]);
  const activeIndex = flat.length ? Math.min(active, flat.length - 1) : -1;

  useEffect(() => { setActive(0); }, [query, results]);

  /* Keep the highlighted row visible */
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    listRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const go = (item) => {
    if (!item) return;
    close();
    navigate(item.to);
  };

  const onInputKeyDown = (e) => {
    if (e.nativeEvent?.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flat.length) setActive((activeIndex + 1) % flat.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flat.length) setActive((activeIndex - 1 + flat.length) % flat.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(flat[activeIndex]);
    }
  };

  /* Esc closes; Tab stays inside the dialog */
  const onDialogKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab' && dialogRef.current) {
      const focusables = Array.from(dialogRef.current.querySelectorAll('input, button, [href]'))
        .filter(el => !el.disabled && el.tabIndex !== -1);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  if (!open) return null;

  const trimmed = query.trim();
  const searching = loading && trimmed.length >= MIN_QUERY;
  const nothingFound = !!trimmed && !searching && flat.length === 0 && !searchError;
  const needMore = canSearchEntities && trimmed.length > 0 && trimmed.length < MIN_QUERY;
  const statusText = searching
    ? t('commandPalette.searching', 'Searching…')
    : t('commandPalette.result_count', '{{count}} results', { count: flat.length });
  const placeholder = canSearchEntities
    ? t('commandPalette.placeholder', 'Search pages, orders, drivers, merchants…')
    : t('commandPalette.placeholder_pages', 'Search pages…');
  let rowIndex = -1;

  return createPortal(
    <div
      className="cmdk-overlay"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        ref={dialogRef}
        className="cmdk-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('commandPalette.title', 'Search and jump to')}
        onKeyDown={onDialogKeyDown}
      >
        <div className="cmdk-input-row">
          <Search width={20} height={20} className="cmdk-input-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            className="cmdk-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder={placeholder}
            aria-label={placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {searching && <span className="cmdk-spinner" aria-hidden="true" />}
          <button
            type="button"
            className="cmdk-close"
            onClick={close}
            title={t('common.close', 'Close')}
            aria-label={t('common.close', 'Close')}
          >
            <Xmark width={18} height={18} />
          </button>
        </div>

        <div className="cmdk-list" id={listId} role="listbox" ref={listRef} aria-label={t('commandPalette.title', 'Search and jump to')}>
          {sections.map(section => (
            <div key={section.key} role="group" aria-labelledby={`${listId}-${section.key}`} className="cmdk-group">
              <div id={`${listId}-${section.key}`} className="cmdk-group-title" role="presentation">{section.title}</div>
              {section.items.map(item => {
                rowIndex += 1;
                const idx = rowIndex;
                const isActive = idx === activeIndex;
                const Icon = item.Icon;
                return (
                  <div
                    key={item.id}
                    id={`${listId}-opt-${idx}`}
                    role="option"
                    aria-selected={isActive}
                    data-index={idx}
                    className={`cmdk-item ${isActive ? 'active' : ''}`}
                    onMouseMove={() => { if (!isActive) setActive(idx); }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(item)}
                  >
                    <span className="cmdk-item-icon" aria-hidden="true">
                      {Icon ? <Icon width={18} height={18} /> : <NavArrowRight width={18} height={18} />}
                    </span>
                    <span className="cmdk-item-text">
                      <span className="cmdk-item-label">{item.label}</span>
                      {item.sub && <span className="cmdk-item-sub">{item.sub}</span>}
                    </span>
                    <NavArrowRight width={16} height={16} className="cmdk-item-go" aria-hidden="true" />
                  </div>
                );
              })}
            </div>
          ))}

          {searching && flat.length === 0 && (
            <div className="cmdk-status">{t('commandPalette.searching', 'Searching…')}</div>
          )}
          {needMore && (
            <div className="cmdk-status">
              {t('commandPalette.min_chars', 'Type at least 2 characters to search orders, drivers and merchants.')}
            </div>
          )}
          {nothingFound && !needMore && (
            <div className="cmdk-status">
              {t('commandPalette.no_results', 'No matches for "{{query}}"', { query: trimmed })}
            </div>
          )}
          {searchError && !searching && (
            <div className="cmdk-status error" role="alert">
              {t('commandPalette.search_failed', "Some results couldn't be loaded. Check your connection and try again.")}
            </div>
          )}
        </div>

        <div className="cmdk-footer" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> {t('commandPalette.hint_navigate', 'to navigate')}</span>
          <span><kbd>↵</kbd> {t('commandPalette.hint_open', 'to open')}</span>
          <span><kbd>Esc</kbd> {t('commandPalette.hint_close', 'to close')}</span>
        </div>
        <div className="cmdk-sr-only" aria-live="polite">{trimmed ? statusText : ''}</div>
      </div>
    </div>,
    document.body
  );
}
