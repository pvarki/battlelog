// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { formatShortDateHhmm } from "../../time.ts";
import { type Position, type TakItem, toChange } from "../cot.ts";
import { CORRIDOR_UID } from "../protocol/corridor-card.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import {
  areaProblem,
  changesVersion,
  CORRIDOR_COLOR,
  type CorridorFields,
  editCorridorEvent,
  endCorridorEvent,
  needsReplacing,
  newCorridorEvent,
  remarksOf,
} from "./events.ts";

const NOW = 1_800_000_000_000;
const nowS = NOW / 1000;

// toChange refuses events dated ahead of the clock.
beforeEach(() => {
  vi.useFakeTimers({ now: NOW + 3_600_000 });
});
afterEach(() => {
  vi.useRealTimers();
});
const sender = { uid: "BattleLog-Eversti", callsign: "Eversti-BL" };
const square: Position[] = [
  [22, 60],
  [22.1, 60],
  [22.1, 60.1],
  [22, 60.1],
];
const fields: CorridorFields = {
  name: "K1",
  type: "air",
  unit: "k-j1",
  t0: nowS,
  t1: nowS + 43_200,
};
const daily: CorridorFields = {
  ...fields,
  name: "Tunnel",
  type: "under",
  daily: {
    periods: [
      [360, 600],
      [1320, 120],
    ],
    zone: "Europe/Helsinki",
  },
};

const itemOf = (event: CotEvent): TakItem => {
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const uavops = (event: CotEvent) =>
  new DOMParser()
    .parseFromString(`<d>${event.detail}</d>`, "application/xml")
    .getElementsByTagName("__uavops")[0] as Element;
const attrs = (event: CotEvent) =>
  Object.fromEntries(Array.from(uavops(event).attributes, (a) => [a.name, a.value]));
const detailOf = (event: CotEvent) =>
  new DOMParser().parseFromString(`<d>${event.detail}</d>`, "application/xml").documentElement;
const value = (event: CotEvent, name: string) =>
  detailOf(event).getElementsByTagName(name)[0]?.getAttribute("value");

test("a new v1 corridor reads back with its fields, a closed polygon and the plugin's style", () => {
  const event = newCorridorEvent(fields, square, sender, "1K / 1J", NOW);
  expect(event.uid).toMatch(CORRIDOR_UID);
  expect(newCorridorEvent(fields, square, sender, "1K", NOW).uid).not.toBe(event.uid);
  expect(event.type).toBe("u-d-f");
  expect(event.stale).toBe(NOW + 86_400_000);
  const item = itemOf(event);
  expect(item.callsign).toBe("K1");
  expect(item.corridor).toMatchObject({ unit: "k-j1", t0: nowS, t1: nowS + 43_200, type: "air" });
  expect(item.corridor?.daily).toBeUndefined();
  expect(item.geometry).toEqual({ type: "Polygon", coordinates: [[...square, square[0]]] });
  expect(item.stroke).toEqual({ color: CORRIDOR_COLOR.air.toLowerCase(), opacity: 1 });
  expect(item.strokeWidth).toBe(3);
  expect(item.fill?.color).toBe(CORRIDOR_COLOR.air.toLowerCase());
  expect(item.fill?.opacity).toBeCloseTo(0.15, 1);
  expect(event.detail).toContain("<archive/>");
  expect(Object.keys(attrs(event))).toEqual(["v", "k", "on", "t0", "t1", "by", "mod"]);
  expect(attrs(event).by).toBe("Eversti-BL");
  expect(attrs(event).mod).toBe(String(nowS));
});

test("a stale time later than a day covers a long validity", () => {
  const long = { ...fields, t1: nowS + 5 * 86_400 };
  expect(newCorridorEvent(long, square, sender, "1K", NOW).stale).toBe((nowS + 5 * 86_400) * 1000);
});

test("anything but plain air is v2 with its type, hours and zone", () => {
  const event = newCorridorEvent(daily, square, sender, "1K", NOW);
  expect(attrs(event)).toMatchObject({
    v: "2",
    typ: "under",
    day: "0600-1000,2200-0200",
    tz: "Europe/Helsinki",
  });
  expect(itemOf(event).corridor?.daily?.zone).toBe("Europe/Helsinki");
  expect(itemOf(event).stroke?.color).toBe("#ac8e68");
  expect(attrs(newCorridorEvent({ ...fields, type: "road" }, square, sender, "1K", NOW)).v).toBe(
    "2",
  );
});

test("by is cut to 24 characters, the callsign before the -BL tag, and is ? for what isn't text", () => {
  const long = { uid: "u", callsign: "A".repeat(30) };
  expect(attrs(newCorridorEvent(fields, square, long, "1K", NOW)).by).toBe("A".repeat(24));
  for (const length of [20, 21, 22, 24, 40]) {
    const tagged = { uid: "u", callsign: `${"A".repeat(length)}-BL` };
    const by = attrs(newCorridorEvent(fields, square, tagged, "1K", NOW)).by as string;
    expect(by, String(length)).toBe(`${"A".repeat(Math.min(length, 21))}-BL`);
  }
  const bad = { uid: "u", callsign: "a|b" };
  expect(attrs(newCorridorEvent(fields, square, bad, "1K", NOW)).by).toBe("?");
  const none = { uid: "u", callsign: "" };
  expect(attrs(newCorridorEvent(fields, square, none, "1K", NOW)).by).toBe("?");
});

test("a name and unit with markup characters survive", () => {
  const name = `<&"'>`;
  const event = newCorridorEvent({ ...fields, name }, square, sender, `A<b>&"`, NOW);
  expect(itemOf(event).callsign).toBe(name);
  expect(itemOf(event).remarks).toContain(`A<b>&"`);
});

test("areaProblem", () => {
  const ring = (n: number): Position[] =>
    Array.from({ length: n }, (_, i) => [
      Math.cos((2 * Math.PI * i) / n),
      Math.sin((2 * Math.PI * i) / n),
    ]);
  expect(areaProblem(ring(3))).toBeUndefined();
  expect(areaProblem(ring(200))).toBeUndefined();
  expect(areaProblem(ring(2))).toMatch(/3/);
  expect(areaProblem(ring(201))).toMatch(/200/);
  const bowtie: Position[] = [
    [0, 0],
    [1, 1],
    [1, 0],
    [0, 1],
  ];
  expect(areaProblem(bowtie)).toMatch(/cross/);
  const concave: Position[] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [2, 1],
    [0, 4],
  ];
  expect(areaProblem(concave)).toBeUndefined();
});

