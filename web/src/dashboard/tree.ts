export type FolderNode = { kind: "folder"; name: string; path: string; children: TreeNode[] };
export type ItemNode = { kind: "item"; name: string; id: string };
export type TreeNode = FolderNode | ItemNode;

const byKindThenName = (a: TreeNode, b: TreeNode) =>
  a.kind !== b.kind
    ? a.kind === "folder"
      ? -1
      : 1
    : a.name.localeCompare(b.name, undefined, { numeric: true });

const sortTree = (nodes: TreeNode[]): TreeNode[] =>
  nodes
    .map((n) => (n.kind === "folder" ? { ...n, children: sortTree(n.children) } : n))
    .sort(byKindThenName);

/** "Ops/Medical/Triage" → folder "Ops / Medical", leaf "Triage". */
export const splitPath = (name: string) => {
  const segments = name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  return { leaf: segments.pop() ?? name, folder: segments.join(" / ") };
};

/** Folders come from the name itself: "Ops/Medical/Triage" is Triage in Ops › Medical. */
export const buildTree = (items: { id: string; name: string }[]): TreeNode[] => {
  const root: TreeNode[] = [];
  for (const item of items) {
    const segments = item.name
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    const leaf = segments.pop() ?? item.name;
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
    level.push({ kind: "item", name: leaf, id: item.id });
  }
  return sortTree(root);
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

/** The nodes directly inside `path` ("" is the top level); empty if there is no such folder. */
export const nodesAt = (tree: TreeNode[], path: string): TreeNode[] => {
  let level = tree;
  for (const segment of segmentsOf(path)) {
    const folder = level.find((n): n is FolderNode => n.kind === "folder" && n.name === segment);
    if (!folder) return [];
    level = folder.children;
  }
  return level;
};

/** How many items a folder holds, subfolders included. */
export const itemCount = (node: TreeNode): number =>
  node.kind === "item" ? 1 : node.children.reduce((n, c) => n + itemCount(c), 0);
