import { expect, test } from "vitest";
import { viewToOpen, withOpened } from "./recent.ts";

test("reopening moves a view to the front without duplicating it, capped at six", () => {
  expect(withOpened(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
  expect(withOpened(["1", "2", "3", "4", "5", "6"], "7")).toEqual(["7", "1", "2", "3", "4", "5"]);
});

test("Views opens the most recent view that still exists, else the first by name", () => {
  const views = [
    { id: "b", name: "Sää" },
    { id: "a", name: "Ops/Triage" },
  ];
  expect(viewToOpen(views, ["gone", "b", "a"])?.id).toBe("b");
  expect(viewToOpen(views, [])?.id).toBe("a");
  expect(viewToOpen([], ["b"])).toBeUndefined();
});
