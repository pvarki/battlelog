// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"device":{"prefersReducedMotion":"reduce"}}}
import { MantineProvider } from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { noteServerDate } from "../../server-clock.ts";
import { theme } from "../../theme.ts";
import { type CotEvent, type Position, type TakItem, toChange } from "../cot.ts";
import type { Mission } from "../missions/missions.ts";
import type { Subscription } from "../missions/writes.ts";
import { type CorridorContext, CorridorForm } from "./CorridorForm.tsx";
import { type CorridorFields, newCorridorEvent } from "./events.ts";
import { SEND_WAIT_MS } from "./send.ts";
import { corridorAttr } from "./test-corridor.ts";
import type { useUnits } from "./units.ts";

const mocks = vi.hoisted(() => ({
  subscriptions: new Map<string, Subscription | null>(),
  /** Feeds TAK never answers about. */
  silent: new Set<string>(),
  addItem: vi.fn<(feed: string, uid: string, clientUid: string) => Promise<void>>(),
  units: {} as ReturnType<typeof useUnits>,
}));
vi.mock("../missions/writes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../missions/writes.ts")>()),
  useSubscriptions: () => mocks.subscriptions,
  loadSubscription: (feed: string) =>
    mocks.silent.has(feed)
      ? new Promise(() => {})
      : Promise.resolve(mocks.subscriptions.get(feed) ?? null),
  addItem: mocks.addItem,
}));
vi.mock("./units.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./units.ts")>()),
  useUnits: () => mocks.units,
}));

const NOW = Date.parse("2026-12-17T12:07:42.500Z");
const nowS = Math.floor(NOW / 1000);
const square: Position[] = [
  [22, 60],
  [23, 60],
  [23, 61],
  [22, 61],
];
const units = [
  { id: "k", path: "1K" },
  { id: "k-j1", path: "1K / 1J", parent: "k" },
];
const sender = { uid: "BattleLog-me", callsign: "me-BL" };

