import { editEvent, ensureChild, setCallsign, setRemarks } from "../commands.ts";
import { byOf } from "../corridor-stamp.ts";
import type { Position, TakItem } from "../cot.ts";
import { newShapeEvent, type ShapeStyle, toArgb } from "../drawing/new-items.ts";
import type { Sender } from "../identity.ts";
import {
  type Corridor,
  type CorridorType,
  type DailyHours,
  encodeCorridor,
  ended,
  hhmm,
  MAX_CORNERS,
  MIN_CORNERS,
  versionOf,
} from "../protocol/corridor-card.ts";
import type { CotEvent } from "../protocol/cot-event.ts";

/** What the form decides; times are epoch seconds. */
export type CorridorFields = {
  name: string;
  type: CorridorType;
  /** The unit id. */
  unit: string;
  t0: number;
  t1: number;
  daily?: DailyHours;
  /** Height in metres, air only: BattleLog's own, which phones don't show. */
  hgt?: number;
};

export const CORRIDOR_COLOR: Record<CorridorType, string> = {
  air: "#0A84FF",
  road: "#FF9F0A",
  water: "#64D2FF",
  under: "#AC8E68",
};

export const CORRIDOR_TYPE_LABEL: Record<CorridorType, string> = {
  air: "Air",
  road: "Road",
  water: "Water",
  under: "Underground",
};

/** The plugin's style; the colour is the type's. */
const STYLE = {
  strokeWeight: 3,
  strokeStyle: "solid",
  fillOpacity: 0.15,
  labelsOn: true,
} as const;
const DAY_MS = 86_400_000;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

type Segment = [Position, Position];

// The side of the line a-b that c is on: positive, negative, or 0 for on it.
const side = (a: Position, b: Position, c: Position) =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

const within = (a: number, b: number, c: number) => c >= Math.min(a, b) && c <= Math.max(a, b);

/** Whether two sides meet, touching included. */
const meet = ([a, b]: Segment, [c, d]: Segment): boolean => {
  const [s1, s2, s3, s4] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
  if (s1 !== s2 && s3 !== s4) return true;
  // Collinear sides meet only where their ranges overlap.
  const onLine = (p: Position, q: Position, r: Position) =>
    side(p, q, r) === 0 && within(p[0], q[0], r[0]) && within(p[1], q[1], r[1]);
  return onLine(a, b, c) || onLine(a, b, d) || onLine(c, d, a) || onLine(c, d, b);
};

/** Why this outline can't be a corridor, as the form says it; points are the corners without the repeat. */
export const areaProblem = (points: Position[]): string | undefined => {
  if (points.length < MIN_CORNERS) return `Draw at least ${MIN_CORNERS} corners`;
  if (points.length > MAX_CORNERS) return `Use at most ${MAX_CORNERS} corners`;
  const sides: Segment[] = points.map((p, i) => [p, points[(i + 1) % points.length] as Position]);
  for (let i = 0; i < sides.length; i++) {
    for (let j = i + 2; j < sides.length; j++) {
      // The first and last sides share a corner.
      if (i === 0 && j === sides.length - 1) continue;
      if (meet(sides[i] as Segment, sides[j] as Segment)) {
        return "The outline crosses itself. Redraw it without crossings";
      }
    }
  }
  return undefined;
};

/** What decides the format version. */
type Kind = Pick<CorridorFields, "type" | "daily">;

/** An edit that turns v1 into v2: old phones can't read the result, so it becomes a new corridor. */
export const needsReplacing = (before: Kind, after: Kind): boolean =>
  versionOf(before) === 1 && versionOf(after) === 2;

/** An edit that turns v1 into v2 or back. */
export const changesVersion = (before: Kind, after: Kind): boolean =>
  versionOf(before) !== versionOf(after);

const two = (n: number) => String(n).padStart(2, "0");

// As the plugin's WireTime.dtg: "171205ZDEC26", always UTC.
export const dtg = (ms: number) => {
  const d = new Date(ms);
  return `${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}Z${MONTHS[d.getUTCMonth()]}${two(d.getUTCFullYear() % 100)}`;
};

const localTime = (zone: string, ms: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("day")}.${part("month")}. ${part("hour")}${part("minute")}`;
};

const periodText = ([from, to]: [number, number]) => `${hhmm(from)}-${hhmm(to)}`;

/** What people without the plugin read in ATAK: the date-time group, then who, what and when in words. */
export const remarksOf = (fields: CorridorFields, unitName: string, now: number): string => {
  const zone = fields.daily?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const window = `${localTime(zone, fields.t0 * 1000)} to ${localTime(zone, fields.t1 * 1000)} (${zone})`;
  const hasEnded = fields.t1 * 1000 < now;
  return [
    dtg(now),
    `${CORRIDOR_TYPE_LABEL[fields.type]} corridor for ${unitName}`,
    hasEnded ? `Ended. It was valid ${window}` : `Valid ${window}`,
    // Hours of a corridor that has ended would read as if it were still in use.
    hasEnded
      ? ""
      : fields.daily
        ? `Open daily ${fields.daily.periods.map(periodText).join(", ")} (${fields.daily.zone})`
        : "Open all the time",
  ]
    .filter(Boolean)
    .join("\n");
};

export const newCorridorUid = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `uavops.cor.${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
};

