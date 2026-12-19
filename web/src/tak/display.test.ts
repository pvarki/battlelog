import { describe, expect, it } from "vitest";
import {
  isBrightness,
  isDensity,
  nextBrightness,
  RASTER_PAINT,
  resolveDensity,
} from "./display.ts";

describe("map brightness", () => {
  it("cycles Day, Dim, Night and back", () => {
    expect(nextBrightness("day")).toBe("dim");
    expect(nextBrightness("dim")).toBe("night");
    expect(nextBrightness("night")).toBe("day");
  });

  it("darkens step by step and drains colour only at night", () => {
    expect(RASTER_PAINT.day["raster-brightness-max"]).toBe(1);
    expect(RASTER_PAINT.dim["raster-brightness-max"]).toBeLessThan(1);
    expect(RASTER_PAINT.night["raster-brightness-max"]).toBeLessThan(
      RASTER_PAINT.dim["raster-brightness-max"],
    );
    expect(RASTER_PAINT.dim["raster-saturation"]).toBe(0);
    expect(RASTER_PAINT.night["raster-saturation"]).toBeLessThan(0);
  });

  it("refuses a stored value it doesn't know", () => {
    expect(isBrightness("night")).toBe(true);
    expect(isBrightness(true)).toBe(false);
    expect(isBrightness("dark")).toBe(false);
  });
});

describe("density", () => {
  it("follows the pointer when automatic", () => {
    expect(resolveDensity("auto", true)).toBe("touch");
    expect(resolveDensity("auto", false)).toBe("compact");
  });

  it("keeps a chosen size on any pointer", () => {
    expect(resolveDensity("touch", false)).toBe("touch");
    expect(resolveDensity("compact", true)).toBe("compact");
  });

  it("refuses a stored value it doesn't know", () => {
    expect(isDensity("auto")).toBe(true);
    expect(isDensity("large")).toBe(false);
  });
});
