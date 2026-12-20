import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Group,
  Menu,
  Modal,
  ScrollArea,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowLeft,
  IconCheck,
  IconChecks,
  IconCurrentLocation,
  IconMapPin,
  IconPaperclip,
  IconPlus,
  IconSearch,
  IconSend,
  IconUser,
  IconUsers,
  IconUsersGroup,
  IconUserStar,
} from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge, formatClockTime, formatDate } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { recipientGroups, RecipientPicker } from "../contacts/SendTo.tsx";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { Position, TakItem } from "../cot.ts";
import { anchorOf, count, hasPosition, labelOf, teamColor } from "../items.ts";
import { useMapView } from "../map/camera.ts";
import { sendItem } from "../send.ts";
import {
  type ChatContact,
  type ChatKind,
  type ChatLink,
  type ChatMessage,
  type ChatRoom,
  chatRooms,
  isUnread,
  positionIn,
  positionText,
  READ_AT_KEY,
  roomKey,
  roomOf,
} from "./chat.ts";
import { QuickPhrases } from "./QuickPhrases.tsx";
import { sendReadReceipts } from "./store.ts";

type Props = {
  messages: ChatMessage[];
  selfUid: string;
  /** Our team and role, whose rooms are always offered. */
  team: string;
  role: string;
  /** TAK users who can be messaged. */
  contacts: ChatContact[];
  /** Why sending is unavailable, or undefined when it is. */
  sendReason: string | undefined;
  /** False when the message couldn't leave this browser. */
  onSend: (text: string, room: ChatRoom, links?: ChatLink[]) => boolean;
  /** The conversation to open on; the room list when absent. */
  initialRoom?: ChatRoom;
  /** What a message can point to, and what its links open. */
  items: TakItem[];
  onShowItem: (item: TakItem) => void;
  onShowPosition: (position: Position) => void;
  ownPosition: Position | undefined;
  /** Its centre is the other position a message can carry. */
  map: MapLibreMap | undefined;
  coordFormat: CoordFormat;
};

const SECTIONS: Record<ChatKind, string> = {
  all: "Channels",
  role: "Channels",
  team: "Channels",
  group: "Groups",
  direct: "People",
};

const WHO: Record<ChatKind, (room: ChatRoom) => string> = {
  all: () => "Everyone on TAK receives this",
  role: (room) => `Role · everyone with the ${room.name} role receives this`,
  team: (room) => `Team · everyone in ${room.name} receives this`,
  group: () => "Group · only its members receive this",
  direct: (room) => `Direct · only ${room.name} receives this`,
};

const callsignsOf = (room: ChatRoom) =>
  room.members.flatMap((m) => (m.callsign ? [m.callsign] : []));

const membersLine = (room: ChatRoom) => {
  if (room.kind === "all" || room.kind === "direct") return undefined;
  const names = callsignsOf(room);
  const people = count(room.members.length, "person").replace("persons", "people");
  return names.length > 0 ? `${people} · ${names.join(", ")}` : people;
};

/** ATAK GeoChat: the rooms with their unread, and one conversation at a time. */
export const ChatDrawer = ({ initialRoom, ...props }: Props) => {
  const [chosen, setChosen] = useState(initialRoom);
  // "Chat with" while the drawer is already open switches the conversation too, every time:
  // each request is a new room object, even for the same person.
  useEffect(() => setChosen(initialRoom), [initialRoom]);
  const [groups, setGroups] = useStoredSetting<ChatRoom[]>({
    key: "battleops.tak.chatGroups",
    defaultValue: [],
  });
  const [readAt, setReadAt] = useStoredSetting<Record<string, number>>({
    key: READ_AT_KEY,
    defaultValue: {},
  });
  const { messages, selfUid, team, role, contacts } = props;
  const listed = chatRooms({ messages, selfUid, team, role, contacts, groups });
  const byRoom = new Map<string, ChatMessage[]>();
  for (const m of messages) {
    const k = roomKey(roomOf(m, selfUid));
    byRoom.set(k, [...(byRoom.get(k) ?? []), m]);
  }
  const room = chosen && (listed.find((r) => roomKey(r) === roomKey(chosen)) ?? chosen);

  return room ? (
    <Conversation
      {...props}
      room={room}
      shown={byRoom.get(roomKey(room)) ?? []}
      readAt={readAt[roomKey(room)] ?? 0}
      onRead={(time) => setReadAt((read) => ({ ...read, [roomKey(room)]: time }))}
      onBack={() => setChosen(undefined)}
    />
  ) : (
    <RoomList
      rooms={listed}
      byRoom={byRoom}
      contacts={contacts}
      unreadIn={(k) => (byRoom.get(k) ?? []).filter((m) => isUnread(m, readAt, selfUid)).length}
      selfUid={selfUid}
      onOpen={setChosen}
      onCreate={(group) => {
        setGroups((saved) => [...saved, group]);
        setChosen(group);
      }}
    />
  );
};

