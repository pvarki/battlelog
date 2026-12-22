import { expect, test } from "vitest";
import { getWidget } from "../../dashboard/registry.ts";
import descriptor from "./widget.ts";

test("the dashboard discovers the task list; it is TOC's queue with a 30 min wait unless told", () => {
  expect(getWidget("drone-tasks")).toBe(descriptor);
  expect(descriptor.configSchema.parse({})).toEqual({ mode: "queue", waitMinutes: 30 });
  expect(descriptor.configSchema.parse({ title: "Omat", mode: "own", waitMinutes: 15 })).toEqual({
    title: "Omat",
    mode: "own",
    waitMinutes: 15,
  });
  expect(descriptor.configSchema.safeParse({ mode: "all" }).success).toBe(false);
  expect(descriptor.configSchema.safeParse({ waitMinutes: 0 }).success).toBe(false);
  expect(descriptor.needsSetup).toBe(false);
});
