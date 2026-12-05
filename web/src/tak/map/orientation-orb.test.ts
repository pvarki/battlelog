import { describe, expect, it } from "vitest";
import {
  angleAround,
  draggedBearing,
  normaliseBearing,
  settledBearing,
} from "./orientation-orb.ts";

describe("orientation orb", () => {
  it("keeps bearings in MapLibre's range", () => {
    expect(normaliseBearing(0)).toBe(0);
    expect(normaliseBearing(190)).toBe(-170);
    expect(normaliseBearing(-190)).toBe(170);
    expect(normaliseBearing(720 + 45)).toBe(45);
    expect(normaliseBearing(180)).toBe(180);
  });

  it("measures screen angles clockwise from up", () => {
    const centre = { x: 10, y: 10 };
    expect(angleAround(centre, { x: 10, y: 0 })).toBeCloseTo(0);
    expect(angleAround(centre, { x: 20, y: 10 })).toBeCloseTo(90);
    expect(angleAround(centre, { x: 0, y: 10 })).toBeCloseTo(-90);
  });

  it("turns north with the finger, as a dial", () => {
    // From the top of the ball to its right side: north turns a quarter clockwise.
    expect(draggedBearing(0, 0, 90)).toBe(-90);
    expect(draggedBearing(30, 90, 0)).toBe(120);
    // Across the bottom, where the screen angle jumps from 180 to -180.
    expect(draggedBearing(0, 170, -170)).toBe(-20);
  });

  it("snaps a release near north to north", () => {
    expect(settledBearing(5)).toBe(0);
    expect(settledBearing(-6)).toBe(0);
    expect(settledBearing(355)).toBe(0);
    expect(settledBearing(7)).toBe(7);
    expect(settledBearing(-90)).toBe(-90);
  });
});
