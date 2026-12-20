// The order this device keeps its views and folders in. A flat list of keys:
// siblings compare by their place in it, and anything not listed sorts after.

/** A view is keyed by its id, which survives renames; a folder by its path. */
export const folderKey = (path: string) => `folder:${path}`;

/** Whether dropping `key` before `before` (null: at the end) would leave it where it is. */
export const staysPut = (siblings: string[], key: string, before: string | null) => {
  const index = siblings.indexOf(key);
  return index >= 0 && (before === key || before === (siblings[index + 1] ?? null));
};

/** The order with `key` put before `before` (null: at the end) among these siblings. */
export const reorder = (
  order: string[],
  siblings: string[],
  key: string,
  before: string | null,
) => {
  if (before === key) return order;
  const level = siblings.filter((k) => k !== key);
  const index = before === null ? -1 : level.indexOf(before);
  level.splice(index < 0 ? level.length : index, 0, key);
  return [...order.filter((k) => !level.includes(k)), ...level];
};

/** A folder that moved keeps its place, and its subfolders keep theirs. */
export const renameFolder = (order: string[], from: string, to: string) =>
  order.map((key) =>
    key === folderKey(from) || key.startsWith(`${folderKey(from)}/`)
      ? folderKey(to) + key.slice(folderKey(from).length)
      : key,
  );
