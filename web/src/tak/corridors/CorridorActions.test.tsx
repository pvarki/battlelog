// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { noteServerDate } from "../../server-clock.ts";
import { theme } from "../../theme.ts";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import type { Mission } from "../missions/missions.ts";
import { takBaseUrl } from "../rest.ts";
import {
  CorridorActions,
  type CorridorWrites,
  endCorridor,
  readdCorridors,
} from "./CorridorActions.tsx";
import { type CorridorFields, newCorridorEvent } from "./events.ts";
import { corridorAttr } from "./test-corridor.ts";
import type { Unit } from "./units.ts";

const mocks = vi.hoisted(() => ({
  addItem: vi.fn<(feed: string, uid: string, clientUid: string) => Promise<void>>(),
}));
vi.mock("../missions/writes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../missions/writes.ts")>()),
  addItem: mocks.addItem,
}));

const NOW = Date.parse("2026-12-17T12:07:42.500Z");
const nowS = Math.floor(NOW / 1000);
const sender = { uid: "BattleLog-me", callsign: "me-BL" };
const corridorItem = (fields: Partial<CorridorFields> = {}): TakItem => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k-j1", t0: nowS - 600, t1: nowS + 6000, ...fields },
      [
        [22, 60],
        [23, 60],
        [23, 61],
      ],
      sender,
      "1K / 1J",
      NOW - 60_000,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const feed = (name: string, itemUids: string[]): Mission => ({
  name,
  createTime: 0,
  keywords: [],
  passwordProtected: false,
  inviteOnly: false,
  itemUids,
  files: [],
  changedAt: 0,
  version: "",
  mapLayers: [],
});

let root: Root;
const handlers = { onEdit: vi.fn(), onReopen: vi.fn(), onEnd: vi.fn(), onEditArea: vi.fn() };
const render = (item: TakItem, readOnlyReason?: string) =>
  act(async () =>
    root.render(
      <MantineProvider env="test" theme={theme}>
        <Notifications />
        <CorridorActions
          item={item}
          readOnlyReason={readOnlyReason}
          editAreaLoading={false}
          {...handlers}
        />
      </MantineProvider>,
    ),
  );
const text = () => document.body.textContent ?? "";
const button = (label: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
};
const press = (el: HTMLElement) => act(async () => el.click());
// The units the page loaded, and what this browser kept of this TAK's.
const LOADED: Unit[] = [
  { id: "k", path: "1K" },
  { id: "k-j1", path: "1R/1J", parent: "k" },
];
const keep = (units: Unit[], tak = takBaseUrl()) =>
  localStorage.setItem(
    "battlelog.tak.units",
    JSON.stringify({ tak, setupId: "ab12cd34", version: "14", at: NOW, areasOn: true, units }),
  );
/** BattleLog's server clock reads this much ahead of this computer's, as its latest answer said. */
const serverAhead = (ms: number) =>
  noteServerDate({ headers: new Headers({ Date: new Date(NOW + ms).toUTCString() }) }, NOW);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  vi.setSystemTime(NOW);
  serverAhead(0);
  mocks.addItem.mockReset().mockResolvedValue();
  for (const fn of Object.values(handlers)) fn.mockReset();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    notifications.clean();
    root.unmount();
  });
  document.body.innerHTML = "";
  localStorage.clear();
  serverAhead(0);
  vi.useRealTimers();
});

test("End now asks once, saying what ending means, then ends", async () => {
  await render(corridorItem());
  expect(() => button("Reopen")).toThrow();
  await press(button("End now"));
  expect(handlers.onEnd).not.toHaveBeenCalled();
  expect(text()).toContain("End K1 now?");
  expect(text()).toContain("Drones in it keep flying, but no new flights can be planned in it.");
  const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
    (b) => b.textContent === "End now",
  );
  if (!confirm) throw new Error("no confirm button");
  await press(confirm);
  expect(handlers.onEnd).toHaveBeenCalledOnce();
});

test("an ended corridor offers Reopen instead of End now", async () => {
  await render(corridorItem({ t0: nowS - 9000, t1: nowS - 60 }));
  expect(() => button("End now")).toThrow();
  await press(button("Reopen"));
  expect(handlers.onReopen).toHaveBeenCalledOnce();
});

test("every action is off while the corridor can't be changed", async () => {
  await render(corridorItem(), "Not connected to TAK");
  for (const label of ["Edit", "Edit area", "End now"]) expect(button(label).disabled).toBe(true);
});

