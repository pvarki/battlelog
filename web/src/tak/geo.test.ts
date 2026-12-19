import { expect, test } from "vitest";
import type { Position } from "./cot.ts";
import { area, bearing, destination, distance, formatDistance } from "./geo.ts";

// GeographicLib's figure for the WGS84 ellipsoid's surface.
const WGS84_AREA_M2 = 510_065_621.724e6;

test("an octant of the ellipsoid is an eighth of its surface", () => {
  const octant = area([
    [0, 0],
    [90, 0],
    [0, 90],
  ]);
  expect(octant / (WGS84_AREA_M2 / 8)).toBeCloseTo(1, 9);
});

const A = 6_378_137;
const E2 = (1 / 298.257223563) * (2 - 1 / 298.257223563);
const RAD = Math.PI / 180;
/** The WGS84 area between the equator and `lat`, per radian of longitude (Snyder's q × a²/2), in closed form. */
const zoneArea = (lat: number) => {
  const s = Math.sin(lat * RAD);
  const e = Math.sqrt(E2);
  return ((A ** 2 * (1 - E2)) / 2) * (s / (1 - E2 * s * s) + Math.atanh(e * s) / e);
};

test("a cell near Helsinki has its WGS84 area, in either winding, closed or not", () => {
  const size = 0.1;
  const cell: Position[] = [
    [25, 60],
    [25 + size, 60],
    [25 + size, 60 + size],
    [25, 60 + size],
  ];
  // A sphere makes this 0.5 % small.
  const exact = size * RAD * (zoneArea(60 + size) - zoneArea(60));
  expect(area(cell) / exact).toBeCloseTo(1, 6);
  expect(area([...cell].reverse())).toBeCloseTo(area(cell), 3);
  expect(area([...cell, cell[0] as Position])).toBeCloseTo(area(cell), 3);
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
