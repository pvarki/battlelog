import { readLike } from "../../stored-setting.ts";
import { NOTICE_SOURCES, type NoticeSource } from "./notices.ts";

/**
 * Per kind of notice: whether it pops up (Updates lists it either way) and
 * whether it sounds. Kept in this browser, like ATAK's notification settings.
 */
export type NoticeKinds = Record<NoticeSource, { shown: boolean; sound: boolean }>;

export const NOTICE_KINDS_KEY = "battleops.tak.noticeKinds";

export const DEFAULT_NOTICE_KINDS: NoticeKinds = {
  received: { shown: true, sound: false },
  feed: { shown: true, sound: false },
  package: { shown: true, sound: false },
  invite: { shown: true, sound: false },
  geofence: { shown: true, sound: true },
};

export const KIND_LABELS: Record<NoticeSource, { label: string; hint: string }> = {
  received: {
    label: "New map items",
    hint: "Items someone placed or sent you, the first time they arrive",
  },
  feed: { label: "Feed changes", hint: "New items and files in your feeds" },
  package: { label: "Packages", hint: "Data packages sent to you" },
  invite: { label: "Feed invitations", hint: "Feeds you are invited to" },
  geofence: { label: "Geofence crossings", hint: "Watched fences in this browser" },
};

const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** The stored choices over the defaults, so a kind added later starts from its default. */
export const readNoticeKinds = (raw: string | null | undefined): NoticeKinds => {
  const stored = readLike<Record<string, { shown?: unknown; sound?: unknown } | undefined>>(
    raw ?? undefined,
    {},
  );
  const kinds = { ...DEFAULT_NOTICE_KINDS };
  for (const source of NOTICE_SOURCES) {
    const choice = stored[source];
    kinds[source] = {
      shown: flag(choice?.shown, kinds[source].shown),
      sound: flag(choice?.sound, kinds[source].sound),
    };
  }
  return kinds;
};

export const loadNoticeKinds = (): NoticeKinds => {
  try {
    return readNoticeKinds(localStorage.getItem(NOTICE_KINDS_KEY));
  } catch {
    return DEFAULT_NOTICE_KINDS;
  }
};
