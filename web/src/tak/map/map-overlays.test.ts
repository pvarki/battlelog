import { expect, test } from "vitest";
import { BUILTIN_SOURCES, type MapSource } from "./basemaps.ts";
import {
  addOverlay,
  drawnOverlays,
  legacyOverlays,
  type MapOverlay,
  moveOverlay,
  validOverlays,
} from "./map-overlays.ts";

const source = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id) as MapSource;
const mercator = (id: string): MapSource => ({ ...source("osm"), id, label: id });
const list: MapOverlay[] = [
  { id: "a", opacity: 0.5, on: true },
  { id: "b", opacity: 0.6, on: true },
  { id: "c", opacity: 0.7, on: false },
];

test("the one overlay of earlier versions becomes the list", () => {
  expect(legacyOverlays("osm", 0.3)).toEqual([{ id: "osm", opacity: 0.3, on: true }]);
  expect(legacyOverlays("osm", "x")).toEqual([{ id: "osm", opacity: 0.6, on: true }]);
  expect(legacyOverlays(null, 0.3)).toEqual([]);
});

test("a malformed stored overlay is skipped", () => {
  expect(validOverlays([list[0], { id: "x" }, "y", null])).toEqual([list[0]]);
});

test("a new overlay goes on top; adding one already there switches it on", () => {
  expect(addOverlay(list, "d").map((o) => o.id)).toEqual(["d", "a", "b", "c"]);
  expect(addOverlay(list, "c")).toEqual([list[0], list[1], { ...list[2], on: true }]);
});

test("moving up and down swaps neighbours and stops at the ends", () => {
  expect(moveOverlay(list, "b", -1).map((o) => o.id)).toEqual(["b", "a", "c"]);
  expect(moveOverlay(list, "b", 1).map((o) => o.id)).toEqual(["a", "c", "b"]);
  expect(moveOverlay(list, "a", -1)).toEqual(list);
  expect(moveOverlay(list, "c", 1)).toEqual(list);
});

test("drawn bottom first: only switched-on, known maps in the background's projection", () => {
  const sources = [mercator("a"), mercator("b"), mercator("c"), source("osm")];
  const drawn = drawnOverlays(list, sources, source("osm"));
  expect(drawn.map((o) => [o.source.id, o.opacity])).toEqual([
    ["b", 0.6],
    ["a", 0.5],
  ]);
  expect(drawnOverlays(list, sources, source("topographic"))).toEqual([]);
  expect(drawnOverlays([{ id: "osm", opacity: 1, on: true }], sources, source("osm"))).toEqual([]);
});
