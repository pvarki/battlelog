import { IconClock } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { t } from "../../i18n/index.ts";

const isValidTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const configSchema = z
  .object({
    ...baseWidgetConfig,
    /** IANA timezone; absent = system timezone. */
    timeZone: z.string().refine(isValidTimeZone, t("clock.unknownTimeZone")).optional(),
    format: z.enum(["24h", "12h"]).default("24h"),
  })
  .strict();

export type ClockConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<ClockConfig> = {
  type: "clock",
  Icon: IconClock,
  name: t("widgets.clock.name"),
  description: t("widgets.clock.description"),
  help: {
    summary: "Shows the current time and date.",
    uses: [
      "Show local time, or another timezone chosen in Settings",
      "Switch between 24-hour and 12-hour format",
    ],
    technical: [
      "Reads this device's clock: nothing is stored or sent",
      "Timezone and format are saved with the view",
    ],
  },
  configSchema,
  defaultConfig: { format: "24h" },
  defaultSize: { w: 8, h: 6 },
  minSize: { w: 5, h: 4 },
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
