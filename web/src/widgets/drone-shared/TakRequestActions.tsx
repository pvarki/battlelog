import { Button, Group, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { useRecords } from "./live.ts";
import { TEAM_TYPE, teamUnit } from "./model.ts";
import type { NotDeclinable, TakRequestFacts } from "./uavops.ts";
import { REASONS } from "./uavops-write.ts";
import { useUavopsWrite } from "./useUavopsWrite.ts";

export const NO_UNIT_HINT = "Lisää tiimille ORBAT-yksikkö";
const NO_MARK = "Kohteen merkki ei ole FIRES-syötteessä, joten pyyntöä ei voi kohdistaa.";
/** Why Hylkää is not offered, as the panel says it. */
export const NOT_DECLINABLE: Record<NotDeclinable, string> = {
  mission:
    "Tehtävä on jo suunniteltu tästä pyynnöstä, joten sitä ei voi enää hylätä. Peru tai keskeytä tehtävä ensin.",
  teams:
    "Pyyntö on pyydetty kaikilta tiimeiltä, joten sitä ei hylätä täältä: jokin tiimi voi vielä ottaa sen.",
  unit: "Pyyntö on pyydetty yhdeltä yksiköltä, joten sitä ei hylätä täältä: yksikkö voi vielä ottaa sen.",
  "unit-declined":
    "Pyydetty yksikkö hylkäsi pyynnön, joten HQ ei hylkää sitä. Sen voi kohdistaa toiselle tiimille.",
};

/**
 * HQ's actions on an open UAVOps request: Kohdista tiimille writes UAVOps's assignment to the team's ORBAT unit and the
 * asker's Received; Hylkää, where the plugin would tell the asker, writes Rejected with a reason. Nothing at all
 * without the OpenDefence plugins support, so the panel is then as before.
 */
export const TakRequestActions = ({ request }: { request: TakRequestFacts }) =>
  useOpendefencePlugins() === true ? <Actions request={request} /> : null;

const byName = (a: { header: string }, b: { header: string }) =>
  a.header.localeCompare(b.header, "fi", { numeric: true });

const Actions = ({ request }: { request: TakRequestFacts }) => {
  const write = useUavopsWrite();
  const teams = (useRecords(TEAM_TYPE) ?? []).slice().sort(byName);
  const [picked, setPicked] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  if (write.blocked === "off") return null;

  const options = teams.map((t) => {
    const unit = teamUnit(t);
    return unit
      ? { value: t.eventId, label: `${t.header} · ${unit.path}` }
      : { value: t.eventId, label: `${t.header} – ${NO_UNIT_HINT}`, disabled: true };
  });
  const unit = teamUnit(teams.find((t) => t.eventId === picked) ?? { data: {} });
  const ready = write.blocked === undefined && !write.busy;

  return (
    <Stack gap="xs">
      <SectionHeading>Toiminnot</SectionHeading>
      {write.blocked && (
        <Text fz="xs" c="dimmed" role="status">
          {write.blocked}
        </Text>
      )}
      <Group gap="xs" wrap="nowrap" align="flex-end">
        <Select
          size="xs"
          flex={1}
          label="Tiimi"
          searchable
          placeholder={options.length ? "Valitse…" : "Ei tiimejä"}
          disabled={request.markPoint === undefined}
          data={options}
          value={picked}
          onChange={setPicked}
        />
        <Button
          size="xs"
          disabled={!ready || !unit || request.markPoint === undefined}
          loading={write.busy}
          onClick={() => {
            if (unit) void write.assign(request, unit).then((ok) => ok && setPicked(null));
          }}
        >
          Kohdista tiimille
        </Button>
      </Group>
      {request.markPoint === undefined && (
        <Text fz="xs" c="dimmed">
          {NO_MARK}
        </Text>
      )}
      {!request.declinable ? (
        <Text fz="xs" c="dimmed">
          {request.notDeclinable ? NOT_DECLINABLE[request.notDeclinable] : null}
        </Text>
      ) : asking ? (
        <Stack gap={4}>
          <Text fz="xs" c="dimmed">
            Miksi hylätään?
          </Text>
          <Group gap={6}>
            {REASONS.map((r) => (
              <Button
                key={r.value}
                size="xs"
                variant="default"
                disabled={!ready}
                onClick={() => {
                  void write.decline(request, r.value).then((ok) => ok && setAsking(false));
                }}
              >
                {r.label}
              </Button>
            ))}
            <Button size="xs" variant="subtle" color="gray" onClick={() => setAsking(false)}>
              Takaisin
            </Button>
          </Group>
        </Stack>
      ) : (
        <Group>
          <Button
            size="xs"
            variant="default"
            color="danger"
            disabled={!ready}
            onClick={() => setAsking(true)}
          >
            Hylkää
          </Button>
        </Group>
      )}
      {write.message && (
        <Text fz="xs" c="danger.4" role="status">
          {write.message}
        </Text>
      )}
    </Stack>
  );
};
