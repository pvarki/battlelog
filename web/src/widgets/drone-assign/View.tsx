import {
  Button,
  Center,
  Group,
  Loader,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import type { EventResponse } from "../../api.ts";
import { Placeholder } from "../../components/Placeholder.tsx";
import { useLiveEvent, useRecords } from "../drone-shared/live.ts";
import { lossDefaults, lossText, planLoss } from "../drone-shared/loss.ts";
import { LossPicker } from "../drone-shared/LossPicker.tsx";
import {
  CORRIDOR_TYPE,
  type CorridorRef,
  corridorReference,
  dataOf,
  pickerOptions,
  type Reference,
  reference,
  TASK_TYPE,
  taskStatus,
  TEAM_TYPE,
  text,
} from "../drone-shared/model.ts";
import { ResourceFailure, TargetBox, TaskHeader } from "../drone-shared/parts.tsx";
import { taskKit } from "../drone-shared/stock.ts";
import { TakTaskPanel } from "../drone-shared/TakTaskPanel.tsx";
import type { TakTask } from "../drone-shared/uavops.ts";
import { useTaskAction } from "../drone-shared/useTaskAction.ts";
import { WithUavops } from "../drone-shared/WithUavops.tsx";
import { actionErrors, canDo } from "../drone-shared/workflow.ts";
import { CorridorSelect } from "./CorridorSelect.tsx";

const dashboardRoute = getRouteApi("/d/$dashboardId");

const NONE_SELECTED = (
  <Placeholder title="Ei valittua tehtävää" detail="Valitse tehtävä jonosta." />
);

export default function DroneAssignView() {
  const { event, tak } = dashboardRoute.useSearch();
  if (event) return <SelectedTask key={event} eventId={event} />;
  // A UAVOps item from TAK, selected by its uid; any other TAK selection is no task here.
  if (tak) return <WithUavops>{(items) => <SelectedTak uid={tak} items={items} />}</WithUavops>;
  return NONE_SELECTED;
}

const SelectedTak = ({ uid, items }: { uid: string; items: readonly TakTask[] | undefined }) => {
  if (items === undefined)
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );
  const item = items.find((t) => t.uid === uid);
  // Keyed by the item, so what one request's actions held (a team picked, a reason asked) never acts on the next.
  return item ? <TakTaskPanel key={item.uid} item={item} /> : NONE_SELECTED;
};

const SelectedTask = ({ eventId }: { eventId: string }) => {
  const task = useLiveEvent(eventId);
  if (task === undefined)
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );
  if (task === null || task.type !== TASK_TYPE)
    return <Placeholder title="Ei lentotehtävä" detail="Valitse tehtävä jonosta." />;
  return <AssignForm task={task} />;
};

const toReference = (options: { value: string; label: string }[], id: string | null) => {
  const o = options.find((x) => x.value === id);
  return o ? { eventId: o.value, label: o.label } : undefined;
};

