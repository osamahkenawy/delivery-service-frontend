/**
 * Live map control room: the Orders side panel (contract: docs/live-map-2026-11/CONTRACTS.md, section 2).
 *
 * Three tabs (Waiting, On the way, Done today) over the list the page has already filtered for the tab,
 * the search and the day. Waiting rows carry the map pin number (_num), a select box for the shared
 * BulkOrderBar, and Assign / Auto on hover, keyboard focus and always on touch screens. A company with no
 * orders yet sees the four sample orders instead (`sample`), with no actions, no tab bar and nothing saved.
 *
 * Row layout: the order number is the row's real button; its ::after covers the whole row so a click
 * anywhere focuses the order, while the select box and the action buttons sit above it.
 * Strings: liveMap.room.orders.* (English in docs/live-map-2026-11/strings/OrdersPanel.json).
 */
import { memo, useEffect, useId, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Xmark, Plus, Check, Minus, Flash, WarningTriangle, WarningCircle, Refresh,
  Package, DeliveryTruck, CheckCircle, PinSlash, Search,
} from 'iconoir-react';
import { autoAssignable, orderCash, isOrderToday } from './geo';
import { fmtServerTime, formatServerDate } from '../../lib/dates';
import './lv-orders.css';

const TABS = ['waiting', 'moving', 'done'];
const EMPTY_SET = new Set();
const NO_COUNTS = {};
const DONE_OK = ['delivered', 'completed'];
const ICON = { width: 16, height: 16, strokeWidth: 1.8, 'aria-hidden': true };
const ICON_SM = { width: 14, height: 14, strokeWidth: 2, 'aria-hidden': true };

/** "AED 180" or "AED 95.50": two decimals, trimmed when they are .00 */
function formatMoney(value, currency) {
  const n = Number(value) || 0;
  let s;
  try {
    s = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  } catch {
    s = n.toFixed(2);
  }
  // Round first, then trim: 95.999 becomes "96", never "96.00"
  s = s.replace(/\.00$/, '');
  return currency ? `${currency} ${s}` : s;
}

/** The same message, ignoring case, spaces and a final full stop */
const sameText = (a, b) => String(a || '').trim().replace(/[.!]+$/, '').toLowerCase()
  === String(b || '').trim().replace(/[.!]+$/, '').toLowerCase();

/** Cash to collect: the page's _cash when it set one, else worked out from the order */
const cashOf = (o) => (typeof o._cash === 'number' && Number.isFinite(o._cash) ? o._cash : orderCash(o));

const humanize = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const statusLabel = (t, s) => (s ? t(`orders.status.${s}`, { defaultValue: humanize(s) }) : '');

/** Colour group of the status dot on the third line */
function statusTone(tab, status) {
  if (tab === 'done') return DONE_OK.includes(status) ? 'ok' : 'bad';
  if (tab === 'moving') return 'move';
  return 'wait';
}

/** A safe piece of an element id from an order id */
const idPart = (id) => String(id).replace(/[^\w-]/g, '_');

function prefersReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

function CashChip({ order, currency, t }) {
  const cash = cashOf(order);
  if (cash > 0) {
    return (
      <span className="lv-chip lv-chip--cash">
        {t('liveMap.room.orders.cash', { amount: formatMoney(cash, currency), defaultValue: '{{amount}} cash' })}
      </span>
    );
  }
  return <span className="lv-chip lv-chip--paid">{t('liveMap.room.orders.paid', 'Paid')}</span>;
}

