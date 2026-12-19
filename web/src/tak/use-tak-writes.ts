import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { publish } from "./commands.ts";
import { newerCopy } from "./corridors/held.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import { labelOf } from "./items.ts";
import { draftOf, editPlan, type Plan, type PlanEntry } from "./plans/plans.ts";
import { type TakStatus, takStore } from "./session.ts";
import { overtaken, undoEvents, type UndoStep, withoutItem, withStep } from "./undo.ts";

/** Changes to TAK items, into the active plan or straight to TAK, and undoing them. */
export const useTakWrites = ({
  activePlan,
  plans,
  missionItem,
  blockedReason,
  callsign,
  connection,
  afterUndo,
}: {
  activePlan: Plan | undefined;
  plans: Plan[];
  missionItem: (uid: string) => TakItem | undefined;
  blockedReason: string | undefined;
  callsign: string | null | undefined;
  connection: TakStatus["connection"];
  /** Hears what an undo sent straight to TAK and TAK's answer for each. */
  afterUndo?: (events: CotEvent[], confirmed: boolean[]) => void;
}) => {
  /** Where new items and changes go: the active plan, in one save, or straight to TAK. */
  const sendAll = (events: CotEvent[]): Promise<boolean[]> => {
    if (!activePlan) {
      return Promise.all(events.map((event) => publish(event).catch(() => false)));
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
    return Promise.resolve(events.map(() => true));
  };
  const [undoSteps, setUndoSteps] = useState<UndoStep[]>([]);
  /**
   * Sends one action's writes and remembers how to take them back; says per event whether
   * TAK confirmed it (a plan always does). `undo: false` records nothing, for a change
   * that undo could not safely reverse.
   */
  const submitAll = (events: CotEvent[], { undo = true } = {}): Promise<boolean[]> => {
    if (blockedReason) return Promise.resolve(events.map(() => false));
    if (events.length === 0) return Promise.resolve([]);
    // From the store and the stored plan: two quick changes would both see the last render's state.
    const changes = events.map((after) => {
      const draft = activePlan ? (draftOf(activePlan, after.uid) ?? null) : undefined;
      const drafted = draft && toChange(draft.event);
      // A corridor's later copy, live or in a feed: undo puts back the one phones hold, not an older one.
      const before =
        (drafted?.kind === "upsert" ? drafted.item : undefined) ??
        newerCopy(takStore.get(after.uid), missionItem(after.uid));
      return { before, after, draft };
    });
    if (undo) setUndoSteps((steps) => withStep(steps, { planId: activePlan?.id, changes }));
    return sendAll(events);
  };
  /** Drops a corridor's earlier undo steps, for when it changed version. */
  const forget = (uid: string) => setUndoSteps((steps) => withoutItem(steps, uid));
  const submit = (event: CotEvent) => void submitAll([event]);
  const readOnlyReason = (item: TakItem) => {
    if (blockedReason) return blockedReason;
    if (item.team) return "A TAK user's own position comes from their device";
    if (!callsign) return "No callsign: open BattleLog from the deploy app to change TAK items";
    if (!activePlan && connection !== "live") return "Not connected to TAK";
  };
  const canChange = (item: TakItem) => !readOnlyReason(item);
  const latestStep = undoSteps.at(-1);
  const undoReason = blockedReason
    ? blockedReason
    : !callsign
      ? "No callsign: open BattleLog from the deploy app to change TAK items"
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
    // The live copy or a feed's, whichever is later: either may carry someone else's change.
    const held = (uid: string) => newerCopy(takStore.get(uid), missionItem(uid));
    for (const item of overtaken(latestStep, held)) {
      notifications.show({
        color: "warning",
        message: `${labelOf(item)} was changed on TAK by ${item.corridor?.by ?? "someone else"} since, so Undo left it as it is.`,
      });
    }
    const events = undoEvents(latestStep, canChange, Date.now(), held);
    void sendAll(events).then((confirmed) => afterUndo?.(events, confirmed));
  };
  return { submitAll, submit, forget, readOnlyReason, canChange, latestStep, undoReason, undo };
};