const mission = (name: string, itemUids: string[] = []): Mission => ({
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

const corridorItem = (fields: Partial<CorridorFields> = {}): TakItem => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k-j1", t0: nowS - 600, t1: nowS + 6000, ...fields },
      square,
      sender,
      "1K / 1J",
      NOW,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const road = { type: "road" } as const;

let root: Root;
const submitAll = vi.fn<CorridorContext["submitAll"]>();
const forget = vi.fn();
const onClose = vi.fn();
const onLook = vi.fn();

const open = async (
  subject: { points: Position[] } | { item: TakItem; reopen?: boolean } = { points: square },
  context: Partial<CorridorContext> = {},
) => {
  await act(async () =>
    root.render(
      // The Send button's loading transition can otherwise outlive the test window.
      <MantineProvider env="test" theme={{ ...theme, respectReducedMotion: true }}>
        <Notifications />
        <CorridorForm
          subject={subject}
          sender={sender}
          clientUid={sender.uid}
          names={["Corridor 1"]}
          missions={{
            missions: [mission("UAV"), mission("Read"), mission("Other")],
            listFailed: false,
            contents: new Map(),
            invitations: [],
          }}
          planName={undefined}
          disabledReason={undefined}
          currentItem={(uid) =>
            "item" in subject && subject.item.uid === uid ? subject.item : undefined
          }
          onTak={() => true}
          submitAll={submitAll}
          forget={forget}
          onClose={onClose}
          onLook={onLook}
          {...context}
        />
      </MantineProvider>,
    ),
  );
};
const heldIn = (item: TakItem, ...feeds: string[]): Partial<CorridorContext> => ({
  missions: {
    missions: ["UAV", "Read"].map((f) => mission(f, feeds.includes(f) ? [item.uid] : [])),
    listFailed: false,
    contents: new Map(),
    invitations: [],
  },
});

const text = () => document.body.textContent ?? "";
const button = (label: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
};
/** The control a visible label, or an aria-label, names. */
const field = (label: string): HTMLInputElement => {
  const byAria = document.querySelector(`[aria-label="${label}"]`);
  if (byAria) return byAria as HTMLInputElement;
  const found = [...document.querySelectorAll("label")].find(
    (l) => l.textContent?.replace("*", "").trim() === label,
  );
  const control = found && document.getElementById(found.htmlFor);
  if (!control) throw new Error(`no field ${label}`);
  return control as HTMLInputElement;
};
const press = (el: HTMLElement) => act(async () => el.click());
const type = (label: string, value: string) =>
  act(async () => {
    const el = field(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const errorOf = (el: HTMLElement) =>
  `${el.getAttribute("aria-describedby") ?? ""} ${el.getAttribute("aria-errormessage") ?? ""}`
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
/** Daily hours make a corridor v2, now that air is the only type that can be chosen. */
const daily = async () => {
  await press(field("Daily hours"));
  await type("Period 1 opens", "0600");
  await type("Period 1 closes", "1000");
};
const sentEvents = () => submitAll.mock.calls.map(([events]) => events[0] as CotEvent);
/** BattleLog's server clock reads this much ahead of this computer's, as its latest answer said. */
const serverAhead = (ms: number) =>
  noteServerDate({ headers: new Headers({ Date: new Date(NOW + ms).toUTCString() }) }, NOW);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  vi.setSystemTime(NOW);
  serverAhead(0);
  localStorage.clear();
  localStorage.setItem("battlelog.tak.corridorUnit", JSON.stringify("k-j1"));
  mocks.units = {
    units,
    failed: false,
    refused: false,
    damaged: false,
    areasOn: true,
    builtIn: false,
    retry: vi.fn(),
  };
  mocks.subscriptions = new Map([
    ["UAV", { token: "t", role: "MISSION_SUBSCRIBER" }],
    ["Read", { token: "t", role: "MISSION_READONLY_SUBSCRIBER" }],
    ["Other", null],
  ]);
  mocks.silent.clear();
  mocks.addItem.mockReset().mockResolvedValue();
  submitAll.mockReset().mockImplementation(async (events) => events.map(() => true));
  for (const fn of [forget, onClose, onLook]) fn.mockReset();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  serverAhead(0);
  await act(async () => {
    notifications.clean();
    root.unmount();
  });
  document.body.innerHTML = "";
  vi.useRealTimers();
});

test("a clock more than five minutes off the server's sends nothing, and says which way and by how much", async () => {
  await open();
  serverAhead(12 * 60_000);
  await press(button("Send"));
  expect(submitAll).not.toHaveBeenCalled();
  expect(text()).toContain("This computer's clock is 12 min behind BattleLog's server");
  expect(onClose).not.toHaveBeenCalled();
  serverAhead(-90 * 60_000);
  await press(button("Retry"));
  expect(text()).toContain("This computer's clock is 90 min ahead of BattleLog's server");
  serverAhead(4 * 60_000);
  await press(button("Retry"));
  expect(sentEvents()).toHaveLength(1);
});

test("in a plan the clock doesn't stop a draft: nothing reaches phones until it is published", async () => {
  await open(undefined, { planName: "Alpha" });
  serverAhead(12 * 60_000);
  await press(button("Add to Alpha"));
  expect(sentEvents()).toHaveLength(1);
});

test("a new corridor opens ready to send, with the last unit and the UAV feed", async () => {
  await open();
  expect(field("Name").value).toBe("Corridor 2");
  expect(field("For unit").value).toBe("1K / 1J");
  expect(field("Feed").value).toBe("UAV");
  expect(text()).not.toContain("Coming later");
  expect(() => button("Altitude band")).toThrow();
  expect(button("Send").disabled).toBe(false);
  expect(onLook).toHaveBeenLastCalledWith({ name: "Corridor 2", type: "air" });
});

test("only air can be chosen; the other types show, but can't be picked", async () => {
  await open();
  expect(field("Air").disabled).toBe(false);
  for (const type of ["Road", "Water", "Underground"]) expect(field(type).disabled).toBe(true);
});

test("a corridor a phone made of another type keeps it when edited", async () => {
  const item = corridorItem(road);
  await open({ item }, heldIn(item, "UAV"));
  expect(field("Road").checked).toBe(true);
  await type("Name", "R2");
  await press(button("Send"));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "typ")).toBe("road");
});

test("sending publishes, adds to the feed, remembers the choices and closes", async () => {
  await open();
  await press(button("Send"));
  const [event] = sentEvents();
  expect(submitAll.mock.calls[0]?.[1]).toEqual({ undo: true });
  expect(mocks.addItem).toHaveBeenCalledWith("UAV", event?.uid, sender.uid);
  expect(onClose).toHaveBeenCalledOnce();
  expect(localStorage.getItem("battlelog.tak.corridorFeed")).toBe('"UAV"');
  expect(text()).toContain("Corridor 2 sent to TAK and added to UAV");
});

test("a field says what's wrong once touched, tied to it, and Send is off", async () => {
  localStorage.clear();
  await open();
  expect(button("Send").disabled).toBe(true);
  expect(text()).not.toContain("Enter a name");
  await type("Name", "");
  expect(errorOf(field("Name"))).toContain("Enter a name");
  expect(text()).not.toContain("Choose a unit");
});

test("an outline that crosses itself is refused at once, with the reason", async () => {
  const [a, b, c, d] = square as [Position, Position, Position, Position];
  await open({ points: [a, c, b, d] });
  expect(text()).toContain("The outline crosses itself");
  expect(button("Send").disabled).toBe(true);
});

test("daily hours need periods and name their zone, with no note about phone versions", async () => {
  await open();
  await press(field("Daily hours"));
  expect(button("Send").disabled).toBe(true);
  expect(text()).not.toContain("UAVOps plugin");
  await type("Period 1 opens", "0600");
  await type("Period 1 closes", "2500");
  await act(async () => {
    field("Period 1 closes").focus();
    field("Name").focus();
  });
  expect(errorOf(field("Period 1 closes"))).toContain("0000 to 2359");
  expect(field("Period 1 opens").getAttribute("aria-invalid")).not.toBe("true");
  await type("Period 1 closes", "1000");
  expect(text()).toContain(`Times in ${Intl.DateTimeFormat().resolvedOptions().timeZone}`);
  await press(button("Send"));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "day")).toBe("0600-1000");
});

