/**
 * A task's times (Alkaa, Päättyy, TOT). They are stored either as ISO
 * instants (the older Tehtävä widget, UAVOps copies) or as the text HQ typed
 * in the generic Form (`14:30`, `1430`, `14.30`, or anything else). A clock
 * time is read against when HQ sent the task, by the rules the older Tehtävä
 * widget used when it stored them; text that is no time is shown as typed.
 */
import type { EventResponse } from "../../api.ts";
import { formatClockTime } from "../../time.ts";

const CLOCK = /^([01]?\d|2[0-3])[:.]?([0-5]\d)$/;
// Only a full ISO date-time: Date.parse reads "1430" as the year 1430.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Whether the text is a clock time `hh:mm` (also `hhmm`, `hh.mm`). */
export const isClock = (hhmm: string): boolean => CLOCK.test(hhmm.trim());

/**
 * The instant an `hh:mm` means. Alkaa is the given time today, or tomorrow when
 * today's is over 12 hours gone (ordering 01:00 at 23:00 means tonight). A
 * later time (Päättyy, TOT) is the first one at or after `after`.
 */
export const resolveClock = (hhmm: string, now: Date, after?: Date): Date | undefined => {
  const m = CLOCK.exec(hhmm.trim());
  if (!m) return undefined;
  const base = after ?? now;
  const at = new Date(base);
  at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (after) {
    if (at < after) at.setDate(at.getDate() + 1);
  } else if (at.getTime() < now.getTime() - 12 * 3_600_000) {
    at.setDate(at.getDate() + 1);
  }
  return at;
};

type Timed = Pick<EventResponse, "data" | "eventTime"> &
  Partial<Pick<EventResponse, "eventId" | "createdAt">>;

const UUID_V7 = /^([0-9a-f]{8})-([0-9a-f]{4})-7[0-9a-f]{3}-/i;

/** When a UUIDv7 was made (its first 48 bits are unix milliseconds); undefined for other ids. */
export const uuidTime = (id: string | undefined): number | undefined => {
  const m = id ? UUID_V7.exec(id) : null;
  return m ? parseInt(`${m[1]}${m[2]}`, 16) : undefined;
};

const instant = (v: string | null | undefined): number | undefined => {
  const ms = v ? Date.parse(v) : NaN;
  return Number.isNaN(ms) ? undefined : ms;
};

/**
 * When HQ sent the task: its event time; else, for a task the Form sent
 * (which sets none), when its event was made, read from its UUIDv7 id. A new
 * version's createdAt is when it was changed, so it is only the last fallback.
 */
export const sentTime = (
  task: Pick<EventResponse, "eventTime"> & Partial<Pick<EventResponse, "eventId" | "createdAt">>,
): number | undefined =>
  instant(task.eventTime) ?? uuidTime(task.eventId) ?? instant(task.createdAt);

/** A task time: an instant, or text no time could be read from, as typed. */
export type TaskTime = { at: Date } | { text: string };

/**
 * One stored time. An ISO instant as it is; a clock time against `sent` (or
 * the first at or after `after`); undefined when blank or not text.
 */
export const readTime = (
  v: unknown,
  sent: number | undefined,
  after?: Date,
): TaskTime | undefined => {
  if (typeof v !== "string" || !v.trim()) return undefined;
  const raw = v.trim();
  if (ISO.test(raw)) {
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return { at: new Date(ms) };
  }
  if (isClock(raw) && sent !== undefined) {
    const at = resolveClock(raw, new Date(sent), after);
    if (at) return { at };
  }
  return { text: raw };
};

const dataOf = (task: Pick<EventResponse, "data">): Record<string, unknown> =>
  typeof task.data === "object" && task.data !== null && !Array.isArray(task.data)
    ? (task.data as Record<string, unknown>)
    : {};

const atOf = (t: TaskTime | undefined): Date | undefined => (t && "at" in t ? t.at : undefined);

/**
 * When the task starts (Alkaa). A task sent without an Alkaa, or by the older
 * flight-task form, starts when sent. Text that is no time stays text.
 */
export const taskStart = (task: Timed): TaskTime | undefined => {
  const sent = sentTime(task);
  return (
    readTime(dataOf(task).alkaa, sent) ?? (sent === undefined ? undefined : { at: new Date(sent) })
  );
};

/** Päättyy (`paattyy`) or TOT (`tot`): the first such time at or after the start. */
export const taskLater = (task: Timed, key: "paattyy" | "tot"): TaskTime | undefined => {
  const sent = sentTime(task);
  const after = atOf(taskStart(task)) ?? (sent === undefined ? undefined : new Date(sent));
  return readTime(dataOf(task)[key], sent, after);
};

/** Milliseconds to order tasks by start: the start, else when sent, else 0. */
export const startMs = (task: Timed): number =>
  atOf(taskStart(task))?.getTime() ?? sentTime(task) ?? 0;

/** `19:30`, the text as typed, or empty. */
export const timeText = (t: TaskTime | undefined): string =>
  !t ? "" : "at" in t ? formatClockTime(t.at.getTime()) : t.text;

/** `19:30–20:00`, one of them, or empty; a part that is no time shows as typed. */
export const taskTimeRange = (task: Timed): string => {
  const [a, b] = [timeText(taskStart(task)), timeText(taskLater(task, "paattyy"))];
  return a && b ? `${a}–${b}` : a || b;
};
