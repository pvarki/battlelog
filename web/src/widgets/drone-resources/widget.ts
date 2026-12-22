import { IconStack2 } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

const configSchema = z.object({ ...baseWidgetConfig }).strict();

export type DroneResourcesConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneResourcesConfig> = {
  type: "drone-resources",
  Icon: IconStack2,
  name: "Drone resources",
  description: "Which team holds which drones, spools, munitions and fuzes, and each team's state",
  group: "team",
  help: {
    summary: "What each team holds, live, and each team's state, which TOC sets here.",
    uses: [
      "A column per team, a row per drone type, spool length, munition and fuze; Yhteensä sums the teams",
      "Each team's header shows its state and, when a task holds it, the task's name",
      "Set a team Vapaa, Tehtävällä or Ei käytettävissä from its state menu; Kohdistus offers only Vapaa teams",
    ],
    technical: [
      "Counts are the teams' kalusto counts, set in Tiimit; — means the team has none",
      "A state change saves a new version of the team; if its state changed meanwhile, the change is refused with a message",
      "Setting a state leaves the task that holds the team as it is; the task's end frees a team that is still Tehtävällä",
    ],
  },
  configSchema,
  defaultConfig: {},
  defaultSize: { w: 16, h: 14 },
  minSize: { w: 8, h: 6 },
  needsSetup: false,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("../drone-shared/TitleConfig.tsx")),
};

export default descriptor;