const RoomIcon = ({ room, contacts }: { room: ChatRoom; contacts: ChatContact[] }) => {
  const team =
    room.kind === "team"
      ? room.id
      : contacts.find((c) => c.uid === room.id && room.kind === "direct")?.team;
  if (team) return <span className="tak-chat-dot" style={{ background: teamColor(team) }} />;
  const Icon =
    room.kind === "all"
      ? IconUsersGroup
      : room.kind === "role"
        ? IconUserStar
        : room.kind === "group"
          ? IconUsers
          : IconUser;
  return <Icon size={16} />;
};

const RoomList = ({
  rooms,
  byRoom,
  contacts,
  unreadIn,
  selfUid,
  onOpen,
  onCreate,
}: {
  rooms: ChatRoom[];
  byRoom: Map<string, ChatMessage[]>;
  contacts: ChatContact[];
  unreadIn: (key: string) => number;
  selfUid: string;
  onOpen: (room: ChatRoom) => void;
  onCreate: (group: ChatRoom) => void;
}) => {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const now = useNow(30_000);
  const q = query.trim().toLowerCase();
  const shown = rooms.filter(
    (r) =>
      !q ||
      r.name.toLowerCase().includes(q) ||
      callsignsOf(r).some((c) => c.toLowerCase().includes(q)),
  );
  const sections = [...new Set(shown.map((r) => SECTIONS[r.kind]))];
  const preview = (room: ChatRoom, last: ChatMessage | undefined) =>
    last
      ? `${last.senderUid === selfUid ? "You" : last.senderCallsign}: ${last.text}`
      : (membersLine(room) ?? (room.kind === "all" ? "Everyone on TAK" : "No messages"));

  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap">
        <TextInput
          size="xs"
          style={{ flex: 1 }}
          leftSection={<IconSearch size={14} />}
          placeholder="Search rooms and people"
          aria-label="Search rooms and people"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        <Tooltip label="New group" withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label="New group"
            onClick={() => setCreating(true)}
          >
            <IconPlus size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <NewGroup
        opened={creating}
        contacts={contacts}
        onClose={() => setCreating(false)}
        onCreate={(group) => {
          setCreating(false);
          onCreate(group);
        }}
      />
      {shown.length === 0 && (
        <Placeholder title="No rooms" detail={`Nothing matches “${query}”.`} />
      )}
      {sections.map((section) => (
        <Stack key={section} gap={2}>
          <Text className="tak-chat-section">{section}</Text>
          {shown
            .filter((r) => SECTIONS[r.kind] === section)
            .map((r) => {
              const k = roomKey(r);
              const last = byRoom.get(k)?.at(-1);
              const unread = unreadIn(k);
              return (
                <UnstyledButton
                  key={k}
                  className="tak-chat-room"
                  data-unread={unread > 0 || undefined}
                  onClick={() => onOpen(r)}
                >
                  <span className="tak-chat-room-icon">
                    <RoomIcon room={r} contacts={contacts} />
                  </span>
                  <span className="tak-chat-room-text">
                    <Text fz="sm" fw={unread ? 700 : 500} truncate>
                      {r.name}
                    </Text>
                    <Text fz="xs" c="dimmed" truncate>
                      {preview(r, last)}
                    </Text>
                  </span>
                  <span className="tak-chat-room-meta">
                    {last && (
                      <Text fz="xs" c="dimmed">
                        {formatAge(now - last.time)}
                      </Text>
                    )}
                    {unread > 0 && (
                      <Badge size="xs" circle color="danger" aria-label={`${unread} unread`}>
                        {unread}
                      </Badge>
                    )}
                  </span>
                </UnstyledButton>
              );
            })}
        </Stack>
      ))}
    </Stack>
  );
};

