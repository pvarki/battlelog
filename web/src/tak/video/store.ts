import { useSyncExternalStore } from "react";
import { readLike } from "../../stored-setting.ts";
import { addTakReceiver } from "../session.ts";
import { mergeAlias, parseAliasEvent, receiveAlias, type VideoAlias } from "./aliases.ts";

/** What the floating player shows: a saved alias or the feed of a map item. */
export type OpenVideo = { name: string; url: string; itemUid?: string };

type State = { aliases: VideoAlias[]; listOpen: boolean; playing?: OpenVideo };

const STORAGE_KEY = "battlelog.tak.videoAliases";

const load = (): VideoAlias[] => {
  try {
    return readLike<VideoAlias[]>(localStorage.getItem(STORAGE_KEY) ?? undefined, []);
  } catch {
    return [];
  }
};

let state: State = { aliases: load(), listOpen: false };
const listeners = new Set<() => void>();

const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  if (next.aliases) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next.aliases));
    } catch (err) {
      console.warn("Saving video aliases failed", err);
    }
  }
  for (const listener of listeners) listener();
};

export const saveAlias = (alias: VideoAlias) => set({ aliases: mergeAlias(state.aliases, alias) });
export const removeAlias = (uid: string) =>
  set({ aliases: state.aliases.filter((a) => a.uid !== uid) });
export const openVideo = (playing: OpenVideo) => set({ playing });
export const closeVideo = () => set({ playing: undefined });
export const openVideoList = () => set({ listOpen: true });
export const closeVideoList = () => set({ listOpen: false });

export const useVideoState = (): State =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => state,
  );

/**
 * A received alias joins the list in this browser, as ATAK's Video tool keeps it.
 * Only as it arrives: replayed history would bring back an alias the user removed.
 */
addTakReceiver({
  live: (event) => {
    const alias = parseAliasEvent(event);
    if (alias) set({ aliases: receiveAlias(state.aliases, alias) });
    return !!alias;
  },
});
