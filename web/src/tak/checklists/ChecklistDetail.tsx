import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconArrowLeft, IconPlayerStop } from "@tabler/icons-react";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import { t } from "../../i18n/index.ts";
import { formatClockTime, formatShortDateTime } from "../../time.ts";
import type { Sender } from "../identity.ts";
import { useWrite } from "../missions/shared.tsx";
import { ensureSubscribed } from "../missions/writes.ts";
import { fetchChecklist, onChecklistChange, setTaskComplete, stopChecklist } from "./api.ts";
import {
  type Checklist,
  type ChecklistColumn,
  type ChecklistTask,
  isComplete,
  isLate,
  progress,
} from "./excheck.ts";

// A fallback: a subscribed checklist streams its changes.
const POLL_MS = 30_000;

export const NO_CALLSIGN = "No callsign: open BattleLog from the deploy app to change checklists";

/** Why checklists can't be changed when there's no writer: no callsign, or history replaying. */
export const ReadOnlyReason = createContext(NO_CALLSIGN);

const TaskRow = ({
  task,
  columns,
  writeReason,
  busy,
  onToggle,
}: {
  task: ChecklistTask;
  columns: ChecklistColumn[];
  writeReason: string | undefined;
  busy: boolean;
  onToggle: () => void;
}) => {
  if (task.lineBreak) return <SectionHeading>{task.lineBreakText ?? ""}</SectionHeading>;
  const [title, ...rest] = task.values;
  const others = rest.flatMap((value, i) =>
    value ? [`${columns[i + 1]?.name ?? "—"}: ${value}`] : [],
  );
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start" className="tak-row">
      <Tooltip label={writeReason} disabled={!writeReason} withArrow>
        <Checkbox
          mt={2}
          size="xs"
          aria-label={`${title ?? t("tak.checklists.task")} done`}
          checked={isComplete(task)}
          disabled={!!writeReason || busy}
          onChange={onToggle}
        />
      </Tooltip>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <Group gap={4} wrap="nowrap">
          <Text fz="sm" style={{ flex: 1, minWidth: 0 }}>
            {title}
          </Text>
          {isLate(task) && (
            <Badge size="xs" variant="outline" color="warning" style={{ flexShrink: 0 }}>
              {task.status}
            </Badge>
          )}
        </Group>
        {others.length > 0 && (
          <Text fz="xs" c="dimmed">
            {others.join(" · ")}
          </Text>
        )}
        {isComplete(task) && (task.completeBy || task.completeDTG) && (
          <Text fz="xs" c="dimmed">
            {task.completeBy
              ? t("tak.checklists.doneBy", { who: task.completeBy })
              : t("tak.checklists.done")}
            {task.completeDTG ? ` ${formatShortDateTime(task.completeDTG)}` : ""}
          </Text>
        )}
        {task.notes && (
          <Text fz="xs" c="dimmed" style={{ whiteSpace: "pre-wrap" }}>
            {task.notes}
          </Text>
        )}
      </Box>
    </Group>
  );
};

const StopChecklist = ({ checklist, onStop }: { checklist: Checklist; onStop: () => void }) => {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button
        size="xs"
        variant="light"
        color="danger"
        leftSection={<IconPlayerStop size={14} />}
        onClick={() => setConfirming(true)}
      >
        {t("tak.checklists.stopChecklist")}
      </Button>
      <ConfirmDialog
        opened={confirming}
        onClose={() => setConfirming(false)}
        title={`Stop ${checklist.name}?`}
        confirmLabel={t("tak.checklists.stop")}
        onConfirm={onStop}
      >
        {t("tak.checklists.theChecklistLeavesTheActive")}
      </ConfirmDialog>
    </>
  );
};

