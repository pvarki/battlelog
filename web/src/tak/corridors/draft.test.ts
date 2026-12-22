// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type Position, type TakItem, toChange } from "../cot.ts";
import {
  checkDraft,
  type CorridorDraft,
  defaultFeed,
  draftOfCorridor,
  newDraft,
  parseTime,
} from "./draft.ts";
import { type CorridorFields, newCorridorEvent } from "./events.ts";

const NOW = Date.parse("2026-12-17T12:07:42.500Z");
const nowS = Math.floor(NOW / 1000);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const square: Position[] = [
  [22, 60],
  [23, 60],
  [23, 61],
  [22, 61],
];
const units = [
  { id: "k", path: "1K" },
  { id: "k-j1", path: "1K / 1J", parent: "k" },
];

const fresh = (over: Partial<Parameters<typeof newDraft>[0]> = {}) =>
  newDraft({ names: [], now: NOW, zone: "Europe/Helsinki", ...over });

const valid: CorridorDraft = { ...fresh(), unit: "k-j1", feed: "UAV" };

const check = (over: Partial<CorridorDraft> = {}, ctx = {}) =>
  checkDraft({ ...valid, ...over }, { points: square, now: NOW, units, needsFeed: true, ...ctx });

/** The one field with an error; fails when there are more, or when fields came out anyway. */
const onlyError = (over: Partial<CorridorDraft>, ctx = {}) => {
  const { fields, errors } = check(over, ctx);
  expect(fields).toBeUndefined();
  expect(Object.keys(errors)).toHaveLength(1);
  return Object.entries(errors)[0];
};

const corridorItem = (fields: Partial<CorridorFields> = {}): TakItem => {
  const event = newCorridorEvent(
    { name: "K1", type: "air", unit: "k-j1", t0: nowS - 1234, t1: nowS + 5678, ...fields },
    square,
    { uid: "me", callsign: "HQ" },
    "1K / 1J",
    NOW,
  );
  const change = toChange(event);
  if (change?.kind !== "upsert" || !change.item.corridor) throw new Error("expected a corridor");
  return change.item;
};

test("a new corridor is named with the lowest free number", () => {
  expect(fresh().name).toBe("Corridor 1");
  expect(fresh({ names: ["Corridor 1", "Corridor 2"] }).name).toBe("Corridor 3");
  expect(fresh({ names: ["Corridor 2", "Corridor 1", "Corridor 4", "K1"] }).name).toBe(
    "Corridor 3",
  );
});

test("a new corridor is Air, open all the time, for 12 hours from now rounded down to 5 minutes", () => {
  const draft = fresh({ lastUnit: "k" });
  expect(draft).toMatchObject({ type: "air", daily: false, unit: "k", zone: "Europe/Helsinki" });
  expect(draft.from).toEqual(new Date("2026-12-17T12:05:00Z"));
  expect(draft.until).toEqual(new Date("2026-12-18T00:05:00Z"));
});

test("a zone the plugin wouldn't know becomes UTC", () => {
  expect(fresh({ zone: "Mars/Olympus" }).zone).toBe("UTC");
});

test("the last feed is preselected, else UAV, and only when it can be written", () => {
  expect(defaultFeed(["A", "UAV"])).toBe("UAV");
  expect(defaultFeed(["A", "UAV"], "A")).toBe("A");
  expect(defaultFeed(["A", "UAV"], "gone")).toBe("UAV");
  expect(defaultFeed(["A"], "gone")).toBeUndefined();
});

test("a feed Data Sync lower-cased is the UAV feed, unless two could be it", () => {
  expect(defaultFeed(["fires", "uav", "recon"])).toBe("uav");
  expect(defaultFeed(["fires", "uav", "recon"], "gone")).toBe("uav");
  expect(defaultFeed(["fires", "uav", "recon"], "fires")).toBe("fires");
  expect(defaultFeed(["uav", "Uav"])).toBeUndefined();
  expect(defaultFeed(["uav", "UAV"])).toBe("UAV");
});

test("a new draft leaves the feed to the form, which knows when roles have arrived", () => {
  expect(fresh().feed).toBeUndefined();
});

test("a valid draft has no errors and gives the fields in epoch seconds", () => {
  expect(check({ name: " K1 " })).toEqual({
    errors: {},
    fields: {
      name: "K1",
      type: "air",
      unit: "k-j1",
      t0: Date.parse("2026-12-17T12:05:00Z") / 1000,
      t1: Date.parse("2026-12-18T00:05:00Z") / 1000,
    },
  });
});

test.each([["   "], ["x".repeat(33)], ["a|b"]])("the name %j is refused", (name) => {
  expect(onlyError({ name })?.[0]).toBe("name");
});

test("a unit is required, and must be one TAK lists", () => {
  expect(onlyError({ unit: undefined })).toEqual(["unit", "Choose a unit"]);
  expect(onlyError({ unit: "gone" })).toEqual(["unit", "Choose a unit"]);
});

test("without a unit list nothing can be sent", () => {
  expect(onlyError({}, { units: undefined })?.[0]).toBe("unit");
  expect(onlyError({}, { units: undefined, heldUnit: "k-j1" })?.[0]).toBe("unit");
});

test.each<[string, Partial<CorridorDraft>, string]>([
  ["no start", { from: undefined }, "from"],
  ["no end", { until: undefined }, "until"],
  ["until before from", { until: new Date(NOW - 10 * MINUTE) }, "until"],
  ["until at from", { until: valid.from }, "until"],
  [
    "7 days and a minute",
    { from: new Date(NOW), until: new Date(NOW + 7 * DAY + MINUTE) },
    "until",
  ],
  [
    "a start over 30 days ahead",
    { from: new Date(NOW + 30 * DAY + MINUTE), until: new Date(NOW + 30 * DAY + HOUR) },
    "from",
  ],
  [
    "an end over 30 days ahead",
    { from: new Date(NOW + 29 * DAY), until: new Date(NOW + 31 * DAY) },
    "until",
  ],
  ["an end in the past", { from: new Date(NOW - 2 * HOUR), until: new Date(NOW - HOUR) }, "until"],
])("%s is refused", (_, over, field) => {
  expect(onlyError(over)?.[0]).toBe(field);
});

