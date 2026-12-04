import { expect, test } from "vitest";
import { getWidget } from "../../dashboard/registry.ts";
import descriptor from "./widget.ts";

test("the dashboard discovers Drone weather and preserves standard widget options", () => {
  expect(getWidget("drone-weather")).toBe(descriptor);
  expect(descriptor.configSchema.parse({})).toEqual({ windLevel: "10m" });
  const config = { title: "Weather", showOnMobile: true, geoid: "-10015897", windLevel: "100m" };
  expect(descriptor.configSchema.parse(config)).toEqual(config);
});

test("settings accept only published locations and heights", () => {
  expect(descriptor.configSchema.safeParse({ geoid: "unknown" }).success).toBe(false);
  expect(descriptor.configSchema.safeParse({ windLevel: "30m" }).success).toBe(false);
});
