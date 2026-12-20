import { readLike } from "../stored-setting.ts";

/** Views hidden from the lists on this device, by id. Shared by the desktop panel and the phone list. */
export const HIDDEN_KEY = "battlelog.hidden-views";
/** Whether the views panel is out. */
export const NAV_OPEN_KEY = "battlelog.nav-open";

/** The order views and folders are dragged into on this device. */
export const ORDER_KEY = "battlelog.view-order";

/** Folders made here that hold no view yet; a view put in one makes it everyone's. */
export const FOLDERS_KEY = "battlelog.folders";

/** Whether the panel's search field stays out, edit mode or not. */
export const SEARCH_KEY = "battlelog.search-shown";

/** The hidden views, for code outside React; none when storage is blocked. */
export const readHidden = (): string[] => {
  try {
    return readLike<string[]>(localStorage.getItem(HIDDEN_KEY) ?? undefined, []);
  } catch {
    return [];
  }
};
