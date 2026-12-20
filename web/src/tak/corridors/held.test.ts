// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { reissueCorridor } from "../corridor-stamp.ts";
import { type Position, type TakItem, toChange } from "../cot.ts";
import { newCorridorEvent } from "./events.ts";
import { areaChangedSince, changedSince, cornersOf, newerCopy } from "./held.ts";
import { corridorUid, nowS, stopClock } from "./test-corridor.ts";

stopClock();

const square: Position[] = [
  [22, 60],
  [23, 60],
  [23, 61],
];
const moved: Position[] = [
  [22, 60],
  [24, 60],
  [24, 62],
];
const sender = { uid: "BattleOps-me", callsign: "me-BO" };
/** A corridor over `points` whose mod is `n` seconds into the test's minute. */
const copy = (n: number, points: Position[] = square, uid = corridorUid(1)): TakItem => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k-j1", t0: nowS() - 600, t1: nowS() + 6000 },
      points,
      sender,
      "1K / 1J",
      (nowS() - 1000 + n) * 1000,
      uid,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

test("of two copies of a corridor, the later mod wins and the first wins a tie", () => {
  const [old, later, tie] = [copy(100), copy(200), copy(100)];
  expect(newerCopy(old, later)).toBe(later);
  expect(newerCopy(later, old)).toBe(later);
  expect(newerCopy(old, tie)).toBe(old);
});

test("a copy that is missing leaves the other", () => {
  const item = copy(100);
  expect(newerCopy(item, undefined)).toBe(item);
  expect(newerCopy(undefined, item)).toBe(item);
  expect(newerCopy(undefined, undefined)).toBeUndefined();
});

test("any other item keeps the first copy", () => {
  const a = { ...copy(100), corridor: undefined };
  const b = { ...copy(200), corridor: undefined };
  expect(newerCopy(a, b)).toBe(a);
});

test("corners come without the repeated first one", () => {
  expect(cornersOf(copy(100))).toEqual(square);
  expect(cornersOf({ ...copy(100), geometry: { type: "Point", coordinates: [22, 60] } })).toEqual(
    [],
  );
});

test("a corridor with another mod than the one acted on is changed since", () => {
  const acted = copy(100);
  const held = copy(150);
  expect(changedSince(acted, held)).toBe(held);
  expect(changedSince(acted, copy(100))).toBeUndefined();
  expect(changedSince(acted, undefined)).toBeUndefined();
});

test("this session's own write landing is no one else's change", () => {
  const uid = corridorUid(9);
  const acted = copy(100, square, uid);
  const change = toChange(reissueCorridor(acted.event, Date.now()));
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  expect(change.item.corridor?.mod).not.toBe(acted.corridor?.mod);
  expect(changedSince(acted, change.item)).toBeUndefined();
});

test("an area changed since needs other corners as well as another mod", () => {
  const acted = copy(100, square);
  expect(areaChangedSince(acted, copy(150, moved))?.corridor?.mod).toBe(nowS() - 850);
  // Only the unit, the hours or the name changed: the user's outline replaces nothing.
  expect(areaChangedSince(acted, copy(150, square))).toBeUndefined();
  // Other corners under the same mod can't be told apart from the user's own edit.
  expect(areaChangedSince(acted, copy(100, moved))).toBeUndefined();
});
