import { parseCoord } from "../coords.ts";
import type { CotEvent } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { DEFAULT_ROLE, ROLES } from "../position/self-sa.ts";
import { childNamed } from "../protocol/cot-event.ts";
import { escapeXml } from "../protocol/cot-xml.ts";

/**
 * ATAK GeoChat (`b-t-f`), written the way ATAK writes it. A message goes to
 * a chat room: ATAK's everyone-room "All Chat Rooms", a team's or a role's
 * room (named after it), a user group (its own uid), or for a direct message
 * the recipient's uid. All but the everyone-room are delivered only to their
 * members, which TAK Server routes by `<marti><dest>`.
 */

export const CHAT_TYPE = "b-t-f";
export const ALL_CHAT_ROOMS = "All Chat Rooms";

export type ChatKind = "all" | "role" | "team" | "group" | "direct";

/** ATAK's receipts for a direct message: `b-t-f-d` delivered, `b-t-f-r` read. */
export type ChatStatus = "delivered" | "read";

/** A map item a message points to, as ATAK's `__chatlinks` names it. */
export type ChatLink = { uid: string; name: string };

export type ChatMessage = {
  id: string;
  kind: ChatKind;
  /** "All Chat Rooms", the team name, the group uid, or the recipient's uid. */
  roomId: string;
  roomName: string;
  /** A group's members as the message lists them, the sender included. */
  memberUids?: string[];
  senderUid: string;
  senderCallsign: string;
  text: string;
  time: number;
  links?: ChatLink[];
  /** How far our own direct message got, from the recipient's receipts. */
  status?: ChatStatus;
};

/** A TAK user a room delivers to; without a callsign TAK Server is asked to route by uid. */
export type ChatMember = { uid: string; callsign?: string };

export type ChatRoom = {
  kind: ChatKind;
  id: string;
  name: string;
  /** Everyone it's delivered to but us; empty for All Chat Rooms. */
  members: ChatMember[];
  /** A group this browser created. */
  owned?: boolean;
};

/** A TAK user as chat knows them from the live picture. */
export type ChatContact = { uid: string; callsign: string; team?: string; role?: string };

export const EVERYONE: ChatRoom = {
  kind: "all",
  id: ALL_CHAT_ROOMS,
  name: ALL_CHAT_ROOMS,
  members: [],
};

export const directRoom = (uid: string, callsign: string): ChatRoom => ({
  kind: "direct",
  id: uid,
  name: callsign,
  members: [{ uid, callsign }],
});

export const teamRoom = (team: string): ChatRoom => ({
  kind: "team",
  id: team,
  name: team,
  members: [],
});

export const roleRoom = (role: string): ChatRoom => ({
  kind: "role",
  id: role,
  name: role,
  members: [],
});

export const roomKey = (room: Pick<ChatRoom, "kind" | "id">) => `${room.kind}:${room.id}`;

const ROOT_PARENT = "RootContactGroup";
const PARENTS: Record<ChatKind, string> = {
  all: ROOT_PARENT,
  role: ROOT_PARENT,
  direct: ROOT_PARENT,
  team: "TeamGroups",
  group: "UserGroups",
};
// Anyone on TAK can send chat; a group's member list is theirs to inflate.
const MAX_MEMBERS = 100;
const DAY_MS = 86_400_000;
const UNKNOWN = 9_999_999;
const MAX_LINKS = 20;

const destOf = ({ uid, callsign }: ChatMember) =>
  callsign ? `<dest callsign="${escapeXml(callsign)}"/>` : `<dest uid="${escapeXml(uid)}"/>`;

export const newChatEvent = (
  text: string,
  room: ChatRoom,
  sender: Sender,
  now = Date.now(),
  messageId: string = crypto.randomUUID(),
  links: ChatLink[] = [],
): CotEvent => {
  // Without a dest TAK Server would deliver it to everyone.
  if (room.kind !== "all" && room.members.length === 0) {
    throw new Error(`No one to deliver ${room.name} to`);
  }
  const groupUids = room.kind === "all" ? [ALL_CHAT_ROOMS] : room.members.map((m) => m.uid);
  const chatgrp = [sender.uid, ...groupUids]
    .map((uid, i) => ` uid${i}="${escapeXml(uid)}"`)
    .join("");
  const [roomId, from] = [escapeXml(room.id), escapeXml(sender.uid)];
  const dests = room.members.map(destOf).join("");
  const detail = [
    `<__chat parent="${PARENTS[room.kind]}" groupOwner="${!!room.owned}" messageId="${messageId}" chatroom="${escapeXml(room.name)}" id="${roomId}" senderCallsign="${escapeXml(sender.callsign)}">`,
    `<chatgrp${chatgrp} id="${roomId}"/>`,
    "</__chat>",
    `<link uid="${from}" type="a-f-G-U-C" relation="p-p"/>`,
    links.length > 0
      ? `<__chatlinks>${links.map((l) => `<item uid="${escapeXml(l.uid)}" name="${escapeXml(l.name)}"/>`).join("")}</__chatlinks>`
      : "",
    `<remarks source="BAO.F.ATAK.${from}" to="${roomId}" time="${new Date(now).toISOString()}">${escapeXml(text)}</remarks>`,
    dests ? `<marti>${dests}</marti>` : "",
  ].join("");
  return {
    uid: `GeoChat.${sender.uid}.${room.id}.${messageId}`,
    type: CHAT_TYPE,
    how: "h-g-i-g-o",
    time: now,
    start: now,
    stale: now + DAY_MS,
    // The browser has no position of its own; ATAK sends its own here.
    lat: 0,
    lon: 0,
    hae: UNKNOWN,
    ce: UNKNOWN,
    le: UNKNOWN,
    detail,
  };
};

