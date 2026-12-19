import type { Position } from "../cot.ts";
import { bearing, distance } from "../geo.ts";

/** One straight segment of a measurement: where it starts, metres and degrees true. */
export type Leg = { from: Position; distance: number; bearing: number };

export const legsOf = (points: Position[]): Leg[] =>
  points.slice(1).map((to, i) => {
    const from = points[i] as Position;
    return { from, distance: distance(from, to), bearing: bearing(from, to) };
  });

export const totalDistance = (legs: Leg[]): number => legs.reduce((sum, l) => sum + l.distance, 0);

/** The length around the area the points enclose, back to the first point. */
export const perimeter = (points: Position[]): number =>
  totalDistance(legsOf([...points, points[0] as Position]));

const SQUARE_METRES_PER_HECTARE = 10_000;
const SQUARE_METRES_PER_KM2 = 1_000_000;

export const formatArea = (squareMetres: number): string =>
  squareMetres < SQUARE_METRES_PER_HECTARE
    ? `${Math.round(squareMetres)} m²`
    : squareMetres < SQUARE_METRES_PER_KM2
      ? `${(squareMetres / SQUARE_METRES_PER_HECTARE).toFixed(2)} ha`
      : `${(squareMetres / SQUARE_METRES_PER_KM2).toFixed(2)} km²`;
