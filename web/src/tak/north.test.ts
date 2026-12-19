import { expect, test } from "vitest";
import type { Position } from "./cot.ts";
import {
  declination,
  formatBearing,
  formatDegrees,
  fromTrue,
  gridConvergence,
  toTrue,
} from "./north.ts";

const YEAR_MS = 365 * 24 * 3600 * 1000;
const decimalYear = (year: number) =>
  new Date(Date.UTC(Math.floor(year), 0, 1) + (year % 1) * YEAR_MS);

// NOAA's WMM2025 test values (WMM2025_TEST_VALUES.txt from NCEI), at zero height.
const NOAA_TEST_VALUES: [year: number, lat: number, lon: number, declination: number][] = [
  [2025.0, 80, 0, 1.28],
  [2025.0, 0, 120, -0.16],
  [2025.0, -80, 240, 68.78],
  [2027.5, 80, 0, 2.59],
  [2027.5, 0, 120, -0.24],
  [2027.5, -80, 240, 68.49],
];

test.each(NOAA_TEST_VALUES)(
  "WMM2025 declination at %f, %f°N %f°E is NOAA's",
  (year, lat, lon, d) => {
    expect(declination([lon, lat], decimalYear(year))).toBeCloseTo(d, 2);
  },
);

const HELSINKI: Position = [24.9384, 60.1699];
const ROVANIEMI: Position = [25.7294, 66.5039];

// A sanity check that Finland comes out right: these are the library's own values for
// 2027-01-01, not NOAA's (its calculator needs a registered key); NOAA's test values above are the real check.
test("magnetic north is east of true north in Finland, more so up north", () => {
  const when = decimalYear(2027);
  expect(Math.abs(declination(HELSINKI, when) - 10.51)).toBeLessThan(0.5);
  expect(Math.abs(declination(ROVANIEMI, when) - 13.5)).toBeLessThan(0.5);
});

/** Convergence on the sphere: close enough to check the ellipsoidal one to a hundredth of a degree. */
const sphericalConvergence = ([lon, lat]: Position, centralMeridian: number) =>
  (Math.atan(
    Math.tan(((lon - centralMeridian) * Math.PI) / 180) * Math.sin((lat * Math.PI) / 180),
  ) *
    180) /
  Math.PI;

test("grid north turns towards the zone's central meridian", () => {
  expect(gridConvergence(HELSINKI)).toBeCloseTo(sphericalConvergence(HELSINKI, 27), 2);
  expect(gridConvergence(ROVANIEMI)).toBeCloseTo(sphericalConvergence(ROVANIEMI, 27), 2);
  expect(gridConvergence([27, 64])).toBeCloseTo(0, 6);
  expect(gridConvergence([28, 64])).toBeGreaterThan(0);
});

test("grid north follows MGRS's zones, Norway's wide 32V included", () => {
  const bergen: Position = [5.3, 60.4];
  expect(gridConvergence(bergen)).toBeCloseTo(sphericalConvergence(bergen, 9), 2);
});

test("a true bearing converts to each north and back", () => {
  const when = decimalYear(2027);
  for (const ref of ["T", "M", "G"] as const) {
    const shown = fromTrue(5, ref, ROVANIEMI, when);
    expect(toTrue(shown, ref, ROVANIEMI, when)).toBeCloseTo(5, 9);
  }
  expect(fromTrue(5, "M", ROVANIEMI, when)).toBeCloseTo(360 + 5 - 13.5, 1);
  expect(fromTrue(5, "T", ROVANIEMI, when)).toBe(5);
});

test("bearings read in degrees and Finnish 6000 mils with their north, wrapping at north", () => {
  const at: Position = [27, 0];
  expect(formatBearing(45, "T", at)).toBe("45°T · 07-50 mils");
  expect(formatBearing(359.9, "T", at)).toBe("0°T · 59-98 mils");
  expect(formatBearing(359.99, "T", at)).toBe("0°T · 00-00 mils");
  expect(formatBearing(270, "G", at)).toBe("270°G · 45-00 mils");
  expect(formatDegrees(359.7, "T", at)).toBe("0°T");
  expect(formatDegrees(45, "M", HELSINKI)).toBe(`${Math.round(45 - declination(HELSINKI))}°M`);
});
