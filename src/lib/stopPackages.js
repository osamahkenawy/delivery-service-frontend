// The packages a delivery stop stands for (order sheet packages, Nov 2026). The order panel's auto stops make one stop per
// drop off and link it to the drop off's first box (order_stops.package_id), so a linked stop is that box plus the other
// boxes of the same drop off that no other stop links. Stops made one per box before keep their one box each.
// The drop off key is the server's (routes/packages.js dropOffKey): '#' + stop_seq, else
// LOWER(TRIM(name)) | TRIM(phone) | LOWER(TRIM(address)), leaving out the parts that are empty (NULL).
const part = (v, lower) => (v == null ? null : (lower ? String(v).trim().toLowerCase() : String(v).trim()));

export const dropOffKey = (p) => (p.stop_seq != null ? `#${p.stop_seq}`
  : [part(p.recipient_name, true), part(p.recipient_phone, false), part(p.address, true)].filter(v => v != null).join('|'));

// stop: an order_stops row with a package_id; packages and stops: the order's (packages in sequence order)
export function linkedStopPackages(stop, packages = [], stops = []) {
  const linked = packages.find(p => Number(p.id) === Number(stop.package_id));
  if (!linked) return [];
  const taken = new Set(stops.filter(s => s.package_id && s.id !== stop.id).map(s => Number(s.package_id)));
  const key = dropOffKey(linked);
  return packages.filter(p => Number(p.id) === Number(linked.id) || (!taken.has(Number(p.id)) && dropOffKey(p) === key));
}
