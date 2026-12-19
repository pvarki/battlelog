// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { noteServerDate } from "../server-clock.ts";
import { corridorDetail, corridorUid, stopClock } from "./corridors/test-corridor.ts";
import { toChange } from "./cot.ts";
import { addToPlan, bindPlanAccount, createPlan, type Plan } from "./plans/plans.ts";
import type { CotEvent } from "./protocol/cot-event.ts";
import { addressedEvent, sendItem, sendItemWithFiles, sendPlan } from "./send.ts";

const mocks = vi.hoisted(() => ({
  sendCot: vi.fn<(event: CotEvent, options?: { local?: boolean }) => boolean>(() => true),
}));
vi.mock("./identity.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./identity.ts")>()),
  verifiedCallsign: async () => "Eetu",
}));
vi.mock("./session.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./session.ts")>()),
  sendCot: mocks.sendCot,
}));

stopClock();

const change = toChange({
  uid: "hostile-1",
  type: "a-h-G",
  how: "h-g-i-g-o",
  time: 1_000,
  start: 1_000,
  stale: 2_000,
  lat: 60.4,
  lon: 22.2,
  hae: 0,
  ce: 0,
  le: 0,
  detail:
    '<contact callsign="Vihollinen 1"/><marti><dest callsign="Old"/></marti><plugin_extension x="1"><nested a="b"/></plugin_extension>',
});
if (change?.kind !== "upsert") throw new Error("expected upsert");
const item = change.item;

test("a sent item reaches only the chosen callsigns, re-issued now with its detail intact", () => {
  const sent = addressedEvent(item, ["Eetu", "Kilo & 15"], 5_000);
  expect(sent).toMatchObject({ uid: "hostile-1", type: "a-h-G", time: 5_000, start: 5_000 });
  expect(sent.stale).toBeGreaterThan(5_000);
  expect(sent.detail).toContain(
    '<marti><dest callsign="Eetu"/><dest callsign="Kilo &amp; 15"/></marti>',
  );
  expect(sent.detail).not.toContain("Old");
  expect(sent.detail).toContain('<contact callsign="Vihollinen 1"/>');
  expect(sent.detail).toContain('<plugin_extension x="1"><nested a="b"/></plugin_extension>');
});

// What phones order an area's changes by is this computer's clock, which every way of sending checks.
const areaEvent = (): CotEvent => ({
  uid: corridorUid(3),
  type: "u-d-f",
  how: "h-g-i-g-o",
  time: Date.now(),
  start: Date.now(),
  stale: Date.now() + 86_400_000,
  lat: 60,
  lon: 22,
  hae: 0,
  ce: 0,
  le: 0,
  detail: corridorDetail(),
});
const serverSays = (offsetMs: number) =>
  noteServerDate({ headers: new Headers({ Date: new Date(Date.now() + offsetMs).toUTCString() }) });
const areaItem = () => {
  const area = toChange(areaEvent());
  if (area?.kind !== "upsert" || !area.item.corridor) throw new Error("expected an area");
  return area.item;
};
// A plan of this account, as only those are sent.
const planOf = (...events: CotEvent[]): Plan => {
  bindPlanAccount("Eetu");
  return { ...createPlan("Alpha"), entries: events.map((event) => ({ event })) };
};

beforeEach(() => {
  mocks.sendCot.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test("an area isn't sent to people while this computer's clock is unchecked or off", () => {
  const send = () => sendItem(areaItem(), ["Eetu"]);
  expect(send).toThrow(/server hasn't given its time yet/);
  serverSays(30 * 60_000);
  expect(send).toThrow(/clock is 30 min behind BattleLog's server/);
  expect(mocks.sendCot).not.toHaveBeenCalled();
  serverSays(4 * 60_000);
  send();
  expect(mocks.sendCot).toHaveBeenCalledOnce();
  expect(mocks.sendCot.mock.calls[0]?.[1]).toEqual({ local: false });
});

test("an item that is no area is sent to people whatever the clock says", () => {
  serverSays(30 * 60_000);
  sendItem(item, ["Eetu"]);
  expect(mocks.sendCot).toHaveBeenCalledOnce();
});

test("a plan holding an area isn't sent while this computer's clock is off", async () => {
  const upload = vi.fn(async () => new Response("", { status: 200 }));
  vi.stubGlobal("fetch", upload);
  const sender = { uid: "BattleLog-Eetu", callsign: "Eetu-BL" };
  const plan = planOf(areaEvent());
  serverSays(-30 * 60_000);
  await expect(sendPlan(plan, sender, ["Kilo"])).rejects.toThrow(
    /clock is 30 min ahead of BattleLog's server/,
  );
  expect(upload).not.toHaveBeenCalled();
  expect(mocks.sendCot).not.toHaveBeenCalled();
  serverSays(0);
  await sendPlan(plan, sender, ["Kilo"]);
  expect(upload).toHaveBeenCalledOnce();
  expect(mocks.sendCot).toHaveBeenCalledOnce();
});

test("a plan without an area is sent whatever the clock says", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 200 })),
  );
  serverSays(-30 * 60_000);
  await sendPlan(planOf(item.event), { uid: "BattleLog-Eetu", callsign: "Eetu-BL" }, ["Kilo"]);
  expect(mocks.sendCot).toHaveBeenCalledOnce();
});

test("an area with photos isn't packaged for people while the clock is off", async () => {
  const upload = vi.fn(async () => new Response("", { status: 200 }));
  vi.stubGlobal("fetch", upload);
  serverSays(-30 * 60_000);
  const photo = new File([new Uint8Array([1])], "p.jpg");
  await expect(
    sendItemWithFiles(areaItem(), [photo], { uid: "BattleLog-Eetu", callsign: "Eetu-BL" }, [
      "Kilo",
    ]),
  ).rejects.toThrow(/clock is 30 min ahead/);
  expect(upload).not.toHaveBeenCalled();
  expect(mocks.sendCot).not.toHaveBeenCalled();
});

test("a replacement drafted with its end unsent can't go to people on its own", async () => {
  const plan = planOf();
  const replacement: CotEvent = { ...areaEvent(), uid: corridorUid(4) };
  const nowS = Math.floor(Date.now() / 1000);
  const end: CotEvent = { ...areaEvent(), detail: corridorDetail(nowS - 50, nowS - 1) };
  addToPlan(plan, { event: replacement, replaces: end.uid });
  addToPlan(plan, { event: end, basedOn: Date.now() - 60_000 });
  const change = toChange(replacement);
  if (change?.kind !== "upsert") throw new Error("expected an area");
  mocks.sendCot.mockClear();
  expect(() => sendItem(change.item, ["Eetu"])).toThrow(/end too/);
  await expect(
    sendItemWithFiles(change.item, [], { uid: "BattleLog-Eetu", callsign: "Eetu-BL" }, ["Eetu"]),
  ).rejects.toThrow(/end too/);
  expect(mocks.sendCot).not.toHaveBeenCalled();
});