/** One sample order: number, Sample chip, cash or paid, distance from the map centre. No actions. */
const SampleRow = memo(function SampleRow({ order, index, focused, currency, onFocusOrder, idBase, t }) {
  const n = order._sampleNumber ?? index + 1;
  const subId = `${idBase}-${idPart(order.id)}-sub`;
  const km = Number(order.distance_km);
  return (
    <li className={`lv-row lv-ord-row is-sample${focused ? ' is-active' : ''}`} data-order-id={order.id}>
      <span className="lv-ord-badge lv-ord-badge--sample" aria-hidden="true">{n}</span>
      <div className="lv-ord-content">
        <div className="lv-ord-line1">
          <button
            type="button"
            className="lv-ord-main"
            aria-current={focused ? 'true' : undefined}
            aria-describedby={subId}
            onClick={() => onFocusOrder?.(order)}
          >
            {t('liveMap.room.orders.sample_title', { n, defaultValue: 'Sample order {{n}}' })}
          </button>
          <CashChip order={order} currency={currency} t={t} />
        </div>
        <div className="lv-ord-line2 lv-row-sub" id={subId}>
          <span className="lv-chip lv-chip--sample">{t('liveMap.room.orders.sample_chip', 'Sample')}</span>
          {Number.isFinite(km) && (
            <span className="lv-ord-ellipsis">
              {t('liveMap.room.orders.sample_km', { km: km.toFixed(1), defaultValue: '{{km}} km away' })}
            </span>
          )}
        </div>
      </div>
    </li>
  );
});

