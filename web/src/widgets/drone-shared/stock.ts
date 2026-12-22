import type { EventResponse } from "../../api.ts";
import { heldBy } from "./hallinta.ts";
import {
  dataOf,
  DRONE_TYPE,
  droneName,
  droneNameOk,
  FUZE_TYPE,
  kmText,
  MUNITION_TYPE,
  reference,
  SPOOL_TYPE,
  type TaskStatus,
  taskStatus,
} from "./model.ts";
import type { Plan } from "./records.ts";

/**
 * Teams hold the counts of drone types, spool lengths, munitions and fuzes; at
 * Valmis lähtöön the team picks the amounts its task takes from its stock. See model.ts for the record shapes.
 */

/** The kinds of resource a team holds, in the order the views list them. */
export const STOCK_TYPES = [DRONE_TYPE, SPOOL_TYPE, MUNITION_TYPE, FUZE_TYPE] as const;
export type StockType = (typeof STOCK_TYPES)[number];

export const STOCK_TITLES: Record<StockType, string> = {
  [DRONE_TYPE]: "Droonit",
  [SPOOL_TYPE]: "Kuitukelat",
  [MUNITION_TYPE]: "Panokset",
  [FUZE_TYPE]: "Sytyttimet",
};

/** An amount of one resource a task takes from its team: `task.data.kalusto[]`. */
export type Allocation = { eventId: string; label: string; tyyppi: StockType; maara: number };

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/** A resource's name: a drone type's Nimi (Malli), a spool's length, a munition's or fuze's header. */
export const resourceName = (record: Pick<EventResponse, "type" | "header" | "data">): string => {
  const d = dataOf(record);
  if (record.type === DRONE_TYPE) return droneName(record);
  if (record.type === SPOOL_TYPE && typeof d.pituus_km === "number") return kmText(d.pituus_km);
  return record.header;
};

/** The team's counts by resource event id (`team.data.kalusto`), whole numbers ≥ 1 only. */
export const teamStock = (team: Pick<EventResponse, "data">): Map<string, number> => {
  const raw = dataOf(team).kalusto;
  const out = new Map<string, number>();
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw))
    for (const [id, n] of Object.entries(raw)) if (isCount(n)) out.set(id, n);
  return out;
};

/** The amounts a task took (`task.data.kalusto`). */
export const taskKit = (task: Pick<EventResponse, "data">): Allocation[] => {
  const raw = dataOf(task).kalusto;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((a): Allocation[] => {
    const ref = reference(a);
    const tyyppi = STOCK_TYPES.find((t) => t === (a as { tyyppi?: unknown }).tyyppi);
    const maara = (a as { maara?: unknown }).maara;
    return ref && tyyppi && isCount(maara) ? [{ ...ref, tyyppi, maara }] : [];
  });
};

/** "2 × Mavic 3T, 1 × 10 km"; empty for none. */
export const kitText = (kit: Allocation[]): string =>
  kit.map((a) => `${a.maara} × ${a.label}`).join(", ");

/** The drones a task took, as text; an older task names the one drone it picked. */
export const taskDrones = (task: Pick<EventResponse, "data">): string =>
  kitText(taskKit(task).filter((a) => a.tyyppi === DRONE_TYPE)) ||
  (reference(dataOf(task).drone)?.label ?? "");

/** The spools, munitions and fuzes a task took, as text. */
export const taskSupplies = (task: Pick<EventResponse, "data">): string =>
  kitText(taskKit(task).filter((a) => a.tyyppi !== DRONE_TYPE));

/**
 * Shown where the gear would be, until the team picks it at Valmis lähtöön.
 * After that, a team that took nothing shows empty (the views draw "—").
 */
export const TEAM_PICKS = "Tiimi valitsee";
const PICKING: readonly TaskStatus[] = ["Pyyntö", "Kohdistettu"];

/** Whether the team has yet to pick the task's gear: not ready yet, and none stored. */
export const kitPending = (task: Pick<EventResponse, "data">): boolean => {
  const status = taskStatus(task);
  return !!status && PICKING.includes(status) && !taskDrones(task) && !taskSupplies(task);
};

/** The drones as the views show them: "Tiimi valitsee" until the team has picked. */
export const shownDrones = (task: Pick<EventResponse, "data">): string =>
  kitPending(task) ? TEAM_PICKS : taskDrones(task);

/** The spools, munitions and fuzes as the views show them, like shownDrones. */
export const shownSupplies = (task: Pick<EventResponse, "data">): string =>
  kitPending(task) ? TEAM_PICKS : taskSupplies(task);

