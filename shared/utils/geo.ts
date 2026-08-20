import { GeoFeature } from '../types';

/**
 * Country identity helpers, shared across App.tsx, StatsPanel, and anywhere
 * else that needs to map a GeoJSON feature to our internal country code.
 * ADM0_A3 is used (not ISO_A2) because a handful of countries — France,
 * Norway, Northern Cyprus, Somaliland — have ISO_A2 set to the placeholder
 * string "-99" in this dataset, which would otherwise collide.
 */
export function getCountryCode(f: GeoFeature): string {
  return f.properties.ADM0_A3 || f.properties.ISO_A3 || f.properties.ADMIN;
}

export function getCountryName(f: GeoFeature): string {
  return f.properties.ADMIN || f.properties.NAME;
}

/**
 * Computes an approximate centroid (lat/lng) for a GeoJSON country feature.
 * Averages all polygon ring points, using the largest ring by point count
 * (so small offshore islands don't skew the center of large countries).
 */
export function getFeatureCentroid(geometry: any): { lat: number; lng: number } {
  const rings: [number, number][][] = [];

  // A "ring" is an array whose elements are [lng, lat] point pairs.
  // We detect it structurally rather than by counting nesting depth,
  // since Polygon vs MultiPolygon nest coordinates by different amounts.
  const isPoint = (arr: any): arr is [number, number] =>
    Array.isArray(arr) && typeof arr[0] === 'number' && typeof arr[1] === 'number';

  const collectRings = (coords: any) => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    if (isPoint(coords[0])) {
      rings.push(coords as [number, number][]);
      return;
    }
    coords.forEach((c: any) => collectRings(c));
  };

  if (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') {
    collectRings(geometry.coordinates);
  }

  if (rings.length === 0) return { lat: 0, lng: 0 };

  // Use the largest ring (by point count) as the primary shape
  const largestRing = rings.reduce((a, b) => (b.length > a.length ? b : a));

  let sumLng = 0;
  let sumLat = 0;
  let count = 0;
  largestRing.forEach(([lng, lat]) => {
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      sumLng += lng;
      sumLat += lat;
      count++;
    }
  });

  if (count === 0) return { lat: 0, lng: 0 };

  return {
    lat: sumLat / count,
    lng: sumLng / count,
  };
}

export interface MapPoint {
  lat: number;
  lng: number;
}

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/**
 * Mean position of a set of points, averaged as unit vectors rather than as raw
 * degrees. A trip that crosses the antimeridian (Tokyo → Los Angeles) averages
 * to roughly +170 and -120, which in plain arithmetic lands in the middle of
 * Africa; as vectors it lands in the Pacific where it belongs.
 */
export function getPointsCentroid(points: MapPoint[]): MapPoint | null {
  if (points.length === 0) return null;

  let x = 0;
  let y = 0;
  let z = 0;

  for (const p of points) {
    const lat = toRad(p.lat);
    const lng = toRad(p.lng);
    x += Math.cos(lat) * Math.cos(lng);
    y += Math.cos(lat) * Math.sin(lng);
    z += Math.sin(lat);
  }

  x /= points.length;
  y /= points.length;
  z /= points.length;

  const hyp = Math.sqrt(x * x + y * y);

  // Points spread evenly enough to cancel out (two antipodes, say) have no
  // meaningful mean direction — fall back to the first stop.
  if (hyp < 1e-9 && Math.abs(z) < 1e-9) return points[0];

  return { lat: toDeg(Math.atan2(z, hyp)), lng: toDeg(Math.atan2(y, x)) };
}

/** Great-circle separation between two points, in degrees. */
export function angularDistance(a: MapPoint, b: MapPoint): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const cos =
    Math.sin(lat1) * Math.sin(lat2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.cos(toRad(a.lng - b.lng));
  return toDeg(Math.acos(Math.min(1, Math.max(-1, cos))));
}

/**
 * Camera altitude (in globe radii) that roughly frames `points`, based on how
 * far the furthest one sits from the centre: a single stop zooms in, a
 * round-the-world trip pulls back far enough to see the whole route.
 */
export function getFitAltitude(points: MapPoint[], centre: MapPoint): number {
  if (points.length === 0) return 1.6;
  const spread = points.reduce((max, p) => Math.max(max, angularDistance(p, centre)), 0);
  return Math.min(3, Math.max(1.2, 1.2 + spread / 50));
}
