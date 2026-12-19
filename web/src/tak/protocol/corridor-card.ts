import { isText } from "./corridor-text.ts";

// The `<__uavops k="cor">` element on a u-d-f drawing, shared with the UAVOps ATAK plugin
// (UavopsDetail.kt). Unknown attributes are ignored; a malformed known one refuses the element.

export const CORRIDOR_TYPES = ["air", "road", "water", "under"] as const;
export type CorridorType = (typeof CORRIDOR_TYPES)[number];

/** Minutes after local midnight; an end before its start crosses midnight. */
export type DailyHours = { periods: [from: number, to: number][]; zone: string };

export type Corridor = {
  unit: string;
  t0: number;
  t1: number;
  by: string;
  mod: number;
  type: CorridorType;
  daily?: DailyHours;
};

export const CORRIDOR_UID = /^uavops\.cor\.[0-9a-f]{32}$/;
export const CORRIDOR_SHAPE = "u-d-f";
export const MAX_NAME = 32;
export const MAX_CORNERS = 200;
export const MIN_CORNERS = 3;
export const MAX_PERIODS = 6;
const MAX_CALLSIGN = 24;
const MAX_ATTRIBUTES = 28;
const MAX_VALUE = 64;
const WINDOW_S = 30 * 86_400;
const MAX_VALIDITY_S = 604_800;
const MAX_AHEAD_S = 3600;
const DAY_MIN = 1440;

const EPOCH = /^[1-9][0-9]{0,15}$/;
const UNIT = /^[A-Za-z0-9._-]{1,32}$/;
const ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;
const PERIOD = /^([01]\d|2[0-3])([0-5]\d)-([01]\d|2[0-3])([0-5]\d)$/;

export const versionOf = (c: Pick<Corridor, "type" | "daily">): 1 | 2 =>
  c.type === "air" && !c.daily ? 1 : 2;

// Zones come from other people's events, so what is cached is bounded.
const MAX_KNOWN_ZONES = 2048;
const MAX_UNKNOWN_ZONES = 256;
const formatters = new Map<string, Intl.DateTimeFormat>();
const unknownZones = new Set<string>();

// The plugin checks ids against TimeZone.getAvailableIDs(), which is case-sensitive; Intl isn't. A zone
// ICU renames (an alias like US/Pacific) can only be checked by its shape, which leaves few case variants.
const ALIAS_SEGMENT =
  /^(?:[A-Z][a-z0-9]*(?:[_-][A-Za-z][a-z0-9]*)*|[A-Z]{2,3}|[A-Z]{3}[+-]?\d{1,2}(?:[A-Z]{3})?)$/;
const rightCase = (zone: string, resolved: string): boolean =>
  zone.toLowerCase() === resolved.toLowerCase()
    ? zone === resolved
    : zone.split("/").every((segment) => ALIAS_SEGMENT.test(segment));

/** For tests. */
export const zoneCacheSize = () => formatters.size + unknownZones.size;

/** One formatter per zone; null for a zone this runtime doesn't know or the plugin wouldn't. */
const formatterFor = (zone: string): Intl.DateTimeFormat | null => {
  const known = formatters.get(zone);
  if (known) return known;
  if (unknownZones.has(zone)) return null;
  try {
    const made = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    if (rightCase(zone, made.resolvedOptions().timeZone)) {
      if (formatters.size < MAX_KNOWN_ZONES) formatters.set(zone, made);
      return made;
    }
  } catch {
    // An unknown zone throws.
  }
  // Remember the latest few refusals so a repeat costs nothing; the oldest are forgotten.
  if (unknownZones.size >= MAX_UNKNOWN_ZONES) {
    unknownZones.delete(unknownZones.values().next().value as string);
  }
  unknownZones.add(zone);
  return null;
};

export const isZone = (zone: string): boolean => ZONE.test(zone) && formatterFor(zone) !== null;

/** Seconds after local midnight in the zone. */
const localSeconds = (zone: string, atS: number): number => {
  const parts = (formatterFor(zone) as Intl.DateTimeFormat).formatToParts(atS * 1000);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (part("hour") % 24) * 3600 + part("minute") * 60 + part("second");
};