/** One real order row */
const OrderRow = memo(function OrderRow({
  order, tab, selectable, selected, focused, showActions, busy, autoLocked, currency, lang, idBase, t,
  onToggleSelect, onFocusOrder, onAssign, onAutoAssign,
}) {
  const base = `${idBase}-${idPart(order.id)}`;
  const number = order.order_number || `#${order.id}`;
  const waiting = tab === 'waiting';
  // GET /dispatch sends finished orders without coordinates, so only open orders can say "Not on the map"
  const noPoint = tab !== 'done' && order._point === null;
  // The page numbers every waiting order, but only orders with a point get a pin on the map
  const pinNumber = waiting && !noPoint && order._num != null && order._num !== '' ? order._num : null;

  // Second line: recipient · zone (or area, or address)
  const place = order.zone_name || order.recipient_area || order.recipient_address || '';
  const line2 = [order.recipient_name, place].filter(Boolean).join(' · ')
    || t('liveMap.unknown_recipient', 'Unknown Recipient');

  // Third line: status, then what matters on this tab
  const parts = [];
  if (tab === 'moving' && order.driver_name) parts.push(order.driver_name);
  if (tab === 'done') {
    const time = fmtServerTime(order.updated_at, lang);
    if (time) parts.push(time);
  }
  if (waiting && order.delivery_date) {
    let today = true;
    try { today = isOrderToday(order); } catch { /* keep it quiet */ }
    const day = today ? '' : formatServerDate(String(order.delivery_date).slice(0, 10), { day: 'numeric', month: 'short' }, lang);
    if (day) parts.push(t('liveMap.room.orders.for_day', { day, defaultValue: 'For {{day}}' }));
  }
  const stopCount = Array.isArray(order.stops) ? order.stops.length : 0;
  const multi = Number(order.is_multi_stop) === 1 || order.is_multi_stop === true;
  if (multi && stopCount > 1) parts.push(t('liveMap.room.orders.stops_count', { count: stopCount, defaultValue: '{{count}} stops' }));
  if (noPoint) parts.push(t('liveMap.room.orders.no_point', 'Not on the map'));

  const canAuto = showActions && autoAssignable(order);
  const pinText = pinNumber != null ? t('liveMap.room.orders.pin_label', { n: pinNumber, defaultValue: 'Pin {{n}} on the map' }) : '';
  const described = [pinText ? `${base}-pin` : null, `${base}-sub`, `${base}-meta`, order.waits_for_zone_driver && waiting ? `${base}-zone` : null]
    .filter(Boolean).join(' ');

  let badge;
  if (waiting) {
    badge = pinNumber != null
      ? <span className="lv-ord-badge lv-ord-badge--num" aria-hidden="true">{pinNumber}</span>
      : (
        <span className="lv-ord-badge lv-ord-badge--nopin" aria-hidden="true" title={t('liveMap.room.orders.no_point', 'Not on the map')}>
          <PinSlash {...ICON_SM} />
        </span>
      );
  } else {
    const kind = tab === 'moving' ? 'moving' : (DONE_OK.includes(order.status) ? 'done' : 'failed');
    badge = <span className={`lv-ord-badge lv-ord-badge--${kind}`} aria-hidden="true"><span className="lv-ord-pindot" /></span>;
  }

  const cls = ['lv-row', 'lv-ord-row'];
  if (focused) cls.push('is-active');
  if (selected) cls.push('is-selected');

  return (
    <li className={cls.join(' ')} data-order-id={order.id}>
      {selectable && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          className="lv-ord-checkbtn"
          aria-label={t('liveMap.room.orders.select_order', { number, defaultValue: 'Select order {{number}}' })}
          onClick={() => onToggleSelect?.(order.id)}
        >
          <span className={`lv-check${selected ? ' is-on' : ''}`} aria-hidden="true">
            {selected && <Check width={14} height={14} strokeWidth={2.4} />}
          </span>
        </button>
      )}
      {badge}
      <div className="lv-ord-content">
        {pinText && <span className="lv-ord-sr" id={`${base}-pin`}>{pinText}</span>}
        <div className="lv-ord-line1">
          <button
            type="button"
            className="lv-ord-main"
            aria-current={focused ? 'true' : undefined}
            aria-describedby={described}
            onClick={() => onFocusOrder?.(order)}
          >
            {number}
          </button>
          <CashChip order={order} currency={currency} t={t} />
        </div>
        <div className="lv-ord-line2 lv-row-sub">
          <span className="lv-ord-ellipsis" id={`${base}-sub`}>{line2}</span>
        </div>
        <div className={`lv-ord-line3${showActions ? ' has-actions' : ''}`}>
          <span className={`lv-ord-meta lv-ord-meta--${statusTone(tab, order.status)}`} id={`${base}-meta`}>
            <span className="lv-ord-part lv-ord-status"><span className="lv-ord-sdot" aria-hidden="true" />{statusLabel(t, order.status)}</span>
            {parts.map((p, i) => <span key={i} className="lv-ord-part">{p}</span>)}
          </span>
          {showActions && (
            <span className="lv-ord-actions">
              <button
                type="button"
                className="lv-btn lv-btn--outline lv-btn--sm lv-ord-act"
                disabled={busy}
                aria-label={t('liveMap.room.orders.assign_label', { number, defaultValue: 'Assign order {{number}}' })}
                onClick={() => onAssign?.(order)}
              >
                {t('liveMap.room.orders.assign', 'Assign')}
              </button>
              {canAuto && (
                <button
                  type="button"
                  className="lv-btn lv-btn--ghost lv-btn--sm lv-ord-act"
                  disabled={busy || autoLocked}
                  aria-busy={busy || undefined}
                  title={t('liveMap.room.orders.auto_title', 'Assign a driver automatically')}
                  aria-label={busy
                    ? t('liveMap.room.orders.auto_busy', { number, defaultValue: 'Assigning order {{number}}' })
                    : t('liveMap.room.orders.auto_label', { number, defaultValue: 'Auto assign order {{number}}' })}
                  onClick={() => onAutoAssign?.(order)}
                >
                  {busy ? <span className="lv-ord-spin" aria-hidden="true" /> : <Flash {...ICON_SM} />}
                  {t('liveMap.room.orders.auto', 'Auto')}
                </button>
              )}
            </span>
          )}
        </div>
        {waiting && order.waits_for_zone_driver && (
          <div className="lv-ord-line4">
            <span className="lv-chip lv-chip--warn" id={`${base}-zone`} title={t('dispatch.zone.no_driver', 'No free driver in this zone')}>
              <WarningTriangle width={12} height={12} strokeWidth={2} aria-hidden="true" />
              {t('liveMap.room.orders.zone_wait', 'Waiting for a zone driver')}
            </span>
          </div>
        )}
      </div>
    </li>
  );
});

