import { IconListDetails } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";

/** What the list shows: TOC's queue of requests, or the tasks the signed-in user sent. */
export const TASK_LIST_MODES = { queue: "Queue (TOC)", own: "Own tasks (HQ)" } as const;

export const DEFAULT_WAIT_MINUTES = 30;

const configSchema = z
  .object({
    ...baseWidgetConfig,
    mode: z.enum(["queue", "own"]).default("queue"),
    /** Own tasks: a request waiting this many minutes shows its age in the warning colour. */
    waitMinutes: z
      .number()
      .int()
      .min(1)
      .max(24 * 60)
      .default(DEFAULT_WAIT_MINUTES),
  })
  .strict();

export type DroneTasksConfig = z.infer<typeof configSchema>;

const descriptor: WidgetDescriptor<DroneTasksConfig> = {
  type: "drone-tasks",
  Icon: IconListDetails,
  name: "Drone tasks",
  description: "TOC's queue of drone task requests, or HQ's own tasks",
  group: "team",
  help: {
    summary: "A live list of drone tasks: the requests waiting for TOC, or the tasks you sent.",
    uses: [
      "Queue: requests in Pyyntö, urgent first, then the longest waiting",
      "Own tasks: the tasks you sent, under Aktiiviset, Odottaa and Valmiit",
      "Click a row to open the task in the other widgets",
    ],
    technical: [
      "Lists form-flight-task events; read-only",
      "Own tasks are those whose creator is your callsign",
      "A request waiting past the threshold (settings) shows its age in yellow",
      "With the OpenDefence plugins support on, open UAVOps requests and missions from TAK's UAV and FIRES feeds show among them, marked TAK; a click selects them by uid (?tak=)",
    ],
  },
  configSchema,
  defaultConfig: { mode: "queue", waitMinutes: DEFAULT_WAIT_MINUTES },
  defaultSize: { w: 16, h: 10 },
  minSize: { w: 8, h: 5 },
  needsSetup: false,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
