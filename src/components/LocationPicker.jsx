import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import { MapPin, Xmark } from 'iconoir-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { placeCountry } from '../lib/regions';

/* ── Modern minimal map markers ──────────────────────────────── */
const createSvgIcon = (color = '#f2421b', glyph = 'P', size = 28, isText = true) => {
  const r = size / 2;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size + 8}" height="${size + 14}" viewBox="0 0 ${size + 8} ${size + 14}">
      <defs>
        <filter id="ms${glyph}" x="-30%" y="-20%" width="160%" height="160%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="2" flood-color="rgba(0,0,0,0.25)"/>
        </filter>
      </defs>
      <polygon points="${(size + 8) / 2},${size + 10} ${(size + 8) / 2 - 4},${size - 1} ${(size + 8) / 2 + 4},${size - 1}" fill="${color}" />
      <circle cx="${(size + 8) / 2}" cy="${r + 2}" r="${r}" fill="${color}" stroke="#fff" stroke-width="2.5" filter="url(#ms${glyph})"/>
      <text x="${(size + 8) / 2}" y="${r + 3}" font-size="${isText ? 11 : 10}" font-weight="700" font-family="system-ui,-apple-system,sans-serif" text-anchor="middle" dominant-baseline="middle" fill="#fff">${glyph}</text>
    </svg>`;
  return L.divIcon({
    html: svg,
    iconSize: [size + 8, size + 14],
    iconAnchor: [(size + 8) / 2, size + 10],
    popupAnchor: [0, -(size + 2)],
    className: 'custom-map-marker',
  });
};

export const MARKER_ICONS = {
  delivery:  createSvgIcon('#ef4444', 'D', 28),
  pickup:    createSvgIcon('#1e40af', 'P', 28),
  driver:    createSvgIcon('#16a34a', 'Dr', 28),
  zone:      createSvgIcon('#2563eb', 'Z', 26),
  selected:  createSvgIcon('#f97316', '✓', 30, false),
  order:     createSvgIcon('#7c3aed', 'O', 28),
  warehouse: createSvgIcon('#0891b2', 'W', 28),
  client:    createSvgIcon('#db2777', 'C', 26),
};

/* ── Map click handler ───────────────────────────────────────── */
function ClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick(e.latlng) });
  return null;
}

/* ── Fly-to on coordinate change ─────────────────────────────── */
function FlyTo({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (lat && lng) map.flyTo([lat, lng], Math.max(map.getZoom(), 15), { duration: 0.8 });
  }, [lat, lng, map]);
  return null;
}

/* Nominatim allows one request a second: the search everywhere after an empty one waits for it */
let lastSearchAt = 0;

/* ── Address search with Nominatim ───────────────────────────────
   Limited to countryCode; when nothing matches there it searches everywhere, so an address in
   another country the courier delivers to (a UAE courier's Cape Town zone) can still be found. */
function AddressSearch({ onSelect, countryCode }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);
  const reqRef = useRef(0); // drops an answer that a newer search overtook
  const wrapperRef = useRef(null);

  useEffect(() => {
    const handler = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const search = useCallback((q) => {
    clearTimeout(timerRef.current);
    const id = ++reqRef.current;
    if (!q || q.length < 3) { setResults([]); setLoading(false); return; }
    setLoading(true);
    timerRef.current = setTimeout(async () => {
      const find = async (cc) => {
        lastSearchAt = Date.now();
        const r = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=6${cc ? `&countrycodes=${cc}` : ''}&addressdetails=1`,
          { headers: { 'Accept-Language': 'en' } }
        );
        const data = await r.json();
        return Array.isArray(data) ? data : [];
      };
      try {
        let data = await find(countryCode);
        if (!data.length && countryCode && id === reqRef.current) {
          await new Promise(r => setTimeout(r, Math.max(0, lastSearchAt + 1100 - Date.now())));
          if (id !== reqRef.current) return;
          data = await find('');
        }
        if (id !== reqRef.current) return;
        setResults(data);
        setOpen(data.length > 0);
      } catch { if (id === reqRef.current) setResults([]); }
      finally { if (id === reqRef.current) setLoading(false); }
    }, 350);
  }, [countryCode]);

  const handleSelect = (item) => {
    setQuery(item.display_name);
    setOpen(false);
    onSelect({
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      address: item.display_name,
      place: placeCountry(item.address),
      state: item.address?.state || '',
      city: item.address?.city || item.address?.town || item.address?.county || '',
    });
  };

  return (
    <div className="location-search-wrapper" ref={wrapperRef}>
      <div className="location-search-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={e => { setQuery(e.target.value); search(e.target.value); }}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder={t('locationPicker.search', 'Search address, area, building…')}
          className="location-search-input"
        />
        {loading && <span className="location-search-spinner" />}
        {query && !loading && (
          <button type="button" className="location-search-clear" aria-label={t('locationPicker.clear_search', 'Clear the search')} onClick={() => { setQuery(''); setResults([]); setOpen(false); }}><Xmark width={14} height={14} /></button>
        )}
      </div>
      {open && results.length > 0 && (
        <ul className="location-search-results">
          {results.map((item, i) => (
            <li key={i} onClick={() => handleSelect(item)} className="location-search-item">
              <span className="location-search-icon"><MapPin width={14} height={14} /></span>
              <div>
                <div className="location-search-name">{item.display_name.split(',').slice(0, 3).join(', ')}</div>
                <div className="location-search-detail">{item.display_name}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── Reverse geocode: the address line, and Nominatim's address parts (null when the lookup fails) ── */
async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1`,
      { headers: { 'Accept-Language': 'en' } }
    );
    const data = await r.json();
    return { display: data.display_name || `${lat.toFixed(6)}, ${lng.toFixed(6)}`, details: data.address || null };
  } catch {
    return { display: `${lat.toFixed(6)}, ${lng.toFixed(6)}`, details: null };
  }
}

/* ══════════════════════════════════════════════════════════════
   LocationPicker — interactive map with pin + address search
   Props:
     lat, lng         — current coordinates
     address          — current address string
     onChange({lat, lng, address, place, state}) — callback on change. place = the pin's country
                        ({ code: 'ZA', name: 'South Africa' }, null when unknown or cleared), state =
                        the geocoder's region ('Western Cape'), so a form can follow where the pin is
     height           — map height (default 280)
     markerType       — key from MARKER_ICONS (default 'delivery')
     placeholder      — input placeholder
     readOnly         — disable interactions
     countryCode      — ISO-2 searched first, everywhere when nothing matches there (default 'ae'; '' = everywhere)
     defaultCenter    — [lat, lng] the map opens on before a pin is set (default Dubai)
   ══════════════════════════════════════════════════════════════ */
export default function LocationPicker({
  lat, lng, address = '',
  onChange, height = 280, markerType = 'delivery',
  placeholder, readOnly = false,
  countryCode = 'ae', defaultCenter = [25.2048, 55.2708],
}) {
  const { t } = useTranslation();
  const hasCoords = lat && lng && !isNaN(lat) && !isNaN(lng);
  const center = hasCoords ? [parseFloat(lat), parseFloat(lng)] : defaultCenter;
  const icon = MARKER_ICONS[markerType] || MARKER_ICONS.delivery;

  const handleMapClick = async (latlng) => {
    if (readOnly) return;
    const { display, details } = await reverseGeocode(latlng.lat, latlng.lng);
    onChange?.({ lat: latlng.lat, lng: latlng.lng, address: display, place: placeCountry(details), state: details?.state || '',
      city: details?.city || details?.town || details?.county || '' });
  };

  const handleSearch = (result) => {
    onChange?.(result);
  };

  return (
    <div className="location-picker">
      {!readOnly && (
        <AddressSearch onSelect={handleSearch} countryCode={countryCode} />
      )}
      <div className="location-picker-map" style={{ height }}>
        <MapContainer
          center={center}
          zoom={hasCoords ? 15 : 10}
          style={{ height: '100%', width: '100%', borderRadius: 10, zIndex: 1 }}
          scrollWheelZoom={true}
          attributionControl={false}
        >
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; OpenStreetMap'
          />
          {!readOnly && <ClickHandler onClick={handleMapClick} />}
          <FlyTo lat={hasCoords ? parseFloat(lat) : null} lng={hasCoords ? parseFloat(lng) : null} />
          {hasCoords && (
            <Marker position={[parseFloat(lat), parseFloat(lng)]} icon={icon} />
          )}
        </MapContainer>
        {!hasCoords && !readOnly && (
          <div className="location-picker-hint">
            {t('locationPicker.hint', 'Click on the map or search to set the location')}
          </div>
        )}
      </div>
      {hasCoords && (
        <div className="location-picker-coords">
          <span dir="ltr"><MapPin width={12} height={12} /> {parseFloat(lat).toFixed(6)}, {parseFloat(lng).toFixed(6)}</span>
          {!readOnly && (
            <button type="button" className="location-picker-clear" onClick={() => onChange?.({ lat: '', lng: '', address: '' })}>
              {t('locationPicker.clear', 'Clear')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
