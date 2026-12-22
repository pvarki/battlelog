import { IconTopologyStar3 } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

const configSchema = z.object({ ...baseWidgetConfig }).strict();

export type DroneAssignConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneAssignConfig> = {
  type: "drone-assign",
  Icon: IconTopologyStar3,
  name: "Drone assignment",
  description: "TOC assigns a team to a task",
  group: "team",
  help: {
    summary: "Assign a free team, a corridor and frequencies to the selected task.",
    uses: [
      "Select a task row in a table to open it here",
      "See the target: Kohde as HQ typed it, its coordinates in MGRS and the time on target",
      "Pick a free (Vapaa) team and corridor, and set the frequencies; teams Tehtävällä or Ei käytettävissä are not offered",
      "Käytävä offers the air corridors drawn on the TAK map that are open or upcoming (TAK) and the free corridor slots typed in Hallinta (BattleLog)",
      "The team picks its drones, spools, munitions and fuzes itself, if any, at Valmis lähtöön",
      "The frequencies are TOC's proposal: the team may change them at Valmis lähtöön",
      "Kohdista assigns the task; Peru cancels it with a reason",
    ],
    technical: [
      "Reads the task selected on the dashboard (form-flight-task)",
      "Each button saves a new version of the task, recording who and when",
      "Assigning marks the team Tehtävällä; cancelling frees it unless it was made Ei käytettävissä meanwhile",
      "A TAK corridor is read live from the UAV feed (with the OpenDefence plugins support on) and stored on the task by its uid and name; BattleLog keeps no copy and reserves neither kind of corridor",
    ],
  },
  configSchema,
  defaultConfig: {},
  defaultSize: { w: 12, h: 20 },
  minSize: { w: 6, h: 10 },
  needsSetup: false,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("../drone-shared/TitleConfig.tsx")),
};

export default descriptor;
