import { api, type EventResponse } from "../../api.ts";
import { decrementStock, expectedCounts, restoreStock } from "./loss.ts";
import { dataOf, reference } from "./model.ts";
import { editRecord } from "./records.ts";
import { kitText } from "./stock.ts";
import { isUavopsCopy } from "./uavops-copy.ts";
import {
  type Action,
  planResourceChange,
  type ResourceChange,
  stockShortage,
  transition,
} from "./workflow.ts";

/** Why a UAVOps mission's copy takes no action. */
export const READ_ONLY = "UAVOps-tehtävää muutetaan TAKissa, ei BattleLogissa";

export type RunResult =
  | { kind: "done" }
  /**
   * The task was not saved: it changed elsewhere (409), the team was
   * taken or no longer has the amounts, or a save failed. A claim made for
   * it was rolled back; `failed` lists any rollback that didn't land, or is
   * pending a check of the task, for a retry.
   */
  | { kind: "refused"; message: string; failed: ResourceChange[] }
  /** The task moved, but the team did not: offer a retry. */
  | { kind: "partial"; failed: ResourceChange[] };

const head = async (eventId: string): Promise<EventResponse | undefined> => {
  const res = await api.events[":eventId"].$get({ param: { eventId } });
  return res.status === 200 ? await res.json() : undefined;
};

export type ResourceOutcome = "done" | "skipped" | "taken" | "failed";

/**
 * Applies one change to the team as it is now, saved against that
 * version. A 409 means the record changed under us: read it again and plan
 * once more, so a claim that lost the race comes back "taken".
 */
export const applyResourceChange = async (change: ResourceChange): Promise<ResourceOutcome> => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await head(change.eventId);
    if (!row) return "failed";
    const plan = planResourceChange(row, change);
    if (plan.kind === "skip") return "skipped";
    if (plan.kind === "taken") return "taken";
    const res = await api.events[":eventId"].$patch({
      param: { eventId: change.eventId },
      json: { data: plan.data, baseId: row.id },
    });
    if (res.ok) return "done";
    if (res.status !== 409) return "failed";
  }
  return "failed";
};

const attempt = (change: ResourceChange): Promise<ResourceOutcome> =>
  applyResourceChange(change).catch(() => "failed" as const);

const readTask = (eventId: string): Promise<EventResponse | undefined> =>
  head(eventId).catch(() => undefined);

/** The team a task's version references. */
const referenced = (task: EventResponse): Set<string | undefined> =>
  new Set([reference(dataOf(task).tiimi)?.eventId]);

/**
 * Pending rollbacks (`unlessReferenced`) need the task as it is now: those of a
 * task that can't be read stay pending; those its current version references
 * are dropped, since the save they were waiting on landed.
 */
const checkPending = async (
  changes: ResourceChange[],
): Promise<{ ready: ResourceChange[]; pending: ResourceChange[] }> => {
  const ids = [...new Set(changes.filter((c) => c.unlessReferenced).map((c) => c.task.eventId))];
  const tasks = new Map(
    await Promise.all(ids.map(async (id) => [id, await readTask(id)] as const)),
  );
  const ready: ResourceChange[] = [];
  const pending: ResourceChange[] = [];
  for (const c of changes) {
    if (!c.unlessReferenced) ready.push(c);
    else {
      const task = tasks.get(c.task.eventId);
      if (!task) pending.push(c);
      else if (!referenced(task).has(c.eventId)) ready.push(c);
    }
  }
  return { ready, pending };
};

/** Applies the changes; returns the ones that did not land. */
export const applyResourceChanges = async (
  changes: ResourceChange[],
): Promise<ResourceChange[]> => {
  const { ready, pending } = await checkPending(changes);
  const outcomes = await Promise.all(ready.map(attempt));
  return [
    ...pending,
    ...ready.filter((_, i) => outcomes[i] === "failed" || outcomes[i] === "taken"),
  ];
};

export const CONFLICT = "Tehtävää muutettiin toisaalla. Tarkista ja yritä uudelleen.";
const SAVE_FAILED = "Tallennus epäonnistui";
const STOCK_UNREAD = "Tiimin kalustoa ei voitu tarkistaa. Yritä uudelleen.";
export const UNSURE = "Tallennuksen tila epäselvä. Tarkista tehtävä.";
/** The task's save state is unknown after its losses were taken off the team's stock. */
export const lossUnsure = (team: string) =>
  `Tallennuksen tila epäselvä. Tarkista tehtävä ja tiimin ${team} kalusto ennen kuin raportoit uudelleen.`;
/** The losses were taken off the stock, the task wasn't saved, and putting them back failed. */
export const lossNotRestored = (team: string, lost: string) =>
  `Kalustoa ei saatu palautettua: lisää ${lost} takaisin tiimille ${team} Tiimit-näkymässä ennen kuin raportoit uudelleen.`;

/**
 * Runs one button. Amounts the task takes are checked against its team's
 * stock as it is now (a team held by a task can't lower it, so the check
 * holds until the save). The team is claimed first, against its own
 * version and stamped with this press's token, so two presses can never both
 * take the same one. Then the task is saved against the version shown: a 409
 * is refused, never overwritten. Last come the state changes the new status
 * brings (take-off, release); those that fail are offered for a retry.
 *
 * A claim refused or failed means the task was never sent: this press's
 * claims are rolled back straight away. A refused or failed task save rolls
 * back only what the task's current version doesn't reference: the save may
 * have landed with its response lost, or another press may have saved the
 * same picks. When the task can't be read either, the rollback stays pending
 * and the retry reads the task again first.
 *
 * Losses typed at the report or cancel are taken off the team's stock before
 * the task is saved, from the counts read here, just before (decrementStock):
 * a count changed between that read and the save refuses the press with
 * nothing saved. A change made before the press (while the view was open) is
 * not caught: the losses come off the count as it is then. A second or stale
 * press on the same task is refused by the task's own 409, and its losses
 * are put back. If the task save is refused or fails, the losses are put
 * back, unless the task shows this press's version saved. Left as they are, with a message, when
 * the task can't be read, or when putting them back fails: the one way a
 * stock can stay lowered without its report (and a second report would take
 * it off again), which the message says to check in Tiimit.
 */
