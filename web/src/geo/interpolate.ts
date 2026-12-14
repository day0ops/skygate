const EARTH_RADIUS_KM = 6371;
const RAD = Math.PI / 180;
const MIN_CHORD_KM = 0.01;
const MIN_COS_LAT = 0.01;

/** A position with its heading in degrees true (0 = north, clockwise). */
export interface GeoSample {
  lat: number;
  lon: number;
  heading: number;
}

interface LatLon {
  lat: number;
  lon: number;
}

/** Wraps a longitude into [-180, 180). */
function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Wraps a longitude difference into [-180, 180]. */
function wrapDelta(d: number): number {
  return d - 360 * Math.round(d / 360);
}

/**
 * Great-circle distance in kilometres.
 * @param a first point
 * @param b second point
 */
export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Initial great-circle bearing from a to b in degrees true, in [0, 360).
 * @param a start point
 * @param b end point
 */
export function initialBearing(a: LatLon, b: LatLon): number {
  const dLon = (b.lon - a.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(b.lat * RAD);
  const x =
    Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
    Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/**
 * Point reached by travelling km along the sample's heading. Negative km goes backward.
 * @param sample origin and heading
 * @param km signed distance along the great circle
 */
export function offset(sample: GeoSample, km: number): LatLon {
  const d = km / EARTH_RADIUS_KM;
  const lat1 = sample.lat * RAD;
  const brg = sample.heading * RAD;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg),
  );
  const lon2 =
    sample.lon * RAD +
    Math.atan2(
      Math.sin(brg) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: lat2 / RAD, lon: wrapLon(lon2 / RAD) };
}

/**
 * Cubic Hermite interpolation between two samples in a local tangent plane centred on a.
 * End tangents follow each heading scaled by the chord length, and the returned heading
 * comes from the curve derivative. The local plane is equirectangular at a.lat, which is
 * accurate for short legs; cos(lat) is floored so near-pole legs cannot blow up.
 * @param a start sample
 * @param b end sample
 * @param u progress, clamped to [0, 1]
 */
export function interpolateSample(a: GeoSample, b: GeoSample, u: number): GeoSample {
  const t = Math.min(1, Math.max(0, u));
  const kmPerDegLat = EARTH_RADIUS_KM * RAD;
  const kmPerDegLon = kmPerDegLat * Math.max(MIN_COS_LAT, Math.cos(a.lat * RAD));

  const ex = wrapDelta(b.lon - a.lon) * kmPerDegLon;
  const ey = (b.lat - a.lat) * kmPerDegLat;
  const chord = Math.hypot(ex, ey);
  if (chord < MIN_CHORD_KM) return b;

  const m0x = chord * Math.sin(a.heading * RAD);
  const m0y = chord * Math.cos(a.heading * RAD);
  const m1x = chord * Math.sin(b.heading * RAD);
  const m1y = chord * Math.cos(b.heading * RAD);

  const t2 = t * t;
  const t3 = t2 * t;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  const x = h10 * m0x + h01 * ex + h11 * m1x;
  const y = h10 * m0y + h01 * ey + h11 * m1y;

  const d00 = 6 * t2 - 6 * t;
  const d10 = 3 * t2 - 4 * t + 1;
  const d01 = -d00;
  const d11 = 3 * t2 - 2 * t;
  const dx = d10 * m0x + d01 * ex + d11 * m1x;
  const dy = d10 * m0y + d01 * ey + d11 * m1y;
  const heading =
    Math.hypot(dx, dy) < 1e-9 ? a.heading : (Math.atan2(dx, dy) / RAD + 360) % 360;

  return {
    lat: a.lat + y / kmPerDegLat,
    lon: wrapLon(a.lon + x / kmPerDegLon),
    heading,
  };
}
