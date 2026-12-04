import { useSyncExternalStore } from "react";
import { createListeners } from "../../listeners.ts";
import type { Position } from "../core/cot.ts";

/**
 * Where the pointer is on one map. A store, not React state, so a mouse move
 * re-renders only what shows the coordinate, not the whole workspace.
 */
export type Cursor = {
  get: () => Position | undefined;
  set: (position: Position | undefined) => void;
  subscribe: (listener: () => void) => () => void;
};

export const createCursor = (): Cursor => {
  let position: Position | undefined;
  const changes = createListeners();
  return {
    get: () => position,
    set: (next) => {
      position = next;
      changes.notify();
    },
    subscribe: changes.subscribe,
  };
};

export const useCursor = (cursor: Cursor): Position | undefined =>
  useSyncExternalStore(cursor.subscribe, cursor.get);
