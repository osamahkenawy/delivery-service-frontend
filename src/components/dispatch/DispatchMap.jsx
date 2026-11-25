/**
 * Dispatch v2, the map in the middle (docs/dispatch-v2-2026-11/SPEC.md): the Live map's own canvas
 * (components/livemap/MapCanvas.jsx) with Dispatch's floating toolbar (Figma Dispatch/MapToolbar):
 *   Select       click pins to add them to the selection (Shift, Ctrl or Cmd click does it at any time)
 *   Draw area    MapCanvas's lasso: the orders inside join the selection
 *   Map options  what the map shows (waiting, on the way, done today, drivers, warehouses, zones, routes) and the
 *                map style; kept in this browser
 * and the legend strip at the bottom. MapCanvas keeps its own controls: style, fit, zoom, full screen.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, EditPencil, Filter } from 'iconoir-react';
import MapCanvas from '../livemap/MapCanvas';
import { AreaBar } from './MapTools';
import { useOutside } from './DispatchFilters';
import { DEFAULT_STYLE, MAP_STYLES, knownStyle, useMapTiles } from '../../lib/mapTiles';

export const LAYER_DEFAULTS = { waiting: true, moving: true, done: false, drivers: true, places: true, zones: true, routes: false };
const LAYER_STORE = 'dsp.mapLayers';
const STYLE_STORE = 'lv_map_style'; // shared with the Live map and the Dashboard card

const read = (k, f) => { try { return localStorage.getItem(k) ?? f; } catch { return f; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

/** What the map shows, remembered in this browser */
export function useMapLayers() {
  const [layers, setLayers] = useState(() => {
    try { return { ...LAYER_DEFAULTS, ...(JSON.parse(read(LAYER_STORE, '{}')) || {}) }; } catch { return { ...LAYER_DEFAULTS }; }
  });
  const set = useCallback((patch) => setLayers(prev => {
    const next = { ...prev, ...patch };
    write(LAYER_STORE, JSON.stringify(next));
    return next;
  }), []);
  return [layers, set];
}

/** The map style, shared with the Live map */
export function useMapStyle() {
  const [style, setStyle] = useState(() => knownStyle(read(STYLE_STORE, DEFAULT_STYLE)));
  const set = useCallback((s) => { if (!MAP_STYLES.includes(s)) return; setStyle(s); write(STYLE_STORE, s); }, []);
  return [style, set];
}

