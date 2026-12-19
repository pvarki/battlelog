import {
  ActionIcon,
  Box,
  Chip,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowsSort,
  IconCrown,
  IconFocusCentered,
  IconMessage,
  IconSearch,
  IconStar,
  IconStarFilled,
  IconUsers,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type ReactNode, useState } from "react";
import { Virtuoso } from "react-virtuoso";
import { Placeholder } from "../../components/Placeholder.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import type { ChatRoom } from "../chat/chat.ts";
import type { Position, TakItem } from "../cot.ts";
import { distance } from "../geo.ts";
import { anchorOf, count, hasPosition, shortDevice, statusOf, teamColor } from "../items.ts";
import { StatusBadge } from "../items/ItemRow.tsx";
import { useMapView } from "../map/camera.ts";
import { PanelActions, PanelMenu, ViewOption } from "../panel.tsx";
import { useUnits } from "../settings.ts";
import { formatRange } from "../units.ts";
import {
  type ContactFilter,
  contactRows,
  type ContactSort,
  filterContacts,
  type RoleGroup,
  roleGroups,
  SORT_LABEL,
  sortContacts,
  toggled,
} from "./contact-list.ts";
import { mergeContacts, useKnownClients } from "./known-clients.ts";

type Props = {
  /** TAK users on the picture other than this one. */
  contacts: TakItem[];
  /** This client's uid, left out of TAK's list of known users. */
  selfUid: string;
  /** This user's team, for the My team filter. */
  team: string;
  map: MapLibreMap | undefined;
  /** Distances are measured from here when known, else from the map centre. */
  ownPosition: Position | undefined;
  /** Opens the contact's details. */
  onOpen: (contact: TakItem) => void;
  onCenter: (contact: TakItem) => void;
  onChat: (contact: TakItem) => void;
  onChatRoom: (room: ChatRoom) => void;
  /** This user's own position controls, above the list. */
  children?: ReactNode;
};

const FILTERS: { value: ContactFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "team", label: "My team" },
  { value: "favourites", label: "Favourites" },
  { value: "online", label: "Online" },
];

// ATAK's role groups go to their holders as a user group named after the role.
const roleRoom = ({ role, holders }: RoleGroup): ChatRoom => ({
  kind: "group",
  id: role,
  name: role,
  members: holders.map((h) => ({ uid: h.uid, callsign: h.callsign })),
});

const RoleRow = ({ group, onChat }: { group: RoleGroup; onChat: () => void }) => {
  const Icon = group.role === "HQ" ? IconCrown : IconUsers;
  const names = group.holders.map((h) => h.callsign ?? h.uid).join(", ");
  return (
    <Group className="tak-row tak-contact" gap="xs" wrap="nowrap">
      <span className="tak-contact-role-icon">
        <Icon size={16} />
      </span>
      <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
        <Text fz="sm" fw={500} truncate>
          {group.role}
        </Text>
        <Text fz="xs" c="dimmed" truncate>
          {group.holders.length === 1 ? "1 person" : `${group.holders.length} people`} · {names}
        </Text>
      </Stack>
      <ActionIcon
        variant="subtle"
        color="gray"
        aria-label={`Chat with ${group.role}`}
        title={`Chat with ${group.role}`}
        onClick={onChat}
      >
        <IconMessage size={16} />
      </ActionIcon>
    </Group>
  );
};

