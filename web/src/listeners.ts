/**
 * Change listeners for state kept outside React: `notify` after a change;
 * components subscribe with `useSyncExternalStore(changes.subscribe, get)`.
 * Framework-free, so stores that must stay so (the TAK picture) can use it.
 */
export const createListeners = () => {
  const listeners = new Set<() => void>();
  return {
    notify: () => {
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
