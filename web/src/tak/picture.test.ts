// @vitest-environment happy-dom
import { expect, test } from "vitest";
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
