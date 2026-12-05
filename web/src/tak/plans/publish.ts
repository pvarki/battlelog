import { type TakChange, toChange } from "../core/cot.ts";
import { writeTime } from "../core/cot-edit.ts";
import { sendDataPackage } from "../core/datapackage.ts";
import type { Sender } from "../core/identity.ts";
import { publish } from "../core/writes.ts";
import { safeZipName } from "../core/zip.ts";
import type { Mission } from "../missions/missions.ts";
import { addItems, ensureSubscribed, removeItems } from "../missions/writes.ts";
import { exportPlan } from "./plan-files.ts";
import { type Plan, planById, type PlanEntry, savePlan } from "./plans.ts";

/** Plans out to TAK: published to everyone or into a mission, or sent to chosen users. */

/** The plan with every draft re-issued now, keeping each one's lifetime, so receivers take it as current. */
export const reissuePlan = (plan: Plan, now = Date.now()): Plan => ({
  ...plan,
  entries: plan.entries.map((entry) => {
    const at = writeTime(entry.event, now);
    return {
      ...entry,
      event: {
        ...entry.event,
        time: at,
        start: at,
        stale: at + (entry.event.stale - entry.event.time),
      },
    };
  }),
});

/** Sends every draft to TAK, re-issued now; resolves to the drafts TAK confirmed. */
const sendDrafts = async (plan: Plan): Promise<PlanEntry[]> => {
  const results = await Promise.all(reissuePlan(plan).entries.map((entry) => publish(entry.event)));
  return plan.entries.filter((_, i) => results[i] === "confirmed");
};

// The whole draft: two tabs can make different edits of an item in the same millisecond.
const draftKey = (entry: PlanEntry) => JSON.stringify(entry);

const dropFromPlan = (plan: Plan, done: ReadonlySet<PlanEntry>) => {
  // Drafts added or changed while publishing aren't the ones that were done: keep them.
  // By content, not identity: another tab's save replaces every entry with a copy.
  const doneKeys = new Set([...done].map(draftKey));
  const current = planById(plan.id);
  if (current)
    savePlan({ ...current, entries: current.entries.filter((e) => !doneKeys.has(draftKey(e))) });
};

/**
 * Sends every draft to TAK, re-issued now. Drafts TAK confirms leave the plan;
 * the rest stay so nothing is lost. Returns how many went out.
 */
export const publishPlan = async (plan: Plan): Promise<{ sent: number; kept: number }> => {
  const published = await sendDrafts(plan);
  dropFromPlan(plan, new Set(published));
  return { sent: published.length, kept: plan.entries.length - published.length };
};

const targetUid = (change: TakChange) => (change.kind === "upsert" ? change.item.uid : change.uid);

/** What the drafts change in a mission: items drawn or edited join it, deleted ones leave it. */
export const missionChanges = (entries: PlanEntry[], itemUids: readonly string[]) => {
  const changes = entries.flatMap(({ event }) => toChange(event) ?? []);
  return {
    add: changes.flatMap((c) => (c.kind === "upsert" ? [c.item.uid] : [])),
    remove: changes.flatMap((c) =>
      c.kind === "delete" && itemUids.includes(c.uid) ? [c.uid] : [],
    ),
  };
};

/**
 * Publishes the drafts as live CoT, then adds their items to the mission in
 * one change and takes staged deletes out of it. A draft leaves the plan only
 * once it is both on TAK and in (or out of) the mission; `notInMission`
 * names the uids that aren't.
 */
export const publishPlanToMission = async (
  plan: Plan,
  mission: Pick<Mission, "name" | "itemUids">,
  clientUid: string,
): Promise<{ sent: number; kept: number; notInMission: string[] }> => {
  // Before sending anything: TAK silently ignores mission changes from non-subscribers.
  await ensureSubscribed(mission.name, clientUid);
  const published = await sendDrafts(plan);
  const { add, remove } = missionChanges(published, mission.itemUids);
  const missed = new Set([
    ...(add.length ? await addItems(mission.name, add, clientUid) : []),
    ...(remove.length ? await removeItems(mission.name, remove, clientUid) : []),
  ]);
  const done = published.filter((entry) => {
    const change = toChange(entry.event);
    return !change || !missed.has(targetUid(change));
  });
  dropFromPlan(plan, new Set(done));
  return {
    sent: published.length,
    kept: plan.entries.length - done.length,
    notInMission: [...missed],
  };
};

/** The plan as a data package for `callsigns`; ATAK imports its items on receipt. */
export const sendPlan = async (plan: Plan, sender: Sender, callsigns: string[]) => {
  const zip = new Uint8Array(await exportPlan(reissuePlan(plan)).arrayBuffer());
  await sendDataPackage(zip, `${safeZipName(plan.name)}.zip`, plan.name, sender, callsigns);
};