test("ending raises mod, keeps the corridor and adds the change to every feed holding it", async () => {
  const item = corridorItem();
  const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
  await endCorridor(item, {
    sender,
    clientUid: sender.uid,
    missions: [feed("UAV", [item.uid]), feed("Other", [item.uid]), feed("None", [])],
    planActive: false,
    units: LOADED,
    submitAll,
  });
  const event = submitAll.mock.calls[0]?.[0][0] as CotEvent;
  expect(event.uid).toBe(item.uid);
  expect(Number(corridorAttr(event, "t1"))).toBe(nowS - 1);
  expect(Number(corridorAttr(event, "mod"))).toBeGreaterThan(item.corridor?.mod ?? 0);
  expect(event.detail).toContain("1R/1J");
  expect(mocks.addItem.mock.calls).toEqual([
    ["UAV", item.uid, sender.uid],
    ["Other", item.uid, sender.uid],
  ]);
});

test("ending in a plan stages it and leaves the feeds to publishing", async () => {
  const item = corridorItem();
  const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
  await endCorridor(item, {
    sender,
    clientUid: sender.uid,
    missions: [feed("UAV", [item.uid])],
    planActive: true,
    submitAll,
  });
  expect(submitAll).toHaveBeenCalledOnce();
  expect(mocks.addItem).not.toHaveBeenCalled();
});

describe("ending names the unit without asking TAK", () => {
  const remarks = async (units?: Unit[]) => {
    const item = corridorItem();
    const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
    await endCorridor(item, {
      sender,
      clientUid: sender.uid,
      missions: [],
      planActive: false,
      units,
      submitAll,
    });
    return (submitAll.mock.calls[0]?.[0][0] as CotEvent).detail;
  };

  test("by the list the page loaded, over the one this browser kept", async () => {
    keep([{ id: "k-j1", path: "KEPT" }]);
    expect(await remarks(LOADED)).toContain("corridor for 1R/1J");
  });

  test("by the list this browser kept of this TAK when the page has none", async () => {
    keep([{ id: "k-j1", path: "KEPT" }]);
    expect(await remarks()).toContain("corridor for KEPT");
  });

  test("by the built-in company when nothing is kept, or the kept list is another TAK's", async () => {
    expect(await remarks()).toContain("corridor for 1J");
    keep([{ id: "k-j1", path: "OTHER" }], "https://tak.elsewhere.test:8443");
    expect(await remarks()).toContain("corridor for 1J");
  });

  test("an id no list has is 'Unit not known', never the id", async () => {
    const detail = await remarks([{ id: "k", path: "1K" }]);
    expect(detail).toContain("corridor for Unit not known");
    expect(detail).not.toContain("corridor for k-j1");
  });
});

test("corridors a move or undo changed go back into their feeds, once TAK confirms them", async () => {
  const moved = corridorItem();
  const unconfirmed = { ...corridorItem(), uid: "uavops.cor.ffffffffffffffffffffffffffffffff" };
  const marker = { ...moved.event, uid: "marker", type: "a-f-G" };
  const writes = {
    sender,
    clientUid: sender.uid,
    missions: [feed("UAV", [moved.uid, unconfirmed.uid, "marker"]), feed("Other", [moved.uid])],
    planActive: false,
    submitAll: vi.fn<CorridorWrites["submitAll"]>(),
  };
  await readdCorridors(
    [moved.event, { ...unconfirmed.event, uid: unconfirmed.uid }, marker],
    [true, false, true],
    writes,
  );
  expect(mocks.addItem.mock.calls).toEqual([
    ["UAV", moved.uid, sender.uid],
    ["Other", moved.uid, sender.uid],
  ]);
  mocks.addItem.mockClear();
  await readdCorridors([moved.event], [true], { ...writes, planActive: true });
  expect(mocks.addItem).not.toHaveBeenCalled();
});

test("nothing is ended while this computer's clock is more than five minutes off the server's", async () => {
  const item = corridorItem();
  const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
  await render(item);
  serverAhead(-9 * 60_000);
  await act(async () => {
    await endCorridor(item, {
      sender,
      clientUid: sender.uid,
      missions: [feed("UAV", [item.uid])],
      planActive: false,
      submitAll,
    });
  });
  expect(submitAll).not.toHaveBeenCalled();
  expect(mocks.addItem).not.toHaveBeenCalled();
  expect(text()).toContain("This computer's clock is 9 min ahead of BattleLog's server");
});

test("a plan takes the change whatever the clock says: nothing reaches phones yet", async () => {
  const item = corridorItem();
  const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
  serverAhead(-9 * 60_000);
  await endCorridor(item, {
    sender,
    clientUid: sender.uid,
    missions: [],
    planActive: true,
    submitAll,
  });
  expect(submitAll).toHaveBeenCalledOnce();
});
