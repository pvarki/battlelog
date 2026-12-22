import { Box, Center, Loader, Menu, Stack, Table, Text, UnstyledButton } from "@mantine/core";
import { IconCheck, IconChevronDown } from "@tabler/icons-react";
import { useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { setTeamState } from "../drone-shared/hallinta.ts";
import { useRecords } from "../drone-shared/live.ts";
import {
  DRONE_TYPE,
  FUZE_TYPE,
  MUNITION_TYPE,
  SPOOL_TYPE,
  TEAM_STATE_LABELS,
  TEAM_STATES,
  TEAM_TYPE,
  type TeamState,
} from "../drone-shared/model.ts";
import { TEAM_STATE_COLORS, TeamStateText } from "../drone-shared/parts.tsx";
import { editRecord } from "../drone-shared/records.ts";
import { STOCK_TITLES } from "../drone-shared/stock.ts";
import { type EquipmentGroup, resourceTable, type TeamColumn } from "./resources.ts";

const NUMBER = { fontVariantNumeric: "tabular-nums" } as const;
/** The name column stays in view while the team columns scroll under it. */
const STICKY = {
  position: "sticky",
  left: 0,
  zIndex: 1,
  background: "var(--mantine-color-body)",
} as const;

/** The team's state, which TOC sets to any of the three from a menu. */
const StateMenu = ({
  team,
  disabled,
  onSet,
}: {
  team: TeamColumn;
  disabled: boolean;
  onSet: (to: TeamState) => void;
}) => (
  <Menu position="bottom-start" withinPortal disabled={disabled}>
    <Menu.Target>
      <UnstyledButton
        aria-label={`${team.name}: ${TEAM_STATE_LABELS[team.state]}`}
        disabled={disabled}
        style={{ display: "inline-flex", alignItems: "center", gap: 4, maxWidth: "100%" }}
      >
        <TeamStateText state={team.state} fz="xs" />
        <IconChevronDown size={14} color="var(--mantine-color-dimmed)" />
      </UnstyledButton>
    </Menu.Target>
    <Menu.Dropdown>
      {TEAM_STATES.map((s) => (
        <Menu.Item
          key={s}
          // Mantine fixes the role at menuitem, so the current state is aria-current.
          aria-current={s === team.state ? "true" : undefined}
          c={TEAM_STATE_COLORS[s]}
          leftSection={s === team.state ? <IconCheck size={14} /> : <Box w={14} />}
          onClick={() => {
            if (s !== team.state) onSet(s);
          }}
        >
          {TEAM_STATE_LABELS[s]}
        </Menu.Item>
      ))}
    </Menu.Dropdown>
  </Menu>
);

const Count = ({ n, strong }: { n: number | undefined; strong?: boolean }) => (
  <Text
    span
    fz="sm"
    fw={strong ? 700 : 500}
    c={n ? (strong ? "gray.0" : "gray.2") : "dimmed"}
    style={NUMBER}
  >
    {n === undefined ? "—" : n}
  </Text>
);

/** One kind's rows, its own row group under its heading. */
const GroupRows = ({ group, teams }: { group: EquipmentGroup; teams: number }) => (
  <Table.Tbody>
    <Table.Tr>
      <Table.Th scope="rowgroup" colSpan={teams + 2} pt="sm" pb={2}>
        <Box pos="sticky" left={0} w="fit-content">
          <SectionHeading>{STOCK_TITLES[group.tyyppi]}</SectionHeading>
        </Box>
      </Table.Th>
    </Table.Tr>
    {group.rows.length ? (
      group.rows.map((r) => (
        <Table.Tr key={r.eventId}>
          <Table.Th scope="row" style={STICKY}>
            <Text fz="sm" fw={400} c="gray.0" style={{ whiteSpace: "nowrap" }}>
              {r.label}
            </Text>
          </Table.Th>
          {r.counts.map((n, i) => (
            <Table.Td key={i} ta="right">
              <Count n={n} />
            </Table.Td>
          ))}
          <Table.Td ta="right">
            <Count n={r.total} strong />
          </Table.Td>
        </Table.Tr>
      ))
    ) : (
      <Table.Tr>
        <Table.Td colSpan={teams + 2}>
          <Text fz="sm" c="dimmed" pos="sticky" left={0} w="fit-content">
            Ei yhtään.
          </Text>
        </Table.Td>
      </Table.Tr>
    )}
  </Table.Tbody>
);

export default function DroneResourcesView() {
  const drones = useRecords(DRONE_TYPE);
  const spools = useRecords(SPOOL_TYPE);
  const munitions = useRecords(MUNITION_TYPE);
  const fuzes = useRecords(FUZE_TYPE);
  const teams = useRecords(TEAM_TYPE);
  const [saving, setSaving] = useState<string>();
  const [message, setMessage] = useState("");

  if (drones === null || spools === null || munitions === null || fuzes === null || teams === null)
    return (
      <Center h="100%">
        <Loader size="sm" />
      </Center>
    );

  const resources = [...drones, ...spools, ...munitions, ...fuzes];
  const { columns, groups } = resourceTable(resources, teams);
  const empty = groups.every((g) => !g.rows.length);
  if (!columns.length)
    return (
      <Placeholder
        title="Ei tiimejä"
        detail="Tiimit luodaan Hallinnan Tiimit-näkymässä. Täällä näkyy kunkin tiimin kalusto ja tila."
      />
    );

  const setState = async (team: TeamColumn, to: TeamState) => {
    setMessage("");
    setSaving(team.eventId);
    const result = await editRecord(team.eventId, setTeamState(team.state, to));
    setSaving(undefined);
    if (!result.ok) setMessage(result.message);
  };

  return (
    <Stack h="100%" gap={0}>
      <Box flex={1} mih={0} style={{ overflow: "auto" }}>
        <Table
          fz="sm"
          verticalSpacing={4}
          horizontalSpacing="xs"
          stickyHeader
          style={{ minWidth: "max-content" }}
        >
          <Table.Thead>
            <Table.Tr>
              <Table.Th style={{ ...STICKY, zIndex: 2, verticalAlign: "bottom" }}>Kalusto</Table.Th>
              {columns.map((t) => (
                <Table.Th key={t.eventId} ta="right" style={{ verticalAlign: "top" }}>
                  <Stack gap={0} align="flex-end" maw={140}>
                    <Text fz="sm" fw={700} c="gray.0" truncate maw="100%" title={t.name}>
                      {t.name}
                    </Text>
                    <StateMenu
                      team={t}
                      disabled={saving !== undefined}
                      onSet={(to) => void setState(t, to)}
                    />
                    {t.task && (
                      <Text fz="xs" c="dimmed" fw={400} truncate maw="100%" title={t.task}>
                        {t.task}
                      </Text>
                    )}
                  </Stack>
                </Table.Th>
              ))}
              <Table.Th ta="right" style={{ verticalAlign: "bottom" }}>
                Yhteensä
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          {!empty &&
            groups.map((g) => <GroupRows key={g.tyyppi} group={g} teams={columns.length} />)}
        </Table>
        {empty && (
          <Box h={120}>
            <Placeholder
              title="Ei kalustoa"
              detail="Droonit, kuitukelat, panokset ja sytyttimet lisätään Hallinnan Kalustossa ja tiimeille Tiimit-näkymässä."
            />
          </Box>
        )}
      </Box>
      {message && (
        <Text
          fz="xs"
          c="danger.4"
          role="status"
          px="sm"
          py={6}
          style={{ borderTop: "1px solid var(--mantine-color-dark-4)" }}
        >
          {message}
        </Text>
      )}
    </Stack>
  );
}
