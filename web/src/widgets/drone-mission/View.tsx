import {
  Button,
  Center,
  Group,
  Loader,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { getRouteApi } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { EventResponse } from "../../api.ts";
import { Placeholder } from "../../components/Placeholder.tsx";
import type { WidgetViewProps } from "../../dashboard/registry.ts";
import { useCallsign } from "../../tak/identity.ts";
import { displayMgrs } from "../../tak/mgrs.ts";
import { useNow } from "../../use-now.ts";
import { useRecords } from "../drone-shared/live.ts";
import { lossDefaults, planLoss } from "../drone-shared/loss.ts";
import { LossPicker } from "../drone-shared/LossPicker.tsx";
import {
  clock,
  corridorReference,
  dataOf,
  DRONE_TYPE,
  FUZE_TYPE,
  missionTasks,
  MUNITION_TYPE,
  ownTeam,
  reference,
  RESULTS,
  SPOOL_TYPE,
  TASK_TYPE,
  taskStatus,
  TEAM_TYPE,
  text,
} from "../drone-shared/model.ts";
import {
  Fact,
  FactBox,
  MGRS_LABEL,
  ResourceFailure,
  TaskHeader,
  taskMgrs,
} from "../drone-shared/parts.tsx";
import {
  heldAmounts,
  planAllocation,
  shownDrones,
  shownSupplies,
  stockLines,
  taskKit,
} from "../drone-shared/stock.ts";
import { StockPicker } from "../drone-shared/StockPicker.tsx";
import { WithTeamUavops } from "../drone-shared/TakTeamWork.tsx";
import { taskStart, taskTimeRange, timeText } from "../drone-shared/times.ts";
import { useTaskAction } from "../drone-shared/useTaskAction.ts";
import { actionErrors, canDo } from "../drone-shared/workflow.ts";
import type { DroneMissionConfig } from "./widget.ts";

const dashboardRoute = getRouteApi("/d/$dashboardId");

const Loading = () => (
  <Center h="100%">
    <Loader size="sm" />
  </Center>
);

export default function DroneMissionView({ config }: WidgetViewProps<DroneMissionConfig>) {
  const callsign = useCallsign();
  const teams = useRecords(TEAM_TYPE);
  if (callsign === undefined || teams === null) return <Loading />;
  if (!callsign)
    return <Placeholder title="Ei käyttäjää" detail="Kirjautunutta tunnusta ei saatu." />;
  const team = ownTeam(teams, callsign);
  if (!team)
    return <Placeholder title="Ei tiimiä" detail={`${callsign} ei kuulu mihinkään tiimiin.`} />;
  return (
    <WithTeamUavops team={team}>
      <TeamMission key={team.eventId} teamId={team.eventId} show={config.show ?? "both"} />
    </WithTeamUavops>
  );
}

const TeamMission = ({ teamId, show }: { teamId: string; show: DroneMissionConfig["show"] }) => {
  const { event: selected } = dashboardRoute.useSearch();
  const tasks = useRecords(TASK_TYPE, [{ path: "tiimi.eventId", value: teamId }]);
  const action = useTaskAction();
  if (tasks === null) return <Loading />;
  const { current, next } = missionTasks(tasks, teamId, selected);
  if (!current)
    return <Placeholder title="Ei tehtävää" detail="Tiimillä ei ole avointa tehtävää." />;
  return (
    <Stack h="100%" gap={0} style={{ overflowY: "auto" }}>
      {action.failed.length > 0 && (
        <Stack p="sm" pb={0}>
          <ResourceFailure
            failed={action.failed}
            retrying={action.retrying}
            onRetry={action.retry}
          />
        </Stack>
      )}
      {show !== "report" && (
        <TaskCard key={current.eventId} task={current} next={next} tasks={tasks} action={action} />
      )}
      {show !== "task" && (
        // Keyed by the status too: the losses start from the gear the task took at Valmis lähtöön.
        <Report key={`${current.eventId}:${taskStatus(current)}`} task={current} action={action} />
      )}
    </Stack>
  );
};

type TaskAction = ReturnType<typeof useTaskAction>;

/** `message`: whether this part shows the last refusal (one part does, when both are on screen). */
const Footer = ({
  action,
  message,
  children,
}: {
  action: TaskAction;
  message: boolean;
  children: ReactNode;
}) => (
  <Group
    justify="space-between"
    wrap="nowrap"
    p="sm"
    style={{ borderTop: "1px solid var(--mantine-color-dark-5)" }}
  >
    <Text fz="xs" c="danger.4" role="status" style={{ minWidth: 0 }}>
      {message && action.message}
    </Text>
    {children}
  </Group>
);

/** `tasks`: the team's tasks, whose unfinished ones hold part of its stock. */
const TaskCard = ({
  task,
  next,
  tasks,
  action,
}: {
  task: EventResponse;
  next?: EventResponse;
  tasks: EventResponse[];
  action: TaskAction;
}) => {
  const data = dataOf(task);
  const status = taskStatus(task);
  const huomio = text(data.toc_huomio);
  // Before Valmis lähtöön the team picks what it takes from its own stock.
  const picking = canDo(status, "ready");
  const teams = useRecords(TEAM_TYPE);
  const team = teams?.find((t) => t.eventId === reference(data.tiimi)?.eventId);
  const lists = [
    useRecords(DRONE_TYPE),
    useRecords(SPOOL_TYPE),
    useRecords(MUNITION_TYPE),
    useRecords(FUZE_TYPE),
  ];
  const loaded = teams !== null && lists.every((l) => l !== null);
  const resources = lists.flatMap((l) => l ?? []);
  const [amounts, setAmounts] = useState<Record<string, string | number>>(() =>
    Object.fromEntries(taskKit(task).map((a) => [a.eventId, a.maara])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  // TOC's frequencies, which the team may change until Valmis lähtöön.
  const [ohjaus, setOhjaus] = useState(text(data.ohjaustaajuus));
  const [video, setVideo] = useState(text(data.videotaajuus));
  // Free = the team's stock minus what its other unfinished tasks took.
  const lines = team
    ? stockLines(team, resources, heldAmounts(tasks, team.eventId, task.eventId))
    : [];
  const allocation = planAllocation(lines, amounts);

  const ready = () => {
    const a = {
      kind: "ready" as const,
      kalusto: allocation.kalusto,
      ohjaustaajuus: ohjaus,
      videotaajuus: video,
    };
    const found = { ...actionErrors(a), ...allocation.errors };
    setErrors(found);
    if (!Object.keys(found).length) void action.run(task, a);
  };
  return (
    <Stack gap={0} style={{ flex: 1, minHeight: 0 }}>
      <Stack gap="sm" p="sm" style={{ flex: 1 }}>
        <TaskHeader
          task={task}
          status={
            <Text fz="sm" c="dimmed">
              Vaihe:{" "}
              <Text span c="gray.0">
                {status}
              </Text>
            </Text>
          }
        />
        <FactBox cols={3}>
          <Fact label="Aika" value={taskTimeRange(task)} />
          <Fact label="Kohde" value={displayMgrs(text(data.kohde))} wrap />
          <Fact label={MGRS_LABEL} value={taskMgrs(task)} />
          <Fact label="Käytävä" value={corridorReference(data.kaytava)?.label ?? ""} />
          {!picking && <Fact label="Ohjaustaajuus" value={text(data.ohjaustaajuus)} />}
          {!picking && <Fact label="Videotaajuus" value={text(data.videotaajuus)} />}
          {!picking && <Fact label="Droonit" value={shownDrones(task)} />}
          {!picking && <Fact label="Muu kalusto" value={shownSupplies(task)} />}
        </FactBox>
        {picking && (
          <SimpleGrid cols={2} spacing="sm">
            <TextInput
              label="Ohjaustaajuus"
              maxLength={40}
              value={ohjaus}
              onChange={(e) => setOhjaus(e.currentTarget.value)}
            />
            <TextInput
              label="Videotaajuus"
              maxLength={40}
              value={video}
              onChange={(e) => setVideo(e.currentTarget.value)}
            />
          </SimpleGrid>
        )}
        {picking && !loaded && <Loader size="sm" />}
        {picking && loaded && (
          <StockPicker
            team={team?.header ?? reference(data.tiimi)?.label ?? ""}
            lines={lines}
            amounts={amounts}
            errors={errors}
            onChange={(id, value) => {
              setAmounts((prev) => ({ ...prev, [id]: value }));
              setErrors({});
            }}
          />
        )}
        {huomio && (
          <Text fz="sm" style={{ whiteSpace: "pre-wrap" }}>
            <Text span c="dimmed">
              Huomio:{" "}
            </Text>
            {huomio}
          </Text>
        )}
        {next && (
          <Text fz="sm" c="dimmed">
            Seuraava:{" "}
            <Text span c="gray.0">
              {[next.header, timeText(taskStart(next))].filter(Boolean).join(" · ")}
            </Text>
          </Text>
        )}
      </Stack>
      <Footer action={action} message={!canDo(status, "report")}>
        {canDo(status, "ready") && (
          <Button
            size="xs"
            disabled={!action.ready || !loaded}
            loading={action.busy}
            onClick={ready}
          >
            Valmis lähtöön
          </Button>
        )}
        {canDo(status, "launch") && (
          <Button
            size="xs"
            disabled={!action.ready}
            loading={action.busy}
            onClick={() => action.run(task, { kind: "launch" })}
          >
            Lähtö
          </Button>
        )}
      </Footer>
    </Stack>
  );
};

const Report = ({ task, action }: { task: EventResponse; action: TaskAction }) => {
  const data = dataOf(task);
  const status = taskStatus(task);
  const flying = canDo(status, "report");
  const now = useNow(30_000);
  const [tulos, setTulos] = useState("");
  const [havainnot, setHavainnot] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  // What the task took, and how much of it was lost: consumables start used up.
  const kit = taskKit(task);
  const [lost, setLost] = useState<Record<string, string | number>>(() =>
    lossDefaults(kit, "report"),
  );
  const loss = planLoss(kit, lost);

  const send = () => {
    const report = { kind: "report" as const, tulos, havainnot, menetetty: loss.menetetty };
    const found = { ...actionErrors(report), ...loss.errors };
    setErrors(found);
    if (!Object.keys(found).length) void action.run(task, report);
  };

  return (
    <Stack gap={0} style={{ flex: 1, minHeight: 0 }}>
      <Stack gap="sm" p="sm" style={{ flex: 1 }}>
        <FactBox cols={2}>
          <Fact label="Alkoi" value={clock(data.alkoi)} />
          <Fact label="Päättyi" value={flying ? clock(new Date(now).toISOString()) : ""} />
        </FactBox>
        <Select
          label="Tulos"
          required
          disabled={!flying}
          data={[...RESULTS]}
          value={tulos || null}
          error={errors.tulos}
          onChange={(v) => {
            setTulos(v ?? "");
            setErrors({});
          }}
        />
        <Textarea
          label="Havainnot"
          required
          disabled={!flying}
          autosize
          minRows={3}
          value={havainnot}
          error={errors.havainnot}
          onChange={(e) => {
            setHavainnot(e.currentTarget.value);
            setErrors({});
          }}
        />
        {kit.length > 0 && (
          <LossPicker
            kit={kit}
            amounts={lost}
            errors={errors}
            disabled={!flying}
            onChange={(id, value) => {
              setLost((prev) => ({ ...prev, [id]: value }));
              setErrors({});
            }}
          />
        )}
      </Stack>
      <Footer action={action} message={flying}>
        <Button size="xs" disabled={!flying || !action.ready} loading={action.busy} onClick={send}>
          Lähetä
        </Button>
      </Footer>
    </Stack>
  );
};
