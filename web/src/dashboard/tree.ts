import { folderKey } from "./view-order.ts";

export type FolderNode = { kind: "folder"; name: string; path: string; children: TreeNode[] };
export type ItemNode = { kind: "item"; name: string; id: string };
export type TreeNode = FolderNode | ItemNode;

const byKindThenName = (a: TreeNode, b: TreeNode) =>
  a.kind !== b.kind
    ? a.kind === "folder"
      ? -1
      : 1
    : a.name.localeCompare(b.name, undefined, { numeric: true });

export const nodeKey = (node: TreeNode) =>
  node.kind === "folder" ? folderKey(node.path) : node.id;

/** By place in `rank` first; what isn't ranked follows, folders first then by name. */
const sortTree = (nodes: TreeNode[], rank: Map<string, number>): TreeNode[] => {
  const place = (n: TreeNode) => rank.get(nodeKey(n)) ?? rank.size;
  return nodes
    .map((n) => (n.kind === "folder" ? { ...n, children: sortTree(n.children, rank) } : n))
    .sort((a, b) => place(a) - place(b) || byKindThenName(a, b));
};

const segmentsOf = (name: string) =>
  name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);

/** How a group reads. Names from before groups were one level deep hold several parts. */
export const groupLabel = (group: string): string => segmentsOf(group).join(" › ");

/** "Ops/Triage" → leaf "Triage" in the group that reads "Ops". */
export const splitPath = (name: string) => {
  const segments = segmentsOf(name);
  return { leaf: segments.pop() ?? name, folder: segments.join(" › ") };
};

/** Every leaf id under a node, recursing into subfolders. */
export const collectItemIds = (node: TreeNode): string[] =>
  node.kind === "item" ? [node.id] : node.children.flatMap(collectItemIds);

/** The group a name is in, as stored: "Ops/Triage" → "Ops", "" for none. */
export const folderOf = (name: string): string => segmentsOf(name).slice(0, -1).join("/");

/** Groups come from the names themselves and are one level deep: none holds another. */
export const buildTree = (
  items: { id: string; name: string }[],
  order: string[] = [],
  emptyFolders: string[] = [],
): TreeNode[] => {
  const root: TreeNode[] = [];
  const folders = new Map<string, FolderNode>();
  const folderAt = (path: string) => {
    let folder = folders.get(path);
    if (!folder) {
      folder = { kind: "folder", name: groupLabel(path), path, children: [] };
      folders.set(path, folder);
      root.push(folder);
    }
    return folder;
  };
  for (const item of items) {
    const path = folderOf(item.name);
    const level = path ? folderAt(path).children : root;
    level.push({ kind: "item", name: splitPath(item.name).leaf, id: item.id });
  }
  for (const path of emptyFolders) folderAt(path);
  return sortTree(root, new Map(order.map((key, i) => [key, i])));
};

/** The name stored for `leaf` in `group`; a blank group means none. */
export const joinPath = (group: string, leaf: string): string => {
  const path = [...segmentsOf(group), leaf.trim()].filter(Boolean);
  return path.join("/");
};

/** Every group the names make. */
export const folderPaths = (names: string[]): string[] =>
  [...new Set(names.map(folderOf).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

/** The server's cap on a stored name, which holds the group too. */
const NAME_MAX = 100;

/** Why `leaf` can't be the name of a view in `group`, or null if it can. */
export const nameProblem = (group: string, leaf: string): string | null => {
  if (leaf.includes("/")) return "A name can't contain /.";
  if (joinPath(group, leaf).length <= NAME_MAX) return null;
  return group
    ? `Too long: the group and name can be ${NAME_MAX - 1} characters together.`
    : `Too long: a name can be ${NAME_MAX} characters.`;
};

/** The stored group a typed label means: an existing one that reads so, or a new one. */
export const groupFromLabel = (label: string, groups: string[]): string =>
  groups.find((g) => groupLabel(g) === label.trim()) ?? label.trim();