function SkeletonList({ t }) {
  return (
    <div className="lv-ord-skel" role="status">
      <span className="lv-ord-sr">{t('liveMap.room.orders.loading', 'Loading orders')}</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="lv-ord-skel-row" aria-hidden="true">
          <span className="lv-skel lv-ord-skel-badge" />
          <span className="lv-ord-skel-lines">
            <span className="lv-skel lv-ord-skel-w60" />
            <span className="lv-skel lv-ord-skel-w85" />
            <span className="lv-skel lv-ord-skel-w40" />
          </span>
        </div>
      ))}
    </div>
  );
}

function EmptyState({ tab, onNewOrder, filteredOut = 0, onClearFilters, t }) {
  let Icon = Package;
  let title = t('liveMap.room.orders.empty_waiting_title', 'No orders waiting');
  let text = t('liveMap.room.orders.empty_waiting_text', 'New orders show up here as they come in.');
  if (filteredOut > 0) {
    // The filters (day, sent from) or the search hide them: say so, and offer the way back
    return (
      <div className="lv-empty">
        <span className="lv-empty-icon" aria-hidden="true"><Search width={20} height={20} strokeWidth={1.8} /></span>
        <p className="lv-empty-title">{t('liveMap.room.orders.filtered_title', 'No orders match')}</p>
        <p className="lv-empty-text">{t('liveMap.room.orders.filtered_text', { count: filteredOut, defaultValue: '{{count}} orders are hidden by the filters or the search.' })}</p>
        {typeof onClearFilters === 'function' && (
          <button type="button" className="lv-btn lv-btn--outline lv-btn--sm lv-ord-empty-btn" onClick={onClearFilters}>
            {t('liveMap.room.orders.show_all', 'Show all')}
          </button>
        )}
      </div>
    );
  }
  if (tab === 'moving') {
    Icon = DeliveryTruck;
    title = t('liveMap.room.orders.empty_moving_title', 'Nothing on the way');
    text = t('liveMap.room.orders.empty_moving_text', 'Orders show up here once a driver has them.');
  } else if (tab === 'done') {
    Icon = CheckCircle;
    title = t('liveMap.room.orders.empty_done_title', 'Nothing delivered yet today');
    text = t('liveMap.room.orders.empty_done_text', 'Orders finished today show up here.');
  }
  return (
    <div className="lv-empty">
      <span className="lv-empty-icon" aria-hidden="true"><Icon width={20} height={20} strokeWidth={1.8} /></span>
      <p className="lv-empty-title">{title}</p>
      <p className="lv-empty-text">{text}</p>
      {tab === 'waiting' && typeof onNewOrder === 'function' && (
        <button type="button" className="lv-btn lv-btn--outline lv-btn--sm lv-ord-empty-btn" onClick={onNewOrder}>
          <Plus {...ICON} />
          {t('liveMap.room.orders.new_order', 'New order')}
        </button>
      )}
    </div>
  );
}

function ErrorState({ message, onRetry, t }) {
  const title = t('liveMap.room.orders.error_title', 'Could not load orders');
  // The page may pass its own "Could not load orders." text: do not print the title twice
  const detail = message && !sameText(message, title) ? message : '';
  return (
    <div className="lv-empty lv-ord-error" role="alert">
      <span className="lv-empty-icon lv-ord-error-icon" aria-hidden="true"><WarningCircle width={20} height={20} strokeWidth={1.8} /></span>
      <p className="lv-empty-title">{title}</p>
      {detail && <p className="lv-empty-text">{detail}</p>}
      {typeof onRetry === 'function' && (
        <button type="button" className="lv-btn lv-btn--outline lv-btn--sm lv-ord-empty-btn" onClick={onRetry}>
          <Refresh {...ICON} />
          {t('liveMap.room.orders.retry', 'Retry')}
        </button>
      )}
    </div>
  );
}

