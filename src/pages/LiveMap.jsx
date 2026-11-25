/**
 * Live map: the dispatch control room. One full screen map with the company's drivers and orders, and
 * floating panels to act on them: assign or auto assign waiting orders, select them on the map and assign
 * in bulk, follow drivers and their routes, create an order. New companies land here after signup
 * (?welcome=1) with a short first-run popup and, until their first order, sample orders that are never saved.
 *
 * Data: GET /drivers/live-locations (+ socket driver:location), GET /dispatch, GET /dashboard/setup-status,
 * GET/PUT /settings (admins), GET /warehouses/places (the main address and the pickup places, drawn as
 * pins and offered as a "From" filter) and POST /warehouses (places added in the first-run popup).
 * Every action uses an existing endpoint (see docs/live-map-2026-11/SPEC.md and docs/pickup-places-2026-11).
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '../context/AuthContext';
import api from '../lib/api';
import { isRtlLang } from '../lib/rtl';
import { classifyDriver } from '../lib/driverAvailability';
import { useConfirm } from '../components/ConfirmDialog';
import DriverPickerModal from '../components/orders/DriverPickerModal';
import BulkOrderBar from '../components/orders/BulkOrderBar';
import { companyDay } from '../components/assign/DayField';
import { setupStepsFor } from '../components/onboarding/SetupChecklist';
import useSetupStatus from '../components/onboarding/useSetupStatus';
import { usePickupPlaces, reloadPickupPlaces } from '../components/warehouses/pickupPlaces';
import { reloadWarehouses } from '../components/warehouses/WarehousePicker';
import useLiveDrivers from '../components/livemap/useLiveDrivers';
import useMapOrders from '../components/livemap/useMapOrders';
import useDriverRoutes from '../components/livemap/useDriverRoutes';
import {
  validGPS, num, driverDestination, driverDistanceKm, orderPoint, orderCash, isOrderToday,
  pointInPolygon, autoAssignable, startView, orderFrom,
} from '../components/livemap/geo';
import { buildSampleOrders, sampleRoute } from '../components/livemap/sampleOrders';
import MapCanvas from '../components/livemap/MapCanvas';
import MapTopBar from '../components/livemap/MapTopBar';
import OrdersPanel from '../components/livemap/OrdersPanel';
import DriversPanel from '../components/livemap/DriversPanel';
import RoutesPanel from '../components/livemap/RoutesPanel';
import SetupPanel from '../components/livemap/SetupPanel';
import FirstRunDialog from '../components/livemap/FirstRunDialog';
import MapTour from '../components/livemap/MapTour';
import '../components/livemap/LiveMap.css';
import { DEFAULT_STYLE, knownStyle } from '../lib/mapTiles'; // Light by default; Light and Dark only with CARTO's key

const ROUTE_COLORS = ['#244066', '#7c3aed', '#0ea5e9', '#d97706', '#16a34a', '#db2777', '#0891b2', '#65a30d'];
const PANELS = ['orders', 'drivers', 'routes'];

const readStore = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const writeStore = (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage blocked */ } };
const routeColor = (id) => ROUTE_COLORS[Math.abs(Number(id) || 0) % ROUTE_COLORS.length];
const matches = (q, ...fields) => !q || fields.some(f => f != null && String(f).toLowerCase().includes(q));
const nameKey = (v) => String(v ?? '').trim().toLowerCase();

