/**
 * runSheetSearch: the search of a driver's run sheet (Nov 23 2026, owner: "also in driver run sheet add search filter"),
 * over the orders the Run sheet dialog lists (RunSheetDialog.jsx, GET /run-sheets/preview groups[].orders).
 *
 * An order is found by its order number, tracking number, the shipper's reference, the customer's name and mobile, its
 * area, its group (the zone on a delivery sheet, the shipper on a pickup sheet) and its shipper.
 * Words go as the zone search (lib/zoneSearch.js): folded (case, accents, Arabic marks, letter forms and digits), and
 * every typed word must START a word of the order, also after the Arabic article (برشا finds البرشاء); typed without
 * spaces it may also start at any of its words ("albarsha" finds Al Barsha).
 * Numbers are looser, because people type the end of a number: a typed word with a digit is also found inside the
 * order, tracking or reference number ("1204" and "vel1204" find VEL-1204), and a mobile by its digits, written the
 * local way or the international way ("050 123 4567", "+971 50 123", "00971 50", "4567" and "٠٥٠١٢٣" find
 * +971501234567). Leading zeros are dropped only from a whole phone number (7 digits or more), so "00123" stays an
 * order number.
 */
import { zoneSearchKey, typedWordFits } from '../../lib/zoneSearch';

const digitsOf = (s) => zoneSearchKey(s).replace(/\D/g, '');
const compact = (s) => zoneSearchKey(s).replace(/ /g, '');
// Country codes whose local numbers start with a 0 (UAE, Saudi Arabia, Egypt): +971 50… is 050… at home
const TRUNK_0 = ['971', '966', '20'];

// A mobile's digits in the ways people type them: as saved, without leading zeros, and the local way. Also the Driver
// field's search keys (RunSheetDialog.jsx), so +971 55… finds a driver saved as 055… and the other way round
export function phoneForms(mobile) {
  const d = digitsOf(mobile);
  if (!d) return [];
  const intl = d.startsWith('00') ? d.slice(2) : d;
  const cc = TRUNK_0.find(c => intl.startsWith(c) && intl.length >= c.length + 8);
  // saved the local way (050…): also each international way, since the country isn't saved with it
  const local = /^0[1-9]\d{7,9}$/.test(d) ? TRUNK_0.map(c => c + d.slice(1)) : [];
  return [...new Set([d, intl, d.replace(/^0+/, ''), cc ? `0${intl.slice(cc.length)}` : '', ...local])].filter(Boolean);
}

// Typed digits as a piece of a mobile
function phoneFits(forms, typed) {
  if (!forms.length || typed.length < 3) return false;
  const t = typed.startsWith('00') && typed.length > 8 ? typed.slice(2) : typed;
  if (forms.some(f => f.includes(t))) return true;
  return t.length >= 7 && t.startsWith('0') && forms.some(f => f.includes(t.replace(/^0+/, '')));
}

// An order's search keys, made once per preview: its words, its numbers run together, the mobile's digits
export function orderKeys(o, groupName = '') {
  const text = [o.order_number, o.tracking_no, o.reference, o.receiver, o.area, groupName, o.shipper];
  return {
    words: zoneSearchKey(text.filter(Boolean).join(' ')).split(' ').filter(Boolean),
    codes: [o.order_number, o.tracking_no, o.reference].filter(Boolean).map(compact),
    phones: phoneForms(o.mobile),
  };
}

// The typed search as a test on an order's keys; null when nothing is typed (list every order)
export function runSheetMatcher(search) {
  const q = zoneSearchKey(search);
  if (!q) return null;
  const words = q.split(' ');
  const joined = q.replace(/ /g, '');
  // The whole search is a mobile number ("050 123 4567", "+971 50"; punctuation is already a space): its digits together
  const phone = /^[\d ]+$/.test(q) ? joined : '';
  const hasDigit = /\d/.test(joined);
  const numberFits = (k, w) => /\d/.test(w) && (k.codes.some(c => c.includes(w)) || (/^\d+$/.test(w) && phoneFits(k.phones, w)));
  return (k) => {
    if (phone && phoneFits(k.phones, phone)) return true;
    if (words.every(w => typedWordFits(k.words, w) || numberFits(k, w))) return true;
    return (hasDigit && k.codes.some(c => c.includes(joined))) || k.words.some((_, i) => k.words.slice(i).join('').startsWith(joined));
  };
}
