import { type CoordFormat, formatCoord } from "../coords.ts";
import type { Position } from "../cot.ts";
import { bearing, distance } from "../geo.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";

/**
 * ATAK's Red X: one temporary point, not an item, that says where it is and,
 * when the user has a position, how far and which way from them.
 */
export const redXLabel = (
  at: Position,
  from: Position | undefined,
  format: CoordFormat,
  units: Units,
): string => {
  const where = formatCoord(at, format);
  if (!from) return `Red X · ${where}`;
  const way = formatBearingIn(bearing(from, at), units, from);
  return `Red X · ${way} · ${formatRange(distance(from, at), units.distance)} · ${where}`;
};
