/**
 * Dispatch v2, the Map view's body (docs/dispatch-v2-2026-11/SPEC.md, Figma RMbN 122:870):
 *   start   the order list (OrderList): search, Unassigned · In progress · Drivers, the cards
 *   middle  the Live map (DispatchMap on MapCanvas): drivers moving live over the socket (useLiveDrivers), the board's
 *           orders as pins built as pages/LiveMap.jsx and the Dashboard card build them (waiting coral numbered, on the
 *           way navy dots, late red), the main address and the warehouses with their counts, zones, routes
 *   end     the panel, only while something is open (the order, driver, merchant or warehouse panel, passed in as
 *           `dock`), else the setup checklist for a new company (`side`)
 * The body fills the window under the rows above it; long lists scroll inside their column. Phones: one column with
 * a List | Map switch, and the panel full screen.
 * The socket's order events refresh the board (onRefresh); Dispatch keeps its own 30 s refresh.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { classifyDriver } from '../../lib/driverAvailability';
import useLiveDrivers from '../livemap/useLiveDrivers';
import useDriverRoutes from '../livemap/useDriverRoutes';
import { validGPS, num, orderPoint, startView, driverDestination } from '../livemap/geo';
import { usePickupPlaces } from '../warehouses/pickupPlaces';
import api from '../../lib/api';
import { pointInPolygon, zoneShape } from './MapTools';
import OrderList from './OrderList';
import DispatchMap, { useMapLayers, useMapStyle } from './DispatchMap';
import { companyNowWallMs, lateMinutes } from './orderBits';

const ROUTE_COLORS = ['#244066', '#7c3aed', '#0ea5e9', '#d97706', '#16a34a', '#db2777', '#0891b2', '#65a30d'];
const routeColor = (id) => ROUTE_COLORS[Math.abs(Number(id) || 0) % ROUTE_COLORS.length];
const PAGE = 20;

/** Every point an order touches (its stops, packages and recipient), for the drawn area */
const orderPoints = (o) => {
  const pts = [];
  (o.stops || []).forEach(s => pts.push([parseFloat(s.lat), parseFloat(s.lng)]));
  (o.packages || []).forEach(p => pts.push([parseFloat(p.lat), parseFloat(p.lng)]));
  pts.push([parseFloat(o.recipient_lat), parseFloat(o.recipient_lng)]);
  return pts.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
};

