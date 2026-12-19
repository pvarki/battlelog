import { ActionIcon, Button, CloseButton, Group, Text, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconCamera,
  IconCurrentLocation,
  IconExternalLink,
  IconMapPinPlus,
  IconMaximize,
  IconVideo,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { Player } from "../../media/Player.tsx";
import { detectSourceType } from "../../media/source.ts";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { Position, TakItem } from "../cot.ts";
import { download } from "../download.ts";
import { hasPosition } from "../items.ts";
import type { OpenVideo } from "./store.ts";

/** The frame showing now, as a PNG; throws when the stream's server doesn't allow reading it. */
export const captureFrame = (media: HTMLVideoElement | HTMLImageElement): Promise<Blob> => {
  const video = media instanceof HTMLVideoElement ? media : undefined;
  const width = video ? video.videoWidth : (media as HTMLImageElement).naturalWidth;
  const height = video ? video.videoHeight : (media as HTMLImageElement).naturalHeight;
  if (!width || !height) return Promise.reject(new Error("No picture yet: wait for the stream."));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(media, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("No picture"))),
        "image/png",
      );
    } catch {
      reject(new Error("The stream's server doesn't allow snapshots from a browser."));
    }
  });
};

export const snapshotName = (name: string, now = new Date()) =>
  `${name.replace(/[^\w-]+/g, "_")}-${now.toISOString().slice(0, 19).replace(/[-:T]/g, "")}.png`;

export const itemPoint = (item: TakItem | undefined): Position | undefined =>
  item && item.geometry.type === "Point" && hasPosition(item)
    ? (item.geometry.coordinates as Position)
    : undefined;

type Props = {
  video: OpenVideo;
  /** The map item carrying the stream, while it is on the map. */
  item: TakItem | undefined;
  coordFormat: CoordFormat;
  onShowItem: (item: TakItem) => void;
  /** Drops a marker with the frame attached; undefined with a reason when it can't. */
  onSnapshotMarker: (photo: File) => void;
  snapshotMarkerReason: string | undefined;
  onClose: () => void;
  movable: boolean;
};

/** ATAK's video player as a window over the map: movable, resizable, with snapshots. */
export const FloatingPlayer = ({
  video,
  item,
  coordFormat,
  onShowItem,
  onSnapshotMarker,
  snapshotMarkerReason,
  onClose,
  movable,
}: Props) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const type = detectSourceType(video.url);
  const point = itemPoint(item);

  const snapshot = async () => {
    const media = frameRef.current?.querySelector<HTMLVideoElement | HTMLImageElement>(
      "video, img",
    );
    if (!media) throw new Error("No picture yet: wait for the stream.");
    const blob = await captureFrame(media);
    return new File([blob], snapshotName(video.name), { type: "image/png" });
  };
  const failed = (err: unknown) =>
    notifications.show({
      color: "danger",
      title: "No snapshot",
      message: err instanceof Error ? err.message : String(err),
    });

  const takeSnapshot = () => void snapshot().then((f) => download(f, f.name), failed);

  const startDrag = (e: React.PointerEvent) => {
    if (!movable || (e.target as Element).closest("button")) return;
    const start = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setOffset({ x: m.clientX - start.x, y: m.clientY - start.y });
    const end = () => {
      target.removeEventListener("pointermove", move as EventListener);
      target.removeEventListener("pointerup", end);
    };
    target.addEventListener("pointermove", move as EventListener);
    target.addEventListener("pointerup", end);
  };

  return (
    <section
      className="tak-video-player"
      aria-label={`Video: ${video.name}`}
      style={{ translate: `${offset.x}px ${offset.y}px` }}
    >
      <div className="tak-video-frame" ref={frameRef}>
        <Player key={video.url} url={video.url} type={type} />
        {point && (
          <Text className="tak-video-caption" fz="xs">
            {item?.callsign ?? video.name} · {formatCoord(point, coordFormat)}
            {item?.hae !== undefined && ` · ${Math.round(item.hae)} m HAE`}
          </Text>
        )}
      </div>
      <Group
        className="tak-video-bar"
        gap={4}
        wrap="nowrap"
        onPointerDown={startDrag}
        data-movable={movable || undefined}
      >
        <IconVideo size={16} aria-hidden />
        <Text fz="sm" fw={600} truncate style={{ flex: 1, minWidth: 0 }}>
          {video.name}
        </Text>
        {movable ? (
          <Button
            size="xs"
            variant="default"
            leftSection={<IconCamera size={14} />}
            onClick={takeSnapshot}
          >
            Snapshot
          </Button>
        ) : (
          <ActionIcon variant="subtle" color="gray" aria-label="Snapshot" onClick={takeSnapshot}>
            <IconCamera size={16} />
          </ActionIcon>
        )}
        <Tooltip label={snapshotMarkerReason ?? "Snapshot to a new marker"} withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="Snapshot to a new marker"
            disabled={!!snapshotMarkerReason}
            onClick={() => void snapshot().then(onSnapshotMarker, failed)}
          >
            <IconMapPinPlus size={16} />
          </ActionIcon>
        </Tooltip>
        {item && (
          <Tooltip label={`Show ${item.callsign ?? "the marker"} on the map`} withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Show the marker"
              onClick={() => onShowItem(item)}
            >
              <IconCurrentLocation size={16} />
            </ActionIcon>
          </Tooltip>
        )}
        <Tooltip label="Full screen" withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="Full screen"
            onClick={() => void frameRef.current?.requestFullscreen().catch(failed)}
          >
            <IconMaximize size={16} />
          </ActionIcon>
        </Tooltip>
        {type !== "whep" && (
          <Tooltip label="Open in a new tab" withArrow>
            <ActionIcon
              component="a"
              href={video.url}
              target="_blank"
              rel="noreferrer"
              variant="subtle"
              color="gray"
              aria-label="Open in a new tab"
            >
              <IconExternalLink size={16} />
            </ActionIcon>
          </Tooltip>
        )}
        <CloseButton size="sm" aria-label="Close the video" onClick={onClose} />
      </Group>
    </section>
  );
};
