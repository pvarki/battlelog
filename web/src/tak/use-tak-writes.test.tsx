// @vitest-environment happy-dom
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CotEvent, TakItem } from "./cot.ts";
import { newMarkerEvent } from "./drawing/new-items.ts";
import { memoryIndexedDb } from "./plans/memory-indexeddb.test-support.ts";

const account = vi.hoisted(() => ({ cn: "Fixture" }));
const publish = vi.hoisted(() => vi.fn<(event: CotEvent) => Promise<boolean>>(async () => true));
const sendCot = vi.hoisted(() => vi.fn(() => true));
vi.mock("./identity.ts", async (original) => ({
  ...(await original<typeof import("./identity.ts")>()),
  verifiedCallsign: async () => account.cn,
}));
vi.mock("./commands.ts", async (original) => ({
  ...(await original<typeof import("./commands.ts")>()),
  publish,
}));
vi.mock("./session.ts", async (original) => ({
  ...(await original<typeof import("./session.ts")>()),
  sendCot,
}));

let disk: ReturnType<typeof memoryIndexedDb>;
const egress = vi.fn();
let run = 0;

beforeEach(() => {
  vi.resetModules();
  publish.mockClear();
  sendCot.mockClear();
  egress.mockClear();
  // Each test its own account: an earlier test's late writes reach later ones over BroadcastChannel.
  account.cn = `Fixture-${++run}`;
  disk = memoryIndexedDb();
  vi.stubGlobal("indexedDB", disk.factory);
  vi.stubGlobal("fetch", egress);
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(publish).not.toHaveBeenCalled();
  expect(sendCot).not.toHaveBeenCalled();
  expect(egress).not.toHaveBeenCalled();
});

/** Until the stored copy holds `uid`: a reload reads only what reached disk. */
const stored = (uid: string) =>
  vi.waitFor(() => expect(JSON.stringify([...disk.rows.values()])).toContain(uid));

/** A fresh page signed in as `cn`, its stored plans read. */
const page = async (who?: string, { load = true } = {}) => {
  const cn = who ? `${who}-${run}` : account.cn;
  const plans = await import("./plans/plans.ts");
  const { useTakWrites } = await import("./use-tak-writes.ts");
  plans.bindPlanAccount(cn);
  const state = () => {
    let result!: ReturnType<typeof plans.usePlans>;
    function Probe() {
      result = plans.usePlans();
      return null;
    }
    renderToStaticMarkup(<Probe />);
    return result;
  };
  if (load) await vi.waitFor(() => expect(state().status).toBe("loaded"));
  type Options = {
    blockedReason?: string;
    shared?: TakItem;
    plansState?: ReturnType<typeof state>;
  };
  let result!: ReturnType<typeof useTakWrites>;
  function Probe({ blockedReason, shared, plansState }: Options) {
    const live = plans.usePlans();
    const shown = plansState ?? live;
    result = useTakWrites({
      activePlan: shown.plans.find((p) => p.id === shown.activeId),
      plans: shown,
      missionItem: (uid) => (uid === shared?.uid ? shared : undefined),
      blockedReason,
      callsign: cn,
    });
    return null;
  }
  // Mounted once, so undo remembers this page's steps.
  const root = createRoot(document.createElement("div"));
  const writes = (options: Options = {}) => {
    flushSync(() => root.render(<Probe {...options} />));
    return result;
  };
  const local = () => state().plans.find((p) => p.id === plans.LOCAL_PLAN_ID);
  return { plans, state, writes, local };
};

const marker = (uid = "fixture", lat = 2): CotEvent => ({
  ...newMarkerEvent(
    { position: [1, lat], name: "Synthetic", remarks: "", kind: "spot", color: "#ffff00" },
    { uid: "creator", callsign: "Fixture" },
  ),
  uid,
});

const sharedItem = async (): Promise<TakItem> => {
  const { toChange } = await import("./cot.ts");
  const change = toChange({ ...marker("shared"), time: 100 });
  if (change?.kind !== "upsert") throw new Error("fixture");
  return change.item;
};

