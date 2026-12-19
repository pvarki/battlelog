// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  corridorAttr,
  corridorDetail,
  corridorUid,
  hold,
  nowS,
} from "./corridors/test-corridor.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import type { Plan } from "./plans/plans.ts";
import { useTakWrites } from "./use-tak-writes.ts";

const mocks = vi.hoisted(() => ({
  publish: vi.fn<(e: CotEvent) => Promise<boolean>>(),
  editPlan: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("@mantine/notifications", () => ({ notifications: { show: mocks.notify } }));
vi.mock("./commands.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./commands.ts")>()),
  publish: mocks.publish,
}));
vi.mock("./identity.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./identity.ts")>()),
  currentSender: () => ({ uid: "BattleLog-me", callsign: "me-BL" }),
}));
vi.mock("./plans/plans.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./plans/plans.ts")>()),
  editPlan: mocks.editPlan,
}));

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
const held: Record<string, TakItem> = {
  c: itemOf(marker("c", 60)),
  other: itemOf(marker("other", 60)),
};
const plan: Plan = { id: "p", name: "Plan", updated: 0, entries: [] };

type Writes = ReturnType<typeof useTakWrites>;
let root: Root;
let writes: Writes;

const afterUndo = vi.fn();
const mount = (props: { activePlan?: Plan; blockedReason?: string } = {}) => {
  const Probe = () => {
    writes = useTakWrites({
      activePlan: props.activePlan,
      plans: [],
      missionItem: (uid) => held[uid],
      blockedReason: props.blockedReason,
      callsign: "me",
      connection: "live",
      afterUndo,
    });
    return null;
  };
  act(() => root.render(createElement(Probe)));
};
const submit = async (events: CotEvent[], options?: { undo?: boolean }) => {
  let result: boolean[] = [];
  await act(async () => {
    result = await writes.submitAll(events, options);
  });
  return result;
};
const undo = () => act(() => writes.undo());

beforeEach(() => {
  mocks.publish.mockReset().mockResolvedValue(true);
  mocks.editPlan.mockReset();
  mocks.notify.mockReset();
  afterUndo.mockReset();
  root = createRoot(document.createElement("div"));
});
afterEach(() => act(() => root.unmount()));

test("each event gets its own answer from TAK, a rejection counting as not sent", async () => {
  mount();
  mocks.publish
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error("down"));
  const events = [marker("a", 1), marker("b", 1), marker("c", 1)];
  expect(await submit(events)).toEqual([true, false, false]);
  expect(mocks.publish.mock.calls.map(([e]) => e.uid)).toEqual(["a", "b", "c"]);
});

test("nothing is sent and every answer is false while blocked; no events gives []", async () => {
  mount({ blockedReason: "read only" });
  expect(await submit([marker("a", 1), marker("b", 1)])).toEqual([false, false]);
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(writes.latestStep).toBeUndefined();
  mount();
  expect(await submit([])).toEqual([]);
  expect(mocks.publish).not.toHaveBeenCalled();
});

test("a plan takes the events and answers true for each", async () => {
  mount({ activePlan: plan });
  expect(await submit([marker("a", 1), marker("b", 1)])).toEqual([true, true]);
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(mocks.editPlan).toHaveBeenCalledOnce();
  expect(
    mocks.editPlan.mock.calls[0]?.[1].add.map((e: { event: CotEvent }) => e.event.uid),
  ).toEqual(["a", "b"]);
});

test("the undo step exists before TAK has answered", async () => {
  mount();
  let confirm: (ok: boolean) => void = () => {};
  mocks.publish.mockReturnValueOnce(new Promise<boolean>((r) => (confirm = r)));
  let pending: Promise<boolean[]> = Promise.resolve([]);
  act(() => {
    pending = writes.submitAll([marker("c", 61)]);
  });
  expect(writes.latestStep?.changes.map((c) => c.after.uid)).toEqual(["c"]);
  await act(async () => {
    confirm(true);
    await pending;
  });
});

test("undo: false records no step", async () => {
  mount();
  await submit([marker("c", 61)], { undo: false });
  expect(mocks.publish).toHaveBeenCalledOnce();
  expect(writes.latestStep).toBeUndefined();
});

