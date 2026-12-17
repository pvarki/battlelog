// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import { describeStep, UNDO_DEPTH, undoEvents, type UndoStep, withStep } from "./undo.ts";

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

const nowS = Math.floor(Date.now() / 1000);
const corridorDetail = `<link point="60,22"/><link point="60,23"/><link point="61,23"/><link point="60,22"/><__uavops v="2" k="cor" on="k-j1" t0="${nowS - 100}" t1="${nowS + 3600}" by="HQ-1" mod="${nowS - 50}" typ="road"/>`;
const corridorUid = "uavops.cor.0123456789abcdef0123456789abcdef";
const corridorAttr = (event: CotEvent, name: string) =>
  new DOMParser()
    .parseFromString(`<d>${event.detail}</d>`, "application/xml")
    .getElementsByTagName("__uavops")[0]
    ?.getAttribute(name);

test("undoing a corridor edit raises mod so phones take it, keeping its validity", () => {
  const event: CotEvent = {
    ...marker(corridorUid, 60),
    type: "u-d-f",
    time: Date.now(),
    detail: corridorDetail,
  };
  const before = itemOf(event);
  const step: UndoStep = { changes: [{ before, after: event }] };
  const [out] = undoEvents(step, anything, Date.now() + 5_000);
  expect(Number(corridorAttr(out as CotEvent, "mod"))).toBeGreaterThan(nowS - 50);
  for (const name of ["on", "t0", "t1"]) {
    expect(corridorAttr(out as CotEvent, name)).toBe(corridorAttr(event, name));
  }
});
