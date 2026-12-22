import { expect, test } from "vitest";
import {
  canonicalOf,
  compareCards,
  type Corridor,
  encodeCorridor,
  ended,
  isZone,
  nextChange,
  parseCorridor,
  stateAt,
  versionOf,
  zoneCacheSize,
} from "./corridor-card.ts";
import examples from "./corridor-format.txt?raw";
import { isText } from "./corridor-text.ts";

const UID = "uavops.cor.0123456789abcdef0123456789abcdef";
const lines = examples
  .split("\n")
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => l.split("|"));

const attributesOf = (text: string) =>
  Object.fromEntries(
    text.split(";").map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]),
  );

test("the shared examples: every element", () => {
  const elements = lines.filter(([kind]) => kind === "element");
  expect(elements.length).toBeGreaterThan(10);
  for (const [, verdict, time, text] of elements) {
    const attributes = attributesOf(text as string);
    const corridor = parseCorridor(attributes, UID, "u-d-f", Number(time));
    if (verdict === "accept") {
      expect(corridor, text).toBeDefined();
      const wire = encodeCorridor(corridor as Corridor);
      expect(wire, text).toEqual(attributes);
      expect(Object.keys(wire), text).toEqual(Object.keys(attributes));
    } else {
      expect(corridor, text).toBeUndefined();
    }
  }
});

test("the shared examples: every state", () => {
  const states = lines.filter(([kind]) => kind === "state");
  expect(states.length).toBeGreaterThan(10);
  for (const [, state, at, t0, t1, day, zone] of states) {
    const periods = (day ?? "").split(",").flatMap((p) => {
      const m = /^(\d\d)(\d\d)-(\d\d)(\d\d)$/.exec(p);
      return m
        ? [[Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])] as [number, number]]
        : [];
    });
    const corridor: Corridor = {
      unit: "k",
      t0: Number(t0),
      t1: Number(t1),
      by: "HQ-1",
      mod: Number(t0),
      type: "air",
      ...(periods.length ? { daily: { periods, zone: zone as string } } : {}),
    };
    expect(stateAt(corridor, Number(at)), `${state} at ${at}`).toBe(state);
  }
});

const air: Corridor = {
  unit: "k",
  t0: 1797509100,
  t1: 1797768300,
  by: "HQ-1",
  mod: 1797509100,
  type: "air",
};
const daily: Corridor = { ...air, daily: { periods: [[360, 600]], zone: "Europe/Helsinki" } };

test("an air corridor without daily hours is v1", () => expect(versionOf(air)).toBe(1));

test("a type or daily hours makes it v2", () => {
  expect(versionOf({ ...air, type: "road" })).toBe(2);
  expect(versionOf({ ...air, daily: { periods: [[360, 600]], zone: "Europe/Helsinki" } })).toBe(2);
});

test("a v2 air element without daily hours is read, and written back as v1", () => {
  const v2 = attributesOf(
    "v=2;k=cor;on=k;t0=1797509100;t1=1797768300;by=HQ-1;mod=1797509100;typ=air",
  );
  const corridor = parseCorridor(v2, UID, "u-d-f", 1797509100) as Corridor;
  expect(encodeCorridor(corridor).v).toBe("1");
  expect(encodeCorridor(corridor).typ).toBeUndefined();
});

test("nextChange: closing, the next opening, then the end", () => {
  expect(nextChange(daily, 1797566400)).toBe(1797580800);
  expect(nextChange(daily, 1797580800)).toBe(1797652800);
  expect(nextChange(air, 1797509100)).toBe(air.t1 + 1);
  expect(nextChange(air, air.t1 + 1)).toBeUndefined();
});

test("nextChange follows a clock change", () => {
  const spring = { ...daily, t0: 1806141600, t1: 1806310800 };
  // 0600 local on 28 March 2027 is 03:00 UTC; the day before it was 04:00 UTC.
  expect(nextChange(spring, 1806141600)).toBe(1806202800);
  expect(nextChange(spring, 1806217200)).toBe(1806202800 + 86400);
});

test("ending one that hasn't started still leaves a window", () =>
  expect(ended({ ...air, t0: 2000, t1: 3000 }, 1000)).toMatchObject({ t0: 998, t1: 999 }));

test("ending keeps mod and reads as ended at once", () => {
  const e = ended(air, 1797600000);
  expect(e.mod).toBe(air.mod);
  expect(stateAt(e, 1797600000)).toBe("ended");
});

