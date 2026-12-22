import { Badge, Group, Stack, Text } from "@mantine/core";
import { formatClockTime } from "../../time.ts";
import { Fact, FactBox } from "./parts.tsx";
import { TakRequestActions } from "./TakRequestActions.tsx";
import type { TakTask } from "./uavops.ts";

const windowText = (item: TakTask): string => {
  const start = item.start ?? item.askedAt;
  if (start === undefined) return "";
  return item.end === undefined
    ? formatClockTime(start)
    : `${formatClockTime(start)}–${formatClockTime(item.end)}`;
};

/** A UAVOps request or mission read from TAK, as TOC sees it: a request's facts and HQ's actions, a mission's facts. */
export const TakTaskPanel = ({ item }: { item: TakTask }) => (
  <Stack gap="sm" p="sm" h="100%" style={{ overflowY: "auto" }}>
    <Stack gap={2}>
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Group gap={6} wrap="nowrap" miw={0}>
          <Badge size="xs" variant="outline" color="gray" style={{ flexShrink: 0 }}>
            TAK
          </Badge>
          <Text fw={700} fz="md" truncate>
            {item.title}
          </Text>
        </Group>
        <Text
          fz="xs"
          fw={600}
          tt="uppercase"
          c={item.urgent ? "warning.4" : "dimmed"}
          style={{ letterSpacing: "0.04em", flexShrink: 0 }}
        >
          {item.priority}
        </Text>
      </Group>
      <Text fz="sm" c="dimmed">
        {item.source === "request" ? "UAVOps-pyyntö" : "UAVOps-tehtävä"} · Vaihe:{" "}
        <Text span c="gray.0">
          {item.state}
        </Text>
      </Text>
    </Stack>
    <FactBox cols={2}>
      <Fact label="Kohde (MGRS)" value={item.target ?? ""} />
      <Fact label="Tyyppi" value={item.kind} />
      <Fact label="Pyytäjä" value={item.asker ?? ""} />
      <Fact label="Pyytäjän yksikkö" value={item.askerUnit ?? ""} />
      <Fact label="Tiimi" value={item.team ?? ""} />
      <Fact
        label={item.source === "request" ? "Pyydetty – vanhenee" : "Aikaikkuna"}
        value={windowText(item)}
      />
    </FactBox>
    {item.request && <TakRequestActions request={item.request} />}
  </Stack>
);