test("an edit keeps uid, vertices and other detail, writes only the attributes the format knows, and raises mod", () => {
  const made = newCorridorEvent(fields, square, sender, "1K", NOW);
  const withExtra = {
    ...made,
    detail: made.detail.replace(/<__uavops ([^/]*)\/>/, `<__uavops $1 zz="keep"/><__other a="b"/>`),
  };
  const item = itemOf(withExtra);
  const later = NOW + 5000;
  const editor = { uid: "BattleLog-Other", callsign: "Other-BL" };
  const edited = editCorridorEvent(
    item,
    { ...fields, name: "K1b", type: "road", t1: nowS + 100 },
    editor,
    "1K",
    later,
  );
  expect(edited.uid).toBe(made.uid);
  expect(itemOf(edited).geometry).toEqual(item.geometry);
  expect(edited.detail).toContain('<__other a="b"/>');
  expect(attrs(edited)).toMatchObject({ by: "Other-BL", v: "2", typ: "road" });
  expect(attrs(edited).zz).toBeUndefined();
  expect(Object.keys(attrs(edited))).toEqual(["v", "k", "on", "t0", "t1", "by", "mod", "typ"]);
  expect(Number(attrs(edited).mod)).toBeGreaterThan(Number(attrs(withExtra).mod));
  expect(itemOf(edited).callsign).toBe("K1b");
  expect(itemOf(edited).stroke?.color).toBe("#ff9f0a");
  expect(value(edited, "color")).toBe(value(edited, "strokeColor"));
});

test("an edit that stays the same type leaves the colour alone", () => {
  const made = newCorridorEvent(fields, square, sender, "1K", NOW);
  const recoloured = {
    ...made,
    detail: made.detail.replace(/(<strokeColor value=")[^"]*/, "$11234"),
  };
  const edited = editCorridorEvent(itemOf(recoloured), { ...fields, name: "X" }, sender, "1K", NOW);
  expect(value(edited, "strokeColor")).toBe("1234");
});

test("v2 to v1 removes typ, day and tz", () => {
  const made = newCorridorEvent(daily, square, sender, "1K", NOW);
  const edited = editCorridorEvent(itemOf(made), fields, sender, "1K", NOW + 1000);
  const a = attrs(edited);
  expect(a.v).toBe("1");
  expect(a.typ).toBeUndefined();
  expect(a.day).toBeUndefined();
  expect(a.tz).toBeUndefined();
  expect(itemOf(edited).stroke?.color).toBe("#0a84ff");
});

test("ending reads as ended at once and says so", () => {
  const made = newCorridorEvent(fields, square, sender, "1K / 1J", NOW);
  const end = NOW + 60_000;
  const event = endCorridorEvent(itemOf(made), sender, "1K / 1J", end);
  const c = itemOf(event).corridor;
  expect(c?.t1).toBe(end / 1000 - 1);
  expect(c?.t0).toBe(Math.min(nowS, end / 1000 - 2));
  expect(Number(attrs(event).mod)).toBeGreaterThan(nowS);
  expect(itemOf(event).remarks).toMatch(/ended/i);
  expect(itemOf(event).remarks).not.toMatch(/open/i);
  const early = newCorridorEvent(
    { ...fields, t0: nowS + 3600, t1: nowS + 7200 },
    square,
    sender,
    "1K",
    NOW,
  );
  expect(itemOf(endCorridorEvent(itemOf(early), sender, "1K", end)).corridor?.t0).toBe(
    end / 1000 - 2,
  );
});

