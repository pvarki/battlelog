// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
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
  overtaken,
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

describe("undoing the creation of a corridor ends it: nothing deletes a corridor", () => {
  const sender = { uid: "BattleOps-me", callsign: "me-BO" };
  const created = (uid: string, detail: string): CotEvent => ({
    ...marker(uid, 60),
    type: "u-d-f",
    time: Date.now(),
    detail,
  });

  test("an end event, by the plugin's rule, from this browser's sender", () => {
    const uid = corridorUid(11);
    const after = created(uid, corridorDetail(nowS() - 30));
    const step: UndoStep = { changes: [{ before: undefined, after }] };
    const events = undoEvents(step, anything, Date.now(), () => undefined, sender);
    expect(events).toHaveLength(1);
    const [end] = events as [CotEvent];
    expect(end).toMatchObject({ uid, type: "u-d-f" });
    expect(end.detail).not.toContain("__forcedelete");
    expect(Number(corridorAttr(end, "t1"))).toBe(nowS() - 1);
    expect(corridorAttr(end, "by")).toBe("me-BO");
    expect(Number(corridorAttr(end, "mod"))).toBeGreaterThan(nowS() - 30);
  });

  test("the copy phones hold now is what ends, not the first one written", () => {
    const uid = corridorUid(12);
    const after = created(uid, corridorDetail(nowS() - 30));
    const reissued = itemOf(created(uid, corridorDetail(nowS() - 10)));
    const step: UndoStep = { changes: [{ before: undefined, after }] };
    const [end] = undoEvents(step, anything, Date.now(), () => reissued, sender);
    expect(Number(corridorAttr(end as CotEvent, "mod"))).toBeGreaterThan(nowS() - 10);
  });

  test("one that has ended already is left as it is", () => {
    const uid = corridorUid(13);
    const after = created(uid, corridorDetail(nowS() - 30));
    const ended = itemOf(created(uid, corridorDetail(nowS() - 10, nowS() - 5)));
    const step: UndoStep = { changes: [{ before: undefined, after }] };
    expect(undoEvents(step, anything, Date.now(), () => ended, sender)).toEqual([]);
  });

  test("without a sender nothing is written, and nothing is deleted", () => {
    const after = created(corridorUid(14), corridorDetail(nowS() - 30));
    const step: UndoStep = { changes: [{ before: undefined, after }] };
    expect(undoEvents(step, anything, Date.now(), () => undefined, undefined)).toEqual([]);
  });

  test("a corridor the user may not change is left alone", () => {
    const after = created(corridorUid(15), corridorDetail(nowS() - 30));
    const step: UndoStep = { changes: [{ before: undefined, after }] };
    expect(
      undoEvents(
        step,
        () => false,
        Date.now(),
        () => undefined,
        sender,
      ),
    ).toEqual([]);
  });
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
  // What this session wrote, as TAK holds it, with a mod ahead of this clock.
  const after = { ...event, detail: corridorDetail(nowS() + 1000) };
  hold(after);
  const step: UndoStep = { changes: [{ before, after }] };
  const [out] = undoEvents(step, anything, Date.now() + 5_000);
  expect(Number(corridorAttr(out as CotEvent, "mod"))).toBe(nowS() + 1001);
  for (const name of ["on", "t0", "t1"]) {
    expect(corridorAttr(out as CotEvent, name)).toBe(corridorAttr(event, name));
  }
});

describe("a corridor someone else changed after this session's change", () => {
  const corridorEvent = (uid: string, detail: string): CotEvent => ({
    ...marker(uid, 60),
    type: "u-d-f",
    time: Date.now(),
    detail,
  });

  test("is left as it is: a phone ended it, and undo would open it again", () => {
    const uid = corridorUid(2);
    const before = itemOf(corridorEvent(uid, corridorDetail(nowS() - 60)));
    const after = corridorEvent(uid, corridorDetail(nowS() - 30, nowS() + 7200));
    // The phone's End now: later mod, validity over.
    const ended = corridorEvent(uid, corridorDetail(nowS() - 10, nowS() - 10));
    hold(ended);
    const step: UndoStep = { changes: [{ before, after }] };
    expect(undoEvents(step, anything)).toEqual([]);
    expect(overtaken(step).map((item) => item.uid)).toEqual([uid]);
  });

  test("a created corridor someone changed since is not deleted", () => {
    const uid = corridorUid(3);
    const after = corridorEvent(uid, corridorDetail(nowS() - 30));
    hold(corridorEvent(uid, corridorDetail(nowS() - 10, nowS() + 60)));
    const step: UndoStep = { changes: [{ before: undefined, after }] };
    expect(undoEvents(step, anything)).toEqual([]);
  });

  test("is undone when the later copy only re-issues the same corridor, as this session's own undo does", () => {
    const uid = corridorUid(4);
    const before = itemOf(corridorEvent(uid, corridorDetail(nowS() - 60, nowS() + 60)));
    const after = corridorEvent(uid, corridorDetail(nowS() - 30));
    hold(corridorEvent(uid, corridorDetail(nowS() - 5)));
    const step: UndoStep = { changes: [{ before, after }] };
    expect(undoEvents(step, anything)).toHaveLength(1);
    expect(overtaken(step)).toEqual([]);
  });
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