const ContactRow = ({
  contact,
  now,
  from,
  favourite,
  onOpen,
  onCenter,
  onChat,
  onFavourite,
}: {
  contact: TakItem;
  now: number;
  from: Position | undefined;
  favourite: boolean;
  onOpen: () => void;
  onCenter: () => void;
  onChat: () => void;
  onFavourite: () => void;
}) => {
  const status = statusOf(contact, now);
  const units = useUnits();
  const name = contact.callsign ?? contact.uid;
  const at = hasPosition(contact) ? anchorOf(contact) : undefined;
  const age = formatAge(now - contact.time);
  const details = [
    contact.role,
    contact.battery !== undefined && `${contact.battery} %`,
    status === "online" ? contact.device && shortDevice(contact.device) : `last seen ${age} ago`,
  ].filter(Boolean);
  const Star = favourite ? IconStarFilled : IconStar;
  return (
    <Group
      className="tak-row tak-contact"
      data-faded={status !== "online" || undefined}
      data-favourite={favourite || undefined}
      gap={2}
      wrap="nowrap"
    >
      <UnstyledButton className="tak-contact-main" onClick={onOpen} title={`Details of ${name}`}>
        <span className="tak-contact-dot" style={{ background: teamColor(contact.team) }} />
        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
          <Group gap={6} wrap="nowrap">
            <Text fz="sm" fw={500} truncate>
              {name}
            </Text>
            {favourite && <IconStarFilled size={12} className="tak-contact-star" aria-hidden />}
            <StatusBadge status={status} />
          </Group>
          {details.length > 0 && (
            <Text fz="xs" c="dimmed" truncate>
              {details.join(" · ")}
            </Text>
          )}
        </Stack>
        <Stack gap={0} align="flex-end" className="tak-mono" style={{ flexShrink: 0 }}>
          <Text fz="xs">{at && from ? formatRange(distance(from, at), units.distance) : "—"}</Text>
          <Text fz="xs" c="dimmed">
            {age}
          </Text>
        </Stack>
      </UnstyledButton>
      <ActionIcon
        variant="subtle"
        color="gray"
        className="tak-contact-favourite"
        aria-label={`Favourite ${name}`}
        aria-pressed={favourite}
        title={favourite ? "Remove from favourites" : "Add to favourites"}
        onClick={onFavourite}
      >
        <Star size={16} />
      </ActionIcon>
      <ActionIcon
        variant="subtle"
        color="gray"
        aria-label={`Chat with ${name}`}
        title={`Chat with ${name}`}
        onClick={onChat}
      >
        <IconMessage size={16} />
      </ActionIcon>
      <Tooltip label={at ? `Centre on ${name}` : "No position reported"} withArrow>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={`Centre on ${name}`}
          disabled={!at}
          onClick={onCenter}
        >
          <IconFocusCentered size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
};

/** ATAK's Contacts: role groups, then the TAK users on the picture or known to TAK. */
export const ContactsDrawer = ({
  contacts: picture,
  selfUid,
  team,
  map,
  ownPosition,
  onOpen,
  onCenter,
  onChat,
  onChatRoom,
  children,
}: Props) => {
  const [query, setQuery] = useState("");
  const [showDisconnected, setShowDisconnected] = useStoredSetting({
    key: "battlelog.tak.contacts.showDisconnected",
    defaultValue: true,
  });
  const [filter, setFilter] = useStoredSetting<ContactFilter>({
    key: "battlelog.tak.contacts.filter",
    defaultValue: "all",
  });
  const [sort, setSort] = useStoredSetting<ContactSort>({
    key: "battlelog.tak.contacts.sort",
    defaultValue: "team",
  });
  const [favourites, setFavourites] = useStoredSetting<string[]>({
    key: "battlelog.tak.contacts.favourites",
    defaultValue: [],
  });
  const now = useNow(10_000);
  const centre = useMapView(map)?.centre;
  const contacts = mergeContacts(picture, useKnownClients(), selfUid);
  const from = ownPosition ?? centre;
  const filtered = filterContacts(contacts, {
    query,
    filter,
    team,
    favourites,
    showDisconnected,
    now,
  });
  const roles = filter === "all" || filter === "online" ? roleGroups(contacts, query, now) : [];
  // One list, virtualised: a few thousand users rendered at once froze the page for seconds.
  const rows = contactRows(roles, sortContacts(filtered, sort, now, from), sort);
  const online = contacts.filter((c) => statusOf(c, now) === "online").length;
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);

  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <ViewOption checked={showDisconnected} onChange={setShowDisconnected}>
            Show disconnected
          </ViewOption>
        </PanelMenu>
      </PanelActions>
      {children}
      <TextInput
        size="xs"
        placeholder="Search callsign, team or role"
        aria-label="Search contacts"
        leftSection={<IconSearch size={14} />}
        rightSection={
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Sort contacts, now by ${SORT_LABEL[sort]}`}
                title={`Sorted by ${SORT_LABEL[sort]}`}
              >
                <IconArrowsSort size={14} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Sort by</Menu.Label>
              {(Object.keys(SORT_LABEL) as ContactSort[]).map((s) => (
                <Menu.Item
                  key={s}
                  onClick={() => setSort(s)}
                  fw={s === sort ? 600 : undefined}
                  aria-current={s === sort || undefined}
                >
                  {SORT_LABEL[s][0]?.toUpperCase() + SORT_LABEL[s].slice(1)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        }
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      <Chip.Group value={filter} onChange={(v) => setFilter(v as ContactFilter)}>
        <Group gap={6} role="radiogroup" aria-label="Show contacts">
          {FILTERS.map((f) => (
            <Chip
              key={f.value}
              value={f.value}
              size="xs"
              variant="outline"
              icon={f.value === "favourites" ? <IconStarFilled size={10} /> : undefined}
            >
              {f.label}
              {f.value === "all" && <span className="tak-group-count"> {contacts.length}</span>}
            </Chip>
          ))}
        </Group>
      </Chip.Group>
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present" viewportRef={setViewport}>
        {filtered.length === 0 && (
          <Box py="md">
            {contacts.length === 0 ? (
              <Placeholder
                title="No TAK users yet"
                detail="Users appear here as their devices connect to TAK."
              />
            ) : query.trim() ? (
              <Placeholder title="No contacts match the search" detail="Change or clear it." />
            ) : filter === "favourites" ? (
              <Placeholder title="No favourites yet" detail="Star a contact to keep them here." />
            ) : filter === "team" ? (
              <Placeholder title={`No one else in ${team}`} detail="Pick All to see everyone." />
            ) : (
              <Placeholder
                title="Nobody is connected"
                detail="Disconnected users are hidden: turn on Show disconnected under ⋯."
              />
            )}
          </Box>
        )}
        {viewport && rows.length > 0 && (
          <Virtuoso
            customScrollParent={viewport}
            data={rows}
            computeItemKey={(_, row) =>
              row.kind === "heading"
                ? row.key
                : row.kind === "role"
                  ? `role:${row.group.role}`
                  : row.contact.uid
            }
            itemContent={(_, row) =>
              row.kind === "heading" ? (
                <SectionHeading>
                  {row.team !== undefined && (
                    <span className="tak-swatch" style={{ background: teamColor(row.team) }} />
                  )}
                  {row.label} <span className="tak-group-count">{row.count}</span>
                </SectionHeading>
              ) : row.kind === "role" ? (
                <RoleRow group={row.group} onChat={() => onChatRoom(roleRoom(row.group))} />
              ) : (
                <ContactRow
                  contact={row.contact}
                  now={now}
                  from={from}
                  favourite={favourites.includes(row.contact.uid)}
                  onOpen={() => onOpen(row.contact)}
                  onCenter={() => onCenter(row.contact)}
                  onChat={() => onChat(row.contact)}
                  onFavourite={() => setFavourites((f) => toggled(f, row.contact.uid))}
                />
              )
            }
          />
        )}
      </ScrollArea>
      <Text fz="xs" c="dimmed">
        {count(contacts.length, "contact")} · {online} online · sorted by {SORT_LABEL[sort]}
        {from ? ` · from ${ownPosition ? "you" : "map centre"}` : ""}
      </Text>
    </Stack>
  );
};
