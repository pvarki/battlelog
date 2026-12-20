import { expect, it } from "vitest";
import { buildTree, nodeKey } from "./tree.ts";
import { renameFolder, reorder, staysPut } from "./view-order.ts";

const views = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Bravo" },
  { id: "c", name: "Ops/Charlie" },
];
const keys = (order: string[]) => buildTree(views, order).map(nodeKey);

it("keeps folders first by name until reordered", () => {
  expect(keys([])).toEqual(["folder:Ops", "a", "b"]);
});

it("moves a view anywhere among its siblings, past folders too", () => {
  const order = reorder([], keys([]), "b", "folder:Ops");
  expect(keys(order)).toEqual(["b", "folder:Ops", "a"]);
  expect(keys(reorder(order, keys(order), "b", null))).toEqual(["folder:Ops", "a", "b"]);
});

it("knows a drop that changes nothing", () => {
  expect(staysPut(["a", "b", "c"], "b", "b")).toBe(true);
  expect(staysPut(["a", "b", "c"], "b", "c")).toBe(true);
  expect(staysPut(["a", "b", "c"], "c", null)).toBe(true);
  expect(staysPut(["a", "b", "c"], "b", "a")).toBe(false);
});

it("keeps the place of a renamed group, and leaves look-alike paths alone", () => {
  expect(renameFolder(["folder:Ops", "folder:Ops/Med", "folder:Opsx"], "Ops", "HQ")).toEqual([
    "folder:HQ",
    "folder:Ops/Med",
    "folder:Opsx",
  ]);
});
