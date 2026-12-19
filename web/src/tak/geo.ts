import type { Position } from "./cot.ts";

/** A longitude/latitude rectangle. */
export type Bounds = { west: number; south: number; east: number; north: number };

const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;
/** Finnish Defence Forces mils (piirua), not NATO's 6400; one full turn. */
export const MILS_PER_TURN = 6000;

// WGS84, as ATAK's GeoCalculations: Vincenty's formulae on the ellipsoid. The
// sphere is 0.2–0.4 % short at Finnish latitudes, tens of metres per 10 km.
const A = 6_378_137;
const F = 1 / 298.257223563;
const B = A * (1 - F);
const MAX_ITERATIONS = 200;

const reducedLatitude = (lat: number) => Math.atan((1 - F) * Math.tan(lat * RAD));

const seriesAB = (cos2Alpha: number) => {
  const u2 = (cos2Alpha * (A ** 2 - B ** 2)) / B ** 2;
  return {
    a: 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2))),
    b: (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2))),
  };
};

const deltaSigma = (b: number, sinSigma: number, cosSigma: number, cos2SigmaM: number) =>
  b *
  sinSigma *
  (cos2SigmaM +
    (b / 4) *
      (cosSigma * (-1 + 2 * cos2SigmaM ** 2) -
        (b / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));

const sphericalInverse = ([lon1, lat1]: Position, [lon2, lat2]: Position) => {
  const dLon = (lon2 - lon1) * RAD;
  const h =
    Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  const y = Math.sin(dLon) * Math.cos(lat2 * RAD);
  const x =
    Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) -
    Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos(dLon);
  return { distance: 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h)), azimuth: Math.atan2(y, x) };
};

/** Metres and initial azimuth (radians) between two points; nearly antipodal ones fall back to the sphere. */
const inverse = (from: Position, to: Position) => {
  const L = (to[0] - from[0]) * RAD;
  const [u1, u2] = [reducedLatitude(from[1]), reducedLatitude(to[1])];
  const [sinU1, cosU1, sinU2, cosU2] = [Math.sin(u1), Math.cos(u1), Math.sin(u2), Math.cos(u2)];
  let lambda = L;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const [sinLambda, cosLambda] = [Math.sin(lambda), Math.cos(lambda)];
    const sinSigma = Math.hypot(cosU2 * sinLambda, cosU1 * sinU2 - sinU1 * cosU2 * cosLambda);
    if (sinSigma === 0) return { distance: 0, azimuth: 0 };
    const cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    const sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    const cos2Alpha = 1 - sinAlpha ** 2;
    // On the equator cos²α is 0 and the term drops out.
    const cos2SigmaM = cos2Alpha === 0 ? 0 : cosSigma - (2 * sinU1 * sinU2) / cos2Alpha;
    const c = (F / 16) * cos2Alpha * (4 + F * (4 - 3 * cos2Alpha));
    const previous = lambda;
    lambda =
      L +
      (1 - c) *
        F *
        sinAlpha *
        (sigma + c * sinSigma * (cos2SigmaM + c * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
    if (Math.abs(lambda - previous) < 1e-12) {
      const { a, b } = seriesAB(cos2Alpha);
      return {
        distance: B * a * (sigma - deltaSigma(b, sinSigma, cosSigma, cos2SigmaM)),
        azimuth: Math.atan2(
          cosU2 * Math.sin(lambda),
          cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda),
        ),
      };
    }
  }
  return sphericalInverse(from, to);
};

/** Ground distance in metres on the WGS84 ellipsoid. */
export const distance = (from: Position, to: Position): number => inverse(from, to).distance;

export const formatDistance = (metres: number): string =>
  metres < 1000
    ? `${Math.round(metres)} m`
    : `${(metres / 1000).toFixed(metres < 10_000 ? 2 : 1)} km`;

/** Initial geodesic bearing from `from` to `to`, degrees true in [0, 360). */
export const bearing = (from: Position, to: Position): number =>
  (((inverse(from, to).azimuth / RAD) % 360) + 360) % 360;

/** The point `range` metres from `from` along `bearing` degrees true, on the WGS84 ellipsoid. */
export const destination = ([lon, lat]: Position, range: number, bearing: number): Position => {
  const alpha1 = bearing * RAD;
  const [sinAlpha1, cosAlpha1] = [Math.sin(alpha1), Math.cos(alpha1)];
  const u1 = reducedLatitude(lat);
  const [sinU1, cosU1] = [Math.sin(u1), Math.cos(u1)];
  const sigma1 = Math.atan2(Math.tan(u1), cosAlpha1);
  const sinAlpha = cosU1 * sinAlpha1;
  const cos2Alpha = 1 - sinAlpha ** 2;
  const { a, b } = seriesAB(cos2Alpha);
  const first = range / (B * a);
  let sigma = first;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    const next = first + deltaSigma(b, Math.sin(sigma), Math.cos(sigma), cos2SigmaM);
    const settled = Math.abs(next - sigma) < 1e-12;
    sigma = next;
    if (settled) break;
  }
  const [sinSigma, cosSigma] = [Math.sin(sigma), Math.cos(sigma)];
  const cos2SigmaM = Math.cos(2 * sigma1 + sigma);
  const x = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
  const lat2 = Math.atan2(
    sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1,
    (1 - F) * Math.hypot(sinAlpha, x),
  );
  const lambda = Math.atan2(sinSigma * sinAlpha1, cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1);
  const c = (F / 16) * cos2Alpha * (4 + F * (4 - 3 * cos2Alpha));
  const L =
    lambda -
    (1 - c) *
      F *
      sinAlpha *
      (sigma + c * sinSigma * (cos2SigmaM + c * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
  return [lon + L / RAD, lat2 / RAD];
};

export const toMils = (degrees: number): number => (degrees / 360) * MILS_PER_TURN;

const E2 = F * (2 - F);
const E = Math.sqrt(E2);

/** Snyder's q: the ellipsoid's area from the equator up to a latitude, per radian of longitude, over A²/2. */
const authalicQ = (sinLat: number) =>
  (1 - E2) *
  (sinLat / (1 - E2 * sinLat ** 2) - Math.log((1 - E * sinLat) / (1 + E * sinLat)) / (2 * E));

const POLE_Q = authalicQ(1);
/** The radius of the sphere with the ellipsoid's surface area. */
const AUTHALIC_RADIUS = A * Math.sqrt(POLE_Q / 2);

/** The latitude on that sphere that keeps the area between it and the equator. */
const authalicLatitude = (lat: number) =>
  Math.asin(Math.max(-1, Math.min(1, authalicQ(Math.sin(lat * RAD)) / POLE_Q))) / RAD;

/**
 * Area in square metres enclosed by `ring` (closed or not) on WGS84: each
 * edge's signed spherical excess against the equator on the authalic sphere,
 * which keeps the ellipsoid's areas. The sphere's 0.5 % at Finnish latitudes
 * drops below 0.01 % for anything up to tens of kilometres across.
 */
export const area = (ring: Position[]): number => {
  let excess = 0;
  for (const [i, [lon1, lat1]] of ring.entries()) {
    const [lon2, lat2] = ring[(i + 1) % ring.length] as Position;
    const t1 = Math.tan((authalicLatitude(lat1) * RAD) / 2);
    const t2 = Math.tan((authalicLatitude(lat2) * RAD) / 2);
    excess += 2 * Math.atan2(Math.tan(((lon2 - lon1) * RAD) / 2) * (t1 + t2), 1 + t1 * t2);
  }
  return Math.abs(excess) * AUTHALIC_RADIUS ** 2;
};
