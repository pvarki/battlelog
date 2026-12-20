import { useSyncExternalStore } from "react";

// State the views panel shares with controls outside it.
const flag = () => {
  let on = false;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const get = () => on;
  return {
    get,
    set: (next: boolean) => {
      if (next === on) return;
      on = next;
      for (const listener of listeners) listener();
    },
    subscribe,
  };
};

// One edit mode for the view's widgets and the panel beside it. It outlives the
// page, so opening another view from the panel carries on editing.
const edit = flag();
export const setEditMode = edit.set;
export const toggleEditMode = () => edit.set(!edit.get());
export const useEditMode = () => useSyncExternalStore(edit.subscribe, edit.get);

// Someone tried to use a widget while editing: the Done button says how to get there.
const hint = flag();
let hintTimer: ReturnType<typeof setTimeout> | undefined;
export const pointToDone = () => {
  hint.set(true);
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.set(false), 3000);
};
export const useDoneHint = () => useSyncExternalStore(hint.subscribe, hint.get);
