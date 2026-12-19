/**
 * Just enough IndexedDB for plans.ts in tests, kept across `vi.resetModules()`
 * so a re-import reads what an earlier "page" stored, as after a reload.
 */
type Row = Record<string, unknown> & { owner: string; id: string };

const later = (run: () => void) => setTimeout(run, 0);

const request = <T>(result: () => T) => {
  const req = {} as { result?: T; onsuccess?: () => void; onerror?: () => void };
  later(() => {
    req.result = result();
    req.onsuccess?.();
  });
  return req;
};

export const memoryIndexedDb = () => {
  const rows = new Map<string, Row>();
  const key = (owner: unknown, id: unknown) => JSON.stringify([owner, id]);
  const store = {
    put: (row: Row) => void rows.set(key(row.owner, row.id), row),
    delete: ([owner, id]: [string, string]) => void rows.delete(key(owner, id)),
    index: () => ({
      getAll: (owner: string) => request(() => [...rows.values()].filter((r) => r.owner === owner)),
    }),
    createIndex: () => undefined,
  };
  const db = {
    createObjectStore: () => store,
    transaction: () => {
      const tx = { objectStore: () => store, oncomplete: undefined as (() => void) | undefined };
      later(() => tx.oncomplete?.());
      return tx;
    },
  };
  const factory = {
    open: () => {
      const req = { result: db } as {
        result: typeof db;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
      };
      later(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
  return { factory, rows };
};
