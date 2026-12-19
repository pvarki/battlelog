import type { TakItem } from "../cot.ts";
import type { Crossing } from "../geofence/geofence.ts";
import type { FileShare } from "../inbox/fileshare.ts";
import { labelOf } from "../items.ts";
import type { MissionChange } from "../missions/changes.ts";

/**
 * What the Updates inbox lists, worked through like a command post's review
 * queue (unread → read → handled): map items new to this browser, new
 * content in a subscribed Data Sync feed, received data packages, feed
 * invitations and geofence crossings.
 */
export type NoticeSource = "received" | "feed" | "package" | "invite" | "geofence";

export const NOTICE_SOURCES: NoticeSource[] = ["received", "feed", "package", "invite", "geofence"];

export type Notice = {
  /** One per source and subject: a newer notice about the same thing replaces the older one. */
  id: string;
  source: NoticeSource;
  /** The feed it came in, or the feed invited to. */
  feed?: string;
  /** The map item it is about. */
  uid?: string;
  /** A file's or package's hash. */
  hash?: string;
  name: string;
  itemType?: string;
  creatorUid?: string;
  /** Who sent it, by callsign, when the notice says so itself. */
  by?: string;
  /** A received package's size and where it is offered from. */
  size?: number;
  senderUrl?: string;
  /** A one-line summary, e.g. what a geofence crossing was. */
  detail?: string;
  time: number;
  read?: true;
  /** Epoch ms it was marked handled. */
  handled?: number;
};

const MAX_NOTICES = 300;
const HANDLED_KEPT_MS = 8 * 24 * 3_600_000;

export const feedNoticeId = (feed: string, key: string) => `feed:${feed}:${key}`;

/** The notice for an addition someone else made to a feed; undefined for anything else. */
export const noticeOf = (
  change: MissionChange,
  selfUid: string | undefined,
  now = Date.now(),
): Notice | undefined => {
  const key = change.uid ?? change.hash;
  const own = selfUid !== undefined && change.creatorUid === selfUid;
  if (change.type !== "ADD_CONTENT" || !key || own) return undefined;
  return {
    id: feedNoticeId(change.mission, key),
    source: "feed",
    feed: change.mission,
    uid: change.uid,
    hash: change.hash,
    name: change.callsign ?? change.fileName ?? key,
    itemType: change.itemType,
    creatorUid: change.creatorUid,
    time: change.time ?? now,
  };
};

// Chat, tasking, package announcements and emergencies have their own inboxes or banners.
const NOT_ITEMS = ["b-t-f", "t-", "b-f-t-r", "b-a-"];

/**
 * ATAK's rule for "New event": a map item someone else made, the first time
 * this device sees its uid. TAK Server strips `<marti><dest>` before routing,
 * so a copy sent to us reads exactly like a broadcast; only its arrival tells.
 * Undefined for TAK users, non-items, our own items and uids already known.
 */
export const newItemNoticeOf = (
  item: TakItem,
  type: string,
  known: boolean,
  selfCallsign: string | undefined,
): Notice | undefined => {
  if (known || item.team || NOT_ITEMS.some((prefix) => type.startsWith(prefix))) return undefined;
  if (selfCallsign !== undefined && item.creator === selfCallsign) return undefined;
  return {
    id: `received:${item.uid}`,
    source: "received",
    uid: item.uid,
    name: labelOf(item),
    itemType: item.type,
    by: item.creator,
    time: item.time,
  };
};

export const packageNoticeOf = (share: FileShare): Notice => ({
  id: `package:${share.hash}`,
  source: "package",
  hash: share.hash,
  name: share.name,
  by: share.senderCallsign || undefined,
  size: share.size,
  senderUrl: share.senderUrl,
  time: share.time,
});

export const inviteNoticeOf = (feed: string, now = Date.now()): Notice => ({
  id: `invite:${feed}`,
  source: "invite",
  feed,
  name: feed,
  time: now,
});

export const crossingNoticeOf = ({ fence, item, entered, time }: Crossing): Notice => ({
  id: `geofence:${fence.uid}:${item.uid}:${time}`,
  source: "geofence",
  uid: item.uid,
  name: `${labelOf(item)} ${entered ? "entered" : "left"} ${labelOf(fence)}`,
  itemType: item.type,
  detail: labelOf(fence),
  time,
});

/**
 * Newest first, one per id: a newer notice brings its subject back on top as
 * unread, an older or repeated one changes nothing. Old handled ones are dropped.
 */
export const addNotices = (notices: Notice[], added: Notice[], now = Date.now()): Notice[] => {
  const byId = new Map(notices.map((n) => [n.id, n]));
  for (const notice of added) {
    const known = byId.get(notice.id);
    if (!known || notice.time > known.time) byId.set(notice.id, notice);
  }
  // A new item that is also feed content is told once, as the feed's.
  const inFeeds = new Set([...byId.values()].flatMap((n) => (n.source === "feed" && n.uid) || []));
  return [...byId.values()]
    .filter((n) => n.source !== "received" || !n.uid || !inFeeds.has(n.uid))
    .filter((n) => n.handled === undefined || now - n.handled < HANDLED_KEPT_MS)
    .sort((a, b) => b.time - a.time)
    .slice(0, MAX_NOTICES);
};

