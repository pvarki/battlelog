import { expect, test } from "vitest";
import { BUILTIN_SOURCES, DEFAULT_BASEMAP } from "./basemaps.ts";

test("maps start on MML's plain background map, where markers stand out", () => {
  expect(DEFAULT_BASEMAP).toBe("background");
  // First too: the map widget's config describes the default as the first map.
  expect(BUILTIN_SOURCES[0]?.id).toBe(DEFAULT_BASEMAP);
  expect(BUILTIN_SOURCES[0]?.label).toBe("MML background");
});
