import type { EventResponse } from "../../api.ts";
import { lossMismatch } from "./loss.ts";
import {
  type CorridorRef,
  dataOf,
  FREE,
  type HistoryEntry,
  isDeleted,
  ON_TASK,
  type Reference,
  reference,
  RESULTS,
  type TaskStatus,
  taskStatus,
  type TeamState,
  teamState,
} from "./model.ts";
import { type Allocation, teamStock } from "./stock.ts";

/** A button press on a task. Each one moves the status forward, never back. */
export type Action =
  | {
      kind: "assign";
      tiimi: Reference | undefined;
      /** A typed slot or a TAK corridor; neither is reserved. */
      kaytava: CorridorRef | undefined;
      ohjaustaajuus: string;
      videotaajuus: string;
      huomio: string;
    }
  | {
      kind: "cancel";
      reason: string;
      /** What of the task's gear the team lost before take-off (loss.ts); none when absent. */
      menetetty?: Allocation[];
    }
  | {
      kind: "ready";
      /**
       * What the team takes from its stock, checked against its free stock by
       * the caller. May be empty: a team can fly without gear from its stock.
       */
      kalusto: Allocation[];
      /** The frequencies the team flies on: TOC's, or the team's change. Empty clears. */
      ohjaustaajuus: string;
      videotaajuus: string;
    }
  | { kind: "launch" }
  | {
      kind: "report";
      tulos: string;
      havainnot: string;
      /** What of the task's gear the team lost on the flight (loss.ts); none when absent. */
      menetetty?: Allocation[];
    };

export type ActionKind = Action["kind"];

const FROM: Record<ActionKind, readonly TaskStatus[]> = {
  assign: ["Pyyntö"],
  cancel: ["Pyyntö", "Kohdistettu", "Valmis lähtöön"],
  ready: ["Kohdistettu"],
  launch: ["Valmis lähtöön"],
  report: ["Lennossa"],
};

const TO: Record<ActionKind, TaskStatus> = {
  assign: "Kohdistettu",
  cancel: "Peruttu",
  ready: "Valmis lähtöön",
  launch: "Lennossa",
  report: "Raportoitu",
};

/** Whether the button applies to a task in this status. */
export const canDo = (status: TaskStatus | undefined, kind: ActionKind): boolean =>
  status !== undefined && FROM[kind].includes(status);

/** Required inputs the action is missing, by input name. */
export const actionErrors = (action: Action): Record<string, string> => {
  const errors: Record<string, string> = {};
  if (action.kind === "assign") {
    if (!action.tiimi) errors.tiimi = "Pakollinen";
  }
  if (action.kind === "cancel" && !action.reason.trim()) errors.reason = "Pakollinen";
  if (action.kind === "report") {
    if (!RESULTS.includes(action.tulos as (typeof RESULTS)[number])) errors.tulos = "Pakollinen";
    if (!action.havainnot.trim()) errors.havainnot = "Pakollinen";
  }
  return errors;
};

/**
 * A team change that follows the task. The team says which task holds it
 * (`data.tehtava`), so a task only ever changes the team it holds:
 * - claim: take a free team for `task` (state vapaa, then tehtävällä),
 *   stamped with this attempt's `claim` token;
 * - release: free a team `task` holds. One made ei käytettävissä keeps that
 *   state; one held by another task is left alone. With a `claim` token it is
 *   a rollback, and frees only the team that attempt stamped.
 * Take-off changes no team: it stays tehtävällä while the task is Lennossa.
 * Drones are types, not airframes: a task claims none, and the team picks
 * its amounts at Valmis lähtöön (see Transition.stock).
 */
export type ResourceChange = {
  eventId: string;
  label: string;
  kind: "claim" | "release";
  tila: TeamState;
  task: Reference;
  /** One button press's token: a claim stamps it, its rollback needs it. */
  claim?: string;
  /**
   * A rollback left pending because the task's save state was unknown: apply
   * it only if the task's current version does not reference the record.
   */
  unlessReferenced?: true;
};

export type Transition = {
  status: TaskStatus;
  /** The task's whole new `data` (PATCH replaces data). */
  data: Record<string, unknown>;
  resources: ResourceChange[];
  /**
   * Amounts the task takes from its team's stock: the save is refused when the
   * team, as it is now, has fewer than these.
   */
  stock?: { team: Reference; kalusto: Allocation[] };
  /**
   * Amounts the team lost, taken off its stock before the task is saved (see
   * runAction): none when absent.
   */
  loss?: { team: Reference; menetetty: Allocation[] };
};

/** Sets each trimmed value on `data`, or removes its key when it is empty. */
const setTexts = (
  data: Record<string, unknown>,
  values: readonly (readonly [string, string])[],
) => {
  for (const [key, value] of values) {
    if (value.trim()) data[key] = value.trim();
    else delete data[key];
  }
};

/**
 * The task data and resource changes one action makes, or an error when the
 * task is not in a status the action applies to or a required input is empty.
 */
