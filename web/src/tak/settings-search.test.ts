import { expect, test } from "vitest";
import { searchSettings } from "./settings-search.ts";

const entries = [
  { label: "Coordinate format", where: "General", value: "MGRS", keywords: ["units"] },
  { label: "North reference", where: "General", value: "Magnetic" },
  { label: "Icon sets", where: "ATAK icons for markers", value: "None" },
];

test("every word must match, in label, place, value or keywords, ignoring case and accents", () => {
  const labels = (q: string) => searchSettings(entries, q).map((e) => e.label);
  expect(labels("")).toHaveLength(3);
  expect(labels("mgrs")).toEqual(["Coordinate format"]);
  expect(labels("general magnetic")).toEqual(["North reference"]);
  expect(labels("units")).toEqual(["Coordinate format"]);
  expect(labels("ÍCON atak")).toEqual(["Icon sets"]);
  expect(labels("north mgrs")).toEqual([]);
});
