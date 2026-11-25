/**
 * The assign window: choose a driver, and the day of the leg (DayField), for one order or a selection, as delivery or
 * pickup driver. Used by the Orders page (one order), the bulk bar (Orders, Dispatch, Live Map), Dispatch's Assign and
 * Reassign, Live Map's Assign, and the order panel (delivery and pickup driver). The caller assigns: onPick(driverId),
 * or onPick(null) for "No pickup driver" (showNoPickup); the caller asks the offline / on break question
 * (confirmDriverPick below) and shows its own error (error).
 *
 * Two panes (one on phones). The inline start lists the drivers ranked best for this order first (assignWindow.js:
 * free now, nearest to where the job starts, fewest jobs, in the order's zone, not over the cash limit), with chips
 * (All, Available now, In this zone, Near), a search (name, phone, zone) and a sort (Best match, Nearest, Fewest jobs,
 * Name). The inline end shows the picked driver (AssignWindowDetail.jsx): a small map, their jobs now, Call and
 * WhatsApp, what to know first, then the day and one button: "Assign to Omar".
 * Keyboard: arrows move, Enter assigns, Escape closes; focus stays in the window (useModalA11y).
 * Drivers are classified with the same availability rule and labels as Dispatch, Drivers and Live Map.
 * order + zoneRule (one order): the company's zone rule lists the order's zone first, as before.
 * orders (optional, new): the selected orders of a bulk assign, for their pins and distances; without it the window
 * works on count alone.
 */
import { Fragment, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User, Xmark, Search, WarningTriangle, MapPin, Package, Sparks, Sort, DeliveryTruck } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import { classifyDriver } from '../../lib/driverAvailability';
import { zoneFit, zoneLabel } from '../../lib/zoneRule';
import useModalA11y from '../../hooks/useModalA11y';
import DayField from '../assign/DayField';
import { validGPS } from '../livemap/geo';
import {
  useAssignData, useDriverPanel, legTarget, driverPoint, kmTo, zoneMatch, scoreOf, sorter, fmtKm, fmtMoney, initials,
  jobsText, statusText, vehicleText, NEAR_KM, firstName,
} from './assignWindow';
import AssignWindowDetail from './AssignWindowDetail';
import './AssignWindow.css';

// A driver list without is_active (Dispatch's) counts every driver as active
const isActive = (d) => d.is_active !== false && d.is_active !== 0 && d.is_active !== '0';
const NONE = '__none__';
const MONEY_ROLES = ['admin', 'dispatcher', 'superadmin', 'super_admin'];
const FREE_STATES = ['available', 'no_location'];

/**
 * Offline or on a break: the dispatcher decides, after a confirmation (the driver gets the order when they
 * open the app). Available, busy and no location need none. Dispatch and the order panel call this before
 * they assign a driver picked here; resolves true to go ahead.
 */
export async function confirmDriverPick(driver, t, confirm) {
  if (!driver) return true;
  const state = classifyDriver(driver, t).state;
  if (state === 'offline') return confirm({
    message: t('orders.driver_picker.offline_confirm', '{{name}} is offline: the driver app is not open. They get the order as soon as they open the app. Assign anyway?', { name: driver.full_name }),
    confirmLabel: t('orders.driver_picker.assign_anyway', 'Assign anyway'), tone: 'primary',
  });
  if (state === 'on_break') return confirm({
    message: t('orders.driver_picker.break_confirm', '{{name}} is on a break and not taking orders right now. Assign anyway?', { name: driver.full_name }),
    confirmLabel: t('orders.driver_picker.assign_anyway', 'Assign anyway'), tone: 'primary',
  });
  return true;
}

// Can't take it: switched off, or the driving licence has ended (release 1.9c-b; the server refuses it too)
const stopped = (r) => r._av.state === 'inactive' || !!r._lic;
const fmtDay = (iso, lang) => {
  try { return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)); } catch { return iso; }
};
const capFirst = (s, lang) => (s ? s.charAt(0).toLocaleUpperCase(lang) + s.slice(1) : s);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