test("version changes", () => {
  const v1 = itemOf(newCorridorEvent(fields, square, sender, "1K", NOW)).corridor;
  const v2 = itemOf(newCorridorEvent(daily, square, sender, "1K", NOW)).corridor;
  if (!v1 || !v2) throw new Error("corridors");
  expect(needsReplacing(v1, daily)).toBe(true);
  expect(needsReplacing(v2, fields)).toBe(false);
  expect(needsReplacing(v1, fields)).toBe(false);
  expect(needsReplacing(v2, daily)).toBe(false);
  expect(changesVersion(v1, daily)).toBe(true);
  expect(changesVersion(v2, fields)).toBe(true);
  expect(changesVersion(v1, fields)).toBe(false);
  expect(changesVersion(v2, daily)).toBe(false);
});

test("remarks start with the date-time group and hold unit, type and hours", () => {
  const text = remarksOf(daily, "1K / 1J", Date.UTC(2026, 11, 17, 12, 5));
  expect(text.split("\n")[0]).toBe("171205ZDEC26");
  for (const part of ["1K / 1J", "Underground", "0600-1000", "2200-0200", "Europe/Helsinki"]) {
    expect(text).toContain(part);
  }
  expect(remarksOf(fields, "1K", NOW)).toContain("Air");
});

test("remarks give the window in the zone it is kept in, as day.month. then four digits", () => {
  // 2027-01-15 08:00:00Z to 20:00:00Z, which is 1000 to 2200 in Helsinki (UTC+2).
  const t0 = Date.UTC(2027, 0, 15, 8) / 1000;
  const window = { ...fields, t0, t1: t0 + 43_200 };
  const there = remarksOf({ ...window, daily: daily.daily }, "1K", Date.UTC(2027, 0, 15, 7));
  expect(there).toContain("Valid 15.01. 1000 to 15.01. 2200 (Europe/Helsinki)");
  // Without daily hours the window is read in this browser's zone, in the form time.ts writes.
  const here = remarksOf(window, "1K", Date.UTC(2027, 0, 15, 7));
  const written = (atS: number) => formatShortDateHhmm(atS * 1000);
  expect(here).toContain(`Valid ${written(t0)} to ${written(t0 + 43_200)} (`);
});

const withAttributes = (event: CotEvent, extra: string): CotEvent => ({
  ...event,
  detail: event.detail.replace(/<__uavops ([^/]*)\/>/, `<__uavops $1 ${extra}/>`),
});

test("an edit adding hours to a corridor with 20 unknown attributes still reads", () => {
  const made = newCorridorEvent(fields, square, sender, "1K", NOW);
  const crowded = withAttributes(made, Array.from({ length: 20 }, (_, i) => `x${i}="1"`).join(" "));
  expect(Object.keys(attrs(crowded))).toHaveLength(27);
  const edited = editCorridorEvent(itemOf(crowded), daily, sender, "1K", NOW + 1000);
  expect(Object.keys(attrs(edited))).toHaveLength(10);
  expect(itemOf(edited).corridor).toMatchObject({ type: "under" });
  expect(itemOf(edited).corridor?.daily?.zone).toBe("Europe/Helsinki");
});

test("an edit to dates far from the held mod is stamped near now and still reads", () => {
  // Held three days: an edit to 23 to 29 days ahead is more than 30 days from the old mod.
  const made = newCorridorEvent(fields, square, sender, "1K", NOW - 3 * 86_400_000);
  const held = itemOf({ ...made, time: NOW });
  expect(held.corridor?.mod).toBe(nowS - 3 * 86_400);
  const later = NOW + 5000;
  const far = { ...fields, t0: nowS + 23 * 86_400, t1: nowS + 29 * 86_400 };
  const edited = editCorridorEvent(held, far, sender, "1K", later);
  expect(itemOf(edited).corridor).toMatchObject({ t0: far.t0, t1: far.t1, by: "Eversti-BL" });
  expect(Number(attrs(edited).mod)).toBeGreaterThanOrEqual(later / 1000);
});

test("a rewrite is stamped past the held mod when that is ahead of the clock", () => {
  const made = newCorridorEvent(fields, square, sender, "1K", NOW + 1_800_000);
  const held = itemOf(made);
  expect(held.corridor?.mod).toBe(nowS + 1800);
  const edited = editCorridorEvent(held, { ...fields, name: "K2" }, sender, "1K", NOW);
  expect(Number(attrs(edited).mod)).toBeGreaterThan(nowS + 1800);
  expect(itemOf(edited).corridor).toBeDefined();
});

test("reopening an area that ended weeks ago still reads", () => {
  const then = NOW - 35 * 86_400_000;
  const old = newCorridorEvent(
    { ...fields, t0: nowS - 35 * 86_400, t1: nowS - 29 * 86_400 },
    square,
    sender,
    "1K",
    then,
  );
  const held = itemOf(old);
  expect(held.corridor?.mod).toBe(nowS - 35 * 86_400);
  const editor = { uid: "BattleLog-Other", callsign: "Other-BL" };
  const reopened = editCorridorEvent(held, fields, editor, "1K", NOW);
  expect(itemOf(reopened).corridor).toMatchObject({ t0: fields.t0, t1: fields.t1, by: "Other-BL" });
});