/** The notices not yet known, or newer than the known ones: what is news to the user. */
export const newNotices = (notices: Notice[], added: Notice[]): Notice[] => {
  const byId = new Map(notices.map((n) => [n.id, n]));
  return added.filter((n) => {
    const known = byId.get(n.id);
    return !known || n.time > known.time;
  });
};

export const markRead = (notices: Notice[], which: (n: Notice) => boolean): Notice[] =>
  notices.map((n) => (!n.read && which(n) ? { ...n, read: true } : n));

/** Handling reads it too; un-handling puts it back in the queue as read. */
export const setHandled = (
  notices: Notice[],
  id: string,
  handled: boolean,
  now = Date.now(),
): Notice[] =>
  notices.map((n) => {
    if (n.id !== id) return n;
    const next: Notice = { ...n, read: true, handled: now };
    if (!handled) delete next.handled;
    return next;
  });

export const clearHandled = (notices: Notice[]): Notice[] =>
  notices.filter((n) => n.handled === undefined);

export const isUnreadNotice = (n: Notice) => !n.read && n.handled === undefined;

/** A source chip in Updates: everything, new map items, one feed, or one other kind. */
export type NoticeChip =
  | { kind: "all" }
  | { kind: "source"; source: Exclude<NoticeSource, "feed"> }
  | { kind: "feed"; feed: string };

export const chipKey = (chip: NoticeChip) =>
  chip.kind === "all" ? "all" : chip.kind === "feed" ? `feed:${chip.feed}` : chip.source;

export const inChip = (chip: NoticeChip, n: Notice): boolean =>
  chip.kind === "all" ||
  (chip.kind === "feed" ? n.source === "feed" && n.feed === chip.feed : n.source === chip.source);

/** The chips worth showing for `notices`, each with how many of them are still to handle. */
export const noticeChips = (notices: Notice[]): { chip: NoticeChip; count: number }[] => {
  const queue = notices.filter((n) => n.handled === undefined);
  const feeds = [...new Set(notices.flatMap((n) => (n.source === "feed" && n.feed) || []))].sort();
  const chips: NoticeChip[] = [
    { kind: "all" },
    ...(notices.some((n) => n.source === "received")
      ? [{ kind: "source", source: "received" } as const]
      : []),
    ...feeds.map((feed) => ({ kind: "feed", feed }) as const),
    ...NOTICE_SOURCES.filter(
      (s): s is Exclude<NoticeSource, "feed" | "received"> =>
        s !== "feed" && s !== "received" && notices.some((n) => n.source === s),
    ).map((source) => ({ kind: "source", source }) as const),
  ];
  return chips.map((chip) => ({ chip, count: queue.filter((n) => inChip(chip, n)).length }));
};

/** The notice `step` rows away from `current` in `list`, stopping at the ends. */
export const stepNotice = (
  list: Notice[],
  current: string | undefined,
  step: 1 | -1,
): Notice | undefined => {
  const at = list.findIndex((n) => n.id === current);
  if (at < 0) return step > 0 ? list[0] : list.at(-1);
  return list[Math.min(list.length - 1, Math.max(0, at + step))];
};

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

const partOf = (source: NoticeSource, list: Notice[]): string => {
  const n = list.length;
  if (source === "received") return `${n} new on the map`;
  if (source === "package") return plural(n, "package");
  if (source === "invite") return plural(n, "invitation");
  if (source === "geofence") return plural(n, "geofence crossing");
  const feeds = new Set(list.map((x) => x.feed));
  return `${n} new in ${feeds.size === 1 ? list[0]?.feed : `${feeds.size} feeds`}`;
};

/** What a toast says about notices that arrived together: one in full, several counted by kind. */
export const describeBurst = (burst: Notice[]): { title: string; message: string } => {
  const [first] = burst;
  if (!first) return { title: "", message: "" };
  if (burst.length === 1) {
    const by = first.by ?? "Someone";
    switch (first.source) {
      case "received":
        return { title: `New: ${first.name}`, message: `From ${by}` };
      case "package":
        return { title: `Package from ${first.by ?? "a TAK user"}`, message: first.name };
      case "invite":
        return { title: `Invitation to feed ${first.name}`, message: "Waiting in Updates" };
      case "geofence":
        return { title: "Geofence", message: first.name };
      case "feed":
        return { title: first.feed ?? "Feed", message: `New: ${first.name}` };
    }
  }
  const parts = NOTICE_SOURCES.flatMap((source) => {
    const list = burst.filter((n) => n.source === source);
    return list.length ? [partOf(source, list)] : [];
  });
  return { title: plural(burst.length, "update"), message: parts.join(", ") };
};
