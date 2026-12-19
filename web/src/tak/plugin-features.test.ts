import { expect, test, vi } from "vitest";
import { keymapOf } from "./keys/bindings.ts";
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

test("the keys the page runs are the viewer's less those of a drawer or tool that is off", () => {
  const keymap = keymapOf({});
  const all = pluginFeatures(true, true).shownKeys(keymap);
  expect([...all.keys()]).toEqual([...keymap.keys()]);
  const noCorridors = pluginFeatures(true, false).shownKeys(keymap);
  expect(noCorridors.has("draw.corridor")).toBe(false);
  expect(noCorridors.has("drawer.drones")).toBe(true);
  const none = pluginFeatures(false, false).shownKeys(keymap);
  expect([...none.keys()]).toEqual(
    [...keymap.keys()].filter((id) => id !== "draw.corridor" && id !== "drawer.drones"),
  );
  // What the viewer set is kept for what stays.
  expect(
    pluginFeatures(false, false)
      .shownKeys(keymapOf({ measure: ["x"] }))
      .get("measure"),
  ).toEqual(["x"]);
});

test("a drawer key opens its drawer, and a drawer that is off has no key", () => {
  const toggle = vi.fn();
  const keys = pluginFeatures(true, true).drawerKeys(toggle);
  keys["drawer.drones"]?.();
  keys["drawer.items"]?.();
  expect(toggle.mock.calls).toEqual([["drones"], ["items"]]);
  expect(Object.keys(pluginFeatures(false, true).drawerKeys(toggle))).not.toContain(
    "drawer.drones",
  );
  expect(Object.keys(pluginFeatures(false, true).drawerKeys(toggle))).toContain("drawer.items");
});

test("the command bar lists the drawers on offer, with their names and icons", () => {
  const drawers = pluginFeatures(true, true).drawers;
  expect(drawers.map((d) => d.id)).toEqual(pluginFeatures(true, true).drawerIds);
  expect(drawers.find((d) => d.id === "drones")?.label).toBe("Drones");
  expect(pluginFeatures(false, true).drawers.some((d) => d.id === "drones")).toBe(false);
});
