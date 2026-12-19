import { type Tool, TOOLS } from "./drawing/useDrawing.ts";
import { DRAWER_IDS } from "./WorkspaceRail.tsx";

/**
 * What of the Map page works with the OpenDefence ATAK plugins, from whether this deployment uses them
 * and whether the setup leaves the drone plugin's corridors on. Without the plugins there is no Drones
 * drawer; without corridors there is no corridor tool. What is off has no button, menu entry, command or
 * key: `hiddenActions` are the key actions that go with it.
 */
export const pluginFeatures = (plugins: boolean, corridorsOn: boolean) => {
  const corridors = plugins && corridorsOn;
  return {
    corridors,
    drawerIds: DRAWER_IDS.filter((id) => plugins || id !== "drones"),
    tools: (Object.keys(TOOLS) as Tool[]).filter((tool) => corridors || tool !== "corridor"),
    hiddenActions: new Set([
      ...(plugins ? [] : ["drawer.drones"]),
      ...(corridors ? [] : ["draw.corridor"]),
    ]) as ReadonlySet<string>,
  };
};
