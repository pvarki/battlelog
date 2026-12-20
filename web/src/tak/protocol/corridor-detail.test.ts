// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { withCardOf } from "./corridor-detail.ts";
import type { CotEvent } from "./cot-event.ts";

const event = (detail: string): CotEvent => ({
  uid: "uavops.cor.0123456789abcdef0123456789abcdef",
  type: "u-d-f",
  how: "h-g-i-g-o",
  time: 1_000,
  start: 1_000,
  stale: 2_000,
  lat: 60,
  lon: 22,
  hae: 0,
  ce: 0,
  le: 0,
  detail,
});
const HELD = event('<contact callsign="K1"/><__uavops v="2" k="cor" mod="1000"/>');

test("the held area data takes the place of the event's own, the rest of its detail as it came", () => {
  const incoming = event(
    '<link point="60,22"/><__uavops v="2" k="cor" mod="900"/><plugin_extension x="1"><nested a="b"/></plugin_extension>',
  );
  expect(withCardOf(incoming, HELD)).toEqual({
    ...incoming,
    detail:
      '<link point="60,22"/><__uavops v="2" k="cor" mod="1000"/><plugin_extension x="1"><nested a="b"/></plugin_extension>',
  });
});

test("an event with no area data of its own is given the held", () => {
  expect(withCardOf(event('<link point="60,22"/>'), HELD)?.detail).toBe(
    '<link point="60,22"/><__uavops v="2" k="cor" mod="1000"/>',
  );
});

test("nothing is made of a held copy without area data, or of a detail that can't be read", () => {
  expect(withCardOf(event('<link point="60,22"/>'), event('<contact callsign="K1"/>'))).toBe(
    undefined,
  );
  expect(withCardOf(event("<link"), HELD)).toBe(undefined);
  expect(withCardOf(event('<link point="60,22"/>'), event("<__uavops"))).toBe(undefined);
});
