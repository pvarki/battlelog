import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { type CotEvent, type TakItem, toChange } from "../core/cot.ts";
import { noCallsign } from "../core/identity.ts";
import { type TakStatus, takStore } from "../core/session.ts";
import { publish } from "../core/writes.ts";
import { draftOf, editPlan, type Plan, type PlanEntry } from "../plans/plans.ts";
import { notifyWrite } from "../ui/notify.ts";
import { afterUndo, undoEvents, type UndoStep, withStep } from "./undo.ts";

/** Changes to TAK items, into the active plan or straight to TAK, and undoing them. */
export const useTakWrites = ({
  activePlan,
  plans,
  missionItem,
  blockedReason,
  callsign,
  connection,
}: {
  activePlan: Plan | undefined;
  plans: Plan[];
  missionItem: (uid: string) => TakItem | undefined;
  blockedReason: string | undefined;
  callsign: string | null | undefined;
  connection: TakStatus["connection"];
}) => {
  /** Where new items and changes go: the active plan, in one save, or straight to TAK. */
  const sendAll = (events: CotEvent[]) => {
    if (!activePlan) {
      for (const event of events) void publish(event).then(notifyWrite);
      return;
    }
    const add: PlanEntry[] = [];
    const remove: string[] = [];
    for (const event of events) {
      const existing = takStore.get(event.uid) ?? missionItem(event.uid);
      // Deleting an item that exists only in the plan just drops its draft.
      if (toChange(event)?.kind === "delete" && !existing && draftOf(activePlan, event.uid))
        remove.push(event.uid);
      else add.push({ event, basedOn: existing?.time });
    }
    editPlan(activePlan, { add, remove });
  };
  const [undoSteps, setUndoSteps] = useState<UndoStep[]>([]);
  /** Sends one action's writes and remembers how to take them back. */
  const submitAll = (events: CotEvent[]) => {
    if (events.length === 0 || blockedReason) return;
    // From the store and the stored plan: two quick changes would both see the last render's state.
    const changes = events.map((after) => {
      const draft = activePlan ? (draftOf(activePlan, after.uid) ?? null) : undefined;
      const drafted = draft && toChange(draft.event);
      const before =
        (drafted?.kind === "upsert" ? drafted.item : undefined) ??
        takStore.get(after.uid) ??
        missionItem(after.uid);
      return { before, after, draft };
    });
    setUndoSteps((steps) => withStep(steps, { planId: activePlan?.id, changes }));
    sendAll(events);
  };
  const submit = (event: CotEvent) => submitAll([event]);
  const readOnlyReason = (item: TakItem) => {
    if (blockedReason) return blockedReason;
    if (item.team) return "A TAK user's own position comes from their device";
    if (!callsign) return noCallsign("change TAK items");
    if (!activePlan && connection !== "live") return "Not connected to TAK";
  };
  const canChange = (item: TakItem) => !readOnlyReason(item);
  const latestStep = undoSteps.at(-1);
  const undoReason = blockedReason
    ? blockedReason
    : !callsign
      ? noCallsign("change TAK items")
      : latestStep && latestStep.planId !== activePlan?.id
        ? latestStep.planId
          ? `The latest change went into plan ${plans.find((p) => p.id === latestStep.planId)?.name ?? "(deleted)"}: make it active to undo it`
          : "The latest change went straight to TAK: switch to Live to undo it"
        : !activePlan && connection !== "live"
          ? "Not connected to TAK"
          : undefined;
  const undo = () => {
    if (!latestStep || undoReason) return;
    setUndoSteps(undoSteps.slice(0, -1));
    if (latestStep.planId && activePlan) {
      // A plan's undo puts its drafts back as they were; re-staging old versions would publish them.
      const add: PlanEntry[] = [];
      const remove: string[] = [];
      for (const { before, after, draft } of latestStep.changes) {
        if (before && !canChange(before)) continue;
        if (draft) add.push(draft);
        else remove.push(after.uid);
      }
      editPlan(activePlan, { add, remove });
      return;
    }
    const latestTime = (uid: string) =>
      takStore.get(uid)?.time ?? takStore.deletedAt(uid) ?? missionItem(uid)?.time;
    const events = undoEvents(latestStep, canChange, latestTime);
    setUndoSteps(afterUndo(undoSteps.slice(0, -1), latestStep, events));
    sendAll(events);
    if (events.length < latestStep.changes.length)
      notifications.show({
        color: "warning",
        title: "Not everything was undone",
        message:
          "Items changed by someone else since, or that you can't change, were left as they are.",
      });
  };
  return { submitAll, submit, readOnlyReason, canChange, latestStep, undoReason, undo };
};
