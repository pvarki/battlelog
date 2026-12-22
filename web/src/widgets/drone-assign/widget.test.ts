import { expect, test } from "vitest";
import { getWidget } from "../../dashboard/registry.ts";
import descriptor from "./widget.ts";

test("the dashboard discovers the assignment widget and keeps standard options", () => {
  expect(getWidget("drone-assign")).toBe(descriptor);
  const config = { title: "Kohdistus", showOnMobile: true };
  expect(descriptor.configSchema.parse(config)).toEqual(config);
});
