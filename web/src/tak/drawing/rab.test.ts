// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, type Position, type TakItem, toChange } from "../cot.ts";
import { followingEnds } from "../map/layers.ts";
import { addressedTo, endAt, keptEvent, positionsOf, readingOf, swapEnds } from "./rab.ts";

const parsed = (event: CotEvent): TakItem => {
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected an item");
  return change.item;
};

const marker = (uid: string, at: Position, type = "a-h-G"): TakItem =>
  parsed({
    uid,
    type,
    how: "h-g-i-g-o",
    time: 1,
    start: 1,
    stale: Date.now() + 60_000,
    lat: at[1],
    lon: at[0],
    hae: 0,
    ce: 0,
    le: 0,
    detail: `<contact callsign="${uid}"/>`,
  });

const east: [Position, Position] = [
  [25, 60],
  [25.018, 60],
];

test("the reading runs both ways: the back bearing is the bearing from the far end", () => {
  const { range, bearing, back } = readingOf(...east);
  expect(range).toBeCloseTo(1000, -1);
  expect(bearing).toBeCloseTo(90, 0);
  expect(back).toBeCloseTo(270, 0);
});

test("swapping the ends turns the line round", () => {
  const from = { at: east[0] };
  const to = { uid: "x", name: "X" };
  expect(swapEnds({ from, to })).toEqual({ from: to, to: from });
});

test("an end clicked on a point item follows it; on a shape or open map it stays put", () => {
  const enemy = marker("enemy", [25.01, 60]);
  expect(endAt([25.01, 60], enemy)).toEqual({ uid: "enemy", name: "enemy" });
  const shape = parsed({
    uid: "line",
    type: "u-d-f",
    how: "h-e",
    time: 1,
    start: 1,
    stale: Date.now() + 60_000,
    lat: 60,
    lon: 25,
    hae: 0,
    ce: 0,
    le: 0,
    detail: '<link point="60,25"/><link point="60,25.1"/>',
  });
  expect(endAt([25, 60], shape)).toEqual({ at: [25, 60] });
  expect(endAt([25, 60], undefined)).toEqual({ at: [25, 60] });
});

test("a kept line is ATAK's u-rb-a naming the items its ends follow, me included", () => {
  const enemy = marker("enemy", east[1]);
  const positionOf = positionsOf([enemy], { uid: "BattleLog-ME", position: east[0] });
  const event = keptEvent(
    { from: { uid: "BattleLog-ME", name: "Me" }, to: { uid: "enemy", name: "enemy" } },
    positionOf,
    "R&B 1",
    "T",
  );
  if (!event) throw new Error("expected an event");
  expect(event.type).toBe("u-rb-a");
  expect(event.detail).toContain('<anchorUID value="BattleLog-ME"/>');
  expect(event.detail).toContain('<rangeUID value="enemy"/>');
  const item = parsed(event);
  expect(item.rangeBearing).toMatchObject({ anchorUid: "BattleLog-ME", rangeUid: "enemy" });
  expect(item.rangeBearing?.range).toBeCloseTo(1000, -1);
});

test("a fixed end names no item, and a line whose item is gone can't be kept", () => {
  const event = keptEvent(
    { from: { at: east[0] }, to: { at: east[1] } },
    () => undefined,
    "R&B",
    "T",
  );
  expect(event?.detail).not.toContain("UID");
  expect(
    keptEvent(
      { from: { at: east[0] }, to: { uid: "gone", name: "G" } },
      () => undefined,
      "R&B",
      "T",
    ),
  ).toBeUndefined();
});

test("sending addresses the line to the chosen callsigns only", () => {
  const event = keptEvent(
    { from: { at: east[0] }, to: { at: east[1] } },
    () => undefined,
    "R&B",
    "T",
  );
  if (!event) throw new Error("expected an event");
  expect(addressedTo(event, ["KETTU-1", "A&B"]).detail).toContain(
    '<marti><dest callsign="KETTU-1"/><dest callsign="A&amp;B"/></marti>',
  );
});

test("a received dynamic R&B line is drawn on where its items are now", () => {
  const sent = keptEvent(
    { from: { at: east[0] }, to: { uid: "enemy", name: "enemy" } },
    positionsOf([marker("enemy", east[1])]),
    "R&B",
    "T",
  );
  if (!sent) throw new Error("expected an event");
  const line = parsed(sent);
  const moved = marker("enemy", [25, 60.009]);
  const drawn = followingEnds(line, new Map([["enemy", moved]]));
  if (drawn.geometry.type !== "LineString") throw new Error("expected a line");
  expect(drawn.geometry.coordinates).toEqual([east[0], [25, 60.009]]);
  expect(drawn.rangeBearing?.bearing).toBeCloseTo(0, 0);
  expect(drawn.rangeBearing?.range).toBeCloseTo(1000, -1);
  // Nothing it follows is on the map: it stays where it was sent, the same item.
  expect(followingEnds(line, new Map())).toBe(line);
});
