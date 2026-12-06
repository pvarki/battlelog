import { IconFolders } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { t } from "../../i18n/index.ts";

export const TABS_TYPE = "tabs";

/**
 * A tab is one child widget, minus a layout — it fills the tab. The tab's
 * label is the child's own `title` (falling back to its type name), so there
 * is one name to edit, not two. The child's config is validated by the
 * registry when it renders, exactly like a top-level widget's.
 */
const tabSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: z
      .string()
      .min(1)
      .max(64)
      .refine((type) => type !== TABS_TYPE, t("tabs.noNesting")),
    config: z.any(),
  })
  .strict();

export const configSchema = z
  .object({
    ...baseWidgetConfig,
    tabs: z.array(tabSchema).max(8).default([]),
  })
  .strict();

export type TabsConfig = z.infer<typeof configSchema>;
export type Tab = TabsConfig["tabs"][number];

const descriptor: WidgetDescriptor<TabsConfig> = {
  type: TABS_TYPE,
  Icon: IconFolders,
  name: t("widgets.tabs.name"),
  description: t("widgets.tabs.description"),
  help: {
    summary: "Several widgets in one slot, one tab each.",
    uses: [
      "Group related widgets to save space",
      "Add, remove and reorder tabs in Settings; a tab's name is its widget's title",
    ],
    technical: [
      "Each tab holds an ordinary widget with its own settings",
      "Only the tab on show is loaded",
      "Tabs cannot contain tabs",
    ],
  },
  configSchema,
  defaultConfig: { tabs: [] },
  defaultSize: { w: 16, h: 12 },
  minSize: { w: 8, h: 6 },
  childWidgets: (config) => config.tabs,
  withChildWidgets: (config, tabs) => ({ ...config, tabs }),
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