const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}`;

/** Why these periods are refused: 1 to 6, each start before the next, none overlapping or touching, none empty. */
export const periodsProblem = (periods: [number, number][]): string | undefined => {
  if (periods.length < 1 || periods.length > MAX_PERIODS) return `Use 1 to ${MAX_PERIODS} periods`;
  for (const [from, to] of periods) {
    const valid = (m: number) => Number.isInteger(m) && m >= 0 && m < DAY_MIN;
    if (!valid(from) || !valid(to)) return "Times must be between 0000 and 2359";
    if (from === to) return "A period needs different start and end times";
  }
  for (let i = 0; i < periods.length; i++) {
    const [from, to] = periods[i] as [number, number];
    const next = periods[i + 1];
    // The last period may run past midnight into the first.
    const nextStart = next ? next[0] : (periods[0] as [number, number])[0] + DAY_MIN;
    if (next && next[0] <= from) return "Periods must be in order";
    const end = to < from ? to + DAY_MIN : to;
    if (end >= nextStart) {
      return periods.length === 1 && !next
        ? "A period can't reach its own start"
        : "Periods can't overlap or touch";
    }
  }
  return undefined;
};

const parseDay = (day: string): [number, number][] | undefined => {
  const periods: [number, number][] = [];
  for (const text of day.split(",")) {
    const m = PERIOD.exec(text);
    if (!m) return undefined;
    periods.push([Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])]);
  }
  return periodsProblem(periods) ? undefined : periods;
};

/**
 * Reads the element on an event whose uid, CoT type and time (epoch seconds) are given. `nowS`, when known,
 * limits a change stamped ahead of this clock. Never throws; undefined for anything that isn't a valid corridor.
 */
export const parseCorridor = (
  attributes: Record<string, string>,
  uid: string,
  cotType: string,
  eventTimeS: number,
  nowS?: number,
): Corridor | undefined => {
  if (cotType !== CORRIDOR_SHAPE || !CORRIDOR_UID.test(uid)) return undefined;
  const keys = Object.keys(attributes);
  if (
    keys.length > MAX_ATTRIBUTES ||
    keys.some((k) => k !== "cmt" && (attributes[k] as string).length > MAX_VALUE)
  ) {
    return undefined;
  }
  const version = attributes.v;
  if ((version !== "1" && version !== "2") || attributes.k !== "cor") return undefined;
  const near = (s: string | undefined): number | undefined => {
    if (s === undefined || !EPOCH.test(s)) return undefined;
    const n = Number(s);
    return Math.abs(n - eventTimeS) <= WINDOW_S ? n : undefined;
  };
  const { on, by } = attributes;
  const t0 = near(attributes.t0);
  const t1 = near(attributes.t1);
  const mod = near(attributes.mod);
  if (
    on === undefined ||
    !UNIT.test(on) ||
    t0 === undefined ||
    t1 === undefined ||
    mod === undefined
  ) {
    return undefined;
  }
  if (t1 <= t0 || t1 - t0 > MAX_VALIDITY_S) return undefined;
  if (by === undefined || !isText(by, MAX_CALLSIGN)) return undefined;
  if (nowS !== undefined && mod > nowS + MAX_AHEAD_S) return undefined;
  const corridor: Corridor = { unit: on, t0, t1, by, mod, type: "air" };
  if (version === "1") return corridor;

  const typ = CORRIDOR_TYPES.find((t) => t === attributes.typ);
  if (!typ) return undefined;
  corridor.type = typ;
  const { day, tz } = attributes;
  if ((day === undefined) !== (tz === undefined)) return undefined;
  if (day !== undefined && tz !== undefined) {
    const periods = parseDay(day);
    if (!periods || !isZone(tz)) return undefined;
    corridor.daily = { periods, zone: tz };
  }
  return corridor;
};

/** The attributes in wire order. */
export const encodeCorridor = (c: Corridor): Record<string, string> => {
  const wire: Record<string, string> = {
    v: String(versionOf(c)),
    k: "cor",
    on: c.unit,
    t0: String(c.t0),
    t1: String(c.t1),
    by: c.by,
    mod: String(c.mod),
  };
  if (versionOf(c) === 1) return wire;
  wire.typ = c.type;
  if (c.daily) {
    wire.day = c.daily.periods.map(([from, to]) => `${hhmm(from)}-${hhmm(to)}`).join(",");
    wire.tz = c.daily.zone;
  }
  return wire;
};

export type CorridorState = "open" | "closed" | "upcoming" | "ended";

const inPeriods = (periods: [number, number][], minute: number) =>
  periods.some(([from, to]) =>
    from < to ? minute >= from && minute < to : minute >= from || minute < to,
  );

export const stateAt = (c: Corridor, atS: number): CorridorState => {
  if (atS < c.t0) return "upcoming";
  if (atS > c.t1) return "ended";
  if (!c.daily) return "open";
  const minute = Math.floor(localSeconds(c.daily.zone, atS) / 60);
  return inPeriods(c.daily.periods, minute) ? "open" : "closed";
};

/** When the state next changes; undefined once ended. */
export const nextChange = (c: Corridor, atS: number): number | undefined => {
  if (atS > c.t1) return undefined;
  if (atS < c.t0) return c.t0;
  const end = c.t1 + 1;
  if (!c.daily) return end;
  const local = localSeconds(c.daily.zone, atS);
  const minute = Math.floor(local / 60);
  const boundaries = c.daily.periods.flat();
  let wait = DAY_MIN;
  let target = minute;
  for (const b of boundaries) {
    const d = (b - minute + DAY_MIN) % DAY_MIN || DAY_MIN;
    if (d < wait) {
      wait = d;
      target = b;
    }
  }
  let candidate = atS - (local % 60) + wait * 60;
  // A clock change between now and then moves the local time off the boundary.
  const off = Math.floor(localSeconds(c.daily.zone, candidate) / 60) - target;
  const shift = ((off + DAY_MIN + DAY_MIN / 2) % DAY_MIN) - DAY_MIN / 2;
  if (shift !== 0) candidate -= shift * 60;
  return Math.min(Math.max(candidate, atS + 1), end);
};

/** Ends it by the plugin's rule: reads as ended at once, and works for one that hasn't started. */
export const ended = (c: Corridor, nowS: number): Corridor => ({
  ...c,
  t0: Math.min(c.t0, nowS - 2),
  t1: nowS - 1,
});
