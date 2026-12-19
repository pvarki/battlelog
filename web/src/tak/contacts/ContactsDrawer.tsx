import { ActionIcon, Box, Group, ScrollArea, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { IconFocusCentered, IconMessage, IconSearch } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type ReactNode, useState } from "react";
import { Virtuoso } from "react-virtuoso";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { t } from "../../i18n/index.ts";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import type { Position, TakItem } from "../cot.ts";
import { formatBearing } from "../drawing/measure.ts";
import { bearing, distance, formatDistance } from "../geo.ts";
import {
  anchorOf,
  hasPosition,
  type ItemStatus,
  shortDevice,
  statusOf,
  teamColor,
} from "../items.ts";
import { StatusBadge } from "../items/ItemRow.tsx";
import { useMapView } from "../map/camera.ts";
import { PanelActions, PanelMenu, ViewOption } from "../panel.tsx";
import { mergeContacts, useKnownClients } from "./known-clients.ts";

type Props = {
  /** TAK users on the picture other than this one. */
  contacts: TakItem[];
  /** This client's uid, left out of TAK's list of known users. */
  selfUid: string;
  map: MapLibreMap | undefined;
  /** Distances are measured from here when known, else from the map centre. */
  ownPosition: Position | undefined;
  onCenter: (contact: TakItem) => void;
  onChat: (contact: TakItem) => void;
  /** This user's own position controls, above the list. */
  children?: ReactNode;
};

const STATUS_ORDER: Record<ItemStatus, number> = { online: 0, stale: 1, offline: 2 };

type Row = { kind: "team"; team: string; count: number } | { kind: "contact"; contact: TakItem };

const matches = (contact: TakItem, query: string) => {
  const q = query.trim().toLowerCase();
  return (
    !q || [contact.callsign, contact.team, contact.role].some((s) => s?.toLowerCase().includes(q))
  );
};

const ContactRow = ({
  contact,
  now,
  from,
  onCenter,
  onChat,
}: {
  contact: TakItem;
  now: number;
  from: Position | undefined;
  onCenter: () => void;
  onChat: () => void;
}) => {
  const status = statusOf(contact, now);
  const at = hasPosition(contact) ? anchorOf(contact) : undefined;
  const details = [
    contact.role,
    contact.battery !== undefined && `${contact.battery} %`,
    contact.device && shortDevice(contact.device),
  ].filter(Boolean);
  return (
    <div className="tak-row" data-faded={status !== "online" || undefined}>
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Group gap={6} wrap="nowrap">
            <Text fz="sm" fw={500} truncate>
              {contact.callsign ?? contact.uid}
            </Text>
            <StatusBadge status={status} />
          </Group>
          <Text fz="xs" c="dimmed">
            {t("time.ago", { age: formatAge(now - contact.time) })}
            {!at && t("tak.contacts.noPosition")}
            {at && from && (
              <span className="tak-mono">
                {" · "}
                {formatDistance(distance(from, at))} · {formatBearing(bearing(from, at))}
              </span>
            )}
          </Text>
          {details.length > 0 && (
            <Text fz="xs" c="dimmed" truncate>
              {details.join(" · ")}
            </Text>
          )}
        </Stack>
        <Group gap={2} wrap="nowrap" style={{ flexShrink: 0 }}>
          <Tooltip label={t("tak.contacts.noPositionReported")} disabled={!!at} withArrow>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("tak.contacts.centreOn", { name: contact.callsign ?? "" })}
              disabled={!at}
              onClick={onCenter}
            >
              <IconFocusCentered size={16} />
            </ActionIcon>
          </Tooltip>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={t("tak.contacts.chatWith", { name: contact.callsign ?? "" })}
            onClick={onChat}
          >
            <IconMessage size={16} />
          </ActionIcon>
        </Group>
      </Group>
    </div>
  );
};

/** ATAK's Contacts: the TAK users on the picture or known to TAK, by team, reachable ones first. */
export const ContactsDrawer = ({
  contacts: picture,
  selfUid,
  map,
  ownPosition,
  onCenter,
  onChat,
  children,
}: Props) => {
  const [query, setQuery] = useState("");
  const [showDisconnected, setShowDisconnected] = useStoredSetting({
    key: "battlelog.tak.contacts.showDisconnected",
    defaultValue: true,
  });
  const now = useNow(10_000);
  const centre = useMapView(map)?.centre;
  const contacts = mergeContacts(picture, useKnownClients(), selfUid);
  const from = ownPosition ?? centre;
  const shown = contacts
    .filter((c) => matches(c, query) && (showDisconnected || statusOf(c, now) !== "offline"))
    .sort(
      (a, b) =>
        STATUS_ORDER[statusOf(a, now)] - STATUS_ORDER[statusOf(b, now)] ||
        (a.callsign ?? "").localeCompare(b.callsign ?? "", undefined, { numeric: true }),
    );
  const byTeam = new Map<string, TakItem[]>();
  for (const c of shown) {
    const team = byTeam.get(c.team ?? "");
    if (team) team.push(c);
    else byTeam.set(c.team ?? "", [c]);
  }
  const teams = [...byTeam.keys()].sort();
  // One list, virtualised: a few thousand users rendered at once froze the page for seconds.
  const rows = teams.flatMap((team): Row[] => [
    { kind: "team", team, count: byTeam.get(team)?.length ?? 0 },
    ...(byTeam.get(team) ?? []).map((contact): Row => ({ kind: "contact", contact })),
  ]);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);

  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <ViewOption checked={showDisconnected} onChange={setShowDisconnected}>
            {t("tak.contacts.showDisconnected")}
          </ViewOption>
        </PanelMenu>
      </PanelActions>
      {children}
      <TextInput
        size="xs"
        placeholder={t("tak.contacts.filterByCallsignTeamOr")}
        aria-label={t("tak.contacts.filterContacts")}
        leftSection={<IconSearch size={14} />}
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      <Text fz="xs" c="dimmed">
        {ownPosition ? t("tak.contacts.distancesFromYou") : t("tak.contacts.distancesFromCentre")}
      </Text>
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present" viewportRef={setViewport}>
        {teams.length === 0 && (
          <Box py="md">
            {contacts.length === 0 ? (
              <Placeholder
                title={t("tak.contacts.noTakUsersYet")}
                detail={t("tak.contacts.usersAppearHereAsTheir")}
              />
            ) : query.trim() ? (
              <Placeholder
                title={t("tak.contacts.noContactsMatchTheFilter")}
                detail={t("tak.contacts.changeOrClearTheFilter")}
              />
            ) : (
              <Placeholder
                title={t("tak.contacts.nobodyIsConnected")}
                detail={t("tak.contacts.disconnectedUsersAreHiddenTurn")}
              />
            )}
          </Box>
        )}
        {viewport && rows.length > 0 && (
          <Virtuoso
            customScrollParent={viewport}
            data={rows}
            computeItemKey={(_, row) =>
              row.kind === "team" ? `team:${row.team}` : row.contact.uid
            }
            itemContent={(_, row) =>
              row.kind === "team" ? (
                <SectionHeading>
                  <span className="tak-swatch" style={{ background: teamColor(row.team) }} />
                  {row.team} <span className="tak-group-count">{row.count}</span>
                </SectionHeading>
              ) : (
                <ContactRow
                  contact={row.contact}
                  now={now}
                  from={from}
                  onCenter={() => onCenter(row.contact)}
                  onChat={() => onChat(row.contact)}
                />
              )
            }
          />
        )}
      </ScrollArea>
    </Stack>
  );
};
