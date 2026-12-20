import { notifications } from "@mantine/notifications";
import { useSyncExternalStore } from "react";
import { toChange } from "../cot.ts";
import { loadCallsign, type Sender, takSender } from "../identity.ts";
import { parseFileShare } from "../inbox/fileshare.ts";
import { MISSION_CHANGE_TYPE, parseMissionChanges } from "../missions/changes.ts";
import { feedNotifies } from "../missions/dashboard.ts";
import { currentScope, savingEnabled } from "../picture-cache.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import { addTakReceiver, takStore } from "../session.ts";
import { loadNoticeKinds } from "./kinds.ts";
import {
  addNotices,
  clearHandled,
  describeBurst,
  inviteNoticeOf,
  markRead,
  newItemNoticeOf,
  newNotices,
  type Notice,
  NOTICE_SOURCES,
  noticeOf,
  packageNoticeOf,
  setHandled,
} from "./notices.ts";

/**
 * The Updates inbox. Fed live: TAK's change notices reach only a feed's
 * subscribers, and a replayed notice or package announcement would re-flag
 * old content. Kept in this browser per TAK server and callsign, like the
 * saved picture, and only while saving is on.
 */

const KEY_PREFIX = "battleops.tak.notices|";
// A burst (a feed sync, a bulk add) is one toast, not dozens.
const TOAST_DELAY_MS = 1_500;
const TOAST_CLOSE_MS = 8_000;
const TOAST_ID = "tak-notices";

const isNotice = (value: unknown): value is Notice => {
  const n = value as Partial<Notice> | null;
  return (
    typeof n?.id === "string" &&
    NOTICE_SOURCES.includes(n.source as Notice["source"]) &&
    typeof n.name === "string" &&
    typeof n.time === "number"
  );
};

let notices: Notice[] = [];
const listeners = new Set<() => void>();
let self: Sender | undefined;
/** Where the inbox is saved; undefined while it lives in memory only. */
let storageKey: string | undefined;

const forgetSaved = () => {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(KEY_PREFIX)) localStorage.removeItem(key);
  } catch {
    // storage denied: nothing saved
  }
};

const readSaved = (key: string): Notice[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isNotice) : [];
  } catch {
    return [];
  }
};

const emit = () => {
  for (const listener of listeners) listener();
};

/** Applies `change` to what is saved, so another tab's changes aren't overwritten. */
const update = (change: (current: Notice[]) => Notice[]) => {
  if (storageKey && !savingEnabled()) {
    storageKey = undefined;
    forgetSaved();
  }
  notices = addNotices(change(storageKey ? readSaved(storageKey) : notices), []);
  if (storageKey)
    try {
      localStorage.setItem(storageKey, JSON.stringify(notices));
    } catch {
      // storage denied: the inbox lasts until reload
    }
  emit();
};

const restore = async () => {
  const scope = await currentScope();
  if (!scope || !savingEnabled()) return;
  const received = notices;
  storageKey = KEY_PREFIX + scope;
  update((saved) => addNotices(saved, received));
};

if (!savingEnabled()) forgetSaved();

addEventListener("storage", (event) => {
  if (!storageKey || event.key !== storageKey) return;
  notices = readSaved(storageKey);
  emit();
});

void loadCallsign().then(
  (callsign) => {
    if (callsign) self = takSender(callsign);
  },
  () => undefined,
);

let openUpdates: (() => void) | undefined;

/** What a click on a toast does: the Map page opens Updates. */
export const setOpenUpdates = (open: (() => void) | undefined) => {
  openUpdates = open;
};

let audio: AudioContext | undefined;

const beep = () => {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.25);
  } catch {
    // no audio here: the toast and the badge still tell
  }
};

let pending: Notice[] = [];
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** One toast per burst; it only points at Updates, where the notices stay. */
const toast = () => {
  toastTimer = undefined;
  const kinds = loadNoticeKinds();
  const told = pending.filter((n) => n.source !== "feed" || !n.feed || feedNotifies(n.feed));
  const shown = told.filter((n) => kinds[n.source].shown);
  if (told.some((n) => kinds[n.source].sound)) beep();
  pending = [];
  if (shown.length === 0) return;
  const { title, message } = describeBurst(shown);
  notifications.show({
    id: TOAST_ID,
    autoClose: TOAST_CLOSE_MS,
    color: shown.every((n) => n.source === "geofence") ? "warning" : undefined,
    title,
    message,
    className: "tak-notice-toast",
    onClick: () => {
      notifications.hide(TOAST_ID);
      openUpdates?.();
    },
  });
};

/** Files notices that arrived; what is new to this inbox is toasted. */
export const addNoticesReceived = (added: Notice[]) => {
  if (added.length === 0) return;
  let fresh: Notice[] = [];
  update((current) => {
    const next = addNotices(current, added);
    const kept = new Set(next.map((n) => n.id));
    fresh = newNotices(current, added).filter((n) => kept.has(n.id));
    return next;
  });
  if (fresh.length === 0) return;
  pending.push(...fresh);
  toastTimer ??= setTimeout(toast, TOAST_DELAY_MS);
};

const receiveFeedChanges = (event: CotEvent) => {
  if (event.type !== MISSION_CHANGE_TYPE) return;
  addNoticesReceived(parseMissionChanges(event).flatMap((c) => noticeOf(c, self?.uid) ?? []));
};

/** Runs before the picture takes the event, so a uid not yet in the store is new. */
const receiveNewItem = (event: CotEvent) => {
  const change = toChange(event);
  if (change?.kind !== "upsert") return;
  const known = takStore.recordOf(event.uid) !== undefined;
  const notice = newItemNoticeOf(change.item, event.type, known, self?.callsign);
  if (notice) addNoticesReceived([notice]);
};

/** True for a package announcement: it is ours, not a map item. */
const receiveFileShare = (event: CotEvent): boolean => {
  const share = parseFileShare(event);
  if (!share) return false;
  addNoticesReceived([packageNoticeOf(share)]);
  return true;
};

export const receiveNotices = (event: CotEvent): boolean => {
  if (receiveFileShare(event)) return true;
  receiveFeedChanges(event);
  receiveNewItem(event);
  // The feed store files the same change notice, and the picture the new item.
  return false;
};

const invited = new Set<string>();

/**
 * Feeds this client is invited to, from TAK's list of invitations: each is
 * news once, so a handled or cleared one doesn't return with the next poll.
 */
export const noticeInvitations = (feeds: string[]) => {
  const known = new Set(notices.map((n) => n.id));
  const added = feeds
    .filter((feed) => !invited.has(feed))
    .map((feed) => inviteNoticeOf(feed))
    .filter((n) => !known.has(n.id));
  for (const feed of feeds) invited.add(feed);
  addNoticesReceived(added);
};

export const markNoticesRead = (which: (n: Notice) => boolean) =>
  update((current) => markRead(current, which));
export const handleNotice = (id: string, handled: boolean) =>
  update((current) => setHandled(current, id, handled));
export const clearHandledNotices = () => update(clearHandled);

export const useNotices = (): Notice[] =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => notices,
  );

addTakReceiver({ live: receiveNotices, restore: () => void restore() });
