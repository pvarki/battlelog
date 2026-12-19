import { deleteEvent, editEvent } from "./commands.ts";
import { endCorridorEvent } from "./corridors/events.ts";
import { unitLabel, unitsForNaming } from "./corridors/units.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import { currentSender, type Sender } from "./identity.ts";
import { labelOf } from "./items.ts";
import type { PlanEntry } from "./plans/plans.ts";
import { stateAt } from "./protocol/corridor-card.ts";
import { takStore } from "./session.ts";

/**
 * Undo for changes made in this session. TAK keeps no history, so undoing
 * writes again: an item's earlier version is re-issued now so it supersedes
 * the change, and an item the change created is deleted. A corridor the
 * change created is ended instead: nothing deletes a corridor.
 */

export const UNDO_DEPTH = 50;

/**
 * What one action wrote, each write beside its item as it was before; no
 * `before` for an item it created. `planId` is the plan the writes went into,
 * absent when they went straight to TAK; then `draft` is that plan's entry
 * for the item before the write (null: it had none), which undo puts back.
 */
export type UndoStep = {
  planId?: string;
  changes: { before: TakItem | undefined; after: CotEvent; draft?: PlanEntry | null }[];
};

export const withStep = (steps: readonly UndoStep[], step: UndoStep): UndoStep[] =>
  [...steps, step].slice(-UNDO_DEPTH);

/** The steps without one item's changes; a step left with none goes too. */
export const withoutItem = (steps: readonly UndoStep[], uid: string): UndoStep[] =>
  steps
    .map((step) => ({ ...step, changes: step.changes.filter((c) => c.after.uid !== uid) }))
    .filter((step) => step.changes.length > 0);

const createdItem = (event: CotEvent) => {
  const change = toChange(event);
  return change?.kind === "upsert" ? change.item : undefined;
};

/** The items a step changed, as they were or as it created them. */
const subjectsOf = (step: UndoStep): TakItem[] =>
  step.changes.flatMap(({ before, after }) => before ?? createdItem(after) ?? []);

export const describeStep = (step: UndoStep): string => {
  const subjects = subjectsOf(step);
  return subjects.length === 1 ? labelOf(subjects[0] as TakItem) : `${subjects.length} items`;
};

/** The copy of an item TAK holds now, as far as this session knows. */
export type Held = (uid: string) => TakItem | undefined;

const heldLive: Held = (uid) => takStore.get(uid);

// What a corridor is, apart from when its copy was written.
const corridorContent = (item: TakItem) =>
  JSON.stringify([item.callsign, item.geometry, item.corridor && { ...item.corridor, mod: 0 }]);

/**
 * The copy that replaced this session's corridor change, when someone else changed the corridor
 * since: putting the earlier state back would re-issue it over theirs, e.g. open again a
 * corridor a phone has ended. A copy that is this session's own write, or the same corridor
 * re-issued, as an undo of a later step leaves it, is no one else's change.
 */
const overtakenBy = ({ after }: UndoStep["changes"][number], held: Held): TakItem | undefined => {
  const written = createdItem(after);
  if (!written?.corridor) return undefined;
  const now = held(after.uid);
  if (!now) return undefined;
  if (now.corridor?.mod === written.corridor.mod) return undefined;
  return corridorContent(now) === corridorContent(written) ? undefined : now;
};

/** The corridors in the step that someone else changed since, as they are now; undo leaves these alone. */
export const overtaken = (step: UndoStep, held: Held = heldLive): TakItem[] =>
  step.changes.flatMap((change) => overtakenBy(change, held) ?? []);

/**
 * What undoing a corridor's creation writes: it ends, by the plugin's rule, so no phone loses a corridor
 * that a mission may name. Nothing when it has ended already, or when this browser has no sender yet.
 */
const endCreated = (created: TakItem, now: number, sender: Sender | undefined) => {
  const { corridor } = created;
  if (!corridor || !sender || stateAt(corridor, Math.floor(now / 1000)) === "ended") return [];
  const unit = unitLabel(unitsForNaming(undefined), corridor.unit);
  return [endCorridorEvent(created, sender, unit, now)];
};

/**
 * The writes that put the step's items back as they were, leaving alone the ones `canChange` refuses
 * and the corridors someone else changed since. What the step created is deleted, except a corridor,
 * which is ended as `sender` (this browser's own, by default).
 */
export const undoEvents = (
  step: UndoStep,
  canChange: (item: TakItem) => boolean,
  now = Date.now(),
  held: Held = heldLive,
  sender: Sender | undefined = currentSender(),
): CotEvent[] =>
  step.changes.flatMap((change) => {
    const { before, after } = change;
    if (overtakenBy(change, held)) return [];
    if (before) return canChange(before) ? [editEvent(before, () => {}, now)] : [];
    const created = createdItem(after);
    if (!created || !canChange(created)) return [];
    // What phones hold now, which may be a re-issue of it, is what ends.
    return created.corridor
      ? endCreated(held(after.uid) ?? created, now, sender)
      : [deleteEvent(created, now)];
  });
