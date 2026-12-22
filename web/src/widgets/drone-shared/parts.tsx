import { ActionIcon, Alert, Box, Button, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import type { EventResponse } from "../../api.ts";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { displayMgrs, mgrsAt } from "../../tak/mgrs.ts";
import {
  dataOf,
  isUrgent,
  priorityLabel,
  TEAM_STATE_LABELS,
  type TeamState,
  text,
} from "./model.ts";
import { taskLater, taskTimeRange, timeText } from "./times.ts";
import type { ResourceChange } from "./workflow.ts";

/** Name, priority (urgent in warning colour) and `type · start–end`. */
export const TaskHeader = ({ task, status }: { task: EventResponse; status?: ReactNode }) => {
  const data = dataOf(task);
  const kind = text(data.tehtavatyyppi);
  const time = taskTimeRange(task);
  return (
    <Stack gap={2}>
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Text fw={700} fz="md" truncate>
          {task.header}
        </Text>
        <Text
          fz="xs"
          fw={600}
          tt="uppercase"
          c={isUrgent(task) ? "warning.4" : "dimmed"}
          style={{ letterSpacing: "0.04em", flexShrink: 0 }}
        >
          {priorityLabel(task)}
        </Text>
      </Group>
      <Text fz="sm" c="dimmed">
        {[kind, time].filter(Boolean).join(" · ")}
      </Text>
      {status}
    </Stack>
  );
};

/** A label over a value, for the info boxes; `wrap` shows long text whole instead of cut. */
export const Fact = ({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) => (
  <Stack gap={2} miw={0}>
    <Text fz="xs" c="dimmed">
      {label}
    </Text>
    <Text
      fz="sm"
      fw={600}
      c="gray.0"
      truncate={!wrap}
      style={{ fontVariantNumeric: "tabular-nums", overflowWrap: wrap ? "anywhere" : undefined }}
    >
      {value || "—"}
    </Text>
  </Stack>
);

export const FactBox = ({ cols, children }: { cols: number; children: ReactNode }) => (
  <Box p="sm" bg="dark.8" style={{ borderRadius: "var(--mantine-radius-md)" }}>
    <SimpleGrid cols={cols} spacing="sm" verticalSpacing="xs">
      {children}
    </SimpleGrid>
  </Box>
);

/**
 * The task's location as its 1 m MGRS reference, the text HQ's form showed;
 * empty when it has none.
 */
export const taskMgrs = (task: EventResponse): string =>
  (task.locationPoint && mgrsAt(task.locationPoint)) || "";

/** The target's place in MGRS, next to Kohde. */
export const MGRS_LABEL = "Koordinaatit (MGRS)";

/** Kohde, its coordinates and Time on Target. */
export const TargetBox = ({ task }: { task: EventResponse }) => {
  const data = dataOf(task);
  return (
    <FactBox cols={3}>
      <Fact label="Kohde" value={displayMgrs(text(data.kohde))} wrap />
      <Fact label={MGRS_LABEL} value={taskMgrs(task)} />
      <Fact label="Time on Target" value={timeText(taskLater(task, "tot"))} />
    </FactBox>
  );
};

/** The task moved but its team did not: say which, and offer to try again. */
export const ResourceFailure = ({
  failed,
  retrying,
  onRetry,
}: {
  failed: ResourceChange[];
  retrying: boolean;
  onRetry: () => void;
}) => (
  <Alert p="xs" color="warning" title="Resurssin tila ei päivittynyt">
    <Text fz="xs">{failed.map((f) => `${f.label} → ${TEAM_STATE_LABELS[f.tila]}`).join(", ")}</Text>
    <Button size="compact-xs" variant="default" mt="xs" loading={retrying} onClick={onRetry}>
      Yritä uudelleen
    </Button>
  </Alert>
);

/** A team state's colour, by meaning: Ei käytettävissä is grey (dimmed), out of play rather than an alarm. */
export const TEAM_STATE_COLORS: Record<TeamState, string> = {
  vapaa: "success.4",
  tehtävällä: "accent.4",
  "ei käytettävissä": "dimmed",
};

/** A team's state as coloured text, not a pill. */
export const TeamStateText = ({ state, fz = "sm" }: { state: TeamState; fz?: "xs" | "sm" }) => (
  <Text span fz={fz} fw={600} c={TEAM_STATE_COLORS[state]} style={{ whiteSpace: "nowrap" }}>
    {TEAM_STATE_LABELS[state]}
  </Text>
);

/** A delete button that asks in a ConfirmDialog before it calls `onDelete`. */
export const DeleteButton = ({
  name,
  detail,
  disabled,
  onDelete,
}: {
  name: string;
  /** What follows from deleting it. */
  detail: string;
  disabled?: boolean;
  onDelete: () => void;
}) => {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <ActionIcon
        size="sm"
        variant="subtle"
        color="gray"
        aria-label={`Poista ${name}`}
        title="Poista"
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        <IconTrash size={14} />
      </ActionIcon>
      <ConfirmDialog
        opened={asking}
        title={`Poistetaanko ${name}?`}
        confirmLabel="Poista"
        onConfirm={onDelete}
        onClose={() => setAsking(false)}
      >
        {detail}
      </ConfirmDialog>
    </>
  );
};
