import { expect, test } from "vitest";
import {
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
