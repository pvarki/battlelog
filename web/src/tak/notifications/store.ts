import { notifications } from "@mantine/notifications";
import { useSyncExternalStore } from "react";
import { loadCallsign, takSender } from "../identity.ts";
import { MISSION_CHANGE_TYPE, parseMissionChanges } from "../missions/changes.ts";
import { currentScope, savingEnabled } from "../picture-cache.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import { addTakReceiver } from "../session.ts";
import {
  addNotices,
  clearHandled,
  markRead,
  type Notice,
  noticeOf,
  setHandled,
} from "./notices.ts";

/**
 * The Updates inbox. Fed live by TAK's change notices, which reach only a
 * feed's subscribers; a replayed notice would re-flag old content. Kept in
 * this browser per TAK server and callsign, like the saved picture, and only
 * while saving is on.
 */

const KEY_PREFIX = "battlelog.tak.notices|";
// A burst (a feed sync, a bulk add) is one toast, not dozens.
const TOAST_DELAY_MS = 5_000;
const TOAST_ID = "tak-notices";

const isNotice = (value: unknown): value is Notice => {
  const n = value as Partial<Notice> | null;
  return (
    typeof n?.id === "string" &&
    typeof n.feed === "string" &&
    typeof n.name === "string" &&
    typeof n.time === "number"
  );
};

let notices: Notice[] = [];
const listeners = new Set<() => void>();
let selfUid: string | undefined;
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
    if (callsign) selfUid = takSender(callsign).uid;
  },
  () => undefined,
);

let pending: Notice[] = [];
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const toast = () => {
  toastTimer = undefined;
  const [first] = pending;
  const feeds = new Set(pending.map((n) => n.feed));
  if (first)
    notifications.show({
      id: TOAST_ID,
      autoClose: 10_000,
      title: pending.length === 1 ? first.feed : "Feed updates",
      message:
        pending.length === 1
          ? `New: ${first.name}`
          : `${pending.length} new in ${feeds.size === 1 ? first.feed : `${feeds.size} feeds`}`,
    });
  pending = [];
};

export const receiveNotices = (event: CotEvent): boolean => {
  if (event.type !== MISSION_CHANGE_TYPE) return false;
  const added = parseMissionChanges(event).flatMap((c) => noticeOf(c, selfUid) ?? []);
  if (added.length === 0) return false;
  update((current) => addNotices(current, added));
  pending.push(...added);
  toastTimer ??= setTimeout(toast, TOAST_DELAY_MS);
  // The feed store files the same notice.
  return false;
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
