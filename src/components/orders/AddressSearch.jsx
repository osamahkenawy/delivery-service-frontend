/**
 * AddressSearch: the order forms' address box (moved out of pages/Orders.jsx in release 1.3, so the New order
 * sheet, Many orders and the upload window share it), and geocodeAddress, one address to a pin for an upload.
 */
import { useState, useEffect, useRef, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'iconoir-react';
import { AuthContext } from '../../context/AuthContext';
import { PHONE_CODES } from '../PhoneInput';
import { getCountryCenter, countryDisplayName, placeCountry, placeParts } from '../../lib/regions';
import useZoneCountries from '../../hooks/useZoneCountries';
import { addressPartsFromOsm, samePlace } from '../../lib/address';

/* tenant.country ('United Arab Emirates' / DB default 'UAE' / 'AE') → ISO-2 for the geocoder filter */
export const countryIso = (country) => {
  const c = (country || '').trim().toLowerCase();
  if (!c) return '';
  if (c === 'uae') return 'ae';
  const hit = PHONE_CODES.find(p => p.iso?.toLowerCase() === c || p.name?.toLowerCase() === c);
  return hit?.iso?.toLowerCase() || '';
};

/* The area (district, suburb) of a Photon result: its district or locality, or the result itself when it is one;
   none when it only repeats the city (Nov 16 2026: the New order sheet's Area follows the place picked) */
const AREA_KINDS = ['suburb', 'neighbourhood', 'quarter', 'city_district', 'district', 'borough', 'locality'];
const photonArea = (p) => {
  const area = p.district || p.locality || (p.osm_key === 'place' && AREA_KINDS.includes(p.osm_value) ? p.name : '') || '';
  return samePlace(area, p.city) ? '' : area;
};

/* Photon feature → the Nominatim shape used below, with its country code */
const photonToPlace = (f) => {
  const p = f.properties || {};
  const parts = [p.name, [p.housenumber, p.street].filter(Boolean).join(' '), p.district, p.city, p.state, p.country]
    .filter((v, i, a) => v && a.indexOf(v) === i);
  return { lat: f.geometry?.coordinates?.[1], lon: f.geometry?.coordinates?.[0], display_name: parts.join(', '),
    cc: String(p.countrycode || '').toLowerCase(),
    // The place's country and parts, for the order's region (Nov 13 2026)
    place: placeCountry({ country_code: p.countrycode, country: p.country }), parts: placeParts(p), area: photonArea(p) };
};

/* Results in the order of these country codes (the sort is stable: each country keeps the geocoder's ranking) */
const byCountry = (list, codes) => [...list].sort((a, b) => codes.indexOf(a.cc) - codes.indexOf(b.cc));

/* Words of a place, lower case without accents ('Breë Street' → bree, street) */
const placeWords = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/* Does the place match most of the words typed? Photon also returns loose matches ('Rand City Mall' for
   'Al Barsha Mall'), left out of the zone countries' group. Latin words of 3+ characters count. */
const matchesTyped = (val, place) => {
  const typed = placeWords(val).filter(w => w.length >= 3 && /^[a-z0-9]+$/.test(w) && /[a-z]/.test(w));
  if (!typed.length) return true;
  const words = placeWords(place.display_name);
  return typed.filter(w => words.some(x => x.startsWith(w))).length * 2 > typed.length;
};

/* Address search — suggestions while typing come from Photon (OSM data, built for
   search-as-you-type), biased towards the tenant's location. Nominatim's usage policy rules
   out autocomplete and allows at most 1 request/s, so it is only queried when the user
   presses Enter. Both search the tenant's country first, then the other countries the account
   has active zones in (a UAE company with a Cape Town zone also finds Cape Town addresses),
   shown as a second group under the country's name. */
export default function AddressSearch({ onSelect, label, placeholder, zones }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext);
  const [q, setQ]         = useState('');
  const [results, setRes] = useState([]);
  const [open, setOpen]   = useState(false);
  const [status, setStatus] = useState(''); // '' | 'loading' | 'empty_suggest' (Photon) | 'empty' (Nominatim)
  const ref               = useRef(null);
  const timer             = useRef(null);
  const reqId             = useRef(0);
  const lastNominatim     = useRef(0);

  const cc = countryIso(tenant?.country);
  const home = getCountryCenter(tenant?.country, tenant?.company_lat, tenant?.company_lng);
  const zoneCountries = useZoneCountries(zones, home);
  // Without an account country the search already covers everywhere
  const others = cc ? zoneCountries.filter(z => z.code !== cc).slice(0, 5) : [];
  // Read when a search runs: the zone countries can come in after the keystroke that scheduled it
  const scope = useRef(null);
  scope.current = { cc, home, others };

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const photon = async (val, codes, [lat, lon], limit) => {
    try {
      const filter = codes.map(c => `&countrycode=${c.toUpperCase()}`).join('');
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(val)}&limit=${limit}&lang=en&lat=${lat}&lon=${lon}${filter}`);
      const json = r.ok ? await r.json() : {};
      return (json.features || []).map(photonToPlace).filter(p => !codes.length || codes.includes(p.cc));
    } catch { return []; }
  };
  const nominatim = async (val, codes) => {
    lastNominatim.current = Date.now();
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&q=${encodeURIComponent(val)}${codes.length ? `&countrycodes=${codes.join(',')}` : ''}&limit=5`);
      const json = r.ok ? await r.json() : [];
      return Array.isArray(json) ? json.map(x => ({ ...x, cc: String(x.address?.country_code || '').toLowerCase(),
        place: placeCountry(x.address), parts: placeParts(x.address), area: addressPartsFromOsm(x.address, x.display_name).area })) : [];
    } catch { return []; }
  };

  const runSearch = async (val, provider) => {
    const id = ++reqId.current;
    const { cc, home, others } = scope.current;
    const own = cc ? [cc] : [];
    const far = others.map(o => o.code);
    setStatus('loading'); setOpen(true);
    let data;
    if (provider === 'nominatim') {
      data = await nominatim(val, own);
      if (far.length && id === reqId.current) {
        // One Nominatim request a second: the account's own results show now, the zone countries' follow
        setRes(data); if (data.length) setStatus('');
        await new Promise(r => setTimeout(r, Math.max(0, lastNominatim.current + 1100 - Date.now())));
        if (id !== reqId.current) return;
        data = [...data, ...byCountry(await nominatim(val, far), far)];
      }
    } else {
      // The zone countries' search is biased towards a zone there (Cape Town's Main Road before Durban's)
      const [mine, more] = await Promise.all([
        photon(val, own, home, 15),
        far.length ? photon(val, far, [others[0].lat, others[0].lng], 10) : [],
      ]);
      data = [...mine.slice(0, 5), ...byCountry(more.filter(p => matchesTyped(val, p)), far).slice(0, 5)];
    }
    if (id !== reqId.current) return; // a newer query superseded this one
    setRes(data); setOpen(true);
    setStatus(data.length ? '' : provider === 'nominatim' ? 'empty' : 'empty_suggest');
  };

  // On a first visit the zone countries are looked up in the background: search again when they come in
  const farKey = others.map(o => o.code).join(',');
  useEffect(() => {
    if (!farKey || !open || q.trim().length < 3) return;
    clearTimeout(timer.current);
    runSearch(q, 'photon');
  }, [farKey]);

  const search = (val) => {
    setQ(val);
    clearTimeout(timer.current);
    if (val.trim().length < 3) { reqId.current++; setRes([]); setStatus(''); return; }
    timer.current = setTimeout(() => runSearch(val, 'photon'), 500);
  };

  // Enter = one full Nominatim search (never more than one a second)
  const handleKeyDown = (e) => {
    // Esc closes the suggestion list only (preventDefault keeps the wizard open)
    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault(); // don't submit the order form
    if (q.trim().length < 3 || Date.now() - lastNominatim.current < 1000) return;
    clearTimeout(timer.current);
    runSearch(q, 'nominatim');
  };

  const pick = (r) => {
    // place and parts (the country and its divisions, when the geocoder gave them) fill the order's region, area its Area
    onSelect({ lat: r.lat, lng: r.lon, display: r.display_name, place: r.place || null, parts: r.parts || null, area: r.area || '' });
    setQ(r.display_name.split(',')[0]);
    setOpen(false);
  };

  const option = (r, i) => (
    <button type="button" role="option" aria-selected="false" key={i} className="ow-suggest-item" onClick={() => pick(r)}>
      <div className="ow-suggest-main">{r.display_name.split(',')[0]}</div>
      <div className="ow-suggest-sub">{r.display_name.split(',').slice(1, 3).join(',')}</div>
    </button>
  );
  // Results from outside the account's country: one group per country, under its name
  const groups = [];
  if (cc && results.some(r => r.cc !== cc)) {
    results.forEach((r, i) => {
      const g = groups[groups.length - 1];
      if (g?.cc === r.cc) g.items.push([r, i]);
      else groups.push({ cc: r.cc, name: r.cc ? countryDisplayName(r.cc.toUpperCase(), i18n.language, r.cc.toUpperCase()) : '', items: [[r, i]] });
    });
  }

  return (
    <div ref={ref} className="ow-search">
      {label && <label className="ow-label">{label}</label>}
      <div className="ow-iw">
        <span className="ow-iw-icon"><Search width={17} height={17} /></span>
        <input className="ow-input" value={q} onChange={e=>search(e.target.value)} onKeyDown={handleKeyDown}
          onFocus={()=>(results.length || status) && setOpen(true)} autoComplete="off"
          role="combobox" aria-expanded={open && results.length > 0} aria-autocomplete="list"
          aria-label={label || t('orders.form.search_address')}
          placeholder={placeholder || t('orders.wizard.search_placeholder', 'Search for a building, street or area')} />
      </div>
      {open && results.length === 0 && status && (
        <div className="ow-suggest" role="status">
          <div className="ow-suggest-note">
            {status === 'loading' ? t('common.loading')
              : status === 'empty_suggest' ? t('addMerchant.address_none_typing', 'No suggestions. Press Enter to search, or drop a pin on the map.')
              : t('addMerchant.address_none_found', 'No matching address found. Drop a pin on the map instead.')}
          </div>
        </div>
      )}
      {open && results.length > 0 && (
        <div className="ow-suggest" role="listbox">
          {groups.length ? groups.map(g => (
            <div key={g.cc} role="group" aria-label={g.name || undefined}>
              {g.name && <div className="ow-suggest-group" aria-hidden="true">{g.name}</div>}
              {g.items.map(([r, i]) => option(r, i))}
            </div>
          )) : results.map(option)}
          <span className="ow-suggest-attr">
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
          </span>
        </div>
      )}
    </div>
  );
}

/* One address → { lat, lng, display } or null, for an upload: Photon (OSM data), in the company's country,
   near its office. Nominatim's policy (one request a second, no bulk) rules it out here. */
const geoCache = new Map();
export async function geocodeAddress(text, { country, lat, lng } = {}) {
  const q = String(text || '').trim();
  if (q.length < 3) return null;
  const cc = countryIso(country);
  const key = `${cc}|${q.toLowerCase()}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const [hl, hn] = getCountryCenter(country, lat, lng) || [];
  let place = null;
  try {
    const near = Number.isFinite(hl) && Number.isFinite(hn) ? `&lat=${hl}&lon=${hn}` : '';
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=3&lang=en${near}${cc ? `&countrycode=${cc.toUpperCase()}` : ''}`);
    const json = r.ok ? await r.json() : {};
    const hit = (json.features || []).map(photonToPlace).find(p => !cc || p.cc === cc);
    if (hit && Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lon))) place = { lat: Number(hit.lat), lng: Number(hit.lon), display: hit.display_name };
  } catch { return null; } // a network failure is not "not found": not cached
  geoCache.set(key, place);
  return place;
}
