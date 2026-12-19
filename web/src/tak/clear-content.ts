/**
 * ATAK's Clear Content: every bit of TAK data this browser keeps, gone at once.
 *
 * The wipe runs while the page boots, before anything opens the stores, so no
 * tab can write its in-memory picture or plans back afterwards. Asking for it
 * reloads every open BattleLog tab with a wipe pending. Events on the
 * BattleLog server, Matrix sign-in and the app itself (its service worker
 * and precache) stay.
 */

/** Every TAK setting and map-page state in localStorage. */
export const TAK_KEY_PREFIX = "battlelog.tak.";
/** IndexedDB databases; listed as well as matched, as Firefox before 126 can't list them. */
export const TAK_DATABASE_PREFIX = "battlelog-tak-";
export const TAK_DATABASES = [
  "battlelog-tak-picture",
  "battlelog-tak-plans",
  "battlelog-tak-owned-plans",
  "battlelog-tak-iconsets",
];
/** Origin-private file system directories: imported offline maps. */
export const TAK_DIRECTORIES = ["offline-maps"];
/** Cache Storage: map tiles kept by the service worker, and downloaded areas. */
export const TAK_CACHES = ["map-tiles", "offline-areas"];

const PENDING_KEY = "battlelog.tak.clearPending";
const channel =
  typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("battlelog-tak-clear");

const reloadToClear = () => {
  sessionStorage.setItem(PENDING_KEY, "1");
  location.reload();
};
channel?.addEventListener("message", reloadToClear);

/** Reloads this and every other open BattleLog tab, each wiping TAK data as it boots. */
export const clearAllTakData = () => {
  channel?.postMessage("clear");
  reloadToClear();
};

const deleteDatabase = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error(`Couldn't delete ${name}`));
    // An old tab still holds it open: the delete is queued ahead of any new open and finishes when that tab goes.
    request.onblocked = () => resolve();
  });

const removeDirectory = async (root: FileSystemDirectoryHandle, name: string) => {
  try {
    await root.removeEntry(name, { recursive: true });
  } catch (err) {
    if (!(err instanceof DOMException && err.name === "NotFoundError")) throw err;
  }
};

const databaseNames = async () => {
  const listed = (await indexedDB.databases?.().catch(() => undefined)) ?? [];
  const names = listed.flatMap(({ name }) => (name?.startsWith(TAK_DATABASE_PREFIX) ? [name] : []));
  return [...new Set([...TAK_DATABASES, ...names])];
};

/** Deletes every TAK store; resolves to what couldn't be deleted. */
export const clearTakData = async (): Promise<string[]> => {
  for (const key of Object.keys(localStorage))
    if (key.startsWith(TAK_KEY_PREFIX)) localStorage.removeItem(key);
  const root = await navigator.storage?.getDirectory?.().catch(() => undefined);
  const deletions = new Map<string, () => Promise<unknown>>();
  if (globalThis.indexedDB)
    for (const name of await databaseNames()) deletions.set(name, () => deleteDatabase(name));
  if (root)
    for (const name of TAK_DIRECTORIES) deletions.set(name, () => removeDirectory(root, name));
  if (globalThis.caches)
    for (const name of TAK_CACHES) deletions.set(name, () => caches.delete(name));
  const names = [...deletions.keys()];
  const results = await Promise.allSettled([...deletions.values()].map((run) => run()));
  return names.filter((_, i) => results[i]?.status === "rejected");
};

/** Runs the wipe a reload asked for; resolves to what couldn't be deleted, or undefined when none was asked for. */
export const clearPendingTakData = async (): Promise<string[] | undefined> => {
  if (!sessionStorage.getItem(PENDING_KEY)) return undefined;
  sessionStorage.removeItem(PENDING_KEY);
  return clearTakData();
};
