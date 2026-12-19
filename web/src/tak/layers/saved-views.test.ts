import { expect, test } from "vitest";
import { BUILTIN_SOURCES } from "../map/basemaps.ts";
import { describeView, nextViewName, type SavedView, validViews } from "./saved-views.ts";

const view: SavedView = {
  id: "1",
  name: "Silta",
  centre: [24.46, 60.99],
  zoom: 14.4,
  bearing: 0,
  pitch: 0,
  basemap: "osm",
};

test("a saved view reads as its map, zoom and place", () => {
  expect(describeView(view, BUILTIN_SOURCES, "dd")).toMatch(/^OpenStreetMap · zoom 14 · /);
  expect(describeView({ ...view, basemap: "gone" }, BUILTIN_SOURCES, "dd")).toMatch(
    /^Map no longer here · /,
  );
});

test("new views are numbered past the names already taken", () => {
  expect(nextViewName([])).toBe("View 1");
  expect(nextViewName([{ ...view, name: "View 2" }])).toBe("View 3");
});

test("a malformed stored view is skipped", () => {
  expect(validViews([view, { ...view, centre: [1] }, { ...view, centre: [24, 91] }, null])).toEqual(
    [view],
  );
});
