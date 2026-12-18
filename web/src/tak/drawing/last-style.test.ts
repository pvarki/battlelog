import { expect, test } from "vitest";
import { DEFAULT_LAST_STYLE, lastStyleOf } from "./last-style.ts";

test("a stored style is used as it is", () => {
  const style = { stroke: "#ff0000", fillOpacity: 0.5, strokeWeight: 6, strokeStyle: "dashed" };
  expect(lastStyleOf(style)).toEqual(style);
});

test("fields that don't fit fall back one by one", () => {
  expect(
    lastStyleOf({ stroke: "red", fillOpacity: 3, strokeWeight: 6, strokeStyle: "wavy" }),
  ).toEqual({ ...DEFAULT_LAST_STYLE, strokeWeight: 6 });
  expect(lastStyleOf({})).toEqual(DEFAULT_LAST_STYLE);
});
