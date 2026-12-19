import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import {
  canHaveRings,
  cardPlacement,
  defaultRingsLook,
  isValidLook,
  lookOf,
  ringsInput,
} from "./rings-look.ts";

const point = (extra: Partial<TakItem> = {}): TakItem => ({
  uid: "x",
  type: "a-h-G",
  time: 0,
  stale: 0,
  geometry: { type: "Point", coordinates: [25, 60] },
  event: {} as TakItem["event"],
  ...extra,
});

test("rings follow the item only while the card says so", () => {
  const anchor = { uid: "tank", type: "a-h-G" };
  const look = defaultRingsLook("Range rings 1");
  const following = ringsInput("rings", look, [25, 60], "M", anchor);
  expect(following).toMatchObject({ kind: "rings", spacing: 500, count: 3, anchor });
  expect(ringsInput("rings", { ...look, follow: false }, [25, 60], "M", anchor).anchor).toBe(
    undefined,
  );
});

test("a bullseye's rings split its radius, its edge being the last", () => {
  const look = { ...defaultRingsLook("SILTA", "bullseye"), radius: 1000, count: 2 };
  expect(ringsInput("bullseye", look, [25, 60], "M", undefined)).toMatchObject({
    radius: 1000,
    rings: { spacing: 500, count: 2 },
  });
  expect(ringsInput("bullseye", { ...look, count: 0 }, [25, 60], "M", undefined)).toMatchObject({
    rings: undefined,
  });
});

test("the card reopens on rings as they were drawn", () => {
  const rings = point({
    type: "u-r-b-c-c",
    callsign: "Range rings 2",
    rangeRings: [250, 500],
    stroke: { color: "#ff0000", opacity: 1 },
    labelsOn: false,
    anchorUid: "tank",
  });
  expect(lookOf(rings)).toMatchObject({
    name: "Range rings 2",
    count: 2,
    spacing: 250,
    color: "#ff0000",
    labelsOn: false,
    follow: true,
  });
  const bullseye = point({
    type: "u-r-b-bullseye",
    callsign: "SILTA",
    bullseye: { radius: 1500, mils: true, edgeToCenter: true, rings: { spacing: 500, count: 3 } },
  });
  expect(lookOf(bullseye)).toMatchObject({
    radius: 1500,
    mils: true,
    edgeToCenter: true,
    count: 3,
    follow: false,
  });
});

test("only plain points take rings, and a look needs a name and a size", () => {
  expect(canHaveRings(point())).toBe(true);
  expect(canHaveRings(point({ rangeRings: [100] }))).toBe(false);
  expect(
    canHaveRings(
      point({
        geometry: {
          type: "LineString",
          coordinates: [
            [25, 60],
            [26, 60],
          ],
        },
      }),
    ),
  ).toBe(false);
  expect(isValidLook("rings", defaultRingsLook(""))).toBe(false);
  expect(isValidLook("rings", { ...defaultRingsLook("R"), count: 0 })).toBe(false);
  expect(isValidLook("bullseye", { ...defaultRingsLook("B", "bullseye"), count: 0 })).toBe(true);
});

test("the card sits right of its point, left of it near the edge, and inside the map", () => {
  expect(cardPlacement([100, 300], [320, 200], [1200, 800])).toEqual({ left: 124, top: 200 });
  expect(cardPlacement([1100, 300], [320, 200], [1200, 800])).toEqual({ left: 756, top: 200 });
  expect(cardPlacement([600, 20], [320, 200], [1200, 800]).top).toBe(8);
});
