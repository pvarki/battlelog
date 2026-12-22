import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import type { Units } from "../units.ts";
import { headerFacts, staleText, typeLine } from "./item-summary.ts";

const item = (extra: Partial<TakItem> = {}): TakItem => ({
  uid: "x",
  type: "a-h-G",
  time: 0,
  stale: 3_600_000,
  geometry: { type: "Point", coordinates: [24.4, 61] },
  event: {} as TakItem["event"],
  ...extra,
});

test("a TAK user's type line names team and role", () => {
  expect(typeLine(item({ type: "a-f-G-U-C", team: "Cyan", role: "Team Lead" }))).toBe(
    "TAK user · Cyan · Team Lead",
  );
  expect(typeLine(item())).toBe("Hostile ground unit");
});

test("a corridor's type line ends in its height, when it has one", () => {
  const corridor = { unit: "k", t0: 1, t1: 2, by: "HQ", mod: 1, type: "air" as const };
  const shape = { type: "u-d-f" };
  expect(typeLine(item({ ...shape, corridor: { ...corridor, hgt: 60 } }))).toMatch(/ · 60 m$/);
  expect(typeLine(item({ ...shape, corridor }))).not.toContain(" m");
});

const trueDegrees: Units = { northRef: "T", angle: "degrees", distance: "metric" };

test("distance and bearing follow the age only when both ends are known", () => {
  expect(headerFacts(item(), 20 * 60_000, undefined, trueDegrees)).toBe("20 min ago");
  expect(headerFacts(item(), 60_000, [24.4, 60.99], trueDegrees)).toBe("1 min ago · 1.11 km · 0°T");
  expect(
    headerFacts(
      item({ geometry: { type: "Point", coordinates: [0, 0] } }),
      0,
      [24, 60],
      trueDegrees,
    ),
  ).toBe("0 s ago");
});

test("stale in, or stale for once past", () => {
  expect(staleText(item(), 0)).toBe("stale in 1 h");
  expect(staleText(item(), 3_900_000)).toBe("stale for 5 min");
});
