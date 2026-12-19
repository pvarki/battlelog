import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { newerCopy } from "./corridors/held.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import { labelOf } from "./items.ts";
import {
  draftOf,
  editPlan,
  ensureLocalPlan,
  LOCAL_PLAN_ID,
  type Plan,
  type PlanEntry,
  type PlansState,
} from "./plans/plans.ts";
import { takStore } from "./session.ts";
import { overtaken, type UndoStep, withoutItem, withStep } from "./undo.ts";

/**
 * Map changes are kept in this browser, in the active plan or else in My
 * drafts, as ATAK keeps a placed marker. Sending is always a separate action.
 */
export const useTakWrites = ({
  activePlan,
  plans: { plans, status },
  missionItem,
  blockedReason,
  callsign,
}: {
  activePlan: Plan | undefined;
  plans: PlansState;
  missionItem: (uid: string) => TakItem | undefined;
  blockedReason: string | undefined;
  callsign: string | null | undefined;
}) => {
  // Writing before stored drafts are read would replace them with an empty copy.
  const writeReason =
    blockedReason ??
    (status === "loading"
      ? "Opening your drafts…"
      : status === "failed"
        ? "Your drafts couldn't be read from this browser, so changes are held back: reload"
        : undefined);
  const target = () => activePlan ?? ensureLocalPlan();
  const targetId = activePlan?.id ?? LOCAL_PLAN_ID;
  const stageAll = (plan: Plan, events: CotEvent[], replaces?: string) => {
    const add: PlanEntry[] = [];
    const remove: string[] = [];
    for (const event of events) {
      const existing = takStore.get(event.uid) ?? missionItem(event.uid);
      const draft = draftOf(plan, event.uid);
      // Deleting an item that exists only in the plan just drops its draft.
      if (toChange(event)?.kind === "delete" && !existing && draft) remove.push(event.uid);
      else {
        // A later edit of a replacement still replaces the same corridor.
        const replaced = replaces ?? draft?.replaces;
        add.push({ event, basedOn: existing?.time, ...(replaced && { replaces: replaced }) });
      }
    }
    editPlan(plan, { add, remove });
  };
  const [undoSteps, setUndoSteps] = useState<UndoStep[]>([]);
  /**
   * Stages one action's changes and remembers how to take them back; says per event whether
   * it was staged. `undo: false` records nothing, for a change that undo could not safely reverse.
   * `replaces` is the uid of the corridor these replace, whose feeds they join when broadcast.
   */
  const submitAll = (
    events: CotEvent[],
    { undo = true, replaces }: { undo?: boolean; replaces?: string } = {},
  ): Promise<boolean[]> => {
    if (writeReason) return Promise.resolve(events.map(() => false));
    if (events.length === 0) return Promise.resolve([]);
    const plan = target();
    // From the store and the stored plan: two quick changes would both see the last render's state.
    const changes = events.map((after) => {
      const draft = draftOf(plan, after.uid) ?? null;
      const drafted = draft && toChange(draft.event);
      // A corridor's later copy, live or in a feed: undo puts back the one phones hold, not an older one.
      const before =
        (drafted?.kind === "upsert" ? drafted.item : undefined) ??
        newerCopy(takStore.get(after.uid), missionItem(after.uid));
      return { before, after, draft };
    });
    if (undo) setUndoSteps((steps) => withStep(steps, { planId: plan.id, changes }));
    stageAll(plan, events, replaces);
    return Promise.resolve(events.map(() => true));
  };
  /** Keeps the photo with the item's draft here; nothing is uploaded. */
  const attachPhoto = (item: TakItem, photo: File) => {
    if (writeReason) return;
    const plan = target();
    const draft = draftOf(plan, item.uid);
    const existing = takStore.get(item.uid) ?? missionItem(item.uid);
    editPlan(plan, {
      add: [
        {
          event: draft?.event ?? item.event,
          basedOn: existing?.time,
          photos: [...(draft?.photos ?? []), photo],
        },
      ],
    });
  };
  /** Drops a corridor's earlier undo steps, for when it changed version. */
  const forget = (uid: string) => setUndoSteps((steps) => withoutItem(steps, uid));
  const submit = (event: CotEvent) => void submitAll([event]);
  const readOnlyReason = (item: TakItem) => {
    if (writeReason) return writeReason;
    if (item.team) return "A TAK user's own position comes from their device";
    if (!callsign) return "No callsign: open BattleLog from the deploy app to change TAK items";
  };
  const canChange = (item: TakItem) => !readOnlyReason(item);
  const latestStep = undoSteps.at(-1);
  const undoReason =
    writeReason ??
    (!callsign
      ? "No callsign: open BattleLog from the deploy app to change TAK items"
      : latestStep && latestStep.planId !== targetId
        ? `Switch to ${plans.find((p) => p.id === latestStep.planId)?.name ?? "the deleted plan"} to undo this change`
        : undefined);
  const undo = () => {
    if (!latestStep || undoReason) return;
    const plan = target();
    setUndoSteps(undoSteps.slice(0, -1));
    // The live copy or a feed's, whichever is later: either may carry someone else's change.
    const held = (uid: string) => newerCopy(takStore.get(uid), missionItem(uid));
    const changedSince = new Set<string>();
    for (const item of overtaken(latestStep, held)) {
      changedSince.add(item.uid);
      notifications.show({
        color: "warning",
        message: `${labelOf(item)} was changed on TAK by ${item.corridor?.by ?? "someone else"} since, so Undo left it as it is.`,
      });
    }
    const add: PlanEntry[] = [];
    const remove: string[] = [];
    for (const { before, after, draft } of latestStep.changes) {
      if (before && !canChange(before)) continue;
      if (changedSince.has(after.uid)) continue;
      const photos = draftOf(plan, after.uid)?.photos;
      if (draft) add.push(draft);
      // Photos attached since stay with the item as it was.
      else if (photos && before) add.push({ event: before.event, basedOn: before.time, photos });
      else remove.push(after.uid);
    }
    editPlan(plan, { add, remove });
  };
  return {
    writeReason,
    submitAll,
    submit,
    forget,
    attachPhoto,
    readOnlyReason,
    canChange,
    latestStep,
    undoReason,
    undo,
  };
};
