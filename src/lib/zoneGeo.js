/* Zone geometry for maps outside the Zones page (the order wizard): what to draw for a zone and
   which zone a pin falls in. A zone is a polygon ([[lat, lng], ...] or [{ lat, lng }], stored as
   JSON) or a circle (center + radius in metres). detectZoneAt follows the backend's
   src/lib/zone-detect.js — active zones with a center, polygon first, else the circle, the
   smallest area wins — so the zone the wizard shows is the one the server would pick. */

const EARTH_R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;
const pf = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

/* Palette for zones saved without a color (same order as the Zones page) */
export const ZONE_COLORS = ['#3b82f6', '#f97316', '#22c55e', '#8b5cf6', '#ec4899', '#14b8a6', '#f43f5e', '#eab308'];
export const zoneColor = (z) => z?.color || ZONE_COLORS[(Number(z?.id) || 0) % ZONE_COLORS.length];

/* DB value → [[lat, lng], ...] with at least 3 points, else null */
export const parseZonePolygon = (raw) => {
  if (!raw) return null;
  let p = raw;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return null; } }
  if (!Array.isArray(p)) return null;
  const pts = p.map(pt => (Array.isArray(pt) ? [pf(pt[0]), pf(pt[1])]
      : pt && typeof pt === 'object' ? [pf(pt.lat), pf(pt.lng ?? pt.lon)] : null))
    .filter(pt => pt && pt[0] !== null && pt[1] !== null);
  return pts.length >= 3 ? pts : null;
};

export const distanceM = (lat1, lng1, lat2, lng2) => {
  const h = Math.sin(toRad(lat2 - lat1) / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return EARTH_R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

/* Ray casting, as the backend does it */
const pointInPolygon = (lat, lng, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i], [yj, xj] = pts[j];
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
};

/* Area in m² on a local equirectangular projection (backend lib/geo.js polygonAreaM2) */
const polygonAreaM2 = (pts) => {
  const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const kx = EARTH_R * Math.cos(toRad(lat0));
  const xy = pts.map(([lat, lng]) => [toRad(lng) * kx, toRad(lat) * EARTH_R]);
  let sum = 0;
  for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) sum += xy[j][0] * xy[i][1] - xy[i][0] * xy[j][1];
  return Math.abs(sum) / 2;
};

/* What a map draws for a zone: { type: 'polygon', points } or { type: 'circle', center, radius };
   null when it has no geometry */
export const zoneShape = (z) => {
  if (!z) return null;
  const poly = parseZonePolygon(z.polygon);
  if (poly) return { type: 'polygon', points: poly };
  const lat = pf(z.center_lat), lng = pf(z.center_lng);
  if (lat === null || lng === null) return null;
  return { type: 'circle', center: [lat, lng], radius: pf(z.radius) || 5000 };
};

/* [[south, west], [north, east]] around a shape */
export const shapeBounds = (s) => {
  if (s.type === 'polygon') {
    const lats = s.points.map(p => p[0]), lngs = s.points.map(p => p[1]);
    return [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]];
  }
  const [lat, lng] = s.center;
  const dLat = s.radius / 111320, dLng = s.radius / (111320 * Math.max(Math.cos(toRad(lat)), 0.01));
  return [[lat - dLat, lng - dLng], [lat + dLat, lng + dLng]];
};

/* Bounds around several shapes, or null */
export const shapesBounds = (shapes) => {
  const all = shapes.filter(Boolean).map(shapeBounds);
  if (!all.length) return null;
  return [[Math.min(...all.map(b => b[0][0])), Math.min(...all.map(b => b[0][1]))],
          [Math.max(...all.map(b => b[1][0])), Math.max(...all.map(b => b[1][1]))]];
};

const isActive = (z) => z && (z.is_active === undefined || !!Number(z.is_active) || z.is_active === true);

/* Is the point inside the zone's area? */
export const zoneContains = (z, lat, lng) => {
  const la = pf(lat), ln = pf(lng);
  if (la === null || ln === null) return false;
  const poly = parseZonePolygon(z?.polygon);
  if (poly) return pointInPolygon(la, ln, poly);
  const cLat = pf(z?.center_lat), cLng = pf(z?.center_lng);
  if (cLat === null || cLng === null) return false;
  return distanceM(la, ln, cLat, cLng) <= (pf(z.radius) || 5000);
};

/* The active zone the point falls in, the smallest when zones overlap; null when none covers it */
export const detectZoneAt = (zones, lat, lng) => {
  const la = pf(lat), ln = pf(lng);
  if (la === null || ln === null || !Array.isArray(zones)) return null;
  let best = null, bestArea = Infinity;
  for (const z of zones) {
    if (!isActive(z) || pf(z.center_lat) === null || pf(z.center_lng) === null) continue;
    const poly = parseZonePolygon(z.polygon);
    const radius = pf(z.radius) || 5000;
    const matched = poly ? pointInPolygon(la, ln, poly)
      : distanceM(la, ln, pf(z.center_lat), pf(z.center_lng)) <= radius;
    const area = poly ? polygonAreaM2(poly) : Math.PI * radius * radius;
    if (matched && area < bestArea) { best = z; bestArea = area; }
  }
  return best;
};

export const isZoneActive = isActive;
