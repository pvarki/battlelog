import { IconDrone } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

/** Which part the widget shows: the current task card, the report form, or both stacked. */
export const MISSION_PARTS = { both: "Task and report", task: "Task", report: "Report" } as const;

const configSchema = z
  .object({
    ...baseWidgetConfig,
    show: z.enum(["both", "task", "report"]).default("both"),
  })
  .strict();

export type DroneMissionConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneMissionConfig> = {
  type: "drone-mission",
  Icon: IconDrone,
  name: "Drone mission",
  description: "The flying team's own task and report",
  group: "team",
  help: {
    summary: "Your team's current drone task, its start and its report.",
    uses: [
      "See your team's task with its time, target (Kohde and its coordinates in MGRS), corridor (typed in Hallinta or drawn on the TAK map) and frequencies",
      "Pick how many drones, spools, munitions and fuzes to take from the team's stock, if any",
      "Keep or change the control and video frequencies TOC assigned",
      "Press Valmis lähtöön, then Lähtö when the drone takes off",
      "Send the report with the result and observations",
    ],
    technical: [
      "Your team is the drone-team record that lists your callsign",
      "Shows the selected task when it is your team's, else its next active one",
      "Each button saves a new version of the task, recording who and when",
      "Free = the team's stock minus what its other unfinished tasks took",
      "Valmis lähtöön saves the amounts and frequencies; more than the team has is refused",
      "The team stays Tehtävällä through take-off (the task is Lennossa); the report frees it unless it was made Ei käytettävissä",
    ],
  },
  configSchema,
  defaultConfig: { show: "both" },
  defaultSize: { w: 12, h: 20 },
  minSize: { w: 6, h: 8 },
  needsSetup: false,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
