// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { reissueCorridor } from "./corridor-stamp.ts";
import type { CotEvent } from "./protocol/cot-event.ts";

const NOW = 1_800_000_000_000;
let counter = 0;
const corridor = (
  attrs: { mod?: number; t0?: number; t1?: number } = {},
  event: Partial<CotEvent> = {},
): CotEvent => {
  counter++;
  const { mod = NOW / 1000, t0 = mod, t1 = t0 + 3600 } = attrs;
  return {
    uid: `uavops.cor.${counter.toString(16).padStart(32, "0")}`,
    type: "u-d-f",
    how: "h-g-i-g-o",
    time: NOW,
    start: NOW,
    stale: NOW + 1000,
    lat: 60,
    lon: 22,
    hae: 9999999,
    ce: 9999999,
    le: 9999999,
    detail: `<contact callsign="K"/><__uavops v="2" k="cor" on="k-j1" t0="${t0}" t1="${t1}" by="HQ-1" mod="${mod}" typ="road" extra="1"/><plugin x="1"/>`,
    ...event,
  };
};

const attr = (event: CotEvent, name: string) =>
  new DOMParser()
    .parseFromString(`<d>${event.detail}</d>`, "application/xml")
    .getElementsByTagName("__uavops")[0]
    ?.getAttribute(name);
const modOf = (event: CotEvent) => Number(attr(event, "mod"));

test("a writer with a slow clock still outdates the held copy", () =>
  expect(modOf(reissueCorridor(corridor({ mod: 5000 }), 4000_000))).toBe(5001));

test("a held copy newer than the event's own is outdated too", () =>
  expect(modOf(reissueCorridor(corridor({ mod: 5000 }), 4000_000, 9000))).toBe(9001));

test("an ordinary clock gives the current second", () =>
  expect(modOf(reissueCorridor(corridor({ mod: 5000 }), NOW))).toBe(NOW / 1000));

test("two writes in one second get different mods", () => {
  const event = corridor();
  const first = reissueCorridor(event, NOW);
  const second = reissueCorridor(event, NOW);
  expect(modOf(second)).toBe(modOf(first) + 1);
});

test("a six-day corridor doesn't go stale after a day", () => {
  const t1 = NOW / 1000 + 6 * 86_400;
  expect(reissueCorridor(corridor({ t1 }), NOW).stale).toBe(t1 * 1000);
});

test("a short corridor lasts a day", () =>
  expect(reissueCorridor(corridor(), NOW).stale).toBe(NOW + 86_400_000));

test("everything else is kept", () => {
  const event = corridor();
  const out = reissueCorridor(event, NOW + 5000);
  expect(out.detail).toContain('<contact callsign="K"/>');
  expect(out.detail).toContain('<plugin x="1"/>');
  for (const name of ["v", "k", "on", "t0", "t1", "by", "typ", "extra"]) {
    expect(attr(out, name)).toBe(attr(event, name));
  }
  expect(out).toMatchObject({ uid: event.uid, time: event.time, start: event.start });
});

test("an ordinary drawing comes back as the same object", () => {
  const drawing = corridor({}, { uid: "plain-1" });
  expect(reissueCorridor(drawing, NOW)).toBe(drawing);
});

test("a corridor uid whose element is invalid comes back as the same object", () => {
  const broken = corridor({}, { detail: '<__uavops v="1" k="cor" on="k"/>' });
  expect(reissueCorridor(broken, NOW)).toBe(broken);
});