// ATAK names a nested user group's parent group as its `parent`, so any parent it isn't sure of is a group.
// Role rooms hang off the root like direct messages; ATAK names them after the role.
const kindOf = (roomId: string, parent: string | null): ChatKind =>
  roomId === ALL_CHAT_ROOMS
    ? "all"
    : parent === PARENTS.team
      ? "team"
      : !parent || parent === ROOT_PARENT
        ? ROLES.includes(roomId)
          ? "role"
          : "direct"
        : "group";

/** The chat message in a `b-t-f` event; undefined for anything else. */
export const parseChat = (event: CotEvent): ChatMessage | undefined => {
  if (event.type !== CHAT_TYPE) return undefined;
  const doc = new DOMParser().parseFromString(
    `<detail>${event.detail}</detail>`,
    "application/xml",
  );
  if (doc.getElementsByTagName("parsererror").length > 0) return undefined;
  const chat = childNamed(doc.documentElement, "__chat");
  const remarks = childNamed(doc.documentElement, "remarks");
  const chatgrp = chat && childNamed(chat, "chatgrp");
  const roomId = chat?.getAttribute("id");
  const senderUid =
    chatgrp?.getAttribute("uid0") || childNamed(doc.documentElement, "link")?.getAttribute("uid");
  if (!chat || !remarks || !roomId || !senderUid) return undefined;
  const kind = kindOf(roomId, chat.getAttribute("parent"));
  const memberUids =
    kind === "group" && chatgrp
      ? [...chatgrp.attributes]
          .filter((a) => /^uid\d+$/.test(a.name) && a.value)
          .map((a) => a.value)
          .slice(0, MAX_MEMBERS)
      : undefined;
  const linksEl = childNamed(doc.documentElement, "__chatlinks");
  const links = linksEl
    ? [...linksEl.children]
        .filter((e) => e.localName === "item" && e.getAttribute("uid"))
        .map((e) => ({ uid: e.getAttribute("uid") ?? "", name: e.getAttribute("name") || "Item" }))
        .slice(0, MAX_LINKS)
    : [];
  return {
    id: chat.getAttribute("messageId") || event.uid,
    kind,
    roomId,
    roomName: chat.getAttribute("chatroom") || roomId,
    ...(memberUids && { memberUids }),
    senderUid,
    senderCallsign: chat.getAttribute("senderCallsign") || senderUid,
    text: remarks.textContent ?? "",
    time: event.time,
    ...(links.length > 0 && { links }),
  };
};

/**
 * The room a message belongs to, seen from `selfUid`: a direct message to us
 * is filed under whoever sent it. Members are only as the message knows them.
 */
export const roomOf = (message: ChatMessage, selfUid: string): ChatRoom => {
  const { kind, roomId, roomName } = message;
  if (kind === "direct" && roomId === selfUid) {
    return directRoom(message.senderUid, message.senderCallsign);
  }
  if (kind === "direct") return directRoom(roomId, roomName);
  if (kind === "role" || kind === "team") return { kind, id: roomId, name: roomName, members: [] };
  const members = (message.memberUids ?? [])
    .filter((uid) => uid !== selfUid)
    .map((uid) => ({ uid }));
  return { kind, id: roomId, name: roomName, members };
};

const KIND_ORDER: ChatKind[] = ["all", "role", "team", "group", "direct"];

/**
 * Every room to show: All Chat Rooms, our role's (as ATAK, none for a Team
 * Member), our team's, the groups we made or heard from, then direct
 * conversations, each with whom it delivers to now.
 */
