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
    windLevel: z.enum(windLevels).default("10m"),
  })
  .strict();

export type DroneWeatherConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneWeatherConfig> = {
  type: DRONE_WEATHER,
  name: "Drone weather",
  description: "Hourly weather forecasts from the Finnish Meteorological Institute",
  Icon: IconCloud,
  configSchema,
  defaultConfig: { windLevel: "10m" },
  defaultSize: { w: 24, h: 12 },
  minSize: { w: 8, h: 5 },
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
