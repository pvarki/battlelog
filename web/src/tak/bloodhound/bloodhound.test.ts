// @vitest-environment happy-dom
import { expect, test } from "vitest";
import {
  etaBand,
  fitName,
  formatEta,
  formatRelative,
  gotoWaypoint,
  LINE_COLORS,
  lineColor,
  readout,
} from "./bloodhound.ts";

test("ETA bands follow ATAK: green above 3 min or unknown, yellow to 1 min, red at or below", () => {
  expect(etaBand(undefined)).toBe("outer");
  expect(etaBand(181)).toBe("outer");
  expect(etaBand(180)).toBe("middle");
  expect(etaBand(61)).toBe("middle");
  expect(etaBand(60)).toBe("inner");
  expect(etaBand(0)).toBe("inner");
});

test("within 6 min the line blinks black on one tick in nine", () => {
  expect(lineColor(360, 0)).toBe(LINE_COLORS.flash);
  expect(lineColor(360, 1)).toBe(LINE_COLORS.outer);
  expect(lineColor(120, 1)).toBe(LINE_COLORS.middle);
  expect(lineColor(30, 9)).toBe(LINE_COLORS.flash);
  expect(lineColor(30, 10)).toBe(LINE_COLORS.inner);
  expect(lineColor(361, 0)).toBe(LINE_COLORS.outer);
  expect(lineColor(undefined, 0)).toBe(LINE_COLORS.outer);
});

test("readout: range, bearing, relative bearing against heading, ETA from speed", () => {
  // About 1115 m due north on the WGS84 ellipsoid at 64° N.
  const r = readout({ position: [25, 64], speed: 10, course: 90 }, [25, 64.01]);
  expect(r.range).toBeCloseTo(1114.8, 0);
  expect(r.bearing).toBeCloseTo(0, 5);
  expect(r.relative).toBeCloseTo(270, 5);
  expect(r.eta).toBeCloseTo(111.5, 1);
});

test("without heading or while still, no relative bearing and no ETA", () => {
  const r = readout({ position: [25, 64], speed: 0 }, [25, 64.01]);
  expect(r.relative).toBeUndefined();
  expect(r.eta).toBeUndefined();
});

test("HUD formats as ATAK's", () => {
  expect(formatEta(undefined)).toBe("---");
  expect(formatEta(65.9)).toBe("01:05");
  expect(formatEta(3725)).toBe("01:02:05");
  expect(formatRelative(5.4)).toBe("005°R");
  expect(formatRelative(359.7)).toBe("000°R");
  expect(fitName("Short")).toBe("Short");
  expect(fitName("A very long target name here")).toBe("A very long targe...");
});

test("a map tap makes a local GOTO waypoint", () => {
  expect(gotoWaypoint([25, 64])).toMatchObject({
    type: "b-m-p-w-GOTO",
    callsign: "GOTO",
    geometry: { type: "Point", coordinates: [25, 64] },
  });
});
