import { expect, test } from "vitest";
import type { Position } from "./cot.ts";
import { declination } from "./north.ts";
import { DEFAULT_UNITS, formatBearingIn, formatRange, type Units } from "./units.ts";

test("metric ranges read like ATAK's measurement labels", () => {
  expect(formatRange(250.4)).toBe("250 m");
  expect(formatRange(1234)).toBe("1.23 km");
  expect(formatRange(12_345)).toBe("12.3 km");
});

test("imperial ranges are feet up to a mile, then miles; nautical ones always nautical miles", () => {
  expect(formatRange(100, "imperial")).toBe("328 ft");
  expect(formatRange(1609, "imperial")).toBe("5279 ft");
  expect(formatRange(3218.688, "imperial")).toBe("2.00 mi");
  expect(formatRange(926, "nautical")).toBe("0.50 NM");
  expect(formatRange(18_520 * 2, "nautical")).toBe("20.0 NM");
});

const HELSINKI: Position = [24.94, 60.17];
const trueDegrees: Units = { northRef: "T", angle: "degrees", distance: "metric" };

test("bearings read in degrees or Finnish 6000 mils with their north, wrapping at north", () => {
  const at: Position = [27, 0];
  expect(formatBearingIn(45, trueDegrees, at)).toBe("45°T");
  expect(formatBearingIn(359.7, trueDegrees, at)).toBe("0°T");
  const trueMils: Units = { ...trueDegrees, angle: "mils" };
  expect(formatBearingIn(45, trueMils, at)).toBe("07-50 T");
  expect(formatBearingIn(359.99, trueMils, at)).toBe("00-00 T");
  expect(formatBearingIn(270, { ...trueMils, northRef: "G" }, at)).toBe("45-00 G");
  expect(formatBearingIn(45, DEFAULT_UNITS, HELSINKI)).toBe(
    `${Math.round(45 - declination(HELSINKI))}°M`,
  );
});