test("validity times name the browser's zone when the daily hours are in another", async () => {
  const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const other = browser === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo";
  const item = corridorItem({ daily: { periods: [[360, 600]], zone: other } });
  await open({ item }, heldIn(item, "UAV"));
  expect(field(`Valid from (${browser})`)).toBeTruthy();
  expect(field(`Until (${browser})`)).toBeTruthy();
  expect(text()).toContain(`Times in ${other}`);
});

test("validity times have plain labels when everything is in the browser's zone", async () => {
  await open();
  await daily();
  expect(field("Valid from")).toBeTruthy();
  expect(field("Until")).toBeTruthy();
});

test("a feed Data Sync lower-cased is the one preselected, unless another could be it", async () => {
  mocks.subscriptions = new Map([
    ["uav", { token: "t", role: "MISSION_SUBSCRIBER" }],
    ["Uav", { token: "t", role: "MISSION_SUBSCRIBER" }],
    ["fires", { token: "t", role: "MISSION_SUBSCRIBER" }],
  ]);
  const missions = (...names: string[]) => ({
    missions: names.map((name) => mission(name)),
    listFailed: false,
    contents: new Map(),
    invitations: [],
  });
  await open(undefined, { missions: missions("fires", "uav") });
  expect(field("Feed").value).toBe("uav");
  await act(async () => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await open(undefined, { missions: missions("fires", "uav", "Uav") });
  expect(field("Feed").value).toBe("");
});

test("only feeds that can be written are offered", async () => {
  await open();
  await press(field("Feed"));
  const list = document.getElementById(field("Feed").getAttribute("aria-controls") ?? "");
  const options = [...(list?.querySelectorAll('[role="option"]') ?? [])].map((o) => o.textContent);
  expect(options).toEqual(["UAV"]);
});

test.each([
  [true, "TAK refused to share the unit list"],
  [false, "Units couldn't be loaded"],
])("without a unit list (refused: %s) the form says so and offers Retry", async (refused, why) => {
  const retry = vi.fn();
  mocks.units = {
    units: undefined,
    failed: true,
    refused,
    damaged: false,
    areasOn: true,
    builtIn: false,
    retry,
  };
  await open();
  expect(errorOf(field("For unit"))).toContain(why);
  expect(button("Send").disabled).toBe(true);
  await press(button("Retry loading units"));
  expect(retry).toHaveBeenCalledOnce();
});

test("a stored list works normally although TAK refused a fresh one", async () => {
  mocks.units = { ...mocks.units, refused: true };
  await open();
  expect(text()).not.toContain("refused");
  expect(button("Send").disabled).toBe(false);
});

test("a stored list standing in says when it was read and that TAK did not answer", async () => {
  mocks.units = { ...mocks.units, storedAt: new Date(2026, 11, 17, 9, 5).getTime() };
  await open();
  expect(text()).toContain("Units from 0905. TAK did not answer.");
  expect(button("Send").disabled).toBe(false);
});

test("with no setup published it says the built-in units are in use", async () => {
  mocks.units = { ...mocks.units, builtIn: true };
  await open();
  expect(text()).toContain("No unit list published. Built-in units in use.");
});

test("TAK's own list gets no note", async () => {
  await open();
  expect(text()).not.toContain("Units from");
  expect(text()).not.toContain("No unit list published");
});

test("in a plan the feed is hidden and nothing is added to one", async () => {
  await open(undefined, { planName: "Alpha" });
  expect(() => field("Feed")).toThrow();
  await press(button("Add to Alpha"));
  expect(submitAll).toHaveBeenCalledOnce();
  expect(mocks.addItem).not.toHaveBeenCalled();
  expect(text()).not.toContain("sent to TAK");
  expect(onClose).toHaveBeenCalledOnce();
});

test("a double click sends once, and the form can't be closed while sending", async () => {
  let confirm: (ok: boolean[]) => void = () => {};
  submitAll.mockImplementation(() => new Promise((resolve) => (confirm = resolve)));
  await open();
  const send = button("Send");
  await act(async () => {
    send.click();
    send.click();
  });
  expect(submitAll).toHaveBeenCalledOnce();
  await press(button("Close"));
  expect(onClose).not.toHaveBeenCalled();
  expect(document.activeElement?.closest('[role="dialog"]')).toBeTruthy();
  await act(async () => confirm([true]));
  expect(onClose).toHaveBeenCalledOnce();
});

test("a confirmation TAK never gives stops the wait: Retry reuses the uid, and leaving asks first", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  submitAll.mockImplementationOnce(() => new Promise(() => {}));
  await open();
  await type("Name", "Tunnel");
  await press(button("Send"));
  expect(button("Cancel").disabled).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEND_WAIT_MS);
  });
  expect(text()).toContain("TAK didn't confirm the corridor");
  expect(field("Name").value).toBe("Tunnel");
  expect(button("Cancel").disabled).toBe(false);
  await press(button("Retry"));
  const [first, second] = sentEvents();
  expect(second?.uid).toBe(first?.uid);
  expect(onClose).toHaveBeenCalledOnce();
});

