import { IconDrone } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

const configSchema = z.object({ ...baseWidgetConfig }).strict();

export type DroneDeskConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneDeskConfig> = {
  type: "drone-desk",
  Icon: IconDrone,
  name: "Drone desk",
  description: "Drone requests, missions, corridors and quotas from the OpenDefence plugins",
  group: "team",
  help: {
    summary: "Drone requests, missions, corridors and quotas from TAK.",
    uses: [
      "See requests, missions, corridors and quotas on one board",
      "Open a mission, a corridor or a quota to read its facts and its history",
    ],
    technical: [
      "Reads the drone feed and the fires feed of TAK's Data Sync",
      "Writes nothing to TAK",
      "Reads the unit list from ODMain's setup and an opened item's history from TAK",
    ],
  },
  configSchema,
  defaultConfig: {},
  defaultSize: { w: 16, h: 12 },
  minSize: { w: 6, h: 5 },
  needsSetup: false,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