export const transition = (
  task: Pick<EventResponse, "data" | "eventId" | "header">,
  action: Action,
  ctx: { by: string; now: Date },
): Transition | { error: string } => {
  const from = taskStatus(task);
  if (!canDo(from, action.kind)) return { error: `Ei sallittu tilassa ${from ?? "tuntematon"}` };
  if (Object.keys(actionErrors(action)).length) return { error: "Täytä pakolliset kentät" };
  const status = TO[action.kind];
  const at = ctx.now.toISOString();
  const old = dataOf(task);
  const history = Array.isArray(old.historia) ? old.historia : [];
  const entry: HistoryEntry = { tila: status, by: ctx.by, at };
  const data: Record<string, unknown> = { ...old, tila: status, historia: [...history, entry] };
  const tiimi = reference(old.tiimi);
  const self: Reference = { eventId: task.eventId, label: task.header };
  const change = (r: Reference, kind: ResourceChange["kind"], tila: ResourceChange["tila"]) =>
    ({ eventId: r.eventId, label: r.label, kind, tila, task: self }) satisfies ResourceChange;
  const release = tiimi ? [change(tiimi, "release", FREE)] : [];
  let resources: ResourceChange[] = [];

  // The report or cancel says what of the task's gear was lost.
  const lost =
    action.kind === "report" || action.kind === "cancel"
      ? (action.menetetty ?? []).filter((l) => l.maara > 0)
      : [];
  if (lost.length) {
    const mismatch = lossMismatch(task, lost);
    if (mismatch) return { error: mismatch };
    if (!tiimi) return { error: "Tehtävällä ei ole tiimiä" };
    data.menetetty = lost;
  }
  const loss = lost.length && tiimi ? { loss: { team: tiimi, menetetty: lost } } : {};

  switch (action.kind) {
    case "assign": {
      // actionErrors guarantees the team.
      const t = action.tiimi as Reference;
      data.tiimi = t;
      if (action.kaytava) data.kaytava = action.kaytava;
      else delete data.kaytava;
      setTexts(data, [
        ["ohjaustaajuus", action.ohjaustaajuus],
        ["videotaajuus", action.videotaajuus],
        ["toc_huomio", action.huomio],
      ]);
      resources = [change(t, "claim", ON_TASK)];
      break;
    }
    case "cancel":
      data.peruutus_syy = action.reason.trim();
      resources = release;
      break;
    case "ready": {
      if (!tiimi) return { error: "Tehtävällä ei ole tiimiä" };
      const kalusto = action.kalusto.filter((a) => a.maara > 0);
      data.kalusto = kalusto;
      // An older task's single drone pick gives way to the amounts.
      delete data.drone;
      // The team may change the frequencies TOC assigned.
      setTexts(data, [
        ["ohjaustaajuus", action.ohjaustaajuus],
        ["videotaajuus", action.videotaajuus],
      ]);
      return { status, data, resources, stock: { team: tiimi, kalusto } };
    }
    case "launch":
      data.alkoi = at;
      break;
    case "report":
      data.paattyi = at;
      data.tulos = action.tulos;
      data.havainnot = action.havainnot.trim();
      resources = release;
      break;
  }
  return { status, data, resources, ...loss };
};

/** What a resource change does to the record as it is now. */
export type ResourcePlan =
  | { kind: "write"; data: Record<string, unknown> }
  /** Nothing to do: already done, or the record isn't this task's to change. */
  | { kind: "skip" }
  /** A claim on a record that isn't free. */
  | { kind: "taken" };

export const planResourceChange = (
  record: Pick<EventResponse, "data">,
  change: ResourceChange,
): ResourcePlan => {
  const data = dataOf(record);
  const state = teamState(record);
  const holder = data.tehtava as { eventId?: unknown; claim?: unknown } | null | undefined;
  const held = reference(data.tehtava)?.eventId === change.task.eventId;
  // Stamped by this very attempt: only then is a claim ours to skip or roll back.
  const ours = held && change.claim !== undefined && holder?.claim === change.claim;
  switch (change.kind) {
    case "claim":
      // A retry of this attempt's claim that already landed.
      if (ours && state === change.tila) return { kind: "skip" };
      // A team deleted since the list was read still says vapaa: it can't be taken.
      if (state !== FREE || isDeleted(record)) return { kind: "taken" };
      return {
        kind: "write",
        data: { ...data, tila: change.tila, tehtava: { ...change.task, claim: change.claim } },
      };
    case "release": {
      if (change.claim !== undefined ? !ours : !held) return { kind: "skip" };
      const rest = { ...data };
      delete rest.tehtava;
      return {
        kind: "write",
        // Only a team on the task goes back to vapaa (an older "lennossa" too);
        // ei käytettävissä (or an older "lepo") was set by hand and stays.
        data: { ...rest, tila: state === ON_TASK ? FREE : data.tila },
      };
    }
  }
};

/**
 * Why the team, as it is now, can't give the amounts: its stock has fewer
 * than asked of something. Undefined when it covers them all.
 */
export const stockShortage = (
  team: Pick<EventResponse, "data">,
  label: string,
  kalusto: Allocation[],
): string | undefined => {
  const stock = teamStock(team);
  const short = kalusto.filter((a) => a.maara > (stock.get(a.eventId) ?? 0));
  return short.length
    ? `${label}: kalustoa ei ole enää tarpeeksi (${short
        .map((a) => `${a.label} ${stock.get(a.eventId) ?? 0} / ${a.maara}`)
        .join(", ")})`
    : undefined;
};
