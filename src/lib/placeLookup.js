/**
 * The place at a map point (Nov 13 2026), for the order's region when the pin is dropped on the map or the address
 * search named no region: OpenStreetMap's reverse lookup in English (the names lib/regions.js lists), one answer per
 * point kept for the session. null when the lookup fails; the form then keeps what it has.
 *
 * Nov 16 2026 (owner: "once i change the dropoff the delivery address and area not changed based on the new location
 * it should reset"): the lookup also gives the point's address line and area, and dropOffAfterPin / dropOffFromLookup
 * below are the drop off rules the New order sheet's stop 1 and its other stops (SheetStop) share.
 */
import { placeCountry, placeParts, regionAfterPlace } from './regions';
import { addressPartsFromOsm, cleanAddress } from './address';
import { distanceM } from './zoneGeo';

const cache = new Map();

/** { place, parts, display, area } at a point: the country, its divisions, the address line and the area (suburb) */
export function reversePlace(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return Promise.resolve(null);
  const key = `${la.toFixed(4)},${ln.toFixed(4)}`;
  if (!cache.has(key)) {
    // Building level (zoom 18): the answer still lists every division above it, for the region
    cache.set(key, fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&zoom=18&accept-language=en&lat=${la}&lon=${ln}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => (d?.address ? {
        place: placeCountry(d.address), parts: placeParts(d.address),
        display: cleanAddress(d.display_name || ''), area: addressPartsFromOsm(d.address, d.display_name).area,
      } : null))
      .catch(() => null)
      .then(v => { if (!v) cache.delete(key); return v; }));
  }
  return cache.get(key);
}

/** A pin closer than this to the last one is the same place, moved to the right door (metres) */
export const SAME_PLACE_M = 200;

const filled = (v) => !!String(v ?? '').trim();
const validPin = (lat, lng) => lat !== '' && lat != null && lng !== '' && lng != null
  && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));

/** Did the pin move to another place: there was a pin, and the new one is more than SAME_PLACE_M away from it */
export function movedToNewPlace(prevLat, prevLng, lat, lng) {
  if (!validPin(prevLat, prevLng) || !validPin(lat, lng)) return false;
  return distanceM(Number(prevLat), Number(prevLng), Number(lat), Number(lng)) > SAME_PLACE_M;
}

/**
 * A drop off after its pin moved: { lat, lng, address, addr_hand, area, area_hand, region, region_auto, region_country }.
 * `prev` is the form's drop off; addr_hand / area_hand mark a value written by hand (typed, or read from a message),
 * region_auto false a region chosen by hand. `pin` is { lat, lng, from: 'search' | 'map', display, area, place, parts }.
 *  - A new place (the pin moved more than SAME_PLACE_M): the address, area and region all follow it, empty until known.
 *  - The first pin, or the same place moved a little: what was written by hand stays. A search result also replaces
 *    what an earlier result or lookup filled in; a pin dragged or tapped keeps it and only fills what is empty.
 * What the search didn't give comes from dropOffFromLookup when the reverse lookup answers.
 */
export function dropOffAfterPin(prev, pin, home) {
  const lat = String(pin.lat), lng = String(pin.lng);
  const moved = movedToNewPlace(prev.lat, prev.lng, lat, lng);
  const keep = (v, hand) => !moved && filled(v) && (!!hand || pin.from === 'map');
  const keepAddr = keep(prev.address, prev.addr_hand);
  const keepArea = keep(prev.area, prev.area_hand);
  const base = moved ? { ...prev, region: '', region_auto: true } : prev;
  return {
    lat, lng,
    address: keepAddr ? prev.address : (pin.display || ''), addr_hand: keepAddr && !!prev.addr_hand,
    area: keepArea ? prev.area : String(pin.area || '').slice(0, 100), area_hand: keepArea && !!prev.area_hand,
    ...regionAfterPlace(base, pin.place || null, pin.parts || null, home),
  };
}

/**
 * The reverse lookup's answer for the pin the drop off still has (`now`, its current values): the address and area
 * only where they are still empty, so anything typed since the pin moved stays; the region as regionAfterPlace says
 * (a region chosen by hand since stays).
 */
export function dropOffFromLookup(now, r, home) {
  if (!r) return {};
  const patch = regionAfterPlace(now, r.place, r.parts, home);
  if (!filled(now.address) && r.display) Object.assign(patch, { address: r.display, addr_hand: false });
  if (!filled(now.area) && r.area) Object.assign(patch, { area: String(r.area).slice(0, 100), area_hand: false });
  return patch;
}
