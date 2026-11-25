/**
 * Drivers panel of the live map control room (contract section 3).
 *
 * Status chips with counts, then the drivers on the map, then a group of drivers that have not shared a
 * location yet. Selecting a row expands it with phone, speed, vehicle and the Call, Navigate and Optimize
 * route actions; the page flies the map to the driver. Filtering by search and status happens in the page.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Xmark, UserPlus, Phone, Navigator, Sparks, Package, WarningTriangle, WarningCircle, NavArrowDown, Group, Search,
} from 'iconoir-react';
import { num, validGPS, timeAgo } from './geo';
import { classifyDriver, noLocationHint, LOCATION_STALE_MS } from '../../lib/driverAvailability';
import { zoneLabel } from '../../lib/zoneRule';
import './lv-drivers.css';

/* ── Helpers shared with RoutesPanel ──────────────────────────────────── */

const TONE_BY_STATE = {
  available: 'available', no_location: 'available', busy: 'busy', on_break: 'break', offline: 'offline', inactive: 'offline',
};

/** Colour family of a driver: available | busy | break | offline (classes lv-drv-tone-*) */
export function driverTone(d) {
  const state = d?._av?.state || d?._av?.key || d?.status;
  return TONE_BY_STATE[state] || 'offline';
}

const isMulti = (d) => Number(d?.is_multi_stop) === 1 || d?.is_multi_stop === true;
const PICKUP_STATUSES = ['accepted', 'pickup_assigned'];

/**
 * What the driver is doing on the current order: { kind: pending|pickup|stop|delivery, label } or null.
 * "Pending acceptance" wins while the driver has not accepted ('assigned'); otherwise the phase of _dest.
 */
export function driverPhase(d, t) {
  if (!d?.current_order) return null;
  if (d.order_status === 'assigned') {
    return { kind: 'pending', label: t('liveMap.pending_acceptance', 'Pending Acceptance') };
  }
  const dest = d._dest;
  let phase = dest?.phase;
  if (!phase) phase = PICKUP_STATUSES.includes(d.order_status) ? 'pickup' : isMulti(d) ? 'stop' : 'delivery';
  if (phase === 'pickup') return { kind: 'pickup', label: t('liveMap.pickup_label', 'Pickup') };
  if (phase === 'stop') {
    const total = Number(dest?.totalStops ?? d.total_stops) || 0;
    const done = Number(dest?.completedStops ?? d.completed_stops) || 0;
    let n = Number(dest?.stopNumber ?? d.active_stop_number) || 0;
    if (!n && total) n = Math.min(done + 1, total);
    if (n && total) {
      return { kind: 'stop', label: t('liveMap.room.drivers.phase_stop', { n, total, defaultValue: 'Stop {{n}} of {{total}}' }) };
    }
    return { kind: 'stop', label: t('liveMap.stop_label', 'Stop') };
  }
  return { kind: 'delivery', label: t('liveMap.legend_delivery', 'Delivery') };
}

/** "4.2" below 10 km, whole km above */
export const fmtKm = (km) => (km < 10 ? km.toFixed(1) : String(Math.round(km)));
/** Whole minutes, at least 1 */
export const fmtMin = (min) => String(Math.max(1, Math.round(min)));

/**
 * Distance and ETA to the destination: the road route when there is one (distance and duration from OSRM),
 * else the straight line from the page (_km) with no ETA. null when neither is known.
 */
export function driverTrip(d, route) {
  if (route && route.road && route.distance != null && Number.isFinite(Number(route.distance))) {
    const dur = route.duration != null && Number.isFinite(Number(route.duration)) ? Number(route.duration) : null;
    return { km: Number(route.distance), min: dur, road: true };
  }
  const straight = route && route.road === false && route.distance != null ? Number(route.distance) : num(d?._km);
  if (Number.isFinite(straight)) return { km: straight, min: null, road: false };
  return null;
}

const initialOf = (name) => {
  const s = String(name || '').trim();
  return s ? Array.from(s)[0].toLocaleUpperCase() : '?';
};

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

/** Re-render every 30 s so "2m ago" keeps moving even when no new data arrives */
function useTick(ms) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick(x => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** Up, Down, Home and End move between the row buttons of a list */
export function moveRowFocus(e, container) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !container) return;
  const rows = Array.from(container.querySelectorAll('[data-lv-drv-row]'));
  const i = rows.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  let next = i;
  if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = rows.length - 1;
  else next = Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
  rows[next]?.focus();
}

const reducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/**
 * Scroll only `box` (never the map stage or the page) so `el` is fully in view. Works in RTL too:
 * the deltas follow the screen, and scrollLeft / scrollTop changes move the content the same way.
 */
export function scrollWithin(box, el, axis = 'y') {
  if (!box || !el) return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const behavior = reducedMotion() ? 'auto' : 'smooth';
  if (axis === 'x') {
    let dx = 0;
    if (r.left < b.left) dx = r.left - b.left - 8;
    else if (r.right > b.right) dx = r.right - b.right + 8;
    if (dx) box.scrollBy({ left: dx, behavior });
    return;
  }
  let dy = 0;
  if (r.top < b.top) dy = r.top - b.top - 4;
  else if (r.bottom > b.bottom) dy = Math.min(r.bottom - b.bottom + 4, r.top - b.top - 4);
  if (dy) box.scrollBy({ top: dy, behavior });
}

/* ── Component ────────────────────────────────────────────────────────── */

const STALE_MIN = Math.round(LOCATION_STALE_MS / 60000);

export default function DriversPanel({
  drivers = [],
  counts,
  statusFilter = 'all',
  onStatusFilter,
  selectedId,
  onSelect,
  routeFor,
  onOptimize,
  optimizingId,
  optimizeResult,
  canManage = false,
  loading = false,
  error = false,
  onRetry,
  onClose,
}) {
  const { t } = useTranslation();
  const uid = useId();
  const titleId = `${uid}-title`;
  const groupId = `${uid}-noloc`;
  const bodyRef = useRef(null);
  const chipsRef = useRef(null);
  const itemRefs = useRef(new Map());
  const [groupOpen, setGroupOpen] = useState(true);
  useTick(30000);

  const list = (Array.isArray(drivers) ? drivers : []).filter(Boolean);
  const located = list.filter(d => validGPS(d.last_lat, d.last_lng));
  const noLocation = list.filter(d => !validGPS(d.last_lat, d.last_lng));

  const onDuty = counts
    ? (Number(counts.available) || 0) + (Number(counts.busy) || 0) + (Number(counts.on_break) || 0)
    : list.filter(d => d.status && d.status !== 'offline').length;
  const totalDrivers = counts ? Number(counts.all) || 0 : list.length;

  const selectedInGroup = selectedId != null && noLocation.some(d => sameId(d.id, selectedId));
  const lastSelected = useRef(null);

  // A newly selected driver (from the list or the map): open its group once and bring the row into view
  useEffect(() => {
    if (selectedId == null) { lastSelected.current = null; return undefined; }
    const changed = !sameId(lastSelected.current, selectedId);
    lastSelected.current = selectedId;
    if (changed && selectedInGroup && !groupOpen) { setGroupOpen(true); return undefined; }
    const raf = requestAnimationFrame(() => {
      scrollWithin(bodyRef.current, itemRefs.current.get(String(selectedId)), 'y');
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedId, selectedInGroup, groupOpen]);

  // Keep the active chip visible in the scrolling chip row
  useEffect(() => {
    const box = chipsRef.current;
    scrollWithin(box, box?.querySelector('.lv-drv-chip.is-active'), 'x');
  }, [statusFilter]);

  const chips = [
    { key: 'all', tone: 'all', label: t('common.all', 'All') },
    { key: 'available', tone: 'available', label: t('liveMap.stat_available', 'Available') },
    { key: 'busy', tone: 'busy', label: t('liveMap.stat_busy', 'Busy') },
    { key: 'on_break', tone: 'break', label: t('liveMap.stat_on_break', 'On Break') },
    { key: 'offline', tone: 'offline', label: t('liveMap.stat_offline', 'Offline') },
  ];

  const addLabel = t('onboarding.steps.driver.cta', 'Add driver');
  const closeLabel = t('common.close', 'Close');

  const renderRow = (d) => {
    const av = d._av || classifyDriver(d, t);
    const tone = driverTone(d);
    const open = sameId(d.id, selectedId);
    const stale = !!(d.last_ping && av.stale);
    const age = timeAgo(d.last_ping, t);
    const phase = driverPhase(d, t);
    const route = typeof routeFor === 'function' ? routeFor(d.id) : undefined;
    const trip = d.current_order ? driverTrip(d, route) : null;
    const detailId = `${uid}-d-${d.id}`;

    const hasGps = validGPS(d.last_lat, d.last_lng);
    const phone = d.phone ? String(d.phone).trim() : '';
    const tel = phone.replace(/[^\d+]/g, '');
    // Phones report speed in metres per second (the Geolocation API value, stored as sent); iOS sends -1 when
    // unknown. Shown in km/h, and only while the position is fresh.
    const rawSpeed = num(d.speed);
    const speedKmh = hasGps && !stale && Number.isFinite(rawSpeed) && rawSpeed >= 0 ? Math.round(rawSpeed * 3.6) : null;
    const vehicle = d.vehicle_type
      ? t(`drivers.vehicle.${d.vehicle_type}`, String(d.vehicle_type).replace(/_/g, ' '))
      : '';
    const dest = d._dest;
    const destText = dest ? (dest.name || dest.address || '') : '';
    const canOptimize = d.status === 'busy' && !!d.current_order && typeof onOptimize === 'function';
    const optimizing = sameId(optimizingId, d.id);
    const result = optimizeResult && sameId(optimizeResult.driverId, d.id) ? optimizeResult : null;
    const resultOk = result ? (result.ok ?? result.success) : false;

    return (
      <li
        key={d.id}
        className={`lv-drv-item lv-drv-tone-${tone}${open ? ' is-open' : ''}`}
        ref={el => { if (el) itemRefs.current.set(String(d.id), el); else itemRefs.current.delete(String(d.id)); }}
      >
        <button
          type="button"
          className="lv-row lv-drv-row"
          data-lv-drv-row=""
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={() => onSelect?.(open ? null : d.id)}
        >
          <span className="lv-drv-avatar" aria-hidden="true">{initialOf(d.full_name)}</span>
          <span className="lv-drv-main">
            <span className="lv-drv-line">
              <span className="lv-drv-name">{d.full_name || t('liveMap.driver_type_fallback', 'Driver')}</span>
              <span className="lv-drv-status" title={av.reason}>
                <span className="lv-dot" aria-hidden="true" />
                {av.label}
              </span>
            </span>
            <span className="lv-drv-meta">
              <span className="lv-drv-zone">{zoneLabel(d, t) || t('liveMap.no_zone', 'No zone')}</span>
              {age && (
                <>
                  <span className="lv-drv-sep" aria-hidden="true">·</span>
                  <span
                    className={`lv-drv-age${stale ? ' is-stale' : ''}`}
                    title={stale ? t('liveMap.room.drivers.stale', { count: STALE_MIN, defaultValue: 'No new location for over {{count}} min' }) : undefined}
                  >
                    {stale && <WarningTriangle width={13} height={13} aria-hidden="true" />}
                    {age}
                  </span>
                </>
              )}
            </span>
            {d.current_order && (
              <span className="lv-drv-order">
                <Package width={14} height={14} aria-hidden="true" className="lv-drv-order-icon" />
                <bdi className="lv-drv-order-n">{d.current_order}</bdi>
                {phase && <span className={`lv-drv-phase lv-drv-phase--${phase.kind}`}>{phase.label}</span>}
                {trip && (
                  <span
                    className="lv-drv-trip"
                    title={trip.road ? t('liveMap.road_route_info', 'Road route') : t('liveMap.straight_line_info', 'Straight line')}
                  >
                    {t('liveMap.distance_km', { distance: fmtKm(trip.km), defaultValue: '{{distance}} km' })}
                    {trip.min != null && (
                      <>
                        <span className="lv-drv-sep" aria-hidden="true">·</span>
                        {t('liveMap.time_minutes', { minutes: fmtMin(trip.min), defaultValue: '{{minutes}} min' })}
                      </>
                    )}
                  </span>
                )}
              </span>
            )}
          </span>
        </button>

        {open && (
          <div className="lv-drv-detail" id={detailId}>
            {(phone || speedKmh != null || vehicle || destText) && (
              <dl className="lv-drv-facts">
                {phone && (
                  <div className="lv-drv-fact">
                    <dt>{t('common.phone', 'Phone')}</dt>
                    <dd><bdi dir="ltr">{phone}</bdi></dd>
                  </div>
                )}
                {speedKmh != null && (
                  <div className="lv-drv-fact">
                    <dt>{t('liveMap.room.drivers.speed', 'Speed')}</dt>
                    <dd>{t('liveMap.speed_kmh', { speed: speedKmh, defaultValue: '{{speed}} km/h' })}</dd>
                  </div>
                )}
                {vehicle && (
                  <div className="lv-drv-fact">
                    <dt>{t('common.vehicle', 'Vehicle')}</dt>
                    <dd>{vehicle}</dd>
                  </div>
                )}
                {destText && (
                  <div className="lv-drv-fact lv-drv-fact--wide">
                    <dt>{t('liveMap.room.drivers.heading_to', 'Heading to')}</dt>
                    <dd title={dest.address || undefined}>{destText}</dd>
                  </div>
                )}
              </dl>
            )}

            {!hasGps && (
              <p className="lv-drv-nogps">
                {t('liveMap.room.drivers.no_position', 'Not on the map until the driver app shares a location.')}
              </p>
            )}

            {(tel || hasGps || canOptimize) && (
              <div className="lv-drv-actions">
                {tel && (
                  <a className="lv-btn lv-btn--outline lv-btn--sm" href={`tel:${tel}`}>
                    <Phone width={16} height={16} aria-hidden="true" />
                    {t('liveMap.btn_call', 'Call')}
                  </a>
                )}
                {hasGps && (
                  <a
                    className="lv-btn lv-btn--outline lv-btn--sm"
                    href={`https://www.google.com/maps/dir/?api=1&destination=${num(d.last_lat)},${num(d.last_lng)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t('liveMap.room.drivers.navigate_title', 'Opens Google Maps directions to the driver in a new tab')}
                  >
                    <Navigator width={16} height={16} aria-hidden="true" />
                    {t('liveMap.btn_navigate', 'Navigate')}
                  </a>
                )}
                {canOptimize && (
                  <button
                    type="button"
                    className="lv-btn lv-btn--secondary lv-btn--sm"
                    onClick={() => onOptimize(d.id)}
                    disabled={optimizing}
                    aria-busy={optimizing || undefined}
                  >
                    {optimizing
                      ? <span className="lv-drv-spin" aria-hidden="true" />
                      : <Sparks width={16} height={16} aria-hidden="true" />}
                    {optimizing ? t('liveMap.optimizing_route', 'Optimizing…') : t('liveMap.optimize_route', 'Optimize Route')}
                  </button>
                )}
              </div>
            )}

            {result && result.message && (
              <p className={`lv-drv-result ${resultOk ? 'is-ok' : 'is-error'}`} role="status">{result.message}</p>
            )}
          </div>
        )}
      </li>
    );
  };

  let body;
  if (loading && list.length === 0) {
    body = (
      <>
        <span className="lv-drv-sr" role="status">{t('liveMap.room.drivers.loading', 'Loading drivers')}</span>
        <ul className="lv-drv-list" aria-hidden="true">
          {[0, 1, 2, 3].map(i => (
            <li key={i} className="lv-drv-skel">
              <span className="lv-skel lv-drv-skel-avatar" />
              <span className="lv-drv-skel-lines">
                <span className={`lv-skel lv-drv-skel-w${(i % 2) + 1}`} />
                <span className="lv-skel lv-drv-skel-w3" />
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  } else if (list.length === 0 && error) {
    // The positions could not load: not the same as a company with no drivers
    body = (
      <div className="lv-empty" role="alert">
        <span className="lv-empty-icon" aria-hidden="true"><WarningCircle width={22} height={22} /></span>
        <p className="lv-empty-title">{t('liveMap.room.drivers.error_title', 'Could not load drivers')}</p>
        <p className="lv-empty-text">{t('liveMap.room.drivers.error_text', 'Check your connection. The map tries again by itself.')}</p>
        {typeof onRetry === 'function' && (
          <button type="button" className="lv-btn lv-btn--outline lv-btn--sm" onClick={onRetry}>
            {t('liveMap.room.drivers.retry', 'Try again')}
          </button>
        )}
      </div>
    );
  } else if (list.length === 0 && totalDrivers === 0) {
    body = (
      <div className="lv-empty">
        <span className="lv-empty-icon" aria-hidden="true"><Group width={22} height={22} /></span>
        <p className="lv-empty-title">{t('liveMap.room.drivers.empty_title', 'No drivers on duty')}</p>
        <p className="lv-empty-text">{t('liveMap.room.drivers.empty_text', 'Drivers show here once you add them and they sign in to the driver app.')}</p>
        {canManage && (
          <Link to="/drivers" className="lv-btn lv-btn--primary lv-btn--sm lv-drv-empty-cta">
            <UserPlus width={16} height={16} aria-hidden="true" />
            {addLabel}
          </Link>
        )}
      </div>
    );
  } else if (list.length === 0) {
    body = (
      <div className="lv-empty">
        <span className="lv-empty-icon" aria-hidden="true"><Search width={22} height={22} /></span>
        <p className="lv-empty-title">{t('liveMap.room.drivers.no_match_title', 'No drivers match')}</p>
        <p className="lv-empty-text">{t('liveMap.room.drivers.no_match_text', 'Try another status or a different search.')}</p>
        {statusFilter !== 'all' && typeof onStatusFilter === 'function' && (
          <button type="button" className="lv-btn lv-btn--outline lv-btn--sm lv-drv-empty-cta" onClick={() => onStatusFilter('all')}>
            {t('liveMap.room.drivers.show_all', 'Show all drivers')}
          </button>
        )}
      </div>
    );
  } else {
    body = (
      <>
        {located.length > 0 && <ul className="lv-drv-list">{located.map(renderRow)}</ul>}
        {noLocation.length > 0 && (
          <div className="lv-drv-group">
            <button
              type="button"
              className="lv-drv-group-head"
              data-lv-drv-row=""
              aria-expanded={groupOpen}
              aria-controls={groupOpen ? groupId : undefined}
              onClick={() => setGroupOpen(v => !v)}
            >
              <span className="lv-drv-group-title">{t('liveMap.no_location_section', { count: noLocation.length, defaultValue: 'Not sharing location yet ({{count}})' })}</span>
              <NavArrowDown width={18} height={18} aria-hidden="true" className="lv-drv-caret" />
            </button>
            {groupOpen && (
              <div id={groupId}>
                <p className="lv-drv-hint">{noLocationHint(t)}</p>
                <ul className="lv-drv-list">{noLocation.map(renderRow)}</ul>
              </div>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <section className="lv-card lv-drv" aria-labelledby={titleId}>
      <div className="lv-card-head">
        <div className="lv-drv-headtext">
          <h2 className="lv-card-title" id={titleId}>{t('liveMap.room.drivers.title', 'Drivers')}</h2>
          {!(loading && list.length === 0) && (
            <p className="lv-card-sub">{t('liveMap.room.drivers.on_duty', { count: onDuty, defaultValue: '{{count}} on duty' })}</p>
          )}
        </div>
        {canManage && (
          <Link to="/drivers" className="lv-iconbtn" aria-label={addLabel} title={addLabel}>
            <UserPlus width={20} height={20} aria-hidden="true" />
          </Link>
        )}
        {typeof onClose === 'function' && (
          <button type="button" className="lv-iconbtn" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
            <Xmark width={20} height={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="lv-drv-chips"
        role="group"
        aria-label={t('liveMap.room.drivers.filter_label', 'Filter drivers by status')}
        ref={chipsRef}
      >
        {chips.map(c => {
          const active = statusFilter === c.key;
          const n = counts ? counts[c.key] : undefined;
          return (
            <button
              key={c.key}
              type="button"
              className={`lv-drv-chip lv-drv-tone-${c.tone}${active ? ' is-active' : ''}`}
              aria-pressed={active}
              onClick={() => onStatusFilter?.(c.key)}
            >
              <span className="lv-dot" aria-hidden="true" />
              <span>{c.label}</span>
              {n != null && <span className="lv-drv-chip-n">{n}</span>}
            </button>
          );
        })}
      </div>

      <div className="lv-card-body lv-drv-body" ref={bodyRef} onKeyDown={e => moveRowFocus(e, bodyRef.current)}>
        {body}
      </div>
    </section>
  );
}
