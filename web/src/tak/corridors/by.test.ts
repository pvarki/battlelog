// @vitest-environment happy-dom
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { editEvent } from "../commands.ts";
import { byOf, reissueCorridor } from "../corridor-stamp.ts";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import { editGeometryEvent } from "../drawing/edit-geometry.ts";
import { movedEvent } from "../drawing/move-items.ts";
import { loadCallsign } from "../identity.ts";
import { createPlan, reissuePlan } from "../plans/plans.ts";
import { addressedEvent } from "../send.ts";
import { undoEvents } from "../undo.ts";
import { corridorAttr, corridorDetail, corridorUid, stopClock } from "./test-corridor.ts";

stopClock();

// Every write that re-issues a corridor says who wrote it, not who wrote the copy it started from.
beforeAll(async () => {
  vi.stubEnv("VITE_TAK_CALLSIGN", "Eversti");
  await loadCallsign();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const event = (n: number): CotEvent => ({
  uid: corridorUid(n),
  type: "u-d-f",
  how: "h-g-i-g-o",
  time: Date.now(),
  start: Date.now(),
  stale: Date.now() + 86_400_000,
  lat: 60,
  lon: 22,
  hae: 9999999,
  ce: 9999999,
  le: 9999999,
  detail: corridorDetail(),
});
const itemOf = (e: CotEvent): TakItem => {
  const change = toChange(e);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const by = (e: CotEvent) => corridorAttr(e, "by");

test("the held copy was written by someone else", () => {
  expect(by(event(1))).toBe("HQ-1");
});

test("a group move credits the sender", () => {
  expect(by(movedEvent(itemOf(event(2)), [0.1, 0.1]))).toBe("Eversti-BL");
});

test("reshaping the area credits the sender", () => {
  const points: [number, number][] = [
    [22, 60],
    [24, 60],
    [24, 62],
  ];
  expect(by(editGeometryEvent(itemOf(event(3)), { kind: "polygon", points }))).toBe("Eversti-BL");
});

test("an undo credits the sender", () => {
  const before = itemOf(event(4));
  const [out] = undoEvents({ changes: [{ before, after: event(4) }] }, () => true);
  expect(by(out as CotEvent)).toBe("Eversti-BL");
});

test("publishing a plan credits the sender", () => {
  const plan = { ...createPlan("K"), entries: [{ event: event(5) }] };
  const [entry] = reissuePlan(plan).entries;
  expect(by(entry?.event as CotEvent)).toBe("Eversti-BL");
});

test("sending the area to people credits the sender", () => {
  expect(by(addressedEvent(itemOf(event(6)), ["Eetu"]))).toBe("Eversti-BL");
});

test("any other edit of an area credits the sender", () => {
  expect(by(editEvent(itemOf(event(7)), () => {}))).toBe("Eversti-BL");
});

test("without a sender the writer stays as it was", () => {
  expect(by(reissueCorridor(event(8)))).toBe("HQ-1");
  expect(
    by(reissueCorridor(event(8), Date.now(), undefined, { uid: "u", callsign: "Eetu-BL" })),
  ).toBe("Eetu-BL");
});

test("a callsign too long for by is shortened before its tag", () => {
  const sender = (callsign: string) => ({ uid: "u", callsign });
  expect(byOf(sender("Eversti-BL"))).toBe("Eversti-BL");
  expect(byOf(sender(`${"A".repeat(21)}-BL`))).toBe(`${"A".repeat(21)}-BL`);
  expect(byOf(sender(`${"A".repeat(22)}-BL`))).toBe(`${"A".repeat(21)}-BL`);
  expect(byOf(sender(`${"A".repeat(40)}-BL`))).toBe(`${"A".repeat(21)}-BL`);
  expect(byOf(sender(`${"A".repeat(40)}-BL`))).toHaveLength(24);
});

test("by is ? for what isn't text", () => {
  expect(byOf({ uid: "u", callsign: "" })).toBe("?");
  expect(byOf({ uid: "u", callsign: "a|b-BL" })).toBe("?");
});
