/**
 * Routes panel of the live map control room (contract section 3).
 *
 * One row per driver heading somewhere (the page sorts them by ETA): route colour, driver, where they are
 * going, road distance and ETA from OSRM or the straight line distance where there is no road route.
 * A switch shows or hides the lines on the map; a driver with 2 or more stops left (orders on the way with a map pin, or the
 * stops left on a multi stop order) can have their route optimized (Nov 22 2026: it was multi stop orders only).
 */
import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Xmark, MapsArrow, Sparks, InfoCircle } from 'iconoir-react';
import { driverPhase, driverTrip, fmtKm, fmtMin, moveRowFocus, scrollWithin } from './DriversPanel';
import './lv-drivers.css';

const isMulti = (d) => Number(d?.is_multi_stop) === 1 || d?.is_multi_stop === true;
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

export default function RoutesPanel({
  rows = [],
  showRoutes = true,
  onShowRoutes,
  selectedId,
  onSelect,
  onOptimize,
  optimizingId,
  optimizeResult,
  onClose,
}) {
  const { t } = useTranslation();
  const uid = useId();
  const titleId = `${uid}-title`;
  const bodyRef = useRef(null);
  const itemRefs = useRef(new Map());
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && r.driver);
  const anyStraight = list.some(r => r.route && r.route.road === false);
  const closeLabel = t('common.close', 'Close');

  // A driver selected on the map comes into view in this list (only the list scrolls)
  useEffect(() => {
    if (selectedId == null) return undefined;
    const raf = requestAnimationFrame(() => {
      scrollWithin(bodyRef.current, itemRefs.current.get(String(selectedId)), 'y');
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedId]);

  const renderRow = ({ driver: d, dest: rowDest, route, stops }) => {
    const dest = rowDest || d._dest || null;
    const open = sameId(d.id, selectedId);
    const place = dest ? (dest.name || dest.address || '') : '';
    const phase = driverPhase(dest && !d._dest ? { ...d, _dest: dest } : d, t);
    const trip = driverTrip(d, route);
    const canOptimize = (isMulti(d) || Number(stops) >= 2) && typeof onOptimize === 'function';
    const optimizing = sameId(optimizingId, d.id);
    const result = optimizeResult && sameId(optimizeResult.driverId, d.id) ? optimizeResult : null;
    const resultOk = result ? (result.ok ?? result.success) : false;

    let metrics = null;
    if (trip && trip.road) {
      metrics = (
        <span className="lv-drv-trip" title={t('liveMap.road_route_info', 'Road route')}>
          {t('liveMap.distance_km', { distance: fmtKm(trip.km), defaultValue: '{{distance}} km' })}
          {trip.min != null && (
            <>
              <span className="lv-drv-sep" aria-hidden="true">·</span>
              {t('liveMap.time_minutes', { minutes: fmtMin(trip.min), defaultValue: '{{minutes}} min' })}
            </>
          )}
        </span>
      );
    } else if (trip) {
      metrics = (
        <span className="lv-drv-trip is-straight">
          {t('liveMap.room.routes.straight_km', { km: fmtKm(trip.km), defaultValue: 'Straight line {{km}} km' })}
        </span>
      );
    }

    return (
      <li
        key={d.id}
        className={`lv-drv-item lv-drv-rt${open ? ' is-open' : ''}`}
        ref={el => { if (el) itemRefs.current.set(String(d.id), el); else itemRefs.current.delete(String(d.id)); }}
      >
        <button
          type="button"
          className="lv-row lv-drv-row"
          data-lv-drv-row=""
          aria-pressed={open}
          onClick={() => onSelect?.(open ? null : d.id)}
        >
          <span
            className={`lv-drv-swatch${route?.color ? '' : ' is-empty'}`}
            style={route?.color ? { backgroundColor: route.color } : undefined}
            aria-hidden="true"
          />
          <span className="lv-drv-main">
            <span className="lv-drv-line">
              <span className="lv-drv-name">{d.full_name || t('liveMap.driver_type_fallback', 'Driver')}</span>
              {route?.optimized && (
                <span className="lv-chip lv-chip--ok">{t('liveMap.room.routes.optimized', 'Optimized')}</span>
              )}
            </span>
            <span className="lv-drv-meta lv-drv-to" title={dest?.address || undefined}>
              {place
                ? t('liveMap.room.routes.to', { place, defaultValue: 'to {{place}}' })
                : t('liveMap.room.routes.no_place', 'No address')}
            </span>
            {(phase || metrics) && (
              <span className="lv-drv-order">
                {phase && <span className={`lv-drv-phase lv-drv-phase--${phase.kind}`}>{phase.label}</span>}
                {metrics}
              </span>
            )}
          </span>
        </button>

        {(canOptimize || (result && result.message)) && (
          <div className="lv-drv-rt-foot">
            {canOptimize && (
              <button
                type="button"
                className="lv-btn lv-btn--outline lv-btn--sm"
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
            {result && result.message && (
              <p className={`lv-drv-result ${resultOk ? 'is-ok' : 'is-error'}`} role="status">{result.message}</p>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="lv-card lv-drv lv-drv--routes" aria-labelledby={titleId}>
      <div className="lv-card-head">
        <div className="lv-drv-headtext">
          <h2 className="lv-card-title" id={titleId}>
            {t('liveMap.room.routes.title', 'Routes')}
            {list.length > 0 && <span className="lv-count lv-drv-title-n">{list.length}</span>}
          </h2>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!showRoutes}
          className={`lv-drv-switch${showRoutes ? ' is-on' : ''}`}
          onClick={() => onShowRoutes?.(!showRoutes)}
        >
          <span className="lv-drv-switch-label">{t('liveMap.room.routes.show_on_map', 'Show on map')}</span>
          <span className="lv-drv-switch-track" aria-hidden="true"><span className="lv-drv-switch-thumb" /></span>
        </button>
        {typeof onClose === 'function' && (
          <button type="button" className="lv-iconbtn" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
            <Xmark width={20} height={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="lv-card-body lv-drv-body" ref={bodyRef} onKeyDown={e => moveRowFocus(e, bodyRef.current)}>
        {list.length === 0 ? (
          <div className="lv-empty">
            <span className="lv-empty-icon" aria-hidden="true"><MapsArrow width={22} height={22} /></span>
            <p className="lv-empty-title">{t('liveMap.room.routes.empty_title', 'No driver is on a delivery')}</p>
            <p className="lv-empty-text">{t('liveMap.room.routes.empty_text', 'Routes show here while drivers carry orders.')}</p>
          </div>
        ) : (
          <ul className="lv-drv-list">{list.map(renderRow)}</ul>
        )}
      </div>

      {anyStraight && (
        <div className="lv-card-foot lv-drv-note">
          <InfoCircle width={16} height={16} aria-hidden="true" />
          <p>{t('liveMap.room.routes.straight_note', 'Road routes cover the Gulf states and Iraq. Elsewhere the map draws a straight line.')}</p>
        </div>
      )}
    </section>
  );
}
