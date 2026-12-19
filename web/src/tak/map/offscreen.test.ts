import { expect, test } from "vitest";
import type { TakItem } from "../cot.ts";
import { edgePoint, indicatorTargets, spread } from "./offscreen.ts";

const none = { top: 0, right: 0, bottom: 0, left: 0 };

test("a point in view gets no indicator", () => {
  expect(edgePoint([50, 50], 100, 100, none)).toBeUndefined();
});

test("a point off screen sits where the line from the centre leaves the view", () => {
  expect(edgePoint([300, 50], 100, 100, none)).toEqual({ x: 100, y: 50, angle: 90 });
  expect(edgePoint([50, -100], 100, 100, none)).toEqual({ x: 50, y: 0, angle: 0 });
  const corner = edgePoint([-50, 150], 100, 100, { top: 0, right: 0, bottom: 10, left: 10 });
  expect(corner?.x).toBeCloseTo(10);
  expect(corner?.y).toBeCloseTo(90);
  expect(corner?.angle).toBeCloseTo(225);
});

const item = (uid: string, position: [number, number], extra: Partial<TakItem> = {}) =>
  ({
    uid,
    type: "a-f-G-U-C",
    geometry: { type: "Point", coordinates: position },
    time: 0,
    stale: 1,
    ...extra,
  }) as TakItem;

test("my team, alerts and the Bloodhound target get indicators, the rest don't", () => {
  const centre: [number, number] = [25, 61];
  const items = [
    item("mate", [25.05, 61], { team: "Cyan" }),
    item("far-mate", [26, 61], { team: "Cyan" }),
    item("other-team", [25.05, 61], { team: "Red" }),
    item("marker", [25.05, 61]),
    item("alert", [25.05, 61], {
      type: "b-a-o-tbl",
      emergency: { kind: "911 Alert", from: "SUSI-2" },
    } as Partial<TakItem>),
    item("hound", [27, 61]),
    item("me", [25.01, 61], { team: "Cyan" }),
  ];
  const uids = indicatorTargets({
    items,
    team: "Cyan",
    selfUid: "me",
    houndUid: "hound",
    centre,
    now: 0,
  }).map((i) => i.uid);
  expect(uids).toEqual(["mate", "alert", "hound"]);
});

test("labels that would overlap are stacked toward the middle", () => {
  const top = spread(
    [
      { x: 100, y: 10 },
      { x: 110, y: 12 },
      { x: 400, y: 10 },
    ],
    500,
  );
  expect(top.map((l) => l.y)).toEqual([10, 36, 10]);
  expect(
    spread(
      [
        { x: 0, y: 490 },
        { x: 0, y: 490 },
      ],
      500,
    ).map((l) => l.y),
  ).toEqual([490, 466]);
});
