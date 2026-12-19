import {
  ActionIcon,
  Button,
  Group,
  SegmentedControl,
  Select,
  Stack,
  TextInput,
} from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { z } from "zod";
import type { WidgetConfigProps } from "../../dashboard/registry.ts";
import { TitleInput } from "../../dashboard/TitleInput.tsx";
import { isBrowserPlayable, type SourceType } from "../../media/source.ts";
import {
  containsPassword,
  playbackPath,
  resolveType,
  streamId,
  type StreamsConfig,
} from "./widget.ts";

const SOURCE_OPTIONS = [
  { value: "auto", label: "Auto-detect" },
  { value: "whep", label: "WebRTC (WHEP)" },
  { value: "hls", label: "HLS (.m3u8)" },
  { value: "mjpeg", label: "MJPEG" },
  { value: "video", label: "Direct video (MP4/WebM)" },
];

type CameraConfig = Extract<StreamsConfig, { sourceType: "mediamtx" }>;

function CameraPicker({ config, onChange }: WidgetConfigProps<CameraConfig>) {
  const [cameras, setCameras] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function discover() {
      try {
        const response = await fetch(`${playbackPath}/streams`, {
          signal,
          cache: "no-store",
          mode: "same-origin",
        });
        if (response.status === 401 || response.status === 403) {
          setError("Your OpenDefence account does not have MediaMTX access.");
          return;
        }
        if (!response.ok) throw new Error();
        const ids = z.array(streamId).parse(await response.json());
        if (!signal.aborted) setCameras(ids);
      } catch {
        if (!signal.aborted) setError("Could not load cameras. Check MediaMTX and refresh.");
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void discover();
    return () => controller.abort();
  }, [refresh]);

  const offline = config.streamId && !cameras.includes(config.streamId);
  return (
    <>
      <Group align="flex-start" gap="xs" wrap="nowrap">
        <Select
          flex={1}
          miw={0}
          label="Camera"
          searchable
          allowDeselect={false}
          placeholder={
            loading ? "Loading cameras…" : cameras.length ? "Choose a camera" : "No live cameras"
          }
          nothingFoundMessage="No matching cameras"
          data={
            offline
              ? [...cameras, { value: config.streamId, label: config.streamId, disabled: true }]
              : cameras
          }
          value={config.streamId || null}
          onChange={(id) => id && onChange({ ...config, streamId: id })}
          error={
            error ||
            (!loading && offline ? "This camera is offline. The selection is saved." : undefined)
          }
          disabled={loading || !cameras.length}
        />
        <ActionIcon
          aria-label="Refresh cameras"
          title="Refresh cameras"
          variant="default"
          mt={25}
          size="input-sm"
          loading={loading}
          onClick={() => {
            setCameras([]);
            setError("");
            setLoading(true);
            setRefresh((n) => n + 1);
          }}
        >
          <IconRefresh size={16} />
        </ActionIcon>
      </Group>
      <Select
        label="Playback"
        data={[
          { value: "hls", label: "HLS" },
          { value: "whep", label: "WebRTC (WHEP)" },
        ]}
        value={config.protocol ?? "hls"}
        allowDeselect={false}
        onChange={(v) => onChange({ ...config, protocol: v === "whep" ? "whep" : undefined })}
        description="Uses your OpenDefence login. Each viewer needs MediaMTX access."
      />
    </>
  );
}

function urlError(url: string) {
  if (containsPassword(url)) return "URL rejected. Remove the password or choose MediaMTX.";
  if (url.length > 2000) return "The URL must be at most 2000 characters.";
  if ((!isBrowserPlayable(url) && !/^(\.{1,2})?\//.test(url)) || !URL.canParse(url, location.href))
    return "Enter an HTTP(S) URL or a relative path.";
}

const StreamsConfigForm = ({ config: saved, onChange }: WidgetConfigProps<StreamsConfig>) => {
  const { title, showOnMobile } = saved;
  const savedSource = saved.sourceType === "mediamtx" ? "mediamtx" : "external";
  // Only committed sources may reach dashboard autosave, even while the title changes.
  const [draft, setDraft] = useState<StreamsConfig | null>(null);
  const config = draft ?? saved;
  const url = config.sourceType === "mediamtx" ? "" : config.url.trim();
  const error = url && urlError(url);
  function apply(next: StreamsConfig) {
    onChange({ ...next, title, showOnMobile });
    setDraft(null);
  }
  function applyUrl() {
    if (draft && draft.sourceType !== "mediamtx" && url && !error) apply({ ...draft, url });
  }
  return (
    <Stack>
      <TitleInput value={title} onChange={(title) => onChange({ ...saved, title })} />
      <SegmentedControl
        aria-label="Stream source"
        data={[
          { label: "MediaMTX", value: "mediamtx" },
          { label: "External URL", value: "external" },
        ]}
        value={config.sourceType === "mediamtx" ? "mediamtx" : "external"}
        onChange={(source) => {
          if (source === savedSource) setDraft(null);
          else if (source === "mediamtx") setDraft({ sourceType: "mediamtx", streamId: "" });
          else setDraft({ sourceType: "auto", url: "" });
        }}
      />
      {config.sourceType === "mediamtx" ? (
        <CameraPicker
          config={config}
          onChange={(next) => (next.streamId ? apply(next) : setDraft(next))}
        />
      ) : (
        <>
          <TextInput
            label="Stream URL"
            placeholder="https://example.org/cam1/index.m3u8"
            description="Everyone with access to this dashboard can see the URL. Leave out passwords."
            value={config.url}
            autoComplete="off"
            error={error}
            onChange={(e) => setDraft({ ...config, url: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyUrl();
            }}
          />
          <Select
            label="Source type"
            description={
              config.sourceType === "auto" && config.url.trim()
                ? `Detected: ${resolveType(config)}`
                : undefined
            }
            data={SOURCE_OPTIONS}
            value={config.sourceType}
            onChange={(v) => v && setDraft({ ...config, sourceType: v as SourceType })}
          />
          <Button disabled={!draft || !url || !!error} onClick={applyUrl}>
            Apply URL
          </Button>
        </>
      )}
    </Stack>
  );
};
export default StreamsConfigForm;
