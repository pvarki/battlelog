// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type CotEvent, toChange } from "../cot.ts";
import { tagEvents, withStickyTags } from "./tagging.ts";

const event = (remarks?: string): CotEvent => ({
  uid: "m-1",
  type: "a-h-G",
  how: "h-g-i-g-o",
  time: 1_000,
  start: 1_000,
  stale: 2_000,
  lat: 60.4,
  lon: 22.2,
  hae: 0,
  ce: 10,
  le: 10,
  detail: `<contact callsign="M1"/>${remarks === undefined ? "" : `<remarks>${remarks}</remarks>`}<x a="b"/>`,
});

const item = (remarks?: string) => {
  const change = toChange(event(remarks));
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};

test("sticky tags go into a new item's remarks and nothing else changes", () => {
  const tagged = withStickyTags(event("Bridge"), ["#silta", "#recon"]);
  expect(tagged.detail).toBe(
    '<contact callsign="M1"/><remarks>Bridge #silta #recon</remarks><x a="b"/>',
  );
  expect(tagged.time).toBe(1_000);
  expect(withStickyTags(event("x"), [])).toEqual(event("x"));
});

test("tagging re-sends only the items without the tag, with it in their remarks", () => {
  const [sent, ...rest] = tagEvents([item("Seen #Silta"), item(), item("Car")], "#silta", 5_000);
  expect(rest).toHaveLength(1);
  expect(sent?.detail).toContain("<remarks>#silta</remarks>");
  expect(sent?.time).toBe(5_000);
  expect(rest[0]?.detail).toContain("<remarks>Car #silta</remarks>");
});