test("a creation that timed out says it may be on TAK, and leaving asks, since it may sit in no feed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  submitAll.mockImplementationOnce(() => new Promise(() => {}));
  await open();
  await press(button("Send"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEND_WAIT_MS);
  });
  expect(text()).toContain("It may be on TAK already.");
  expect(text()).toContain("Retry sends the same one again, never a second.");
  await press(button("Cancel"));
  expect(onClose).not.toHaveBeenCalled();
  expect(text()).toContain("Leave before TAK confirms it?");
  expect(text()).toContain("which may be on TAK already, in no feed");
  await press(button("Leave"));
  expect(onClose).toHaveBeenCalledOnce();
});

test("cancelling a form that sent nothing closes at once", async () => {
  await open();
  await press(button("Cancel"));
  expect(onClose).toHaveBeenCalledOnce();
  expect(text()).not.toContain("Leave");
});

test("a replacement whose end TAK never confirms: leaving asks, saying the old one may have ended", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW);
  const item = corridorItem();
  submitAll.mockImplementationOnce(() => new Promise(() => {}));
  await open({ item }, heldIn(item, "UAV"));
  await daily();
  await press(button("Send"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEND_WAIT_MS);
  });
  expect(text()).toContain("TAK didn't confirm that the old corridor ended");
  expect(text()).toContain("The old one may have ended.");
  expect(sentEvents().map((e) => e.uid)).toEqual([item.uid]);
  await press(button("Cancel"));
  expect(onClose).not.toHaveBeenCalled();
  expect(text()).toContain("The old one may have ended. If you leave now, no corridor may be open");
  await press(button("Leave"));
  expect(onClose).toHaveBeenCalledOnce();
});

test("a feed TAK never answers stops the wait and is named as not added", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  mocks.addItem.mockImplementationOnce(() => new Promise(() => {}));
  await open();
  await press(button("Send"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEND_WAIT_MS);
  });
  expect(onClose).toHaveBeenCalledOnce();
  expect(text()).toContain("Corridor 2 not added to UAV");
});