export const runAction = async (
  task: EventResponse,
  action: Action,
  ctx: { by: string; now: Date },
): Promise<RunResult> => {
  // TAK owns a UAVOps mission's copy: BattleLog only keeps the record of it.
  if (isUavopsCopy(task)) return { kind: "refused", message: READ_ONLY, failed: [] };
  const next = transition(task, action, ctx);
  if ("error" in next) return { kind: "refused", message: next.error, failed: [] };
  if (next.stock) {
    const team = await head(next.stock.team.eventId).catch(() => undefined);
    if (!team) return { kind: "refused", message: STOCK_UNREAD, failed: [] };
    const short = stockShortage(team, next.stock.team.label, next.stock.kalusto);
    if (short) return { kind: "refused", message: short, failed: [] };
  }
  // Losses go off the team's stock first, so a task saved Raportoitu or
  // Peruttu always has them taken off. A refused or failed task save puts them back.
  const loss = next.loss;
  if (loss) {
    const team = await head(loss.team.eventId).catch(() => undefined);
    if (!team) return { kind: "refused", message: STOCK_UNREAD, failed: [] };
    const saved = await editRecord(
      loss.team.eventId,
      decrementStock(loss.menetetty, expectedCounts(team, loss.menetetty)),
    );
    if (!saved.ok) return { kind: "refused", message: saved.message, failed: [] };
  }
  /** This press's history entry: whether the task as read now is the version it saved. */
  const entry = (next.data.historia as unknown[]).at(-1) as { by: string; at: string };
  const landed = (current: EventResponse): boolean => {
    const history = dataOf(current).historia;
    const last = Array.isArray(history) ? (history.at(-1) as Partial<typeof entry>) : undefined;
    return last?.by === entry.by && last?.at === entry.at;
  };
  /**
   * The task save was refused (`sure`: it never landed) or failed: put the
   * losses back unless the save is known to have landed. Unknown keeps them off.
   */
  const undoLoss = async (result: RunResult, sure: boolean): Promise<RunResult> => {
    if (!loss || result.kind !== "refused") return result;
    if (!sure) {
      const current = await readTask(task.eventId);
      if (!current) return { ...result, message: lossUnsure(loss.team.label) };
      if (landed(current)) return result;
    }
    const restored = await editRecord(loss.team.eventId, restoreStock(loss.menetetty));
    return restored.ok
      ? result
      : {
          ...result,
          message: `${result.message} ${lossNotRestored(loss.team.label, kitText(loss.menetetty))}`,
        };
  };

  const token = crypto.randomUUID();
  const claimed: ResourceChange[] = [];
  const rollback = (): ResourceChange[] =>
    claimed.map((c): ResourceChange => ({ ...c, kind: "release", tila: "vapaa" }));

  /** The task PATCH was never sent: nothing can reference this press's claims. */
  const refuseClaim = async (message: string): Promise<RunResult> => ({
    kind: "refused",
    message,
    failed: await applyResourceChanges(rollback()),
  });

  const refuseSave = async (message: string): Promise<RunResult> => {
    if (!claimed.length) return { kind: "refused", message, failed: [] };
    const current = await readTask(task.eventId);
    // Unknown whether the save landed: keep the claims, pending a check of the task.
    if (!current)
      return {
        kind: "refused",
        message: UNSURE,
        failed: rollback().map((c) => ({ ...c, unlessReferenced: true })),
      };
    const kept = referenced(current);
    return {
      kind: "refused",
      message,
      failed: await applyResourceChanges(rollback().filter((c) => !kept.has(c.eventId))),
    };
  };

  const claims = next.resources
    .filter((c) => c.kind === "claim")
    .map((c) => ({ ...c, claim: token }));
  for (const claim of claims) {
    const outcome = await attempt(claim);
    if (outcome === "taken") return refuseClaim(`${claim.label} ei ole enää vapaa`);
    if (outcome === "failed") {
      // Its response may be what failed: roll it back too (only if it carries our token).
      claimed.push(claim);
      return refuseClaim(`${claim.label}: ${SAVE_FAILED.toLowerCase()}`);
    }
    if (outcome === "done") claimed.push(claim);
  }
  try {
    const res = await api.events[":eventId"].$patch({
      param: { eventId: task.eventId },
      json: { data: next.data, baseId: task.id },
    });
    if (res.status === 409) {
      const body = await res.json().catch(() => null);
      return undoLoss(
        await refuseSave(
          body && "code" in body && body.code === "rule_conflict" ? body.error : CONFLICT,
        ),
        true,
      );
    }
    if (!res.ok) return undoLoss(await refuseSave(SAVE_FAILED), false);
  } catch {
    return undoLoss(await refuseSave(SAVE_FAILED), false);
  }
  const failed = await applyResourceChanges(next.resources.filter((c) => c.kind !== "claim"));
  return failed.length ? { kind: "partial", failed } : { kind: "done" };
};
