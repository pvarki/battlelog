// @vitest-environment happy-dom
import { expect, test } from "vitest";
import fixture from "./casevac.fixture.xml?raw";
import { nineLines, patientCount } from "./casevac.ts";
import { toChange } from "./cot.ts";
import { describeType, labelOf } from "./items.ts";
import { groupOf } from "./overlays.ts";
import { parseCotXml } from "./protocol/cot-xml.ts";

/** Built from ATAK-CIV MedicalDetailHandler.toCotDetail; times shifted so it isn't from the future. */
const casevac = () => {
  const [event] = parseCotXml(fixture);
  if (!event) throw new Error("fixture did not parse");
  const change = toChange({ ...event, time: 1000, start: 1000, stale: 2000 });
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

test("an ATAK CASEVAC is a named map item in its own overlay group", () => {
  const item = casevac();
  expect(item.type).toBe("b-r-f-h-c");
  expect(labelOf(item)).toBe("MED.19.1000");
  expect(describeType(item)).toBe("CASEVAC · 2 patients");
  expect(groupOf(item)).toEqual(["markers", "casevac"]);
});

test("the nine lines read as ATAK's readout", () => {
  const { medevac, callsign } = casevac();
  if (!medevac) throw new Error("no _medevac_");
  expect(nineLines(medevac, "35VLG8547566890", callsign).map((l) => l.value)).toEqual([
    "35VLG8547566890",
    "KETTU 6 · 38.550",
    "1 × A Urgent\n1 × C Priority",
    "B Hoist\nOther: Vacuum mattress",
    "1 × Litter\n1 × Ambulatory",
    "E Enemy troops, approach with caution",
    "Other: VS-17 panel and IR strobe",
    "2 × C Non-US military",
    "Sloping terrain to the SW\nLoose sand/dirt",
  ]);
  expect(patientCount(medevac)).toBe(2);
});

test("ZMIST rows keep their order and letters", () => {
  const { medevac } = casevac();
  expect(medevac?.zmists).toEqual([
    {
      title: "ZMIST1",
      z: "KE-0421",
      m: "IED blast",
      i: "Left leg amputation",
      s: "Conscious, HR 130",
      t: "Tourniquet 09:52, morphine",
    },
    {
      title: "ZMIST2",
      z: "KE-0388",
      m: "Fragmentation",
      i: "Shrapnel right arm",
      s: "Alert, walking",
      t: "Pressure bandage",
    },
  ]);
});

test("an empty 9-line reads a dash on every line but the location, and no marking means None", () => {
  const lines = nineLines({ fields: {}, zmists: [] }, "–", undefined);
  expect(lines.map((l) => l.value)).toEqual(["–", "–", "–", "–", "–", "–", "D None", "–", "–"]);
});