test("an unconfirmed corridor keeps what was typed; Retry reuses its uid and undo step", async () => {
  submitAll.mockResolvedValueOnce([false]);
  await open();
  await type("Name", "Tunnel");
  await press(button("Send"));
  expect(text()).toContain("TAK didn't confirm the corridor");
  expect(text()).not.toContain("sent to TAK");
  expect(field("Name").value).toBe("Tunnel");
  expect(onClose).not.toHaveBeenCalled();
  expect(mocks.addItem).not.toHaveBeenCalled();
  await press(button("Retry"));
  const [first, second] = sentEvents();
  expect(second?.uid).toBe(first?.uid);
  expect(submitAll.mock.calls[1]?.[1]).toEqual({ undo: false });
  expect(onClose).toHaveBeenCalledOnce();
});

test("an unconfirmed v1 retried with daily hours ends the first try, as phones may hold it", async () => {
  submitAll.mockResolvedValueOnce([false]);
  await open();
  await press(button("Send"));
  await daily();
  await press(button("Retry"));
  const [first, end, create] = sentEvents();
  expect(end?.uid).toBe(first?.uid);
  expect(Number(corridorAttr(end as CotEvent, "t1"))).toBeLessThan(nowS);
  expect(create?.uid).not.toBe(first?.uid);
  expect(corridorAttr(create as CotEvent, "day")).toBe("0600-1000");
});

test("a feed that fails is named, and its Retry only adds to the feed", async () => {
  mocks.addItem.mockRejectedValueOnce(new Error("refused"));
  await open();
  await press(button("Send"));
  expect(onClose).toHaveBeenCalledOnce();
  expect(text()).toContain("Corridor 2 not added to UAV");
  expect(text()).not.toContain("and added to UAV");
  await press(button("Retry"));
  expect(submitAll).toHaveBeenCalledOnce();
  expect(mocks.addItem).toHaveBeenCalledTimes(2);
  expect(text()).toContain("Corridor 2 added to UAV");
});

test("with no feed added, the form never says it was added", async () => {
  await open(undefined, { clientUid: undefined });
  await press(button("Send"));
  expect(onClose).toHaveBeenCalledOnce();
  expect(text()).not.toContain("and added to");
  expect(text()).toContain("Corridor 2 sent to TAK but not added to UAV");
});

test("an edit keeps the uid and its feeds, shown but fixed", async () => {
  const item = corridorItem();
  await open({ item }, heldIn(item, "UAV"));
  expect(text()).toContain("Edit K1");
  expect(field("Feed").readOnly).toBe(true);
  await type("Name", "K2");
  await press(button("Send"));
  const [event] = sentEvents();
  expect(event?.uid).toBe(item.uid);
  expect(corridorAttr(event as CotEvent, "t0")).toBe(String(nowS - 600));
  expect(submitAll.mock.calls[0]?.[1]).toEqual({ undo: true });
  expect(forget).not.toHaveBeenCalled();
  expect(mocks.addItem).toHaveBeenCalledWith("UAV", item.uid, sender.uid);
});

test("an edit in no known feed asks for one", async () => {
  const item = corridorItem();
  await open({ item }, heldIn(item));
  expect(field("Feed").readOnly).toBe(false);
  expect(field("Feed").value).toBe("UAV");
});

test("v2 to v1 keeps the uid, can't be undone, and says so", async () => {
  const item = corridorItem(road);
  await open({ item }, heldIn(item, "UAV"));
  await press(field("Air"));
  expect(text()).toContain("This can't be undone.");
  expect(text()).not.toContain("Phones will see this as a new corridor");
  await press(button("Send"));
  expect(sentEvents().map((e) => e.uid)).toEqual([item.uid]);
  expect(submitAll.mock.calls[0]?.[1]).toEqual({ undo: false });
  expect(forget).toHaveBeenCalledWith(item.uid);
});

