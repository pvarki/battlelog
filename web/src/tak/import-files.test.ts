import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { importJobs, kindOfName, zipKind } from "./import-files.ts";

const zipFile = (name: string, paths: string[]) =>
  new File([zipSync(Object.fromEntries(paths.map((p) => [p, strToU8("x")]))).slice()], name);

test("files go where ATAK's Import Manager sends them, by extension", () => {
  expect(kindOfName("reitti.GPX")).toEqual({ kind: "plan" });
  expect(kindOfName("alue.kmz")).toEqual({ kind: "plan" });
  expect(kindOfName("kartta.pmtiles")).toEqual({ kind: "map" });
  expect(kindOfName("mml.xml")).toEqual({ kind: "map" });
  expect(kindOfName("x.json")).toEqual({ kind: "json" });
  expect(kindOfName("p.zip")).toBe("zip");
  expect(kindOfName("kartta.sid")).toEqual({
    kind: "unsupported",
    why: "MrSID imagery isn't supported",
  });
  expect(kindOfName("notes.docx")).toEqual({
    kind: "unsupported",
    why: "BattleLog can't read .docx files",
  });
});

test("a zip is sorted by what it holds", () => {
  expect(zipKind(["MANIFEST/manifest.xml", "a/a.cot"])).toEqual({ kind: "package" });
  expect(zipKind(["tiet.shp", "tiet.dbf"])).toEqual({ kind: "plan" });
  expect(zipKind(["iconset.xml", "icons/a.png"])).toEqual({ kind: "iconset" });
  expect(zipKind(["a.cot"])).toEqual({ kind: "plan" });
  expect(zipKind(["readme.txt"])).toMatchObject({ kind: "unsupported" });
});

test("a shapefile's parts join its .shp; parts alone and broken zips are named", async () => {
  const jobs = await importJobs([
    new File(["x"], "tiet.dbf"),
    new File(["x"], "tiet.shp"),
    new File(["x"], "tiet.prj"),
    new File(["x"], "muut.dbf"),
    zipFile("Kotka.zip", ["MANIFEST/manifest.xml"]),
    new File(["not a zip"], "rikki.zip"),
  ]);
  expect(jobs.map(({ name, files, target }) => [name, files.map((f) => f.name), target])).toEqual([
    ["tiet.shp", ["tiet.dbf", "tiet.shp", "tiet.prj"], { kind: "plan" }],
    [
      "muut.dbf",
      ["muut.dbf"],
      { kind: "unsupported", why: "Part of a shapefile: pick it with its .shp" },
    ],
    ["Kotka.zip", ["Kotka.zip"], { kind: "package" }],
    ["rikki.zip", ["rikki.zip"], { kind: "unsupported", why: "Not a readable zip" }],
  ]);
});