test("placing without any plan keeps a persistent draft in My drafts and sends nothing", async () => {
  const { writes, local } = await page();
  const w = writes();
  expect(w.writeReason).toBeUndefined();
  w.submit(marker());
  expect(local()?.entries.map((e) => e.event.uid)).toEqual(["fixture"]);
  await stored("fixture");

  vi.resetModules();
  const reloaded = await page();
  expect(reloaded.local()?.entries.map((e) => e.event.uid)).toEqual(["fixture"]);
});

test("edits wait until stored drafts are read, so an empty copy never replaces them", async () => {
  const first = await page();
  first.writes().submit(marker("stored"));
  await stored("stored");

  vi.resetModules();
  const reloaded = await page(undefined, { load: false });
  const loading = reloaded.writes({
    plansState: { plans: [], activeId: undefined, status: "loading" },
  });
  expect(loading.writeReason).toMatch(/opening/i);
  loading.submit(marker("early"));
  expect(() => reloaded.plans.ensureLocalPlan()).toThrow();
  await vi.waitFor(() => expect(reloaded.state().status).toBe("loaded"));
  expect(reloaded.local()?.entries.map((e) => e.event.uid)).toEqual(["stored"]);
});

test("a shared item is edited and undone locally, keeping its TAK version as the base", async () => {
  const shared = await sharedItem();
  const { writes, local } = await page();
  writes({ shared }).submit({ ...shared.event, lat: 9 });
  expect(local()?.entries).toMatchObject([{ event: { uid: "shared", lat: 9 }, basedOn: 100 }]);
  writes({ shared }).undo();
  expect(local()?.entries).toEqual([]);
});

test("a photo stays with the local draft, is never uploaded and survives undo", async () => {
  const shared = await sharedItem();
  const { writes, local } = await page();
  const photo = new File(["jpeg"], "bda.jpg", { type: "image/jpeg" });
  writes({ shared }).submit({ ...shared.event, lat: 9 });
  writes({ shared }).attachPhoto(shared, photo);
  expect(local()?.entries[0]?.photos).toEqual([photo]);
  writes({ shared }).undo();
  expect(local()?.entries).toMatchObject([{ event: { lat: shared.event.lat }, photos: [photo] }]);
});

test("a blocked edit preserves the last draft", async () => {
  const { writes, local } = await page();
  writes().submit(marker());
  writes({ blockedReason: "Replaying history" }).submit(marker("fixture", 3));
  writes({ blockedReason: "Replaying history" }).attachPhoto(
    (await sharedItem()) as TakItem,
    new File([""], "x.jpg"),
  );
  expect(local()?.entries.map((e) => e.event.lat)).toEqual([2]);
});

test("another account in the same browser never sees My drafts", async () => {
  const alice = await page("Alice");
  alice.writes().submit(marker("alice-secret"));
  await stored("alice-secret");

  vi.resetModules();
  const bob = await page("Bob");
  expect(bob.state().plans).toEqual([]);
  expect(JSON.stringify(bob.state())).not.toContain("alice-secret");
});

test("broadcasting a selection sends only those drafts and keeps the rest private", async () => {
  const { writes, local, plans } = await page();
  await writes().submitAll([marker("one"), marker("two")]);
  const plan = local();
  if (!plan) throw new Error("no drafts");
  await expect(plans.publishPlan(plan, new Set(["one"]))).resolves.toMatchObject({
    sent: 1,
    kept: 0,
  });
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish.mock.calls[0]?.[0]).toMatchObject({ uid: "one" });
  expect(local()?.entries.map((e) => e.event.uid)).toEqual(["two"]);
  publish.mockClear();
});

test("an unconfirmed explicit broadcast keeps the draft for recovery", async () => {
  const { writes, local, plans } = await page();
  writes().submit(marker());
  publish.mockResolvedValueOnce(false);
  const plan = local();
  if (!plan) throw new Error("no drafts");
  await expect(plans.publishPlan(plan)).resolves.toEqual({
    sent: 0,
    kept: 1,
    published: [],
    replaces: {},
  });
  expect(local()?.entries).toHaveLength(1);
  publish.mockClear();
});
