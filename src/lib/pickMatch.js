/**
 * pickMatcher: the search of a filter list (Nov 17 2026, owner: "i want to search by driver"), shared by the Dispatch
 * Driver menu (components/dispatch/DispatchFilters.jsx PickList) and the Orders page DriverFilter.
 *
 * Options are { label, sub, keys }. Every typed word must be in the label, sub or keys, compared in lower case without
 * accents ("jose" finds José). A search that is only a phone number ("050 123 4567", "+971 50 999") is matched by its
 * digits together, without leading zeros, against the digits of the keys, so it finds +971501234567; inside a longer
 * search a number of 3 digits or more does the same. Returns null when nothing is typed (show everything).
 */
export const pickNorm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
const digitsOf = (s) => String(s ?? '').replace(/\D/g, '');

export function pickMatcher(q) {
  const typed = pickNorm(q).trim();
  const words = typed.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  // The whole search is a phone number ("050 123 4567", "+971 50 999"): its digits together, without leading zeros
  const phone = /^[+\d\s()-]+$/.test(typed) ? digitsOf(typed).replace(/^0+/, '') : '';
  if (phone.length >= 3) {
    return (o) => digitsOf(o.keys).includes(phone) || pickNorm([o.label, o.sub, o.keys].join(' ')).includes(typed);
  }
  return (o) => {
    const text = pickNorm([o.label, o.sub, o.keys].join(' '));
    const digits = digitsOf(o.keys);
    return words.every((w) => {
      if (text.includes(w)) return true;
      if (!/^\+?\d[\d\s-]*$/.test(w)) return false;
      const n = digitsOf(w).replace(/^0+/, '');
      return n.length >= 3 && digits.includes(n);
    });
  };
}
