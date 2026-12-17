// @vitest-environment happy-dom
import { expect, test } from "vitest";
import {
  corridorAttr,
  corridorDetail,
  corridorUid,
  hold,
  nowS,
  stopClock,
} from "./corridors/test-corridor.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import {
  describeStep,
  UNDO_DEPTH,
  undoEvents,
  type UndoStep,
  withoutItem,
  withStep,
} from "./undo.ts";

stopClock();

const marker = (uid: string, lat: number): CotEvent => ({
  uid,
  type: "a-h-G",
  how: "h-g-i-g-o",
  time: 1_000,
  start: 1_000,
  stale: 2_000,
  lat,
  lon: 22,
  hae: 9999999,
  ce: 9999999,
  le: 9999999,
  detail: `<contact callsign="${uid}"/>`,
});

const itemOf = (event: CotEvent): TakItem => {
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

const anything = () => true;

test("undoing an edit re-issues the earlier version now, so it supersedes the edit", () => {
  const before = itemOf(marker("v1", 60));
  const step: UndoStep = { changes: [{ before, after: marker("v1", 61) }] };
  const [event] = undoEvents(step, anything, 9_000);
  expect(event).toMatchObject({ uid: "v1", type: "a-h-G", lat: 60, time: 9_000, start: 9_000 });
  expect(event?.stale).toBeGreaterThan(9_000);
});

test("undoing a create deletes the created item", () => {
  const step: UndoStep = { changes: [{ before: undefined, after: marker("new", 60) }] };
  expect(undoEvents(step, anything, 9_000)).toMatchObject([{ uid: "new", type: "t-x-d-d" }]);
});

test("undoing a delete sends the deleted item back", () => {
  const before = itemOf(marker("gone", 60));
  const deleted = { ...marker("gone", 0), type: "t-x-d-d", detail: "<__forcedelete/>" };
  const step: UndoStep = { changes: [{ before, after: deleted }] };
  expect(undoEvents(step, anything, 9_000)).toMatchObject([
    { uid: "gone", type: "a-h-G", lat: 60 },
  ]);
});

test("undo leaves alone the items the user may not change", () => {
  const step: UndoStep = {
    changes: [
      { before: itemOf(marker("mine", 60)), after: marker("mine", 61) },
      { before: itemOf(marker("theirs", 60)), after: marker("theirs", 61) },
    ],
  };
  const events = undoEvents(step, (item) => item.uid === "mine");
  expect(events.map((e) => e.uid)).toEqual(["mine"]);
});

test("the stack keeps only the latest steps", () => {
  let steps: UndoStep[] = [];
  for (let i = 0; i < UNDO_DEPTH + 5; i++)
    steps = withStep(steps, { changes: [{ before: undefined, after: marker(`m${i}`, 60) }] });
  expect(steps).toHaveLength(UNDO_DEPTH);
  expect(describeStep(steps.at(-1) as UndoStep)).toBe(`m${UNDO_DEPTH + 4}`);
});

test("a step is named after its item, or by how many items it changed", () => {
  const step: UndoStep = {
    changes: [
      { before: itemOf(marker("a", 60)), after: marker("a", 61) },
      { before: undefined, after: marker("b", 60) },
    ],
  };
  expect(describeStep(step)).toBe("2 items");
});

test("undoing a corridor edit outdates the held copy, even one ahead of this clock", () => {
  const uid = corridorUid(1);
  const event: CotEvent = {
    ...marker(uid, 60),
    type: "u-d-f",
    time: Date.now(),
    detail: corridorDetail(),
  };
  const before = itemOf(event);
  hold({ ...event, detail: corridorDetail(nowS() + 1000) });
  const step: UndoStep = { changes: [{ before, after: event }] };
  const [out] = undoEvents(step, anything, Date.now() + 5_000);
  expect(Number(corridorAttr(out as CotEvent, "mod"))).toBe(nowS() + 1001);
  for (const name of ["on", "t0", "t1"]) {
    expect(corridorAttr(out as CotEvent, name)).toBe(corridorAttr(event, name));
  }
});

test("withoutItem drops one item's changes and a step left empty", () => {
  const two: UndoStep = {
    changes: [
      { before: undefined, after: marker("a", 60) },
      { before: undefined, after: marker("b", 60) },
    ],
  };
  const only: UndoStep = { changes: [{ before: undefined, after: marker("a", 61) }] };
  const left = withoutItem([two, only], "a");
  expect(left).toHaveLength(1);
  expect(left[0]?.changes.map((c) => c.after.uid)).toEqual(["b"]);
});

test("withoutItem keeps the plan and leaves its input as it was", () => {
  const step: UndoStep = {
    planId: "p",
    changes: [
      { before: undefined, after: marker("a", 60) },
      { before: undefined, after: marker("b", 60) },
    ],
  };
  const steps = [step];
  const [left] = withoutItem(steps, "a");
  expect(left?.planId).toBe("p");
  expect(steps).toEqual([step]);
  expect(step.changes).toHaveLength(2);
});
