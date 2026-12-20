// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type Position, type TakItem, toChange } from "../cot.ts";
import type { Drawn } from "../drawing/useDrawing.ts";
import { checkAreaSave } from "./area-edit.ts";
import { newCorridorEvent } from "./events.ts";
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
const bowtie: Position[] = [
  [22, 60],
  [23, 61],
  [23, 60],
  [22, 61],
];
const sender = { uid: "BattleLog-me", callsign: "me-BL" };
const copy = (n: number, points: Position[] = square): TakItem => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k-j1", t0: nowS() - 600, t1: nowS() + 6000 },
      points,
      sender,
      "1K / 1J",
      (nowS() - 1000 + n) * 1000,
      corridorUid(1),
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const outline = (points: Position[]): Drawn => ({ kind: "polygon", points });

test("an outline that crosses itself is refused with its reason, whatever else is going on", () => {
  const start = copy(100);
  const result = checkAreaSave({
    start,
    current: copy(200, moved),
    edited: outline(bowtie),
    overrule: false,
  });
  expect(result).toEqual({ kind: "problem", message: expect.stringMatching(/crosses itself/) });
});

test("an outline others changed too since Edit area began is held for the user's choice", () => {
  const start = copy(100);
  const held = copy(200, moved);
  expect(checkAreaSave({ start, current: held, edited: outline(square), overrule: false })).toEqual(
    {
      kind: "moved",
      held,
    },
  );
});

test("the user's choice to send anyway goes through, a refused outline still does not", () => {
  const start = copy(100);
  const current = copy(200, moved);
  expect(checkAreaSave({ start, current, edited: outline(square), overrule: true })).toEqual({
    kind: "send",
  });
  expect(checkAreaSave({ start, current, edited: outline(bowtie), overrule: true }).kind).toBe(
    "problem",
  );
});

test("a change to something other than the corners is no reason to hold the outline", () => {
  const start = copy(100);
  expect(
    checkAreaSave({ start, current: copy(200, square), edited: outline(moved), overrule: false }),
  ).toEqual({ kind: "send" });
});

test("anything that is not an area, or not a reshaped outline, is sent as it is", () => {
  const start = copy(100);
  const marker = { ...copy(200, moved), corridor: undefined };
  expect(
    checkAreaSave({ start: undefined, current: marker, edited: outline(bowtie), overrule: false }),
  ).toEqual({ kind: "send" });
  const point: Drawn = { kind: "marker", position: [22, 60] };
  expect(checkAreaSave({ start, current: copy(100), edited: point, overrule: false })).toEqual({
    kind: "send",
  });
  expect(checkAreaSave({ start, current: undefined, edited: undefined, overrule: false })).toEqual({
    kind: "send",
  });
});
