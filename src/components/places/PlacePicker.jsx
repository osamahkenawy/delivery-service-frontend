/**
 * PlacePicker: an address search with a small map and a draggable pin. Pick a search result, click the
 * map or drag the pin; the address of a clicked or dragged point is looked up (OpenStreetMap Nominatim).
 * Shared by the live map's first run popup (step 2) and the Warehouses page form.
 *
 * Props
 *   value          { lat, lng, address, line, city, area } or null. address is the full text shown in the
 *                  search box; line is the street and area only (what a company address saves); city apart.
 *   onChange       (next) => void, next in the same shape. Called on a picked result, and on a map click or
 *                  pin drag: first the new point with the old address, then again once its address is found
 *                  (or with the coordinates as the address when there is none).
 *   country        the company country (English name or ISO code): search results stay inside it, and with
 *                  no point yet the map opens on its main city (or its outline).
 *   label          text of the field's <label>. Leave it out and label the search box yourself (inputId).
 *   inputId        id of the search box (one is made up when left out).
 *   height         map height in px (default 200; at most 170 on short screens).
 *   disabled       no typing and no picking; the map still pans and zooms.
 *   onResolving    (busy) => void: true while the address of a point is looked up, false when done. Do not
 *                  save meanwhile (the address is not in value yet). Also false on unmount while busy.
 *   autoFocus      focus the search box on mount.
 *   query, onQueryChange
 *                  optional: keep the search text outside, so half typed text survives an unmount (the popup
 *                  between steps). Left out, the picker keeps it and shows value.address when that changes.
 *   invalid, describedBy
 *                  optional: the parent's error about the place (aria-invalid, and the id of its message).
 *
 * Keyboard: arrows move through the results; Enter picks the highlighted result or searches now, and always
 * calls preventDefault (it never submits a form or presses a dialog's primary button); Escape with the list
 * open only closes the list, with preventDefault (a dialog around it stays open).
 * A point set from outside (a saved point that arrives late, another record) flies the map there.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Search, MapPin, Xmark, WarningCircle } from 'iconoir-react';
import { validGPS, num, cityCenter } from '../livemap/geo';
import { normalizeCountry } from '../../lib/regions';
import { coordsText, countryInfo, countryView, reverseLookup, searchPlaces } from './placeSearch';
import './PlacePicker.css';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
/* Where the small map opens before the company's country is found (the Gulf, wide) */
const FALLBACK_CENTER = [25.2048, 55.2708];
const FALLBACK_ZOOM = 4;
const POINT_ZOOM = 16;
const SEARCH_DELAY_MS = 400;

/* The pin: a coral drop with a white dot (an SVG string, no image files) */
const PIN_ICON = L.divIcon({
  className: 'pp-pin',
  html: '<svg width="32" height="42" viewBox="0 0 32 42" aria-hidden="true" focusable="false">'
    + '<path d="M16 40C16 40 29 26.6 29 16A13 13 0 0 0 3 16C3 26.6 16 40 16 40Z" fill="#cf3f26" stroke="#ffffff" stroke-width="2.5"/>'
    + '<circle cx="16" cy="16" r="5" fill="#ffffff"/></svg>',
  iconSize: [32, 42],
  iconAnchor: [16, 40],
});

function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/* A value in the shape onChange sends */
const asValue = (v) => {
  const ok = validGPS(v?.lat, v?.lng);
  return {
    lat: ok ? num(v.lat) : null,
    lng: ok ? num(v.lng) : null,
    address: v?.address || '',
    line: v?.line || '',
    city: v?.city || '',
    area: v?.area || '',
  };
};

/* ── Small map pieces ─────────────────────────────────────────────── */
function MapClicks({ onPick }) {
  useMapEvents({
    click: (e) => { if (onPick) onPick(e.latlng.lat, e.latlng.lng, e.target.getZoom()); },
  });
  return null;
}

function MapDriver({ fly, view }) {
  const map = useMap();

  // The box around the map may animate in or change size (the popup's steps, a form): keep the tiles in place
  useEffect(() => {
    const el = map.getContainer();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(el);
    }
    const timer = setTimeout(() => map.invalidateSize(), 260);
    return () => { if (ro) ro.disconnect(); clearTimeout(timer); };
  }, [map]);

  useEffect(() => {
    if (!fly) return;
    const zoom = fly.zoom ?? Math.max(map.getZoom(), POINT_ZOOM);
    if (reducedMotion()) map.setView([fly.lat, fly.lng], zoom);
    else map.flyTo([fly.lat, fly.lng], zoom, { duration: 0.8 });
  }, [fly, map]);

  useEffect(() => {
    if (!view) return;
    if (view.bounds) map.fitBounds(view.bounds, { padding: [12, 12], maxZoom: 11, animate: false });
    else if (view.center) map.setView(view.center, view.zoom || 6, { animate: false });
  }, [view, map]);

  return null;
}

