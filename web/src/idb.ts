/** An IndexedDB request as a promise. */
export const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/**
 * Opens the database `name` once per page and returns it from then on;
 * undefined where this browser keeps none (some private windows), so callers
 * carry on without saving. Another tab upgrading the schema closes it here,
 * and the next call opens it again.
 */
export const databaseOpener = (
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void,
): (() => Promise<IDBDatabase | undefined>) => {
  let opening: Promise<IDBDatabase | undefined> | undefined;
  return () => {
    opening ??= new Promise((resolve) => {
      try {
        const open = indexedDB.open(name, version);
        open.onupgradeneeded = () => upgrade(open.result);
        open.onsuccess = () => {
          open.result.onversionchange = () => {
            open.result.close();
            opening = undefined;
          };
          resolve(open.result);
        };
        open.onerror = () => resolve(undefined);
        open.onblocked = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
    return opening;
  };
};