export default function LiveMap() {
  const { t, i18n } = useTranslation();
  const isRTL = isRtlLang(i18n.language);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, tenant, setTenant } = useContext(AuthContext);
  const { confirm, confirmDialog } = useConfirm();
  const role = user?.role;
  const isAdmin = role === 'admin' || role === 'super_admin';
  const canAssign = isAdmin || role === 'dispatcher';
  const tenantKey = tenant?.id || 'default';

  /* ── View state ─────────────────────────────────────────────────── */
  const [panel, setPanelState] = useState(() => {
    const saved = readStore('lv_panel', 'orders');
    return saved === 'none' ? null : PANELS.includes(saved) ? saved : 'orders';
  });
  const setPanel = useCallback((p) => { setPanelState(p); writeStore('lv_panel', p || 'none'); }, []);
  const [ordersTab, setOrdersTab] = useState('waiting');
  const [search, setSearch] = useState('');
  const [day, setDay] = useState('all');
  // Where orders leave from: 'all', 'main' (the main address) or a pickup place id as a string. This visit only.
  const [from, setFrom] = useState('all');
  const [driverFilter, setDriverFilter] = useState('all');
  const [mapStyle, setMapStyleState] = useState(() => knownStyle(readStore('lv_map_style', DEFAULT_STYLE)));
  const setMapStyle = useCallback((s) => { setMapStyleState(s); writeStore('lv_map_style', s); }, []);
  const [showRoutes, setShowRoutes] = useState(true);
  const [selectedDriverId, setSelectedDriverId] = useState(null);
  const [focusedOrderId, setFocusedOrderId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [lasso, setLasso] = useState(false);
  const [flyTo, setFlyTo] = useState(null);
  const flyKey = useRef(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const rootRef = useRef(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const showToast = useCallback((text, tone = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ text, tone: tone === 'error' ? 'error' : tone === 'success' || tone === 'ok' ? 'ok' : 'info' });
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const fly = useCallback((lat, lng, zoom = 15) => {
    flyKey.current += 1;
    setFlyTo({ lat, lng, zoom, key: flyKey.current });
  }, []);

  /* ── Data ───────────────────────────────────────────────────────── */
  // The city filter (Nov 16 2026): ?city= in the link, sent with the board (useMapOrders), so the counts follow it
  const city = searchParams.get('city') || '';
  const setCity = useCallback((v) => {
    setSearchParams(prev => { const n = new URLSearchParams(prev); if (v) n.set('city', v); else n.delete('city'); return n; }, { replace: true });
  }, [setSearchParams]);
  const orders = useMapOrders(true, city);
  const live = useLiveDrivers(tenant?.id, { onOrdersChanged: orders.refresh });
  const { status: setupStatus, refresh: refreshSetup } = useSetupStatus(canAssign);
  // The main address and the pickup places (admins and dispatchers): null while loading
  const pickup = usePickupPlaces(canAssign);
  const pickupPlaces = useMemo(() => pickup?.places || [], [pickup]);
  const mainPlace = pickup?.main || null;
  const placesReady = !canAssign || pickup != null || (tenant?.id ?? user?.tenant_id) == null;

  // Company settings (admins): business type, whether the first-run popup was seen, company details
  const [settings, setSettings] = useState(null);
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    api.get('/settings').then(res => { if (alive && res?.success && res.data) setSettings(res.data); }).catch(() => {});
    return () => { alive = false; };
  }, [isAdmin]);
  const businessType = ['logistics', 'merchant'].includes(settings?.settings?.business_type) ? settings.settings.business_type : null;
  // Home's setup strip reads it too (cachedBusinessType)
  useEffect(() => { if (businessType) writeStore(`traseallo.businessType:${tenantKey}`, businessType); }, [businessType, tenantKey]);

  const start = useMemo(
    () => startView(tenant?.country, tenant?.company_lat, tenant?.company_lng),
    // The first view only: later company moves fly the map instead
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenant?.id],
  );
  const center = start.center;
  // Sample orders sit around the company's saved location (it can be set in the first-run popup), else the start
  const sampleCenter = useMemo(() => (validGPS(settings?.company_lat, settings?.company_lng)
    ? [Number(settings.company_lat), Number(settings.company_lng)] : center),
  [settings?.company_lat, settings?.company_lng, center]);

  /* ── Drivers ────────────────────────────────────────────────────── */
  const allDrivers = useMemo(() => Object.values(live.byId).map(d => {
    const dest = driverDestination(d);
    return { ...d, _av: classifyDriver(d, t), _dest: dest, _km: driverDistanceKm(d, dest) };
  }), [live.byId, t]);

  const driverCounts = useMemo(() => {
    const c = { available: 0, busy: 0, on_break: 0, offline: 0 };
    allDrivers.forEach(d => { if (c[d.status] !== undefined) c[d.status] += 1; });
    c.offline = Math.max(c.offline, live.offlineCount);
    c.all = c.available + c.busy + c.on_break + c.offline;
    return c;
  }, [allDrivers, live.offlineCount]);
  const onDuty = driverCounts.available + driverCounts.busy + driverCounts.on_break;

  const q = search.trim().toLowerCase();
  const shownDrivers = useMemo(() => allDrivers
    .filter(d => driverFilter === 'all' || d.status === driverFilter)
    .filter(d => matches(q, d.full_name, d.phone, d.current_order, d.zone_name))
    .sort((a, b) => (a.status === 'offline') - (b.status === 'offline') || String(a.full_name || '').localeCompare(String(b.full_name || ''))),
  [allDrivers, driverFilter, q]);

  // Routes follow the drivers on screen (filters used to hide a driver but leave its line)
  const routeItems = useMemo(() => shownDrivers
    .filter(d => d._dest && validGPS(d.last_lat, d.last_lng))
    .map(d => ({
      driverId: d.id,
      from: [num(d.last_lat), num(d.last_lng)],
      to: [d._dest.lat, d._dest.lng],
      stopsKey: `${d.current_order}:${d.completed_stops ?? ''}:${d.total_stops ?? ''}`,
    })), [shownDrivers]);
  const { routes: routeById, setOptimized } = useDriverRoutes(routeItems, showRoutes || panel === 'routes');
  const routes = useMemo(() => routeItems
    .filter(it => routeById[it.driverId])
    .map(it => ({ driverId: it.driverId, color: routeColor(it.driverId), ...routeById[it.driverId] })),
  [routeItems, routeById]);
  const routeFor = useCallback((id) => routes.find(r => String(r.driverId) === String(id)), [routes]);
  // The stops each driver still has (Nov 22 2026): one per order on the way with a map pin, the stops left on a multi stop
  // order. Routes offers Optimize Route from 2 stops, as the backend optimizes every order the driver carries.
  const stopsByDriver = useMemo(() => {
    const m = {};
    (orders.moving || []).forEach(o => {
      if (o.driver_id == null) return;
      const n = Number(o.is_multi_stop) === 1
        ? Math.max(0, (Number(o.total_stops) || 0) - (Number(o.completed_stops) || 0))
        : (validGPS(o.recipient_lat, o.recipient_lng) ? 1 : 0);
      m[o.driver_id] = (m[o.driver_id] || 0) + n;
    });
    return m;
  }, [orders.moving]);
  const routeRows = useMemo(() => shownDrivers
    .filter(d => d._dest)
    .map(d => ({ driver: d, dest: d._dest, route: routeFor(d.id), stops: stopsByDriver[d.id] || 0 }))
    .sort((a, b) => (a.route?.duration ?? a.driver._km ?? 1e9) - (b.route?.duration ?? b.driver._km ?? 1e9)),
  [shownDrivers, routeFor, stopsByDriver]);

  // The picker and the bulk bar get every driver with their live position (so availability reads the same)
  const pickerDrivers = useMemo(() => orders.drivers.map(d => {
    const l = live.byId[d.id];
    return l ? { ...d, status: l.status || d.status, last_lat: l.last_lat, last_lng: l.last_lng, last_ping: l.last_ping } : d;
  }), [orders.drivers, live.byId]);

  /* ── Orders ─────────────────────────────────────────────────────── */
  // A company with no orders at all sees sample orders until its first real one
  const sampleMode = !!setupStatus && setupStatus.orders === 0 && orders.loaded
    && !orders.waiting.length && !orders.moving.length && !orders.done.length;

  // The From filter is offered once the company has a pickup place (never on sample orders)
  const fromOn = !sampleMode && pickupPlaces.length > 0;
  const fromNow = fromOn ? from : 'all';
  // The chosen place left the list (switched off, no longer a pickup place): back to every place
  useEffect(() => {
    if (from === 'all' || !pickup) return;
    if (!pickupPlaces.length || (from !== 'main' && !pickupPlaces.some(p => String(p.id) === from))) setFrom('all');
  }, [from, pickup, pickupPlaces]);

  const decorate = useCallback((o) => ({ ...o, _point: orderPoint(o), _cash: orderCash(o) }), []);
  const byFrom = useCallback((o) => fromNow === 'all' || orderFrom(o, mainPlace) === fromNow, [fromNow, mainPlace]);
  const byDayAndSearch = useCallback((o) => (day === 'all' || isOrderToday(o)) && byFrom(o)
    && matches(q, o.order_number, o.recipient_name, o.recipient_phone, o.recipient_address, o.client_name, o.sender_name, o.zone_name, o.driver_name),
  [day, q, byFrom]);
  const waiting = useMemo(() => orders.waiting.filter(byDayAndSearch).map((o, i) => ({ ...decorate(o), _num: i + 1 })), [orders.waiting, byDayAndSearch, decorate]);
  const moving = useMemo(() => orders.moving.filter(byDayAndSearch).map(decorate), [orders.moving, byDayAndSearch, decorate]);
  // Done is already today's list: only the search and the From filter apply
  const done = useMemo(() => orders.done
    .filter(o => byFrom(o) && matches(q, o.order_number, o.recipient_name, o.recipient_phone, o.client_name, o.driver_name))
    .map(decorate), [orders.done, q, byFrom, decorate]);
  const orderCounts = { waiting: waiting.length, moving: moving.length, done: done.length };
  const totalOf = { waiting: orders.waiting.length, moving: orders.moving.length, done: orders.done.length };
  const filteredOut = Math.max(0, (totalOf[ordersTab] || 0) - (orderCounts[ordersTab] || 0));
  const clearFilters = useCallback(() => { setDay('all'); setSearch(''); setFrom('all'); }, []);
  const autoAllCount = useMemo(() => orders.waiting.filter(autoAssignable).length, [orders.waiting]);

  // Selection only keeps orders that are still waiting
  useEffect(() => {
    setSelectedIds(prev => {
      if (!prev.size) return prev;
      const ids = new Set(orders.waiting.map(o => o.id));
      const next = new Set([...prev].filter(id => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [orders.waiting]);

  const samples = useMemo(() => (sampleMode ? buildSampleOrders(sampleCenter) : []), [sampleMode, sampleCenter]);
  const samplePath = useMemo(() => (sampleMode ? sampleRoute(sampleCenter, samples) : null), [sampleMode, sampleCenter, samples]);

  const tabOrders = sampleMode ? samples : ordersTab === 'moving' ? moving : ordersTab === 'done' ? done : waiting;

  /* ── Map pins ───────────────────────────────────────────────────── */
  const pins = useMemo(() => {
    if (sampleMode) {
      return samples.map(s => ({
        id: s.id, kind: 'sample', number: s._sampleNumber, lat: s.point[0], lng: s.point[1],
        label: t('liveMap.room.sample_label', { n: s._sampleNumber, defaultValue: 'Sample order {{n}}' }),
        sub: t('liveMap.room.sample_sub', 'Not a real order'),
        selected: false, focused: focusedOrderId === s.id,
      }));
    }
    const kind = panel === 'orders' && ordersTab !== 'waiting' ? ordersTab : 'waiting';
    const list = kind === 'moving' ? moving : kind === 'done' ? done : waiting;
    return list.filter(o => o._point).map(o => ({
      id: o.id, kind, number: kind === 'waiting' ? o._num : null, lat: o._point[0], lng: o._point[1],
      label: o.order_number || `#${o.id}`,
      sub: [o.recipient_name, o.zone_name || o.recipient_area].filter(Boolean).join(' · '),
      selected: selectedIds.has(o.id), focused: focusedOrderId === o.id,
    }));
  }, [sampleMode, samples, panel, ordersTab, waiting, moving, done, selectedIds, focusedOrderId, t]);

  // Where orders leave from: the main address (when it has a pin) and every pickup place, also on sample orders
  const mapPlaces = useMemo(() => {
    const list = [];
    if (mainPlace && validGPS(mainPlace.lat, mainPlace.lng)) {
      list.push({ id: 'main', main: true, name: mainPlace.name || '', address: mainPlace.address || '', lat: num(mainPlace.lat), lng: num(mainPlace.lng) });
    }
    pickupPlaces.forEach((p) => {
      if (!validGPS(p.lat, p.lng)) return;
      list.push({ id: p.id, main: false, name: p.name || '', address: p.full_address || p.address || '', lat: num(p.lat), lng: num(p.lng) });
    });
    return list;
  }, [mainPlace, pickupPlaces]);

  // Empty until drivers, orders and places have all loaded, so the first fit frames them together
  const allLoaded = live.loaded && orders.loaded && placesReady;
  const fitPoints = useMemo(() => (allLoaded ? [
    ...shownDrivers.filter(d => validGPS(d.last_lat, d.last_lng)).map(d => [num(d.last_lat), num(d.last_lng)]),
    ...pins.map(p => [p.lat, p.lng]),
    ...mapPlaces.map(p => [p.lat, p.lng]),
  ] : []), [allLoaded, shownDrivers, pins, mapPlaces]);

  // The From choices: every place, the main address, then each pickup place by name
  const fromOptions = useMemo(() => (fromOn ? [
    { value: 'all', label: t('liveMap.room.top.from_all', 'All places') },
    { value: 'main', label: t('liveMap.room.main_address', 'Main address') },
    ...pickupPlaces.map(p => ({ value: String(p.id), label: p.name || `#${p.id}` })),
  ] : []), [fromOn, pickupPlaces, t]);

  /* ── Selection and focus ────────────────────────────────────────── */
  const toggleSelect = useCallback((id) => setSelectedIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  const selectAll = useCallback((ids) => setSelectedIds(new Set(ids)), []);

  const focusOrder = useCallback((o) => {
    setFocusedOrderId(o.id);
    const point = o._sample ? o.point : o._point;
    if (point) fly(point[0], point[1], 15);
  }, [fly]);

  const onPinClick = useCallback((pin, event) => {
    const panelWasOpen = panel === 'orders';
    setPanel('orders');
    // The panel opens over the map: keep the chosen pin in view (same zoom)
    if (!panelWasOpen) fly(pin.lat, pin.lng, null);
    if (pin.kind === 'sample') { setFocusedOrderId(pin.id); return; }
    if (pin.kind === 'waiting' && canAssign && (event?.shiftKey || event?.metaKey || event?.ctrlKey)) {
      setOrdersTab('waiting');
      toggleSelect(pin.id);
      return;
    }
    setOrdersTab(pin.kind === 'waiting' ? 'waiting' : pin.kind);
    setFocusedOrderId(pin.id);
  }, [panel, canAssign, setPanel, toggleSelect, fly]);

  const selectDriver = useCallback((id) => {
    setSelectedDriverId(prev => (prev === id ? null : id));
    if (id == null) return;
    const d = live.byId[id];
    if (d && validGPS(d.last_lat, d.last_lng)) fly(num(d.last_lat), num(d.last_lng), 15);
  }, [live.byId, fly]);
  // A place pin shows only the orders that leave from it (a second click shows every place again)
  const onPlaceClick = useCallback((place) => {
    if (fromOn) {
      const value = String(place.id);
      setFrom(prev => (prev === value ? 'all' : value));
    }
    fly(place.lat, place.lng, null);
  }, [fromOn, fly]);

  const onMapDriver = useCallback((id) => {
    if (panel !== 'drivers' && panel !== 'routes') setPanel('drivers');
    selectDriver(id);
  }, [panel, setPanel, selectDriver]);

  const onLasso = useCallback((polygon) => {
    setLasso(false);
    if (sampleMode) { showToast(t('liveMap.room.sample_no_select', 'Sample orders cannot be selected. Create a real order first.')); return; }
    const inside = waiting.filter(o => o._point && pointInPolygon(o._point, polygon)).map(o => o.id);
    if (!inside.length) { showToast(t('liveMap.room.lasso_none', 'No waiting orders inside that shape.')); return; }
    setSelectedIds(prev => new Set([...prev, ...inside]));
    setPanel('orders');
    setOrdersTab('waiting');
    showToast(t('liveMap.room.lasso_selected', { count: inside.length, defaultValue: '{{count}} orders selected' }), 'ok');
  }, [sampleMode, waiting, setPanel, showToast, t]);

  /* ── Assign one order ───────────────────────────────────────────── */
  const [picker, setPicker] = useState(null); // { order, day, busy, error }
  const openAssign = useCallback((o) => {
    const planned = o.delivery_date ? String(o.delivery_date).slice(0, 10) : '';
    const today = companyDay(0);
    setPicker({ order: o, day: planned > today ? planned : today, busy: false, error: '' });
  }, []);
  // The order was assigned elsewhere (another dispatcher, the auto assign job) while the picker was open
  useEffect(() => {
    if (!picker?.order || !orders.loaded) return;
    if (!orders.waiting.some(o => String(o.id) === String(picker.order.id))) {
      setPicker(null);
      showToast(t('liveMap.room.picker_gone', { order: picker.order.order_number || '', defaultValue: '{{order}} was just assigned by someone else.' }));
    }
  }, [orders.waiting, orders.loaded, picker, showToast, t]);
  const pickDriver = useCallback(async (driverId) => {
    if (!picker?.order || driverId == null) return;
    const order = picker.order;
    const failText = t('liveMap.room.assign_failed', 'Could not assign this order. Try again.');
    // Only the picker that asked gets the answer (it may have been closed or reopened meanwhile)
    const fail = (message) => setPicker(p => (p && String(p.order?.id) === String(order.id) ? { ...p, busy: false, error: message } : p));
    setPicker(p => ({ ...p, busy: true, error: '' }));
    try {
      const res = await api.post('/dispatch/assign', { order_id: order.id, driver_id: driverId, delivery_date: picker.day });
      if (res?.success) {
        const name = pickerDrivers.find(d => String(d.id) === String(driverId))?.full_name || '';
        setPicker(p => (p && String(p.order?.id) === String(order.id) ? null : p));
        showToast(t('liveMap.room.assigned', { order: order.order_number || '', driver: name, defaultValue: '{{order}} assigned to {{driver}}' }), 'ok');
        orders.refresh(); live.refresh();
      } else {
        fail(res?.message || failText);
      }
    } catch {
      fail(failText);
    }
  }, [picker, pickerDrivers, orders, live, showToast, t]);

  /* ── Auto assign ────────────────────────────────────────────────── */
  const [autoId, setAutoId] = useState(null);
  const autoAssign = useCallback(async (o) => {
    setAutoId(o.id);
    try {
      const res = await api.post('/dispatch/auto-assign', { order_id: o.id });
      if (res?.success) {
        showToast(t('liveMap.room.auto_one_ok', { order: o.order_number || '', driver: res.data?.driver_name || '', defaultValue: '{{order}} assigned to {{driver}}' }), 'ok');
        orders.refresh(); live.refresh();
      } else {
        showToast(res?.message || t('liveMap.room.auto_failed', 'No driver could take this order right now.'), 'error');
      }
    } catch {
      showToast(t('liveMap.room.auto_failed', 'No driver could take this order right now.'), 'error');
    } finally { setAutoId(null); }
  }, [orders, live, showToast, t]);

  const [autoAllBusy, setAutoAllBusy] = useState(false);
  const autoAssignAll = useCallback(async () => {
    if (!autoAllCount) return;
    const ok = await confirm({
      title: t('liveMap.room.auto_all_title', 'Auto assign waiting orders?'),
      message: t('liveMap.room.auto_all_message', { count: autoAllCount, defaultValue: 'Traseallo will give {{count}} waiting orders to the nearest available drivers, using your auto assign rules.' }),
      confirmLabel: t('liveMap.room.auto_all_confirm', 'Auto assign'),
    });
    if (!ok) return;
    setAutoAllBusy(true);
    try {
      const res = await api.post('/dispatch/auto-assign-all');
      if (res?.success) {
        const assigned = Number(res.assigned) || 0;
        const skipped = Number(res.skipped_count) || 0;
        showToast(skipped
          ? t('liveMap.room.auto_all_partial', { count: assigned, skipped, defaultValue: '{{count}} assigned, {{skipped}} still waiting' })
          : t('liveMap.room.auto_all_ok', { count: assigned, defaultValue: '{{count}} orders assigned' }), assigned ? 'ok' : 'info');
        orders.refresh(); live.refresh();
      } else {
        showToast(res?.message || t('liveMap.room.auto_failed_all', 'No driver is available right now.'), 'error');
      }
    } catch {
      showToast(t('liveMap.room.auto_failed_all', 'No driver is available right now.'), 'error');
    } finally { setAutoAllBusy(false); }
  }, [autoAllCount, confirm, orders, live, showToast, t]);

  /* ── Optimize a driver's stops ──────────────────────────────────── */
  const [optimizingId, setOptimizingId] = useState(null);
  const [optimizeResult, setOptimizeResult] = useState(null);
  const optimize = useCallback(async (driverId) => {
    setOptimizingId(driverId); setOptimizeResult(null);
    try {
      const res = await api.post(`/routing/optimize-driver/${driverId}`);
      if (res?.success && res.optimized) {
        const d = live.byId[driverId];
        setOptimized(driverId, `${d?.current_order}:${d?.completed_stops ?? ''}:${d?.total_stops ?? ''}`, res.data);
        setOptimizeResult({ driverId, ok: true, message: res.data?.total_distance_km != null
          ? t('liveMap.room.optimized', { count: res.data.stops_count, distance: Number(res.data.total_distance_km).toFixed(1), duration: Math.ceil(res.data.total_duration_min || 0), defaultValue: 'Route optimized: {{count}} stops, {{distance}} km, about {{duration}} min' })
          : t('liveMap.room.optimized_short', { count: res.data?.stops_count, defaultValue: 'Route optimized: {{count}} stops' }) });
        live.refresh();
      } else {
        setOptimizeResult({ driverId, ok: false, message: res?.message || t('liveMap.route_not_enough_stops') });
      }
    } catch {
      setOptimizeResult({ driverId, ok: false, message: t('liveMap.route_optimize_failed') });
    } finally { setOptimizingId(null); }
  }, [live, setOptimized, t]);

  /* ── New order ──────────────────────────────────────────────────── */
  const newOrder = useCallback(() => navigate('/orders?new=1&back=map'), [navigate]);

  // Back from the order form: ?created=<order number>
  useEffect(() => {
    const created = searchParams.get('created');
    if (created === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete('created');
    setSearchParams(next, { replace: true });
    setPanel('orders'); setOrdersTab('waiting');
    showToast(created
      ? t('liveMap.room.created', { order: created, defaultValue: 'Order {{order}} created. It is waiting for a driver.' })
      : t('liveMap.room.created_plain', 'Order created. It is waiting for a driver.'), 'ok');
    orders.refresh(); refreshSetup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /* ── Full screen ────────────────────────────────────────────────── */
  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else rootRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  /* ── Setup card ─────────────────────────────────────────────────── */
  // Hide folds the card into its small pill and remembers that in this browser; opening the pill clears it
  const setupKey = `lv_setup_hidden:${tenantKey}`;
  const [setupCollapsed, setSetupCollapsedState] = useState(() => readStore(setupKey, '') === '1');
  const setSetupCollapsed = (v) => { setSetupCollapsedState(v); if (!v) writeStore(setupKey, null); };
  const setupSteps = setupStepsFor(businessType);
  const setupDone = !!setupStatus && setupSteps.every(s => (setupStatus[s.countKey] || 0) > 0);
  const showSetup = isAdmin && !!setupStatus && !setupDone;
  const hideSetup = () => { setSetupCollapsedState(true); writeStore(setupKey, '1'); };

  /* ── First-run popup and tour ───────────────────────────────────── */
  const welcome = searchParams.get('welcome') === '1';
  const [firstRun, setFirstRun] = useState({ open: false, step: 1, mode: 'full' });
  const [frSaving, setFrSaving] = useState(false);
  const [frError, setFrError] = useState('');
  const [tourOpen, setTourOpen] = useState(false);
  const autoOpened = useRef(false);

  useEffect(() => {
    if (autoOpened.current || !isAdmin || !settings || !setupStatus) return;
    autoOpened.current = true;
    const seen = !!settings.settings?.onboarding_seen;
    if (!seen && (welcome || setupStatus.orders === 0)) setFirstRun({ open: true, step: 1, mode: 'full' });
  }, [isAdmin, settings, setupStatus, welcome]);

  const dropWelcome = useCallback(() => {
    if (searchParams.get('welcome') === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete('welcome');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const markSeen = useCallback(() => {
    setSettings(s => (s ? { ...s, settings: { ...(s.settings || {}), onboarding_seen: true } } : s));
    api.put('/settings', { settings: { onboarding_seen: true } }).catch(() => {});
    window.dispatchEvent(new Event('tr:first-run-done')); // the Traseallo AI panel opens next (AI-6a, D216)
  }, []);

  const closeFirstRun = useCallback(() => {
    if (firstRun.mode === 'full') markSeen();
    setFirstRun(f => ({ ...f, open: false }));
    setFrError('');
    dropWelcome();
  }, [firstRun.mode, markSeen, dropWelcome]);

  const chooseType = useCallback(async (type) => {
    setFrError('');
    if (type) {
      setFrSaving(true);
      try {
        const res = await api.put('/settings', { settings: { business_type: type } });
        if (!res?.success) { setFrError(res?.message || t('firstRun.save_failed', 'Could not save. Try again.')); return; }
        setSettings(s => ({ ...(s || {}), settings: { ...(s?.settings || {}), business_type: type } }));
      } catch {
        setFrError(t('firstRun.save_failed', 'Could not save. Try again.'));
        return;
      } finally { setFrSaving(false); }
    }
    if (firstRun.mode === 'type') { setFirstRun(f => ({ ...f, open: false })); return; }
    setFirstRun(f => ({ ...f, step: 2 }));
  }, [firstRun.mode, t]);

  // Names of the places this page created (lower case): a retry never sends them again, even before the
  // places list has reloaded
  const createdPlaces = useRef(new Set());
  const saveDetails = useCallback(async (d) => {
    setFrError('');
    const patch = {};
    if (d.phone) patch.phone = d.phone;
    if (validGPS(d.company_lat, d.company_lng)) {
      patch.company_lat = Number(d.company_lat);
      patch.company_lng = Number(d.company_lng);
      if (d.address) patch.address = d.address;
      if (d.city) patch.city = d.city;
    }
    // Extra warehouses from the popup, less the ones already saved (a retry after a partial save sends the rest)
    const saved = new Set([...pickupPlaces.map(p => nameKey(p.name)), ...createdPlaces.current]);
    const newPlaces = (Array.isArray(d.places) ? d.places : [])
      .filter(p => p && nameKey(p.name) && !saved.has(nameKey(p.name)));
    if (!Object.keys(patch).length && !newPlaces.length) { setFirstRun(f => ({ ...f, step: 3 })); return; }
    const failText = t('firstRun.save_failed', 'Could not save. Try again.');
    setFrSaving(true);
    try {
      if (Object.keys(patch).length) {
        let res;
        try { res = await api.put('/settings', { tenant: patch }); } catch { res = null; }
        if (!res?.success) { setFrError(res?.message || failText); return; }
        setSettings(s => ({ ...(s || {}), ...patch }));
        if (patch.company_lat != null) {
          setTenant?.(prev => (prev ? { ...prev, company_lat: patch.company_lat, company_lng: patch.company_lng } : prev));
          fly(patch.company_lat, patch.company_lng, 13);
        }
        refreshSetup();
      }

      // One at a time, so the first failure stops the rest and says which place it was
      let created = 0;
      let failed = '';
      let failedName = '';
      let leftOut = false; // places after the failed one were not tried
      for (const [i, p] of newPlaces.entries()) {
        const name = String(p.name).trim();
        let res;
        try {
          res = await api.post('/warehouses', {
            name, address: p.address || '', area: p.area || '', city: p.city || '',
            lat: p.lat, lng: p.lng, is_pickup: true, is_hub: false,
          });
        } catch { res = null; }
        if (!res?.success) {
          const message = res?.code
            ? t(`warehouses.err.${res.code}`, res.message || failText)
            : (res?.message || failText);
          failed = t('liveMap.room.place_failed', { name, message, defaultValue: '{{name}}: {{message}}' });
          failedName = name;
          leftOut = i < newPlaces.length - 1;
          break;
        }
        created += 1;
        createdPlaces.current.add(nameKey(name));
      }
      // One reload after every save (company details changed, places were added, or a place failed: its answer
      // may have been lost after the server saved it). Waited for, so the popup drops the saved cards before
      // anyone retries.
      const anyMain = Object.keys(patch).length > 0;
      const placesReload = created || anyMain || failed ? reloadPickupPlaces() : null;
      const reloads = placesReload ? [placesReload] : [];
      if (created || failed) reloads.push(reloadWarehouses());
      const fresh = reloads.length ? await Promise.all(reloads).then(r => r[0]).catch(() => null) : null;
      if (failed && (fresh?.places || []).some(p => nameKey(p.name) === nameKey(failedName))) {
        createdPlaces.current.add(nameKey(failedName)); // it was saved after all
        if (!leftOut) failed = '';
      }
      if (failed) { setFrError(failed); return; }
      setFirstRun(f => ({ ...f, step: 3 }));
    } catch {
      setFrError(failText);
    } finally { setFrSaving(false); }
  }, [pickupPlaces, fly, refreshSetup, setTenant, t]);

  const firstOrder = useCallback(() => { markSeen(); dropWelcome(); newOrder(); }, [markSeen, dropWelcome, newOrder]);
  const startTour = useCallback(() => {
    markSeen(); dropWelcome();
    setFirstRun(f => ({ ...f, open: false }));
    setPanel('orders');
    setTimeout(() => setTourOpen(true), 250); // let the panel render before the spotlight measures it
  }, [markSeen, dropWelcome, setPanel]);

  const frDetails = useMemo(() => ({
    phone: settings?.phone || '', address: settings?.address || '', city: settings?.city || '',
    company_lat: settings?.company_lat ?? tenant?.company_lat ?? null, company_lng: settings?.company_lng ?? tenant?.company_lng ?? null,
    country: settings?.country || tenant?.country || '',
  }), [settings, tenant]);

  /* ── Render ─────────────────────────────────────────────────────── */
  const sideOpen = !!panel;
  const geofence = live.geofenceAlert;

  return (
    <div className="lv" ref={rootRef} dir={isRTL ? 'rtl' : 'ltr'}>
      <MapTopBar
        panel={panel} onPanel={setPanel}
        counts={{ waiting: sampleMode ? 0 : orders.waiting.length, onDuty }}
        search={search} onSearch={setSearch}
        day={day} onDay={setDay}
        from={fromNow} onFrom={setFrom} fromOptions={fromOptions}
        city={city} onCity={canAssign ? setCity : undefined}
        lassoOn={lasso} onLasso={() => { if (!lasso && panel === 'orders') setOrdersTab('waiting'); setLasso(v => !v); }}
        onNewOrder={newOrder} canCreate={canAssign} canAssign={canAssign}
        live={live.fetchFailed ? { connected: live.connected, lastUpdate: live.lastUpdate, failed: true } : null}
      />

      <div className={`lv-stage${showSetup && !setupCollapsed ? ' has-setup' : ''}${sideOpen ? ' has-side' : ''}`}>
        <MapCanvas
          center={center} zoom={start.zoom}
          mapStyle={mapStyle} onMapStyle={setMapStyle}
          drivers={shownDrivers}
          selectedDriverId={selectedDriverId} onSelectDriver={onMapDriver}
          pins={pins} onPinClick={onPinClick}
          places={mapPlaces} onPlaceClick={onPlaceClick} activePlaceId={fromNow === 'all' ? null : fromNow}
          routes={routes} showRoutes={showRoutes}
          sampleRoute={samplePath}
          flyTo={flyTo}
          fitPoints={fitPoints}
          lasso={lasso} onLasso={onLasso} onLassoCancel={() => setLasso(false)}
          isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
          controlsTop={16}
        />

        {sideOpen && (
          <div className="lv-side" data-tour="orders-panel">
            {panel === 'orders' && (
              <OrdersPanel
                tab={sampleMode ? 'waiting' : ordersTab} onTab={setOrdersTab} counts={orderCounts}
                orders={tabOrders} sample={sampleMode}
                currency={tenant?.currency || 'AED'}
                selectedIds={selectedIds} onToggleSelect={toggleSelect} onSelectAll={selectAll}
                focusedId={focusedOrderId} onFocusOrder={focusOrder}
                onAssign={openAssign} onAutoAssign={autoAssign} autoAssigningId={autoId}
                autoAllCount={autoAllCount} onAutoAssignAll={autoAssignAll} autoAllBusy={autoAllBusy}
                onNewOrder={newOrder}
                loading={!orders.loaded} error={orders.error ? t('liveMap.room.load_failed', 'Could not load orders.') : ''} onRetry={orders.refresh}
                onClose={() => setPanel(null)}
                canAssign={canAssign}
                filteredOut={filteredOut} onClearFilters={clearFilters}
              />
            )}
            {panel === 'drivers' && (
              <DriversPanel
                drivers={shownDrivers} counts={driverCounts}
                statusFilter={driverFilter} onStatusFilter={setDriverFilter}
                selectedId={selectedDriverId} onSelect={selectDriver}
                routeFor={routeFor}
                onOptimize={optimize} optimizingId={optimizingId} optimizeResult={optimizeResult}
                canManage={isAdmin}
                loading={!live.loaded} onClose={() => setPanel(null)}
                error={live.fetchFailed && !Object.keys(live.byId).length} onRetry={live.refresh}
              />
            )}
            {panel === 'routes' && (
              <RoutesPanel
                rows={routeRows} showRoutes={showRoutes} onShowRoutes={setShowRoutes}
                selectedId={selectedDriverId} onSelect={selectDriver}
                onOptimize={optimize} optimizingId={optimizingId} optimizeResult={optimizeResult}
                onClose={() => setPanel(null)}
              />
            )}
          </div>
        )}

        {showSetup && (
          <SetupPanel
            status={setupStatus} businessType={businessType}
            onChangeBusinessType={() => setFirstRun({ open: true, step: 1, mode: 'type' })}
            collapsed={setupCollapsed} onCollapse={setSetupCollapsed} onHide={hideSetup}
          />
        )}

        {geofence && (
          <div className="lv-toast lv-toast--arrival" role="status">
            {geofence.type === 'pickup'
              ? t('liveMap.room.arrived_pickup', { order: geofence.orderNumber || '', defaultValue: 'Driver arrived at the pickup for {{order}}' })
              : geofence.type === 'stop'
                ? t('liveMap.room.arrived_stop', { order: geofence.orderNumber || '', stop: geofence.stopNumber ?? '', defaultValue: 'Driver arrived at stop {{stop}} for {{order}}' })
                : t('liveMap.room.arrived_delivery', { order: geofence.orderNumber || '', defaultValue: 'Driver arrived at the drop off for {{order}}' })}
          </div>
        )}
        {toast && (
          <div className={`lv-toast lv-toast--${toast.tone}${geofence ? ' is-second' : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>{toast.text}</div>
        )}

        {sampleMode && (
          <div className="lv-sample-pill" role="note">
            <span className="lv-dot" aria-hidden="true" />
            {t('liveMap.room.sample_pill', 'Sample orders. They disappear when you create your first one.')}
          </div>
        )}

        {canAssign && selectedIds.size > 0 && (
          <div className="lv-bulk">
            <BulkOrderBar
              selectedIds={selectedIds} setSelectedIds={setSelectedIds}
              orders={orders.waiting} drivers={pickerDrivers}
              onChanged={() => { orders.refresh(); live.refresh(); }}
              showToast={showToast} isAdmin={isAdmin}
            />
          </div>
        )}
      </div>

      <DriverPickerModal
        open={!!picker} onClose={() => setPicker(null)}
        drivers={pickerDrivers} count={1}
        day={picker?.day} onDayChange={(v) => setPicker(p => (p ? { ...p, day: v } : p))}
        onPick={pickDriver} busy={!!picker?.busy} error={picker?.error || ''}
        order={picker?.order || null} zoneRule={orders.zoneRule}
      />

      {isAdmin && (
        <FirstRunDialog
          open={firstRun.open} step={firstRun.mode === 'type' ? 1 : firstRun.step}
          onStep={(s) => setFirstRun(f => ({ ...f, step: s }))}
          businessType={businessType}
          details={frDetails}
          places={pickup ? pickupPlaces : null}
          saving={frSaving} error={frError}
          onChooseType={chooseType}
          onSaveDetails={saveDetails}
          onCreateOrder={firstOrder}
          onStartTour={startTour}
          onClose={closeFirstRun}
        />
      )}
      <MapTour open={tourOpen} onClose={() => setTourOpen(false)} />
      {confirmDialog}
    </div>
  );
}
