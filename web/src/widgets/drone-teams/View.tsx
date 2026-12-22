import {
  ActionIcon,
  Box,
  Button,
  CloseButton,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { EventResponse } from "../../api.ts";
import { WidgetHeaderAction } from "../../dashboard/WidgetHeaderSlot.tsx";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { useUnits } from "../../tak/corridors/units.ts";
import {
  changeMembers,
  heldBy,
  manualToggle,
  setUnit,
  toggleManual,
} from "../drone-shared/hallinta.ts";
import { useRecords } from "../drone-shared/live.ts";
import {
  DRONE_TYPE,
  FUZE_TYPE,
  members,
  MUNITION_TYPE,
  NAME_WARNING,
  SPOOL_TYPE,
  TASK_TYPE,
  TEAM_STATE_LABELS,
  TEAM_TYPE,
  teamState,
  teamUnit,
} from "../drone-shared/model.ts";
import { DeleteButton, TeamStateText } from "../drone-shared/parts.tsx";
import { createRecord, editRecord, type Plan, type SaveResult } from "../drone-shared/records.ts";
import {
  badDroneName,
  heldAmounts,
  resourceName,
  setStock,
  STOCK_TITLES,
  STOCK_TYPES,
  stockLines,
  teamStock,
} from "../drone-shared/stock.ts";
import { useDelete } from "../drone-shared/useDelete.ts";
import { buildTeam, droneCount, memberCount, memberError, teamNameError } from "./teams.ts";

const byHeader = (a: EventResponse, b: EventResponse) =>
  a.header.localeCompare(b.header, "fi", { numeric: true });

export default function DroneTeamsView() {
  const teams = (useRecords(TEAM_TYPE) ?? []).slice().sort(byHeader);
  const resources = [
    ...(useRecords(DRONE_TYPE) ?? []),
    ...(useRecords(SPOOL_TYPE) ?? []),
    ...(useRecords(MUNITION_TYPE) ?? []),
    ...(useRecords(FUZE_TYPE) ?? []),
  ];
  const [openId, setOpenId] = useState<string>();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const deleteRecord = useDelete();

  const save = async (change: () => Promise<SaveResult>) => {
    setMessage("");
    setBusy(true);
    const result = await change();
    setBusy(false);
    if (!result.ok) setMessage(result.message);
    return result.ok;
  };
  const edit = (eventId: string, plan: Plan) => save(() => editRecord(eventId, plan));
  const remove = (eventId: string) => save(() => deleteRecord(eventId));

  const createTeam = async () => {
    const error = teamNameError(name, teams);
    setNameError(error);
    setMessage("");
    if (error) return;
    setBusy(true);
    const result = await createRecord(buildTeam(name));
    setBusy(false);
    if (result.ok) setName("");
    else setMessage(result.message);
  };

  return (
    <Stack h="100%" gap={0}>
      <WidgetHeaderAction>
        <Text fz="xs" c="dimmed" px={4}>
          {teams.length} {teams.length === 1 ? "tiimi" : "tiimiä"}
        </Text>
      </WidgetHeaderAction>
      <Stack flex={1} mih={0} p="xs" gap={6} style={{ overflowY: "auto" }}>
        {teams.length === 0 && (
          <Text fz="sm" c="dimmed" p="xs">
            Ei tiimejä
          </Text>
        )}
        {teams.map((team) => (
          <TeamCard
            key={team.eventId}
            team={team}
            teams={teams}
            resources={resources}
            open={team.eventId === openId}
            busy={busy}
            onToggle={() => setOpenId(team.eventId === openId ? undefined : team.eventId)}
            edit={edit}
            remove={remove}
          />
        ))}
      </Stack>
      <Stack
        gap="xs"
        p="sm"
        style={{ borderTop: "1px solid var(--mantine-color-dark-4)", flexShrink: 0 }}
      >
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <TextInput
            flex={1}
            size="sm"
            placeholder="Uuden tiimin nimi"
            aria-label="Uuden tiimin nimi"
            maxLength={40}
            value={name}
            error={nameError}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setNameError(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void createTeam();
            }}
          />
          <Button size="xs" variant="default" mt={3} disabled={busy} onClick={createTeam}>
            + Tiimi
          </Button>
        </Group>
        {message && (
          <Text fz="xs" c="danger.4" role="status">
            {message}
          </Text>
        )}
      </Stack>
    </Stack>
  );
}

