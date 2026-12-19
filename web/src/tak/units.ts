import type { Position } from "./cot.ts";
import { DEFAULT_NORTH_REF, formatMils, fromTrue, type NorthRef } from "./north.ts";

/** ATAK's bearing display units (`UnitsArrayAdapter`), mils being the Finnish 6000. */
export type AngleUnit = "degrees" | "mils";
/** ATAK's `Span` unit systems: metric, imperial (its "English") and nautical. */
export type DistanceUnit = "metric" | "imperial" | "nautical";

export const ANGLE_UNITS: Record<AngleUnit, string> = { degrees: "Degrees", mils: "Mils" };
export const DISTANCE_UNITS: Record<DistanceUnit, string> = {
  metric: "Metric",
  imperial: "Imperial",
  nautical: "Nautical",
};

export const isAngleUnit = (value: unknown): value is AngleUnit =>
  typeof value === "string" && value in ANGLE_UNITS;
export const isDistanceUnit = (value: unknown): value is DistanceUnit =>
  typeof value === "string" && value in DISTANCE_UNITS;

/** How every range and bearing in the app is shown. */
export type Units = { northRef: NorthRef; angle: AngleUnit; distance: DistanceUnit };

export const DEFAULT_UNITS: Units = {
  northRef: DEFAULT_NORTH_REF,
  angle: "degrees",
  distance: "metric",
};

const FOOT_M = 0.3048;
const MILE_M = 1609.344;
const NAUTICAL_MILE_M = 1852;

const decimals = (value: number) => value.toFixed(value < 10 ? 2 : 1);

/** As ATAK's `SpanUtilities.formatType`: metres to km past 1 km, feet to miles past a mile, nautical miles always. */
export const formatRange = (metres: number, unit: DistanceUnit = "metric"): string => {
  if (unit === "nautical") return `${decimals(metres / NAUTICAL_MILE_M)} NM`;
  if (unit === "imperial")
    return metres <= MILE_M
      ? `${Math.round(metres / FOOT_M)} ft`
      : `${decimals(metres / MILE_M)} mi`;
  return metres < 1000 ? `${Math.round(metres)} m` : `${decimals(metres / 1000)} km`;
};

/** "45°M" or "07-50 M": a true bearing from `at`, from the north and in the unit `units` say. */
export const formatBearingIn = (trueBearing: number, units: Units, at: Position): string => {
  const shown = fromTrue(trueBearing, units.northRef, at);
  return units.angle === "mils"
    ? `${formatMils(shown)} ${units.northRef}`
    : `${Math.round(shown) % 360}°${units.northRef}`;
};
