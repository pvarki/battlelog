import { afterEach, beforeEach, vi } from "vitest";
import { toChange } from "../cot.ts";
import type { CotEvent } from "../protocol/cot-event.ts";
import { takStore } from "../session.ts";

/** Shared by the tests of everything that re-issues events. */
export const corridorUid = (n = 0) => `uavops.cor.${n.toString(16).padStart(32, "0")}`;

export const nowS = () => Math.floor(Date.now() / 1000);

/**
 * Stops the clock for every test in the file: these tests compare whole seconds read at different
 * moments, which a second ticking over in between would make differ. Timers keep running.
 */
export const stopClock = () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-12-17T12:05:00.900Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
};

/** A valid u-d-f corridor detail, named K1, whose mod is `mod`, valid from 100 s ago for an hour. */
export const corridorDetail = (mod = nowS() - 50, t1 = nowS() + 3600) =>
  `<contact callsign="K1"/><link point="60,22"/><link point="60,23"/><link point="61,23"/><link point="60,22"/><__uavops v="2" k="cor" on="k-j1" t0="${nowS() - 100}" t1="${t1}" by="HQ-1" mod="${mod}" typ="road"/>`;

export const corridorAttr = (event: CotEvent, name: string) =>
  new DOMParser()
    .parseFromString(`<d>${event.detail}</d>`, "application/xml")
    .getElementsByTagName("__uavops")[0]
    ?.getAttribute(name);

/** Puts the corridor into the store as TAK's latest copy of it, as if a phone had sent it. */
export const hold = (event: CotEvent) => {
  const change = toChange(event);
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  takStore.apply(change);
};
