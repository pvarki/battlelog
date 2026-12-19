import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Paper,
  Progress,
  SegmentedControl,
  Select,
  Slider,
  Text,
} from "@mantine/core";
import { IconHistory, IconPlayerPause, IconPlayerPlay, IconX } from "@tabler/icons-react";
import { t } from "../../i18n/index.ts";
import { formatClockTime, formatShortDateTime } from "../../time.ts";
import { DAY_MS } from "../store.ts";
import type { ReplayControls } from "./useReplay.ts";

const HOUR_MS = 60 * 60 * 1000;

const WINDOWS = [
  { value: String(HOUR_MS), label: t("tak.replay.last1H") },
  { value: String(2 * HOUR_MS), label: t("tak.replay.last2H") },
  { value: String(6 * HOUR_MS), label: t("tak.replay.last6H") },
  { value: String(12 * HOUR_MS), label: t("tak.replay.last12H") },
  { value: String(DAY_MS), label: t("tak.replay.last24H") },
  { value: String(3 * DAY_MS), label: t("tak.replay.last3Days") },
  { value: String(7 * DAY_MS), label: t("tak.replay.last7Days") },
];

const SPEEDS = ["1", "10", "60", "300"];

const formatMoment = (ms: number, withDate: boolean) =>
  withDate ? formatShortDateTime(ms) : formatClockTime(ms);

/** Shown over the map all through replay, so nobody takes the picture for live. */
export const ReplayBanner = ({ replay }: { replay: ReplayControls }) => (
  <Alert color="warning" variant="filled" icon={<IconHistory size={18} />}>
    <Text fw={700} span>
      {t("tak.replay.banner")}{" "}
      {replay.frame
        ? formatMoment(replay.frame.at, (replay.windowMs ?? 0) > DAY_MS)
        : t("tak.replay.loadingHistory")}
    </Text>{" "}
    {t("tak.replay.notLive")}
  </Alert>
);

export const ReplayBar = ({ replay }: { replay: ReplayControls }) => {
  const { span, frame, windowMs = 0 } = replay;
  const withDate = windowMs > DAY_MS;
  const cut = span && span.end - span.start < windowMs;

  return (
    <Paper className="tak-replay-bar" p="xs" withBorder>
      <Group gap="xs" wrap="nowrap">
        <ActionIcon
          variant="filled"
          onClick={replay.togglePlay}
          disabled={!frame}
          aria-label={replay.playing ? t("tak.replay.pause") : t("tak.replay.play")}
        >
          {replay.playing ? <IconPlayerPause size={16} /> : <IconPlayerPlay size={16} />}
        </ActionIcon>
        <Select
          size="xs"
          w={130}
          data={WINDOWS}
          value={String(windowMs)}
          onChange={(value) => value && replay.setWindowMs(Number(value))}
          allowDeselect={false}
          aria-label={t("tak.replay.replayWindow")}
        />
        <SegmentedControl
          size="xs"
          data={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
          value={String(replay.speed)}
          onChange={(value) => replay.setSpeed(Number(value))}
          aria-label={t("tak.replay.replaySpeed")}
        />
        <Button size="compact-xs" ml="auto" leftSection={<IconX size={14} />} onClick={replay.stop}>
          {t("tak.replay.backToLive")}
        </Button>
      </Group>
      {replay.error ? (
        <Group gap="xs" mt="xs">
          <Text fz="xs" c="warning.4">
            {t("tak.replay.takSHistoryCouldnT")}
          </Text>
          <Button size="compact-xs" variant="default" onClick={replay.retry}>
            {t("common.retry")}
          </Button>
        </Group>
      ) : span && frame ? (
        <>
          <Slider
            mt="xs"
            mx="xs"
            size="sm"
            min={span.start}
            max={span.end}
            step={1000}
            value={frame.at}
            onChange={replay.seek}
            label={(at) => formatMoment(at, withDate)}
            aria-label={t("tak.replay.replayTime")}
          />
          <Group justify="space-between" mt={4}>
            <Text fz="xs" c="dimmed">
              {formatMoment(span.start, withDate)}
            </Text>
            {cut && (
              <Text fz="xs" c="warning.4">
                {t("tak.replay.tooMuchHistoryReplayStarts")}
              </Text>
            )}
            <Text fz="xs" c="dimmed">
              {formatMoment(span.end, withDate)}
            </Text>
          </Group>
        </>
      ) : (
        <Progress mt="xs" size="sm" value={replay.progress * 100} animated />
      )}
    </Paper>
  );
};