test("exactly 7 days is allowed", () => {
  expect(check({ from: new Date(NOW), until: new Date(NOW + 7 * DAY) }).errors).toEqual({});
});

test.each<[string, CorridorDraft["periods"]]>([
  ["none", []],
  ["a blank one", [{ from: "", to: "" }]],
  ["2500", [{ from: "0600", to: "2500" }]],
  ["equal start and end", [{ from: "0600", to: "0600" }]],
  [
    "an overlap",
    [
      { from: "0600", to: "1000" },
      { from: "0900", to: "1200" },
    ],
  ],
  [
    "the same start twice",
    [
      { from: "0600", to: "1000" },
      { from: "0600", to: "1200" },
    ],
  ],
  ["seven", Array.from({ length: 7 }, (_, i) => ({ from: `0${i}00`, to: `0${i}30` }))],
])("daily hours with %s are refused", (_, periods) => {
  expect(onlyError({ daily: true, periods })?.[0]).toBe("periods");
});

test("the same start twice is called an overlap, not an ordering mistake", () => {
  const periods = [
    { from: "0600", to: "1000" },
    { from: "0600", to: "1200" },
  ];
  expect(check({ daily: true, periods }).errors.periods).toBe("Periods can't overlap or touch");
});

test("daily hours come out sorted, in the draft's zone, and only when chosen", () => {
  const periods = [
    { from: "18:00", to: "2200" },
    { from: "0600", to: "1000" },
  ];
  expect(check({ daily: true, periods }).fields?.daily).toEqual({
    periods: [
      [360, 600],
      [1080, 1320],
    ],
    zone: "Europe/Helsinki",
  });
  expect(check({ daily: false, periods: [{ from: "x", to: "" }] }).errors).toEqual({});
});

test("times are read as 24-hour only", () => {
  expect(parseTime("2359")).toBe(1439);
  expect(parseTime(" 06:05 ")).toBe(365);
  for (const text of ["", "600", "2400", "1260", "6 pm"]) expect(parseTime(text)).toBeUndefined();
});

test("a feed is required only when asked for", () => {
  expect(onlyError({ feed: undefined })).toEqual(["feed", "Choose a feed"]);
  expect(check({ feed: undefined }, { needsFeed: false }).errors).toEqual({});
});

test("an outline that can't be a corridor is refused with its reason", () => {
  const [a, b, c, d] = square as [Position, Position, Position, Position];
  expect(onlyError({}, { points: [a, c, b, d] })).toEqual([
    "area",
    expect.stringContaining("crosses itself"),
  ]);
});

test("editing and changing nothing keeps every field, seconds included", () => {
  const fields: CorridorFields = {
    name: "K1",
    type: "road",
    unit: "k-j1",
    t0: nowS - 1234,
    t1: nowS + 5678,
    daily: {
      periods: [
        [360, 600],
        [1320, 120],
      ],
      zone: "America/New_York",
    },
  };
  const draft = draftOfCorridor(corridorItem(fields), NOW, false);
  expect(draft.periods[1]).toEqual({ from: "2200", to: "0200" });
  expect(check(draft, { needsFeed: false })).toEqual({ fields, errors: {} });
});

test("a unit missing from the list is kept on the corridor that has it", () => {
  const draft = draftOfCorridor(corridorItem({ unit: "old-unit" }), NOW, false);
  const ctx = { needsFeed: false, heldUnit: "old-unit" };
  expect(check(draft, ctx).fields?.unit).toBe("old-unit");
  expect(check({ ...draft, unit: "other" }, ctx).errors.unit).toBe("Choose a unit");
});

test("reopening gives a fresh 12 hours and keeps type, unit, daily hours and their zone", () => {
  const item = corridorItem({
    type: "under",
    t0: nowS - 9000,
    t1: nowS - 10,
    daily: { periods: [[360, 600]], zone: "America/New_York" },
  });
  expect(draftOfCorridor(item, NOW, true)).toEqual({
    name: "K1",
    type: "under",
    unit: "k-j1",
    from: new Date("2026-12-17T12:05:00Z"),
    until: new Date("2026-12-18T00:05:00Z"),
    daily: true,
    periods: [{ from: "0600", to: "1000" }],
    zone: "America/New_York",
    height: "",
  });
});

test("a height is whole metres, 1 to 9999, or none", () => {
  expect(fresh().height).toBe("");
  expect(check().fields).not.toHaveProperty("hgt");
  expect(check({ height: " 60 " }).fields?.hgt).toBe(60);
  expect(check({ height: "9999" }).fields?.hgt).toBe(9999);
  for (const bad of ["0", "10000", "1.5", "1,5", "-1", "6O"])
    expect(onlyError({ height: bad }), bad).toEqual(["height", "Enter whole metres, 1 to 9999"]);
});

test("a height on another type is kept in the draft but not sent", () => {
  expect(check({ type: "road", height: "60" }).fields).not.toHaveProperty("hgt");
  expect(check({ type: "road", height: "bad" }).errors).not.toHaveProperty("height");
});

test("an edit's draft holds the corridor's height, and reopening keeps it", () => {
  const item = corridorItem({ hgt: 120 });
  expect(draftOfCorridor(item, NOW, false).height).toBe("120");
  expect(draftOfCorridor(item, NOW, true).height).toBe("120");
});
