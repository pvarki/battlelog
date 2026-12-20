import { readLike } from "../stored-setting.ts";

export const RECENT_KEY = "battlelog.recent";

const RECENT_MAX = 6;

export const withOpened = (ids: string[], id: string) =>
  [id, ...ids.filter((i) => i !== id)].slice(0, RECENT_MAX);

/** Most recent first. Read directly, not through a hook: Views must know on its first render. */
export const recentlyOpened = (): string[] => {
  try {
    return readLike<string[]>(localStorage.getItem(RECENT_KEY) ?? undefined, []);
  } catch {
    // storage denied — Views just opens the first view
    return [];
  }
};

/** The view "Views" opens: the most recent one that still exists, else the first by name. */
export const viewToOpen = <T extends { id: string; name: string }>(
  views: T[],
  recent: string[],
): T | undefined =>
  recent.map((id) => views.find((d) => d.id === id)).find((d) => d !== undefined) ??
  views.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))[0];

/** A view that turned out to be gone must not be what Views opens next. */
export const forgetOpened = (id: string) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentlyOpened().filter((i) => i !== id)));
  } catch {
    // storage denied — nothing was remembered either
  }
};

/** Per device, like hidden views: what this screen has had open lately. */
export const rememberOpened = (id: string) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(withOpened(recentlyOpened(), id)));
  } catch {
    // storage denied — Views just opens the first view
  }
};