const Conversation = ({
  room,
  shown,
  readAt,
  onRead,
  onBack,
  selfUid,
  contacts,
  sendReason,
  onSend,
  items,
  onShowItem,
  onShowPosition,
  ownPosition,
  map,
  coordFormat,
}: Omit<Props, "initialRoom" | "messages" | "team" | "role"> & {
  room: ChatRoom;
  shown: ChatMessage[];
  readAt: number;
  onRead: (time: number) => void;
  onBack: () => void;
}) => {
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState(false);
  const [attached, setAttached] = useState<TakItem>();
  const viewport = useRef<HTMLDivElement>(null);
  const key = roomKey(room);
  const roomSendReason =
    sendReason ??
    (room.kind !== "all" && room.members.length === 0
      ? `No one in ${room.name} is on TAK`
      : undefined);

  const newestShown = shown.at(-1);
  // Reading back stays put when a message arrives; at the bottom, or after sending, it follows.
  const following = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new conversation starts at its end
  useEffect(() => {
    following.current = true;
  }, [key]);
  useEffect(() => {
    if (newestShown && (following.current || newestShown.senderUid === selfUid))
      viewport.current?.scrollTo({ top: viewport.current.scrollHeight });
  }, [newestShown, selfUid]);
  useEffect(() => {
    if (!newestShown || newestShown.time <= readAt) return;
    sendReadReceipts(
      shown.filter((m) => m.time > readAt),
      selfUid,
    );
    onRead(newestShown.time);
  }, [newestShown, readAt, shown, selfUid, onRead]);

  const send = (text: string, links?: ChatLink[]) => {
    if (roomSendReason) return false;
    const sent = onSend(text, room, links);
    setFailed(!sent);
    return sent;
  };
  const sendDraft = () => {
    const text = draft.trim();
    if (!text && !attached) return;
    if (attached) {
      // ATAK sends the item itself first, then the message pointing to it.
      const callsigns = callsignsOf(room);
      if (room.kind !== "all" && callsigns.length > 0) {
        try {
          sendItem(attached, callsigns);
        } catch {
          setFailed(true);
          return;
        }
      }
    }
    const links = attached ? [{ uid: attached.uid, name: labelOf(attached) }] : undefined;
    if (send(text || labelOf(attached as TakItem), links)) {
      setDraft("");
      setAttached(undefined);
    }
  };
  const sendPosition = (label: string, position: Position) =>
    send(positionText(label, formatCoord(position, coordFormat)));
  const attachable = items.filter((i) => !i.draft && hasPosition(i) && i.uid !== selfUid);
  const centre = useMapView(map)?.centre;

  const membersText = membersLine(room);
  return (
    <Stack gap="xs" h="100%" className="tak-chat-conversation">
      <Group gap="xs" wrap="nowrap" align="flex-start" className="tak-chat-head">
        <ActionIcon variant="subtle" color="gray" aria-label="All rooms" onClick={onBack}>
          <IconArrowLeft size={16} />
        </ActionIcon>
        <span className="tak-chat-room-icon">
          <RoomIcon room={room} contacts={contacts} />
        </span>
        <Box style={{ minWidth: 0, flex: 1 }}>
          <Text fz="sm" fw={700} truncate>
            {room.name}
          </Text>
          {membersText && (
            <Text fz="xs" c="dimmed" truncate>
              {membersText}
            </Text>
          )}
          <Text fz="xs" c="dimmed">
            {WHO[room.kind](room)}
          </Text>
        </Box>
      </Group>
      <ScrollArea
        viewportRef={viewport}
        style={{ flex: 1 }}
        onScrollPositionChange={({ y }) => {
          const v = viewport.current;
          if (v) following.current = v.scrollHeight - v.clientHeight - y < 40;
        }}
      >
        <Stack gap={6} role="log" aria-label={`Messages in ${room.name}`}>
          {shown.length === 0 && (
            <Box py="md">
              <Placeholder
                title="No messages"
                detail="Nothing in this room in the last eight days."
              />
            </Box>
          )}
          {shown.map((m, i) => (
            <MessageView
              key={m.id}
              message={m}
              day={i === 0 || formatDate(m.time) !== formatDate(shown[i - 1]?.time ?? 0)}
              own={m.senderUid === selfUid}
              receipts={room.kind === "direct"}
              items={items}
              coordFormat={coordFormat}
              onShowItem={onShowItem}
              onShowPosition={onShowPosition}
            />
          ))}
        </Stack>
      </ScrollArea>
      {failed && (
        <Text fz="xs" c="danger.4">
          Not sent: not connected to TAK.
        </Text>
      )}
      <QuickPhrases
        disabled={!!roomSendReason}
        onPick={(phrase) => setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}${phrase} `)}
      />
      {attached && (
        <Group gap="xs" wrap="nowrap" className="tak-chat-attached">
          <IconPaperclip size={14} />
          <Text fz="xs" truncate style={{ flex: 1 }}>
            {labelOf(attached)}
          </Text>
          <Button
            size="compact-xs"
            variant="subtle"
            color="gray"
            onClick={() => setAttached(undefined)}
          >
            Remove
          </Button>
        </Group>
      )}
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <Menu position="top-start" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="default"
              size="lg"
              aria-label="Send a position"
              title="Send a position"
              disabled={!!roomSendReason}
            >
              <IconMapPin size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconCurrentLocation size={14} />}
              disabled={!ownPosition}
              onClick={() => ownPosition && sendPosition("My position", ownPosition)}
            >
              My position
            </Menu.Item>
            <Menu.Item
              leftSection={<IconMapPin size={14} />}
              disabled={!centre}
              onClick={() => centre && sendPosition("Map centre", centre)}
            >
              Map centre
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
        <AttachItem items={attachable} disabled={!!roomSendReason} onAttach={setAttached} />
        <Textarea
          size="sm"
          style={{ flex: 1 }}
          autosize
          maxRows={4}
          placeholder={roomSendReason ?? `Message ${room.name}`}
          aria-label="Message"
          disabled={!!roomSendReason}
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendDraft();
            }
          }}
        />
        <ActionIcon
          size="lg"
          aria-label="Send"
          title="Send"
          onClick={sendDraft}
          disabled={!!roomSendReason || (!draft.trim() && !attached)}
        >
          <IconSend size={16} />
        </ActionIcon>
      </Group>
    </Stack>
  );
};

/** ATAK's two ticks on a direct message: grey sent or delivered, green read. */
const Ticks = ({ message }: { message: ChatMessage }) =>
  message.status === "read" ? (
    <IconChecks size={14} className="tak-chat-tick" data-read aria-label="Read" />
  ) : message.status === "delivered" ? (
    <IconChecks size={14} className="tak-chat-tick" aria-label="Delivered" />
  ) : (
    <IconCheck size={14} className="tak-chat-tick" aria-label="Sent" />
  );

const MessageView = ({
  message: m,
  day,
  own,
  receipts,
  items,
  coordFormat,
  onShowItem,
  onShowPosition,
}: {
  message: ChatMessage;
  day: boolean;
  own: boolean;
  receipts: boolean;
  items: TakItem[];
  coordFormat: CoordFormat;
  onShowItem: (item: TakItem) => void;
  onShowPosition: (position: Position) => void;
}) => {
  const position = positionIn(m.text);
  return (
    <>
      {day && <Text className="tak-chat-day">{formatDate(m.time)}</Text>}
      <div className="tak-chat-message" data-own={own || undefined}>
        <Group gap={6} wrap="nowrap">
          <Text fz="xs" fw={700} c={own ? "accent.3" : "dimmed"} truncate>
            {own ? `Me · ${m.senderCallsign}` : m.senderCallsign}
          </Text>
          <Text fz="xs" c="dimmed" className="tak-mono">
            {formatClockTime(m.time)}
          </Text>
          {own && receipts && <Ticks message={m} />}
        </Group>
        {position ? (
          <LinkRow
            onClick={() => onShowPosition(position.position)}
            icon={<IconCurrentLocation size={14} />}
          >
            {m.text}
          </LinkRow>
        ) : (
          <Text fz="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {m.text}
          </Text>
        )}
        {m.links?.map((link) => {
          const item = items.find((i) => i.uid === link.uid);
          return (
            <UnstyledButton
              key={link.uid}
              className="tak-chat-link"
              disabled={!item}
              title={item ? "Show on the map" : "Not on this map"}
              onClick={() => item && onShowItem(item)}
            >
              <Box style={{ minWidth: 0, flex: 1 }}>
                <Text fz="sm" fw={600} truncate>
                  {item ? labelOf(item) : link.name}
                </Text>
                {item && hasPosition(item) && (
                  <Text fz="xs" c="dimmed" className="tak-mono">
                    {formatCoord(anchorOf(item), coordFormat)}
                  </Text>
                )}
              </Box>
              {item && <IconMapPin size={14} />}
            </UnstyledButton>
          );
        })}
      </div>
    </>
  );
};

const LinkRow = ({
  onClick,
  icon,
  children,
}: {
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) => (
  <UnstyledButton className="tak-chat-position" onClick={onClick} title="Show on the map">
    {icon}
    <span>{children}</span>
  </UnstyledButton>
);

/** A map item to send with the message: ATAK sends the item, then a message linking it. */
const AttachItem = ({
  items,
  disabled,
  onAttach,
}: {
  items: TakItem[];
  disabled: boolean;
  onAttach: (item: TakItem) => void;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionIcon
        variant="default"
        size="lg"
        aria-label="Attach a map item"
        title="Attach a map item"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <IconPaperclip size={16} />
      </ActionIcon>
      <Modal opened={open} onClose={() => setOpen(false)} title="Attach a map item" centered>
        <Select
          size="xs"
          label="Item"
          placeholder="Search by name"
          searchable
          limit={50}
          data={items.map((i) => ({ value: i.uid, label: labelOf(i) }))}
          nothingFoundMessage="No such item on the map"
          onChange={(uid) => {
            const item = items.find((i) => i.uid === uid);
            if (item) onAttach(item);
            setOpen(false);
          }}
          data-autofocus
        />
      </Modal>
    </>
  );
};

/** ATAK's user group: a named room only its chosen members receive. */
const NewGroup = ({
  opened,
  contacts,
  onClose,
  onCreate,
}: {
  opened: boolean;
  contacts: ChatContact[];
  onClose: () => void;
  onCreate: (group: ChatRoom) => void;
}) => {
  const [name, setName] = useState("");
  const [callsigns, setCallsigns] = useState<string[]>([]);

  const create = () => {
    onCreate({
      kind: "group",
      id: crypto.randomUUID(),
      name: name.trim(),
      members: contacts
        .filter((c) => callsigns.includes(c.callsign))
        .map(({ uid, callsign }) => ({ uid, callsign })),
      owned: true,
    });
    setName("");
    setCallsigns([]);
  };

  return (
    <Modal opened={opened} onClose={onClose} title="New group" centered>
      <Stack gap="sm">
        <TextInput
          size="xs"
          label="Name"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          data-autofocus
        />
        <RecipientPicker
          contacts={recipientGroups(contacts)}
          value={callsigns}
          onChange={setCallsigns}
        />
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button size="xs" onClick={create} disabled={!name.trim() || callsigns.length === 0}>
            Create
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
