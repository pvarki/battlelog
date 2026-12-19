import { IconVideo } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { detectSourceType, SOURCE_TYPES, type SourceType } from "../../media/source.ts";

export const playbackPath = "/api/v1/playback";

export const streamId = z
  .string()
  .max(512)
  .refine((id) =>
    id.split("/").every((part) => part !== "." && part !== ".." && /^[a-zA-Z0-9._~-]+$/.test(part)),
  );

// Reject pasted login URLs before the dashboard's autosave sees them.
export const containsPassword = (value: string): boolean => {
  try {
    const url = new URL(value, "https://example.invalid");
    return (
      !!url.password ||
      [...url.searchParams].some(([key, val]) => /^(pass|password|passphrase)$/i.test(key) && !!val)
    );
  } catch {
    // An incomplete URL can still contain credentials while it is being edited.
    return /:\/\/[^/]*:[^/]+@|[?&](pass|password|passphrase)=.+/i.test(value);
  }
};

const configSchema = z.union([
  z
    .object({
      ...baseWidgetConfig,
      sourceType: z.literal("mediamtx"),
      // An empty selection must validate while the settings drawer is open.
      streamId: z.union([z.literal(""), streamId]),
      protocol: z.enum(["hls", "whep"]).optional(),
    })
    .strict(),
  z
    .object({
      ...baseWidgetConfig,
      url: z.string().max(2000).default(""),
      sourceType: z.enum(SOURCE_TYPES).default("auto"),
    })
    .strict(),
]);

export type StreamsConfig = z.infer<typeof configSchema>;

export const resolveType = (config: StreamsConfig): Exclude<SourceType, "auto"> => {
  if (config.sourceType === "mediamtx") return config.protocol ?? "hls";
  return config.sourceType === "auto" ? detectSourceType(config.url) : config.sourceType;
};

export const streamUrl = (config: StreamsConfig): string => {
  if (config.sourceType !== "mediamtx") return config.url.trim();
  if (!config.streamId) return "";
  const type = resolveType(config);
  return `${playbackPath}/${type}/${config.streamId}/${type === "hls" ? "index.m3u8" : "whep"}`;
};

const descriptor: WidgetDescriptor<StreamsConfig> = {
  type: "streams",
  Icon: IconVideo,
  name: "Stream",
  description: "Live video",
  group: "media",
  help: {
    summary: "Live video from a camera or media server.",
    uses: [
      "Watch a drone, camera or MediaMTX stream",
      "Choose a live MediaMTX camera or paste an external URL in Settings",
    ],
    technical: [
      "Plays WHEP (WebRTC), HLS, MJPEG and plain video URLs",
      "MediaMTX uses your OpenDefence login. The dashboard saves the camera ID.",
      "Choose Apply URL to save an external stream. Your browser plays it directly.",
      "The widget does not record video",
    ],
  },
  configSchema,
  defaultConfig: { url: "", sourceType: "auto" },
  defaultSize: { w: 10, h: 8 },
  minSize: { w: 4, h: 3 },
  needsSetup: (config) => !streamUrl(config),
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