export const ChecklistDetail = ({
  uid,
  writer,
  onBack,
}: {
  uid: string;
  writer: Sender | undefined;
  onBack: () => void;
}) => {
  const [checklist, setChecklist] = useState<Checklist | null>();
  // When the shown state last came from TAK; a failing refresh mustn't pass old state off as current.
  const [refreshedAt, setRefreshedAt] = useState<number>();
  const [refreshFailed, setRefreshFailed] = useState(false);
  const { busy, run } = useWrite();
  const readOnlyReason = useContext(ReadOnlyReason);
  // Polls, change notices and the read after a write share it: only the newest read may land.
  const generation = useRef(0);
  const reload = async () => {
    const request = ++generation.current;
    try {
      const loaded = await fetchChecklist(uid);
      if (request !== generation.current) return;
      setChecklist(loaded);
      setRefreshedAt(Date.now());
      setRefreshFailed(false);
    } catch (err) {
      console.warn(`TAK checklist ${uid} failed`, err);
      if (request !== generation.current) return;
      setChecklist((current) => current ?? null);
      setRefreshFailed(true);
    }
  };
  const reloadNow = useEffectEvent(() => void reload());
  useEffect(() => {
    reloadNow();
    const timer = setInterval(reloadNow, POLL_MS);
    const unlisten = onChecklistChange(
      (missions) => (missions.length === 0 || missions.includes(uid)) && reloadNow(),
    );
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- invalidation counter, not a DOM ref
      generation.current++;
      clearInterval(timer);
      unlisten();
    };
  }, [uid]);
  const writerUid = writer?.uid;
  useEffect(() => {
    // Subscribed, TAK streams the checklist's changes as it does for ATAK.
    if (writerUid)
      ensureSubscribed(uid, writerUid).catch((err) =>
        console.warn(`Couldn't subscribe to TAK checklist ${uid}`, err),
      );
  }, [uid, writerUid]);
  const toggle = (task: ChecklistTask) => {
    if (!writer) return;
    void run("Task not updated", async () => {
      await setTaskComplete(writer, uid, task, !isComplete(task));
      await reload();
    });
  };
  const header = (
    <Group gap="xs" wrap="nowrap">
      <ActionIcon
        variant="subtle"
        color="gray"
        onClick={onBack}
        aria-label={t("tak.checklists.backToChecklists")}
      >
        <IconArrowLeft size={16} />
      </ActionIcon>
      <Text fw={600} truncate>
        {checklist?.name ?? t("tak.checklists.checklist")}
      </Text>
    </Group>
  );
  if (checklist === undefined)
    return (
      <Stack gap="xs">
        {header}
        <Loader size="xs" m="xs" />
      </Stack>
    );
  if (checklist === null)
    return (
      <Stack gap="xs" h="100%">
        {header}
        <Placeholder
          title={t("tak.checklists.couldnTLoadTheChecklist")}
          detail={t("tak.checklists.itMayHaveBeenStopped")}
        />
      </Stack>
    );
  const { done, total } = progress(checklist);
  return (
    <Stack gap="xs" h="100%">
      {header}
      {refreshFailed && (
        <StaleNotice onRetry={() => void reload()}>
          {t("tak.checklists.staleAsOf", {
            time: refreshedAt ? formatClockTime(refreshedAt) : t("tak.checklists.earlier"),
          })}
        </StaleNotice>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        <Stack gap="sm">
          {checklist.description && (
            <Text fz="sm" style={{ whiteSpace: "pre-wrap" }}>
              {checklist.description}
            </Text>
          )}
          <Text fz="xs" c="dimmed">
            {t("tak.checklists.complete", { done, total })}
            {checklist.templateName
              ? t("tak.checklists.fromTemplate", { name: checklist.templateName })
              : ""}
            {checklist.startTime
              ? t("tak.checklists.startedAt", { time: formatShortDateTime(checklist.startTime) })
              : ""}
            {checklist.creatorCallsign ? ` by ${checklist.creatorCallsign}` : ""}
          </Text>
          <Stack gap={4}>
            {checklist.tasks.map((task) => (
              <TaskRow
                key={task.uid}
                task={task}
                columns={checklist.columns}
                writeReason={writer ? undefined : readOnlyReason}
                busy={busy}
                onToggle={() => toggle(task)}
              />
            ))}
          </Stack>
          {writer && checklist.creatorUid === writer.uid && (
            <Group>
              <StopChecklist
                checklist={checklist}
                onStop={() =>
                  writer &&
                  void run("Checklist not stopped", () => stopChecklist(writer, uid)).then(
                    (ok) => ok && onBack(),
                  )
                }
              />
            </Group>
          )}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
