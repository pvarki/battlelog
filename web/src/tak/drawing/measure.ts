import type { Position } from "../cot.ts";
import { area, bearing, distance, formatDistance } from "../geo.ts";
import { formatDegrees, type NorthRef } from "../north.ts";
import type { Drawn } from "./useDrawing.ts";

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

/** A measurement shown on the map while drawing, at a point. */
export type Readout = { at: Position; text: string };

const centreOf = (points: Position[]): Position => {
  const [lon, lat] = points.reduce(([x, y], [a, b]) => [x + a, y + b], [0, 0]);
  return [lon / points.length, lat / points.length];
};

/** "142 m · 291°M": the leg being drawn, to the pointer. */
const legText = ({ from, distance: metres, bearing: degrees }: Leg, ref: NorthRef) =>
  `${formatDistance(metres)} · ${formatDegrees(degrees, ref, from)}`;

/**
 * What to show while a shape is drawn: the leg to the pointer beside it, and
 * the running total or the area in the middle, as ATAK's measuring tools read.
 */
export const sketchReadout = (
  shape: Drawn,
  ref: NorthRef,
): { leg?: Readout; summary?: Readout } => {
  if (shape.kind === "marker") return {};
  if (shape.kind === "circle")
    return {
      summary: {
        at: shape.centre,
        text: `Radius ${formatDistance(shape.radius)} · ${formatArea(Math.PI * shape.radius ** 2)}`,
      },
    };
  const { points } = shape;
  if (shape.kind === "rectangle") {
    const [a, b, c] = legsOf(points);
    if (!a || !b || !c) return {};
    return {
      summary: {
        at: centreOf(points),
        text: `${formatDistance(a.distance)} × ${formatDistance(b.distance)} · ${formatArea(area(points))}`,
      },
    };
  }
  const legs = legsOf(points);
  const last = legs.at(-1);
  if (!last) return {};
  const leg = { at: points.at(-1) as Position, text: legText(last, ref) };
  if (shape.kind === "polygon")
    return points.length < 3
      ? { leg }
      : {
          leg,
          summary: {
            at: centreOf(points),
            text: `Area ${formatArea(area(points))} · perimeter ${formatDistance(perimeter(points))}`,
          },
        };
  return legs.length < 2
    ? { leg }
    : { leg: { ...leg, text: `${leg.text} · total ${formatDistance(totalDistance(legs))}` } };
};
