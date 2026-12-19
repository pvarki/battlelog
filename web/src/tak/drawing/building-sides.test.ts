// @vitest-environment happy-dom
import { expect, test } from "vitest";
import type { Position } from "../cot.ts";
import { tacticalOverlayColors } from "../map/layers.ts";
import {
  frontFacing,
  isNorthAligned,
  nearestEdge,
  rotated,
  setFront,
  setTacticalOverlay,
  sidesOf,
  withFront,
} from "./building-sides.ts";

// Counter-clockwise from the south-west corner: the first edge is the south wall.
const building: Position[] = [
  [22.0, 60.0],
  [22.002, 60.0],
  [22.002, 60.001],
  [22.0, 60.001],
];
const ring = (corners: Position[]) => [...corners, corners[0] as Position];

test("choosing another front lists the corners from it, keeping their order round the building", () => {
  expect(frontFacing(building)).toBe("south");
  expect(frontFacing(withFront(building, 1))).toBe("east");
  expect(frontFacing(withFront(building, 2))).toBe("north");
  expect(withFront(building, 4)).toEqual(building);
  // East wall in front, walls east, north, west, south: facing east from the back, red is the north wall.
  expect(tacticalOverlayColors(ring(withFront(building, 1)))).toEqual([
    "#ffffff",
    "#ff0000",
    "#000000",
    "#00ff00",
  ]);
});

test("turning the building keeps its front edge first and its shape", () => {
  expect(isNorthAligned(building)).toBe(true);
  const turned = rotated(building, 90);
  expect(isNorthAligned(turned)).toBe(true);
  expect(frontFacing(turned)).toBe("west");
  expect(frontFacing(rotated(building, 45))).toBe("south-west");
  expect(isNorthAligned(rotated(building, 30))).toBe(false);
  const back = rotated(turned, -90);
  back.forEach((p, i) => {
    expect(p[0]).toBeCloseTo((building[i] as Position)[0], 9);
    expect(p[1]).toBeCloseTo((building[i] as Position)[1], 9);
  });
});

const detail = (xml: string) =>
  new DOMParser().parseFromString(`<detail>${xml}</detail>`, "application/xml").documentElement;
const serializeChildren = (d: Element) =>
  Array.from(d.childNodes)
    .map((n) => new XMLSerializer().serializeToString(n))
    .join("");

test("the overlay is written as ATAK's <tog enabled>, and switching it off keeps the element", () => {
  const d = detail('<link point="60,22"/><strokeColor value="-1"/>');
  setTacticalOverlay(d, false);
  expect(serializeChildren(d)).not.toContain("tog");
  setTacticalOverlay(d, true);
  expect(serializeChildren(d)).toContain('<tog enabled="1"/>');
  setTacticalOverlay(d, false);
  expect(serializeChildren(d)).toContain('<tog enabled="0"/>');
});

test("a new front reorders the corner links where they stood", () => {
  const d = detail(
    '<contact callsign="Talo"/><link point="1,1"/><link point="2,2"/><link point="3,3"/><link point="4,4"/><archive/>',
  );
  setFront(d, 3);
  expect(serializeChildren(d)).toBe(
    '<contact callsign="Talo"/><link point="4,4"/><link point="1,1"/><link point="2,2"/><link point="3,3"/><archive/>',
  );
});

test("each drawn edge is named by the side it is once another edge is the front", () => {
  expect(sidesOf(building, 0)).toEqual(["front", "left", "back", "right"]);
  expect(sidesOf(building, 1)).toEqual(["right", "front", "left", "back"]);
  expect(sidesOf(building, 2)).toEqual(["back", "right", "front", "left"]);
});

test("a click picks the nearest edge within reach, and none further off", () => {
  const square: [number, number][] = [
    [0, 100],
    [100, 100],
    [100, 0],
    [0, 0],
  ];
  expect(nearestEdge(square, [50, 95], 10)).toBe(0);
  expect(nearestEdge(square, [104, 40], 10)).toBe(1);
  expect(nearestEdge(square, [3, 30], 10)).toBe(3);
  expect(nearestEdge(square, [50, 50], 10)).toBeUndefined();
});
