/**
 * Address lookups for PlacePicker (OpenStreetMap Nominatim): the search list, the address of a point
 * on the map, and the outline of the company's country. Every lookup takes an AbortSignal (a newer
 * request takes over) and gives up after 8 seconds.
 */
import { PHONE_CODES } from '../PhoneInput';
import { ACCOUNT_COUNTRIES } from '../../lib/accountCountries';
import { addressPartsFromOsm, cleanAddress } from '../../lib/address';
import { validGPS, num } from '../livemap/geo';

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const LOOKUP_TIMEOUT_MS = 8000;

/** A point as text ("25.204800, 55.270800"): the address of a point that has none */
export const coordsText = (lat, lng) => `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;

/* ISO code (lower case, for Nominatim's countrycodes) and English name of the account's country.
   tenants.country stores the English name; a two letter code is accepted too. */
export function countryInfo(country) {
  const raw = String(country || '').trim();
  if (!raw) return { iso: '', name: '' };
  const lower = raw.toLowerCase();
  const acc = ACCOUNT_COUNTRIES.find(c => c.name.toLowerCase() === lower || c.code.toLowerCase() === lower);
  if (acc) return { iso: acc.code.toLowerCase(), name: acc.name };
  const listed = PHONE_CODES.find(c => (c.name || '').toLowerCase() === lower || (c.iso || '').toLowerCase() === lower);
  if (listed?.iso) return { iso: listed.iso.toLowerCase(), name: listed.name || raw };
  return { iso: /^[a-z]{2}$/.test(lower) ? lower : '', name: raw };
}

/* fetch + JSON with a time limit. `signal` aborts it from outside (a newer request took over). */
function fetchJson(url, signal) {
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (signal) {
    if (signal.aborted) ac.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ac.abort(), LOOKUP_TIMEOUT_MS);
  return fetch(url, { signal: ac.signal, headers: { 'Accept-Language': 'en' } })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .finally(() => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    });
}

/* What is saved as a company address: street and area only. The order form adds the city and the
   country itself, so the full search text would repeat them ("Business Bay, Dubai, …, Dubai, UAE"). */
function streetLine(osm, first) {
  return [osm.line1, osm.area].filter(Boolean).join(', ') || first || '';
}

/* One search result as the list shows it */
function toPlace(item) {
  const lat = num(item?.lat);
  const lng = num(item?.lon);
  if (!validGPS(lat, lng)) return null;
  const address = cleanAddress(item.display_name || '');
  const parts = address.split(', ');
  const osm = addressPartsFromOsm(item.address, item.display_name);
  return {
    id: String(item.place_id ?? `${lat},${lng}`),
    lat, lng, address,
    main: parts.slice(0, 2).join(', '),
    rest: parts.slice(2).join(', '),
    city: osm.city || '',
    area: osm.area || '',
    line: streetLine(osm, parts[0]),
  };
}

/** Up to 5 places for a search text, inside the country when its ISO code is known */
export async function searchPlaces(q, iso, signal) {
  const data = await fetchJson(
    `${NOMINATIM}/search?format=json&limit=5&addressdetails=1&q=${encodeURIComponent(q)}${iso ? `&countrycodes=${iso}` : ''}`,
    signal,
  );
  return (Array.isArray(data) ? data : []).map(toPlace).filter(Boolean);
}

/** The address of a point: { address, line, city, area }. Throws when there is none. */
export async function reverseLookup(lat, lng, signal) {
  const data = await fetchJson(`${NOMINATIM}/reverse?format=json&addressdetails=1&lat=${lat}&lon=${lng}`, signal);
  if (!data || data.error || !data.display_name) throw new Error('No address for this point');
  const address = cleanAddress(data.display_name);
  const osm = addressPartsFromOsm(data.address, data.display_name);
  return { address, city: osm.city || '', area: osm.area || '', line: streetLine(osm, address.split(', ')[0]) };
}

/* The country's outline box, to open the small map on the right country (looked up once per country) */
const countryViews = new Map();
export async function countryView({ iso, name }, signal) {
  const key = iso || name.toLowerCase();
  if (countryViews.has(key)) return countryViews.get(key);
  const data = await fetchJson(
    `${NOMINATIM}/search?format=json&limit=1&q=${encodeURIComponent(name)}${iso ? `&countrycodes=${iso}` : ''}`,
    signal,
  );
  const hit = Array.isArray(data) ? data[0] : null;
  let view = null;
  if (Array.isArray(hit?.boundingbox) && hit.boundingbox.length === 4) {
    const [s, n, w, e] = hit.boundingbox.map(Number);
    if ([s, n, w, e].every(Number.isFinite)) view = { bounds: [[s, w], [n, e]] };
  }
  if (!view && validGPS(hit?.lat, hit?.lon)) view = { center: [num(hit.lat), num(hit.lon)], zoom: 6 };
  if (view) countryViews.set(key, view);
  return view;
}
