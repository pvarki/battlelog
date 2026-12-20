import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Kbd,
  Paper,
  Popover,
  Progress,
  SegmentedControl,
  Slider,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  IconCalendar,
  IconHistory,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerTrackNext,
  IconPlayerTrackPrev,
  IconX,
} from "@tabler/icons-react";
import { useState } from "react";
import {
  formatClockSeconds,
  formatClockTime,
  formatDate,
  formatShortDateTime,
} from "../../time.ts";
import { DAY_MS } from "../store.ts";
import {
  fromLocalInput,
  marksInSpan,
  type ReplayMark,
  stepToMark,
  toLocalInput,
} from "./replay.ts";
import type { ReplayControls } from "./useReplay.ts";

const HOUR_MS = 60 * 60 * 1000;

const WINDOWS = [
  { ms: HOUR_MS, label: "Last 1 h" },
  { ms: 2 * HOUR_MS, label: "Last 2 h" },
  { ms: 6 * HOUR_MS, label: "Last 6 h" },
  { ms: 12 * HOUR_MS, label: "Last 12 h" },
  { ms: DAY_MS, label: "Last 24 h" },
  { ms: 3 * DAY_MS, label: "Last 3 days" },
  { ms: 7 * DAY_MS, label: "Last 7 days" },
];

const SPEEDS = ["1", "10", "60"];

const MARK_LABEL = { observation: "Observation", message: "Message" };

const formatMoment = (ms: number, withDate: boolean) =>
  withDate ? formatShortDateTime(ms) : formatClockTime(ms);

/** Shown over the map all through replay, so nobody takes the picture for live. */
export const ReplayBanner = ({ replay }: { replay: ReplayControls }) => (
  <Alert className="tak-replay-banner" variant="filled" icon={<IconHistory size={18} />}>
    <Text fw={700} span>
      REPLAY · not live
    </Text>{" "}
    {replay.frame
      ? `Positions as they were at ${formatClockSeconds(replay.frame.at)}. New messages still arrive.`
      : "Loading history…"}
  </Alert>
);

/** The span replayed: a preset window or a range of its own. */
const SpanPicker = ({ replay }: { replay: ReplayControls }) => {
  const [opened, setOpened] = useState(false);
  const { span } = replay;
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const start = fromLocalInput(from);
  const end = fromLocalInput(to);
  const rangeError =
    start === undefined || end === undefined
      ? undefined
      : end <= start
        ? "Ends before it starts"
        : end > Date.now()
          ? "Ends in the future"
          : undefined;
  const preset = !replay.range && WINDOWS.find((w) => w.ms === replay.windowMs);
  const label = preset
    ? preset.label
    : span
      ? `${formatMoment(span.start, span.end - span.start > DAY_MS)} – ${formatMoment(span.end, false)}`
      : "Span";

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="top"
      width={300}
      trapFocus
      onOpen={() => {
        if (!span) return;
        setFrom(toLocalInput(span.start));
        setTo(toLocalInput(span.end));
      }}
    >
      <Popover.Target>
        <Button
          className="tak-replay-span"
          size="xs"
          variant="default"
          leftSection={<IconCalendar size={14} />}
          onClick={() => setOpened((o) => !o)}
          aria-label={`Replay span: ${label}`}
        >
          {label}
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Group gap={4}>
            {WINDOWS.map((w) => (
              <Button
                key={w.ms}
                size="compact-xs"
                variant={preset && preset.ms === w.ms ? "light" : "default"}
                onClick={() => {
                  replay.setWindowMs(w.ms);
                  setOpened(false);
                }}
              >
                {w.label}
              </Button>
            ))}
          </Group>
          <TextInput
            size="xs"
            type="datetime-local"
            label="From"
            value={from}
            onChange={(e) => setFrom(e.currentTarget.value)}
          />
          <TextInput
            size="xs"
            type="datetime-local"
            label="To"
            value={to}
            onChange={(e) => setTo(e.currentTarget.value)}
            error={rangeError}
          />
          <Button
            size="xs"
            disabled={start === undefined || end === undefined || !!rangeError}
            onClick={() => {
              if (start === undefined || end === undefined) return;
              replay.replayRange(start, end);
              setOpened(false);
            }}
          >
            Replay this range
          </Button>
          <Text fz="xs" c="dimmed">
            Positions and items this browser has seen or cached, and BattleOps events. Not a server
            recording.
          </Text>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};