export default function DispatchMapView({
  tenant, canAssign = true, canPlaces = false, cur = '',
  waiting = [], moving = [], done = [], failedToday = [], kpi = '',
  listTab, onListTab,
  drivers = [], warehouses = [], whId = '', onWarehousePin,
  selectedIds, setSelectedIds, onToggle, onToggleAll,
  openOrderId, onOpenOrder, onAssign, assigningId,
  driverId, onOpenDriver, onCloseDriver,
  search, onSearch, onSearchEnter,
  onAutoAssignAll, autoAllBusy, autoAllCount,
  onRefresh, onLive, boardLoaded,
  hubLine = null, dock = null, side = null,
  area, setArea,
}) {
  const { t } = useTranslation();

  /* ── Live data: drivers over the socket, the main address ── */
  const live = useLiveDrivers(tenant?.id, { onOrdersChanged: onRefresh });
  useEffect(() => { onLive?.(!!live.connected); }, [live.connected, onLive]);
  useEffect(() => () => onLive?.(false), [onLive]);
  const pickup = usePickupPlaces(canPlaces);
  const mainPlace = pickup?.main || null;
  const placesReady = !canPlaces || pickup != null;

  const start = useMemo(
    () => startView(tenant?.country, tenant?.company_lat, tenant?.company_lng),
    // The first view only (MapCanvas reads it once)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenant?.id],
  );

  /* ── View state ── */
  const [layers, setLayers] = useMapLayers();
  const [mapStyle, setMapStyle] = useMapStyle();
  const [tool, setTool] = useState(null); // null | 'select' | 'draw'
  const [hoverId, setHoverId] = useState(null);
  const [driverSearch, setDriverSearch] = useState('');
  const [limit, setLimit] = useState({ unassigned: PAGE, active: PAGE });
  const [pane, setPane] = useState('list'); // phones: which column shows
  const [flyTo, setFlyTo] = useState(null);
  const flyKey = useRef(0);
  const fly = useCallback((lat, lng, zoom = 14) => {
    if (!validGPS(lat, lng)) return;
    flyKey.current += 1;
    const key = flyKey.current;
    // After the panel has opened, so the map has its new size
    setTimeout(() => setFlyTo({ lat: num(lat), lng: num(lng), zoom, key }), 90);
  }, []);

  /* ── Drivers on the map: the live positions, classified as everywhere else ── */
  const liveDrivers = useMemo(() => Object.values(live.byId).map(d => ({ ...d, _av: classifyDriver(d, t) })), [live.byId, t]);

  /* ── Pins: as the Live map builds them; late ones red ── */
  const nowWall = Math.floor(companyNowWallMs() / 60000) * 60000;
  const pinNo = useMemo(() => new Map(waiting.map((o, i) => [o.id, i + 1])), [waiting]);
  const pins = useMemo(() => {
    const out = [];
    const add = (o, kind, number) => {
      const p = orderPoint(o);
      if (!p) return;
      out.push({
        id: o.id, kind, number, lat: p[0], lng: p[1],
        label: o.order_number || `#${o.id}`,
        sub: [o.recipient_name, o.zone_name || o.recipient_area].filter(Boolean).join(' · '),
        selected: kind !== 'done' && selectedIds.has(o.id),
        focused: hoverId === o.id || String(openOrderId) === String(o.id),
        late: kind !== 'done' && lateMinutes(o, nowWall) > 0,
      });
    };
    if (layers.done) done.forEach(o => add(o, 'done', null));
    if (layers.moving) moving.forEach(o => add(o, 'moving', null));
    if (layers.waiting) waiting.forEach((o, i) => add(o, 'waiting', i + 1));
    return out;
  }, [waiting, moving, done, layers.waiting, layers.moving, layers.done, selectedIds, hoverId, openOrderId, nowWall]);

  /* ── Places: the main address and every warehouse with what waits there now ── */
  const places = useMemo(() => {
    const list = [];
    if (mainPlace && validGPS(mainPlace.lat, mainPlace.lng)) {
      list.push({ id: 'main', main: true, name: mainPlace.name || '', address: mainPlace.address || '',
        lat: num(mainPlace.lat), lng: num(mainPlace.lng), tag: mainPlace.name || t('liveMap.room.main_address', 'Main address') });
    }
    warehouses.forEach(w => {
      if (!validGPS(w.lat, w.lng)) return;
      list.push({ id: `wh-${w.id}`, whId: w.id, main: false, name: w.name || '', address: '', lat: num(w.lat), lng: num(w.lng),
        tag: w.name || t('hub.warehouse', 'Warehouse'), count: Number(w.now_count) || 0 });
    });
    return list;
  }, [mainPlace, warehouses, t]);

  /* ── Zones with their prices (loaded once when shown) and a drawn area ── */
  const [zoneRows, setZoneRows] = useState(null);
  useEffect(() => {
    if (!layers.zones || zoneRows !== null) return undefined;
    let alive = true;
    api.get('/zones').then(r => { if (alive) setZoneRows(r?.success && Array.isArray(r.data) ? r.data : []); })
      .catch(() => { if (alive) setZoneRows([]); });
    return () => { alive = false; };
  }, [layers.zones, zoneRows]);
  const zones = useMemo(() => {
    const out = [];
    if (layers.zones && Array.isArray(zoneRows)) {
      zoneRows.filter(z => z.is_active !== 0 && z.is_active !== false).forEach(z => {
        const coords = zoneShape(z);
        if (!coords) return;
        const fee = Number(z.base_delivery_fee);
        out.push({ id: `z${z.id}`, coords, color: z.color || '#244066',
          label: fee > 0 ? `${z.name} · ${`${cur} ${fee.toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim()}` : z.name });
      });
    }
    if (area?.points?.length >= 3) out.push({ id: 'area', coords: area.points, color: '#244066', fillOpacity: 0.14, weight: 2 });
    return out;
  }, [layers.zones, zoneRows, area, cur]);

  /* ── Routes: each driver to where they are heading (when Routes is on) ── */
  const routeItems = useMemo(() => (layers.routes ? liveDrivers
    .filter(d => validGPS(d.last_lat, d.last_lng))
    .map(d => {
      const dest = driverDestination(d);
      return dest ? { driverId: d.id, from: [num(d.last_lat), num(d.last_lng)], to: [dest.lat, dest.lng],
        stopsKey: `${d.current_order}:${d.completed_stops ?? ''}:${d.total_stops ?? ''}` } : null;
    })
    .filter(Boolean) : []), [layers.routes, liveDrivers]);
  const { routes: routeById } = useDriverRoutes(routeItems, !!layers.routes);
  const routes = useMemo(() => routeItems
    .filter(it => routeById[it.driverId])
    .map(it => ({ driverId: it.driverId, color: routeColor(it.driverId), ...routeById[it.driverId] })), [routeItems, routeById]);

  /* ── The first fit: once drivers, orders and places have loaded ── */
  const ready = live.loaded && boardLoaded && placesReady;
  const fitPoints = useMemo(() => (ready ? [
    ...(layers.drivers ? liveDrivers.filter(d => validGPS(d.last_lat, d.last_lng)).map(d => [num(d.last_lat), num(d.last_lng)]) : []),
    ...pins.map(p => [p.lat, p.lng]),
    ...(layers.places ? places.map(p => [p.lat, p.lng]) : []),
  ] : []), [ready, liveDrivers, pins, places, layers.drivers, layers.places]);

  /* ── Opening things ── */
  const scrollCard = (id) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 120);
  const openOrder = useCallback((o, group, { flyTo: doFly = true } = {}) => {
    if (group && group !== 'failed' && kpi !== 'failed') onListTab(group);
    onOpenOrder(o);
    // Today's failed orders have no drop off point on the board: no flying for them
    if (doFly && group !== 'failed') { const p = orderPoint(o); if (p) fly(p[0], p[1]); }
  }, [kpi, onListTab, onOpenOrder, fly]);

  const onPinClick = useCallback((pin, ev) => {
    if (pin.kind === 'done') { const o = done.find(x => x.id === pin.id); if (o) onOpenOrder(o); return; }
    if (tool === 'select' || ev?.shiftKey || ev?.metaKey || ev?.ctrlKey) { onToggle(pin.id); return; }
    const group = pin.kind === 'waiting' ? 'unassigned' : 'active';
    const o = (pin.kind === 'waiting' ? waiting : moving).find(x => x.id === pin.id);
    if (!o) return;
    openOrder(o, group, { flyTo: false });
    setPane('map');
    scrollCard(`dv-card-${o.id}`);
  }, [tool, done, waiting, moving, onToggle, onOpenOrder, openOrder]);

  const openDriver = useCallback((d) => {
    onOpenDriver(d);
    const l = live.byId[d.id];
    if (l && validGPS(l.last_lat, l.last_lng)) fly(l.last_lat, l.last_lng);
    else if (validGPS(d.last_lat, d.last_lng)) fly(d.last_lat, d.last_lng);
  }, [onOpenDriver, live.byId, fly]);

  const onMapDriver = useCallback((id) => {
    if (id == null) { onCloseDriver(); return; }
    const d = drivers.find(x => String(x.id) === String(id)) || live.byId[id] || { id };
    onOpenDriver(d);
    if (kpi !== 'failed') { onListTab('drivers'); scrollCard(`dv-driver-${id}`); }
  }, [drivers, live.byId, kpi, onOpenDriver, onCloseDriver, onListTab]);

  const onPlace = useCallback((place) => {
    if (place.whId != null) onWarehousePin(place.whId);
    else fly(place.lat, place.lng, null);
  }, [onWarehousePin, fly]);

  /* ── Draw area: the orders with a drop off inside join the selection ── */
  const onLasso = useCallback((polygon) => {
    setTool(null);
    const inside = (o) => orderPoints(o).some(([a, b]) => pointInPolygon(a, b, polygon));
    const un = waiting.filter(inside);
    const act = moving.filter(inside);
    const names = [...new Set(act.map(o => o.driver_name).filter(Boolean))];
    setArea({ points: polygon, summary: { total: un.length + act.length, unassigned: un.length, withDrivers: act.length, drivers: names } });
    if (un.length + act.length) setSelectedIds(prev => new Set([...prev, ...un.map(o => o.id), ...act.map(o => o.id)]));
  }, [waiting, moving, setArea, setSelectedIds]);
  const clearArea = useCallback(() => { setArea(null); setSelectedIds(new Set()); }, [setArea, setSelectedIds]);

  /* ── Drivers in the list: every active driver, searched by the list's own box ── */
  const shownDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter(d => [d.full_name, d.vehicle_plate, d.zone_name, d.phone].some(v => String(v || '').toLowerCase().includes(q)));
  }, [drivers, driverSearch]);

  /* ── Fill the window under the rows above ── */
  const bodyRef = useRef(null);
  const [height, setHeight] = useState(640);
  useLayoutEffect(() => {
    const measure = () => {
      const el = bodyRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(460, Math.round(window.innerHeight - top - 20));
      setHeight(prev => (Math.abs(prev - next) > 1 ? next : prev));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  /* ── A panel in the column is part of the page, not a dialog over it ── */
  const dockRef = useRef(null);
  useEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    el.querySelectorAll(':scope > aside[aria-modal="true"]').forEach(a => { a.removeAttribute('aria-modal'); a.setAttribute('role', 'region'); });
  });

  const mode = kpi === 'failed' ? 'failed' : 'orders';
  const listTabNow = ['unassigned', 'active', 'drivers'].includes(listTab) ? listTab : 'unassigned';

  return (
    <div ref={bodyRef} className={`dv-body${dock ? ' has-dock' : side ? ' has-side' : ''}`} data-pane={pane} style={{ '--dv-h': `${height}px` }}>
      <div className="dv-panes" role="tablist" aria-label={t('dispatch.v2.views', 'Views')}>
        <button type="button" role="tab" aria-selected={pane === 'list'} className={pane === 'list' ? 'on' : ''} onClick={() => setPane('list')}>{t('dispatch.list.view', 'List')}</button>
        <button type="button" role="tab" aria-selected={pane === 'map'} className={pane === 'map' ? 'on' : ''} onClick={() => setPane('map')}>{t('dispatch.view.map', 'Map')}</button>
      </div>

      <OrderList
        mode={mode} tab={listTabNow} onTab={onListTab}
        waiting={waiting} moving={moving} drivers={shownDrivers} failed={failedToday} pinNo={pinNo}
        nowWall={nowWall} cur={cur}
        search={search} onSearch={onSearch} onSearchEnter={onSearchEnter}
        driverSearch={driverSearch} onDriverSearch={setDriverSearch}
        selectedIds={selectedIds} onToggle={onToggle} onToggleAll={onToggleAll}
        openId={openOrderId} hoverId={hoverId} onHover={setHoverId}
        onOpen={(o, group) => openOrder(o, group)} onAssign={canAssign ? onAssign : null} assigningId={assigningId}
        onAutoAssignAll={canAssign ? onAutoAssignAll : null} autoAllBusy={autoAllBusy} autoAllCount={autoAllCount}
        driverId={driverId} onDriver={openDriver} liveById={live.byId}
        hubLine={hubLine} loading={!boardLoaded}
        limit={limit} onMore={(k) => setLimit(l => ({ ...l, [k]: (l[k] || PAGE) + PAGE }))}
      />

      <div className="dv-stage">
        <DispatchMap
          start={start} mapStyle={mapStyle} onMapStyle={setMapStyle}
          drivers={liveDrivers} selectedDriverId={driverId || null} onDriver={onMapDriver}
          pins={pins} onPinClick={onPinClick}
          places={places} onPlace={onPlace} activePlaceId={whId ? `wh-${whId}` : null}
          zones={zones} routes={routes}
          flyTo={flyTo} fitPoints={fitPoints}
          tool={tool} onTool={setTool} onLasso={onLasso}
          layers={layers} onLayers={setLayers}
          area={area} onClearArea={clearArea} selectedCount={selectedIds.size}
        />
      </div>

      {dock ? <div className="dv-dock" ref={dockRef}>{dock}</div> : side ? <div className="dv-side">{side}</div> : null}
    </div>
  );
}
