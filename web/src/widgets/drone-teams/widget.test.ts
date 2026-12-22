import { expect, test } from "vitest";
import { getWidget } from "../../dashboard/registry.ts";
import descriptor from "./widget.ts";

test("the dashboard discovers the teams widget; it works as added", () => {
  expect(getWidget("drone-teams")).toBe(descriptor);
  expect(descriptor.configSchema.parse({ title: "Tiimit" })).toEqual({ title: "Tiimit" });
  expect(descriptor.needsSetup).toBe(false);
});