/* ── The picker ──────────────────────────────────────────────────── */
export default function PlacePicker({
  value = null,
  onChange,
  country = '',
  label,
  inputId,
  height = 200,
  disabled = false,
  onResolving,
  autoFocus = false,
  query,
  onQueryChange,
  invalid = false,
  describedBy,
}) {
  const { t } = useTranslation();
  // 'UAE' (the default of companies that never saved Settings) matches no list by itself
  const info = useMemo(() => countryInfo(normalizeCountry(String(country || '').trim())), [country]);
  const hasPoint = validGPS(value?.lat, value?.lng);
  const lat = hasPoint ? num(value.lat) : null;
  const lng = hasPoint ? num(value.lng) : null;
  const baseId = useId();
  const searchId = inputId || `${baseId}-search`;
  const listId = `${baseId}-list`;

  // The search text: the parent's (query + onQueryChange), else the picker's own
  const controlled = typeof query === 'string';
  const [ownQuery, setOwnQuery] = useState(() => value?.address || '');
  const text = controlled ? query : ownQuery;

  const [search, setSearch] = useState({ status: 'idle', results: [] }); // idle | loading | done | empty | error
  const [listOpen, setListOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [resolving, setResolvingState] = useState(false);
  const [fly, setFly] = useState(null);
  const [view, setView] = useState(null);

  const inputRef = useRef(null);
  const searchTimer = useRef(0);
  const searchAbort = useRef(null);
  const reverseAbort = useRef(null);
  const hasPointRef = useRef(hasPoint);
  hasPointRef.current = hasPoint;
  // The latest props, for the lookups that finish later
  const latest = useRef(null);
  latest.current = { value, onChange, onQueryChange, onResolving, controlled };
  // The map's first view: the saved point, or the wide fallback until the country is found
  // ...or the country's main city at street level, so a click drops the pin close to the right place
  // (by name, or by the name an ISO code stands for)
  const city = cityCenter(country) || cityCenter(info.name);
  const firstView = useRef(hasPoint ? { center: [lat, lng], zoom: POINT_ZOOM - 1 }
    : city ? { center: city, zoom: 11 } : { center: FALLBACK_CENTER, zoom: FALLBACK_ZOOM });
  // The point the map last went to for the value (the picker's own picks included)
  const shown = useRef(hasPoint ? [lat, lng] : null);
  // What onResolving last heard
  const reported = useRef(false);

  useEffect(() => () => {
    clearTimeout(searchTimer.current);
    searchAbort.current?.abort();
    reverseAbort.current?.abort();
    if (reported.current) {
      reported.current = false;
      latest.current.onResolving?.(false);
    }
  }, []);

  const setResolving = useCallback((on) => {
    setResolvingState(on);
    if (reported.current === on) return;
    reported.current = on;
    latest.current.onResolving?.(on);
  }, []);

  const setText = useCallback((v) => {
    if (latest.current.controlled) latest.current.onQueryChange?.(v);
    else setOwnQuery(v);
  }, []);

  const emit = useCallback((next) => {
    shown.current = [next.lat, next.lng];
    latest.current.onChange?.(next);
  }, []);

  // The picker's own search text follows the value's address when that changes
  const address = value?.address || '';
  const seenAddress = useRef(address);
  useEffect(() => {
    if (seenAddress.current === address) return;
    seenAddress.current = address;
    if (!controlled) setOwnQuery(address);
  }, [address, controlled]);

  // Open the map on the company's country when there is no point yet (the country may come after the map
  // opened: then go to its main city, as the first view would have)
  useEffect(() => {
    if (hasPointRef.current || !info.name) return undefined;
    const near = cityCenter(country) || cityCenter(info.name);
    if (near) {
      if (near !== firstView.current.center) setView({ center: near, zoom: 11 });
      return undefined;
    }
    const ac = new AbortController();
    countryView(info, ac.signal)
      .then((v) => { if (!ac.signal.aborted && v && !hasPointRef.current) setView(v); })
      .catch(() => { /* the wide view stays; search still works */ });
    return () => ac.abort();
  }, [info.iso, info.name]); // eslint-disable-line react-hooks/exhaustive-deps

  // A point set from outside (a saved point that arrived after the map opened, another record): fly there.
  // Close enough counts as the same point, so a parent that rounds the picker's own pick does not move the map.
  // An address lookup still running for the picker's last point stops, so it cannot overwrite the new value.
  useEffect(() => {
    const s = shown.current;
    if (hasPoint && s && Math.abs(s[0] - lat) < 1e-6 && Math.abs(s[1] - lng) < 1e-6) return;
    if (!hasPoint && !s) return;
    reverseAbort.current?.abort();
    setResolving(false);
    shown.current = hasPoint ? [lat, lng] : null;
    if (hasPoint) setFly({ lat, lng, zoom: POINT_ZOOM - 1 });
  }, [lat, lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the highlighted result in view
  useEffect(() => {
    if (active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId]);

  /* Address search */
  const runSearch = useCallback((q0, immediate = false) => {
    clearTimeout(searchTimer.current);
    searchAbort.current?.abort();
    const q = String(q0 || '').trim();
    if (q.length < 3) {
      setSearch({ status: 'idle', results: [] });
      setActive(-1);
      setListOpen(false);
      return;
    }
    setSearch(s => ({ status: 'loading', results: s.results }));
    setListOpen(true);
    searchTimer.current = setTimeout(() => {
      const ac = new AbortController();
      searchAbort.current = ac;
      searchPlaces(q, info.iso, ac.signal)
        .then((results) => {
          if (ac.signal.aborted) return;
          setSearch({ status: results.length ? 'done' : 'empty', results });
          setActive(results.length ? 0 : -1);
        })
        .catch(() => {
          if (ac.signal.aborted) return;
          setSearch({ status: 'error', results: [] });
          setActive(-1);
        });
    }, immediate ? 0 : SEARCH_DELAY_MS);
  }, [info.iso]);

  /* A point from the map (click or drag): set it, then look up its address */
  const pickPoint = useCallback((la, lo, zoom) => {
    emit({ ...asValue(latest.current.value), lat: la, lng: lo });
    if (Number.isFinite(zoom) && zoom < 14) setFly({ lat: la, lng: lo, zoom: POINT_ZOOM });
    reverseAbort.current?.abort();
    const ac = new AbortController();
    reverseAbort.current = ac;
    setResolving(true);
    reverseLookup(la, lo, ac.signal)
      .then((found) => {
        if (ac.signal.aborted) return;
        emit({ ...asValue(latest.current.value), lat: la, lng: lo, address: found.address, line: found.line, city: found.city, area: found.area });
        setText(found.address);
      })
      .catch(() => {
        if (ac.signal.aborted) return;
        // No address for this point (or the lookup is down): keep the coordinates as the address line
        const coords = coordsText(la, lo);
        emit({ ...asValue(latest.current.value), lat: la, lng: lo, address: coords, line: '', city: '', area: '' });
        setText(coords);
      })
      .finally(() => { if (!ac.signal.aborted) setResolving(false); });
  }, [emit, setText, setResolving]);

  const pickResult = (r) => {
    if (!r) return;
    reverseAbort.current?.abort();
    setResolving(false);
    emit({ lat: r.lat, lng: r.lng, address: r.address, line: r.line, city: r.city, area: r.area });
    setText(r.address);
    setListOpen(false);
    setFly({ lat: r.lat, lng: r.lng, zoom: POINT_ZOOM });
  };

  const markerHandlers = useMemo(() => ({
    dragend: (e) => {
      const ll = e.target.getLatLng();
      pickPoint(ll.lat, ll.lng, null);
    },
  }), [pickPoint]);

  const showList = listOpen && search.status !== 'idle' && !disabled;
  const results = search.results;

  const onInput = (e) => {
    const v = e.target.value;
    setText(v);
    runSearch(v);
  };

  const onKey = (e) => {
    const n = search.status === 'done' ? results.length : 0;
    if (e.key === 'ArrowDown') {
      if (!n) return;
      e.preventDefault();
      setListOpen(true);
      setActive(a => (a + 1) % n);
    } else if (e.key === 'ArrowUp') {
      if (!n) return;
      e.preventDefault();
      setListOpen(true);
      setActive(a => (a <= 0 ? n - 1 : a - 1));
    } else if (e.key === 'Enter') {
      // Enter picks or searches; it never submits the form or the dialog
      e.preventDefault();
      if (showList && n && active >= 0) pickResult(results[active]);
      else runSearch(text, true);
    } else if (e.key === 'Escape' && showList) {
      // Close the list only (preventDefault keeps a dialog around it open)
      e.preventDefault();
      setListOpen(false);
    }
  };

  const clearQuery = () => {
    setText('');
    runSearch('');
    inputRef.current?.focus();
  };

  return (
    <div
      className={`pp${disabled ? ' is-disabled' : ''}`}
      style={{ '--pp-map-h': typeof height === 'number' ? `${height}px` : height }}
    >
      {label ? <label className="pp-label" htmlFor={searchId}>{label}</label> : null}
      <div className="pp-search">
        <span className="pp-search-icon" aria-hidden="true"><Search width={18} height={18} /></span>
        <input
          ref={inputRef}
          id={searchId}
          className="pp-input"
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus || undefined}
          disabled={disabled}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy || undefined}
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && search.status === 'done' && active >= 0 ? `${listId}-${active}` : undefined}
          placeholder={t('firstRun.details.address_placeholder', 'Search a street, area or building')}
          value={text}
          onChange={onInput}
          onKeyDown={onKey}
          onFocus={() => { if (search.status !== 'idle') setListOpen(true); }}
          onBlur={() => setListOpen(false)}
        />
        <span className="pp-search-end">
          {search.status === 'loading' ? (
            <span className="pp-spin" aria-hidden="true" />
          ) : text && !disabled ? (
            <button
              type="button"
              className="pp-clear"
              onMouseDown={(e) => e.preventDefault()}
              onClick={clearQuery}
              aria-label={t('firstRun.details.clear_search', 'Clear search')}
              title={t('firstRun.details.clear_search', 'Clear search')}
            >
              <Xmark width={16} height={16} />
            </button>
          ) : null}
        </span>

        {showList ? (
          <div className="pp-results">
            {search.status === 'done' ? (
              <ul id={listId} role="listbox" aria-label={t('firstRun.details.results_label', 'Places found')} className="pp-results-list">
                {results.map((r, i) => (
                  <li
                    key={r.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={`pp-result${i === active ? ' is-active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pickResult(r)}
                  >
                    <span className="pp-result-icon" aria-hidden="true"><MapPin width={16} height={16} /></span>
                    <span className="pp-result-text">
                      <span className="pp-result-main">{r.main}</span>
                      {r.rest ? <span className="pp-result-sub">{r.rest}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p id={listId} className="pp-results-note" role="status">
                {search.status === 'loading' && (
                  <>
                    <span className="pp-spin" aria-hidden="true" />
                    {t('firstRun.details.searching', 'Searching')}
                  </>
                )}
                {search.status === 'empty' && t('firstRun.details.no_results', 'No places found. Try a street, area or building name.')}
                {search.status === 'error' && (
                  <>
                    <WarningCircle width={16} height={16} aria-hidden="true" />
                    {t('firstRun.details.search_error', 'Address search is not available right now. Click the map to set the point.')}
                  </>
                )}
              </p>
            )}
          </div>
        ) : null}
      </div>

      <div className="pp-mapbox">
        <div className="pp-map" role="group" aria-label={t('firstRun.details.map_label', 'Map of your dispatch point')}>
          <MapContainer
            className="pp-leaflet"
            center={firstView.current.center}
            zoom={firstView.current.zoom}
            zoomControl
            scrollWheelZoom={false}
            attributionControl
          >
            <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
            <MapClicks onPick={disabled ? null : pickPoint} />
            <MapDriver fly={fly} view={view} />
            {hasPoint ? (
              <Marker
                position={[lat, lng]}
                icon={PIN_ICON}
                draggable={!disabled}
                keyboard={false}
                eventHandlers={markerHandlers}
              />
            ) : null}
          </MapContainer>
        </div>
        {!disabled ? (
          <div className="pp-map-hint" aria-hidden="true">
            <span className="pp-map-hint-pill">
              {resolving ? (
                <>
                  <span className="pp-spin pp-spin--sm" />
                  {t('firstRun.details.finding', 'Finding the address')}
                </>
              ) : hasPoint
                ? t('firstRun.details.hint_drag', 'Drag the pin to the exact spot')
                : t('firstRun.details.hint_empty', 'Click the map to drop the pin')}
            </span>
          </div>
        ) : null}
        <span className="pp-sr" role="status">
          {resolving ? t('firstRun.details.finding', 'Finding the address') : ''}
        </span>
      </div>
    </div>
  );
}
