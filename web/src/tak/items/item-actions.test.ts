import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import {
  type ActionContext,
  deletable,
  isPointItem,
  itemActions,
  itemSlots,
  moreActions,
  ringActions,
  unitStatusOfItem,
} from "./item-actions.ts";

const item = (type: string, extra: Partial<TakItem> = {}): TakItem => ({
  uid: "x",
  type,
  time: 0,
  stale: 1,
  geometry: { type: "Point", coordinates: [25, 60] },
  event: {} as TakItem["event"],
  ...extra,
});

const ctx: ActionContext = {
  readOnlyReason: undefined,
  callsign: "ME",
  clientUid: "me",
  missionCount: 1,
  areaTool: true,
};

test("a writable unit offers everything", () => {
  expect(itemActions(item("a-h-G"), ctx)).toEqual({
    edit: true,
    send: true,
    addToFeed: true,
    attachPhoto: true,
    log: true,
    areaEdits: false,
    exportTrack: true,
    markDestroyed: true,
    delete: true,
  });
});

test("read only leaves sending, logging, feeds and tracks", () => {
  const actions = itemActions(item("a-h-G"), { ...ctx, readOnlyReason: "not yours" });
  expect(actions).toMatchObject({
    edit: false,
    attachPhoto: false,
    markDestroyed: false,
    delete: false,
    send: true,
    log: true,
    addToFeed: true,
    exportTrack: true,
  });
});

test("a draft can go to chosen people and keep photos, but not to feeds or logs", () => {
  const actions = itemActions(item("a-h-G", { draft: true }), ctx);
  expect(actions).toMatchObject({
    send: true,
    addToFeed: false,
    attachPhoto: true,
    log: false,
    exportTrack: false,
    edit: true,
    delete: true,
  });
});

test("photos need a callsign and local edits; feeds need an identity and a mission", () => {
  expect(itemActions(item("a-h-G"), { ...ctx, callsign: null }).attachPhoto).toBe(false);
  expect(itemActions(item("a-h-G"), { ...ctx, readOnlyReason: "loading" }).attachPhoto).toBe(false);
  expect(itemActions(item("a-h-G"), { ...ctx, clientUid: undefined }).addToFeed).toBe(false);
  expect(itemActions(item("a-h-G"), { ...ctx, missionCount: 0 }).addToFeed).toBe(false);
});

test("only units not already destroyed can be marked destroyed", () => {
  const destroyed = item("a-h-G", { sidc: "SHGXU----------" });
  expect(unitStatusOfItem(destroyed)).toBe("destroyed");
  expect(itemActions(destroyed, ctx).markDestroyed).toBe(false);
  expect(itemActions(item("a-f-G-U-C", { team: "Cyan" }), ctx).markDestroyed).toBe(false);
  expect(itemActions(item("u-d-f"), ctx).markDestroyed).toBe(false);
  expect(unitStatusOfItem(item("u-d-f"))).toBeUndefined();
});

test("tracks are for single points, not ellipses or shapes", () => {
  expect(isPointItem(item("a-h-G"))).toBe(true);
  expect(isPointItem(item("u-d-c-c", { ellipse: { major: 5, minor: 5, angle: 0 } }))).toBe(false);
  const line = item("b-m-r", {
    geometry: {
      type: "LineString",
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    },
  });
  expect(isPointItem(line)).toBe(false);
  expect(itemActions(line, ctx).exportTrack).toBe(false);
});

test("markers and TAK users keep their three buttons in the same places", () => {
  expect(itemSlots(item("a-h-G"))).toEqual(["send", "centre", "edit"]);
  expect(itemSlots(item("a-f-G-U-C", { team: "Cyan" }))).toEqual(["chat", "centre", "follow"]);
});

test("More holds the rest, Delete last, nothing that is already a button", () => {
  const marker = item("a-h-G");
  expect(
    moreActions(marker, itemActions(marker, ctx), { canMove: true, bloodhound: true }),
  ).toEqual([
    "follow",
    "move",
    "bloodhound",
    "attachPhoto",
    "log",
    "exportTrack",
    "markDestroyed",
    "delete",
  ]);
  const user = item("a-f-G-U-C", { team: "Cyan" });
  const userActions = itemActions(user, { ...ctx, readOnlyReason: "their device" });
  expect(moreActions(user, userActions, { canMove: false, bloodhound: true })).toEqual([
    "bloodhound",
    "send",
    "log",
    "exportTrack",
  ]);
});