/** Statuses whose amounts are back in the team's stock. */
const FINISHED: readonly TaskStatus[] = ["Raportoitu", "Peruttu"];

/**
 * The amounts the team's unfinished tasks hold, by resource; `except` leaves
 * one task out (the one picking its gear).
 */
export const heldAmounts = (
  tasks: Pick<EventResponse, "eventId" | "data">[],
  teamId: string,
  except?: string,
): Map<string, number> => {
  const out = new Map<string, number>();
  for (const t of tasks) {
    if (t.eventId === except || reference(dataOf(t).tiimi)?.eventId !== teamId) continue;
    const status = taskStatus(t);
    if (!status || FINISHED.includes(status)) continue;
    for (const a of taskKit(t)) out.set(a.eventId, (out.get(a.eventId) ?? 0) + a.maara);
  }
  return out;
};

/** One resource the team holds, with how many are free for a new task. */
export type StockLine = {
  eventId: string;
  label: string;
  tyyppi: StockType;
  count: number;
  free: number;
};

/**
 * The team's stock as lines, by kind then name: only resources that still
 * exist (`resources`, deleted ones already left out). Free = stock − held.
 */
export const stockLines = (
  team: Pick<EventResponse, "data">,
  resources: Pick<EventResponse, "eventId" | "type" | "header" | "data">[],
  held: Map<string, number> = new Map(),
): StockLine[] => {
  const stock = teamStock(team);
  return resources
    .flatMap((r): StockLine[] => {
      const count = stock.get(r.eventId);
      const tyyppi = STOCK_TYPES.find((t) => t === r.type);
      if (!count || !tyyppi) return [];
      const free = Math.max(0, count - (held.get(r.eventId) ?? 0));
      return [{ eventId: r.eventId, label: resourceName(r), tyyppi, count, free }];
    })
    .sort(
      (a, b) =>
        STOCK_TYPES.indexOf(a.tyyppi) - STOCK_TYPES.indexOf(b.tyyppi) ||
        a.label.localeCompare(b.label, "fi", { numeric: true }),
    );
};

/** Whether the line is a drone type whose name breaks the UAVOps plugin's rule (NAME_WARNING). */
export const badDroneName = (line: Pick<StockLine, "tyyppi" | "label">): boolean =>
  line.tyyppi === DRONE_TYPE && !droneNameOk(line.label);

/**
 * What the amounts the team typed at Valmis lähtöön ask for, checked against the team's free
 * stock: the allocations to save, and an error per resource that is not a
 * whole number or is more than is free.
 */
export const planAllocation = (
  lines: StockLine[],
  amounts: Record<string, string | number>,
): { kalusto: Allocation[]; errors: Record<string, string> } => {
  const kalusto: Allocation[] = [];
  const errors: Record<string, string> = {};
  for (const line of lines) {
    const raw = amounts[line.eventId];
    const s = String(raw ?? "").trim();
    if (!s || s === "0") continue;
    const n = Number(s);
    if (!Number.isInteger(n) || n < 0) errors[line.eventId] = "Kokonaisluku";
    else if (n > line.free) errors[line.eventId] = `Vain ${line.free} vapaana`;
    else kalusto.push({ eventId: line.eventId, label: line.label, tyyppi: line.tyyppi, maara: n });
  }
  return { kalusto, errors };
};

/**
 * Sets the team's count of one resource, planned on the team as it is now.
 * `held` is what its unfinished tasks hold: the count can't go below it. While
 * a task holds the team (its current version's `tehtava`), no count can go
 * down at all. Zero takes the resource out of the stock.
 */
export const setStock =
  (resource: { eventId: string; label: string }, count: number, held: number): Plan =>
  (current) => {
    if (!Number.isInteger(count) || count < 0) return { error: "Kokonaisluku ≥ 0" };
    if (count < held) return { error: `${resource.label}: tehtävillä ${held} kpl` };
    // A task claimed the team on this version's stock: it may grow, not shrink.
    const task = heldBy(current);
    if (task && count < (teamStock(current).get(resource.eventId) ?? 0))
      return { error: `${current.header} on tehtävällä (${task.label}): määrää ei voi pienentää` };
    const data = dataOf(current);
    const kalusto = Object.fromEntries(teamStock(current));
    if (count) kalusto[resource.eventId] = count;
    else delete kalusto[resource.eventId];
    return { data: { ...data, kalusto } };
  };
