import { describe, expect, test } from "vitest";
import type { Unit } from "../../../tak/corridors/units.ts";
import { atOrUnder, type DeskSetup, NO_SETUP, pathOf, quotasOn, setupOf, unitOf } from "./setup.ts";

const PATHS: Record<string, string> = { "1j-2": "2R/1J", "1k": "1K" };
/** The chain behind `isAtOrUnder`: the company 1k, its platoon 1j, the platoon's squad 1j-2. */
const PARENTS: Record<string, string> = { "1j-2": "1j", "1j": "1k" };
const chain = (unit: string, above: string): boolean => {
  for (let at: string | undefined = unit; at !== undefined; at = PARENTS[at]) {
    if (at === above) return true;
  }
  return false;
};

const setup = (kind: DeskSetup["kind"], quotas = true): DeskSetup => ({
  kind,
  path: (id) => PATHS[id],
  isAtOrUnder: chain,
  quotas,
});

describe("NO_SETUP", () => {
  test("is never ready, so the board knows no unit", () => {
    expect(NO_SETUP.kind).not.toBe("ready");
    expect(NO_SETUP.path("1j-2")).toBeUndefined();
  });

  test("knows no chain: a unit is only itself", () => {
    expect(NO_SETUP.isAtOrUnder("1j-2", "1j-2")).toBe(true);
    expect(NO_SETUP.isAtOrUnder("1j-2", "1j")).toBe(false);
    expect(atOrUnder(NO_SETUP, "1j-2", "1j")).toBe(false);
  });

  test("leaves quotas and corridors on", () => {
    expect(NO_SETUP.quotas).toBe(true);
    expect(quotasOn(NO_SETUP)).toBe(true);
  });
});

describe("pathOf and unitOf", () => {
  test("a ready setup gives the unit's path", () => {
    expect(pathOf(setup("ready"), "1j-2")).toBe("2R/1J");
    expect(unitOf(setup("ready"), "1j-2")).toBe("2R/1J");
  });

  test("a ready setup that does not know the unit gives Unit not known, and no path", () => {
    expect(pathOf(setup("ready"), "9z")).toBeUndefined();
    expect(unitOf(setup("ready"), "9z")).toBe("Unit not known");
  });

  test.each(["loading", "failed"] as const)(
    "a setup that is %s knows no unit, whatever its path says",
    (kind) => {
      expect(pathOf(setup(kind), "1j-2")).toBeUndefined();
      expect(unitOf(setup(kind), "1j-2")).toBe("Unit not known");
    },
  );

  test("NO_SETUP reads every unit as Unit not known", () => {
    expect(unitOf(NO_SETUP, "1k")).toBe("Unit not known");
  });
});

describe("atOrUnder (Units.isAtOrUnder)", () => {
  test("a ready setup says a unit is at or under the units above it", () => {
    const ready = setup("ready");
    expect(atOrUnder(ready, "1j-2", "1j-2")).toBe(true);
    expect(atOrUnder(ready, "1j-2", "1j")).toBe(true);
    expect(atOrUnder(ready, "1j-2", "1k")).toBe(true);
  });

  test("and not the other way round, nor a unit beside it or one it does not know", () => {
    const ready = setup("ready");
    expect(atOrUnder(ready, "1j", "1j-2")).toBe(false);
    expect(atOrUnder(ready, "1k", "1j")).toBe(false);
    expect(atOrUnder(ready, "9z", "1k")).toBe(false);
    expect(atOrUnder(ready, "9z", "9z")).toBe(true);
  });

  test.each(["loading", "failed"] as const)(
    "a setup that is %s knows no chain, whatever it says: a unit is only itself",
    (kind) => {
      expect(atOrUnder(setup(kind), "1j-2", "1j")).toBe(false);
      expect(atOrUnder(setup(kind), "1j-2", "1j-2")).toBe(true);
    },
  );
});

describe("quotasOn", () => {
  test("a ready setup says whether quotas and corridors are on", () => {
    expect(quotasOn(setup("ready", true))).toBe(true);
    expect(quotasOn(setup("ready", false))).toBe(false);
  });

  test.each(["loading", "failed"] as const)(
    "a setup that is %s has them on, whatever its flag says",
    (kind) => {
      expect(quotasOn(setup(kind, false))).toBe(true);
    },
  );
});

describe("setupOf, the setup a unit list makes", () => {
  // The list as the reader gives it: parents before their children, each unit's path from the root.
  const UNITS: Unit[] = [
    { id: "k", path: "1K" },
    { id: "k-j1", path: "1K / 1J", parent: "k" },
    { id: "k-j1-r1", path: "1K / 1J / 1R", parent: "k-j1" },
    { id: "k-j2", path: "1K / 2J", parent: "k" },
  ];

  test("with no list it is NO_SETUP: not ready, so every unit reads Unit not known", () => {
    expect(setupOf(undefined)).toBe(NO_SETUP);
    expect(unitOf(setupOf(undefined), "k-j1")).toBe("Unit not known");
  });

  test("with a list it is ready, and a unit the list holds is written as its path", () => {
    const setup = setupOf(UNITS);
    expect(setup.kind).toBe("ready");
    expect(pathOf(setup, "k-j1-r1")).toBe("1K / 1J / 1R");
    expect(unitOf(setup, "k")).toBe("1K");
  });

  test("a unit the list does not hold reads Unit not known, and has no path", () => {
    const setup = setupOf(UNITS);
    expect(pathOf(setup, "zz")).toBeUndefined();
    expect(unitOf(setup, "zz")).toBe("Unit not known");
    expect(unitOf(setup, "K-J1")).toBe("Unit not known");
  });

  test("an empty list is a list: it is ready and holds no unit", () => {
    const setup = setupOf([]);
    expect(setup.kind).toBe("ready");
    expect(unitOf(setup, "k")).toBe("Unit not known");
  });

  test("keeps the chain as it was without a list: a unit is only itself, whatever the list's parents say", () => {
    const setup = setupOf(UNITS);
    expect(atOrUnder(setup, "k-j1-r1", "k-j1-r1")).toBe(true);
    expect(atOrUnder(setup, "k-j1-r1", "k-j1")).toBe(false);
    expect(atOrUnder(setup, "k-j1-r1", "k")).toBe(false);
    expect(atOrUnder(setup, "zz", "zz")).toBe(true);
    expect(setup.isAtOrUnder("k-j1", "k")).toBe(false);
    expect(setup.isAtOrUnder("k-j1", "k-j1")).toBe(true);
  });

  test("leaves quotas and corridors on: the list says nothing of them", () => {
    expect(setupOf(UNITS).quotas).toBe(true);
    expect(quotasOn(setupOf(UNITS))).toBe(true);
  });
});
