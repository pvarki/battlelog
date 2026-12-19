import { expect, test } from "vitest";
import { pluginFeatures } from "./plugin-features.ts";

test("with the plugins used and corridors on, everything is offered", () => {
  const features = pluginFeatures(true, true);
  expect(features.drawerIds).toContain("drones");
  expect(features.tools).toContain("corridor");
  expect(features.corridors).toBe(true);
  expect([...features.hiddenActions]).toEqual([]);
});

test("without the plugins there is no Drones drawer, no corridor tool and no key for either", () => {
  for (const corridorsOn of [true, false]) {
    const features = pluginFeatures(false, corridorsOn);
    expect(features.drawerIds).not.toContain("drones");
    expect(features.tools).not.toContain("corridor");
    expect(features.corridors).toBe(false);
    expect([...features.hiddenActions].sort()).toEqual(["draw.corridor", "drawer.drones"]);
  }
});

test("with corridors off in the setup the drawer stays, to say so, and the tool and its key go", () => {
  const features = pluginFeatures(true, false);
  expect(features.drawerIds).toContain("drones");
  expect(features.tools).not.toContain("corridor");
  expect(features.corridors).toBe(false);
  expect([...features.hiddenActions]).toEqual(["draw.corridor"]);
});

test("the other drawers and tools are never touched", () => {
  const all = pluginFeatures(true, true);
  const none = pluginFeatures(false, false);
  expect(none.drawerIds).toEqual(all.drawerIds.filter((id) => id !== "drones"));
  expect(none.tools).toEqual(all.tools.filter((tool) => tool !== "corridor"));
});
