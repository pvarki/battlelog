import { expect, test } from "vitest";
import { DEFAULT_UNITS } from "../units.ts";
import { redXLabel } from "./redx.ts";

const trueDegrees = { ...DEFAULT_UNITS, northRef: "T" as const };

test("a Red X tells its bearing and range from me, then where it is", () => {
  expect(redXLabel([24.95, 60.18], [24.95, 60.17], "dd", trueDegrees)).toBe(
    "Red X · 0°T · 1.11 km · 60.18000°N 24.95000°E",
  );
});

test("without a position of my own a Red X only tells where it is", () => {
  expect(redXLabel([24.95, 60.18], undefined, "dd", DEFAULT_UNITS)).toBe(
    "Red X · 60.18000°N 24.95000°E",
  );
});

test("the readout follows the units setting", () => {
  expect(
    redXLabel([24.95, 60.18], [24.95, 60.17], "dd", { ...trueDegrees, distance: "nautical" }),
  ).toBe("Red X · 0°T · 0.60 NM · 60.18000°N 24.95000°E");
});
