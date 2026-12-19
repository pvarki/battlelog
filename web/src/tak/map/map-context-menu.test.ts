import { expect, test } from "vitest";
import { nextFilled, panToFit, ringPlace } from "./map-context-menu.ts";

test("ring places go clockwise from the top", () => {
  expect(ringPlace(0, 8, 100)).toEqual({ x: 0, y: -100 });
  expect(ringPlace(2, 8, 100)).toEqual({ x: 100, y: 0 });
  expect(ringPlace(4, 8, 100)).toEqual({ x: 0, y: 100 });
  expect(ringPlace(6, 8, 100)).toEqual({ x: -100, y: 0 });
});

test("the map pans only as far as the ring needs to fit", () => {
  const size = { width: 400, height: 800 };
  expect(panToFit({ x: 200, y: 400 }, size, 120)).toEqual({ x: 0, y: 0 });
  expect(panToFit({ x: 20, y: 400 }, size, 120)).toEqual({ x: -100, y: 0 });
  expect(panToFit({ x: 390, y: 790 }, size, 120)).toEqual({ x: 110, y: 110 });
  // A map smaller than the ring can't be fixed by panning.
  expect(panToFit({ x: 20, y: 20 }, { width: 200, height: 200 }, 120)).toEqual({ x: 0, y: 0 });
});

test("arrow keys skip empty places and wrap around", () => {
  const filled = [true, false, true, false, false, false, true, false];
  expect(nextFilled(filled, 0, 1)).toBe(2);
  expect(nextFilled(filled, 0, -1)).toBe(6);
  expect(nextFilled(filled, 6, 1)).toBe(0);
  expect(nextFilled([false, true], 1, 1)).toBe(1);
});
