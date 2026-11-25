/**
 * zoneSearch: the zone search of a shipper's prices (Nov 23 2026, owner: "Filter by zone"), shared by the Delivery fees
 * for this shipper dialog (pages/Clients.jsx MerchantFeesDialog) and the shipper's Prices tab table
 * (components/merchants/MerchantPrices.jsx).
 *
 * A zone is found by its name, city and region (emirate), with the region's Arabic name and its short name (RAK, UAQ,
 * AUH, DXB, SHJ) whatever the UI language, so دبي and Dubai find the same zones. Text is folded like the order sheet's
 * zone picker (foldText: case, accents, Arabic marks and letter forms) and punctuation counts as a space.
 * Every typed word must START a word of the zone, also after the Arabic article (برشا finds البرشاء); typed without
 * spaces it may also start at any of its words ("albarsha" finds Al Barsha). Matching inside words was too loose:
 * "al ain" found Umm Al Quwain.
 *
 * The prices endpoints give zone names only, so region and city come from GET /zones (useZonePlaces); when that can't
 * be read (a role without /zones) the search uses the name alone.
 */
import { useEffect, useState } from 'react';
import api from './api';
import { foldText } from '../components/orders/ZonePicker';
import { regionDisplayName } from './regions';

export const zoneSearchKey = (s) => foldText(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const AL = String.fromCharCode(0x0627, 0x0644); // the Arabic article
const wordStarts = (kw, w) => kw.startsWith(w) || (kw.startsWith(AL) && kw.slice(2).startsWith(w));
// Also the run sheet's order search (components/run-sheet/runSheetSearch.js)
export const typedWordFits = (kws, w) => kws.some(kw => wordStarts(kw, w) || (w.length > 2 && w.startsWith(AL) && wordStarts(kw, w.slice(2))));
// The short names people type for these regions
const REGION_SHORT = { 'Abu Dhabi': 'auh', Dubai: 'dxb', Sharjah: 'shj', 'Ras Al Khaimah': 'rak', 'Umm Al Quwain': 'uaq' };

// A zone's search words from its name and place ({ emirate, city } from useZonePlaces)
export function zoneWords(name, place) {
  const p = place || {};
  const text = [name, p.city, p.emirate, p.emirate && regionDisplayName(p.emirate, 'ar'), REGION_SHORT[p.emirate]];
  return zoneSearchKey(text.filter(Boolean).join(' ')).split(' ');
}

// The typed search as a test on a zone's words; null when nothing is typed (show every zone)
export function zoneMatcher(search) {
  const q = zoneSearchKey(search);
  if (!q) return null;
  const words = q.split(' ');
  const joined = q.replace(/ /g, '');
  return (kws) => words.every(w => typedWordFits(kws, w)) || kws.some((_, i) => kws.slice(i).join('').startsWith(joined));
}

// The zone's region to show under its name, in the UI language; '' when unknown or the name already says it
export function regionUnder(name, place, lang) {
  if (!place?.emirate) return '';
  const region = regionDisplayName(place.emirate, lang);
  const n = foldText(name);
  return n.includes(foldText(place.emirate)) || n.includes(foldText(region)) ? '' : region;
}

// A typed search inside a sentence keeps its own direction (first strong isolate)
export const isolate = (s) => `${String.fromCharCode(0x2068)}${s}${String.fromCharCode(0x2069)}`;

// zone id → { emirate, city } for this company's zones, read once per mount; {} until loaded or when not allowed
export function useZonePlaces() {
  const [places, setPlaces] = useState({});
  useEffect(() => {
    let live = true;
    api.get('/zones').then(r => {
      if (live && r?.success && Array.isArray(r.data)) setPlaces(Object.fromEntries(r.data.map(z => [z.id, { emirate: z.emirate || '', city: z.city || '' }])));
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  return places;
}
