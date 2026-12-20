// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { noteServerDate } from "../../server-clock.ts";
import { theme } from "../../theme.ts";
import { reissueCorridor } from "../corridor-stamp.ts";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import type { Mission } from "../missions/missions.ts";
import type { Subscription } from "../missions/writes.ts";
import { takBaseUrl } from "../rest.ts";
import {
  CorridorActions,
  type CorridorWrites,
  endCorridor,
  readdCorridors,
  readdPublished,
} from "./CorridorActions.tsx";
import { type CorridorFields, newCorridorEvent } from "./events.ts";
import { SEND_WAIT_MS } from "./send.ts";
import { corridorAttr } from "./test-corridor.ts";
import type { Unit } from "./units.ts";

const mocks = vi.hoisted(() => ({
  addItem: vi.fn<(feed: string, uid: string, clientUid: string) => Promise<void>>(),
  subscriptions: new Map<string, Subscription | null>(),
  /** Feeds TAK never answers about. */
  silent: new Set<string>(),
}));
vi.mock("../missions/writes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../missions/writes.ts")>()),
  addItem: mocks.addItem,
  loadSubscription: (feed: string) =>
    mocks.silent.has(feed)
      ? new Promise(() => {})
      : Promise.resolve(mocks.subscriptions.get(feed) ?? null),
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
  mocks.subscriptions = new Map([
    ["UAV", { token: "t", role: "MISSION_SUBSCRIBER" }],
    ["Other", { token: "t", role: "MISSION_SUBSCRIBER" }],
    ["Read", { token: "t", role: "MISSION_READONLY_SUBSCRIBER" }],
    ["Away", null],
  ]);
  mocks.silent.clear();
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
    return (submitAll.mock.calls[0]?.[0]?.[0] as CotEvent | undefined)?.detail ?? "";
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

test("a published plan's corridors go into their feeds, all confirmed, whatever plan is active", async () => {
  const moved = corridorItem();
  const marker = { ...moved.event, uid: "marker", type: "a-f-G" };
  const writes = {
    clientUid: sender.uid,
    missions: [feed("UAV", [moved.uid, "marker"]), feed("Other", [moved.uid])],
    // The plan that was just published is still the active one on the page.
    planActive: true,
  };
  await readdPublished([moved.event, marker], writes);
  expect(mocks.addItem.mock.calls).toEqual([
    ["UAV", moved.uid, sender.uid],
    ["Other", moved.uid, sender.uid],
  ]);
  mocks.addItem.mockClear();
  // The feed it was published into has it already.
  await readdPublished([moved.event], writes, "UAV");
  expect(mocks.addItem.mock.calls).toEqual([["Other", moved.uid, sender.uid]]);
});

test("a broadcast replacement goes into the feeds of the corridor it replaced", async () => {
  const old = corridorItem({ t1: nowS - 1 });
  const fresh = corridorItem();
  const writes = { clientUid: sender.uid, missions: [feed("UAV", [old.uid])], planActive: true };
  const show = vi.spyOn(notifications, "show");
  await readdPublished([old.event, fresh.event], writes, undefined, {
    replaces: { [fresh.uid]: old.uid },
  });
  expect(mocks.addItem.mock.calls).toEqual([
    ["UAV", old.uid, sender.uid],
    ["UAV", fresh.uid, sender.uid],
  ]);
  expect(show).not.toHaveBeenCalled();
  show.mockRestore();
});

test("a broadcast corridor that may replace one in a feed, but can't say which, says it reached none", async () => {
  const old = corridorItem({ t1: nowS - 1 });
  const fresh = corridorItem();
  const writes = { clientUid: sender.uid, missions: [feed("UAV", [old.uid])], planActive: true };
  const show = vi.spyOn(notifications, "show");
  await readdPublished([old.event, fresh.event], writes);
  expect(mocks.addItem.mock.calls).toEqual([["UAV", old.uid, sender.uid]]);
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringMatching(/K1 was broadcast but is in no feed.*UAV/),
    }),
  );
  show.mockRestore();
});