test("more than 28 attributes or a value over 64 characters is refused", () => {
  const ok = attributesOf("v=1;k=cor;on=k;t0=1797509100;t1=1797552300;by=HQ-1;mod=1797509100");
  expect(parseCorridor(ok, UID, "u-d-f", 1797509100)).toBeDefined();
  const many = {
    ...ok,
    ...Object.fromEntries(Array.from({ length: 22 }, (_, i) => [`x${i}`, "1"])),
  };
  expect(Object.keys(many)).toHaveLength(29);
  expect(parseCorridor(many, UID, "u-d-f", 1797509100)).toBeUndefined();
  const unknownOk = { ...ok, x: "y".repeat(64) };
  expect(parseCorridor(unknownOk, UID, "u-d-f", 1797509100)).toBeDefined();
  expect(parseCorridor({ ...ok, x: "y".repeat(65) }, UID, "u-d-f", 1797509100)).toBeUndefined();
});

test("the uid and the CoT type decide before anything else", () => {
  const ok = attributesOf("v=1;k=cor;on=k;t0=1797509100;t1=1797552300;by=HQ-1;mod=1797509100");
  expect(parseCorridor(ok, "uavops.cor.ABCDEF", "u-d-f", 1797509100)).toBeUndefined();
  expect(parseCorridor(ok, UID, "b-m-p-s-m", 1797509100)).toBeUndefined();
});

test("a change stamped more than an hour ahead of now is refused, when now is known", () => {
  const ok = attributesOf("v=1;k=cor;on=k;t0=1797509100;t1=1797552300;by=HQ-1;mod=1797512701");
  expect(parseCorridor(ok, UID, "u-d-f", 1797509100)).toBeDefined();
  expect(parseCorridor(ok, UID, "u-d-f", 1797509100, 1797509100)).toBeUndefined();
  expect(parseCorridor(ok, UID, "u-d-f", 1797509100, 1797509101)).toBeDefined();
});

test("the name and callsign text rule", () => {
  expect(isText("HQ-1", 24)).toBe(true);
  expect(isText("Käytävä", 32)).toBe(true);
  expect(isText("", 32)).toBe(false);
  expect(isText("a|b", 32)).toBe(false);
  expect(isText("   ", 32)).toBe(false);
  expect(isText("a\u200Bb", 32)).toBe(false);
  expect(isText("a\u0000", 32)).toBe(false);
  expect(isText("\u0301a", 32)).toBe(false);
  expect(isText("a\u0301\u0302\u0303", 32)).toBe(false);
  expect(isText("😀", 32)).toBe(false);
  expect(isText("a".repeat(33), 32)).toBe(false);
});

test("an unknown zone name can't grow the cache without limit", () => {
  for (let i = 0; i < 2000; i++) expect(isZone(`Nowhere/Place${i}`)).toBe(false);
  expect(zoneCacheSize()).toBeLessThanOrEqual(1000);
  expect(isZone("Europe/Helsinki")).toBe(true);
  expect(isZone("Nowhere/Place0")).toBe(false);
});

test("a comment may exceed the value limit, any other value may not", () => {
  const base = "v=1;k=cor;on=k;t0=1797509100;t1=1797552300;by=HQ-1;mod=1797509100";
  const parse = (text: string) => parseCorridor(attributesOf(text), UID, "u-d-f", 1797509100);
  expect(parse(`${base};cmt=${"x".repeat(200)}`)).toBeDefined();
  expect(parse(`${base};zzz=${"x".repeat(65)}`)).toBeUndefined();
});

test("a zone in the wrong case is refused, ordinary aliases are not", () => {
  for (const zone of ["europe/helsinki", "EUROPE/helsinki", "Europe/HELSINKI", "utc"]) {
    expect(isZone(zone), zone).toBe(false);
  }
  for (const zone of [
    "Europe/Helsinki",
    "Europe/Kiev",
    "Asia/Calcutta",
    "UTC",
    "US/Pacific",
    "EST5EDT",
    "Etc/GMT+5",
    "America/Port-au-Prince",
  ]) {
    expect(isZone(zone), zone).toBe(true);
  }
});