test("replacing warns, ends the old one, and sends a new one to the same feed without undo", async () => {
  const item = corridorItem();
  await open({ item }, heldIn(item, "UAV"));
  await daily();
  expect(text()).toContain(
    "Phones will see this as a new corridor. Drone missions already planned in the old one stay linked to it.",
  );
  expect(text()).toContain("This can't be undone.");
  await press(button("Send"));
  const [end, create] = sentEvents();
  expect(end?.uid).toBe(item.uid);
  expect(Number(corridorAttr(end as CotEvent, "t1"))).toBeLessThan(nowS);
  expect(create?.uid).not.toBe(item.uid);
  expect(submitAll.mock.calls.map(([, options]) => options)).toEqual([
    { undo: false },
    { undo: false, replaces: item.uid },
  ]);
  expect(forget).toHaveBeenCalledWith(item.uid);
  expect(mocks.addItem.mock.calls).toEqual([["UAV", create?.uid, sender.uid]]);
});

test("reopening an ended v1 area with daily hours sends only the new one: nothing is ended again", async () => {
  // Ended eight days ago: ending it again would give it a window no phone reads.
  const item = corridorItem({ t0: nowS - 9 * 86_400, t1: nowS - 8 * 86_400 });
  await open({ item, reopen: true }, heldIn(item, "UAV"));
  await daily();
  await press(button("Send"));
  const events = sentEvents();
  expect(events).toHaveLength(1);
  const [create] = events;
  expect(create?.uid).not.toBe(item.uid);
  expect(corridorAttr(create as CotEvent, "v")).toBe("2");
  expect(corridorAttr(create as CotEvent, "day")).toBe("0600-1000");
  expect(forget).toHaveBeenCalledWith(item.uid);
  expect(mocks.addItem.mock.calls).toEqual([["UAV", create?.uid, sender.uid]]);
  expect(onClose).toHaveBeenCalledOnce();
});

test("an ended area replaced and not confirmed is retried under the same uid, still without an end", async () => {
  const item = corridorItem({ t0: nowS - 9000, t1: nowS - 10 });
  submitAll.mockResolvedValueOnce([false]);
  await open({ item, reopen: true }, heldIn(item, "UAV"));
  await daily();
  await press(button("Send"));
  expect(text()).toContain("TAK didn't confirm the corridor");
  await press(button("Retry"));
  const uids = sentEvents().map((e) => e.uid);
  expect(uids).toHaveLength(2);
  expect(uids[1]).toBe(uids[0]);
  expect(uids[0]).not.toBe(item.uid);
  // Already ended, it has no end to send, but its feeds still get the replacement.
  expect(submitAll.mock.calls.map(([, options]) => options?.replaces)).toEqual([
    item.uid,
    item.uid,
  ]);
});

test("when only the end lands, the form says so and Retry sends only the new one", async () => {
  const item = corridorItem();
  submitAll.mockResolvedValueOnce([true]).mockResolvedValueOnce([false]);
  await open({ item }, heldIn(item, "UAV"));
  await daily();
  await press(button("Send"));
  expect(text()).toContain("The old corridor has ended, but TAK didn't confirm the new one");
  expect(onClose).not.toHaveBeenCalled();
  await press(button("Retry"));
  const uids = sentEvents().map((e) => e.uid);
  expect(uids.filter((uid) => uid === item.uid)).toHaveLength(1);
  expect(uids[2]).toBe(uids[1]);
  expect(submitAll.mock.calls[2]?.[1]).toEqual({ undo: false, replaces: item.uid });
  expect(onClose).toHaveBeenCalledOnce();
});

test("leaving after only the end landed asks first, saying no corridor is open", async () => {
  const item = corridorItem();
  submitAll.mockResolvedValueOnce([true]).mockResolvedValueOnce([false]);
  await open({ item }, heldIn(item, "UAV"));
  await daily();
  await press(button("Send"));
  await press(button("Cancel"));
  expect(onClose).not.toHaveBeenCalled();
  expect(text()).toContain(
    "The old corridor has already ended, and the new one wasn't sent. If you leave now, no corridor is open in its place.",
  );
  await press(button("Leave"));
  expect(onClose).toHaveBeenCalledOnce();
});

test("when the end isn't confirmed, nothing new goes out", async () => {
  const item = corridorItem();
  submitAll.mockResolvedValueOnce([false]);
  await open({ item }, heldIn(item, "UAV"));
  await daily();
  await press(button("Send"));
  expect(sentEvents().map((e) => e.uid)).toEqual([item.uid]);
  expect(text()).toContain("the new one wasn't sent");
});

