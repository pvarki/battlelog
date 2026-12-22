import type { EventResponse } from "../../api.ts";
import { isUrgent, sentBy, type TaskStatus, taskStatus } from "../drone-shared/model.ts";
import { sentTime } from "../drone-shared/times.ts";
import type { TakTask } from "../drone-shared/uavops.ts";
import { isUavopsCopy } from "../drone-shared/uavops-copy.ts";

type Task = Pick<
  EventResponse,
  "eventId" | "type" | "data" | "eventTime" | "createdAt" | "createdBy"
>;

type Sent = Pick<EventResponse, "eventTime" | "createdAt"> &
  Partial<Pick<EventResponse, "eventId">>;

/** When HQ sent the task (see sentTime): 0 when nothing says. */
export const sentAt = (task: Sent): number => sentTime(task) ?? 0;

/** Milliseconds since the task was sent, never negative. */
export const ageOf = (task: Sent, now: number): number => Math.max(0, now - sentAt(task));

/** TOC's queue: requests not yet assigned, urgent first, then the longest waiting. */
export const queueRows = <T extends Task>(tasks: T[]): T[] =>
  tasks
    .filter((t) => taskStatus(t) === "Pyyntö")
    .sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)) || sentAt(a) - sentAt(b));

export const OWN_CHIPS = ["Aktiiviset", "Odottaa", "Valmiit"] as const;
export type OwnChip = (typeof OWN_CHIPS)[number];

/** Which chip lists a task; undefined for a cancelled or unknown one. */
export const chipOf = (status: TaskStatus | undefined): OwnChip | undefined => {
  if (status === undefined || status === "Peruttu") return undefined;
  if (status === "Pyyntö") return "Odottaa";
  if (status === "Raportoitu") return "Valmiit";
  return "Aktiiviset";
};

/**
 * HQ's own tasks by chip, newest first; `counts` has every chip. A UAVOps mission's copy is every HQ's, as TAK's open
 * items are: BattleLog cannot tell who asked it.
 */
export const ownRows = <T extends Task>(
  tasks: T[],
  callsign: string,
): { rows: Record<OwnChip, T[]>; counts: Record<OwnChip, number> } => {
  const rows: Record<OwnChip, T[]> = { Aktiiviset: [], Odottaa: [], Valmiit: [] };
  for (const t of tasks) {
    const chip = sentBy(t, callsign) || isUavopsCopy(t) ? chipOf(taskStatus(t)) : undefined;
    if (chip) rows[chip].push(t);
  }
  for (const list of Object.values(rows)) list.sort((a, b) => sentAt(b) - sentAt(a));
  const counts = {
    Aktiiviset: rows.Aktiiviset.length,
    Odottaa: rows.Odottaa.length,
    Valmiit: rows.Valmiit.length,
  };
  return { rows, counts };
};

/** A request that has waited past the threshold: its age shows in the warning colour. */
export const waitedLong = (
  task: Pick<EventResponse, "data" | "eventTime" | "createdAt"> &
    Partial<Pick<EventResponse, "eventId">>,
  now: number,
  thresholdMin: number,
): boolean => taskStatus(task) === "Pyyntö" && ageOf(task, now) >= thresholdMin * 60_000;

/** A row of a list: a BattleLog task, or a UAVOps item read from TAK. */
export type ListRow<T> = { kind: "task"; task: T } | { kind: "tak"; tak: TakTask };

const urgentOf = <T extends Task>(row: ListRow<T>): boolean =>
  row.kind === "task" ? isUrgent(row.task) : row.tak.urgent;
const timeOf = <T extends Task>(row: ListRow<T>): number =>
  row.kind === "task" ? sentAt(row.task) : row.tak.at;

/** TOC's queue with TAK's items among the requests: urgent first, then the oldest (asked, or the window's start). */
export const queueWithTak = <T extends Task>(tasks: T[], tak: readonly TakTask[]): ListRow<T>[] =>
  [
    ...queueRows(tasks).map((task): ListRow<T> => ({ kind: "task", task })),
    ...tak.map((t): ListRow<T> => ({ kind: "tak", tak: t })),
  ].sort((a, b) => Number(urgentOf(b)) - Number(urgentOf(a)) || timeOf(a) - timeOf(b));

/** HQ's active tasks with TAK's items among them, newest first. */
export const activeWithTak = <T extends Task>(tasks: T[], tak: readonly TakTask[]): ListRow<T>[] =>
  [
    ...tasks.map((task): ListRow<T> => ({ kind: "task", task })),
    ...tak.map((t): ListRow<T> => ({ kind: "tak", tak: t })),
  ].sort((a, b) => timeOf(b) - timeOf(a));
