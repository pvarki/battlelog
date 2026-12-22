import { Badge, Box, Button, Center, Group, Loader, Stack, Table, Text } from "@mantine/core";
import { getRouteApi } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { EventResponse } from "../../api.ts";
import { Placeholder } from "../../components/Placeholder.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { useCallsign } from "../../tak/identity.ts";
import { displayMgrs } from "../../tak/mgrs.ts";
import { formatAge, formatClockTime } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { useRecords } from "../drone-shared/live.ts";
import {
  dataOf,
  isUrgent,
  priorityLabel,
  reference,
  TASK_TYPE,
  taskStatus,
  text,
} from "../drone-shared/model.ts";
import { taskLater, taskStart, timeText } from "../drone-shared/times.ts";
import type { TakTask } from "../drone-shared/uavops.ts";
import { isUavopsCopy } from "../drone-shared/uavops-copy.ts";
import { WithUavops } from "../drone-shared/WithUavops.tsx";
import {
  activeWithTak,
  ageOf,
  type ListRow,
  OWN_CHIPS,
  type OwnChip,
  ownRows,
  queueWithTak,
  waitedLong,
} from "./tasks.ts";
import { DEFAULT_WAIT_MINUTES, type DroneTasksConfig } from "./widget.ts";

const dashboardRoute = getRouteApi("/d/$dashboardId");

const Loading = () => (
  <Center h="100%">
    <Loader size="sm" />
  </Center>
);

export default function DroneTasksView({ config }: WidgetViewProps<DroneTasksConfig>) {
  return (
    <WithUavops>
      {(tak) =>
        config.mode === "own" ? (
          <OwnTasks waitMinutes={config.waitMinutes ?? DEFAULT_WAIT_MINUTES} tak={tak ?? []} />
        ) : (
          <Queue tak={tak ?? []} />
        )
      }
    </WithUavops>
  );
}

type Column = {
  label: string;
  cell: (task: EventResponse) => ReactNode;
  /** The cell of a UAVOps item from TAK. */
  tak: (item: TakTask) => ReactNode;
  grow?: boolean;
};

type Row = ListRow<EventResponse>;

const keyOf = (row: Row): string => (row.kind === "task" ? row.task.eventId : `tak:${row.tak.uid}`);

/**
 * Rows that select their item on the dashboard: a task by `?event=`, a UAVOps item from TAK by `?tak=` (its CoT uid,
 * with no event selected). The selected one is highlighted.
 */