const corridorOf = (fields: CorridorFields, sender: Sender, mod: number): Corridor => ({
  unit: fields.unit,
  t0: fields.t0,
  t1: fields.t1,
  by: byOf(sender),
  mod,
  type: fields.type,
  daily: fields.daily,
  ...(fields.type === "air" && fields.hgt !== undefined ? { hgt: fields.hgt } : {}),
});

/** How a corridor is drawn, for the map's preview too. */
export const corridorStyle = ({
  name,
  type,
}: Pick<CorridorFields, "name" | "type">): ShapeStyle => ({
  ...STYLE,
  name,
  stroke: CORRIDOR_COLOR[type],
  remarks: "",
});

/** A new corridor: ATAK's closed drawing with the plugin's style, plus the `__uavops` element. */
export const newCorridorEvent = (
  fields: CorridorFields,
  points: Position[],
  sender: Sender,
  unitName: string,
  now = Date.now(),
  /** The same one again when sending is retried, so TAK never ends up with two. */
  uid = newCorridorUid(),
): CotEvent => {
  const event = newShapeEvent(
    { kind: "polygon", points },
    { ...corridorStyle(fields), remarks: remarksOf(fields, unitName, now) },
    sender,
    now,
    uid,
  );
  const doc = new DOMParser().parseFromString("<detail/>", "application/xml");
  const element = doc.createElementNS(null, "__uavops");
  for (const [name, value] of Object.entries(
    encodeCorridor(corridorOf(fields, sender, Math.floor(now / 1000))),
  )) {
    element.setAttribute(name, value);
  }
  return {
    ...event,
    // Later than a day when the validity is, so it doesn't vanish from maps while valid.
    stale: Math.max(now + DAY_MS, fields.t1 * 1000),
    detail: event.detail + new XMLSerializer().serializeToString(element),
  };
};

const setColour = (detail: Element, type: CorridorType) => {
  const stroke = String(toArgb(CORRIDOR_COLOR[type]));
  ensureChild(detail, "strokeColor").setAttribute("value", stroke);
  ensureChild(detail, "color").setAttribute("value", stroke);
  ensureChild(detail, "fillColor").setAttribute(
    "value",
    String(toArgb(CORRIDOR_COLOR[type], STYLE.fillOpacity)),
  );
};

const corridorIn = (item: TakItem): Corridor => {
  if (!item.corridor) throw new Error("not a corridor");
  return item.corridor;
};

const rewrite = (
  item: TakItem,
  fields: CorridorFields,
  sender: Sender,
  unitName: string,
  now: number,
): CotEvent => {
  const before = corridorIn(item);
  // Near now, so it reads against its own time even when the held one is old; past the held one, so it wins.
  const mod = Math.max(Math.floor(now / 1000), before.mod + 1);
  return editEvent(
    item,
    (detail) => {
      setCallsign(detail, fields.name);
      setRemarks(detail, remarksOf(fields, unitName, now));
      if (fields.type !== before.type) setColour(detail, fields.type);
      const element = ensureChild(detail, "__uavops");
      // Only what the format knows goes back, as the phones write it: another writer's extra attributes
      // could push the element past the 28 they take, and a v1 copy must not carry typ, day or tz. The
      // height is BattleLog's own and goes back from the fields.
      for (const { name } of Array.from(element.attributes)) element.removeAttribute(name);
      // editEvent raises the mod past every copy it knows.
      for (const [name, value] of Object.entries(encodeCorridor(corridorOf(fields, sender, mod)))) {
        element.setAttribute(name, value);
      }
    },
    now,
  );
};

/** The corridor with `fields` changed; keeps its uid, area and everything else on it. */
export const editCorridorEvent = (
  item: TakItem,
  fields: CorridorFields,
  sender: Sender,
  unitName: string,
  now = Date.now(),
): CotEvent => rewrite(item, fields, sender, unitName, now);

/** Ends it by the plugin's rule; nothing is deleted. */
export const endCorridorEvent = (
  item: TakItem,
  sender: Sender,
  unitName: string,
  now = Date.now(),
): CotEvent => {
  const c = ended(corridorIn(item), Math.floor(now / 1000));
  return rewrite(
    item,
    {
      name: item.callsign ?? "",
      type: c.type,
      unit: c.unit,
      t0: c.t0,
      t1: c.t1,
      daily: c.daily,
      hgt: c.hgt,
    },
    sender,
    unitName,
    now,
  );
};
