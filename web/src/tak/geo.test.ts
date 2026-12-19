import { expect, test } from "vitest";
import type { Position } from "./cot.ts";
import { area, bearing, destination, distance, formatDistance } from "./geo.ts";

const EARTH_RADIUS_M = 6_371_008.8;

test("an octant of the sphere is an eighth of its surface", () => {
  const octant = area([
    [0, 0],
    [90, 0],
    [0, 90],
  ]);
  expect(octant / ((4 * Math.PI * EARTH_RADIUS_M ** 2) / 8)).toBeCloseTo(1, 9);
});

test("a square kilometre near Helsinki, in either winding, closed or not", () => {
  const north = 1 / 111.195;
  const east = north / Math.cos((60 * Math.PI) / 180);
  const square: Position[] = [
    [25, 60],
    [25 + east, 60],
    [25 + east, 60 + north],
    [25, 60 + north],
  ];
  expect(area(square) / 1e6).toBeCloseTo(1, 2);
  expect(area([...square].reverse())).toBeCloseTo(area(square), 3);
  expect(area([...square, square[0] as Position])).toBeCloseTo(area(square), 3);
});

test("fewer than three points enclose nothing", () => {
  expect(area([])).toBe(0);
  expect(
    area([
      [25, 60],
      [26, 61],
    ]),
  ).toBeCloseTo(0, 3);
});

test("distances read like ATAK's measurement labels", () => {
  expect(formatDistance(250.4)).toBe("250 m");
  expect(formatDistance(1234)).toBe("1.23 km");
  expect(formatDistance(12_345)).toBe("12.3 km");
});

// Vincenty (1975)'s own worked example, Flinders Peak to Buninyong: 54 972.271 m at 306°52′05.37″.
const flinders: Position = [144 + 25 / 60 + 29.5244 / 3600, -(37 + 57 / 60 + 3.7203 / 3600)];
const buninyong: Position = [143 + 55 / 60 + 35.3839 / 3600, -(37 + 39 / 60 + 10.1561 / 3600)];
const flindersBearing = 306 + 52 / 60 + 5.37 / 3600;

test("distance and bearing are WGS84 geodesics, as ATAK measures them", () => {
  expect(distance(flinders, buninyong)).toBeCloseTo(54_972.271, 2);
  expect(bearing(flinders, buninyong)).toBeCloseTo(flindersBearing, 4);
});

test("destination lands where the geodesic goes", () => {
  const [lon, lat] = destination(flinders, 54_972.271, flindersBearing);
  expect(lon).toBeCloseTo(buninyong[0], 7);
  expect(lat).toBeCloseTo(buninyong[1], 7);
});

test("coincident and antipodal points don't break", () => {
  expect(distance([25, 60], [25, 60])).toBe(0);
  expect(distance([0, 0], [180, 0])).toBeCloseTo(20_015_000, -4);
});