const TaskTable = ({ rows, columns }: { rows: Row[]; columns: Column[] }) => {
  const { event: selected, tak: selectedTak } = dashboardRoute.useSearch();
  const navigate = dashboardRoute.useNavigate();
  const isSelected = (row: Row) =>
    row.kind === "task" ? row.task.eventId === selected : !selected && row.tak.uid === selectedTak;
  const select = (row: Row) =>
    void navigate({
      search: (prev) =>
        row.kind === "task"
          ? { ...prev, event: row.task.eventId }
          : { ...prev, event: undefined, tak: row.tak.uid },
      replace: true,
    });
  return (
    <Table fz="sm" stickyHeader horizontalSpacing="xs" verticalSpacing={4} highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          {columns.map((c) => (
            <Table.Th key={c.label} style={{ whiteSpace: "nowrap" }}>
              {c.label}
            </Table.Th>
          ))}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((row) => (
          <Table.Tr
            key={keyOf(row)}
            aria-selected={isSelected(row)}
            bg={isSelected(row) ? "var(--mantine-color-accent-light)" : undefined}
            style={{ cursor: "pointer" }}
            onClick={() => select(row)}
          >
            {columns.map((c) => (
              <Table.Td
                key={c.label}
                style={
                  c.grow ? { width: "100%", maxWidth: 0 } : { whiteSpace: "nowrap", width: "1%" }
                }
              >
                {row.kind === "task" ? c.cell(row.task) : c.tak(row.tak)}
              </Table.Td>
            ))}
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
};

/** A task's name; a UAVOps mission's copy is marked as such, and only shows what TAK said. */
const Name = ({ task }: { task: EventResponse }) =>
  isUavopsCopy(task) ? (
    <Group gap={6} wrap="nowrap" miw={0}>
      <Badge size="xs" variant="outline" color="gray" style={{ flexShrink: 0 }}>
        UAVOps
      </Badge>
      <Text fz="sm" fw={600} c="gray.0" truncate>
        {task.header}
      </Text>
    </Group>
  ) : (
    <Text fz="sm" fw={600} c="gray.0" truncate>
      {task.header}
    </Text>
  );

/** A UAVOps item's name, marked as read from TAK. */
const TakName = ({ item }: { item: TakTask }) => (
  <Group gap={6} wrap="nowrap" miw={0}>
    <Badge size="xs" variant="outline" color="gray" style={{ flexShrink: 0 }}>
      TAK
    </Badge>
    <Text fz="sm" fw={600} c="gray.0" truncate>
      {item.title}
    </Text>
  </Group>
);

const takClock = (ms: number | undefined): string => (ms === undefined ? "—" : formatClockTime(ms));

const Queue = ({ tak }: { tak: readonly TakTask[] }) => {
  const tasks = useRecords(TASK_TYPE, [{ path: "tila", value: "Pyyntö" }]);
  const now = useNow(30_000);
  if (tasks === null) return <Loading />;
  const rows = queueWithTak(tasks, tak);
  if (!rows.length) return <Placeholder title="Jono on tyhjä" detail="Ei uusia pyyntöjä." />;
  const columns: Column[] = [
    {
      label: "Tehtävä",
      grow: true,
      cell: (t) => (
        <Stack gap={0} miw={0}>
          <Name task={t} />
          <Text fz="xs" c="dimmed" truncate>
            {text(dataOf(t).tehtavatyyppi) || "—"} ·{" "}
            <Text span inherit c={isUrgent(t) ? "warning.4" : "dimmed"}>
              {priorityLabel(t)}
            </Text>
          </Text>
        </Stack>
      ),
      tak: (item) => (
        <Stack gap={0} miw={0}>
          <TakName item={item} />
          <Text fz="xs" c="dimmed" truncate>
            {item.kind} · {item.state} ·{" "}
            <Text span inherit c={item.urgent ? "warning.4" : "dimmed"}>
              {item.priority}
            </Text>
          </Text>
        </Stack>
      ),
    },
    {
      label: "Kohde",
      cell: (t) => (
        <Text span fz="sm" c="gray.1" style={{ fontVariantNumeric: "tabular-nums" }}>
          {displayMgrs(text(dataOf(t).kohde)) || "—"}
        </Text>
      ),
      tak: (item) => (
        <Text span fz="sm" c="gray.1" style={{ fontVariantNumeric: "tabular-nums" }}>
          {item.target ?? "—"}
        </Text>
      ),
    },
    {
      label: "Alkaa",
      cell: (t) => timeText(taskStart(t)) || "—",
      tak: (item) => takClock(item.start),
    },
    {
      label: "TOT",
      cell: (t) => (
        <Text span fz="sm" fw={600} c="gray.1">
          {timeText(taskLater(t, "tot")) || "—"}
        </Text>
      ),
      tak: () => "—",
    },
    {
      label: "Odottanut",
      cell: (t) => formatAge(ageOf(t, now)),
      tak: (item) =>
        item.askedAt === undefined ? "—" : formatAge(Math.max(0, now - item.askedAt)),
    },
  ];
  return (
    <Box h="100%" style={{ overflow: "auto" }}>
      <TaskTable rows={rows} columns={columns} />
    </Box>
  );
};

const OwnTasks = ({ waitMinutes, tak }: { waitMinutes: number; tak: readonly TakTask[] }) => {
  const callsign = useCallsign();
  const tasks = useRecords(TASK_TYPE);
  const now = useNow(30_000);
  const [chip, setChip] = useState<OwnChip>("Aktiiviset");
  if (callsign === undefined || tasks === null) return <Loading />;
  if (!callsign)
    return <Placeholder title="Ei käyttäjää" detail="Kirjautunutta tunnusta ei saatu." />;
  const own = ownRows(tasks, callsign);
  // TAK's open UAVOps items are HQ's active ones too: BattleLog cannot yet tell who asked them.
  const rows: Record<OwnChip, Row[]> = {
    Aktiiviset: activeWithTak(own.rows.Aktiiviset, tak),
    Odottaa: activeWithTak(own.rows.Odottaa, []),
    Valmiit: activeWithTak(own.rows.Valmiit, []),
  };
  const counts = { ...own.counts, Aktiiviset: rows.Aktiiviset.length };
  const columns: Column[] = [
    {
      label: "Tehtävä",
      grow: true,
      cell: (t) => <Name task={t} />,
      tak: (item) => <TakName item={item} />,
    },
    { label: "Vaihe", cell: (t) => taskStatus(t) ?? "—", tak: (item) => item.state },
    {
      label: "Tiimi",
      cell: (t) => reference(dataOf(t).tiimi)?.label ?? "—",
      tak: (item) => item.team ?? "—",
    },
    {
      label: "Vastaanotettu",
      cell: (t) =>
        waitedLong(t, now, waitMinutes) ? (
          <Text span fz="sm" fw={700} c="warning.4">
            {formatAge(ageOf(t, now))}
          </Text>
        ) : (
          formatAge(ageOf(t, now))
        ),
      tak: (item) =>
        item.askedAt === undefined ? "—" : formatAge(Math.max(0, now - item.askedAt)),
    },
  ];
  return (
    <Stack h="100%" gap={0}>
      <Group gap={6} px="sm" py={8} wrap="nowrap">
        {OWN_CHIPS.map((c) => (
          <Button
            key={c}
            size="xs"
            radius="xl"
            color="gray"
            variant={c === chip ? "default" : "subtle"}
            aria-pressed={c === chip}
            onClick={() => setChip(c)}
          >
            {c} {counts[c]}
          </Button>
        ))}
      </Group>
      <Box style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        {rows[chip].length ? (
          <TaskTable rows={rows[chip]} columns={columns} />
        ) : (
          <Text fz="sm" c="dimmed" p="sm">
            Ei tehtäviä.
          </Text>
        )}
      </Box>
    </Stack>
  );
};
