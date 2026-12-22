import { expect, test } from "vitest";
import { getWidget } from "../../dashboard/registry.ts";
import descriptor from "./widget.ts";

test("the dashboard discovers the mission widget; it shows both parts unless told otherwise", () => {
  expect(getWidget("drone-mission")).toBe(descriptor);
  expect(descriptor.configSchema.parse({})).toEqual({ show: "both" });
  expect(descriptor.configSchema.parse({ title: "Raportti", show: "report" })).toEqual({
    title: "Raportti",
    show: "report",
  });
  expect(descriptor.configSchema.safeParse({ show: "map" }).success).toBe(false);
});
