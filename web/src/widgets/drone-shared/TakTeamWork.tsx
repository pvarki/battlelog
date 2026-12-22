import {
  Badge,
  Box,
  Button,
  Group,
  Loader,
  NumberInput,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import { type ReactNode, useEffect, useState } from "react";
import type { EventResponse } from "../../api.ts";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { formatClockTime } from "../../time.ts";
import { pickValues } from "../drone-desk/board/read.ts";
import type { MissionResult, MissionState } from "../drone-desk/wire/uavops.ts";
import { type TeamUnit, teamUnit } from "./model.ts";
import { TAK_PRIORITY_WORDS } from "./uavops.ts";
import { reportTiles, type Step, teamNext } from "./uavops-mission.ts";
import { type TeamMission, type TeamRequest, teamWork, unitPath } from "./uavops-team.ts";
import { REASONS } from "./uavops-write.ts";
import { useUavopsReading } from "./useUavops.ts";
import { useUavopsArchive } from "./useUavopsArchive.ts";
import { useUavopsWrite } from "./useUavopsWrite.ts";

export const CANNOT_TAKE =
  "Kohteen merkki ei ole FIRES-syötteessä vihollisena tai tuntemattomana, joten tehtävää ei voi ottaa.";
const NO_COPY = "Tehtävän kopio puuttuu UAV-syötteestä.";

/** The team's buttons by the state they move to, as a Finnish phone names them; Executing after an ending is Back to flying. */
const STEP_WORDS: Partial<Record<MissionState, string>> = {
  acc: "Hyväksy",
  exe: "Nousi ilmaan",
  lnd: "Laskeutunut",
  exp: "Käytetty",
  lost: "Menetetty",
  abort: "Keskeytä",
  done: "Raportoi",
};
const BACK_TO_FLYING = "Takaisin lentoon";

/** `Report.Tile`s as a Finnish phone words them. */
export const TILE_WORDS: Partial<Record<MissionResult, string>> = {
  dest: "Tuhottu",
  hit: "Osuma",
  miss: "Ohi",
  nil: "Ei havaintoja",
  full: "Tehty kokonaan",
  part: "Osittain tehty",
};

/**
 * The Pair view with its team's UAVOps work under it: with the OpenDefence plugins support on and an ORBAT unit set
 * for the team (in Hallinta), the requests the team may take and its unit's missions, with the steps the plugin lets
 * a team take. Otherwise `children` alone: a team without a unit has no UAVOps work to show.
 */
export const WithTeamUavops = ({
  team,
  children,
}: {
  team: EventResponse;
  children: ReactNode;
}) => {
  const plugins = useOpendefencePlugins();
  const unit = teamUnit(team);
  return plugins === true && unit ? (
    <Stack h="100%" gap={0}>
      <Box style={{ flex: 1, minHeight: 0 }}>{children}</Box>
      <Box
        p="sm"
        mah="50%"
        style={{ overflowY: "auto", borderTop: "1px solid var(--mantine-color-dark-5)" }}
      >
        <Stack gap="xs">
          <SectionHeading>UAVOps (TAK)</SectionHeading>
          <Work unit={unit} />
        </Stack>
      </Box>
    </Stack>
  ) : (
    children
  );
};

/** The unit's value in a request's pick (`Whos.valueOf`), made once the hash is done. */
const usePickValue = (unit: string): string | undefined => {
  const [value, setValue] = useState<{ unit: string; value?: string }>();
  useEffect(() => {
    let current = true;
    void pickValues([unit]).then(
      (values) => current && setValue({ unit, value: values.get(unit) }),
      () => current && setValue({ unit }),
    );
    return () => {
      current = false;
    };
  }, [unit]);
  return value?.unit === unit ? value.value : undefined;
};

const Work = ({ unit }: { unit: TeamUnit }) => {
  const reading = useUavopsReading();
  // The team's view keeps BattleLog's record of each ended mission too, as the HQ and TOC views do.
  useUavopsArchive(reading);
  const value = usePickValue(unit.id);
  const write = useUavopsWrite();
  if (reading === undefined) return <Loader size="xs" />;
  if (reading === null)
    return (
      <Text fz="xs" c="dimmed">
        UAV- ja FIRES-syötteitä ei saatu TAKista.
      </Text>
    );
  const { requests, missions, highest } = teamWork(
    reading.shown.read,
    reading.shown.uav,
    reading.setup,
    unit.id,
    value,
    reading.now,
  );
  const path = unitPath(reading.setup, unit);
  const ready = write.blocked === undefined && !write.busy;
  return (
    <Stack gap="xs">
      {write.blocked && write.blocked !== "off" && (
        <Text fz="xs" c="dimmed" role="status">
          {write.blocked}
        </Text>
      )}
      {requests.length === 0 && missions.length === 0 && (
        <Text fz="xs" c="dimmed">
          Ei UAVOps-pyyntöjä eikä -tehtäviä yksikölle {path}.
        </Text>
      )}
      {requests.map((r) => (
        <RequestRow
          key={r.uid}
          request={r}
          ready={ready}
          busy={write.busy}
          onTake={(minutes) =>
            r.taking
              ? write.take(r.taking, r.answering, { id: unit.id, path }, minutes, highest)
              : Promise.resolve(false)
          }
        />
      ))}
      {missions.map((m) => (
        <MissionRow
          key={m.uid}
          item={m}
          ready={ready}
          busy={write.busy}
          onStep={(step) =>
            m.event
              ? write.step(m.event, m.mission, step, m.answering, path)
              : Promise.resolve(false)
          }
        />
      ))}
      {write.message && (
        <Text fz="xs" c="danger.4" role="status">
          {write.message}
        </Text>
      )}
    </Stack>
  );
};

const Row = ({
  title,
  urgent,
  priority,
  line,
  children,
}: {
  title: string;
  urgent: boolean;
  priority: string;
  line: string;
  children: ReactNode;
}) => (
  <Stack gap={4} p="xs" bg="dark.8" style={{ borderRadius: "var(--mantine-radius-md)" }}>
    <Group gap="xs" wrap="nowrap" justify="space-between">
      <Group gap={6} wrap="nowrap" miw={0}>
        <Badge size="xs" variant="outline" color="gray" style={{ flexShrink: 0 }}>
          TAK
        </Badge>
        <Text fw={700} fz="sm" truncate>
          {title}
        </Text>
      </Group>
      <Text fz="xs" fw={600} tt="uppercase" c={urgent ? "warning.4" : "dimmed"}>
        {priority}
      </Text>
    </Group>
    <Text fz="xs" c="dimmed">
      {line}
    </Text>
    {children}
  </Stack>
);

const RequestRow = ({
  request,
  ready,
  busy,
  onTake,
}: {
  request: TeamRequest;
  ready: boolean;
  busy: boolean;
  onTake: (minutes: number) => Promise<boolean>;
}) => {
  const [minutes, setMinutes] = useState<string | number>(60);
  const valid =
    typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440;
  return (
    <Row
      title={request.title}
      urgent={request.urgent}
      priority={request.priority}
      line={[
        "UAVOps-pyyntö",
        request.kind,
        request.target,
        request.asker && `pyytäjä ${request.asker}`,
        `pyydetty ${formatClockTime(request.askedAt)}`,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      {request.taking ? (
        <Group gap="xs" wrap="nowrap" align="flex-end">
          <NumberInput
            size="xs"
            w={110}
            label="Kesto (min)"
            min={1}
            max={1440}
            allowDecimal={false}
            value={minutes}
            onChange={setMinutes}
          />
          <Button
            size="xs"
            variant="default"
            disabled={!ready || !valid}
            loading={busy}
            onClick={() => {
              if (typeof minutes === "number") void onTake(minutes);
            }}
          >
            Ota tehtävä
          </Button>
        </Group>
      ) : (
        <Text fz="xs" c="dimmed">
          {CANNOT_TAKE}
        </Text>
      )}
    </Row>
  );
};

type Asking = "abort" | "lost" | "report";

const MissionRow = ({
  item,
  ready,
  busy,
  onStep,
}: {
  item: TeamMission;
  ready: boolean;
  busy: boolean;
  onStep: (step: Step) => Promise<boolean>;
}) => {
  const { mission } = item;
  const [asking, setAsking] = useState<Asking>();
  const [tile, setTile] = useState<MissionResult>();
  const [comment, setComment] = useState("");
  const can = ready && item.event !== undefined;
  const go = (step: Step) => {
    void onStep(step).then((ok) => {
      if (ok) {
        setAsking(undefined);
        setTile(undefined);
        setComment("");
      }
    });
  };
  const next = teamNext(mission.kind, mission.state);
  const label = (to: MissionState) =>
    to === "exe" && mission.state !== "acc" ? BACK_TO_FLYING : (STEP_WORDS[to] ?? to);
  const press = (to: MissionState) => {
    if (to === "abort" || to === "lost") setAsking(to);
    else if (to === "done") setAsking("report");
    else go({ to });
  };

  const actions = (() => {
    if (asking === "abort")
      return (
        <Stack gap={4}>
          <Text fz="xs" c="dimmed">
            Miksi keskeytetään?
          </Text>
          <Group gap={6}>
            {REASONS.map((r) => (
              <Button
                key={r.value}
                size="xs"
                variant="default"
                disabled={!can}
                onClick={() => go({ to: "abort", reason: r.value })}
              >
                {r.label}
              </Button>
            ))}
            <Button size="xs" variant="subtle" color="gray" onClick={() => setAsking(undefined)}>
              Peruuta
            </Button>
          </Group>
        </Stack>
      );
    if (asking === "lost")
      return (
        <Group gap={6}>
          <Text fz="xs" c="dimmed">
            Menetetty?
          </Text>
          <Button
            size="xs"
            variant="default"
            color="danger"
            disabled={!can}
            onClick={() => go({ to: "lost" })}
          >
            Menetetty
          </Button>
          <Button size="xs" variant="subtle" color="gray" onClick={() => setAsking(undefined)}>
            Peruuta
          </Button>
        </Group>
      );
    if (asking === "report")
      return (
        <Stack gap={4}>
          <Text fz="xs" c="dimmed">
            {mission.kind === "recon" ? "Mitä lennokki näki?" : "Mitä maalissa tapahtui?"}
          </Text>
          <Group gap={6}>
            {reportTiles(mission.kind).map((t) => (
              <Button
                key={t}
                size="xs"
                variant={tile === t ? "filled" : "default"}
                aria-pressed={tile === t}
                onClick={() => setTile(t)}
              >
                {TILE_WORDS[t]}
              </Button>
            ))}
          </Group>
          <Textarea
            size="xs"
            label="Kommentti"
            placeholder="Vapaaehtoinen"
            maxLength={140}
            autosize
            value={comment}
            onChange={(e) => setComment(e.currentTarget.value)}
          />
          <Group gap={6}>
            <Button
              size="xs"
              disabled={!can || tile === undefined}
              loading={busy}
              onClick={() => go({ to: "done", result: tile, comment })}
            >
              Lähetä
            </Button>
            <Button size="xs" variant="subtle" color="gray" onClick={() => setAsking(undefined)}>
              Peruuta
            </Button>
          </Group>
        </Stack>
      );
    return (
      <Group gap={6}>
        {next.map((to) => (
          <Button
            key={to}
            size="xs"
            variant="default"
            color={to === "abort" || to === "lost" ? "danger" : undefined}
            disabled={!can}
            loading={busy && to !== "abort" && to !== "lost" && to !== "done"}
            onClick={() => press(to)}
          >
            {label(to)}
          </Button>
        ))}
      </Group>
    );
  })();

  return (
    <Row
      title={item.title}
      urgent={mission.priority === "high"}
      priority={TAK_PRIORITY_WORDS[mission.priority]}
      line={[
        "UAVOps-tehtävä",
        item.kind,
        item.target,
        `${formatClockTime(item.start)}–${formatClockTime(item.end)}`,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <Text fz="sm" c="dimmed">
        Vaihe:{" "}
        <Text span c="gray.0">
          {item.state}
        </Text>
      </Text>
      {item.event === undefined ? (
        <Text fz="xs" c="dimmed">
          {NO_COPY}
        </Text>
      ) : (
        actions
      )}
    </Row>
  );
};