test("a replacement joins a feed only after the old one's end, and not one the end missed", async () => {
  const old = corridorItem({ t1: nowS - 1 });
  const fresh = corridorItem();
  const order: string[] = [];
  mocks.addItem.mockImplementation(async (feedName: string, uid: string) => {
    order.push(`${feedName}:${uid}`);
    if (feedName === "Other" && uid === old.uid) throw new Error("refused");
  });
  const writes = {
    clientUid: sender.uid,
    missions: [feed("UAV", [old.uid]), feed("Other", [old.uid])],
    planActive: true,
  };
  await readdPublished([fresh.event, old.event], writes, undefined, {
    replaces: { [fresh.uid]: old.uid },
  });
  expect(order.indexOf(`UAV:${old.uid}`)).toBeLessThan(order.indexOf(`UAV:${fresh.uid}`));
  expect(order).not.toContain(`Other:${fresh.uid}`);
});

test("a broadcast while the feeds aren't loaded says its corridors reached none", async () => {
  const show = vi.spyOn(notifications, "show");
  const moved = corridorItem();
  await readdPublished(
    [moved.event],
    { clientUid: sender.uid, missions: [], planActive: true },
    undefined,
    { feedsUnknown: true },
  );
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({ message: expect.stringMatching(/feeds weren't loaded/) }),
  );
  show.mockRestore();
});

test("feeds aren't written once the plan account locks", async () => {
  const moved = corridorItem();
  const writes = { clientUid: sender.uid, missions: [feed("UAV", [moved.uid])], planActive: true };
  await readdPublished([moved.event], writes, undefined, { stopped: () => true });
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

/** The corridor as a phone wrote it a few seconds later: same uid, later mod. */
const phoneCopy = (item: TakItem, fields: Partial<CorridorFields> = {}): TakItem => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k-j1", t0: nowS - 600, t1: nowS + 6000, ...fields },
      [
        [22, 60],
        [23, 60],
        [23, 61],
      ],
      { uid: "ANDROID-2", callsign: "Phone-2" },
      "1K / 1J",
      NOW + 5_000,
      item.uid,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const dialog = () => document.querySelector('[role="dialog"]')?.textContent ?? "";

test("End now says so when someone changed the corridor after it was pressed, and ends only on a second go", async () => {
  const item = corridorItem();
  await render(item);
  await press(button("End now"));
  expect(dialog()).not.toContain("Changed on TAK");
  await render(phoneCopy(item, { t1: nowS + 100 }));
  expect(dialog()).toContain("Changed on TAK by Phone-2 since you chose End now.");
  expect(dialog()).toContain("Drones in it keep flying");
  expect(handlers.onEnd).not.toHaveBeenCalled();
  await press(button("End anyway"));
  expect(handlers.onEnd).toHaveBeenCalledOnce();
});

test("this session's own write landing is no change to warn of", async () => {
  const item = corridorItem();
  await render(item);
  await press(button("End now"));
  const own = toChange(reissueCorridor(item.event, NOW));
  if (own?.kind !== "upsert") throw new Error("expected upsert");
  await render(own.item);
  expect(dialog()).not.toContain("Changed on TAK");
});

test("a corridor someone ended while the question was open takes the question away for good", async () => {
  const item = corridorItem();
  await render(item);
  await press(button("End now"));
  expect(dialog()).toContain("End K1 now?");
  await render(phoneCopy(item, { t1: nowS - 5 }));
  expect(text()).not.toContain("End K1 now?");
  // Opened again by someone else: the old question must not come back.
  await render(phoneCopy(item, { t1: nowS + 9000 }));
  expect(text()).not.toContain("End K1 now?");
});

describe("a change goes only to the feeds this user may add to", () => {
  const writes = (item: TakItem, feeds: string[], submitAll: CorridorWrites["submitAll"]) => ({
    sender,
    clientUid: sender.uid,
    missions: feeds.map((name) => feed(name, [item.uid])),
    planActive: false,
    units: LOADED,
    submitAll,
  });
  const confirm = () =>
    vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));

  test("a reader's feed and one it isn't subscribed to are skipped, and named", async () => {
    const item = corridorItem();
    await render(item);
    await act(async () => {
      await endCorridor(item, writes(item, ["UAV", "Read", "Away"], confirm()));
    });
    expect(mocks.addItem.mock.calls).toEqual([["UAV", item.uid, sender.uid]]);
    expect(text()).toContain("not added to Read, Away: you can't add to them.");
    expect(text()).toContain("K1 ended");
  });

  test("a move or an undo skips them the same way", async () => {
    const item = corridorItem();
    await render(item);
    await act(async () => {
      await readdCorridors([item.event], [true], writes(item, ["UAV", "Read"], confirm()));
    });
    expect(mocks.addItem.mock.calls).toEqual([["UAV", item.uid, sender.uid]]);
    expect(text()).toContain("not added to Read: you can't add to it.");
  });

  test("a feed the plan was just published into is left out, its item is in it already", async () => {
    const item = corridorItem();
    await readdCorridors([item.event], [true], writes(item, ["UAV", "Other"], confirm()), "UAV");
    expect(mocks.addItem.mock.calls).toEqual([["Other", item.uid, sender.uid]]);
  });
});

describe("a change never waits on TAK for long", () => {
  const stalled = async (run: () => Promise<unknown>) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    await render(corridorItem());
    let done: Promise<unknown> = Promise.resolve();
    await act(async () => {
      done = run();
      await vi.advanceTimersByTimeAsync(SEND_WAIT_MS);
    });
    await act(async () => {
      await done;
    });
  };
  const base = (item: TakItem, submitAll: CorridorWrites["submitAll"]) => ({
    sender,
    clientUid: sender.uid,
    missions: [feed("UAV", [item.uid])],
    planActive: false,
    units: LOADED,
    submitAll,
  });

  test("an end TAK doesn't confirm in time counts as unconfirmed, and no feed is touched", async () => {
    const item = corridorItem();
    const submitAll = vi.fn<CorridorWrites["submitAll"]>(() => new Promise(() => {}));
    await stalled(() => endCorridor(item, base(item, submitAll)));
    expect(text()).toContain("TAK didn't confirm the change to K1");
    expect(text()).not.toContain("K1 ended");
    expect(mocks.addItem).not.toHaveBeenCalled();
  });

  test("a feed write that hangs is reported as missing, with its Retry", async () => {
    const item = corridorItem();
    mocks.addItem.mockReturnValue(new Promise(() => {}));
    const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
    await stalled(() => endCorridor(item, base(item, submitAll)));
    expect(text()).toContain("Change to K1 not added to UAV");
    expect(text()).toContain("K1 ended");
  });

  test("a feed TAK never answers about is not added to, said apart, and the end goes out all the same", async () => {
    const item = corridorItem();
    mocks.silent.add("UAV");
    const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
    await stalled(() => endCorridor(item, base(item, submitAll)));
    expect(submitAll).toHaveBeenCalledOnce();
    expect(mocks.addItem).not.toHaveBeenCalled();
    expect(text()).toContain("couldn't check UAV, so it was not added.");
    // Not "you can't add": nothing says so, and a later try may work.
    expect(text()).not.toContain("you can't add");
  });

  test("a feed it can't check and one it may not write are said in two lines", async () => {
    const item = corridorItem();
    mocks.silent.add("Other");
    const submitAll = vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true));
    await stalled(() =>
      endCorridor(item, {
        ...base(item, submitAll),
        missions: ["UAV", "Read", "Other"].map((name) => feed(name, [item.uid])),
      }),
    );
    expect(mocks.addItem.mock.calls).toEqual([["UAV", item.uid, sender.uid]]);
    expect(text()).toContain("not added to Read: you can't add to it.");
    expect(text()).toContain("couldn't check Other, so it was not added.");
  });

  test("a move or an undo says an unchecked feed apart, too", async () => {
    const item = corridorItem();
    mocks.silent.add("UAV");
    await stalled(() =>
      readdCorridors([item.event], [true], base(item, vi.fn<CorridorWrites["submitAll"]>())),
    );
    expect(text()).toContain("couldn't check UAV, so it was not added.");
  });

  test("a move or an undo gives up on a feed that hangs, as well", async () => {
    const item = corridorItem();
    mocks.addItem.mockReturnValue(new Promise(() => {}));
    const submitAll = vi.fn<CorridorWrites["submitAll"]>();
    await stalled(() => readdCorridors([item.event], [true], base(item, submitAll)));
    expect(text()).toContain("Change to K1 not added to UAV");
  });
});

test("ending in a plan says it was added to the plan, not that it ended", async () => {
  const item = corridorItem();
  await render(item);
  await act(async () => {
    await endCorridor(item, {
      sender,
      clientUid: sender.uid,
      missions: [feed("UAV", [item.uid])],
      planActive: true,
      planName: "Alpha",
      submitAll: vi.fn<CorridorWrites["submitAll"]>(async (events) => events.map(() => true)),
    });
  });
  expect(text()).toContain("K1 end added to Alpha");
  expect(text()).not.toContain("K1 ended");
  expect(mocks.addItem).not.toHaveBeenCalled();
});
