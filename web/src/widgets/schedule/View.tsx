import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { DateTimePicker, TimePicker } from "@mantine/dates";
import { IconX } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { DOC_STATUS_LABEL, useWidgetDocument } from "../../dashboard/useEventDocument.ts";
import { language, t } from "../../i18n/index.ts";
import {
  formatDelta,
  nextTarget,
  type ScheduleConfig,
  type ScheduleTimer,
  todayAtTime,
  widgetDocument,
} from "./widget.ts";

const formatTarget = (iso: string): string =>
  new Intl.DateTimeFormat("fi-FI", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

const formatTime = (date: Date): string =>
  new Intl.DateTimeFormat("fi-FI", { hour: "2-digit", minute: "2-digit" }).format(date);

const TimerRow = ({
  timer,
  now,
  onRemove,
}: {
  timer: ScheduleTimer;
  now: number;
  onRemove: () => void;
}) => {
  const target = nextTarget(timer, now);
  const remaining = target.getTime() - now;
  return (
    <Group gap="xs" wrap="nowrap" justify="space-between">
      <Stack gap={0} style={{ minWidth: 0 }}>
        <Text fz="sm" fw={500} truncate>
          {timer.label}
        </Text>
        {timer.description ? (
          <Text c="dimmed" fz="xs" lineClamp={2}>
            {timer.description}
          </Text>
        ) : null}
        <Text c="dimmed" fz="xs">
          {timer.recurring
            ? t("schedule.everyDay", { time: formatTime(target) })
            : formatTarget(timer.target)}
        </Text>
      </Stack>
      <Group gap="xs" wrap="nowrap">
        <Text ff="monospace" fw={600}>
          {formatDelta(remaining)}
        </Text>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="xs"
          aria-label={t("item.remove", { name: timer.label })}
          onClick={onRemove}
        >
          <IconX size={14} stroke={1.5} />
        </ActionIcon>
      </Group>
    </Group>
  );
};

const ScheduleView = ({
  config,
  dashboardIsTemplate,
  updateConfig,
}: WidgetViewProps<ScheduleConfig>) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { value, update, status } = useWidgetDocument({
    config,
    updateConfig,
    dashboardIsTemplate,
    document: widgetDocument,
  });
  const timers = [...value.timers].sort(
    (a, b) => nextTarget(a, now).getTime() - nextTarget(b, now).getTime(),
  );

  // Create-modal state.
  const [opened, setOpened] = useState(false);
  const [mode, setMode] = useState<"duration" | "at">("duration");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [hours, setHours] = useState<string | number>(0);
  const [minutes, setMinutes] = useState<string | number>(30);
  const [at, setAt] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [recurringTime, setRecurringTime] = useState("");

  const durationMs = (Number(hours) || 0) * 3_600_000 + (Number(minutes) || 0) * 60_000;
  const recurringTarget = todayAtTime(recurringTime);
  const targetMs =
    mode === "duration"
      ? now + durationMs
      : recurring
        ? (recurringTarget?.getTime() ?? Number.NaN)
        : new Date(at).getTime();
  const valid =
    label.trim() !== "" &&
    (mode === "duration"
      ? durationMs > 0
      : !Number.isNaN(targetMs) && (recurring || targetMs > now));

  const add = () => {
    if (!valid) return;
    update({
      timers: [
        ...value.timers,
        {
          id: crypto.randomUUID(),
          label: label.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          target: new Date(targetMs).toISOString(),
          ...(recurring ? { recurring: true } : {}),
        },
      ],
    });
    setOpened(false);
    setLabel("");
    setDescription("");
    setRecurring(false);
    setRecurringTime("");
  };
  const remove = (id: string) => update({ timers: value.timers.filter((t) => t.id !== id) });

  return (
    <Stack h="100%" gap="xs" p="xs">
      <Stack gap={6} style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {timers.length === 0 && status !== "loading" ? (
          <Text c="dimmed" fz="sm">
            {t("schedule.empty")}
          </Text>
        ) : (
          timers.map((t) => (
            <TimerRow key={t.id} timer={t} now={now} onRemove={() => remove(t.id)} />
          ))
        )}
      </Stack>
      <Button
        size="xs"
        variant="light"
        disabled={status === "loading" || status === "unavailable"}
        onClick={() => setOpened(true)}
      >
        {t("schedule.addTimer")}
      </Button>
      <Text c="dimmed" fz="xs" ta="right" mih="1.2em" role="status">
        {DOC_STATUS_LABEL[status]}
      </Text>

      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t("schedule.newTimer")}
        size="sm"
      >
        <Stack gap="sm">
          <TextInput
            label={t("common.label")}
            data-autofocus
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
          />
          <TextInput
            label={t("common.description")}
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
          />
          <SegmentedControl
            fullWidth
            value={mode}
            onChange={(v) => setMode(v as "duration" | "at")}
            data={[
              { value: "duration", label: t("schedule.duration") },
              { value: "at", label: t("schedule.atTime") },
            ]}
          />
          {mode === "duration" ? (
            <Group grow>
              <NumberInput label={t("schedule.hours")} min={0} value={hours} onChange={setHours} />
              <NumberInput
                label={t("schedule.minutes")}
                min={0}
                value={minutes}
                onChange={setMinutes}
              />
            </Group>
          ) : (
            <Stack gap="xs">
              <Checkbox
                label={t("schedule.recurring")}
                checked={recurring}
                onChange={(event) => setRecurring(event.currentTarget.checked)}
              />
              {recurring ? (
                <TimePicker
                  label={t("field.time")}
                  description={t("schedule.localTime")}
                  minutesStep={5}
                  value={recurringTime}
                  onChange={setRecurringTime}
                />
              ) : (
                <DateTimePicker
                  label={t("schedule.targetTime")}
                  description={t("schedule.localTime")}
                  placeholder={t("common.selectDateTime")}
                  locale={language}
                  value={at ? at.replace("T", " ") : null}
                  valueFormat="DD.MM.YYYY HH:mm"
                  timePickerProps={{ minutesStep: 5 }}
                  onChange={(next) => setAt(next?.replace(" ", "T") ?? "")}
                />
              )}
            </Stack>
          )}
          <Text c="dimmed" fz="sm">
            {valid
              ? t("schedule.preview", {
                  target: formatTarget(new Date(targetMs).toISOString()),
                  delta: formatDelta(targetMs - now),
                })
              : mode === "at" && !recurring && at !== "" && targetMs <= now
                ? t("schedule.past")
                : " "}
          </Text>
          <Button disabled={!valid} onClick={add}>
            {t("common.add")}
          </Button>
        </Stack>
      </Modal>
    </Stack>
  );
};

export default ScheduleView;
