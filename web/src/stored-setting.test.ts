// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { readLike, useStoredSetting } from "./stored-setting.ts";

test("a stored value of the wrong kind reads as the default", () => {
  expect(readLike("{}", [])).toEqual([]);
  expect(readLike('[{"id":"a"}]', [])).toEqual([{ id: "a" }]);
  expect(readLike('"x"', 0.6)).toBe(0.6);
  expect(readLike("0.3", 0.6)).toBe(0.3);
  expect(readLike("{broken", false)).toBe(false);
  expect(readLike(undefined, "mgrs")).toBe("mgrs");
  expect(readLike('"osm"', null)).toBe("osm");
});

test("the stored value, not the default, is there on the first render", () => {
  localStorage.setItem("test.colour", JSON.stringify("#ff0000"));
  const Colour = () => useStoredSetting({ key: "test.colour", defaultValue: "#ffff00" })[0];
  expect(renderToString(createElement(Colour))).toBe("#ff0000");
});
