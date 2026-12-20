import { readLike } from "../../stored-setting.ts";
import type { Notice } from "../notifications/notices.ts";
import { isUnreadNotice } from "../notifications/notices.ts";
import { type Mission, type MissionFile, type MissionRole, ROLE_LABELS } from "./missions.ts";
import type { Subscription } from "./writes.ts";

/** ATAK's Data Sync list: the feeds I follow first, then the ones I could. */
export const feedSections = (
  missions: Mission[],
  subscriptions: ReadonlyMap<string, Subscription | null>,
  search: string,
) => {
  const needle = search.trim().toLowerCase();
  const matching = missions
    .filter(
      (m) =>
        !needle ||
        m.name.toLowerCase().includes(needle) ||
        m.description?.toLowerCase().includes(needle) ||
        m.keywords.some((k) => k.toLowerCase().includes(needle)),
    )
    .sort((a, b) => b.changedAt - a.changedAt);
  return {
    subscribed: matching.filter((m) => subscriptions.get(m.name)),
    available: matching.filter((m) => !subscriptions.get(m.name)),
  };
};

const PHOTO = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?)$/i;

export const isPhoto = (file: MissionFile) => PHOTO.test(file.name);

/** ATAK's dashboard tiles split the feed's files into photos and the rest. */
export const splitFiles = (files: MissionFile[]) => ({
  photos: files.filter(isPhoto),
  others: files.filter((f) => !isPhoto(f)),
});

/** The feed's notices not yet looked at, newest first. */
export const unreadIn = (notices: Notice[], feed: string) =>
  notices
    .filter((n) => n.source === "feed" && n.feed === feed && isUnreadNotice(n))
    .sort((a, b) => b.time - a.time);

/** Unread count per feed, for the list. */
export const unreadByFeed = (notices: Notice[]) => {
  const counts = new Map<string, number>();
  for (const n of notices)
    if (n.source === "feed" && n.feed && isUnreadNotice(n))
      counts.set(n.feed, (counts.get(n.feed) ?? 0) + 1);
  return counts;
};

export const ROLE_HINTS: Record<MissionRole, string> = {
  MISSION_READONLY_SUBSCRIBER: "can see and follow",
  MISSION_SUBSCRIBER: "can add and change",
  MISSION_OWNER: "can manage the feed",
};

export const FEED_NOTIFY_KEY = "battleops.tak.feedNotify";

/** PVARKI's standing feeds tell their subscribers of every change; other feeds stay quiet until asked. */
export const notifiesByDefault = (feed: string) => /^(recon|plan)(?![a-z])/i.test(feed);

export const readFeedNotify = (raw: string | null | undefined, feed: string) => {
  const choice = readLike<Record<string, unknown>>(raw ?? undefined, {})[feed];
  return typeof choice === "boolean" ? choice : notifiesByDefault(feed);
};

/** Whether this browser toasts the feed's changes; they reach Updates either way. */
export const feedNotifies = (feed: string) => {
  try {
    return readFeedNotify(localStorage.getItem(FEED_NOTIFY_KEY), feed);
  } catch {
    return notifiesByDefault(feed);
  }
};

export const KEEP_FOR = [
  { value: "", label: "Until deleted" },
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

/** TAK's `expiration`: epoch seconds when the feed is removed; undefined keeps it. */
export const expirationOf = (days: string, now = Date.now()) =>
  days ? Math.floor(now / 1000) + Number(days) * 86_400 : undefined;

/** Hashtags as ATAK keeps them in a feed's keywords: one word, with its `#`. */
export const asHashtags = (tags: string[]) => [
  ...new Set(
    tags
      .map((t) => t.trim().replace(/\s+/g, "_"))
      .flatMap((t) => (t ? [t.startsWith("#") ? t : `#${t}`] : [])),
  ),
];

export const ROLES_EXPLAINED = (
  ["MISSION_READONLY_SUBSCRIBER", "MISSION_SUBSCRIBER", "MISSION_OWNER"] as const
)
  .map((role) => `${ROLE_LABELS[role]}: ${ROLE_HINTS[role]}.`)
  .join(" ");
