import type { MissionChange } from "../missions/changes.ts";

/**
 * What the Updates inbox lists: new content in a subscribed Data Sync feed,
 * worked through like a command post's review queue (unread → read → handled).
 * `source` leaves room for other kinds of notice beside feeds.
 */
export type Notice = {
  /** One per feed and item or file: a newer change replaces the older notice. */
  id: string;
  source: "feed";
  feed: string;
  /** The map item, or for a file its hash. */
  uid?: string;
  hash?: string;
  name: string;
  itemType?: string;
  creatorUid?: string;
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

/**
 * Newest first, one per id: a newer change brings an item back on top as
 * unread, an older or repeated one changes nothing. Old handled ones are dropped.
 */
export const addNotices = (notices: Notice[], added: Notice[], now = Date.now()): Notice[] => {
  const byId = new Map(notices.map((n) => [n.id, n]));
  for (const notice of added) {
    const known = byId.get(notice.id);
    if (!known || notice.time > known.time) byId.set(notice.id, notice);
  }
  return [...byId.values()]
    .filter((n) => n.handled === undefined || now - n.handled < HANDLED_KEPT_MS)
    .sort((a, b) => b.time - a.time)
    .slice(0, MAX_NOTICES);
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