test("in a plan, replacing stages the end and the new corridor and writes to no feed", async () => {
  const item = corridorItem();
  await open({ item }, { ...heldIn(item, "UAV"), planName: "Alpha" });
  await daily();
  expect(text()).toContain("Phones will see this as a new corridor");
  await press(button("Add to Alpha"));
  const [end, create] = sentEvents();
  expect(end?.uid).toBe(item.uid);
  expect(Number(corridorAttr(end as CotEvent, "t1"))).toBeLessThan(nowS);
  expect(create?.uid).not.toBe(item.uid);
  expect(mocks.addItem).not.toHaveBeenCalled();
});

test("a plan with an empty name still only stages: no feed is written", async () => {
  const item = corridorItem();
  await open({ item }, { ...heldIn(item, "UAV"), planName: "" });
  await daily();
  await press(button("Add to"));
  expect(sentEvents().length).toBeGreaterThan(0);
  expect(mocks.addItem).not.toHaveBeenCalled();
});

test("a corridor only drafted in the plan, never on TAK, turns v2 as an ordinary edit", async () => {
  const item: TakItem = { ...corridorItem(), draft: true };
  await open({ item }, { planName: "Alpha", onTak: () => false });
  await daily();
  expect(text()).not.toContain("Switch to Live");
  expect(text()).not.toContain("Phones will see this as a new corridor");
  expect(text()).not.toContain("This can't be undone.");
  await press(button("Add to Alpha"));
  const [event] = sentEvents();
  expect(sentEvents()).toHaveLength(1);
  expect(event?.uid).toBe(item.uid);
  expect(corridorAttr(event as CotEvent, "day")).toBe("0600-1000");
  expect(submitAll.mock.calls[0]?.[1]).toEqual({ undo: true });
  expect(forget).not.toHaveBeenCalled();
});

test("replacing is refused when a feed holding it can't be written, naming the feed", async () => {
  const item = corridorItem();
  await open({ item }, heldIn(item, "UAV", "Read"));
  expect(button("Send").disabled).toBe(false);
  await daily();
  expect(text()).toContain("You can't add to Read.");
  expect(button("Send").disabled).toBe(true);
});

test("a feed TAK never answers about stops the wait with a message and Retry", async () => {
  // Date too: faking only the timers would hand the form the real clock.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW);
  const item = corridorItem();
  mocks.silent.add("UAV");
  await open({ item }, heldIn(item, "UAV"));
  expect(text()).toContain("Checking the corridor's feeds…");
  await act(async () => vi.advanceTimersByTime(15_000));
  expect(text()).not.toContain("Checking the corridor's feeds…");
  expect(text()).toContain("TAK hasn't said whether you can add to UAV.");
  expect(button("Send").disabled).toBe(true);
  mocks.silent.clear();
  await press(button("Retry checking feeds"));
  expect(text()).not.toContain("TAK hasn't said");
  expect(button("Send").disabled).toBe(false);
});

/** The corridor as a phone wrote it a few seconds later: same uid, later mod. */
const phoneCopy = (item: TakItem, fields: Partial<CorridorFields>): TakItem => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k-j1", t0: nowS - 600, t1: nowS + 6000, ...fields },
      square,
      { uid: "ANDROID-2", callsign: "Phone-2" },
      "1K / 1J",
      NOW + 5_000,
      item.uid,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

test("a corridor a phone ended while the form was open isn't sent over it unasked", async () => {
  const item = corridorItem();
  const context = heldIn(item, "UAV");
  await open({ item }, context);
  await type("Name", "K1 north");
  const ended = phoneCopy(item, { t1: nowS - 1 });
  await open({ item }, { ...context, currentItem: () => ended });
  expect(text()).toContain("Changed on TAK by Phone-2 while this was open.");
  expect(button("Send").disabled).toBe(true);
  await press(button("Load the new version"));
  expect(text()).not.toContain("Changed on TAK");
  expect(field("Name").value).toBe("K1");
  // The loaded version has ended: it can't go out as open again without a new validity.
  expect(text()).toContain("This has already passed");
  expect(button("Send").disabled).toBe(true);
  expect(submitAll).not.toHaveBeenCalled();
});

