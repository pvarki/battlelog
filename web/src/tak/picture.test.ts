// @vitest-environment happy-dom
import { expect, test } from "vitest";
import type { CotEvent, TakItem } from "./core/cot.ts";
import { draftItems } from "./picture.ts";
import type { Plan } from "./plans/plans.ts";

const marker = (time: number): CotEvent => ({
  uid: "m",
  type: "a-h-G",
  how: "h-g-i-g-o",
  time,
  start: time,
  stale: time + 60_000,
  lat: 60,
  lon: 22,
  hae: 9999999,
  ce: 9999999,
  le: 9999999,
  detail: '<contact callsign="m"/>',
});

const plan: Plan = {
  id: "p",
  name: "p",
  updated: 0,
  entries: [{ event: marker(2_000), basedOn: 1_000 }],
};
const item = (time: number) => ({ uid: "m", time }) as TakItem;
const conflict = (options: Parameters<typeof draftItems>[2], live: TakItem[] = []) =>
  draftItems(plan, live, { deletedAt: () => undefined, ...options })[0]?.conflict;

test("a draft conflicts when its item changed on TAK after it was drafted", () => {
  expect(conflict({}, [item(1_000)])).toBe(false);
  expect(conflict({}, [item(1_500)])).toBe(true);
});

test("a draft conflicts when its item was deleted, or changed only in a mission, since", () => {
  expect(conflict({ deletedAt: () => 1_500 })).toBe(true);
  expect(conflict({ missionItem: () => item(1_500) })).toBe(true);
  expect(conflict({ deletedAt: () => 900 })).toBe(false);
});
