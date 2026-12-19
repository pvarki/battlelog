import { expect, test } from "vitest";
import descriptor from "./widget.ts";

test("defaultConfig validates against configSchema", () => {
  expect(descriptor.configSchema.safeParse(descriptor.defaultConfig).success).toBe(true);
});

test("empty config (pre-config instances) stays empty", () => {
  expect(descriptor.configSchema.parse({})).toEqual({});
});

test("an unknown key is rejected", () => {
  expect(descriptor.configSchema.safeParse({ mission: "x" }).success).toBe(false);
});
