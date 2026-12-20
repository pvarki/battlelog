import { describe, expect, it } from "vitest";
import {
  buildTree,
  collectItemIds,
  folderOf,
  folderPaths,
  groupFromLabel,
  joinPath,
  nameProblem,
  splitPath,
} from "./tree.ts";

describe("buildTree", () => {
  it("groups one level deep, folders first, natural order", () => {
    const tree = buildTree([
      { id: "1", name: "Ops/Medical/Triage" },
      { id: "2", name: "Overview" },
      { id: "3", name: "Ops/Shift 10" },
      { id: "4", name: " Ops / Shift 2" },
    ]);
    expect(tree).toEqual([
      {
        kind: "folder",
        name: "Ops",
        path: "Ops",
        children: [
          { kind: "item", name: "Shift 2", id: "4" },
          { kind: "item", name: "Shift 10", id: "3" },
        ],
      },
      {
        kind: "folder",
        name: "Ops › Medical",
        path: "Ops/Medical",
        children: [{ kind: "item", name: "Triage", id: "1" }],
      },
      { kind: "item", name: "Overview", id: "2" },
    ]);
  });

  it("keeps a name made only of slashes as a top-level item", () => {
    expect(buildTree([{ id: "1", name: "//" }])).toEqual([{ kind: "item", name: "//", id: "1" }]);
  });
});

describe("collectItemIds", () => {
  it("returns every id in a group", () => {
    const [ops] = buildTree([
      { id: "1", name: "Ops/Triage" },
      { id: "2", name: "Ops/Shift 2" },
      { id: "9", name: "Overview" },
    ]);
    expect(collectItemIds(ops!).sort()).toEqual(["1", "2"]);
  });

  it("returns the id itself for a leaf", () => {
    expect(collectItemIds({ kind: "item", name: "x", id: "7" })).toEqual(["7"]);
  });
});

describe("folder paths", () => {
  const names = ["Drone/1 - Tilaa", "Drone/Pair/3 - Toteuta", "Rekisterit/Kalusto", "Sää"];

  it("lists every group a name is in", () => {
    expect(folderPaths(names)).toEqual(["Drone", "Drone/Pair", "Rekisterit"]);
  });

  it("splits and joins a name around its group", () => {
    expect(folderOf(" Drone / 1 ")).toBe("Drone");
    expect(folderOf("Sää")).toBe("");
    expect(splitPath("Drone/Pair/3")).toEqual({ leaf: "3", folder: "Drone › Pair" });
    expect(joinPath(" Drone ", " 3 ")).toBe("Drone/3");
    expect(joinPath("  ", "Sää")).toBe("Sää");
  });
});

it("shows groups that hold no view yet", () => {
  const tree = buildTree([{ id: "1", name: "Ops/A" }], [], ["New"]);
  expect(tree).toMatchObject([
    { path: "New", children: [] },
    { path: "Ops", children: [{ id: "1" }] },
  ]);
});

it("refuses a slash, and a name that is too long with its group", () => {
  expect(nameProblem("Ops", "A/B")).toMatch("can't contain /");
  expect(nameProblem("", "a".repeat(100))).toBeNull();
  expect(nameProblem("", "a".repeat(101))).toMatch("Too long");
  expect(nameProblem("Ops", "a".repeat(96))).toBeNull();
  expect(nameProblem("Ops", "a".repeat(97))).toMatch("Too long");
});

it("reads a typed group label back to the group it shows", () => {
  expect(groupFromLabel("Ops › Medical", ["Ops/Medical"])).toBe("Ops/Medical");
  expect(groupFromLabel(" New ", ["Ops"])).toBe("New");
});
