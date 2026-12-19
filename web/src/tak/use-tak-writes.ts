import { useState } from "react";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import { draftOf, editPlan, type Plan, type PlanEntry } from "./plans/plans.ts";
import { takStore } from "./session.ts";
import { type UndoStep, withStep } from "./undo.ts";

/** Map changes are staged locally. Broadcasting is a separate action in Plans. */
export const useTakWrites = ({
  activePlan,
  plans,
  missionItem,
  blockedReason,
  callsign,
}: {
  activePlan: Plan | undefined;
  plans: Plan[];
  missionItem: (uid: string) => TakItem | undefined;
  blockedReason: string | undefined;
  callsign: string | null | undefined;
}) => {
  const writeReason =
    blockedReason ??
    (!activePlan ? "Open Plans and activate a plan to save changes locally" : undefined);
  const stageAll = (plan: Plan, events: CotEvent[]) => {
    const add: PlanEntry[] = [];
    const remove: string[] = [];
    for (const event of events) {
      const existing = takStore.get(event.uid) ?? missionItem(event.uid);
      // Deleting an item that exists only in the plan just drops its draft.
      if (toChange(event)?.kind === "delete" && !existing && draftOf(plan, event.uid))
        remove.push(event.uid);
      else add.push({ event, basedOn: existing?.time });
    }
    editPlan(plan, { add, remove });
  };
  const [undoSteps, setUndoSteps] = useState<UndoStep[]>([]);
  /** Stages one action's changes and remembers how to take them back. */
  const submitAll = (events: CotEvent[]) => {
    if (!activePlan || events.length === 0 || writeReason) return;
    // From the store and the stored plan: two quick changes would both see the last render's state.
    const changes = events.map((after) => {
      const draft = draftOf(activePlan, after.uid) ?? null;
      const drafted = draft && toChange(draft.event);
      const before =
        (drafted?.kind === "upsert" ? drafted.item : undefined) ??
        takStore.get(after.uid) ??
        missionItem(after.uid);
      return { before, after, draft };
    });
    setUndoSteps((steps) => withStep(steps, { planId: activePlan.id, changes }));
    stageAll(activePlan, events);
  };
  const submit = (event: CotEvent) => submitAll([event]);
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
      : latestStep && latestStep.planId !== activePlan?.id
        ? `Activate plan ${plans.find((p) => p.id === latestStep.planId)?.name ?? "(deleted)"} to undo this change`
        : undefined);
  const undo = () => {
    if (!activePlan || !latestStep || undoReason) return;
    setUndoSteps(undoSteps.slice(0, -1));
    const add: PlanEntry[] = [];
    const remove: string[] = [];
    for (const { before, after, draft } of latestStep.changes) {
      if (before && !canChange(before)) continue;
      if (draft) add.push(draft);
      else remove.push(after.uid);
    }
    editPlan(activePlan, { add, remove });
  };
  return {
    writeReason,
    submitAll,
    submit,
    readOnlyReason,
    canChange,
    latestStep,
    undoReason,
    undo,
  };
};
