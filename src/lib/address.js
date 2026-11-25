/**
 * address.js — one address line from the parts the map gives us, each place once.
 *
 * OpenStreetMap often names the same place twice (suburb "Mohammed Bin Zayed City" and city
 * "Mohamed Bin Zayed City"), and the merchant form saved the search result's first two parts as
 * the street and then added the area and city again, so a pickup read
 * "Musaffah Industrial Area, Musaffah, Musaffah Industrial Area, Musaffah".
 */

/* Compare places by their letters: no accents, case, spaces, punctuation or doubled letters */
const placeKey = (s) => String(s ?? '')
  .normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '')
  .replace(/(.)\1+/gu, '$1');

export function samePlace(a, b) {
  const x = placeKey(a);
  return !!x && x === placeKey(b);
}

/** "a, b" from parts (each may itself be "x, y"), dropping empty and repeated places */
export function joinAddress(parts) {
  const out = [];
  for (const part of parts || []) {
    for (const piece of String(part ?? '').split(',')) {
      const v = piece.trim();
      if (v && !out.some(o => samePlace(o, v))) out.push(v);
    }
  }
  return out.join(', ');
}

/** The same address with repeated places removed */
export const cleanAddress = (text) => joinAddress([text]);

/**
 * Street / area / city from a Nominatim result (`address` = addressdetails, `display` = display_name),
 * with the street left empty when it would only repeat the area or city.
 */
export function addressPartsFromOsm(address = {}, display = '') {
  const a = address || {};
  const city = a.city || a.town || a.village || a.municipality || a.state || '';
  let area = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.county || '';
  if (samePlace(area, city)) area = '';
  const street = [a.house_number, a.road].filter(Boolean).join(' ')
    || a.building || a.amenity || a.shop || a.office || a.industrial || a.commercial
    || String(display || '').split(',')[0].trim();
  const line1 = [area, city].some(p => samePlace(p, street)) ? '' : street;
  return { line1, area, city };
}
