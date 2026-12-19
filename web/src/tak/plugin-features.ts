import { type Tool, TOOLS } from "./drawing/useDrawing.ts";
import type { Keymap } from "./keys/bindings.ts";
import { DRAWER_IDS, type DrawerId, DRAWERS } from "./WorkspaceRail.tsx";

/**
 * What of the Map page works with the OpenDefence ATAK plugins, from whether this deployment uses them
 * and whether the setup leaves the drone plugin's corridors on. Without the plugins there is no Drones
 * drawer; without corridors there is no corridor tool. What is off has no button, menu entry, command or
 * key: `hiddenActions` are the key actions that go with it, and `shownKeys` and `drawerKeys` are the keys
 * the page runs.
 */
export const pluginFeatures = (plugins: boolean, corridorsOn: boolean) => {
  const corridors = plugins && corridorsOn;
  const drawerIds = DRAWER_IDS.filter((id) => plugins || id !== "drones");
  const hiddenActions = new Set([
    ...(plugins ? [] : ["drawer.drones"]),
    ...(corridors ? [] : ["draw.corridor"]),
  ]) as ReadonlySet<string>;
  return {
    corridors,
    drawerIds,
    /** The drawers as the command bar lists them. */
    drawers: drawerIds.map((id) => ({ id, ...DRAWERS[id] })),
    tools: (Object.keys(TOOLS) as Tool[]).filter((tool) => corridors || tool !== "corridor"),
    hiddenActions,
    /** The viewer's keymap less the keys of what is off: a key of an action that isn't there does nothing. */
    shownKeys: (keymap: Keymap): Keymap =>
      new Map([...keymap].filter(([id]) => !hiddenActions.has(id))),
    /** The key actions that open the drawers on offer, `drawer.<id>`; none for a drawer that is off. */
    drawerKeys: (toggle: (id: DrawerId) => void): Record<string, () => void> =>
      Object.fromEntries(drawerIds.map((id) => [`drawer.${id}`, () => toggle(id)])),
  };
};
