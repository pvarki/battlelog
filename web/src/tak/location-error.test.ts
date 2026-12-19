import { describe, expect, it } from "vitest";
import { ceOf, locationErrorCat, UNKNOWN_CE } from "./location-error.ts";

describe("location error", () => {
  it("categorises ce at ATAK's bounds", () => {
    expect([0, 6, 6.5, 15, 16, 30, 91, 92, 305, 305.5, 5000].map(locationErrorCat)).toEqual([
      "CAT1",
      "CAT1",
      "CAT2",
      "CAT2",
      "CAT3",
      "CAT3",
      "CAT4",
      "CAT5",
      "CAT5",
      "CAT6",
      "CAT6",
    ]);
  });

  it("treats TAK's unknown as no category", () => {
    expect(locationErrorCat(UNKNOWN_CE)).toBeUndefined();
    expect(locationErrorCat(Number.NaN)).toBeUndefined();
  });

  it("writes a ce that reads back as the same category", () => {
    for (const cat of ["CAT1", "CAT2", "CAT3", "CAT4", "CAT5", "CAT6"] as const)
      expect(locationErrorCat(ceOf(cat))).toBe(cat);
    expect(ceOf(undefined)).toBe(UNKNOWN_CE);
  });
});