test("a read-only draft offers only following in More", () => {
  const draft = item("a-h-G", { draft: true });
  const actions = itemActions(draft, { ...ctx, readOnlyReason: "x" });
  expect(moreActions(draft, actions, { canMove: true, bloodhound: false })).toEqual(["follow"]);
});

test("More lists R&B and range rings after Move when the workspace offers them", () => {
  const marker = item("a-h-G");
  const extra = { canMove: true, bloodhound: false, rangeBearing: true, rings: true };
  expect(moreActions(marker, itemActions(marker, ctx), extra).slice(0, 4)).toEqual([
    "follow",
    "move",
    "rangeBearing",
    "rings",
  ]);
});

const all = { canMove: true, bloodhound: true, rangeBearing: true, rings: true, track: true };

test("a marker's ring: Details on top, Send to at one, Delete last", () => {
  const marker = item("a-h-G");
  expect(ringActions(marker, itemActions(marker, ctx), all)).toEqual([
    "details",
    "send",
    "move",
    "rangeBearing",
    "rings",
    "bloodhound",
    "follow",
    "delete",
  ]);
});

test("what doesn't apply leaves its place empty", () => {
  const marker = item("a-h-G");
  const readOnly = itemActions(marker, { ...ctx, readOnlyReason: "not yours" });
  expect(ringActions(marker, readOnly, { canMove: true, bloodhound: false })).toEqual([
    "details",
    "send",
    undefined,
    undefined,
    undefined,
    undefined,
    "follow",
    undefined,
  ]);
});

test("a TAK user's ring has Chat in Send's place and a track instead of rings", () => {
  const user = item("a-f-G-U-C", { team: "Cyan", callsign: "KETTU-1" });
  const actions = itemActions(user, { ...ctx, readOnlyReason: "their device" });
  expect(ringActions(user, actions, all)).toEqual([
    "details",
    "chat",
    undefined,
    "rangeBearing",
    "track",
    "bloodhound",
    "follow",
    undefined,
  ]);
});

test("a shape's ring edits its shape and has no rings, track or lock", () => {
  const line = item("u-d-f", {
    geometry: {
      type: "LineString",
      coordinates: [
        [25, 60],
        [25.1, 60.1],
      ],
    },
  });
  expect(ringActions(line, itemActions(line, ctx), all)).toEqual([
    "details",
    "send",
    "move",
    "rangeBearing",
    undefined,
    undefined,
    undefined,
    "delete",
  ]);
});

const area = () =>
  item("u-d-f", {
    corridor: { unit: "k", t0: 0, t1: 10, by: "HQ", mod: 1, type: "air" },
  });

test("a corridor has its own edits: no generic edit or photo, as the form writes its remarks", () => {
  expect(itemActions(area(), ctx)).toMatchObject({
    edit: false,
    attachPhoto: false,
    send: true,
    addToFeed: true,
  });
});

test("an area offers no delete, in the menu or in a group: ending it is the only way to finish one", () => {
  expect(itemActions(area(), ctx).delete).toBe(false);
  // A plan's draft of one is no exception: it leaves the plan through the plan's own remove.
  expect(itemActions({ ...area(), draft: true }, ctx).delete).toBe(false);
  expect(deletable(area())).toBe(false);
  expect(deletable(item("u-d-f"))).toBe(true);
  expect(deletable(item("a-h-G"))).toBe(true);
  expect(itemActions(item("u-d-f"), ctx).delete).toBe(true);
});

test("an area's own edits, Edit area, End now and Reopen, are there only while the area tool is on", () => {
  expect(itemActions(area(), ctx).areaEdits).toBe(true);
  expect(itemActions(area(), { ...ctx, areaTool: false }).areaEdits).toBe(false);
  // Not for anything that isn't an area, whatever the tool does.
  expect(itemActions(item("a-h-G"), ctx).areaEdits).toBe(false);
});

test("an area with the tool off keeps what every item has, and gains no generic edit", () => {
  expect(itemActions(area(), { ...ctx, areaTool: false })).toMatchObject({
    edit: false,
    attachPhoto: false,
    send: true,
    addToFeed: true,
    delete: false,
  });
});
