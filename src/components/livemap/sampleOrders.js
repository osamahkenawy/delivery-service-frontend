/**
 * Four sample orders drawn near the map centre for a company with no orders yet, so the map shows what a
 * working day looks like. They live only in the browser: nothing is saved, and they disappear as soon as
 * the company has a real order. Every place that shows them labels them as samples.
 */
import { haversineKm } from './geo';

// Offsets in degrees from the centre (about 1 to 5 km in the Gulf), with a cash or paid order each
const SAMPLES = [
  { dLat: 0.012, dLng: -0.018, cash: 180 },
  { dLat: -0.006, dLng: 0.022, cash: 0 },
  { dLat: 0.028, dLng: 0.009, cash: 95 },
  { dLat: -0.021, dLng: -0.012, cash: 0 },
];

export function buildSampleOrders(center) {
  if (!center) return [];
  const [lat, lng] = center;
  return SAMPLES.map((s, i) => {
    const point = [lat + s.dLat, lng + s.dLng];
    return {
      id: `sample-${i + 1}`,
      _sample: true,
      _sampleNumber: i + 1,
      status: 'pending',
      payment_method: s.cash ? 'cod' : 'prepaid',
      cod_amount: s.cash,
      point,
      distance_km: haversineKm(lat, lng, point[0], point[1]),
    };
  });
}

/** The dashed line from the centre through the samples, in list order */
export function sampleRoute(center, samples) {
  if (!center || !samples.length) return null;
  return [center, ...samples.map(s => s.point)];
}
