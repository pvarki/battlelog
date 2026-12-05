import { describe, expect, it } from "vitest";
import { BALL, ballPaths, project } from "./orb-ball.ts";

const NORTH = { east: 0, north: 1, up: 0 };
const UP = { east: 0, north: 0, up: 1 };
const close = (p: { x: number; y: number; z: number }, x: number, y: number, z: number) => {
  expect(p.x).toBeCloseTo(x);
  expect(p.y).toBeCloseTo(y);
  expect(p.z).toBeCloseTo(z);
};

describe("orientation ball", () => {
  it("looks straight down on a level, north-up map", () => {
    close(project(UP, 0, 0), 0, 0, 1);
    close(project(NORTH, 0, 0), 0, -1, 0);
  });

  it("swings north round as the map turns", () => {
    // Facing east, north is on the left; facing south, at the bottom.
    close(project(NORTH, 90, 0), -1, 0, 0);
    close(project(NORTH, 180, 0), 0, 1, 0);
  });

  it("rolls its top away as the map tilts", () => {
    // Tilted 60°: the top rises toward the rim and the far horizon goes round the back.
    close(project(UP, 0, 60), 0, -Math.sin(Math.PI / 3), 0.5);
    expect(project(NORTH, 0, 60).z).toBeLessThan(0);
    // The near horizon comes round the front.
    expect(project({ east: 0, north: -1, up: 0 }, 0, 60).z).toBeGreaterThan(0);
  });

  it("shows its underside only when tilted", () => {
    expect(ballPaths(30, 0).ground).toBe("");
    expect(ballPaths(30, 45).ground).not.toBe("");
  });

  it("points the needle north from the top, its tail south, on a level map", () => {
    const { north, tail, label } = ballPaths(0, 0);
    expect(north.endsWith(`L${BALL.cx} ${BALL.cy}`)).toBe(true);
    expect(tail.endsWith(`L${BALL.cx} ${BALL.cy}`)).toBe(true);
    const firstY = (d: string) => Number(/^M[\d.]+ ([\d.]+)/.exec(d)?.[1]);
    expect(firstY(north)).toBeLessThan(BALL.cy);
    expect(firstY(tail)).toBeGreaterThan(BALL.cy);
    // The N sits beyond the needle's tip, nearer the rim.
    expect(label.y).toBeLessThan(firstY(north));
    expect(label.opacity).toBe(1);
  });

  it("hides what has gone round the back", () => {
    // Tilted 60°, the needle's lower 60° is round the back: it shows from the silhouette up.
    const points = (d: string) => d.split(/[ML]/).filter(Boolean).length;
    const { north, label } = ballPaths(0, 60);
    expect(points(north)).toBeLessThan(points(ballPaths(0, 0).north));
    expect(points(ballPaths(0, 60).tail)).toBe(points(ballPaths(0, 0).tail));
    expect(label.opacity).toBe(0);
  });
});
