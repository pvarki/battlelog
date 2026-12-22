import type { Position, TakItem } from "../cot.ts";
import {
  type CorridorType,
  hhmm,
  isHeight,
  isZone,
  MAX_HEIGHT_M,
  MAX_NAME,
  MAX_PERIODS,
  MIN_HEIGHT_M,
  periodsProblem,
} from "../protocol/corridor-card.ts";
import { isText } from "../protocol/corridor-text.ts";
import { droneFeed } from "./drone-feed.ts";
import { areaProblem, type CorridorFields } from "./events.ts";
import type { Unit } from "./units.ts";

/** What the form holds while it is being filled in; daily hours are text, as typed. */
export type CorridorDraft = {
  name: string;
  type: CorridorType;
  /** The unit id. */
  unit?: string;
  from?: Date;
  until?: Date;
  /** Open only in `periods`; off, those are kept but not sent. */
  daily: boolean;
  periods: { from: string; to: string }[];
  /** The zone the daily hours are in. */
  zone: string;
  feed?: string;
  /** Height in metres as typed, air only; empty for none. */
  height: string;
};

export type DraftErrors = Partial<
  Record<"name" | "unit" | "from" | "until" | "periods" | "height" | "feed" | "area", string>
>;

const STEP_MS = 5 * 60_000;
const DEFAULT_VALIDITY_MS = 12 * 3_600_000;
const DAY_MS = 86_400_000;
const MAX_VALIDITY_MS = 7 * DAY_MS;
// Phones drop a corridor with a time further than this from when it was sent.
const MAX_AHEAD_MS = 30 * DAY_MS;

/** This browser's zone, or UTC when it is one the plugin would refuse. */
export const browserZone = (zone = Intl.DateTimeFormat().resolvedOptions().timeZone): string =>
  isZone(zone) ? zone : "UTC";

const defaultValidity = (now: number) => {
  const from = Math.floor(now / STEP_MS) * STEP_MS;
  return { from: new Date(from), until: new Date(from + DEFAULT_VALIDITY_MS) };
};

const freeName = (names: string[]) => {
  const taken = new Set(names.map((name) => name.trim()));
  let n = 1;
  while (taken.has(`Corridor ${n}`)) n++;
  return `Corridor ${n}`;
};

/** The feed to preselect from those that can be written: the last one used, else the drone feed. */
export const defaultFeed = (feeds: string[], lastFeed?: string): string | undefined =>
  lastFeed !== undefined && feeds.includes(lastFeed) ? lastFeed : droneFeed(feeds);

/** A new corridor's defaults; the feed is left to the form, which knows when roles have arrived. */
export const newDraft = ({
  names,
  lastUnit,
  now,
  zone,
}: {
  /** Every name already on the map. */
  names: string[];
  lastUnit?: string;
  now: number;
  zone: string;
}): CorridorDraft => ({
  name: freeName(names),
  type: "air",
  unit: lastUnit,
  ...defaultValidity(now),
  daily: false,
  periods: [],
  zone: browserZone(zone),
  height: "",
});

/** The corridor as a draft; reopening gives it a fresh validity and keeps the rest. */
export const draftOfCorridor = (item: TakItem, now: number, reopen: boolean): CorridorDraft => {
  const { corridor } = item;
  if (!corridor) throw new Error("not a corridor");
  return {
    name: item.callsign ?? "",
    type: corridor.type,
    unit: corridor.unit,
    ...(reopen
      ? defaultValidity(now)
      : { from: new Date(corridor.t0 * 1000), until: new Date(corridor.t1 * 1000) }),
    daily: !!corridor.daily,
    periods: (corridor.daily?.periods ?? []).map(([from, to]) => ({
      from: hhmm(from),
      to: hhmm(to),
    })),
    zone: corridor.daily?.zone ?? browserZone(),
    height: corridor.hgt === undefined ? "" : String(corridor.hgt),
  };
};

