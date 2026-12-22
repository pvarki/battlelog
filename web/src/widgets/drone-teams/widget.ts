import { IconUsersGroup } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

const configSchema = z.object({ ...baseWidgetConfig }).strict();

export type DroneTeamsConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneTeamsConfig> = {
  type: "drone-teams",
  Icon: IconUsersGroup,
  name: "Drone teams",
  description: "Create drone teams and give them equipment and members",
  group: "team",
  help: {
    summary: "The drone teams, their equipment counts and their members.",
    uses: [
      "Open a team to set how many of each drone type, spool, munition and fuze it has",
      "Add or remove the team's member callsigns",
      "Create a team, and make a free team Ei käytettävissä and back",
      "Delete a team with its bin button",
    ],
    technical: [
      "Teams are drone-team events; their counts are the kalusto field",
      "A count can't go below what the team's unfinished tasks took",
      "A callsign is in one team only",
      "The Pair view finds a user's team from these callsigns",
      "A team is Vapaa, Tehtävällä or Ei käytettävissä; TOC can also set any state in Resurssit",
      "A team a task holds can't be made Ei käytettävissä here or be deleted",
      "Delete saves a new version marked poistettu; the history stays",
    ],
  },
  configSchema,
  defaultConfig: {},
  defaultSize: { w: 16, h: 24 },
  minSize: { w: 8, h: 10 },
  needsSetup: false,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("../drone-shared/TitleConfig.tsx")),
};

export default descriptor;
