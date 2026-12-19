import { expect, test } from "vitest";
import { addOptions, MAX_OPTIONS, optionsSummary } from "./options.ts";

test("entries over the limit are counted, not stored", () => {
  const full = Array.from({ length: MAX_OPTIONS - 1 }, (_, i) => String(i));
  const next = addOptions(full, "x\ny, z");
  expect(next.options).toHaveLength(MAX_OPTIONS);
  expect(next.dropped).toBe(2);
});

test("a long entry is cut to what the schema takes", () => {
  expect(addOptions([], "a".repeat(80)).options[0]).toHaveLength(60);
});

test("the summary counts what it leaves out", () => {
  expect(optionsSummary(["a", "b", "c", "d", "e"])).toBe("a, b, c, +2 more");
  expect(optionsSummary(["a"])).toBe("a");
});
