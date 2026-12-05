import { describe, expect, it } from "vitest";
import {
  angleAround,
  draggedBearing,
  draggedPitch,
  dragKind,
  normaliseBearing,
  orientationText,
  settledBearing,
  settledPitch,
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

  it("tells assistive tech about the tilt, not only north", () => {
    expect(orientationText(0, 0)).toBe("North up");
    expect(orientationText(90, 0)).toBe("North at 90°");
    expect(orientationText(0, 40)).toBe("North up, tilted 40°");
  });

  it("tilts on an up/down drag through the ball's middle, turns otherwise", () => {
    const centre = { x: 0, y: 0 };
    const r = 26;
    // Up from the centre, or down from the top: rolling the ball.
    expect(dragKind(centre, r, { x: 0, y: 0 }, { x: 1, y: -8 })).toBe("tilt");
    expect(dragKind(centre, r, { x: 2, y: -20 }, { x: 2, y: -10 })).toBe("tilt");
    // Sideways across the top is a turn round the ball.
    expect(dragKind(centre, r, { x: 0, y: -20 }, { x: 8, y: -20 })).toBe("turn");
    // Up or down at the side is a turn too: it goes round the ball there.
    expect(dragKind(centre, r, { x: 20, y: 0 }, { x: 20, y: -8 })).toBe("turn");
    // Diagonal through the middle is not clearly a tilt.
    expect(dragKind(centre, r, { x: 0, y: 0 }, { x: 6, y: -8 })).toBe("turn");
  });

  it("tips the map back as the finger goes up, never past level", () => {
    expect(draggedPitch(0, 100, 70)).toBe(30);
    expect(draggedPitch(40, 100, 120)).toBe(20);
    expect(draggedPitch(10, 100, 150)).toBe(0);
  });

  it("snaps a release near level to level", () => {
    expect(settledPitch(5)).toBe(0);
    expect(settledPitch(6)).toBe(0);
    expect(settledPitch(7)).toBe(7);
  });
});