export default function DriverPickerModal({
  open, onClose, drivers = [], pickup = false, count = 0, showNoPickup = false,
  day, onDayChange, onPick, assigningId = null, busy = false, error = '', order = null, zoneRule = null, orders = null,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const { user, tenant } = useContext(AuthContext) || {};
  const uid = useId();
  const ref = useModalA11y(open, onClose);
  const listRef = useRef(null);
  const backRef = useRef(null);
  const follow = useRef(true);   // the pick follows the top row until the person moves it
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('best');
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState('list');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!open) return;
    setSearch(''); setFilter('all'); setSort('best'); setSelectedId(null); setView('list'); setPending(false);
    follow.current = true;
  }, [open]);

  /* ── Data ── */
  const needBoard = drivers.length > 0 && !drivers.some((d) => d && 'cash_held' in d);
  const askMoney = MONEY_ROLES.includes(user?.role) || !!user?.permissions?.platform_owner;
  const extra = useAssignData(open, { needBoard, askMoney });
  const seeMoney = !!extra.cash;
  const currency = extra.cash?.currency || tenant?.currency || '';
  const limit = extra.cash?.limit || null;

  const jobOrders = useMemo(() => (Array.isArray(orders) && orders.length ? orders.filter(Boolean) : order ? [order] : []), [orders, order]);
  const targets = useMemo(() => jobOrders.map((o) => legTarget(o, pickup)).filter(Boolean), [jobOrders, pickup]);
  // The order's zone: the one order's, or the selection's when every order shares it
  const zoneOrder = useMemo(() => {
    if (order) return order;
    const z = jobOrders.length ? jobOrders[0].zone_id : null;
    return z != null && jobOrders.every((o) => sameId(o.zone_id, z)) ? jobOrders[0] : null;
  }, [order, jobOrders]);
  const orderZoneId = zoneOrder?.zone_id ?? null;
  const orderZoneName = zoneOrder?.zone_name || '';
  const currentId = pickup ? order?.pickup_driver_id : order?.driver_id;

  const rows = useMemo(() => {
    if (!open) return [];
    const cashBy = extra.cash?.byId || {};
    const list = drivers.filter((d) => d && isActive(d)).map((d0) => {
      const d = { ...d0 };
      const b = extra.board[d.id];
      if (b) {
        d.active_orders = b.active_orders;
        if (!('cash_held' in d)) d.cash_held = b.cash_held;
        if (d.zone_id == null && b.zone_id != null) d.zone_id = b.zone_id;
        if (!Array.isArray(d.zone_ids) && Array.isArray(b.zone_ids)) d.zone_ids = b.zone_ids; // several zones per driver
      }
      const l = extra.live[d.id];
      if (l && !driverPoint(d) && validGPS(l.last_lat, l.last_lng)) {
        d.last_lat = l.last_lat; d.last_lng = l.last_lng;
        if (l.last_ping) d.last_ping = l.last_ping;
      }
      const av = classifyDriver(d, t);
      // The driver who has it now keeps it (a new day is fine); anyone else with an ended licence can't take it
      const licEnd = extra.licence?.[d.id] || null;
      const lic = licEnd && !sameId(d.id, currentId) ? fmtDay(licEnd, lang) : null;
      const cash = cashBy[d.id];
      const held = cash ? Number(cash.held) || 0 : Number(d.cash_held) || 0;
      return {
        ...d, _av: av, _jobs: Number(d.active_orders) || 0, _km: kmTo(d, targets),
        _zone: zoneMatch(d, zoneOrder, zoneRule, orderZoneId), _fit: zoneOrder && zoneRule ? zoneFit(d, zoneOrder, zoneRule) : null,
        _held: held, _over: !!(limit && held > limit), _dead: av.assignable && !lic ? 0 : 1, _lic: lic,
      };
    });
    const anyKm = list.some((r) => r._km != null);
    list.forEach((r) => { r._score = scoreOf(r, anyKm); });
    return list;
  }, [open, drivers, extra, targets, zoneOrder, zoneRule, orderZoneId, limit, t, currentId, lang]);

  const ruleOn = rows.some((r) => r._fit != null);
  const anyKm = rows.some((r) => r._km != null);
  const hasZone = orderZoneId != null;

  /* ── Search, chips, sort ── */
  const q = search.trim().toLowerCase();
  const found = useMemo(() => rows.filter((d) => !q
    || (d.full_name || '').toLowerCase().includes(q) || String(d.phone || '').includes(q) || (d.zone_name || '').toLowerCase().includes(q)), [rows, q]);
  const counts = useMemo(() => ({
    all: found.length,
    free: found.filter((r) => FREE_STATES.includes(r._av.state)).length,
    zone: found.filter((r) => r._zone === 'in').length,
    near: found.filter((r) => r._km != null && r._km <= NEAR_KM).length,
  }), [found]);
  const activeFilter = (filter === 'zone' && !hasZone) || (filter === 'near' && !anyKm) ? 'all' : filter;
  const activeSort = sort === 'near' && !anyKm ? 'best' : sort;
  const shown = useMemo(() => {
    const keep = activeFilter === 'free' ? (r) => FREE_STATES.includes(r._av.state)
      : activeFilter === 'zone' ? (r) => r._zone === 'in'
        : activeFilter === 'near' ? (r) => r._km != null && r._km <= NEAR_KM : null;
    return (keep ? found.filter(keep) : found.slice()).sort(sorter(activeSort, { ruleOn }));
  }, [found, activeFilter, activeSort, ruleOn]);

  /* ── Why the top picks (the best three that can take it, whatever the sort) ── */
  const why = useMemo(() => {
    const ok = found.filter((r) => r._av.assignable && !r._lic);
    if (!ok.length) return {};
    const top = ok.slice().sort((a, b) => a._score - b._score).slice(0, 3);
    const minKm = ok.reduce((m, r) => (r._km != null && (m == null || r._km < m) ? r._km : m), null);
    const minJobs = ok.reduce((m, r) => Math.min(m, r._jobs), Infinity);
    const out = {};
    top.forEach((r) => {
      const parts = [];
      if (r._km != null && minKm != null && r._km <= minKm + 0.05) parts.push(t('assignWindow.why_nearest', 'nearest'));
      else if (r._km != null && r._km <= 2) parts.push(t('assignWindow.why_close', 'close by'));
      if (r._zone === 'in') parts.push(t('assignWindow.why_in_zone', 'in zone'));
      if (r._av.state === 'available' && r._jobs === 0) parts.push(t('assignWindow.why_free', 'free now'));
      else if (ok.length > 1 && r._jobs === minJobs) parts.push(t('assignWindow.why_fewest', 'fewest jobs'));
      if (parts.length) out[r.id] = capFirst(parts.slice(0, 3).join(' · '), lang);
    });
    return out;
  }, [found, t, lang]);

  /* ── The pick ── */
  const navIds = useMemo(() => [...(showNoPickup ? [NONE] : []), ...shown.map((r) => r.id)], [showNoPickup, shown]);
  const navKey = navIds.join('|');
  const topPick = useMemo(() => {
    const r = shown.find((x) => !sameId(x.id, currentId) && !stopped(x)) || shown[0];
    return r ? r.id : showNoPickup ? NONE : null;
  }, [shown, currentId, showNoPickup]);
  useEffect(() => {
    if (!open) return;
    const visible = navIds.some((id) => String(id) === String(selectedId));
    if ((follow.current || !visible) && String(selectedId) !== String(topPick)) setSelectedId(topPick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, navKey, topPick, selectedId]);
  const sel = selectedId === NONE ? NONE : rows.find((r) => sameId(r.id, selectedId)) || null;
  const panel = useDriverPanel(open, sel && sel !== NONE ? sel.id : null);

  const optId = (id) => `${uid}-o-${id}`;
  const scrollTo = (id) => requestAnimationFrame(() => document.getElementById(optId(id))?.scrollIntoView?.({ block: 'nearest' }));
  const pickRow = (id, { fromKeys = false } = {}) => {
    follow.current = false;
    setSelectedId(id);
    if (fromKeys) scrollTo(id);
  };
  const move = (delta, to) => {
    if (!navIds.length) return;
    let i = navIds.findIndex((id) => String(id) === String(selectedId));
    if (to === 'first') i = 0;
    else if (to === 'last') i = navIds.length - 1;
    else i = i < 0 ? 0 : Math.max(0, Math.min(navIds.length - 1, i + delta));
    pickRow(navIds[i], { fromKeys: true });
  };

  /* ── Assign ── */
  const working = pending || busy || assigningId != null;
  const blocked = !sel || (sel !== NONE && stopped(sel));
  const assignRow = useCallback((row) => {
    if (!row || working || (row !== NONE && stopped(row))) return;
    setPending(true);
    let res;
    try { res = onPick(row === NONE ? null : row.id); } catch { setPending(false); return; }
    Promise.resolve(res).catch(() => {}).finally(() => { if (alive.current) setPending(false); });
  }, [working, onPick]);

  const onNavKey = (e, inList) => {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'PageDown') { e.preventDefault(); move(5); }
    else if (e.key === 'PageUp') { e.preventDefault(); move(-5); }
    else if (inList && e.key === 'Home') { e.preventDefault(); move(0, 'first'); }
    else if (inList && e.key === 'End') { e.preventDefault(); move(0, 'last'); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); assignRow(sel); }
  };

  // Phones: a tap opens the picked driver; the way back returns to the list
  const narrow = () => { try { return !!window.matchMedia?.('(max-width: 760px)').matches; } catch { return false; } };
  const openDetail = (id) => {
    pickRow(id);
    if (narrow()) { setView('detail'); requestAnimationFrame(() => backRef.current?.focus()); }
  };
  const backToList = () => { setView('list'); requestAnimationFrame(() => listRef.current?.focus()); };

  if (!open) return null;

  /* ── Texts ── */
  const several = count > 1 || jobOrders.length > 1;
  const n = Math.max(count, jobOrders.length);
  const title = pickup ? t('orders.driver_picker.pickup_title', 'Choose the pickup driver')
    : several ? t('assignWindow.title_many', { count: n, defaultValue: 'Assign {{count}} orders' })
      : t('assignWindow.title', 'Assign a driver'); // not orders.driver_picker.title: it reads "Orders" in six locales
  const subtitle = several ? t('orders.bulk.picker_sub', 'For {{count}} selected orders', { count: n })
    : pickup ? t('orders.driver_picker.pickup_subtitle', 'They collect it from the merchant; the delivery driver gets it after the pickup')
      : t('orders.driver_picker.subtitle', 'Select a driver for this order');
  const fname = sel && sel !== NONE ? firstName(sel.full_name) : '';
  const goLabel = !sel ? t('assignWindow.pick_first', 'Choose a driver')
    : sel === NONE ? t('assignWindow.save_no_pickup', 'Save with no pickup driver')
      : pickup
        ? (several ? t('assignWindow.assign_pickups_to', { count: n, name: fname, defaultValue: 'Assign {{count}} pickups to {{name}}' })
          : t('assignWindow.assign_pickup_to', { name: fname, defaultValue: 'Assign the pickup to {{name}}' }))
        : (several ? t('assignWindow.assign_many_to', { count: n, name: fname, defaultValue: 'Assign {{count}} orders to {{name}}' })
          : t('assignWindow.assign_to', { name: fname, defaultValue: 'Assign to {{name}}' }));
  const spinning = (sel && sel !== NONE && sameId(assigningId, sel.id)) || (pending && (busy || assigningId != null));
  const activeOpt = sel ? optId(sel === NONE ? NONE : sel.id) : undefined;
  const listId = `${uid}-list`;
  const titleId = `${uid}-title`;
  const subId = `${uid}-sub`;
  const chips = [
    ['all', t('assignWindow.filter_all', 'All'), counts.all, true],
    ['free', t('assignWindow.filter_free', 'Available now'), counts.free, true],
    ['zone', t('dispatch.zone.in_zone', 'In this zone'), counts.zone, hasZone],
    ['near', t('assignWindow.filter_near', 'Near'), counts.near, anyKm],
  ].filter((c) => c[3]);
  // Drivers with no zone share the first group with the order's zone (Nov 18 2026: the nearest wins, as automatic assignment)
  const groupOf = (r) => (r._fit === 'zone' || r._fit === 'any' ? 'zone' : 'other');
  const showGroups = activeSort === 'best' && ruleOn;
  const firstHasNoZone = showGroups && shown.some((r) => r._fit === 'any');

  const optionLabel = (r) => [
    r.full_name, statusText(r, t), r._lic ? t('assignWindow.licence_ended_tag', { date: r._lic, defaultValue: 'Licence ended {{date}}' }) : '', r._km != null ? fmtKm(r._km, t) : '', r._av.state === 'busy' ? '' : jobsText(r._jobs, t),
    r.zone_name, vehicleText(r.vehicle_type, t), seeMoney && r._held > 0 ? `${t('dispatch.v2.cash_held', 'Cash held')} ${fmtMoney(currency, r._held)}` : '',
    why[r.id] || '', sameId(r.id, currentId) ? t('assignWindow.has_it', 'Has it now') : '',
  ].filter(Boolean).join(', ');

  return (
    <div className="asw-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={ref} className="asw" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={subId}
        data-view={view} aria-busy={extra.loading || undefined}>
        {/* Head */}
        <header className="asw-head">
          <span className="asw-head-ico" aria-hidden="true">{pickup ? <Package width={20} height={20} /> : <DeliveryTruck width={20} height={20} />}</span>
          <div className="asw-head-text">
            <h2 id={titleId}>{title}</h2>
            <p id={subId}>{subtitle}</p>
            {!several && order?.order_number && (
              <span className="asw-order">
                <b>#{order.order_number}</b>
                {(order.recipient_area || order.zone_name || order.recipient_name) && (
                  <span>{[order.recipient_name, order.recipient_area || order.zone_name].filter(Boolean).join(' · ')}</span>
                )}
              </span>
            )}
          </div>
          <button type="button" className="asw-x" onClick={onClose} title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}>
            <Xmark width={15} height={15} />
          </button>
        </header>

        <div className="asw-body">
          {/* ── The drivers ── */}
          <div className="asw-list-pane">
            <div className="asw-tools">
              <div className="asw-search">
                <Search width={15} height={15} aria-hidden="true" />
                <input value={search} data-autofocus
                  onChange={(e) => { follow.current = true; setSearch(e.target.value); }}
                  onKeyDown={(e) => onNavKey(e, false)}
                  placeholder={t('orders.driver_picker.search_placeholder', 'Search by name, phone or zone...')}
                  aria-label={t('orders.driver_picker.search_placeholder', 'Search by name, phone or zone...')}
                  role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={listId}
                  aria-activedescendant={activeOpt} autoComplete="off" spellCheck={false} />
              </div>
              <div className="asw-row2">
                <div className="asw-chips" role="group" aria-label={t('assignWindow.filters_label', 'Filter drivers')}>
                  {chips.map(([key, label, num]) => (
                    <button key={key} type="button" className={`asw-chip${activeFilter === key ? ' is-on' : ''}`} aria-pressed={activeFilter === key}
                      title={key === 'near' ? t('assignWindow.filter_near_hint', { km: NEAR_KM, defaultValue: 'Within {{km}} km of the order' }) : undefined}
                      onClick={() => { follow.current = true; setFilter(key); }}>
                      {label} <i>{num}</i>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="asw-count">
              <span aria-live="polite">{extra.loading && <span className="asw-loading-dot" aria-hidden="true" />}
                {t('assignWindow.count', { count: shown.length, defaultValue_one: '{{count}} driver', defaultValue: '{{count}} drivers' })}</span>
              <label className="asw-sort">
                <Sort width={14} height={14} aria-hidden="true" />
                <span className="asw-sr">{t('assignWindow.sort_label', 'Sort drivers')}</span>
                <select value={activeSort} onChange={(e) => { follow.current = true; setSort(e.target.value); }}>
                  <option value="best">{t('assignWindow.sort_best', 'Best match')}</option>
                  {anyKm && <option value="near">{t('assignWindow.sort_near', 'Nearest')}</option>}
                  <option value="jobs">{t('assignWindow.sort_jobs', 'Fewest jobs')}</option>
                  <option value="name">{t('assignWindow.sort_name', 'Name')}</option>
                </select>
              </label>
            </div>

            <div ref={listRef} id={listId} className="asw-list" role="listbox" tabIndex={0}
              aria-label={t('assignWindow.list_label', 'Drivers')} aria-activedescendant={activeOpt} aria-describedby={`${uid}-keys`}
              onKeyDown={(e) => onNavKey(e, true)}>
              {showNoPickup && (
                <div id={optId(NONE)} role="option" aria-selected={sel === NONE} tabIndex={-1}
                  className={`asw-opt${sel === NONE ? ' is-sel' : ''}`}
                  onClick={() => openDetail(NONE)} onDoubleClick={() => assignRow(NONE)}>
                  <span className="asw-av is-none" aria-hidden="true"><Xmark width={16} height={16} /></span>
                  <span className="asw-opt-main">
                    <span className="asw-name">{t('orders.driver_picker.no_pickup_driver', 'No pickup driver')}</span>
                    <span className="asw-meta">{t('orders.driver_picker.no_pickup_driver_sub', 'The delivery driver collects it')}</span>
                  </span>
                </div>
              )}
              {shown.map((r, i) => {
                const isSel = sel !== NONE && sel && sameId(sel.id, r.id);
                const st = r._av.state;
                const startsGroup = showGroups && r._fit != null && (i === 0 || groupOf(shown[i - 1]) !== groupOf(r));
                const vehicle = vehicleText(r.vehicle_type, t);
                return (
                  <Fragment key={r.id}>
                    {startsGroup && (
                      <div className="asw-group" role="presentation" aria-hidden="true">
                        {groupOf(r) !== 'zone' ? t('dispatch.zone.other_drivers', 'Other drivers')
                          : firstHasNoZone ? t('dispatch.zone.in_zone_or_none', 'In this zone or with no zone') : t('dispatch.zone.in_zone', 'In this zone')}
                      </div>
                    )}
                    <div id={optId(r.id)} role="option" aria-selected={!!isSel} aria-disabled={stopped(r) || undefined} tabIndex={-1}
                      aria-label={optionLabel(r)} title={r._av.reason}
                      className={`asw-opt${isSel ? ' is-sel' : ''}${r._av.assignable && !r._lic ? '' : ' is-dim'}`}
                      onClick={() => openDetail(r.id)} onDoubleClick={() => assignRow(r)}>
                      <span className="asw-av" aria-hidden="true">{initials(r.full_name)}<i style={{ background: r._av.dot }} /></span>
                      <span className="asw-opt-main">
                        <span className="asw-opt-top">
                          <span className="asw-name">{r.full_name}</span>
                          <span className="asw-pill" style={{ background: r._av.bg, color: r._av.color }}>{statusText(r, t)}</span>
                          {sameId(r.id, currentId) && <span className="asw-tag">{t('assignWindow.has_it', 'Has it now')}</span>}
                        </span>
                        <span className="asw-meta">
                          {r._km != null && (
                            <span className={r._km <= NEAR_KM ? 'is-near' : undefined}><MapPin width={12} height={12} aria-hidden="true" />{fmtKm(r._km, t)}</span>
                          )}
                          {st !== 'busy' && <span><Package width={12} height={12} aria-hidden="true" />{jobsText(r._jobs, t)}</span>}
                          {r._zone === 'out' && r._fit === 'other'
                            ? <span className="is-warn">{t('dispatch.zone.other_zone', { zone: r.zone_name, defaultValue: 'Other zone: {{zone}}' })}</span>
                            : r.zone_name && <span>{zoneLabel(r, t)}</span>}
                          {vehicle && <span>{vehicle}</span>}
                          {r._lic && <span className="is-bad">{t('assignWindow.licence_ended_tag', { date: r._lic, defaultValue: 'Licence ended {{date}}' })}</span>}
                          {st === 'no_location' && <span className="is-warn">{t('driverAvailability.reason.no_location', 'No location shared yet')}</span>}
                        </span>
                        {why[r.id] && <span className="asw-why"><Sparks width={12} height={12} aria-hidden="true" />{why[r.id]}</span>}
                      </span>
                      {seeMoney && r._held > 0 && (
                        <span className="asw-opt-end">
                          <small>{t('dispatch.v2.cash_held', 'Cash held')}</small>
                          <b className={r._over ? 'is-over' : undefined}>{fmtMoney(currency, r._held)}</b>
                        </span>
                      )}
                    </div>
                  </Fragment>
                );
              })}
              {rows.length === 0 && (
                <div className="asw-empty">
                  <User width={34} height={34} style={{ opacity: 0.4 }} aria-hidden="true" />
                  <b>{t('orders.driver_picker.no_drivers', 'No active drivers found')}</b>
                </div>
              )}
              {rows.length > 0 && shown.length === 0 && (
                <div className="asw-empty">
                  <b>{t('liveMap.room.drivers.no_match_title', 'No drivers match')}</b>
                  <p>{t('liveMap.room.drivers.no_match_text', 'Try another status or a different search.')}</p>
                  <button type="button" className="asw-link" onClick={() => { follow.current = true; setSearch(''); setFilter('all'); }}>
                    {t('liveMap.room.drivers.show_all', 'Show all drivers')}
                  </button>
                </div>
              )}
            </div>
            <div className="asw-keys" id={`${uid}-keys`}>
              <span><kbd>↑</kbd><kbd>↓</kbd>{t('assignWindow.key_move', 'move')}</span>
              <span><kbd>Enter</kbd>{t('assignWindow.key_assign', 'assign')}</span>
              <span><kbd>Esc</kbd>{t('assignWindow.key_close', 'close')}</span>
            </div>
          </div>

          {/* ── The picked driver ── */}
          <div className="asw-detail-pane">
            {sel && sel !== NONE && (
              <AssignWindowDetail row={sel} panel={panel} targets={targets} jobOrders={jobOrders}
                seeMoney={seeMoney} currency={currency} limit={limit} orderZoneName={orderZoneName}
                isCurrent={sameId(sel.id, currentId)} onBack={backToList} backRef={backRef} nameId={`${uid}-name`} />
            )}
            {sel === NONE && (
              <div className="asw-detail">
                <button type="button" className="asw-back" onClick={backToList} ref={backRef}>{t('assignWindow.back', 'All drivers')}</button>
                <div className="asw-card asw-none-card">
                  <span className="asw-av is-none" aria-hidden="true"><Xmark width={18} height={18} /></span>
                  <b>{t('orders.driver_picker.no_pickup_driver', 'No pickup driver')}</b>
                  <p>{t('orders.driver_picker.no_pickup_driver_sub', 'The delivery driver collects it')}</p>
                </div>
              </div>
            )}
            {!sel && (
              <div className="asw-detail">
                <div className="asw-card asw-none-card">
                  <User width={30} height={30} style={{ opacity: 0.45 }} aria-hidden="true" />
                  <p>{rows.length ? t('assignWindow.pick_hint', 'Pick a driver on the list to see them here.') : t('orders.driver_picker.no_drivers', 'No active drivers found')}</p>
                </div>
              </div>
            )}

            <div className="asw-foot">
              <div className="asw-foot-day">
                {onDayChange && sel !== NONE && (
                  <DayField value={day} onChange={onDayChange} kind={pickup ? 'pickup' : 'delivery'} disabled={working} />
                )}
              </div>
              <div className="asw-foot-act">
                {error && (
                  <div className="asw-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {error}</div>
                )}
                <button type="button" className="asw-go" onClick={() => assignRow(sel)} disabled={blocked || working}
                  aria-describedby={sel && sel !== NONE ? `${uid}-name` : undefined}>
                  {spinning && <span className="asw-spin" aria-hidden="true" />}
                  {spinning ? t('assignWindow.assigning', 'Assigning…') : goLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
