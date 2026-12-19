import type { Position } from "../cot.ts";
import { area, bearing, distance } from "../geo.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";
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
const legText = ({ from, distance: metres, bearing: degrees }: Leg, units: Units) =>
  `${formatRange(metres, units.distance)} · ${formatBearingIn(degrees, units, from)}`;

/**
 * What to show while a shape is drawn: the leg to the pointer beside it, and
 * the running total or the area in the middle, as ATAK's measuring tools read.
 */
export const sketchReadout = (shape: Drawn, units: Units): { leg?: Readout; summary?: Readout } => {
  if (shape.kind === "marker") return {};
  if (shape.kind === "circle")
    return {
      summary: {
        at: shape.centre,
        text: `Radius ${formatRange(shape.radius, units.distance)} · ${formatArea(Math.PI * shape.radius ** 2)}`,
      },
    };
  const { points } = shape;
  if (shape.kind === "rectangle") {
    const [a, b, c] = legsOf(points);
    if (!a || !b || !c) return {};
    return {
      summary: {
        at: centreOf(points),
        text: `${formatRange(a.distance, units.distance)} × ${formatRange(b.distance, units.distance)} · ${formatArea(area(points))}`,
      },
    };
  }
  const legs = legsOf(points);
  const last = legs.at(-1);
  if (!last) return {};
  const leg = { at: points.at(-1) as Position, text: legText(last, units) };
  if (shape.kind === "polygon")
    return points.length < 3
      ? { leg }
      : {
          leg,
          summary: {
            at: centreOf(points),
            text: `Area ${formatArea(area(points))} · perimeter ${formatRange(perimeter(points), units.distance)}`,
          },
        };
  return legs.length < 2
    ? { leg }
    : {
        leg: {
          ...leg,
          text: `${leg.text} · total ${formatRange(totalDistance(legs), units.distance)}`,
        },
      };
};
