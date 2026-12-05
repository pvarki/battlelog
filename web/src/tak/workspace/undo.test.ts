// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, type TakItem, toChange } from "../core/cot.ts";
import {
  afterUndo,
  describeStep,
  UNDO_DEPTH,
  undoEvents,
  type UndoStep,
  withStep,
} from "./undo.ts";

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
// Nobody wrote after the step: the newest known version is still its own (time 1_000).
const unchanged = () => 1_000;

test("undoing an edit re-issues the earlier version now, so it supersedes the edit", () => {
  const before = itemOf(marker("v1", 60));
  const step: UndoStep = { changes: [{ before, after: marker("v1", 61) }] };
  const [event] = undoEvents(step, anything, unchanged, 9_000);
  expect(event).toMatchObject({ uid: "v1", type: "a-h-G", lat: 60, time: 9_000, start: 9_000 });
  expect(event?.stale).toBeGreaterThan(9_000);
});

test("undoing a create deletes the created item", () => {
  const step: UndoStep = { changes: [{ before: undefined, after: marker("new", 60) }] };
  expect(undoEvents(step, anything, unchanged, 9_000)).toMatchObject([
    { uid: "new", type: "t-x-d-d" },
  ]);
});

test("undoing a delete sends the deleted item back", () => {
  const before = itemOf(marker("gone", 60));
  const deleted = { ...marker("gone", 0), type: "t-x-d-d", detail: "<__forcedelete/>" };
  const step: UndoStep = { changes: [{ before, after: deleted }] };
  expect(undoEvents(step, anything, unchanged, 9_000)).toMatchObject([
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
  const events = undoEvents(step, (item) => item.uid === "mine", unchanged);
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

test("undo leaves alone items someone changed or deleted after the step", () => {
  const step: UndoStep = {
    changes: [
      { before: itemOf(marker("edited", 60)), after: marker("edited", 61) },
      { before: undefined, after: marker("created", 60) },
      { before: itemOf(marker("kept", 60)), after: marker("kept", 61) },
    ],
  };
  const latest = (uid: string) => (uid === "kept" ? 1_000 : 5_000);
  expect(undoEvents(step, anything, latest, 9_000).map((e) => e.uid)).toEqual(["kept"]);
});

test("an undo supersedes the step even when this clock is behind it", () => {
  const step: UndoStep = {
    changes: [{ before: itemOf(marker("v1", 60)), after: marker("v1", 61) }],
  };
  expect(undoEvents(step, anything, unchanged, 500)[0]?.time).toBe(2_000);
});

test("undoing two edits of one item in turn undoes both", () => {
  const original = itemOf(marker("v", 60));
  const first = { ...marker("v", 61), time: 2_000 };
  const second = { ...marker("v", 62), time: 3_000 };
  const a: UndoStep = { changes: [{ before: original, after: first }] };
  const b: UndoStep = { changes: [{ before: itemOf(first), after: second }] };
  const undoB = undoEvents(b, anything, () => 3_000, 9_000);
  const [rebasedA] = afterUndo([a], b, undoB);
  const latest = undoB[0]?.time;
  expect(undoEvents(rebasedA as UndoStep, anything, () => latest, 10_000)).toMatchObject([
    { uid: "v", lat: 60 },
  ]);
});
