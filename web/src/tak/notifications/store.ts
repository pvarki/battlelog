import { notifications } from "@mantine/notifications";
import { useSyncExternalStore } from "react";
import { loadCallsign, takSender } from "../identity.ts";
import { MISSION_CHANGE_TYPE, parseMissionChanges } from "../missions/changes.ts";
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
 * The Updates inbox, kept in this browser. Fed live by TAK's change notices,
 * which reach only a feed's subscribers; a replayed notice would re-flag old content.
 */

const STORAGE_KEY = "battlelog.tak.notices";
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

const load = (): Notice[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isNotice) : [];
  } catch {
    return [];
  }
};

let notices = load();
const listeners = new Set<() => void>();
let selfUid: string | undefined;
void loadCallsign().then(
  (callsign) => {
    if (callsign) selfUid = takSender(callsign).uid;
  },
  () => undefined,
);

const set = (next: Notice[]) => {
  notices = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notices));
  } catch {
    // storage denied: the inbox lasts until reload
  }
  for (const listener of listeners) listener();
};

let pending: Notice[] = [];
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const toast = () => {
  toastTimer = undefined;
  const [first] = pending;
  const feeds = new Set(pending.map((n) => n.feed));
  if (first)
    notifications.show({
      id: TOAST_ID,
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
  set(addNotices(notices, added));
  pending.push(...added);
  toastTimer ??= setTimeout(toast, TOAST_DELAY_MS);
  // The feed store files the same notice.
  return false;
};

export const markNoticesRead = (which: (n: Notice) => boolean) => set(markRead(notices, which));
export const handleNotice = (id: string, handled: boolean) => set(setHandled(notices, id, handled));
export const clearHandledNotices = () => set(clearHandled(notices));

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

addTakReceiver({ live: receiveNotices });