const AssignForm = ({ task }: { task: EventResponse }) => {
  const data = dataOf(task);
  const status = taskStatus(task);
  const editable = canDo(status, "assign");
  const teams = useRecords(TEAM_TYPE) ?? [];
  const corridors = useRecords(CORRIDOR_TYPE) ?? [];
  const [tiimi, setTiimi] = useState<Reference | undefined>(reference(data.tiimi));
  const [kaytava, setKaytava] = useState<CorridorRef | undefined>(corridorReference(data.kaytava));
  const [ohjaus, setOhjaus] = useState(text(data.ohjaustaajuus));
  const [video, setVideo] = useState(text(data.videotaajuus));
  const [huomio, setHuomio] = useState(text(data.toc_huomio));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  // What of the gear the task took was lost before take-off; set when Peru opens.
  const kit = taskKit(task);
  const [lost, setLost] = useState<Record<string, string | number>>({});
  const loss = planLoss(kit, lost);
  const losses = lossText(task);
  const action = useTaskAction();

  const teamOptions = pickerOptions(teams, tiimi);

  const assign = () => {
    const a = {
      kind: "assign" as const,
      tiimi,
      kaytava,
      ohjaustaajuus: ohjaus,
      videotaajuus: video,
      huomio,
    };
    const found = actionErrors(a);
    setErrors(found);
    if (!Object.keys(found).length) void action.run(task, a);
  };

  const cancel = async () => {
    const found = { ...(reason.trim() ? {} : { reason: "Pakollinen" }), ...loss.errors };
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    if (await action.run(task, { kind: "cancel", reason, menetetty: loss.menetetty })) {
      setCancelling(false);
      setReason("");
    }
  };

  return (
    <Stack h="100%" gap={0}>
      <Modal opened={cancelling} onClose={() => setCancelling(false)} title="Peru tehtävä" centered>
        <Stack gap="sm">
          <Textarea
            label="Syy"
            required
            autosize
            minRows={2}
            value={reason}
            error={errors.reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setErrors({});
            }}
          />
          {kit.length > 0 && (
            <LossPicker
              kit={kit}
              amounts={lost}
              errors={errors}
              onChange={(id, value) => {
                setLost((prev) => ({ ...prev, [id]: value }));
                setErrors({});
              }}
            />
          )}
          {action.message && (
            <Text fz="xs" c="danger.4" role="status">
              {action.message}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setCancelling(false)}>
              Takaisin
            </Button>
            <Button
              size="xs"
              color="danger"
              disabled={!action.ready}
              loading={action.busy}
              onClick={cancel}
            >
              Peru tehtävä
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Stack gap="sm" p="sm" style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <TaskHeader
          task={task}
          status={
            status !== "Pyyntö" && (
              <Text fz="sm" c="dimmed">
                Vaihe:{" "}
                <Text span c="gray.0">
                  {status ?? "—"}
                </Text>
              </Text>
            )
          }
        />
        <TargetBox task={task} />
        {losses && (
          <Text fz="sm">
            <Text span c="dimmed">
              Menetetty:{" "}
            </Text>
            {losses}
          </Text>
        )}
        {action.failed.length > 0 && (
          <ResourceFailure
            failed={action.failed}
            retrying={action.retrying}
            onRetry={action.retry}
          />
        )}
        <SimpleGrid cols={2} spacing="sm">
          <Select
            label="Tiimi"
            required
            searchable
            disabled={!editable}
            data={teamOptions}
            placeholder={teamOptions.length ? "Valitse…" : "Ei vapaita"}
            value={tiimi?.eventId ?? null}
            error={errors.tiimi}
            onChange={(id) => {
              setTiimi(toReference(teamOptions, id));
              setErrors({});
            }}
          />
          <CorridorSelect
            slots={corridors}
            value={kaytava}
            onChange={setKaytava}
            disabled={!editable}
          />
          <TextInput
            label="Ohjaustaajuus"
            disabled={!editable}
            maxLength={40}
            value={ohjaus}
            onChange={(e) => setOhjaus(e.currentTarget.value)}
          />
          <TextInput
            label="Videotaajuus"
            disabled={!editable}
            maxLength={40}
            value={video}
            onChange={(e) => setVideo(e.currentTarget.value)}
          />
        </SimpleGrid>
        <Textarea
          label="Huomio tiimille"
          disabled={!editable}
          autosize
          minRows={3}
          maxRows={10}
          maxLength={2000}
          value={huomio}
          onChange={(e) => setHuomio(e.currentTarget.value)}
        />
      </Stack>
      <Group
        justify="space-between"
        wrap="nowrap"
        p="sm"
        style={{ borderTop: "1px solid var(--mantine-color-dark-5)" }}
      >
        <Text fz="xs" c="danger.4" role="status" style={{ minWidth: 0 }}>
          {action.message}
        </Text>
        <Group gap="xs" wrap="nowrap">
          {canDo(status, "cancel") && (
            <Button
              size="xs"
              variant="default"
              disabled={action.busy || !action.ready}
              onClick={() => {
                // A cancelled task never flew: nothing starts lost.
                setLost(lossDefaults(kit, "cancel"));
                setErrors({});
                setCancelling(true);
              }}
            >
              Peru
            </Button>
          )}
          {editable && (
            <Button size="xs" disabled={!action.ready} loading={action.busy} onClick={assign}>
              Kohdista
            </Button>
          )}
        </Group>
      </Group>
    </Stack>
  );
};
