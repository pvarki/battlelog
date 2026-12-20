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

/** "Ops/Medical/Triage" → folder "Ops / Medical", leaf "Triage". */
export const splitPath = (name: string) => {
  const segments = name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  return { leaf: segments.pop() ?? name, folder: segments.join(" / ") };
};

/** Every leaf id under a node, recursing into subfolders. */
export const collectItemIds = (node: TreeNode): string[] =>
  node.kind === "item" ? [node.id] : node.children.flatMap(collectItemIds);

/** Folders come from the name itself: "Ops/Medical/Triage" is Triage in Ops › Medical. */
export const buildTree = (
  items: { id: string; name: string }[],
  order: string[] = [],
  emptyFolders: string[] = [],
): TreeNode[] => {
  const root: TreeNode[] = [];
  // The children of the folder these segments lead to, made on the way.
  const levelOf = (segments: string[]) => {
    let level = root;
    let path = "";
    for (const segment of segments) {
      path = path ? `${path}/${segment}` : segment;
      let folder = level.find((n): n is FolderNode => n.kind === "folder" && n.name === segment);
      if (!folder) {
        folder = { kind: "folder", name: segment, path, children: [] };
        level.push(folder);
      }
      level = folder.children;
    }
    return level;
  };
  for (const item of items) {
    const segments = item.name
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    const leaf = segments.pop() ?? item.name;
    levelOf(segments).push({ kind: "item", name: leaf, id: item.id });
  }
  for (const path of emptyFolders) levelOf(path.split("/").filter(Boolean));
  return sortTree(root, new Map(order.map((key, i) => [key, i])));
};

const segmentsOf = (name: string) =>
  name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);

/** "Ops/Medical/Triage" → "Ops/Medical": the folder as a path, "" at the top. */
export const folderOf = (name: string): string => segmentsOf(name).slice(0, -1).join("/");

/** The name stored for `leaf` in `folder`; blank folder means the top level. */
export const joinPath = (folder: string, leaf: string): string => {
  const path = [...segmentsOf(folder), leaf.trim()].filter(Boolean);
  return path.join("/");
};

/** Every folder the names make, parents included: ["Ops", "Ops/Medical"]. */
export const folderPaths = (names: string[]): string[] => {
  const paths = new Set<string>();
  for (const name of names) {
    const segments = segmentsOf(name).slice(0, -1);
    for (let i = 1; i <= segments.length; i++) paths.add(segments.slice(0, i).join("/"));
  }
  return [...paths].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
};
