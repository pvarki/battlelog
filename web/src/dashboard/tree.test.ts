import { describe, expect, it } from "vitest";
import { buildTree, folderOf, folderPaths, itemCount, joinPath, nodesAt } from "./tree.ts";

describe("buildTree", () => {
  it("nests by path, folders first, natural order", () => {
    const tree = buildTree([
      { id: "1", name: "Ops/Medical/Triage" },
      { id: "2", name: "Overview" },
      { id: "3", name: "Ops/Shift 10" },
      { id: "4", name: "Ops/Shift 2" },
      { id: "5", name: " Ops / Medical / Evac " },
    ]);
    expect(tree).toEqual([
      {
        kind: "folder",
        name: "Ops",
        path: "Ops",
        children: [
          {
            kind: "folder",
            name: "Medical",
            path: "Ops/Medical",
            children: [
              { kind: "item", name: "Evac", id: "5" },
              { kind: "item", name: "Triage", id: "1" },
            ],
          },
          { kind: "item", name: "Shift 2", id: "4" },
          { kind: "item", name: "Shift 10", id: "3" },
        ],
      },
      { kind: "item", name: "Overview", id: "2" },
    ]);
  });

  it("keeps a name made only of slashes as a top-level item", () => {
    expect(buildTree([{ id: "1", name: "//" }])).toEqual([{ kind: "item", name: "//", id: "1" }]);
  });
});

describe("folder paths", () => {
  const names = ["Drone/1 - Tilaa", "Drone/Pair/3 - Toteuta", "Rekisterit/Kalusto", "Sää"];

  it("lists every folder, parents included", () => {
    expect(folderPaths(names)).toEqual(["Drone", "Drone/Pair", "Rekisterit"]);
  });

  it("splits and joins a name around its folder", () => {
    expect(folderOf(" Drone / Pair / 3 ")).toBe("Drone/Pair");
    expect(folderOf("Sää")).toBe("");
    expect(joinPath(" Drone / Pair ", " 3 ")).toBe("Drone/Pair/3");
    expect(joinPath("  ", "Sää")).toBe("Sää");
  });

  it("finds a folder's own nodes and counts what is under it", () => {
    const tree = buildTree(names.map((name, i) => ({ id: String(i), name })));
    expect(nodesAt(tree, "Drone").map((n) => n.name)).toEqual(["Pair", "1 - Tilaa"]);
    expect(nodesAt(tree, "Nowhere")).toEqual([]);
    const drone = tree[0];
    expect(drone && itemCount(drone)).toBe(2);
  });
});