test("after a version change, undo no longer brings the old version back", async () => {
  mount();
  await submit([marker("c", 61)]); // an ordinary edit, undoable
  await submit([marker("c", 62)], { undo: false }); // the version change
  act(() => writes.forget("c"));
  expect(writes.latestStep).toBeUndefined();
  mocks.publish.mockClear();
  await undo();
  expect(mocks.publish).not.toHaveBeenCalled();
});

test("without forget the earlier edit would still be undoable", async () => {
  mount();
  await submit([marker("c", 61)]);
  await submit([marker("c", 62)], { undo: false });
  mocks.publish.mockClear();
  await undo();
  expect(mocks.publish.mock.calls.map(([e]) => e.lat)).toEqual([60]);
});

test("forget removes only that item's steps, the rest of a shared step stays undoable", async () => {
  mount();
  await submit([marker("c", 61), marker("other", 61)]);
  act(() => writes.forget("c"));
  mocks.publish.mockClear();
  await undo();
  expect(mocks.publish.mock.calls.map(([e]) => e.uid)).toEqual(["other"]);
});

test("undo leaves a corridor someone else changed since, and says who", async () => {
  const uid = corridorUid(7);
  const corridor = (detail: string): CotEvent => ({
    ...marker(uid, 60),
    type: "u-d-f",
    time: Date.now(),
    detail,
  });
  held[uid] = itemOf(corridor(corridorDetail(nowS() - 60)));
  mount();
  await submit([corridor(corridorDetail(nowS() - 30, nowS() + 7200)), marker("other", 61)]);
  // A phone ends it: a later copy, its validity over.
  held[uid] = itemOf(
    corridor(corridorDetail(nowS() - 10, nowS() - 10).replace('by="HQ-1"', 'by="Phone-2"')),
  );
  mocks.publish.mockClear();
  await undo();
  expect(mocks.publish.mock.calls.map(([e]) => e.uid)).toEqual(["other"]);
  expect(mocks.notify).toHaveBeenCalledWith(
    expect.objectContaining({
      message: "K1 was changed on TAK by Phone-2 since, so Undo left it as it is.",
    }),
  );
});

test("undo hands on what it sent and TAK's answers, so feeds can be told", async () => {
  mount();
  await submit([marker("c", 61), marker("other", 61)]);
  mocks.publish.mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await act(async () => {
    writes.undo();
  });
  await vi.waitFor(() => expect(afterUndo).toHaveBeenCalledOnce());
  const [events, answers] = afterUndo.mock.calls[0] as [CotEvent[], boolean[]];
  expect(events.map((e) => e.uid)).toEqual(["c", "other"]);
  expect(answers).toEqual([true, false]);
});

test("undoing a corridor's creation ends it, and sends no delete", async () => {
  const uid = corridorUid(21);
  mount();
  await submit([{ ...marker(uid, 60), type: "u-d-f", time: Date.now(), detail: corridorDetail() }]);
  mocks.publish.mockClear();
  await undo();
  const [end] = mocks.publish.mock.calls.map(([e]) => e);
  expect(mocks.publish).toHaveBeenCalledOnce();
  expect(end).toMatchObject({ uid, type: "u-d-f" });
  expect(end?.detail).not.toContain("__forcedelete");
  expect(Number(corridorAttr(end as CotEvent, "t1"))).toBeLessThan(nowS());
});

test("the step's earlier version of a corridor is the later copy, live or in a feed", async () => {
  const uid = corridorUid(22);
  const corridor = (mod: number): CotEvent => ({
    ...marker(uid, 60),
    type: "u-d-f",
    time: Date.now(),
    detail: corridorDetail(mod),
  });
  // A phone's change reached this browser only through a feed: the live copy is older.
  hold(corridor(nowS() - 60));
  held[uid] = itemOf(corridor(nowS() - 30));
  mount();
  await submit([corridor(nowS() - 10)]);
  expect(writes.latestStep?.changes[0]?.before?.corridor?.mod).toBe(nowS() - 30);
});