test("a phone's change that was loaded goes out with the user's edit on top", async () => {
  const item = corridorItem();
  const context = heldIn(item, "UAV");
  await open({ item }, context);
  const later = phoneCopy(item, { t1: nowS + 9000 });
  await open({ item }, { ...context, currentItem: () => later });
  await press(button("Load the new version"));
  await type("Name", "K1 north");
  await press(button("Send"));
  const [sent] = sentEvents();
  expect(Number(corridorAttr(sent as CotEvent, "t1"))).toBe(nowS + 9000);
  expect(Number(corridorAttr(sent as CotEvent, "mod"))).toBeGreaterThan(later.corridor?.mod ?? 0);
});

test("sending over a phone's change takes an explicit Send mine anyway", async () => {
  const item = corridorItem();
  const context = heldIn(item, "UAV");
  await open({ item }, context);
  await type("Name", "K1 north");
  const renamed = phoneCopy(item, { name: "K1 east" });
  await open({ item }, { ...context, currentItem: () => renamed });
  await press(button("Send"));
  expect(submitAll).not.toHaveBeenCalled();
  await press(button("Send mine anyway"));
  expect(submitAll).toHaveBeenCalledOnce();
  const [sent] = sentEvents();
  expect(Number(corridorAttr(sent as CotEvent, "mod"))).toBeGreaterThan(renamed.corridor?.mod ?? 0);
  expect(onClose).toHaveBeenCalledOnce();
});

test("this form's own unconfirmed send landing on TAK is not someone else's change", async () => {
  submitAll.mockResolvedValueOnce([false]);
  const item = corridorItem();
  const context = heldIn(item, "UAV");
  await open({ item }, context);
  await type("Name", "K1 north");
  await press(button("Send"));
  const landed = toChange(sentEvents()[0] as CotEvent);
  if (landed?.kind !== "upsert") throw new Error("expected upsert");
  await open({ item }, { ...context, currentItem: () => landed.item });
  expect(text()).not.toContain("Changed on TAK");
  expect(button("Retry").disabled).toBe(false);
});

test("a corridor deleted meanwhile can't be edited back into being", async () => {
  await open({ item: corridorItem() }, { currentItem: () => undefined });
  expect(text()).toContain("was deleted on TAK");
  expect(button("Send").disabled).toBe(true);
});

test("reopening an ended corridor gives it a new validity", async () => {
  const item = corridorItem({ t0: nowS - 9000, t1: nowS - 10 });
  await open({ item, reopen: true }, heldIn(item, "UAV"));
  expect(text()).toContain("Reopen K1");
  await press(button("Send"));
  const t0 = Date.parse("2026-12-17T12:05:00Z") / 1000;
  expect(corridorAttr(sentEvents()[0] as CotEvent, "t0")).toBe(String(t0));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "t1")).toBe(String(t0 + 43_200));
});

test("a new air corridor's height goes out as hgt; none sends none", async () => {
  await open();
  expect(field("Height (m)").value).toBe("");
  expect(text()).toContain("ATAK phones don't show it, and an edit on a phone clears it.");
  await press(button("Send"));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "hgt")).toBeNull();

  submitAll.mockClear();
  await open();
  await type("Height (m)", "60");
  await press(button("Send"));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "hgt")).toBe("60");
});

test("a height that isn't whole metres from 1 to 9999 keeps Send off, and says why", async () => {
  await open();
  for (const bad of ["0", "12.5", "abc"]) {
    await type("Height (m)", bad);
    expect(errorOf(field("Height (m)")), bad).toContain("Enter whole metres, 1 to 9999");
    expect(button("Send").disabled, bad).toBe(true);
  }
  await type("Height (m)", " 120 ");
  expect(button("Send").disabled).toBe(false);
});

test("an edit keeps the height it has, and clearing it sends none", async () => {
  const item = corridorItem({ hgt: 80 });
  expect(item.corridor?.hgt).toBe(80);
  await open({ item }, heldIn(item, "UAV"));
  expect(field("Height (m)").value).toBe("80");
  await type("Name", "K2");
  await press(button("Send"));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "hgt")).toBe("80");

  submitAll.mockClear();
  await open({ item }, heldIn(item, "UAV"));
  await type("Height (m)", "");
  await press(button("Send"));
  expect(corridorAttr(sentEvents()[0] as CotEvent, "hgt")).toBeNull();
});

test("a corridor of another type has no height field", async () => {
  const item = corridorItem(road);
  await open({ item }, heldIn(item, "UAV"));
  expect(() => field("Height (m)")).toThrow();
});
