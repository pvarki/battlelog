import { Select, Stack, TextInput } from "@mantine/core";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { t } from "../../i18n/index.ts";
import { resolveType, type StreamsConfig } from "./widget.ts";

const SOURCE_OPTIONS = [
  { value: "auto", label: t("stream.autoDetect") },
  { value: "whep", label: "WebRTC (WHEP)" },
  { value: "hls", label: "HLS (.m3u8)" },
  { value: "mjpeg", label: "MJPEG" },
  { value: "video", label: t("stream.directVideo") },
];

const StreamsConfigForm = ({ config, onChange }: WidgetConfigProps<StreamsConfig>) => (
  <Stack>
    <TitleInput value={config.title} onChange={(title) => onChange({ ...config, title })} />
    <TextInput
      label={t("stream.url")}
      placeholder="http://mediamtx:8889/cam1/whep"
      description={t("stream.urlHint")}
      value={config.url}
      onChange={(e) => onChange({ ...config, url: e.currentTarget.value })}
    />
    <Select
      label={t("stream.sourceType")}
      description={
        config.sourceType === "auto" && config.url.trim()
          ? t("stream.detected", { type: resolveType(config) })
          : undefined
      }
      data={SOURCE_OPTIONS}
      value={config.sourceType}
      onChange={(v) => v && onChange({ ...config, sourceType: v as StreamsConfig["sourceType"] })}
    />
  </Stack>
);

export default StreamsConfigForm;