export const ReplayBar = ({
  replay,
  marks,
}: {
  replay: ReplayControls;
  /** What happened, for dots on the scrubber and the steps between them. */
  marks: ReplayMark[];
}) => {
  const { span, frame } = replay;
  const cut = span && replay.windowMs && !replay.range && span.end - span.start < replay.windowMs;
  const shown = span ? marksInSpan(marks, span) : [];
  const step = (direction: 1 | -1) => {
    const at = frame && stepToMark(shown, frame.at, direction);
    if (at !== undefined) replay.seek(at);
  };
  const atStart = !frame || stepToMark(shown, frame.at, -1) === undefined;
  const atEnd = !frame || stepToMark(shown, frame.at, 1) === undefined;

  return (
    <>
      <div className="tak-replay-frame" aria-hidden />
      <Paper className="tak-replay-bar" p="xs" withBorder>
        <div className="tak-replay-row">
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              variant="default"
              size="lg"
              onClick={() => step(-1)}
              disabled={atStart}
              aria-label="Previous event"
              title="Previous event"
            >
              <IconPlayerTrackPrev size={16} />
            </ActionIcon>
            <ActionIcon
              variant="filled"
              size="lg"
              onClick={replay.togglePlay}
              disabled={!frame}
              aria-label={replay.playing ? "Pause" : "Play"}
            >
              {replay.playing ? <IconPlayerPause size={16} /> : <IconPlayerPlay size={16} />}
            </ActionIcon>
            <ActionIcon
              variant="default"
              size="lg"
              onClick={() => step(1)}
              disabled={atEnd}
              aria-label="Next event"
              title="Next event"
            >
              <IconPlayerTrackNext size={16} />
            </ActionIcon>
          </Group>
          <div className="tak-replay-clock">
            <Text className="tak-mono" fw={700} fz="lg" c="warning.4" lh={1.1}>
              {frame ? formatClockSeconds(frame.at) : "--:--:--"}
            </Text>
            <Text fz="xs" c="dimmed">
              {frame ? formatDate(frame.at) : ""}
            </Text>
          </div>
          <div className="tak-replay-scrub">
            {replay.error ? (
              <Group gap="xs">
                <Text fz="xs" c="warning.4">
                  TAK's history couldn't be loaded.
                </Text>
                <Button size="compact-xs" variant="default" onClick={replay.retry}>
                  Retry
                </Button>
              </Group>
            ) : span && frame ? (
              <>
                <Slider
                  size="sm"
                  color="warning"
                  min={span.start}
                  max={span.end}
                  step={1000}
                  value={frame.at}
                  onChange={replay.seek}
                  label={(at) => formatClockSeconds(at)}
                  aria-label="Replay time"
                />
                <div className="tak-replay-marks">
                  {shown.map((m) => (
                    <UnstyledButton
                      key={`${m.kind}:${m.time}`}
                      className="tak-replay-mark"
                      data-kind={m.kind}
                      style={{ left: `${m.at * 100}%` }}
                      onClick={() => replay.seek(m.time)}
                      aria-label={`${MARK_LABEL[m.kind]} at ${formatClockSeconds(m.time)}`}
                      title={`${MARK_LABEL[m.kind]} · ${formatClockSeconds(m.time)}`}
                    />
                  ))}
                </div>
                {cut && (
                  <Text fz="xs" c="warning.4" mt={2}>
                    Too much history: replay starts later than asked
                  </Text>
                )}
              </>
            ) : (
              <Progress size="sm" color="warning" value={replay.progress * 100} animated />
            )}
          </div>
          <SegmentedControl
            size="xs"
            data={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
            value={String(replay.speed)}
            onChange={(value) => replay.setSpeed(Number(value))}
            aria-label="Replay speed"
          />
          <SpanPicker replay={replay} />
          <Button
            className="tak-replay-exit"
            size="xs"
            variant="default"
            leftSection={<IconX size={14} />}
            rightSection={<Kbd size="xs">Esc</Kbd>}
            onClick={replay.stop}
          >
            Exit
          </Button>
        </div>
      </Paper>
    </>
  );
};
