import { magvar } from "magvar";
import { forward as mgrsForward } from "mgrs";
import type { Position } from "./cot.ts";
import { bearing, MILS_PER_TURN, toMils } from "./geo.ts";
import { utm } from "./utm.ts";

/** ATAK's `NorthReference`: its abbreviations, and its 0/1/2 in a `u-rb-a`'s `northRef`. */
export type NorthRef = "T" | "M" | "G";

export const NORTH_REFS: Record<NorthRef, { name: string; cotValue: number }> = {
  M: { name: "Magnetic north", cotValue: 1 },
  T: { name: "True north", cotValue: 0 },
  G: { name: "Grid north", cotValue: 2 },
};

/** ATAK's default. */
export const DEFAULT_NORTH_REF: NorthRef = "M";

export const isNorthRef = (value: unknown): value is NorthRef =>
  value === "T" || value === "M" || value === "G";

const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;

/** WMM declination at sea level, degrees east of true north. */
export const declination = ([lon, lat]: Position, when: Date = new Date()): number =>
  magvar(lat, lon, 0, when);

const GRID_PROBE_M = 100;

/** The UTM zone MGRS puts `at` in, Norway's and Svalbard's included; past ±80°/84° (UPS), the plain one. */
const mgrsZone = (at: Position): number => {
  try {
    return Number.parseInt(mgrsForward(at, 1), 10);
  } catch {
    return Math.min(60, Math.floor((at[0] + 180) / 6) + 1);
  }
};

/**
 * Grid convergence in the MGRS zone `at` is in, or in UTM `zone`: the true bearing
 * of grid north, as ATAK's `computeGridConvergence` takes it from a point offset up the grid.
 */
export const gridConvergence = (at: Position, zone = mgrsZone(at)): number => {
  const projection = utm(zone, at[1] < 0);
  const [easting, northing] = projection.forward(at);
  const up = projection.inverse([easting, northing + GRID_PROBE_M]);
  const angle = bearing(at, up);
  return angle > 180 ? angle - 360 : angle;
};

/** The true bearing of `ref`'s north at `at`. */
export const northOffset = (ref: NorthRef, at: Position, when?: Date): number =>
  ref === "M" ? declination(at, when) : ref === "G" ? gridConvergence(at) : 0;

/** A true bearing measured from `ref`'s north instead, in [0, 360). */
export const fromTrue = (trueBearing: number, ref: NorthRef, at: Position, when?: Date): number =>
  wrap(trueBearing - northOffset(ref, at, when));

/** A bearing from `ref`'s north as a true one, in [0, 360). */
export const toTrue = (bearing: number, ref: NorthRef, at: Position, when?: Date): number =>
  wrap(bearing + northOffset(ref, at, when));

/** "07-50", mils written the Finnish way. */
export const formatMils = (degrees: number): string => {
  const mils = Math.round(toMils(wrap(degrees))) % MILS_PER_TURN;
  const digits = String(mils).padStart(4, "0");
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
};

/** "45°M": a true bearing from `at`, in `ref`. */
export const formatDegrees = (trueBearing: number, ref: NorthRef, at: Position): string =>
  `${Math.round(fromTrue(trueBearing, ref, at)) % 360}°${ref}`;

/** "45°M · 07-50 mils": a true bearing from `at`, in `ref`. */
export const formatBearing = (trueBearing: number, ref: NorthRef, at: Position): string => {
  const shown = fromTrue(trueBearing, ref, at);
  return `${Math.round(shown) % 360}°${ref} · ${formatMils(shown)} mils`;
};