function Options({ layers, onLayers, mapStyle, onMapStyle }) {
  const { t } = useTranslation();
  const { style: shown, styles } = useMapTiles(mapStyle); // Light and Dark only with CARTO's key (lib/mapTiles.js)
  const rows = [
    ['waiting', t('hub.waiting_driver', 'Waiting for a driver')],
    ['moving', t('liveMap.room.orders.tab_moving', 'On the way')],
    ['done', t('liveMap.room.orders.tab_done', 'Done today')],
    ['drivers', t('dispatch.drivers_col', 'Drivers')],
    ['places', t('mapTools.warehouses', 'Warehouses (with waiting counts)')],
    ['zones', t('mapTools.zones', 'Zones and their prices')],
    ['routes', t('dispatch.v2.layer_routes', 'Driver routes')],
  ];
  return (
    <div className="dv-mapopts" role="dialog" aria-label={t('mapTools.options', 'Map options')}>
      <h4>{t('mapTools.on_map', 'On the map')}</h4>
      {rows.map(([key, label]) => (
        <label key={key} className="dv-switch">
          <span>{label}</span>
          <input type="checkbox" role="switch" checked={!!layers[key]} onChange={() => onLayers({ [key]: !layers[key] })} />
          <i aria-hidden="true" />
        </label>
      ))}
      <h4>{t('mapTools.style', 'Map style')}</h4>
      <div className="dv-stylechips">
        {styles.map(s => (
          <button key={s} type="button" className={shown === s ? 'on' : ''} aria-pressed={shown === s} onClick={() => onMapStyle(s)}>
            {t(`mapTools.style_${s}`, s)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function DispatchMap({
  start, mapStyle, onMapStyle,
  drivers, selectedDriverId, onDriver,
  pins, onPinClick, places, onPlace, activePlaceId, zones, routes,
  flyTo, fitPoints, tool, onTool, onLasso, layers, onLayers,
  area, onClearArea, selectedCount = 0,
}) {
  const { t } = useTranslation();
  const stageRef = useRef(null);
  const optsRef = useRef(null);
  const [optsOpen, setOptsOpen] = useState(false);
  useOutside(optsOpen, setOptsOpen, optsRef);

  /* Full screen on the map box (as the Dashboard card does) */
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!stageRef.current && document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else stageRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  const lassoOn = tool === 'draw';
  const legend = [
    layers.waiting && { key: 'w', cls: 'is-waiting', text: t('hub.waiting_driver', 'Waiting for a driver') },
    layers.moving && { key: 'm', cls: 'is-moving', text: t('liveMap.room.orders.tab_moving', 'On the way') },
    (layers.waiting || layers.moving) && { key: 'l', cls: 'is-late', text: t('dispatch.v2.late_word', 'Late') },
    layers.done && { key: 'd', cls: 'is-done', text: t('liveMap.room.orders.tab_done', 'Done today') },
    layers.drivers && { key: 'r', cls: 'is-driver', text: t('dispatch.drivers_col', 'Drivers') },
    layers.places && { key: 'p', cls: 'is-place', text: t('hub.warehouse', 'Warehouse') },
  ].filter(Boolean);

  return (
    <div className={`dv-map lv-map-host${tool === 'select' ? ' is-selecting' : ''}`} ref={stageRef}>
      <MapCanvas
        center={start.center} zoom={start.zoom}
        mapStyle={mapStyle} onMapStyle={onMapStyle}
        drivers={layers.drivers ? drivers : []}
        selectedDriverId={selectedDriverId} onSelectDriver={onDriver}
        pins={pins} onPinClick={onPinClick}
        places={layers.places ? places : []} onPlaceClick={onPlace} activePlaceId={activePlaceId}
        zones={zones}
        routes={routes} showRoutes={!!layers.routes}
        flyTo={flyTo}
        fitPoints={fitPoints}
        lasso={lassoOn} onLasso={onLasso} onLassoCancel={() => onTool(null)}
        isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
        controlsTop={12}
      />

      <div className="dv-maptools" ref={optsRef}>
        <div className="dv-maptools-bar" role="toolbar" aria-label={t('liveMap.room.map.controls', 'Map controls')}>
          <button type="button" className={tool === 'select' ? 'on' : ''} aria-pressed={tool === 'select'} onClick={() => onTool(tool === 'select' ? null : 'select')}>
            <CheckCircle width={15} height={15} aria-hidden="true" /><span>{t('mapTools.select', 'Select')}</span>
          </button>
          <button type="button" className={lassoOn ? 'on' : ''} aria-pressed={lassoOn} onClick={() => onTool(lassoOn ? null : 'draw')}>
            <EditPencil width={15} height={15} aria-hidden="true" /><span>{t('mapTools.draw', 'Draw area')}</span>
          </button>
          <button type="button" className={optsOpen ? 'on' : ''} aria-expanded={optsOpen} onClick={() => setOptsOpen(o => !o)}>
            <Filter width={15} height={15} aria-hidden="true" /><span>{t('mapTools.options', 'Map options')}</span>
          </button>
        </div>
        {optsOpen && <Options layers={layers} onLayers={onLayers} mapStyle={mapStyle} onMapStyle={onMapStyle} />}
      </div>

      {tool === 'select' && (
        <div className="dv-maphint" role="status">
          <span>{selectedCount
            ? t('liveMap.room.orders.selected_count', { count: selectedCount, defaultValue: '{{count}} selected' })
            : t('dispatch.v2.select_hint', 'Click orders on the map to select them')}</span>
          <button type="button" onClick={() => onTool(null)}>{t('mapTools.done', 'Done')}</button>
        </div>
      )}

      {area && !lassoOn && <AreaBar summary={area.summary} onClear={onClearArea} />}

      {legend.length > 0 && (
        <ul className="dv-legend" aria-label={t('dispatch.v2.legend', 'What the pins mean')}>
          {legend.map(l => <li key={l.key}><i className={l.cls} aria-hidden="true">{l.key === 'w' || l.key === 'l' ? '1' : ''}</i><span>{l.text}</span></li>)}
        </ul>
      )}
    </div>
  );
}
