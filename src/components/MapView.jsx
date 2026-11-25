import { useEffect, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polygon, Polyline, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Map as MapIcon, HalfMoon, SunLight, PlanetSat, Expand, Collapse, NavArrowDown } from 'iconoir-react';
import { MARKER_ICONS } from './LocationPicker';
import { DEFAULT_STYLE, TILES, useMapTiles } from '../lib/mapTiles';
import 'leaflet/dist/leaflet.css';

/* ── Map styles: the tiles come from lib/mapTiles.js, like the live map's (Nov 24 2026: Light and Dark are CARTO's
   again, with our key, instead of Esri's grey maps that stopped at zoom 16; Light is the default) ── */
const STYLE_LOOK = {
  street:    { label: 'Street',    Icon: MapIcon },
  satellite: { label: 'Satellite', Icon: PlanetSat },
  dark:      { label: 'Dark',      Icon: HalfMoon },
  light:     { label: 'Light',     Icon: SunLight },
};
const STYLE_ORDER = ['street', 'satellite', 'dark', 'light'];

/* ── Auto-fit bounds to markers ──────────────────────────────── */
// Fits when the points change, not on every render: a page that redraws (Dispatch every 30 seconds, or while an
// area is drawn) keeps the person's zoom (release 1.7c)
function FitBounds({ markers, polygons, fitPolygons = true }) {
  const map = useMap();
  const points = [];
  markers?.forEach(m => { if (m.lat && m.lng) points.push([Number(m.lat), Number(m.lng)]); });
  if (fitPolygons) polygons?.forEach(p => { p.coords?.forEach(c => points.push([Number(c[0]), Number(c[1])])); });
  const key = points.map(([a, b]) => `${a.toFixed(5)},${b.toFixed(5)}`).sort().join(';');
  useEffect(() => {
    if (points.length > 0) {
      const bounds = L.latLngBounds(points);
      map.fitBounds(bounds.pad(0.15), { maxZoom: 15, duration: 0.8 });
    }
  }, [key, map]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/* ── Fly-to a specific marker ────────────────────────────────── */
function FlyToMarker({ target }) {
  const map = useMap();
  useEffect(() => {
    if (target?.lat && target?.lng) {
      map.flyTo([parseFloat(target.lat), parseFloat(target.lng)], 16, { duration: 0.8 });
    }
  }, [target, map]);
  return null;
}

/* ── Expose map methods via ref ──────────────────────────────── */
function MapController({ mapRef }) {
  const map = useMap();
  useImperativeHandle(mapRef, () => ({
    flyTo: (lat, lng, zoom = 16) => map.flyTo([lat, lng], zoom, { duration: 0.8 }),
    fitBounds: () => {
      const bounds = map.getBounds();
      if (bounds.isValid()) map.fitBounds(bounds.pad(0.1));
    },
    getMap: () => map,
  }), [map]);
  return null;
}

/* ── Invalidate map size on fullscreen toggle ────────────────── */
function InvalidateOnResize({ trigger }) {
  const map = useMap();
  useEffect(() => {
    // Small delay to let CSS transition finish
    const t = setTimeout(() => map.invalidateSize(), 200);
    return () => clearTimeout(t);
  }, [trigger, map]);
  return null;
}

/* ══════════════════════════════════════════════════════════════
   MapView — Enhanced map with tile switching, fullscreen,
             marker interactions, and floating controls
   Props:
     markers       — [{ lat, lng, type, label, popup, id }]
     polygons      — [{ coords: [[lat,lng],...], color, label }]
     polylines     — [{ positions: [[lat,lng],...], color, weight, dashArray, popup }]
     center        — [lat, lng] (default UAE)
     zoom          — initial zoom (default 10)
     height        — CSS height (default 400)
     onMarkerClick — callback(marker)
     flyTarget     — { lat, lng } to fly to
     mapRef        — ref to expose flyTo/fitBounds
     showControls  — show tile switcher + fullscreen (default true)
     stats         — { unassigned, active, drivers } for overlay
   ══════════════════════════════════════════════════════════════ */
const MapView = forwardRef(function MapView({
  markers = [], polygons = [], polylines = [],
  center = [25.2048, 55.2708], zoom = 10,
  height = 400, onMarkerClick, flyTarget,
  showControls = true, stats,
  // Release 1.7c (Dispatch's map tools): the page can set the map style (tile + onTileChange) and hide the built in
  // switcher, keep polygons out of the zoom to fit, and put its own controls inside the map (overlay, also full screen)
  tile: tileProp, onTileChange, tileSwitcher = true, fitPolygons = true, overlay = null,
}, ref) {
  const [tileState, setTileState] = useState(DEFAULT_STYLE);
  // Light and Dark need CARTO's key; without it, or while CARTO is not serving it, they show Street
  const { style: tile, styles } = useMapTiles(tileProp && TILES[tileProp] ? tileProp : tileState);
  const setTile = onTileChange || setTileState;
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLegend, setShowLegend] = useState(true);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen(f => !f);
  }, []);

  // Escape key to exit fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const handler = (e) => { if (e.key === 'Escape') setIsFullscreen(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isFullscreen]);

  const containerStyle = isFullscreen ? {
    position: 'fixed', inset: 0, zIndex: 9999, height: '100vh',
    borderRadius: 0, background: '#000',
  } : { height };

  return (
    <div className={`mapview-container ${isFullscreen ? 'mapview-fullscreen' : ''}`} style={containerStyle}>
      <MapContainer
        center={center}
        zoom={zoom}
        style={{ height: '100%', width: '100%', borderRadius: isFullscreen ? 0 : 14, zIndex: 1 }}
        scrollWheelZoom={true}
        attributionControl={false}
      >
        <TileLayer
          key={tile}
          url={TILES[tile].url}
          attribution={TILES[tile].attribution}
          subdomains={TILES[tile].subdomains}
          maxZoom={19}
          maxNativeZoom={TILES[tile].maxNativeZoom}
        />
        <FitBounds markers={markers} polygons={polygons} fitPolygons={fitPolygons} />
        {flyTarget && <FlyToMarker target={flyTarget} />}
        {ref && <MapController mapRef={ref} />}
        <InvalidateOnResize trigger={isFullscreen} />

        {/* Route polylines */}
        {polylines.map((pl, i) => (
          pl.positions?.length > 1 && (
            <Polyline
              key={`pl-${i}`}
              positions={pl.positions}
              pathOptions={{
                color: pl.color || '#6366f1',
                weight: pl.weight || 4,
                opacity: pl.opacity || 0.75,
                dashArray: pl.dashArray || null,
              }}
            >
              {pl.popup && (
                <Popup>
                  <div className="map-popup">{pl.popup}</div>
                </Popup>
              )}
            </Polyline>
          )
        ))}

        {/* Polygon overlays */}
        {polygons.map((poly, i) => (
          poly.coords?.length > 2 && (
            <Polygon
              key={`poly-${i}`}
              positions={poly.coords}
              pathOptions={{
                color: poly.color || '#3b82f6',
                fillColor: poly.color || '#3b82f6',
                fillOpacity: poly.fillOpacity ?? 0.15,
                weight: poly.weight || 2.5,
                interactive: poly.interactive !== false,
                dashArray: poly.dashed ? '6 4' : null,
              }}
            >
              {poly.label && (
                <Popup>
                  <div className="map-popup"><strong>{poly.label}</strong></div>
                </Popup>
              )}
              {poly.tag && (
                <Tooltip permanent direction="center" className="mapview-zone-tag">{poly.tag}</Tooltip>
              )}
            </Polygon>
          )
        ))}

        {/* Markers */}
        {markers.map((m, i) => {
          if (!m.lat || !m.lng) return null;
          const icon = m.icon || MARKER_ICONS[m.type] || MARKER_ICONS.delivery; // m.icon: a page's own pin (Dispatch warehouses, release 1.4b)
          return (
            <Marker
              key={m.id || `m-${i}`}
              position={[parseFloat(m.lat), parseFloat(m.lng)]}
              icon={icon}
              eventHandlers={{
                click: () => onMarkerClick?.(m),
              }}
            >
              {m.popup && (
                <Popup>
                  <div className="map-popup">
                    {typeof m.popup === 'string'
                      ? <span dangerouslySetInnerHTML={{ __html: m.popup }} />
                      : m.popup}
                  </div>
                </Popup>
              )}
            </Marker>
          );
        })}

        {/* Empty state overlay */}
        {markers.length === 0 && polygons.length === 0 && (
          <div className="mapview-empty-overlay">
            <span>No locations to display</span>
          </div>
        )}
      </MapContainer>

      {overlay}

      {/* ── Floating Controls ── */}
      {showControls && (
        <>
          {/* Tile Switcher — top right */}
          {tileSwitcher && <div className="mapview-tile-switcher">
            {STYLE_ORDER.filter(key => styles.includes(key)).map((key) => { const t = STYLE_LOOK[key]; return (
              <button
                key={key}
                className={`mapview-tile-btn ${tile === key ? 'active' : ''}`}
                onClick={() => setTile(key)}
                title={t.label}
              >
                <span className="mapview-tile-icon"><t.Icon width={14} height={14} /></span>
                <span className="mapview-tile-label">{t.label}</span>
              </button>
            ); })}
          </div>}

          {/* Fullscreen Toggle — below zoom controls, top left */}
          <button className="mapview-fullscreen-btn" onClick={toggleFullscreen} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            {isFullscreen ? <Collapse width={16} height={16} /> : <Expand width={16} height={16} />}
          </button>

          {/* Marker Stats Overlay — bottom left */}
          {stats && (
            <div className="mapview-stats-overlay">
              {stats.unassigned != null && (
                <div className="mapview-stat">
                  <span className="mapview-stat-dot" style={{ background: '#f59e0b' }} />
                  <span className="mapview-stat-val">{stats.unassigned}</span>
                  <span className="mapview-stat-label">Unassigned</span>
                </div>
              )}
              {stats.active != null && (
                <div className="mapview-stat">
                  <span className="mapview-stat-dot" style={{ background: '#3b82f6' }} />
                  <span className="mapview-stat-val">{stats.active}</span>
                  <span className="mapview-stat-label">Active</span>
                </div>
              )}
              {stats.drivers != null && (
                <div className="mapview-stat">
                  <span className="mapview-stat-dot" style={{ background: '#22c55e' }} />
                  <span className="mapview-stat-val">{stats.drivers}</span>
                  <span className="mapview-stat-label">Drivers</span>
                </div>
              )}
            </div>
          )}

          {/* Floating Legend — bottom right, above footer */}
          <div className={`mapview-legend ${showLegend ? '' : 'collapsed'}`}>
            <button className="mapview-legend-toggle" onClick={() => setShowLegend(l => !l)}>
              <NavArrowDown width={12} height={12} style={{ transform: showLegend ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 0.2s', marginRight: 4 }} />
              Legend
            </button>
            {showLegend && (
              <div className="mapview-legend-items">
                <div className="mapview-legend-item">
                  <span className="mapview-legend-dot" style={{ background: '#ef4444' }} /> Unassigned
                </div>
                <div className="mapview-legend-item">
                  <span className="mapview-legend-dot" style={{ background: '#7c3aed' }} /> In Progress
                </div>
                <div className="mapview-legend-item">
                  <span className="mapview-legend-dot" style={{ background: '#1e40af' }} /> Pickup
                </div>
                <div className="mapview-legend-item">
                  <span className="mapview-legend-dot" style={{ background: '#16a34a' }} /> Drivers
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
});

export default MapView;