export const chatRooms = ({
  messages,
  selfUid,
  team,
  role = DEFAULT_ROLE,
  contacts,
  groups,
}: {
  messages: ChatMessage[];
  selfUid: string;
  team: string;
  role?: string;
  contacts: ChatContact[];
  /** Groups made in this browser. */
  groups: ChatRoom[];
}): ChatRoom[] => {
  // Members are addressed by their callsign as it is now, or by uid when they aren't on the
  // picture: a saved or overheard callsign may since belong to someone else.
  const callsigns = new Map(contacts.map((c) => [c.uid, c.callsign]));
  // A group's newest message has its current members.
  const newestFirst = messages.toReversed().map((m) => roomOf(m, selfUid));
  const contactRooms = contacts.map((c) => directRoom(c.uid, c.callsign));
  const rooms = new Map<string, ChatRoom>();
  const ownRooms = role === DEFAULT_ROLE ? [teamRoom(team)] : [roleRoom(role), teamRoom(team)];
  for (const room of [EVERYONE, ...ownRooms, ...groups, ...newestFirst, ...contactRooms]) {
    if (!rooms.has(roomKey(room))) rooms.set(roomKey(room), room);
  }
  const membersOf = (room: ChatRoom): ChatMember[] =>
    room.kind === "team" || room.kind === "role"
      ? contacts
          .filter((c) => (room.kind === "team" ? c.team : c.role) === room.id)
          .map(({ uid, callsign }) => ({ uid, callsign }))
      : room.members.map((m) => ({ uid: m.uid, callsign: callsigns.get(m.uid) }));
  return [...rooms.values()]
    .map((room) => ({ ...room, members: membersOf(room) }))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
};

/** When each conversation was last read, by `roomKey`. */
export const READ_AT_KEY = "battlelog.tak.chatRoomReadAt";

export const isUnread = (m: ChatMessage, readAt: Record<string, number>, selfUid: string) =>
  m.senderUid !== selfUid && m.time > (readAt[roomKey(roomOf(m, selfUid))] ?? 0);

const RECEIPT_TYPES: Record<ChatStatus, string> = { delivered: "b-t-f-d", read: "b-t-f-r" };

/** The message a `b-t-f-d` / `b-t-f-r` receipt is about: ATAK sends it with the message id as its uid. */
export const parseReceipt = (
  event: CotEvent,
): { messageId: string; status: ChatStatus } | undefined => {
  const status = (Object.keys(RECEIPT_TYPES) as ChatStatus[]).find(
    (s) => RECEIPT_TYPES[s] === event.type,
  );
  return status && { messageId: event.uid, status };
};

/** Read outranks delivered; a late "delivered" doesn't take it back. */
export const laterStatus = (current: ChatStatus | undefined, next: ChatStatus): ChatStatus =>
  current === "read" ? "read" : next;

/**
 * A direct message someone sent us, which ATAK answers with receipts; never a
 * group's or a room's (`GeoChatService.sendReadStatus`).
 */
export const wantsReceipt = (message: ChatMessage, selfUid: string) =>
  message.kind === "direct" && message.roomId === selfUid && message.senderUid !== selfUid;

/**
 * The receipt for a direct message to us, sent back to its sender as ATAK
 * does: the message id as uid, a `__chatreceipt` like the `__chat` it answers.
 * We answer as whom the message was addressed to: its room is our uid.
 */
export const newReceiptEvent = (
  message: ChatMessage,
  status: ChatStatus,
  now = Date.now(),
): CotEvent => {
  const [self, selfCallsign] = [escapeXml(message.roomId), escapeXml(message.roomName)];
  const to = { uid: message.senderUid, callsign: message.senderCallsign };
  const room = escapeXml(message.senderUid);
  const detail = [
    `<__chatreceipt parent="${ROOT_PARENT}" groupOwner="false" messageId="${escapeXml(message.id)}" chatroom="${escapeXml(to.callsign)}" id="${room}" senderCallsign="${selfCallsign}">`,
    `<chatgrp uid0="${self}" uid1="${room}" id="${room}"/>`,
    "</__chatreceipt>",
    `<link uid="${self}" type="a-f-G-U-C" relation="p-p"/>`,
    `<marti>${destOf(to)}</marti>`,
  ].join("");
  return {
    uid: message.id,
    type: RECEIPT_TYPES[status],
    how: "m-g",
    time: now,
    start: now,
    stale: now + DAY_MS,
    lat: 0,
    lon: 0,
    hae: UNKNOWN,
    ce: UNKNOWN,
    le: UNKNOWN,
    detail,
  };
};

const POSITION_SEPARATOR = " · ";

/** A position as a message: words for ATAK to read, a coordinate BattleLog can centre on. */
export const positionText = (label: string, coordinate: string) =>
  `${label}${POSITION_SEPARATOR}${coordinate}`;

/** The coordinate a message ends with after " · ", as `positionText` writes it. */
export const positionIn = (text: string) => {
  const at = text.lastIndexOf(POSITION_SEPARATOR);
  if (at < 0) return undefined;
  const position = parseCoord(text.slice(at + POSITION_SEPARATOR.length));
  return position && { label: text.slice(0, at), position };
};