test("a full cache of unknown zones leaves real zones cheap", () => {
  for (let i = 0; i < 5000; i++) isZone(i % 2 ? `Nowhere/Place${i}` : `europe/helsinki${i}`);
  for (const variant of ["europe/kiev", "EUROPE/Kiev", "asia/calcutta"]) isZone(variant);
  expect(zoneCacheSize()).toBeLessThanOrEqual(3000);
  const Real = Intl.DateTimeFormat;
  const made: string[] = [];
  Intl.DateTimeFormat = class extends Real {
    constructor(locale?: string | string[], options?: Intl.DateTimeFormatOptions) {
      super(locale, options);
      made.push(String(options?.timeZone));
    }
  } as typeof Intl.DateTimeFormat;
  try {
    for (let i = 0; i < 20; i++) expect(isZone("Asia/Tokyo")).toBe(true);
    expect(made.length).toBeLessThanOrEqual(1);
    for (let i = 0; i < 20; i++) expect(isZone("Europe/Kiev")).toBe(true);
    expect(made.length).toBeLessThanOrEqual(2);
  } finally {
    Intl.DateTimeFormat = Real;
  }
});

/** Daily hours in Helsinki, valid for a week around the day. */
const clockChange = (periods: [number, number][], day = 1_806_192_000): Corridor => ({
  ...air,
  t0: day - 2 * 86_400,
  t1: day + 5 * 86_400,
  daily: { periods, zone: "Europe/Helsinki" },
});

test("nextChange: an edge in the hour a clock change skips is the plugin's, and the state differs there", () => {
  // 0330 on 28 March 2027 does not exist in Helsinki; the plugin reads it as 0430 (01:30Z).
  const spring = clockChange([[210, 300]]);
  const at = 1_806_192_000;
  expect(stateAt(spring, at)).toBe("closed");
  expect(nextChange(spring, at)).toBe(1_806_197_400);
  expect(stateAt(spring, 1_806_197_400)).toBe("open");
});

test("nextChange: an edge in the hour that repeats is the first time it happens", () => {
  // 0330 on 31 October 2027 happens twice; it opens the first time, at 00:30Z.
  const autumn = clockChange([[210, 300]], 1_824_940_800);
  const at = 1_824_940_800;
  expect(stateAt(autumn, at)).toBe("closed");
  expect(nextChange(autumn, at)).toBe(1_824_942_600);
});

test("nextChange is the first instant the state differs, give or take a skipped hour", () => {
  const sets: [number, number][][] = [
    [[210, 300]],
    [
      [360, 600],
      [1320, 120],
    ],
    [[120, 180]],
    [[0, 1380]],
  ];
  // The days before 28 March and 31 October 2027.
  const days = [1_806_105_600, 1_824_854_400];
  for (const periods of sets) {
    for (const day of days) {
      const c = clockChange(periods, day);
      for (let at = day; at < day + 3 * 86_400; at += 7200 + 60) {
        const now = stateAt(c, at);
        let first = at + 60 - (at % 60);
        while (stateAt(c, first) === now) first += 60;
        const next = nextChange(c, at) as number;
        expect(stateAt(c, next), `${periods} at ${at}`).not.toBe(now);
        expect(next, `${periods} at ${at}`).toBeGreaterThanOrEqual(first);
        expect(next - first, `${periods} at ${at}`).toBeLessThanOrEqual(3600);
      }
    }
  }
});

test("the canonical text is the card's attributes sorted by key", () => {
  expect(canonicalOf(air)).toBe(
    "by=HQ-1|k=cor|mod=1797509100|on=k|t0=1797509100|t1=1797768300|v=1",
  );
  expect(canonicalOf({ ...air, type: "road" })).toBe(
    "by=HQ-1|k=cor|mod=1797509100|on=k|t0=1797509100|t1=1797768300|typ=road|v=2",
  );
  expect(canonicalOf(daily)).toContain("|day=0600-1000|");
});

test("two copies of one corridor: the later mod wins, on one mod the greater canonical text", () => {
  const later = { ...air, mod: air.mod + 1 };
  expect(compareCards(later, air)).toBeGreaterThan(0);
  expect(compareCards(air, later)).toBeLessThan(0);
  // One mod: by decides here, "HQ-1" before "TOC2".
  const other = { ...air, by: "TOC2" };
  expect(compareCards(other, air)).toBeGreaterThan(0);
  expect(compareCards(air, other)).toBeLessThan(0);
  expect(compareCards(air, { ...air })).toBe(0);
  // A later mod beats a greater text.
  expect(compareCards({ ...air, by: "AAA", mod: air.mod + 1 }, other)).toBeGreaterThan(0);
});

