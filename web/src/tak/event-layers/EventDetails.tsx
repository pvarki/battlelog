import {
  Anchor,
  Badge,
  Button,
  CloseButton,
  Group,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { IconCurrentLocation, IconExternalLink } from "@tabler/icons-react";
import type { ReactNode } from "react";
import type { EventResponse } from "../../api.ts";
import { EventImage } from "../../components/EventImage.tsx";
import { t } from "../../i18n/index.ts";
import { formatDateTime } from "../../time.ts";
import { type CoordFormat, formatCoord } from "../coords.ts";

type Props = {
  event: EventResponse;
  /** The layers it's drawn on. */
  layerNames: string[];
  coordFormat: CoordFormat;
  /** Undefined when the event has no position. */
  onCenter: (() => void) | undefined;
  onClose: () => void;
  /** Extra actions, below the facts. */
  children?: ReactNode;
};

const MAX_DEPTH = 3;

/** Scalar fields of `data` as dot paths, in their stored order. */
export const dataRows = (data: unknown, prefix = "", depth = 0): [string, string][] => {
  if (data === null || typeof data !== "object" || depth > MAX_DEPTH) return [];
  return Object.entries(data).flatMap(([key, value]): [string, string][] => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value === null || value === undefined || value === "") return [];
    if (typeof value === "object") return dataRows(value, path, depth + 1);
    return [[path, String(value)]];
  });
};

/** A BattleLog event picked on the map: what was logged, read-only. */
export const EventDetails = ({
  event,
  layerNames,
  coordFormat,
  onCenter,
  onClose,
  children,
}: Props) => {
  const rows = dataRows(event.data).filter(
    ([path]) => event.type !== "image" || !path.startsWith("images."),
  );
  const admiralty = `${event.admiraltyReliability ?? ""}${event.admiraltyAccuracy ?? ""}`;
  return (
    <Stack gap="sm" h="100%">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Text fz="xs" c="dimmed" tt="uppercase" fw={600}>
            {event.type
              ? t("tak.eventLayers.logEntryType", { type: event.type })
              : t("tak.eventLayers.logEntry")}
          </Text>
          <Title order={3} fz="lg" style={{ overflowWrap: "anywhere" }}>
            {event.header}
          </Title>
        </div>
        <CloseButton size="sm" onClick={onClose} aria-label={t("tak.eventlayers.closeDetails")} />
      </Group>

      <Group gap="xs">
        {admiralty && (
          <Badge
            variant="outline"
            color="gray"
            title={t("tak.eventlayers.admiraltyReliabilityCredibility")}
          >
            {admiralty}
          </Badge>
        )}
        {layerNames.map((name) => (
          <Badge key={name} variant="light" color="gray">
            {name}
          </Badge>
        ))}
      </Group>

      <Group gap="xs" grow>
        {onCenter && (
          <Button
            variant="default"
            size="xs"
            leftSection={<IconCurrentLocation size={14} />}
            onClick={onCenter}
          >
            {t("tak.eventlayers.centre")}
          </Button>
        )}
        <Button
          variant="default"
          size="xs"
          leftSection={<IconExternalLink size={14} />}
          component="a"
          href={`/events?${new URLSearchParams({ eventId: event.eventId, includeHistory: "true" })}`}
          target="_blank"
        >
          {t("tak.eventlayers.history")}
        </Button>
      </Group>

      {children}

      <EventImage event={event} />
      <Table fz="xs" verticalSpacing={2}>
        <Table.Tbody>
          <Table.Tr>
            <Table.Td c="dimmed">{t("field.time")}</Table.Td>
            <Table.Td>{formatDateTime(event.eventTime ?? event.createdAt)}</Table.Td>
          </Table.Tr>
          {event.locationPoint && (
            <Table.Tr>
              <Table.Td c="dimmed">{t("tak.eventlayers.position")}</Table.Td>
              <Table.Td>
                {formatCoord([event.locationPoint.lng, event.locationPoint.lat], coordFormat)}
              </Table.Td>
            </Table.Tr>
          )}
          {event.location && (
            <Table.Tr>
              <Table.Td c="dimmed">{t("field.location")}</Table.Td>
              <Table.Td>{event.location}</Table.Td>
            </Table.Tr>
          )}
          <Table.Tr>
            <Table.Td c="dimmed">{t("tak.eventlayers.loggedBy")}</Table.Td>
            <Table.Td>{event.createdBy}</Table.Td>
          </Table.Tr>
          {event.tags?.length ? (
            <Table.Tr>
              <Table.Td c="dimmed">{t("field.tags")}</Table.Td>
              <Table.Td>{event.tags.join(", ")}</Table.Td>
            </Table.Tr>
          ) : null}
          {rows.map(([path, value]) => (
            <Table.Tr key={path}>
              <Table.Td c="dimmed">{path}</Table.Td>
              <Table.Td style={{ overflowWrap: "anywhere" }}>{value}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {event.sourceUri && /^https?:\/\//i.test(event.sourceUri) && (
        <Anchor fz="xs" href={event.sourceUri} target="_blank" rel="noreferrer">
          {t("field.source")}
        </Anchor>
      )}
    </Stack>
  );
};
