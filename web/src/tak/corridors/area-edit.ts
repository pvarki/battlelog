import type { TakItem } from "../cot.ts";
import type { Drawn } from "../drawing/useDrawing.ts";
import { areaProblem } from "./events.ts";
import { areaChangedSince } from "./held.ts";

/** What Save of a reshaped outline comes to: refused, held for the user's choice, or sent. */
export type AreaSave =
  | { kind: "problem"; message: string }
  | { kind: "moved"; held: TakItem }
  | { kind: "send" };

/**
 * What to do when the user saves a reshaped outline. `start` is the area as it was when "Edit area" began
 * and `current` the item as it is now, so what others changed besides the outline stays. A corridor outline
 * the phones refuse stays open to fix; one that others changed too since `start` is the user's to choose
 * about first, unless `overrule` says they did.
 */
export const checkAreaSave = ({
  start,
  current,
  edited,
  overrule,
}: {
  start: TakItem | undefined;
  current: TakItem | undefined;
  edited: Drawn | undefined;
  overrule: boolean;
}): AreaSave => {
  const message =
    current?.corridor && edited?.kind === "polygon" ? areaProblem(edited.points) : undefined;
  if (message) return { kind: "problem", message };
  const held = !overrule && current && start ? areaChangedSince(start, current) : undefined;
  return held ? { kind: "moved", held } : { kind: "send" };
};