/** Minutes after midnight from "0600" or "06:00"; undefined when it isn't a time. */
export const parseTime = (text: string): number | undefined => {
  const m = /^([01]\d|2[0-3]):?([0-5]\d)$/.exec(text.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};

const nameProblem = (name: string) => {
  if (!name) return "Enter a name";
  if (name.length > MAX_NAME) return `Use at most ${MAX_NAME} characters`;
  if (!isText(name, MAX_NAME)) return "Use ordinary characters only: no | or emoji";
};

/** The height typed, in metres: undefined for none, NaN for one the format can't carry. */
const readHeight = (text: string): number | undefined => {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const n = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return isHeight(n) ? n : Number.NaN;
};

const fromProblem = (from: Date | undefined, now: number) => {
  if (!from) return "Choose when it starts";
  if (from.getTime() > now + MAX_AHEAD_MS) return "Start within 30 days from now";
};

const untilProblem = (from: Date | undefined, until: Date | undefined, now: number) => {
  if (!until) return "Choose when it ends";
  if (from && until <= from) return "End it after it starts";
  if (until.getTime() <= now) return "This has already passed. Choose a later time";
  if (from && until.getTime() - from.getTime() > MAX_VALIDITY_MS)
    return "Keep it to 7 days or less";
  // With a start too far ahead, that is what to fix.
  if (!fromProblem(from, now) && until.getTime() > now + MAX_AHEAD_MS)
    return "End within 30 days from now";
};

const readPeriods = (draft: CorridorDraft): { periods?: [number, number][]; problem?: string } => {
  if (draft.periods.length === 0) return { problem: "Add at least one period" };
  if (draft.periods.length > MAX_PERIODS) return { problem: `Use at most ${MAX_PERIODS} periods` };
  const periods: [number, number][] = [];
  for (const { from, to } of draft.periods) {
    const start = parseTime(from);
    const end = parseTime(to);
    if (start === undefined || end === undefined)
      return { problem: "Enter each time as four digits, 0000 to 2359" };
    periods.push([start, end]);
  }
  // The format wants them in order; the user needn't care.
  periods.sort(([a], [b]) => a - b);
  if (periods.some(([from], i) => periods[i + 1]?.[0] === from))
    return { problem: "Periods can't overlap or touch" };
  const problem = periodsProblem(periods);
  return problem ? { problem } : { periods };
};

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

/** What keeps the draft from being sent, by field; `fields` only when nothing does. */
export const checkDraft = (
  draft: CorridorDraft,
  {
    points,
    now,
    units,
    heldUnit,
    needsFeed,
  }: {
    /** The corners, without the repeated first one. */
    points: Position[];
    now: number;
    /** Undefined until they load. */
    units?: Unit[];
    /** The unit a corridor being edited has: kept even when the list no longer names it. */
    heldUnit?: string;
    needsFeed: boolean;
  },
): { fields?: CorridorFields; errors: DraftErrors } => {
  const name = draft.name.trim();
  const { type, unit, from, until } = draft;
  const knownUnit = !!unit && (unit === heldUnit || units?.some((u) => u.id === unit));
  const hours = draft.daily ? readPeriods(draft) : undefined;
  // Only an air corridor has a height; another type's is kept in the draft but not sent.
  const height = type === "air" ? readHeight(draft.height) : undefined;
  const errors: DraftErrors = Object.fromEntries(
    Object.entries({
      name: nameProblem(name),
      unit: !units ? "The unit list hasn't loaded" : knownUnit ? undefined : "Choose a unit",
      from: fromProblem(from, now),
      until: untilProblem(from, until, now),
      periods: hours?.problem,
      height:
        height !== undefined && Number.isNaN(height)
          ? `Enter whole metres, ${MIN_HEIGHT_M} to ${MAX_HEIGHT_M}`
          : undefined,
      feed: needsFeed && !draft.feed ? "Choose a feed" : undefined,
      area: areaProblem(points),
    }).filter(([, problem]) => problem),
  );
  if (Object.keys(errors).length > 0 || !unit || !from || !until) return { errors };
  const fields: CorridorFields = { name, type, unit, t0: seconds(from), t1: seconds(until) };
  if (hours?.periods) fields.daily = { periods: hours.periods, zone: draft.zone };
  if (height !== undefined) fields.hgt = height;
  return { fields, errors };
};
