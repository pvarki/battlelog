import { useEffect, useSyncExternalStore } from "react";
import { useStoredSetting } from "../stored-setting.ts";
import { GUIDE_ORDER, type GuideId } from "./guides.ts";

/** The guide on screen, and those waiting for it to close. */
export type GuideState = { open: GuideId | null; queue: GuideId[] };

const byOrder = (a: GuideId, b: GuideId) => GUIDE_ORDER.indexOf(a) - GUIDE_ORDER.indexOf(b);

/**
 * Adds automatic requests. Guides already on screen or waiting are not added
 * twice, and the queue keeps the tour's order, so a first visit that lands
 * straight on Events still starts with the basics.
 */
export const enqueue = (state: GuideState, ids: GuideId[]): GuideState => {
  const fresh = ids.filter((id) => id !== state.open && !state.queue.includes(id));
  if (fresh.length === 0) return state;
  const queue = [...new Set([...state.queue, ...fresh])].sort(byOrder);
  return state.open
    ? { open: state.open, queue }
    : { open: queue[0] ?? null, queue: queue.slice(1) };
};

/** Closes the guide on screen; the next one waiting takes its place. */
export const dequeue = (state: GuideState): GuideState => ({
  open: state.queue[0] ?? null,
  queue: state.queue.slice(1),
});

/**
 * A page left: its guide no longer waits, and if it is on screen it closes,
 * since what it points at is gone. The next waiting guide takes its place.
 */
export const withdraw = (state: GuideState, id: GuideId): GuideState =>
  state.open === id
    ? dequeue(state)
    : state.queue.includes(id)
      ? { ...state, queue: state.queue.filter((q) => q !== id) }
      : state;

// Stored per browser, as the Deploy App does: a guide is shown through once.
const seenKey = (id: GuideId) => `battlelog.guide.${id}.seen`;
const AUTO_OPEN_KEY = "battlelog.guides.autoOpen";

/** On a view, the book button can be moved out of the corner into the Settings menu. */
export const BOOK_IN_MENU_KEY = "battlelog.guides.book-in-menu";
export const useBookInMenu = () =>
  useStoredSetting<boolean>({ key: BOOK_IN_MENU_KEY, defaultValue: false });

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A browser refusing storage shows the guides again next time; no harm.
  }
};

const seen = (id: GuideId) => read(seenKey(id)) === "true";
const autoOpen = () => read(AUTO_OPEN_KEY) !== "off";

let state: GuideState = { open: null, queue: [] };
let autoOpenOn = autoOpen();
const listeners = new Set<() => void>();
const set = (next: GuideState) => {
  if (next === state) return;
  state = next;
  for (const listener of listeners) listener();
};

// Requests made in one render pass are batched, so effects that run child
// before parent can't put the Events guide ahead of the basics.
const pending = new Set<GuideId>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const flush = () => {
  flushTimer = undefined;
  const ids = autoOpenOn ? [...pending].filter((id) => !seen(id)) : [];
  pending.clear();
  set(enqueue(state, ids));
};

const requestGuide = (id: GuideId) => {
  pending.add(id);
  flushTimer ??= setTimeout(flush, 0);
};

const withdrawGuide = (id: GuideId) => {
  pending.delete(id);
  // Left in the middle counts as seen, as closing it does.
  if (state.open === id) write(seenKey(id), "true");
  set(withdraw(state, id));
};

/** Opens a guide on demand (the help button), whether seen or not. */
export const openGuide = (id: GuideId) =>
  set({ open: id, queue: state.queue.filter((q) => q !== id) });

/** Closing counts as seen, finished or not: the help button brings it back. */
export const closeGuide = () => {
  if (state.open) write(seenKey(state.open), "true");
  set(dequeue(state));
};

/** "Skip guides": closes this one and opens none by themselves; the help button still works. */
export const turnOffAutoOpen = () => {
  write(AUTO_OPEN_KEY, "off");
  autoOpenOn = false;
  if (state.open) write(seenKey(state.open), "true");
  pending.clear();
  set({ open: null, queue: [] });
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useGuideState = () => useSyncExternalStore(subscribe, () => state);

/** Whether guides still open by themselves on this browser. */
export const useGuidesAutoOpen = () => useSyncExternalStore(subscribe, () => autoOpenOn);

/** Shows `id` the first time `active` is true on this browser. */
export const useAutoGuide = (id: GuideId, active = true) => {
  useEffect(() => {
    if (!active) return;
    requestGuide(id);
    return () => withdrawGuide(id);
  }, [id, active]);
};
