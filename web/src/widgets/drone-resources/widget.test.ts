import { expect, test } from "vitest";
import { getWidget } from "../../dashboard/registry.ts";
import descriptor from "./widget.ts";

test("the dashboard discovers the resources widget; it works as added", () => {
  expect(getWidget("drone-resources")).toBe(descriptor);
  expect(descriptor.configSchema.parse({ title: "Resurssit" })).toEqual({ title: "Resurssit" });
  expect(descriptor.configSchema.safeParse({ types: "drone" }).success).toBe(false);
  expect(descriptor.needsSetup).toBe(false);
});
