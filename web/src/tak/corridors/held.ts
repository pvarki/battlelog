import { writtenMod } from "../corridor-stamp.ts";
import type { Position, TakItem } from "../cot.ts";
import { compareCards } from "../protocol/corridor-card.ts";

/**
 * Of two copies of one item, the one phones keep. For a corridor that is the one with the later `mod`
 * (`a` when they tie, and when `b` can't be compared); any other item keeps `a`, which is the live copy.
 */
export const newerCopy = <T extends TakItem>(a: T | undefined, b: T | undefined): T | undefined => {
  if (!a || !b) return a ?? b;
  return a.corridor && b.corridor && compareCards(b.corridor, a.corridor) > 0 ? b : a;
};

/** An area's corners, without the repeated first one; none for anything that isn't a closed outline. */
export const cornersOf = (item: TakItem): Position[] =>
  item.geometry.type === "Polygon" ? (item.geometry.coordinates[0] ?? []).slice(0, -1) : [];

/**
 * The held copy of a corridor when someone else has written it since the user acted on `acted`: its
 * `mod` differs, and isn't this session's own write landing. Otherwise undefined.
 */
export const changedSince = (acted: TakItem, held: TakItem | undefined): TakItem | undefined => {
  const mod = held?.corridor?.mod;
  if (!held || mod === undefined || !acted.corridor || mod === acted.corridor.mod) return undefined;
  return mod === writtenMod(held.uid) ? undefined : held;
};

const samePoints = (a: Position[], b: Position[]) =>
  a.length === b.length && a.every((p, i) => p[0] === b[i]?.[0] && p[1] === b[i]?.[1]);

/**
 * `changedSince`, only when the corners differ too: a change to the unit or the hours doesn't make a
 * reshaped outline wrong, but a changed outline would be replaced by the user's.
 */
export const areaChangedSince = (
  acted: TakItem,
  held: TakItem | undefined,
): TakItem | undefined => {
  const changed = changedSince(acted, held);
  return changed && !samePoints(cornersOf(acted), cornersOf(changed)) ? changed : undefined;
};
