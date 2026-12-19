import {
  Button,
  CloseButton,
  ColorSwatch,
  Group,
  Menu,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconChevronDown, IconDownload, IconPlayerPlay, IconTimeline } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { formatClockTime, formatShortDateTime } from "../../time.ts";
import {
  TRACK_COLORS,
  type TrackLine,
  trackSummary,
  TRAIL_SPANS,
  type TrailSpan,
} from "../tracks.ts";
import { type DistanceUnit, formatRange } from "../units.ts";
import { downloadTrack, TRACK_FORMATS } from "./ExportTrack.tsx";
import { TrackList } from "./TrackList.tsx";
import { OWN_TRACK, type TrackView } from "./use-track-view.ts";

const LINES: { value: TrackLine; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "arrows", label: "Arrows" },
];

// ATAK's span units for speed: km/h, mph or knots.
const SPEED: Record<DistanceUnit, [perMps: number, label: string]> = {
  metric: [3.6, "km/h"],
  imperial: [2.236_936, "mph"],
  nautical: [1.943_844, "kn"],
};

const formatSpeed = (mps: number, unit: DistanceUnit) => {
  const [factor, label] = SPEED[unit];
  return `${(mps * factor).toFixed(1)} ${label}`;
};

const formatDuration = (ms: number) => {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/**
 * ATAK's Track Details for one track: whose, when, how far and fast; its line;
 * replay and export; the other tracks; and recording the user's own.
 */
export const TrackDetails = ({
  view,
  uid,
  onReplay,
  replaying,
  distanceUnit,
  onClose,
}: {
  view: TrackView;
  uid: string;
  /** Replays the track's time span. */
  onReplay: (start: number, end: number) => void;
  replaying: boolean;
  distanceUnit: DistanceUnit;
  onClose: () => void;
}) => {
  const name = view.nameOf(uid);
  const points = view.pointsOf(uid);
  const summary = trackSummary(points);
  const style = view.styleOf(uid);
  const [clearing, setClearing] = useState(false);
  const title = summary
    ? `${name} ${formatShortDateTime(summary.start)}–${formatClockTime(summary.end)}`
    : name;

  return (
    <Stack gap="sm" h="100%" className="tak-track-details">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          <div className="tak-track-icon" style={{ color: style.color }}>
            <IconTimeline size={22} />
          </div>
          <div style={{ minWidth: 0 }}>
            <Text fz="xs" c="dimmed" tt="uppercase" fw={600}>
              Track · {name}
            </Text>
            <Title order={3} fz="lg" style={{ overflowWrap: "anywhere" }}>
              {title}
            </Title>
            <Text fz="xs" c="dimmed">
              {view.loading
                ? "Loading TAK's history…"
                : summary
                  ? `${formatRange(summary.metres, distanceUnit)} · ${formatDuration(summary.end - summary.start)} · avg ${formatSpeed(summary.avgSpeed, distanceUnit)}`
                  : "No movement in the span shown"}
            </Text>
            {view.error && (
              <Text fz="xs" c="warning.4">
                {view.error}: showing what this browser holds
              </Text>
            )}
          </div>
        </Group>
        <CloseButton size="sm" onClick={onClose} aria-label="Close track" />
      </Group>

      <Group gap="xs">
        <Button
          size="xs"
          leftSection={<IconPlayerPlay size={14} />}
          disabled={!summary || replaying}
          title={replaying ? "Already replaying" : "Replay this track's time span"}
          onClick={() => summary && onReplay(summary.start, summary.end)}
        >
          Replay
        </Button>
        <Menu position="bottom-start" withinPortal>
          <Menu.Target>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconDownload size={14} />}
              rightSection={<IconChevronDown size={14} />}
              disabled={!summary}
            >
              Export
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {TRACK_FORMATS.map((format) => (
              <Menu.Item
                key={format}
                onClick={() => {
                  downloadTrack({ uid, name, color: style.color, points }, format);
                  notifications.show({
                    message: `${name}'s track saved as ${format.toUpperCase()}`,
                  });
                }}
              >
                {format.toUpperCase()}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </Group>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <Stack gap="sm">
          <SectionHeading>Line</SectionHeading>
          <Group gap={6} role="radiogroup" aria-label="Track colour">
            {TRACK_COLORS.map(({ color, name: colorName }) => (
              <ColorSwatch
                key={color}
                component="button"
                type="button"
                role="radio"
                aria-checked={style.color === color}
                aria-label={colorName}
                color={color}
                size={24}
                className="tak-track-color"
                onClick={() => view.setStyle(uid, { color })}
              />
            ))}
          </Group>
          <SegmentedControl
            size="xs"
            fullWidth
            data={LINES}
            value={style.line}
            onChange={(line) => view.setStyle(uid, { line: line as TrackLine })}
            aria-label="Line style"
          />

          <SectionHeading>Show</SectionHeading>
          <SegmentedControl
            size="xs"
            fullWidth
            data={TRAIL_SPANS}
            value={view.span}
            onChange={(span) => view.setSpan(span as TrailSpan)}
            aria-label="How much of each track"
          />
          <Switch
            size="xs"
            label="Time labels along the track"
            checked={view.timeLabels}
            onChange={(e) => view.setTimeLabels(e.currentTarget.checked)}
          />

          <SectionHeading>Tracks</SectionHeading>
          <TrackList view={view} distanceUnit={distanceUnit} />

          <SectionHeading>My own track</SectionHeading>
          <Switch
            size="xs"
            label="Record my track"
            description="Kept in this browser until cleared"
            checked={view.recording}
            onChange={(e) => view.setRecording(e.currentTarget.checked)}
          />
          <Switch
            size="xs"
            label="Show my last 15 min on the map"
            checked={view.showOwn}
            onChange={(e) => view.setShowOwn(e.currentTarget.checked)}
          />
          {uid === OWN_TRACK && (
            <Button
              size="xs"
              variant="default"
              color="danger"
              style={{ alignSelf: "flex-start" }}
              onClick={() => setClearing(true)}
            >
              Clear my track
            </Button>
          )}
          <ConfirmDialog
            opened={clearing}
            title="Clear your recorded track?"
            confirmLabel="Clear"
            onConfirm={() => {
              view.clearOwn();
              onClose();
            }}
            onClose={() => setClearing(false)}
          >
            Every point this browser recorded of your track goes. Export it first to keep it.
          </ConfirmDialog>
        </Stack>
      </div>
    </Stack>
  );
};