export default function OrdersPanel({
  tab = 'waiting',
  onTab,
  counts = NO_COUNTS,
  orders,
  sample = false,
  currency = '',
  selectedIds = EMPTY_SET,
  onToggleSelect,
  onSelectAll,
  focusedId = null,
  onFocusOrder,
  onAssign,
  onAutoAssign,
  autoAssigningId = null,
  autoAllCount = 0,
  onAutoAssignAll,
  autoAllBusy = false,
  onNewOrder,
  loading = false,
  error = '',
  onRetry,
  onClose,
  canAssign = false,
  filteredOut = 0,
  onClearFilters,
}) {
  const { t, i18n } = useTranslation();
  const uid = useId();
  const bodyRef = useRef(null);
  const tabRefs = useRef({});

  const list = useMemo(() => (Array.isArray(orders) ? orders.filter((o) => o && o.id != null) : []), [orders]);
  const activeTab = TABS.includes(tab) ? tab : 'waiting';
  const sel = useMemo(
    () => (selectedIds instanceof Set ? selectedIds : new Set(Array.isArray(selectedIds) ? selectedIds : [])),
    [selectedIds],
  );
  const c = counts || NO_COUNTS;
  const waitingCount = Number(c.waiting) || 0;
  const autoCount = Number(autoAllCount) || 0;

  const selectable = !!canAssign && !sample && activeTab === 'waiting';
  const showActions = !!canAssign && !sample && activeTab === 'waiting';
  const visibleIds = useMemo(() => list.map((o) => o.id), [list]);
  const selectedVisible = selectable ? visibleIds.reduce((n, id) => n + (sel.has(id) ? 1 : 0), 0) : 0;
  const allOn = selectable && list.length > 0 && selectedVisible === list.length;
  const mixed = selectedVisible > 0 && !allOn;

  const errText = typeof error === 'string' && error && error !== 'load_failed' ? error : '';
  const hasError = !!error;

  // Back to the top of the list when the tab changes
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeTab]);

  // A pin clicked on the map: bring its row into view inside the panel (never scrolls the page)
  useEffect(() => {
    if (focusedId == null) return;
    const body = bodyRef.current;
    if (!body) return;
    const key = String(focusedId).replace(/["\\]/g, '\\$&');
    const el = body.querySelector(`[data-order-id="${key}"]`);
    if (!el) return;
    const b = body.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    let delta = 0;
    if (r.top < b.top) delta = r.top - b.top - 8;
    else if (r.bottom > b.bottom) delta = Math.min(r.bottom - b.bottom + 8, r.top - b.top - 8);
    if (delta) {
      try { body.scrollBy({ top: delta, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); } catch { body.scrollTop += delta; }
    }
  }, [focusedId, activeTab]);

  const tabLabel = (k) => {
    if (k === 'moving') return t('liveMap.room.orders.tab_moving', 'On the way');
    if (k === 'done') return t('liveMap.room.orders.tab_done', 'Done today');
    return t('liveMap.room.orders.tab_waiting', 'Waiting');
  };

  // Tabs: arrow keys move and select (mirrored in Arabic and Urdu), Home and End jump
  const onTabKey = (e) => {
    const current = e.target?.dataset?.tab;
    const i = TABS.indexOf(current);
    if (i < 0) return;
    let rtl = false;
    try { rtl = window.getComputedStyle(e.currentTarget).direction === 'rtl'; } catch { /* default ltr */ }
    let next = null;
    if (e.key === 'ArrowRight') next = TABS[(i + (rtl ? -1 : 1) + TABS.length) % TABS.length];
    else if (e.key === 'ArrowLeft') next = TABS[(i + (rtl ? 1 : -1) + TABS.length) % TABS.length];
    else if (e.key === 'Home') next = TABS[0];
    else if (e.key === 'End') next = TABS[TABS.length - 1];
    if (!next) return;
    e.preventDefault();
    if (next !== activeTab) onTab?.(next);
    tabRefs.current[next]?.focus();
  };

  // Rows: Up and Down move between orders, Home and End jump (Enter and Space press the row button)
  const onListKey = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const mains = Array.from(e.currentTarget.querySelectorAll('.lv-ord-main'));
    const i = mains.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    let next = i;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = mains.length - 1;
    else next = Math.min(mains.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
    mains[next]?.focus();
  };

  // onSelectAll gets the whole new selection. Select all adds the visible orders and untick removes them,
  // so orders picked earlier and now hidden by the search or the day filter stay selected.
  const toggleAll = () => {
    if (allOn) {
      const shown = new Set(visibleIds);
      onSelectAll?.([...sel].filter((id) => !shown.has(id)));
    } else {
      onSelectAll?.([...new Set([...sel, ...visibleIds])]);
    }
  };

  let content;
  if (list.length === 0 && loading) content = <SkeletonList t={t} />;
  else if (list.length === 0 && hasError) content = <ErrorState message={errText} onRetry={onRetry} t={t} />;
  // In sample mode the footer already carries "Create your first order"
  else if (list.length === 0) content = <EmptyState tab={activeTab} onNewOrder={sample ? undefined : onNewOrder} filteredOut={sample ? 0 : filteredOut} onClearFilters={onClearFilters} t={t} />;
  else {
    content = (
      <ul className="lv-ord-list" aria-label={tabLabel(activeTab)} onKeyDown={onListKey}>
        {list.map((o, i) => (sample || o._sample
          ? (
            <SampleRow
              key={o.id}
              order={o}
              index={i}
              focused={focusedId != null && String(focusedId) === String(o.id)}
              currency={currency}
              onFocusOrder={onFocusOrder}
              idBase={uid}
              t={t}
            />
          ) : (
            <OrderRow
              key={o.id}
              order={o}
              tab={activeTab}
              selectable={selectable}
              selected={selectable && sel.has(o.id)}
              focused={focusedId != null && String(focusedId) === String(o.id)}
              showActions={showActions}
              busy={autoAssigningId != null && String(autoAssigningId) === String(o.id)}
              autoLocked={!!autoAllBusy || (autoAssigningId != null && String(autoAssigningId) !== String(o.id))}
              currency={currency}
              lang={i18n.language}
              idBase={uid}
              t={t}
              onToggleSelect={onToggleSelect}
              onFocusOrder={onFocusOrder}
              onAssign={onAssign}
              onAutoAssign={onAutoAssign}
            />
          )))}
      </ul>
    );
  }

  let foot = null;
  if (sample) {
    foot = (
      <div className="lv-card-foot lv-ord-foot lv-ord-foot--sample">
        {typeof onNewOrder === 'function' && (
          <button type="button" className="lv-btn lv-btn--primary lv-btn--block" onClick={onNewOrder}>
            <Plus {...ICON} />
            {t('liveMap.room.orders.sample_create', 'Create your first order')}
          </button>
        )}
        <p className="lv-ord-foot-note">{t('liveMap.room.orders.sample_note', 'Sample orders. Nothing here is saved.')}</p>
      </div>
    );
  } else if (activeTab === 'waiting' && canAssign && (list.length > 0 || autoCount > 0)) {
    foot = (
      <div className="lv-card-foot lv-ord-foot">
        <button
          type="button"
          className="lv-btn lv-btn--link lv-ord-autoall"
          disabled={autoCount === 0 || !!autoAllBusy}
          aria-busy={autoAllBusy || undefined}
          onClick={() => onAutoAssignAll?.()}
        >
          {autoAllBusy ? <span className="lv-ord-spin" aria-hidden="true" /> : <Flash {...ICON} />}
          {autoAllBusy
            ? t('liveMap.room.orders.auto_all_busy', 'Assigning orders')
            : t('liveMap.room.orders.auto_all', { count: autoCount, defaultValue: 'Auto assign all {{count}}' })}
        </button>
        {autoCount === 0 && list.length > 0 && !autoAllBusy && (
          <p className="lv-ord-foot-note">
            {t('liveMap.room.orders.auto_all_none', 'Only pending or confirmed orders without a driver can be auto assigned.')}
          </p>
        )}
      </div>
    );
  }

  const closeLabel = t('liveMap.room.orders.close', 'Close the orders panel');
  const panelId = `${uid}-panel`;

  return (
    <section className="lv-card lv-ord" aria-labelledby={`${uid}-title`}>
      <div className="lv-card-head lv-ord-head">
        <h2 className="lv-card-title lv-ord-title" id={`${uid}-title`}>
          <span>{t('liveMap.room.orders.title', 'Orders')}</span>
          {waitingCount > 0 && (
            <>
              <span className="lv-count" aria-hidden="true">{waitingCount}</span>
              <span className="lv-ord-sr">
                {t('liveMap.room.orders.waiting_count', { count: waitingCount, defaultValue: '{{count}} waiting for a driver' })}
              </span>
            </>
          )}
        </h2>
        {typeof onClose === 'function' && (
          <button type="button" className="lv-iconbtn" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
            <Xmark width={18} height={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Sample orders are not a real group: the page keeps the Waiting tab, so the bar would only hold dead tabs */}
      {!sample && (
      <div className="lv-tabs lv-ord-tabs" role="tablist" aria-label={t('liveMap.room.orders.tabs_label', 'Order groups')} onKeyDown={onTabKey}>
        {TABS.map((k) => {
          const on = k === activeTab;
          const n = Number(c[k]) || 0;
          return (
            <button
              key={k}
              ref={(el) => { tabRefs.current[k] = el; }}
              type="button"
              role="tab"
              id={`${uid}-tab-${k}`}
              data-tab={k}
              aria-selected={on}
              aria-controls={panelId}
              tabIndex={on ? 0 : -1}
              className={`lv-tab${on ? ' is-active' : ''}`}
              onClick={() => { if (!on) onTab?.(k); }}
            >
              <span className="lv-ord-tab-label">{tabLabel(k)}</span>
              <span className="lv-tab-n">{n}</span>
            </button>
          );
        })}
      </div>
      )}

      {hasError && list.length > 0 && (
        <div className="lv-ord-alert" role="status">
          <WarningTriangle width={14} height={14} strokeWidth={2} aria-hidden="true" />
          <span className="lv-ord-alert-text">
            {sample
              ? t('liveMap.room.orders.error_title', 'Could not load orders')
              : t('liveMap.room.orders.error_inline', 'Could not refresh orders. Showing the last list.')}
          </span>
          {typeof onRetry === 'function' && (
            <button type="button" className="lv-btn lv-btn--link lv-btn--sm lv-ord-alert-btn" onClick={onRetry}>
              {t('liveMap.room.orders.retry', 'Retry')}
            </button>
          )}
        </div>
      )}

      {selectable && list.length > 0 && (
        <div className="lv-ord-selectbar">
          <button
            type="button"
            role="checkbox"
            aria-checked={mixed ? 'mixed' : allOn}
            className="lv-ord-selectall"
            onClick={toggleAll}
          >
            <span className={`lv-check${allOn || mixed ? ' is-on' : ''}`} aria-hidden="true">
              {allOn && <Check width={14} height={14} strokeWidth={2.4} />}
              {mixed && <Minus width={14} height={14} strokeWidth={2.4} />}
            </span>
            <span>
              {selectedVisible > 0
                ? t('liveMap.room.orders.selected_count', { count: selectedVisible, defaultValue: '{{count}} selected' })
                : t('liveMap.room.orders.select_all', 'Select all')}
            </span>
          </button>
          {selectedVisible > 0 && (
            <button type="button" className="lv-btn lv-btn--link lv-btn--sm lv-ord-clear" onClick={() => onSelectAll?.([])}>
              {t('liveMap.room.orders.clear', 'Clear')}
            </button>
          )}
        </div>
      )}

      <div
        ref={bodyRef}
        className="lv-card-body lv-ord-body"
        role={sample ? undefined : 'tabpanel'}
        id={panelId}
        aria-labelledby={sample ? undefined : `${uid}-tab-${activeTab}`}
        aria-busy={loading || undefined}
      >
        {content}
      </div>

      {foot}
    </section>
  );
}
