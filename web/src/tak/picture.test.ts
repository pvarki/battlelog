// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { newCorridorEvent } from "./corridors/events.ts";
import { type TakItem, toChange } from "./cot.ts";
import type { MissionsState } from "./missions/store.ts";
import { mapItems, workspacePicture } from "./picture.ts";
import type { Plan } from "./plans/plans.ts";

const nowS = Math.floor(Date.now() / 1000);
const event = newCorridorEvent(
  { name: "K1", type: "air", unit: "k", t0: nowS - 60, t1: nowS + 3600 },
  [
    [22, 60],
    [23, 60],
    [23, 61],
  ],
  { uid: "me", callsign: "me" },
  "1K",
);
const missions: MissionsState = {
  missions: null,
  listFailed: false,
  contents: new Map(),
  invitations: [],
};
const pictureWith = (activePlan: Plan) =>
  workspacePicture({
    replaying: false,
    replayItems: undefined,
    selfUid: "me",
    liveItems: [],
    missions,
    shownMissions: new Set(),
    activePlan,
  });

test("a draft of an item TAK had when it was drafted is on TAK, though nothing loaded holds it now", () => {
  const plan: Plan = { id: "p", name: "P", updated: 0, entries: [{ event, basedOn: 1 }] };
  expect(pictureWith(plan).onTak(event.uid)).toBe(true);
});

test("a draft made in the plan and never sent is not on TAK", () => {
  const plan: Plan = { id: "p", name: "P", updated: 0, entries: [{ event }] };
  expect(pictureWith(plan).onTak(event.uid)).toBe(false);
});

test("a corridor picked from a feed the map doesn't show is drawn, so it can be seen and edited", () => {
  const { item } = toChange(event) as { item: TakItem };
  const listed: MissionsState = {
    ...missions,
    contents: new Map([["UAV", { kind: "loaded", version: "1", items: [item] }]]),
  };
  const picture = workspacePicture({
    replaying: false,
    replayItems: undefined,
    selfUid: "me",
    liveItems: [],
    missions: listed,
    shownMissions: new Set(),
    activePlan: undefined,
  });
  expect(picture.items).toEqual([]);
  expect(mapItems(picture.items, picture.currentItem(item.uid))).toEqual([item]);
  expect(mapItems(picture.items, undefined)).toEqual([]);
});

describe("a corridor's current copy is the one with the later mod, live or in any loaded feed", () => {
  const copyAt = (mod: number, name = "K1"): TakItem => {
    const change = toChange(
      newCorridorEvent(
        { name, type: "air", unit: "k", t0: nowS - 60, t1: nowS + 3600 },
        [
          [22, 60],
          [23, 60],
          [23, 61],
        ],
        { uid: "me", callsign: "me" },
        "1K",
        mod * 1000,
        event.uid,
      ),
    );
    if (change?.kind !== "upsert") throw new Error("expected upsert");
    return change.item;
  };
  const [old, later, latest] = [
    copyAt(nowS - 300),
    copyAt(nowS - 200, "K2"),
    copyAt(nowS - 100, "K3"),
  ];
  const feeds = (...copies: [string, TakItem][]): MissionsState => ({
    ...missions,
    contents: new Map(
      copies.map(([name, item]) => [name, { kind: "loaded", version: "1", items: [item] }]),
    ),
  });
  const pictureOf = (
    liveItems: TakItem[],
    loaded: MissionsState,
    extra: { replaying?: boolean; shown?: string[] } = {},
  ) =>
    workspacePicture({
      replaying: extra.replaying ?? false,
      replayItems: extra.replaying ? liveItems : undefined,
      selfUid: "me",
      liveItems,
      missions: loaded,
      shownMissions: new Set(extra.shown ?? []),
      activePlan: undefined,
    });

  test("a phone's change that came only through a feed beats the live copy", () => {
    const picture = pictureOf([old], feeds(["UAV", later]));
    expect(picture.currentItem(old.uid)).toBe(later);
  });

  test("the live copy stays when it is the later one", () => {
    expect(pictureOf([later], feeds(["UAV", old])).currentItem(old.uid)).toBe(later);
  });

  test("of two feeds' copies, the later; a shown feed or a hidden one makes no difference", () => {
    const loaded = feeds(["UAV", later], ["Other", latest]);
    expect(pictureOf([], loaded).currentItem(old.uid)).toBe(latest);
    expect(pictureOf([old], loaded, { shown: ["UAV"] }).currentItem(old.uid)).toBe(latest);
    expect(pictureOf([], feeds(["Other", latest], ["UAV", later])).currentItem(old.uid)).toBe(
      latest,
    );
  });

  test("a plan's draft is what the user is making, whatever TAK holds", () => {
    const draft = { event: old.event, basedOn: 1 };
    const picture = workspacePicture({
      replaying: false,
      replayItems: undefined,
      selfUid: "me",
      liveItems: [old],
      missions: feeds(["UAV", later]),
      shownMissions: new Set(),
      activePlan: { id: "p", name: "P", updated: 0, entries: [draft] },
    });
    expect(picture.currentItem(old.uid)?.draft).toBe(true);
  });

  test("a replayed moment shows the replayed copy", () => {
    const picture = pictureOf([old], feeds(["UAV", later]), { replaying: true });
    expect(picture.currentItem(old.uid)).toBe(old);
  });

  test("the map draws the later copy once it is selected, in place of the older one", () => {
    const picture = pictureOf([old], feeds(["UAV", later]));
    expect(mapItems(picture.items, picture.currentItem(old.uid))).toEqual([later]);
    expect(mapItems(picture.items, old)).toBe(picture.items);
  });
});
