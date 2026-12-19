import type { Unit } from "../../../tak/corridors/units.ts";
import { UNIT_NOT_KNOWN } from "./words.ts";

/**
 * What the board reads of ODMain's setup, and no more. The unit list of `tak/corridors/units.ts` gives it (`setupOf`);
 * until that list is there the board has `NO_SETUP`.
 */
export type DeskSetup = {
  kind: "loading" | "ready" | "failed";
  /** A unit's path from its ORBAT id, as the unit list gives it (`1K / 1J / 2R`); undefined when the list does not hold the unit. */
  path: (id: string) => string | undefined;
  /**
   * Whether `unit` is `above` or under it in ODMain's chain (`Units.isAtOrUnder`: `unit == above || above in up(unit)`);
   * a unit the setup does not know is only itself.
   */
  isAtOrUnder: (unit: string, above: string) => boolean;
  /** false when the setup turns quotas and corridors off: UAVOps hides both pages then. */
  quotas: boolean;
};

/** The setup the board has while it has no unit list: never ready, so every unit reads `Unit not known`. */
export const NO_SETUP: DeskSetup = {
  kind: "loading",
  path: () => undefined,
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

/**
 * The setup a unit list makes: ready, with each unit's path as the list gives it. What the list also holds, each unit's
 * parent, is not used: the chain and the quotas switch stay what `NO_SETUP` has, a unit only itself and quotas on. With
 * no list the board has `NO_SETUP`.
 */
export const setupOf = (units: readonly Unit[] | undefined): DeskSetup => {
  if (units === undefined) return NO_SETUP;
  const paths = new Map(units.map(({ id, path }) => [id, path] as const));
  return { ...NO_SETUP, kind: "ready", path: (id) => paths.get(id) };
};

/** A unit's path, undefined while the setup is not ready or does not know the unit. */
export const pathOf = (setup: DeskSetup, id: string): string | undefined =>
  setup.kind === "ready" ? setup.path(id) : undefined;

/** Whether `unit` is `above` or under it; while the setup is not ready it knows no chain, so a unit is only itself. */
export const atOrUnder = (setup: DeskSetup, unit: string, above: string): boolean =>
  unit === above || (setup.kind === "ready" && setup.isAtOrUnder(unit, above));

/** A unit as a row shows it: its path, else `Unit not known`. */
export const unitOf = (setup: DeskSetup, id: string): string => pathOf(setup, id) ?? UNIT_NOT_KNOWN;

/** Whether the corridor and quota pages show: they do until a ready setup turns them off. */
export const quotasOn = (setup: DeskSetup): boolean => setup.kind !== "ready" || setup.quotas;