test("a v2 air card without hours has the text a phone writes for it", () => {
  const v2 = attributesOf(
    "v=2;k=cor;on=k;t0=1797509100;t1=1797768300;by=HQ-1;mod=1797509100;typ=air",
  );
  const corridor = parseCorridor(v2, UID, "u-d-f", 1797509100) as Corridor;
  expect(canonicalOf(corridor)).toBe(canonicalOf(air));
});

test("BattleLog's height: read and written back on an air corridor, v1 and v2", () => {
  const v1 = attributesOf(
    "v=1;k=cor;on=k;t0=1797509100;t1=1797768300;by=HQ-1;mod=1797509100;hgt=60",
  );
  const corridor = parseCorridor(v1, UID, "u-d-f", 1797509100) as Corridor;
  expect(corridor.hgt).toBe(60);
  expect(encodeCorridor(corridor)).toEqual(v1);
  const v2 = attributesOf(
    "v=2;k=cor;on=k;t0=1797509100;t1=1797768300;by=HQ-1;mod=1797509100;typ=air;day=0600-1000;tz=Europe/Helsinki;hgt=9999",
  );
  const hourly = parseCorridor(v2, UID, "u-d-f", 1797509100) as Corridor;
  expect(hourly.hgt).toBe(9999);
  expect(encodeCorridor(hourly)).toEqual(v2);
  expect(Object.keys(encodeCorridor(hourly)).at(-1)).toBe("hgt");
});

test("a card without a height reads and writes as before", () => {
  const ok = attributesOf("v=1;k=cor;on=k;t0=1797509100;t1=1797552300;by=HQ-1;mod=1797509100");
  const corridor = parseCorridor(ok, UID, "u-d-f", 1797509100) as Corridor;
  expect("hgt" in corridor).toBe(false);
  expect(encodeCorridor(corridor)).toEqual(ok);
  expect(encodeCorridor(air)).not.toHaveProperty("hgt");
});

test("a malformed height is ignored, the card kept", () => {
  const ok = "v=1;k=cor;on=k;t0=1797509100;t1=1797552300;by=HQ-1;mod=1797509100";
  for (const bad of ["0", "-5", "60.5", "060", "10000", "", "x", " 60"]) {
    const corridor = parseCorridor({ ...attributesOf(ok), hgt: bad }, UID, "u-d-f", 1797509100);
    expect(corridor, bad).toBeDefined();
    expect(corridor?.hgt, bad).toBeUndefined();
  }
});

test("only air corridors have a height", () => {
  const road = attributesOf(
    "v=2;k=cor;on=k;t0=1797509100;t1=1797768300;by=HQ-1;mod=1797509100;typ=road;hgt=60",
  );
  const corridor = parseCorridor(road, UID, "u-d-f", 1797509100) as Corridor;
  expect(corridor.hgt).toBeUndefined();
  expect(encodeCorridor({ ...air, type: "road", hgt: 60 })).not.toHaveProperty("hgt");
  // A height that isn't one is never written.
  expect(encodeCorridor({ ...air, hgt: 0 })).not.toHaveProperty("hgt");
  expect(encodeCorridor({ ...air, hgt: 12.5 })).not.toHaveProperty("hgt");
});

test("the height keeps the element well within the plugin's 28 attributes and 64 characters", () => {
  const wire = encodeCorridor({
    ...daily,
    hgt: 9999,
    daily: {
      periods: [
        [0, 100],
        [200, 300],
        [400, 500],
        [600, 700],
        [800, 900],
        [1000, 1100],
      ],
      zone: "America/Argentina/ComodRivadavia",
    },
  });
  expect(Object.keys(wire).length).toBeLessThanOrEqual(28);
  expect(Object.values(wire).every((v) => v.length <= 64)).toBe(true);
  // A phone would ignore it: `hgt` isn't one of UavopsDetail.KEYS.
  expect(wire.hgt).toBe("9999");
});

test("the canonical text leaves out the height, as the phones' does: on one mod they are the same card", () => {
  const a = { ...air, hgt: 60 };
  expect(canonicalOf(a)).toBe(canonicalOf(air));
  expect(canonicalOf(a)).not.toContain("hgt");
  expect(compareCards(a, air)).toBe(0);
  expect(compareCards(air, a)).toBe(0);
  // A later mod still wins, height or not.
  expect(compareCards({ ...air, mod: air.mod + 1 }, a)).toBeGreaterThan(0);
});