const TeamCard = ({
  team,
  teams,
  resources,
  open,
  busy,
  onToggle,
  edit,
  remove,
}: {
  team: EventResponse;
  teams: EventResponse[];
  resources: EventResponse[];
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  edit: (eventId: string, plan: Plan) => Promise<boolean>;
  remove: (eventId: string) => Promise<boolean>;
}) => {
  const [callsign, setCallsign] = useState("");
  const [callsignError, setCallsignError] = useState<string>();
  const toggle = manualToggle(team);
  const task = heldBy(team);
  const drones = stockLines(team, resources).filter((l) => l.tyyppi === DRONE_TYPE);
  // The ORBAT unit names the team to the UAVOps plugin: only with the OpenDefence plugins support on.
  const plugins = useOpendefencePlugins() === true;

  const addMember = async () => {
    const error = memberError(callsign, team.eventId, teams);
    setCallsignError(error);
    if (error) return;
    if (await edit(team.eventId, changeMembers({ add: callsign }))) setCallsign("");
  };

  return (
    <Box
      bg={open ? "primary.9" : "dark.7"}
      style={{
        border: `1px solid var(--mantine-color-${open ? "primary-6" : "dark-4"})`,
        borderRadius: "var(--mantine-radius-md)",
        flexShrink: 0,
      }}
    >
      <UnstyledButton
        w="100%"
        px="sm"
        py={8}
        aria-expanded={open}
        onClick={onToggle}
        style={{ display: "flex", alignItems: "center", gap: 10 }}
      >
        <Text fw={700} fz="sm" c="dark.0" flex={1} truncate>
          {team.header}
        </Text>
        <TeamStateText state={teamState(team)} />
        <Text fz="xs" c="dimmed">
          {droneCount(drones.reduce((n, l) => n + l.count, 0))} ·{" "}
          {memberCount(members(team).length)}
        </Text>
      </UnstyledButton>
      {open && (
        <Stack gap={6} px="sm" pb="sm">
          <StockEditor team={team} resources={resources} busy={busy} edit={edit} />
          {plugins && <UnitPicker team={team} busy={busy} edit={edit} />}
          <Group gap={6}>
            <Text fz="xs" c="dimmed">
              Jäsenet
            </Text>
            {members(team).map((m) => (
              <Group
                key={m}
                gap={2}
                wrap="nowrap"
                bg="dark.5"
                pl={8}
                pr={2}
                style={{ borderRadius: "var(--mantine-radius-sm)" }}
              >
                <Text fz="xs" c="dark.0">
                  {m}
                </Text>
                <CloseButton
                  size="xs"
                  aria-label={`Poista ${m}`}
                  disabled={busy}
                  onClick={() => void edit(team.eventId, changeMembers({ remove: m }))}
                />
              </Group>
            ))}
            <TextInput
              size="xs"
              w={130}
              placeholder="Kutsumerkki"
              aria-label={`Uusi jäsen tiimiin ${team.header}`}
              maxLength={40}
              value={callsign}
              error={callsignError}
              onChange={(e) => {
                setCallsign(e.currentTarget.value);
                setCallsignError(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void addMember();
              }}
            />
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Lisää jäsen"
              disabled={busy}
              onClick={addMember}
            >
              <IconPlus size={16} />
            </ActionIcon>
            {toggle && (
              <Button
                size="compact-xs"
                variant="default"
                ml="auto"
                aria-label={`${team.header} → ${TEAM_STATE_LABELS[toggle]}`}
                disabled={busy}
                onClick={() => void edit(team.eventId, toggleManual(toggle))}
              >
                → {TEAM_STATE_LABELS[toggle]}
              </Button>
            )}
          </Group>
          <Group gap={6} justify="flex-end">
            {task && (
              <Text fz="xs" c="dimmed">
                Tehtävällä: {task.label}
              </Text>
            )}
            <DeleteButton
              name={team.header}
              detail="Tiimi poistuu kaikista drooninäkymistä. Tehtävät pitävät tallentamansa nimen."
              disabled={busy || !!task}
              onDelete={() => void remove(team.eventId)}
            />
          </Group>
        </Stack>
      )}
    </Box>
  );
};

/**
 * The team's unit in OpenDefence Main's ORBAT, as TAK publishes it: HQ assigns UAVOps requests to the team by it.
 * Only a published ORBAT is offered, never the built-in company the page falls back to; with none published or read,
 * the picker says so and offers nothing but the unit the team already has, which can be cleared.
 */
const UnitPicker = ({
  team,
  busy,
  edit,
}: {
  team: EventResponse;
  busy: boolean;
  edit: (eventId: string, plan: Plan) => Promise<boolean>;
}) => {
  const { units, failed, builtIn } = useUnits();
  const current = teamUnit(team);
  const published = builtIn || failed ? [] : (units ?? []);
  const options = published.map((u) => ({ value: u.id, label: u.path }));
  if (current && !options.some((o) => o.value === current.id))
    options.unshift({ value: current.id, label: current.path });
  const note = failed
    ? "ORBAT-yksiköitä ei saatu TAKista."
    : builtIn
      ? "OpenDefence Main ei ole julkaissut ORBAT-yksiköitä TAKiin."
      : undefined;
  return (
    <Stack gap={2}>
      <Select
        size="xs"
        label="ORBAT-yksikkö"
        searchable
        clearable
        placeholder={units === undefined && !failed ? "Haetaan yksiköitä…" : "Ei yksikköä"}
        aria-label={`ORBAT-yksikkö tiimille ${team.header}`}
        disabled={busy || options.length === 0}
        data={options}
        value={current?.id ?? null}
        onChange={(id) => {
          const picked = options.find((o) => o.value === id);
          void edit(
            team.eventId,
            setUnit(picked ? { id: picked.value, path: picked.label } : undefined),
          );
        }}
      />
      {note && (
        <Text fz="xs" c="dimmed">
          {note}
        </Text>
      )}
    </Stack>
  );
};

/**
 * The team's stock: a row per resource it holds, and a line to set the count
 * of any drone type, spool length, munition or fuze. A count can't go below what
 * the team's unfinished tasks took.
 */
const StockEditor = ({
  team,
  resources,
  busy,
  edit,
}: {
  team: EventResponse;
  resources: EventResponse[];
  busy: boolean;
  edit: (eventId: string, plan: Plan) => Promise<boolean>;
}) => {
  const tasks = useRecords(TASK_TYPE, [{ path: "tiimi.eventId", value: team.eventId }]) ?? [];
  const held = heldAmounts(tasks, team.eventId);
  const lines = stockLines(team, resources, held);
  const [picked, setPicked] = useState<string | null>(null);
  const [count, setCount] = useState<string | number>("");
  const [error, setError] = useState<string>();

  const options = STOCK_TYPES.map((type) => ({
    group: STOCK_TITLES[type],
    items: resources
      .filter((r) => r.type === type)
      .map((r) => ({ value: r.eventId, label: resourceName(r) }))
      .sort((a, b) => a.label.localeCompare(b.label, "fi", { numeric: true })),
  })).filter((g) => g.items.length);
  const labelOf = (id: string) =>
    options.flatMap((g) => g.items).find((o) => o.value === id)?.label ?? id;

  const set = (eventId: string, n: number) =>
    edit(team.eventId, setStock({ eventId, label: labelOf(eventId) }, n, held.get(eventId) ?? 0));

  const add = async () => {
    const n = Number(count);
    if (!picked) return setError("Valitse nimike");
    if (String(count).trim() === "" || !Number.isInteger(n) || n < 0)
      return setError("Kokonaisluku ≥ 0");
    setError(undefined);
    if (await set(picked, n)) {
      setPicked(null);
      setCount("");
    }
  };

  return (
    <Stack gap={4}>
      <Text fz="xs" c="dimmed">
        Kalusto
      </Text>
      {lines.length === 0 && (
        <Text fz="sm" c="dimmed">
          Ei kalustoa
        </Text>
      )}
      {lines.map((l) => (
        <Group
          key={l.eventId}
          gap="sm"
          wrap="nowrap"
          bg="dark.7"
          pl="sm"
          pr={4}
          py={2}
          style={{ borderRadius: "var(--mantine-radius-sm)" }}
        >
          <Text fz="sm" fw={700} c="dark.0" truncate>
            {l.label}
          </Text>
          <Text fz="xs" c="dimmed" flex={1} truncate>
            {STOCK_TITLES[l.tyyppi]}
            {l.free < l.count ? ` · tehtävillä ${l.count - l.free}` : ""}
          </Text>
          {badDroneName(l) && (
            <Text fz="xs" c="warning.4" style={{ whiteSpace: "nowrap" }}>
              {NAME_WARNING}
            </Text>
          )}
          <Text fz="sm" fw={600} c="gray.1" style={{ fontVariantNumeric: "tabular-nums" }}>
            {l.count} kpl
          </Text>
          <CloseButton
            size="sm"
            aria-label={`Poista ${l.label} tiimistä`}
            disabled={busy || l.free < l.count}
            title={l.free < l.count ? "Tehtävillä" : undefined}
            onClick={() => void set(l.eventId, 0)}
          />
        </Group>
      ))}
      <Group gap="xs" wrap="nowrap" align="flex-start">
        <Select
          size="xs"
          flex={1}
          searchable
          placeholder={
            options.length ? "Drooni, kela, panos tai sytytin…" : "Ei nimikkeitä Kalustossa"
          }
          aria-label={`Kalusto tiimiin ${team.header}`}
          disabled={!options.length}
          data={options}
          value={picked}
          error={error}
          onChange={(v) => {
            setPicked(v);
            setError(undefined);
            if (v) setCount(teamStock(team).get(v) ?? "");
          }}
        />
        <NumberInput
          size="xs"
          w={80}
          min={0}
          allowDecimal={false}
          allowNegative={false}
          placeholder="kpl"
          aria-label="Määrä (kpl)"
          value={count}
          onChange={setCount}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
        />
        <Button size="xs" variant="default" disabled={busy} onClick={add}>
          Aseta
        </Button>
      </Group>
    </Stack>
  );
};
