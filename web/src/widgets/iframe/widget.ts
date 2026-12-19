import { IconWorldWww } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { t } from "../../i18n/index.ts";

export const SANDBOX_LEVELS = ["strict", "standard"] as const;
export type SandboxLevel = (typeof SANDBOX_LEVELS)[number];

/**
 * Standard grants `allow-same-origin` because many sites break under an opaque origin (their
 * same-origin XHRs turn into failing CORS preflights). That is only safe for other origins:
 * on BattleLog's own origin the frame could lift its sandbox, so `isAppOrigin` URLs never render.
 */
const SANDBOX: Record<SandboxLevel, string> = {
  strict: "",
  standard:
    "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
};

export const sandboxFor = (level: SandboxLevel): string => SANDBOX[level];

export const MIN_REFRESH_SECONDS = 10;
export const MAX_REFRESH_SECONDS = 3600;

const configSchema = z
  .object({
    ...baseWidgetConfig,
    /** Empty until configured — mid-edit states must validate or the settings form resets. */
    url: z.string().max(2000).default(""),
    sandbox: z.enum(SANDBOX_LEVELS).default("standard"),
    /** Absent = auto-refresh off. */
    refreshSeconds: z.number().int().min(MIN_REFRESH_SECONDS).max(MAX_REFRESH_SECONDS).optional(),
  })
  .strict();

export type IframeConfig = z.infer<typeof configSchema>;

/** The URL to embed, or null unless it is an absolute http(s) URL. */
export const embeddableUrl = (raw: string): URL | null => {
  if (!URL.canParse(raw.trim())) return null;
  const url = new URL(raw.trim());
  return url.protocol === "http:" || url.protocol === "https:" ? url : null;
};

export const isAppOrigin = (url: URL, appOrigin: string): boolean => url.origin === appOrigin;

const descriptor: WidgetDescriptor<IframeConfig> = {
  type: "iframe",
  Icon: IconWorldWww,
  name: t("widgets.iframe.name"),
  description: t("widgets.iframe.description"),
  help: {
    summary: t("widgets.iframe.anExternalWebPageEmbedded"),
    uses: [
      t("widgets.iframe.enterTheAddressOfThe"),
      t("widgets.iframe.setAnOptionalRefreshInterval"),
    ],
    technical: [
      t("widgets.iframe.thePageOpensInA"),
      t("widgets.iframe.theExternalSiteControlsWhether"),
    ],
  },
  configSchema,
  defaultConfig: { url: "", sandbox: "standard" },
  defaultSize: { w: 10, h: 8 },
  minSize: { w: 4, h: 3 },
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
