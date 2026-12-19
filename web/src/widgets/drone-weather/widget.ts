import { IconCloud } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import { locations } from "../../../../server/src/services/drone-weather/locations.ts";
import { DRONE_WEATHER, windLevels } from "../../../../server/src/services/drone-weather/model.ts";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

const configSchema = z
  .object({
    ...baseWidgetConfig,
    geoid: z
      .string()
      .refine((id) => locations.has(id), "Choose a location from FMI's list")
      .optional(),
    // Older dashboards saved a single height. All heights are now displayed together.
    windLevel: z.enum(windLevels).optional(),
  })
  .strict();

export type DroneWeatherConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneWeatherConfig> = {
  type: DRONE_WEATHER,
  name: "Drone weather",
  description: "Hourly forecast from FMI",
  group: "tools",
  help: {
    summary: "Hourly forecasts for a selected Finnish location.",
    uses: ["Choose a forecast location in settings", "Compare wind at different heights over time"],
    technical: [
      "Forecasts come from the Finnish Meteorological Institute and are recorded as weather events",
    ],
  },
  Icon: IconCloud,
  configSchema,
  defaultConfig: {},
  defaultSize: { w: 36, h: 20 },
  minSize: { w: 8, h: 5 },
  needsSetup: (c) => !c.geoid,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
