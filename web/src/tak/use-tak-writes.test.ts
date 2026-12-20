// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { corridorDetail, corridorUid, hold, nowS } from "./corridors/test-corridor.ts";
import { type CotEvent, type TakItem, toChange } from "./cot.ts";
import type { Plan, PlanEntry } from "./plans/plans.ts";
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
  currentSender: () => ({ uid: "BattleOps-me", callsign: "me-BO" }),
}));
vi.mock("./plans/plans.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./plans/plans.ts")>()),
  editPlan: mocks.editPlan,
  ensureLocalPlan: () => drafts,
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
const drafts: Plan = { id: "local", name: "My drafts", updated: 0, entries: [] };

type Writes = ReturnType<typeof useTakWrites>;
let root: Root;
let writes: Writes;

const mount = (props: { activePlan?: Plan; blockedReason?: string } = {}) => {
  const Probe = () => {
    writes = useTakWrites({
      activePlan: props.activePlan,
      plans: { plans: [plan, drafts], activeId: props.activePlan?.id, status: "loaded" },
      missionItem: (uid) => held[uid],
      blockedReason: props.blockedReason,
      callsign: "me",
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
const staged = (call = 0) => {
  const [target, edit] = mocks.editPlan.mock.calls[call] as [
    Plan,
    { add?: { event: CotEvent }[]; remove?: string[] },
  ];
  return {
    plan: target.id,
    add: (edit.add ?? []).map((e) => e.event.uid),
    remove: edit.remove ?? [],
  };
};

beforeEach(() => {
  mocks.publish.mockReset().mockResolvedValue(true);
  mocks.editPlan.mockReset();
  mocks.notify.mockReset();
  root = createRoot(document.createElement("div"));
});
// Writes are staged only: nothing reaches TAK until the plan is sent or broadcast.
afterEach(() => {
  act(() => root.unmount());
  expect(mocks.publish).not.toHaveBeenCalled();
});

test("without a plan every change is staged in My drafts and answered true", async () => {
  mount();
  expect(await submit([marker("a", 1), marker("b", 1)])).toEqual([true, true]);
  expect(staged()).toEqual({ plan: "local", add: ["a", "b"], remove: [] });
});

test("the active plan takes the changes instead", async () => {
  mount({ activePlan: plan });
  expect(await submit([marker("a", 1)])).toEqual([true]);
  expect(staged().plan).toBe("p");
});

test("nothing is staged and every answer is false while blocked; no events gives []", async () => {
  mount({ blockedReason: "read only" });
  expect(await submit([marker("a", 1), marker("b", 1)])).toEqual([false, false]);
  expect(mocks.editPlan).not.toHaveBeenCalled();
  expect(writes.latestStep).toBeUndefined();
  mount();
  expect(await submit([])).toEqual([]);
});

test("undo: false records no step", async () => {
  mount();
  await submit([marker("c", 61)], { undo: false });
  expect(mocks.editPlan).toHaveBeenCalledOnce();
  expect(writes.latestStep).toBeUndefined();
});

test("after a version change, undo no longer brings the old version back", async () => {
  mount();
  await submit([marker("c", 61)]); // an ordinary edit, undoable
  await submit([marker("c", 62)], { undo: false }); // the version change
  act(() => writes.forget("c"));
  expect(writes.latestStep).toBeUndefined();
});

test("forget removes only that item's steps, the rest of a shared step stays undoable", async () => {
  mount();
  await submit([marker("c", 61), marker("other", 61)]);
  act(() => writes.forget("c"));
  mocks.editPlan.mockClear();
  await undo();
  expect(staged()).toEqual({ plan: "local", add: [], remove: ["other"] });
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
  mocks.editPlan.mockClear();
  await undo();
  expect(staged()).toEqual({ plan: "local", add: [], remove: ["other"] });
  expect(mocks.notify).toHaveBeenCalledWith(
    expect.objectContaining({
      message: "K1 was changed on TAK by Phone-2 since, so Undo left it as it is.",
    }),
  );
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

test("a replacement is staged with the corridor it replaces, and later edits keep the link", async () => {
  const fresh: CotEvent = {
    ...marker(corridorUid(5), 60),
    type: "u-d-f",
    time: Date.now(),
    detail: corridorDetail(),
  };
  mount();
  await act(async () => {
    await writes.submitAll([fresh], { replaces: corridorUid(1) });
  });
  const [, first] = mocks.editPlan.mock.calls[0] as [Plan, { add: PlanEntry[] }];
  expect(first.add[0]?.replaces).toBe(corridorUid(1));
  mocks.editPlan.mockClear();
  mount({ activePlan: { ...plan, entries: [{ event: fresh, replaces: corridorUid(1) }] } });
  await submit([{ ...fresh, time: fresh.time + 1 }]);
  const [, edit] = mocks.editPlan.mock.calls[0] as [Plan, { add: PlanEntry[] }];
  expect(edit.add[0]?.replaces).toBe(corridorUid(1));
});
