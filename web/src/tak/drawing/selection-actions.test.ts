// @vitest-environment happy-dom
import { unzipSync } from "fflate";
import { expect, test } from "vitest";
import { type CotEvent, type TakItem, toChange } from "../cot.ts";
import { parseCotXml } from "../protocol/cot-xml.ts";
import { onTak, selectionPackage } from "./selection-actions.ts";

const itemOf = (uid: string, time: number): TakItem => {
  const event: CotEvent = {
    uid,
    type: "a-h-G",
    how: "h-g-i-g-o",
    time,
    start: time,
    stale: time + 60_000,
    lat: 60.4,
    lon: 22.2,
    hae: 0,
    ce: 0,
    le: 0,
    detail: `<contact callsign="${uid}"/>`,
  };
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

test("the selection exports as one data package of current items, one CoT file each", async () => {
  const blob = selectionPackage([itemOf("a", 1_000), itemOf("b", 2_000)], "Lasso", 10_000);
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  expect(Object.keys(files).sort()).toEqual([
    "0-a/0-a.cot",
    "1-b/1-b.cot",
    "MANIFEST/manifest.xml",
  ]);
  const [b] = parseCotXml(new TextDecoder().decode(files["1-b/1-b.cot"]));
  expect(b).toMatchObject({ uid: "b", time: 10_000, start: 10_000, stale: 70_000 });
  const manifest = new TextDecoder().decode(files["MANIFEST/manifest.xml"]);
  expect(manifest).toContain('<Parameter name="name" value="Lasso"/>');
});

test("plan drafts aren't sent or added to feeds", () => {
  const draft: TakItem = { ...itemOf("draft", 1_000), draft: true };
  expect(onTak([itemOf("live", 1_000), draft]).map((i) => i.uid)).toEqual(["live"]);
});
