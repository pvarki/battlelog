// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+3 until 25 October 2026, so the
// epoch 1_792_490_400 (2026-10-20T10:00:00Z) reads 1300 here, and its local midnight is 13 hours earlier.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { LatLon } from "../wire/checks.ts";
import type { OdmainAnswer, OdmainMark, OdmainRequest } from "../wire/odmain.ts";
import type {
  MissionState,
  UavopsAssignment,
  UavopsDecline,
  UavopsMission,
  UavopsQuota,
} from "../wire/uavops.ts";
import { type Held, pickValues, type Read } from "./read.ts";
import {
  busyOn,
  type FireRequest,
  knownUnits,
  lapseMinutes,
  onTarget,
  pickIndex,
  requestsOf,
  resolveUnit,
  type Route,
  routeOf,
  routeUntaken,
  type Scene,
  usedToday,
  whoOf,
} from "./requests.ts";
import { type DeskSetup, NO_SETUP } from "./setup.ts";
import type { Board, Row } from "./types.ts";

const PROVIDER = "fi.opendefence.atak.uavops";
/** 2026-10-20T10:00:00Z, the `now` of the Kotlin tests: 1300 in Helsinki. */
const NOW_S = 1_792_490_400;
const NOW = NOW_S * 1000;
/** The local midnight of that day in Helsinki (UTC+3). */
const TODAY = NOW_S - 13 * 3600;
const HERE: LatLon = { lat: 60.1699, lon: 24.9384 };

// The units these tests name, with the value `readFeeds` gives each in a pick: the code under test makes them
// (`pickValues`), the tests write no hash.
const UNITS = [
  "1j-2",
  "k",
  "k-j1",
  "k-j2",
  "k-j1-r1",
  "k-j1-r2",
  "k-j1-r3",
  "k-j2-r1",
  "x-9",
  "a-1",
  "somewhere-else",
  "only-mission",
  "only-corridor",
  "only-request",
  ...Array.from({ length: 3000 }, (_, i) => `unit-${i}`),
  ...Array.from({ length: 500 }, (_, i) => `nobody-${i}`),
];
const PICKS = await pickValues(UNITS);
/** A unit's value in a pick, as `PICKS` has it. */
const unitValue = (unit: string): string => {
  const value = PICKS.get(unit);
  if (value === undefined) throw new Error(`no pick value for ${unit}`);
  return value;
};

// Fixtures. Reader-type objects, as the readers give them.

const held = <T>(item: T, time = NOW): Held<T> => ({ item, time, type: "b-m-p-s-m" });

const ask = (id: string, over: Partial<OdmainRequest> = {}): Held<OdmainRequest> =>
  held({
    k: "req",
    uid: `odmain-req-${id}`,
    name: "Drones: Bunker",
    point: HERE,
    author: { callsign: "KILO-4", deviceUid: "ANDROID-0a1b2c3d4e5f" },
    id,
    topic: "fires",
    target: `mark-${id}`,
    area: false,
    provider: PROVIDER,
    choices: ["strike", "normal"],
    askedAt: NOW_S - 600,
    ...over,
  });

const mark = (uid: string, over: Partial<OdmainMark> = {}): Held<OdmainMark> =>
  held({ k: "obs", uid, name: "Bunker", point: HERE, placedAt: NOW_S - 600, ...over });

const answer = (id: string, state: OdmainAnswer["state"], line: string, time = NOW) =>
  held<OdmainAnswer>(
    { k: "ans", uid: `odmain-ans-${id}-0a1b2c3d`, id, state, line, label: "Drones" },
    time,
  );

const mission = (
  n: number,
  state: MissionState,
  requestId?: string,
  over: Partial<UavopsMission> = {},
): UavopsMission => ({
  k: "mis",
  uid: `uavops.${n.toString(16).padStart(32, "0")}`,
  points: [],
  number: n,
  kind: "strike",
  state,
  start: NOW_S,
  end: NOW_S + 3600,
  modified: NOW_S,
  priority: "normal",
  requestId,
  ...over,
});

const quota = (to: string, on: string, over: Partial<UavopsQuota> = {}): UavopsQuota => ({
  k: "quo",
  uid: `uavops.quo.${to}|${on}`,
  to,
  on,
  perDay: 3,
  start: NOW_S - 3600,
  end: NOW_S + 3600,
  by: "HQ-1",
  modified: NOW_S,
  ...over,
});

const assignment = (
  requestId: string,
  to = "k-j1-r1",
  over: Partial<UavopsAssignment> = {},
): UavopsAssignment => ({
  k: "asg",
  uid: `uavops.asg.${requestId}`,
  requestId,
  to,
  by: "TOC-1J",
  modified: NOW_S,
  ...over,
});

const decline = (
  requestId: string,
  on = "k-j1-r2",
  over: Partial<UavopsDecline> = {},
): UavopsDecline => ({
  k: "dec",
  uid: `uavops.dec.${requestId}`,
  requestId,
  on,
  reason: "busy",
  by: "TEAM-2",
  modified: NOW_S,
  ...over,
});

const readOf = (over: Partial<Read> = {}): Read => ({
  requests: [],
  answers: [],
  marks: [],
  missions: [],
  corridors: [],
  quotas: [],
  assignments: [],
  declines: [],
  picks: PICKS,
  ...over,
});

const fire = (id: string, over: Partial<FireRequest> = {}): FireRequest => ({
  id,
  target: `mark-${id}`,
  priority: "normal",
  kind: "strike",
  ts: NOW_S - 600,
  area: false,
  requester: "KILO-4",
  unit: "k-j1-r1",
  ...over,
});

const sceneOf = (over: Partial<Scene> = {}): Scene => ({
  quotasOn: true,
  missions: [],
  assignments: [],
  declines: [],
  quotas: [],
  requests: [],
  now: NOW_S,
  todayStart: TODAY,
  isAtOrUnder: (unit, above) => unit === above,
  values: PICKS,
  ...over,
});

const route = (r: FireRequest, over: Partial<Scene> = {}): Route =>
  routeOf(r, sceneOf({ requests: [r], ...over }));

const toTeam = (unit: string): Route => ({ kind: "team", value: unitValue(unit) });

const PATHS: Record<string, string> = { "1j-2": "2R/1J", "k-j1-r2": "2R/1J" };
const READY: DeskSetup = {
  kind: "ready",
  path: (id) => PATHS[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

/** ODMain's chain as the Kotlin tests' `UnitFixtures` has it: the company k, platoons k-j1 and k-j2, squads under them. */
const PARENTS: Record<string, string> = {
  "k-j1": "k",
  "k-j2": "k",
  "k-j1-r1": "k-j1",
  "k-j1-r2": "k-j1",
  "k-j1-r3": "k-j1",
  "k-j2-r1": "k-j2",
};
const chain = (unit: string, above: string): boolean => {
  for (let at: string | undefined = unit; at !== undefined; at = PARENTS[at]) {
    if (at === above) return true;
  }
  return false;
};
/** A ready setup that knows the chain (`Units.isAtOrUnder`). */
const CHAINED: DeskSetup = { ...READY, isAtOrUnder: chain };

const rowsOf = (board: Board["requests"]): Row[] => board.groups.flatMap((g) => g.rows);
const text = (row: Row): string[] => row.parts.map((p) => p.text);

/** The one row of a board of one request (its mark on the feed unless `read` says otherwise). */
const rowFor = (
  req: Partial<OdmainRequest> = {},
  read: Partial<Read> = {},
  at: { now?: number; setup?: DeskSetup } = {},
): Row => {
  const board = requestsOf(
    readOf({ requests: [ask("r1", req)], marks: [mark("mark-r1")], ...read }),
    at.setup ?? NO_SETUP,
    at.now ?? NOW,
  );
  const [row, ...more] = rowsOf(board);
  if (!row || more.length > 0) throw new Error("expected one row");
  return row;
};

/** `Geo.move`: the point `metres` along `bearing` from `from`, as the Kotlin test moves it. */
const move = (from: LatLon, bearing: number, metres: number): LatLon => {
  const earth = 6_371_008.8;
  const rad = Math.PI / 180;
  const d = metres / earth;
  const b = bearing * rad;
  const lat1 = from.lat * rad;
  const lon1 = from.lon * rad;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: lat2 / rad, lon: ((lon2 / rad + 540) % 360) - 180 };
};

// Who.

describe("whoOf", () => {
  test("reads hq, any and a unit's value (WhoTest.readsHqAnyAndAUnitsValue)", () => {
    expect(whoOf("hq")).toEqual({ kind: "hq" });
    expect(whoOf("any")).toEqual({ kind: "any" });
    const value = unitValue("k-j1-r2");
    expect(whoOf(value)).toEqual({ kind: "unit", value });
    expect(whoOf("u0123456789")).toEqual({ kind: "unit", value: "u0123456789" });
  });

  test("anything else is no pick (WhoTest.anythingElseIsNoPick)", () => {
    const value = unitValue("k-j1-r2");
    for (const bad of [
      undefined,
      "",
      "HQ",
      "Any",
      value.toUpperCase(),
      `U${value.slice(1)}`,
      value.slice(0, -1),
      `${value}0`,
      "u0123456789g",
      "x0123456789",
    ]) {
      expect(whoOf(bad), String(bad)).toBeUndefined();
    }
  });
});

describe("the units a pick can name", () => {
  test("resolves the one unit whose value it is (WhoTest.resolvesTheOneUnitWhoseValueItIs)", () => {
    const unit = "k-j1-r2";
    const value = unitValue(unit);
    const picks = (known: string[]) => pickIndex(known, PICKS);
    expect(resolveUnit(value, picks(["k", unit, "k-j1-r3"]))).toBe(unit);
    expect(resolveUnit(value, picks(["k", "k-j1-r3"]))).toBeUndefined();
    expect(resolveUnit(value, picks([]))).toBeUndefined();
    // The same id twice is one unit.
    expect(resolveUnit(value, picks([unit, "k", unit]))).toBe(unit);
    // Two units that share a value are none (`Whos.resolve`: one distinct unit or null).
    const same = pickIndex(
      ["a", "b", "c"],
      new Map([
        ["a", "u0000000000"],
        ["b", "u0000000000"],
        ["c", "u0000000001"],
      ]),
    );
    expect(resolveUnit("u0000000000", same)).toBeUndefined();
    expect(resolveUnit("u0000000001", same)).toBe("c");
  });

  test("the known units are the quotas' units and unit holders and the assignments' units (WhoTest.theKnownUnitsAre...)", () => {
    const known = knownUnits({
      // A holder is a callsign or a unit: only one that reads as a unit id makes one known.
      quotas: [quota("KILO 4", "k-j2-r1"), quota("k-j1", "k-j1-r3")],
      assignments: [assignment("a", "k-j2")],
    });
    expect(known).toEqual(["k-j2-r1", "k-j1-r3", "k-j1", "k-j2"]);
    expect(knownUnits({ quotas: [], assignments: [] })).toEqual([]);
  });

  test("a unit named only by a mission, a corridor or a request is not known (WhoTest.aUnitNamedOnlyByAMission...)", () => {
    const known = knownUnits({ quotas: [quota("KILO 4", "k-j1-r2")], assignments: [] });
    const picks = pickIndex(known, PICKS);
    // `knownUnits` reads no missions, corridors or requests, so a pick of their units finds no unit.
    for (const unit of ["only-mission", "only-corridor", "only-request"]) {
      expect(resolveUnit(unitValue(unit), picks), unit).toBeUndefined();
    }
    expect(resolveUnit(unitValue("k-j1-r2"), picks)).toBe("k-j1-r2");
  });

  test("a known unit with no value in the read's picks cannot be picked: the request reads as asked of one not known", () => {
    const unit = "k-j1-r2";
    expect(resolveUnit(unitValue(unit), pickIndex([unit], new Map()))).toBeUndefined();
    const words = (picks: Read["picks"]) =>
      text(
        rowFor(
          { choices: ["strike", "normal", unitValue(unit)] },
          { quotas: [held(quota("MIKE-1", unit))], picks },
          { setup: READY },
        ),
      );
    expect(words(PICKS)).toEqual(["With 2R/1J, no plan yet", "Strike", "asked by KILO-4 at 1250"]);
    expect(words(new Map())).toEqual(["Strike", "asked by KILO-4 at 1250", "for Unit not known"]);
  });
});

// Routing.

describe("Routing.route", () => {
  test("a quota on a team sends the request there (RoutingTest.aQuotaOnATeamSendsTheRequestThere)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    expect(route(fire("r1"), { quotas: [q] })).toEqual({ kind: "quota", on: "k-j1-r2", quota: q });
  });

  test("a quota on a platoon or the company sends it there (RoutingTest.aQuotaOnAPlatoonOrTheCompanySendsItThere)", () => {
    const platoon = quota("KILO-4", "k-j1");
    expect(route(fire("r1"), { quotas: [platoon] })).toEqual({
      kind: "quota",
      on: "k-j1",
      quota: platoon,
    });
    const company = quota("MIKE-1", "k");
    expect(route(fire("r1", { requester: "MIKE-1" }), { quotas: [company] })).toEqual({
      kind: "quota",
      on: "k",
      quota: company,
    });
  });

  test("a quota on a unit the setup does not know still routes to it (RoutingTest.aQuotaOnAUnitUnknownToODMainStillRoutesToIt)", () => {
    const q = quota("KILO-4", "x-9");
    expect(route(fire("r1"), { quotas: [q] })).toEqual({ kind: "quota", on: "x-9", quota: q });
  });

  test("the callsign is compared exactly and the unit by its id (RoutingTest.theCallsignIsComparedExactlyAndTheUnitByItsChain)", () => {
    const r = fire("r1");
    expect(route(r)).toEqual({ kind: "hq", why: "no-quota" });
    expect(route(r, { quotas: [quota("kilo-4", "k-j1-r2"), quota("k-j2", "k-j1-r2")] })).toEqual({
      kind: "hq",
      why: "no-quota",
    });
    const byUnit = quota("k-j1-r1", "k-j1-r3");
    expect(route(r, { quotas: [byUnit] })).toEqual({ kind: "quota", on: "k-j1-r3", quota: byUnit });
    expect(
      route(fire("r2", { requester: "OTHER-1", unit: "k-j2-r1" }), { quotas: [byUnit] }),
    ).toEqual({ kind: "hq", why: "no-quota" });
  });

  test("a quota to a platoon covers a request from one of its squads, the company every squad (RoutingTest.aQuotaToAPlatoonCoversARequestFromOneOfItsSquads)", () => {
    const q = quota("k-j1", "k-j1-r2");
    const inChain = (r: FireRequest, quotas: UavopsQuota[]) =>
      route(r, { quotas, isAtOrUnder: chain });
    const hq: Route = { kind: "hq", why: "no-quota" };
    expect(inChain(fire("r1", { requester: "MIKE-1", unit: "k-j1-r1" }), [q])).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    expect(inChain(fire("r1", { requester: "MIKE-1", unit: "k-j1" }), [q])).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    expect(inChain(fire("r1", { requester: "MIKE-1", unit: "k-j2-r1" }), [q])).toEqual(hq);
    // A request does not match a quota to a squad under its own unit.
    const squad = quota("k-j1-r1", "k");
    expect(inChain(fire("r1", { requester: "MIKE-1", unit: "k-j1" }), [squad])).toEqual(hq);
    // The company covers every squad in it.
    const company = quota("k", "k-j1-r2");
    expect(inChain(fire("r1", { requester: "MIKE-1", unit: "k-j2-r1" }), [company])).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: company,
    });
  });

  test("a setup that knows no chain covers only the unit itself", () => {
    const q = quota("k-j1", "k-j1-r2");
    expect(route(fire("r1", { requester: "MIKE-1", unit: "k-j1-r1" }), { quotas: [q] })).toEqual({
      kind: "hq",
      why: "no-quota",
    });
    expect(route(fire("r1", { requester: "MIKE-1", unit: "k-j1" }), { quotas: [q] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
  });

  test("a unit matches nothing but itself, and a callsign quota routes (RoutingTest.anUnknownUnitMatchesNothingButItself)", () => {
    const r = fire("r1", { requester: "MIKE-1", unit: "x-9" });
    expect(route(r, { quotas: [quota("k", "k-j1-r2")] })).toEqual({ kind: "hq", why: "no-quota" });
    const own = quota("x-9", "k-j1-r2");
    expect(route(r, { quotas: [own] })).toEqual({ kind: "quota", on: "k-j1-r2", quota: own });
    const byCallsign = quota("KILO-4", "k-j1-r2");
    expect(route(fire("r2"), { quotas: [byCallsign] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: byCallsign,
    });
    expect(route(fire("r2"), { quotas: [quota("k-j1", "k-j1-r2")] })).toEqual({
      kind: "hq",
      why: "no-quota",
    });
  });

  test("the newest valid quota of the holder decides (RoutingTest.theNewestValidQuotaOfTheHolderDecides)", () => {
    const old = quota("KILO-4", "k-j1-r1", { modified: NOW_S - 100 });
    const newer = quota("k-j1-r1", "k-j1-r2", { modified: NOW_S - 50 });
    expect(route(fire("r1"), { quotas: [old, newer] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: newer,
    });
    const expired = quota("KILO-4", "k-j1-r3", { end: NOW_S - 1, modified: NOW_S });
    expect(route(fire("r1"), { quotas: [expired, newer] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: newer,
    });
  });

  test("two quotas with one modified: the first on the feed wins, as maxByOrNull gives the first of equals", () => {
    const a = quota("KILO-4", "k-j1-r2");
    const b = quota("k-j1-r1", "k-j1-r3");
    expect(route(fire("r1"), { quotas: [a, b] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: a,
    });
    expect(route(fire("r1"), { quotas: [b, a] })).toEqual({
      kind: "quota",
      on: "k-j1-r3",
      quota: b,
    });
  });

  test("a used-up quota sends it to the HQ (RoutingTest.aUsedUpQuotaSendsItToTheHq)", () => {
    const q = quota("KILO-4", "k-j1-r2", { perDay: 1 });
    const first = fire("r1", { ts: NOW_S - 900 });
    const second = fire("r2", { ts: NOW_S - 600 });
    const requests = [first, second];
    // The first of the day is within the quota, the second is not.
    expect(route(first, { quotas: [q], requests })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    expect(route(second, { quotas: [q], requests })).toEqual({ kind: "hq", why: "used-up" });
    expect(route(first, { quotas: [q], requests: [first] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    // Yesterday's requests do not count, and another holder's do not.
    const yesterday = fire("r0", { ts: TODAY - 1 });
    const other = fire("r3", { requester: "ZULU-9", unit: "k-j2-r1", ts: NOW_S - 1200 });
    expect(route(second, { quotas: [q], requests: [yesterday, other, second] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    // A request of the same unit counts for a quota to the unit.
    const mate = fire("r4", { requester: "MIKE-1", unit: "k-j1-r1", ts: NOW_S - 1200 });
    const unitQuota = quota("k-j1-r1", "k-j1-r2", { perDay: 1 });
    expect(route(second, { quotas: [unitQuota], requests: [mate, second] })).toEqual({
      kind: "hq",
      why: "used-up",
    });
    // Two requests at one second are told apart by id.
    const a = fire("a", { ts: NOW_S - 300 });
    const b = fire("b", { ts: NOW_S - 300 });
    expect(route(a, { quotas: [q], requests: [a, b] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    expect(route(b, { quotas: [q], requests: [a, b] })).toEqual({ kind: "hq", why: "used-up" });
  });

  test("a quota held by a platoon is used up by its squads' requests, through the unit chain (RoutingTest.aUsedUpQuotaSendsItToTheHq, the platoon case)", () => {
    const platoon = quota("k-j1", "k-j1-r2", { perDay: 1 });
    // The sibling is from a squad under the platoon, and `second` is the asker's own request, from another squad of it.
    const sibling = fire("r5", { requester: "NOVEM-2", unit: "k-j1-r3", ts: NOW_S - 1200 });
    const other = fire("r3", { requester: "ZULU-9", unit: "k-j2-r1", ts: NOW_S - 1200 });
    const second = fire("r2", { ts: NOW_S - 600 });
    const untaken = (requests: FireRequest[], isAtOrUnder = chain) =>
      routeUntaken(second, sceneOf({ quotas: [platoon], requests, isAtOrUnder }));
    expect(untaken([sibling, second])).toEqual({ kind: "hq", why: "used-up" });
    // A squad of another platoon does not count.
    expect(untaken([other, second])).toEqual({ kind: "quota", on: "k-j1-r2", quota: platoon });
    // With no chain `second` is not under the platoon either: the platoon's quota does not cover it.
    expect(untaken([sibling, second], (unit, above) => unit === above)).toEqual({
      kind: "hq",
      why: "no-quota",
    });
  });

  test("a ready setup's chain counts the platoon's quota used up by its squads' requests, and a setup with no chain does not", () => {
    const squad = (id: string, over: Partial<OdmainRequest>) =>
      ask(id, { target: `mark-${id}`, ...over });
    const read = readOf({
      requests: [
        squad("r5", { author: { callsign: "NOVEM-2" }, unit: "k-j1-r3", askedAt: NOW_S - 1200 }),
        squad("r2", { unit: "k-j1-r1", askedAt: NOW_S - 600 }),
      ],
      marks: [mark("mark-r5"), mark("mark-r2")],
      quotas: [held(quota("k-j1", "k-j1-r2", { perDay: 1 }))],
    });
    const layout = (setup: DeskSetup) =>
      requestsOf(read, setup, NOW).groups.map((g) => ({
        heading: g.heading,
        keys: g.rows.map((row) => row.key),
      }));
    // The squad's request (the first of the day) is within the quota; the asker's, after it, finds the quota used up.
    expect(layout(CHAINED)).toEqual([
      { heading: undefined, keys: ["r2"] },
      { heading: "With a team", keys: ["r5"] },
    ]);
    // With no chain neither request is under the platoon: both wait with the HQ, the older first.
    expect(layout(READY)).toEqual([{ heading: undefined, keys: ["r5", "r2"] }]);
  });

  test("a used-up newest quota leaves the next newest one with room to decide (RoutingTest.aUsedUpNewestQuotaLeavesTheNextNewestOneWithRoomToDecide)", () => {
    // KILO-4 holds a quota of its own (3 a day, older) and a unit quota (1 a day, newer) that a request of the same
    // unit today has used up: the newest valid quota with room is the callsign one.
    const own = quota("KILO-4", "k-j1-r2", { perDay: 3, modified: NOW_S - 100 });
    const unitQuota = quota("k-j1-r1", "k-j1-r3", { perDay: 1, modified: NOW_S - 50 });
    const sibling = fire("r0", { requester: "NOVEM-2", unit: "k-j1-r1", ts: NOW_S - 1200 });
    const r = fire("r1");
    expect(route(r, { quotas: [own, unitQuota], requests: [sibling, r] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: own,
    });
    // Without the sibling the newest quota has room and wins.
    expect(route(r, { quotas: [own, unitQuota], requests: [r] })).toEqual({
      kind: "quota",
      on: "k-j1-r3",
      quota: unitQuota,
    });
    // Only when every quota within its hours is used up does the request go to the HQ as used up.
    const ownOne = quota("KILO-4", "k-j1-r2", { perDay: 1, modified: NOW_S - 100 });
    const earlier = fire("r2", { ts: NOW_S - 900 });
    expect(route(r, { quotas: [ownOne, unitQuota], requests: [sibling, earlier, r] })).toEqual({
      kind: "hq",
      why: "used-up",
    });
    // A quota out of its hours is not "used up": with one used up and one expired the hours come first.
    const expired = quota("KILO-4", "k-j1-r1", { perDay: 3, end: NOW_S - 1, modified: NOW_S });
    expect(route(r, { quotas: [own, expired, unitQuota], requests: [sibling, r] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: own,
    });
  });

  test("a quota outside its hours sends it to the HQ (RoutingTest.aQuotaOutsideItsHoursSendsItToTheHq)", () => {
    const ended = quota("KILO-4", "k-j1-r2", { start: NOW_S - 7200, end: NOW_S - 1 });
    expect(route(fire("r1"), { quotas: [ended] })).toEqual({ kind: "hq", why: "outside-hours" });
    const later = quota("KILO-4", "k-j1-r2", { start: NOW_S + 1, end: NOW_S + 7200 });
    expect(route(fire("r1"), { quotas: [later] })).toEqual({ kind: "hq", why: "outside-hours" });
    // The hours include both ends.
    const edge = quota("KILO-4", "k-j1-r2", { start: NOW_S, end: NOW_S });
    expect(route(fire("r1"), { quotas: [edge] }).kind).toBe("quota");
    // Another holder's quota in force does not count.
    const other = quota("MIKE-1", "k-j1-r2");
    expect(route(fire("r1"), { quotas: [other] })).toEqual({ kind: "hq", why: "no-quota" });
    expect(route(fire("r1"), { quotas: [ended, other] })).toEqual({
      kind: "hq",
      why: "outside-hours",
    });
  });

  test("a request with no asker and no unit goes to the HQ as no mark (RoutingTest.aMarkNotOnThisPhoneSendsItToTheHq)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    expect(route(fire("r1", { requester: undefined, unit: undefined }), { quotas: [q] })).toEqual({
      kind: "hq",
      why: "no-mark",
    });
    expect(route(fire("r1", { requester: undefined }), { quotas: [q] })).toEqual({
      kind: "hq",
      why: "no-quota",
    });
  });

  test("an assignment beats the quota (RoutingTest.anAssignmentBeatsTheQuota)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    const assignments = [assignment("r1")];
    expect(route(fire("r1"), { quotas: [q], assignments })).toEqual({
      kind: "assigned",
      to: "k-j1-r1",
      by: "TOC-1J",
    });
    // Another request is not touched, and a request with no mark is assigned all the same.
    expect(route(fire("r2"), { quotas: [q], assignments })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    expect(route(fire("r1", { requester: undefined, unit: undefined }), { assignments })).toEqual({
      kind: "assigned",
      to: "k-j1-r1",
      by: "TOC-1J",
    });
  });

  test("the newest assignment wins, the first of equals (RoutingTest.anAssignmentToAPlatoonAndTheNewestAssignmentWins; AssignmentsTest.aRequestGetsItsNewestAssignment)", () => {
    const old = assignment("r1", "k-j1", { modified: NOW_S - 10 });
    expect(route(fire("r1"), { assignments: [old] })).toMatchObject({
      kind: "assigned",
      to: "k-j1",
    });
    const newer = assignment("r1", "k-j1-r3", { uid: "uavops.asg.a", modified: NOW_S });
    const older = assignment("r1", "k-j1-r2", { uid: "uavops.asg.b", modified: NOW_S - 20 });
    expect(route(fire("r1"), { assignments: [old, newer, older] })).toMatchObject({
      to: "k-j1-r3",
    });
    const tie = assignment("r1", "k-j1-r2", { uid: "uavops.asg.c", modified: NOW_S });
    expect(route(fire("r1"), { assignments: [newer, tie] })).toMatchObject({ to: "k-j1-r3" });
    expect(route(fire("r1"), { assignments: [tie, newer] })).toMatchObject({ to: "k-j1-r2" });
    expect(route(fire("r9"), { assignments: [newer] }).kind).not.toBe("assigned");
  });

  test("a mission naming the request takes it, the newest change of several (RoutingTest.aMissionNamingTheRequestTakesIt)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    const accepted = mission(1, "acc", "r1");
    const r = fire("r1");
    expect(route(r, { quotas: [q], missions: [accepted] })).toEqual({
      kind: "taken",
      mission: accepted,
    });
    const newer = mission(2, "plan", "r1", { modified: NOW_S + 5 });
    expect(route(r, { quotas: [q], missions: [accepted, newer] })).toEqual({
      kind: "taken",
      mission: newer,
    });
    // Another request's mission, and one naming nothing, take nothing.
    expect(
      route(r, { quotas: [q], missions: [mission(3, "acc", "r2"), mission(4, "acc", undefined)] })
        .kind,
    ).toBe("quota");
    // Two with one modified: the first on the feed.
    const twin = mission(5, "acc", "r1");
    expect(route(r, { missions: [twin, accepted] })).toEqual({ kind: "taken", mission: twin });
  });

  test("a cancelled or aborted mission leaves the request open (RoutingTest.aCancelledOrAbortedMissionLeavesTheRequestOpen)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    const r = fire("r1");
    expect(route(r, { quotas: [q], missions: [mission(1, "cancel", "r1")] }).kind).toBe("quota");
    expect(route(r, { quotas: [q], missions: [mission(1, "abort", "r1")] }).kind).toBe("quota");
    // Done still names it.
    expect(route(r, { quotas: [q], missions: [mission(1, "done", "r1")] }).kind).toBe("taken");
  });

  test("a mission in any state but cancelled or aborted takes the request (RoutingTest.aMissionInAnyStateButCancelledOrAbortedTakesTheRequest)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    for (const state of [
      "plan",
      "acc",
      "exe",
      "exp",
      "lnd",
      "lost",
      "done",
      "abort",
      "cancel",
    ] as const) {
      const m = mission(1, state, "r1");
      const got = route(fire("r1"), { quotas: [q], missions: [m] });
      if (state === "cancel" || state === "abort") expect(got.kind, state).toBe("quota");
      else expect(got, state).toEqual({ kind: "taken", mission: m });
    }
  });

  test("routeUntaken skips the first rule (RoutingTest.routeUntakenSkipsTheFirstRule)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    const r = fire("r1");
    const scene = sceneOf({ quotas: [q], missions: [mission(1, "acc", "r1")], requests: [r] });
    expect(routeOf(r, scene).kind).toBe("taken");
    expect(routeUntaken(r, scene)).toEqual({ kind: "quota", on: "k-j1-r2", quota: q });
  });

  test("a mission still flying beats a newer released one; with both released the untaken route returns (RoutingTest.aMissionStillFlyingBeatsANewerReleasedOne...)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    const r = fire("r1");
    const flying = mission(1, "exe", "r1", { modified: NOW_S });
    const aborted = mission(2, "abort", "r1", { modified: NOW_S + 50 });
    expect(route(r, { quotas: [q], missions: [aborted, flying] })).toEqual({
      kind: "taken",
      mission: flying,
    });
    expect(route(r, { quotas: [q], missions: [flying, aborted] })).toEqual({
      kind: "taken",
      mission: flying,
    });
    const cancelled = mission(3, "cancel", "r1", { modified: NOW_S + 60 });
    expect(route(r, { quotas: [q], missions: [aborted, cancelled] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    expect(
      route(r, { quotas: [q], assignments: [assignment("r1")], missions: [aborted, cancelled] }),
    ).toMatchObject({
      kind: "assigned",
      to: "k-j1-r1",
    });
  });

  test("two requests of one second are told apart by id whatever the order of the list (RoutingTest.twoRequestsOfOneSecondAreToldApartById...)", () => {
    const q = quota("KILO-4", "k-j1-r2", { perDay: 1 });
    const r1 = fire("r1", { ts: NOW_S - 300 });
    const r2 = fire("r2", { ts: NOW_S - 300 });
    for (const requests of [
      [r1, r2],
      [r2, r1],
    ]) {
      expect(route(r1, { quotas: [q], requests })).toEqual({
        kind: "quota",
        on: "k-j1-r2",
        quota: q,
      });
      expect(route(r2, { quotas: [q], requests })).toEqual({ kind: "hq", why: "used-up" });
    }
  });
});

describe("Routing.route with the asker's pick of whom to ask", () => {
  const pick = (unit: string) => ({ kind: "unit" as const, value: unitValue(unit) });

  test("with quotas on, a picked unit goes straight there when the asker holds a quota on it (RoutingTest.withQuotasOnAPickedUnitGoesStraightThereWhenTheAskerHoldsAQuotaOnIt)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    const r = fire("r1", { who: pick("k-j1-r2") });
    expect(route(r, { quotas: [q] })).toEqual({ kind: "quota", on: "k-j1-r2", quota: q });
    // The newest quota on that very unit, not the newest of all.
    const onUnit = quota("KILO-4", "k-j1-r2", { modified: NOW_S - 100 });
    const newer = quota("k-j1-r1", "k-j1-r3", { modified: NOW_S });
    expect(route(r, { quotas: [onUnit, newer] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: onUnit,
    });
    const newestOnUnit = quota("k-j1-r1", "k-j1-r2", { modified: NOW_S + 5 });
    expect(route(r, { quotas: [onUnit, newestOnUnit, newer] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: newestOnUnit,
    });
  });

  test("with quotas on, a picked unit with no quota on it goes straight to that unit (RoutingTest.withQuotasOnAPickedUnitWithNoQuotaOnItGoesStraightToThatUnit)", () => {
    const r = fire("r1", { who: pick("k-j1-r2") });
    expect(route(r, { quotas: [quota("KILO-4", "k-j1-r3")] })).toEqual(toTeam("k-j1-r2"));
    expect(route(r)).toEqual(toTeam("k-j1-r2"));
    // Another holder's quota on the unit does not count.
    expect(route(r, { quotas: [quota("MIKE-1", "k-j1-r2")] })).toEqual(toTeam("k-j1-r2"));
  });

  test("with quotas on, a picked unit takes the hours and the count of that quota (RoutingTest.withQuotasOnAPickedUnitTheHoursAndTheCountAreThoseOfThatQuota)", () => {
    const ended = quota("KILO-4", "k-j1-r2", { start: NOW_S - 7200, end: NOW_S - 1 });
    const live = quota("KILO-4", "k-j1-r3");
    const picked = fire("r1", { who: pick("k-j1-r2") });
    expect(route(picked, { quotas: [ended, live] })).toEqual(toTeam("k-j1-r2"));
    const q = quota("KILO-4", "k-j1-r2", { perDay: 1 });
    const first = fire("r1", { ts: NOW_S - 900 });
    const second = fire("r2", { ts: NOW_S - 600, who: pick("k-j1-r2") });
    // The count is the holder's requests that day, whoever they asked.
    expect(route(second, { quotas: [q], requests: [first, second] })).toEqual(toTeam("k-j1-r2"));
    expect(route(second, { quotas: [q], requests: [second] })).toEqual({
      kind: "quota",
      on: "k-j1-r2",
      quota: q,
    });
    // Another quota of the holder with room, on another unit, does not take it.
    const spare = quota("KILO-4", "k-j1-r3");
    expect(route(second, { quotas: [q, spare], requests: [first, second] })).toEqual(
      toTeam("k-j1-r2"),
    );
  });

  test("with quotas on, a picked unit from an asker not known goes straight to that unit (RoutingTest.withQuotasOnAPickedUnitFromAnAskerNotKnownGoesStraightToThatUnit)", () => {
    const r = fire("r1", { requester: undefined, unit: undefined, who: pick("k-j1-r2") });
    expect(route(r, { quotas: [quota("KILO-4", "k-j1-r2")] })).toEqual(toTeam("k-j1-r2"));
  });

  test("with quotas on, a pick of the HQ goes to the HQ and a pick of Any to every team, whatever the asker holds (RoutingTest.withQuotasOnAPickOfTheHq... and ...OfAny...)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    expect(route(fire("r1", { who: { kind: "hq" } }), { quotas: [q] })).toEqual({
      kind: "hq",
      why: "picked",
    });
    expect(
      route(fire("r1", { requester: undefined, unit: undefined, who: { kind: "hq" } })),
    ).toEqual({
      kind: "hq",
      why: "picked",
    });
    expect(route(fire("r1", { who: { kind: "any" } }), { quotas: [q] })).toEqual({ kind: "teams" });
    expect(route(fire("r1", { who: { kind: "any" } }))).toEqual({ kind: "teams" });
    expect(
      route(fire("r1", { requester: undefined, unit: undefined, who: { kind: "any" } })),
    ).toEqual({
      kind: "teams",
    });
  });

  test("with quotas on, no pick goes by the newest valid quota as before (RoutingTest.withQuotasOnNoPickGoesByTheNewestValidQuotaAsBefore)", () => {
    const q = quota("KILO-4", "k-j1-r2");
    expect(route(fire("r1"), { quotas: [q] })).toEqual({ kind: "quota", on: "k-j1-r2", quota: q });
    expect(route(fire("r1"))).toEqual({ kind: "hq", why: "no-quota" });
    expect(route(fire("r1", { requester: undefined, unit: undefined }))).toEqual({
      kind: "hq",
      why: "no-mark",
    });
  });

  test("a quota on a unit above the pick does not cover it (RoutingTest.aQuotaOnAUnitAboveThePickDoesNotCoverIt)", () => {
    const above = [quota("KILO-4", "k-j1"), quota("KILO-4", "k")];
    expect(route(fire("r1", { who: pick("k-j1-r2") }), { quotas: above })).toEqual(
      toTeam("k-j1-r2"),
    );
    // The same holder with no pick takes the newest of them.
    expect(route(fire("r1"), { quotas: above }).kind).toBe("quota");
  });

  test("with quotas off, a picked unit goes to that team only (RoutingTest.withQuotasOffAPickedUnitGoesToThatTeamOnly)", () => {
    const q = quota("KILO-4", "k-j1-r3");
    const r = fire("r1", { who: pick("k-j1-r2") });
    expect(route(r, { quotas: [q], quotasOn: false })).toEqual(toTeam("k-j1-r2"));
    expect(
      route(fire("r1", { requester: undefined, unit: undefined, who: pick("k-j1-r2") }), {
        quotasOn: false,
      }),
    ).toEqual(toTeam("k-j1-r2"));
  });

  test("with quotas off, Any, the HQ or no pick goes to every team (RoutingTest.withQuotasOffAnyTheHqOrNoPickGoesToEveryTeam)", () => {
    const q = quota("KILO-4", "k-j1-r3");
    for (const who of [{ kind: "any" as const }, { kind: "hq" as const }, undefined]) {
      expect(
        route(fire("r1", { who }), { quotas: [q], quotasOn: false }),
        String(who?.kind),
      ).toEqual({
        kind: "teams",
      });
    }
    expect(
      route(fire("r1", { requester: undefined, unit: undefined }), { quotasOn: false }),
    ).toEqual({
      kind: "teams",
    });
  });

  test("an assignment and a mission beat both settings (RoutingTest.anAssignmentAndAMissionBeatBothSettings)", () => {
    const assignments = [assignment("r1")];
    const taken = mission(1, "acc", "r1");
    for (const quotasOn of [true, false]) {
      for (const who of [
        { kind: "hq" as const },
        { kind: "any" as const },
        pick("k-j1-r2"),
        undefined,
      ]) {
        const r = fire("r1", { who });
        const label = `${quotasOn} ${String(who?.kind)}`;
        expect(route(r, { assignments, quotasOn }), label).toEqual({
          kind: "assigned",
          to: "k-j1-r1",
          by: "TOC-1J",
        });
        expect(route(r, { assignments, missions: [taken], quotasOn }).kind, label).toBe("taken");
      }
    }
    // Without the assignment, the untaken route skips the mission.
    expect(route(fire("r1"), { quotasOn: false, missions: [taken] }).kind).toBe("taken");
    expect(routeUntaken(fire("r1"), sceneOf({ quotasOn: false, missions: [taken] }))).toEqual({
      kind: "teams",
    });
  });
});

describe("Routing.usedToday", () => {
  test("counts the requests a quota to the holder covers, from the local midnight (RoutingTest.usedTodayCountsTheRequestsAQuotaToTheHolderCoversFromMidnight)", () => {
    const requests = [
      fire("r1", { ts: TODAY }),
      fire("r2", { ts: TODAY - 1 }),
      fire("r3", { requester: "MIKE-1", unit: "k-j1-r1", ts: NOW_S }),
      fire("r4", { requester: "MIKE-1", unit: "k-j1-r2", ts: NOW_S }),
      fire("r5", { requester: "MIKE-1", unit: "k-j2-r1", ts: NOW_S }),
    ];
    const used = (to: string) => usedToday(to, requests, TODAY, chain);
    expect(used("KILO-4")).toBe(1);
    expect(used("k-j1-r2")).toBe(1);
    expect(used("k-j1-r1")).toBe(2);
    expect(used("k-j1")).toBe(3);
    expect(used("k")).toBe(4);
    expect(used("NOBODY")).toBe(0);
    // With no chain a platoon or the company covers no squad's request.
    const alone = (to: string) => usedToday(to, requests, TODAY, (unit, above) => unit === above);
    expect(alone("k-j1-r1")).toBe(2);
    expect(alone("k-j1")).toBe(0);
    expect(alone("k")).toBe(0);
  });

  test("the day is the browser's local day: a request at 2359 yesterday does not count, one at 0000 does", () => {
    // 2026-10-19T20:59:59Z is 2359:59 on 19 October in Helsinki, 2026-10-19T21:00:00Z is 0000 on 20 October.
    const late = fire("late", { ts: Date.parse("2026-10-19T20:59:59Z") / 1000 });
    const early = fire("early", { ts: Date.parse("2026-10-19T21:00:00Z") / 1000 });
    expect(usedToday("KILO-4", [late, early], TODAY, chain)).toBe(1);
  });
});

// On the target.

describe("OnTarget", () => {
  const points = new Map<string, LatLon>();
  const pointOf = (id: string) => points.get(id);
  const of = (list: UavopsMission[]) => onTarget(list, "tgt.1", HERE, pointOf);
  const ofWithNoPoint = (list: UavopsMission[]) => onTarget(list, "tgt.1", undefined, pointOf);
  const onMark = (n: number, over: Partial<UavopsMission> = {}) =>
    mission(n, "acc", undefined, {
      target: "tgt.1",
      start: 100,
      end: 200,
      modified: 1000 + n,
      ...over,
    });

  test("a mission that names the target is on it (OnTargetTest.aMissionThatNamesTheTargetIsOnIt)", () => {
    const on = onMark(1);
    expect(of([on, onMark(2, { target: "tgt.2" }), onMark(3, { target: undefined })])).toEqual([
      on,
    ]);
  });

  test("a mission whose target point is within 50 m is on it, and one 51 m away is not (OnTargetTest.aMissionWhoseTargetPointIsWithinFiftyMetres...)", () => {
    points.clear();
    const close = onMark(1, { target: "tgt.9" });
    const south = onMark(2, { target: "tgt.8" });
    const far = onMark(3, { target: "tgt.7" });
    points.set("tgt.9", move(HERE, 90, 49));
    points.set("tgt.8", move(HERE, 180, 49.5));
    points.set("tgt.7", move(HERE, 270, 51));
    expect(of([close, south, far])).toEqual([south, close]);
  });

  test("with no point of the target only the id counts (OnTargetTest.withNoPointOfTheTargetOnlyTheIdCounts)", () => {
    points.clear();
    const close = onMark(1, { target: "tgt.9" });
    points.set("tgt.9", HERE);
    expect(ofWithNoPoint([close])).toEqual([]);
    const named = onMark(2);
    expect(ofWithNoPoint([close, named])).toEqual([named]);
    // A mission whose target is nowhere on the feed has no point either.
    points.clear();
    expect(of([close])).toEqual([]);
  });

  test("the newest change is first and there are at most three (OnTargetTest.theNewestChangeIsFirstAndThereAreAtMostThree)", () => {
    const list = [
      onMark(1, { modified: 50 }),
      onMark(2, { modified: 90 }),
      onMark(3, { modified: 70 }),
      onMark(4, { modified: 80 }),
      onMark(5, { modified: 10 }),
    ];
    expect(of(list).map((m) => m.number)).toEqual([2, 4, 3]);
  });

  test("busy is the first accepted or executing mission whose sortie is not over (OnTargetTest.busyIsTheFirstAcceptedOrExecutingMission...)", () => {
    const state = (n: number, s: MissionState) => onMark(n, { state: s });
    const done = state(1, "done");
    const landed = state(2, "lnd");
    const planned = state(3, "plan");
    const accepted = state(4, "acc");
    const executing = state(5, "exe");
    expect(busyOn([], 150)).toBeUndefined();
    expect(
      busyOn(
        [
          done,
          landed,
          planned,
          state(6, "cancel"),
          state(7, "abort"),
          state(8, "exp"),
          state(9, "lost"),
        ],
        150,
      ),
    ).toBeUndefined();
    expect(busyOn([done, planned, accepted, executing], 150)).toBe(accepted);
    expect(busyOn([landed, executing, accepted], 150)).toBe(executing);
  });

  test("an accepted mission whose window ended more than 15 minutes ago is not busy (OnTargetTest.anAcceptedMissionWhoseWindowEnded...)", () => {
    const accepted = onMark(1, { state: "acc" }); // its window ends at 200
    expect(busyOn([accepted], 200 + 14 * 60)).toBe(accepted);
    expect(busyOn([accepted], 200 + 15 * 60)).toBe(accepted);
    expect(busyOn([accepted], 200 + 16 * 60)).toBeUndefined();
  });

  test("an executing mission is busy whatever the window (OnTargetTest.anExecutingMissionIsBusyWhateverTheWindow)", () => {
    const executing = onMark(1, { state: "exe" });
    expect(busyOn([executing], 200 + 16 * 60)).toBe(executing);
    expect(busyOn([executing], 200 + 3600)).toBe(executing);
  });
});

describe("RequestLine.lapseMinutes", () => {
  test("rounds up and is never below one (RequestLineTest.aRequestPastItsLapseStillSaysOneMinuteNeverZero)", () => {
    for (const left of [0, -1, -100_000, 1, 60]) expect(lapseMinutes(left), String(left)).toBe(1);
    expect(lapseMinutes(61)).toBe(2);
    expect(lapseMinutes(20 * 60)).toBe(20);
  });
});

// The request as the desk builds it, seen in its row.

describe("the request read from the feeds", () => {
  test("only requests addressed to UAVOps are on the board", () => {
    const board = requestsOf(
      readOf({
        requests: [
          ask("mine"),
          ask("theirs", { provider: "fi.example.other.plugin" }),
          ask("near", { provider: `${PROVIDER}.more` }),
        ],
      }),
      NO_SETUP,
      NOW,
    );
    expect(rowsOf(board).map((r) => r.key)).toEqual(["mine"]);
  });

  test("the asker is the author's callsign, and none when the author link has none", () => {
    expect(text(rowFor())).toContain("asked by KILO-4 at 1250");
    expect(text(rowFor({ author: undefined }))).toContain("asked at 1250");
    expect(text(rowFor({ author: { deviceUid: "ANDROID-1" } }))).toContain("asked at 1250");
    // A callsign that is not a text reads as not known (FiresTest.aMalformedAskerUnitOrNameReadsAsNotKnown).
    expect(text(rowFor({ author: { callsign: "a|b" } }))).toContain("asked at 1250");
    expect(text(rowFor({ author: { callsign: "K".repeat(25) } }))).toContain("asked at 1250");
    expect(text(rowFor({ author: { callsign: "K".repeat(24) } }))).toContain(
      `asked by ${"K".repeat(24)} at 1250`,
    );
  });

  test("the asked time is `ts`, else the copy's CoT time, and never ahead of now", () => {
    expect(text(rowFor({ askedAt: NOW_S - 1500 }))).toContain("asked by KILO-4 at 1235");
    const noTs = ask("r1", { askedAt: undefined });
    const board = requestsOf(
      readOf({ requests: [{ ...noTs, time: (NOW_S - 900) * 1000 }], marks: [mark("mark-r1")] }),
      NO_SETUP,
      NOW,
    );
    expect(text(rowsOf(board)[0] as Row)).toContain("asked by KILO-4 at 1245");
    // A request stamped a minute ahead is filed as asked now (FiresTest.theTimeIsWithinThirtyDays...OneAheadIsFiledAsNow).
    expect(text(rowFor({ askedAt: NOW_S + 60 }))).toContain("asked by KILO-4 at 1300");
  });

  test("the request's name is the mark's name in its callsign, after the plugin's label and `: `", () => {
    const named = (name: string | undefined) => rowFor({ name }, { marks: [] }).title;
    expect(named("Drones: Hill 7")).toBe("Hill 7");
    expect(named("Lennokit: Kukkula")).toBe("Kukkula");
    expect(named("Drones: Hill: north slope")).toBe("Hill: north slope");
    expect(named("Hill 7")).toBe("Hill 7");
    // A name ODMain may not show reads as no name, and so does one that is not a text.
    expect(named("Drones: ◆")).toBe("Strike");
    expect(named(undefined)).toBe("Strike");
    expect(named("Drones: ")).toBe("Strike");
    expect(named(`Drones: ${"N".repeat(65)}`)).toBe("Strike");
    expect(named(`Drones: ${"N".repeat(64)}`)).toBe("N".repeat(64));
  });

  test("the values chosen are read by position (FiresTest.theValuesChosenAreReadByPosition)", () => {
    const chosen = (choices: string[] | undefined, area = false) => {
      const row = rowFor({ choices, area });
      return {
        kind: text(row).find((t) => ["Strike", "Recon", "Other"].includes(t)),
        flag: row.flag?.text,
      };
    };
    expect(chosen(["recon", "low"])).toEqual({ kind: "Recon", flag: "Low priority" });
    expect(chosen(["strike", "normal"])).toEqual({ kind: "Strike", flag: undefined });
    expect(chosen(["recon", "high"])).toEqual({ kind: "Recon", flag: "High priority" });
    // A strike asked of an area stays a strike, a recon of a mark stays a recon.
    expect(chosen(["strike", "high"], true)).toEqual({ kind: "Strike", flag: "High priority" });
    expect(chosen(["recon"])).toEqual({ kind: "Recon", flag: undefined });
  });

  test("a missing or unknown value takes the default: Strike for a mark, Recon for an area, Normal (FiresTest.aMissingOrUnknownValueTakesTheDefault)", () => {
    const defaults: [string[] | undefined, string | undefined][] = [
      [["other", "high"], "High priority"],
      [["drone", "urgent"], undefined],
      [["high", "strike"], undefined],
      [["x".repeat(16)], undefined],
      [undefined, undefined],
    ];
    for (const [choices, flag] of defaults) {
      const mine = rowFor({ choices });
      const area = rowFor({ choices, area: true });
      expect(text(mine)[0], String(choices)).toBe("Strike");
      expect(mine.flag?.text, String(choices)).toBe(flag);
      expect(text(area)[0], String(choices)).toBe("Recon");
      expect(area.flag?.text, String(choices)).toBe(flag);
    }
    // A value that is wrong in its place takes its own default and leaves the others be.
    const skipped = rowFor({ choices: ["recon", "nope", "high"] });
    expect(text(skipped)[0]).toBe("Recon");
    expect(skipped.flag).toBeUndefined();
  });

  test("the pick is the third value: the HQ and Any wait, a unit goes to a team (FiresTest.theWhoIsTheThirdValue)", () => {
    const groupOf = (third: string | undefined) =>
      requestsOf(
        readOf({
          requests: [
            ask("r1", {
              choices: third === undefined ? ["strike", "high"] : ["strike", "high", third],
            }),
          ],
          marks: [mark("mark-r1")],
        }),
        NO_SETUP,
        NOW,
      ).groups.map((g) => g.heading);
    expect(groupOf("hq")).toEqual([undefined]);
    expect(groupOf("any")).toEqual([undefined]);
    expect(groupOf(unitValue("k-j1-r2"))).toEqual(["With a team"]);
    // A missing or bad pick is no pick (FiresTest.aMissingOrBadWhoReadsAsNoPick): the request goes by its quota, else to the HQ.
    for (const bad of [undefined, "all", `${unitValue("k-j1-r2")}0`, "HQ"]) {
      expect(groupOf(bad), String(bad)).toEqual([undefined]);
    }
  });

  test("the mark's placing time is the mark's `t`, and none when the mark is not on the feed (RequestTest.theMarksPlacingTimeIsKeptOnlyWhen...)", () => {
    const seen = (marks: Held<OdmainMark>[]) =>
      text(rowFor({}, { marks })).find((t) => t.startsWith("mark seen"));
    expect(seen([mark("mark-r1", { placedAt: NOW_S - 1500 })])).toBe("mark seen 25 min ago");
    expect(seen([mark("mark-r1", { placedAt: undefined })])).toBeUndefined();
    expect(seen([])).toBeUndefined();
    // Another mark's time is not this one's.
    expect(seen([mark("mark-other", { placedAt: NOW_S - 1500 })])).toBeUndefined();
  });

  test("the first mark on the feed with the request's target is the mark", () => {
    const row = rowFor(
      {},
      { marks: [mark("mark-r1", { name: "First" }), mark("mark-r1", { name: "Second" })] },
    );
    expect(row.title).toBe("First");
  });
});

// The board.

describe("a request on the board", () => {
  const board = (age: number) =>
    requestsOf(readOf({ requests: [ask("r1", { askedAt: NOW_S - age })] }), NO_SETUP, NOW);

  test("stays while now - ts < 120 minutes and leaves at 120 (RequestTest.ranksOpenRequestsHighFirstThenOldestAndHidesLapsedOnes)", () => {
    expect(rowsOf(board(7199)).map((r) => r.key)).toEqual(["r1"]);
    expect(rowsOf(board(7200))).toEqual([]);
    expect(rowsOf(board(100_000))).toEqual([]);
    expect(board(7200).waiting).toBe(0);
    expect(board(7200).empty).toBe(
      "No requests now. A request shows here for two hours after it is asked.",
    );
  });

  test("a taken request leaves at the same moment (InboxesTest.aRequestTakenByADoneMissionAndLapsedIsInNeitherListAndStillTakenBefore)", () => {
    const at = (age: number) =>
      requestsOf(
        readOf({
          requests: [ask("r1", { askedAt: NOW_S - age })],
          missions: [held(mission(1, "done", "r1"))],
        }),
        NO_SETUP,
        NOW,
      );
    // One second before the lapse the request is in the taken rows, at the lapse in neither.
    expect(rowsOf(at(7199)).map((r) => r.key)).toEqual(["r1"]);
    expect(text(rowsOf(at(7199))[0] as Row)).toContain("Done");
    expect(rowsOf(at(7200))).toEqual([]);
  });

  test("a request with no mission, answer, mark or quota is a waiting row of the HQ", () => {
    const b = board(600);
    expect(b.waiting).toBe(1);
    expect(b.groups).toHaveLength(1);
    expect(b.groups[0]?.heading).toBeUndefined();
  });
});

describe("the order of the rows", () => {
  const one = (id: string, over: Partial<OdmainRequest> = {}) =>
    ask(id, { target: `mark-${id}`, ...over });
  const keys = (b: Board["requests"]) => b.groups.map((g) => g.rows.map((r) => r.key));

  test("open rows go High first, then Normal, then Low, and within a priority the oldest first (RequestTest.ranksOpen...; InboxesTest.openRowsGoHighFirstThenOldest)", () => {
    const b = requestsOf(
      readOf({
        requests: [
          one("n2", { choices: ["strike", "normal"], askedAt: NOW_S - 100 }),
          one("l1", { choices: ["strike", "low"], askedAt: NOW_S - 500 }),
          one("h1", { choices: ["strike", "high"], askedAt: NOW_S - 50 }),
          one("n1", { choices: ["strike", "normal"], askedAt: NOW_S - 300 }),
          one("h2", { choices: ["strike", "high"], askedAt: NOW_S - 10 }),
          one("old", { choices: ["strike", "high"], askedAt: NOW_S - 7200 }),
          one("older", { choices: ["strike", "high"], askedAt: NOW_S - 3000 }),
        ],
      }),
      NO_SETUP,
      NOW,
    );
    expect(keys(b)).toEqual([["older", "h1", "h2", "n1", "n2", "l1"]]);
  });

  test("equal priority and time keep the feed's order", () => {
    const requests = ["b", "a", "c"].map((id) => one(id, { askedAt: NOW_S - 300 }));
    expect(keys(requestsOf(readOf({ requests }), NO_SETUP, NOW))).toEqual([["b", "a", "c"]]);
    expect(keys(requestsOf(readOf({ requests: [...requests].reverse() }), NO_SETUP, NOW))).toEqual([
      ["c", "a", "b"],
    ]);
  });

  test("the rows that wait come first, then those with a team under the heading With a team, then the taken ones (spec Part 3 groups)", () => {
    const b = requestsOf(
      readOf({
        requests: [
          one("taken"),
          one("assigned"),
          one("waits"),
          one("picked", { choices: ["strike", "normal", unitValue("k-j1-r2")] }),
        ],
        assignments: [held(assignment("assigned"))],
        missions: [held(mission(1, "acc", "taken"))],
      }),
      NO_SETUP,
      NOW,
    );
    expect(b.groups.map((g) => g.heading)).toEqual([undefined, "With a team", undefined]);
    expect(keys(b)).toEqual([["waits"], ["assigned", "picked"], ["taken"]]);
    expect(b.waiting).toBe(1);
  });

  test("a group with no rows is left out, and the heading goes over the taken rows when no row is with a team (RequestsPage.show)", () => {
    const taken = readOf({
      requests: [one("taken")],
      missions: [held(mission(1, "acc", "taken"))],
    });
    expect(requestsOf(taken, NO_SETUP, NOW).groups).toEqual([
      { heading: "With a team", rows: expect.any(Array) },
    ]);
    const withTeam = readOf({
      requests: [one("assigned")],
      assignments: [held(assignment("assigned"))],
    });
    expect(requestsOf(withTeam, NO_SETUP, NOW).groups.map((g) => g.heading)).toEqual([
      "With a team",
    ]);
    const waiting = readOf({ requests: [one("waits")] });
    expect(requestsOf(waiting, NO_SETUP, NOW).groups.map((g) => g.heading)).toEqual([undefined]);
    expect(requestsOf(readOf(), NO_SETUP, NOW).groups).toEqual([]);
  });

  test("taken rows go newest mission change first, equal ones in the ranked order (InboxesTest.takenRowsGoNewestMissionFirst)", () => {
    const b = requestsOf(
      readOf({
        requests: [
          one("mike", { askedAt: NOW_S - 400 }),
          one("romeo", { askedAt: NOW_S - 300 }),
          one("papa", { askedAt: NOW_S - 200 }),
          one("tie", { askedAt: NOW_S - 100 }),
        ],
        missions: [
          held(mission(1, "acc", "mike", { modified: NOW_S - 10 })),
          held(mission(2, "acc", "romeo", { modified: NOW_S })),
          held(mission(3, "acc", "papa", { modified: NOW_S - 5 })),
          held(mission(4, "acc", "tie", { modified: NOW_S - 5 })),
        ],
      }),
      NO_SETUP,
      NOW,
    );
    expect(keys(b)).toEqual([["romeo", "papa", "tie", "mike"]]);
  });

  test("a cancelled mission opens the request again (InboxesTest.aCancelledMissionOpensTheRequestAgain)", () => {
    const b = requestsOf(
      readOf({ requests: [one("kilo")], missions: [held(mission(1, "cancel", "kilo"))] }),
      NO_SETUP,
      NOW,
    );
    expect(keys(b)).toEqual([["kilo"]]);
    expect(b.groups[0]?.heading).toBeUndefined();
  });

  test("the waiting count is the rows of the first group (InboxesTest.aRowWaitsUnlessItIsAssignedToAnotherUnit, as the desk has it)", () => {
    const b = requestsOf(
      readOf({
        requests: [
          one("hq", { choices: ["strike", "normal", "hq"] }),
          one("any", { choices: ["strike", "normal", "any"] }),
          one("none"),
          one("unit", { choices: ["strike", "normal", unitValue("k-j1-r2")] }),
          one("assigned"),
          one("quota", { author: { callsign: "ZULU-9" } }),
        ],
        assignments: [held(assignment("assigned"))],
        quotas: [held(quota("ZULU-9", "k-j1-r2"))],
      }),
      NO_SETUP,
      NOW,
    );
    expect(b.waiting).toBe(3);
    expect(keys(b)[0]).toHaveLength(3);
    expect(keys(b)[1]).toHaveLength(3);
  });
});

describe("quotas and the setup", () => {
  test("quotas off: a pick of a unit goes to that team, anything else waits for every team, and quotas route nothing", () => {
    const off: DeskSetup = { ...READY, quotas: false };
    const b = requestsOf(
      readOf({
        requests: [
          ask("quota"),
          ask("unit", { choices: ["strike", "normal", unitValue("k-j1-r2")] }),
        ],
        quotas: [held(quota("KILO-4", "k-j1-r2"))],
      }),
      off,
      NOW,
    );
    expect(b.groups.map((g) => g.rows.map((r) => r.key))).toEqual([["quota"], ["unit"]]);
    const on = requestsOf(
      readOf({
        requests: [
          ask("quota"),
          ask("unit", { choices: ["strike", "normal", unitValue("k-j1-r2")] }),
        ],
        quotas: [held(quota("KILO-4", "k-j1-r2"))],
      }),
      READY,
      NOW,
    );
    // With quotas on, the asker's quota takes the first and, as the quota is on that very unit, the second too.
    expect(on.groups.map((g) => [g.heading, g.rows.map((r) => r.key)])).toEqual([
      ["With a team", ["quota", "unit"]],
    ]);
  });

  test("a quota counts the requests made before the request, today, whoever they asked (Routing.routeUntaken)", () => {
    const b = requestsOf(
      readOf({
        requests: [ask("a", { askedAt: NOW_S - 900 }), ask("b", { askedAt: NOW_S - 600 })],
        quotas: [held(quota("KILO-4", "k-j1-r2", { perDay: 1 }))],
      }),
      NO_SETUP,
      NOW,
    );
    // The first of the day is within the quota (with a team), the second is over it and goes to the HQ.
    expect(b.groups.map((g) => [g.heading, g.rows.map((r) => r.key)])).toEqual([
      [undefined, ["b"]],
      ["With a team", ["a"]],
    ]);
  });

  test("the day a quota counts in is the local day of now: yesterday's requests do not count", () => {
    // 0100 on 20 October in Helsinki; a request at 2350 on 19 October is yesterday's.
    const now = (TODAY + 3600) * 1000;
    const b = requestsOf(
      readOf({
        requests: [ask("y", { askedAt: TODAY - 600 }), ask("t", { askedAt: TODAY + 600 })],
        quotas: [
          held(
            quota("KILO-4", "k-j1-r2", {
              perDay: 1,
              start: TODAY - 7200,
              end: TODAY + 7200,
              modified: TODAY,
            }),
          ),
        ],
      }),
      NO_SETUP,
      now,
    );
    expect(b.groups.map((g) => [g.heading, g.rows.map((r) => r.key)])).toEqual([
      ["With a team", ["y", "t"]],
    ]);
  });

  test("a unit is shown by the setup's path, else Unit not known; a setup that is not ready knows none", () => {
    const read = readOf({
      requests: [ask("a")],
      marks: [mark("mark-a")],
      assignments: [held(assignment("a", "k-j1-r2"))],
    });
    const lead = (setup: DeskSetup) => text(rowsOf(requestsOf(read, setup, NOW))[0] as Row)[0];
    expect(lead(READY)).toBe("With 2R/1J, no plan yet");
    expect(lead({ ...READY, path: () => undefined })).toBe("With Unit not known, no plan yet");
    expect(lead({ ...READY, kind: "loading" })).toBe("With Unit not known, no plan yet");
    expect(lead({ ...READY, kind: "failed" })).toBe("With Unit not known, no plan yet");
    expect(lead(NO_SETUP)).toBe("With Unit not known, no plan yet");
  });

  test("a quota held by a platoon covers a request of its squad when the setup knows the chain; without a chain the HQ's list keeps it (Units.isAtOrUnder)", () => {
    const read = readOf({
      requests: [ask("a", { unit: "k-j1-r1" })],
      marks: [mark("mark-a")],
      quotas: [held(quota("k-j1", "k-j1-r2"))],
    });
    const headings = (setup: DeskSetup) =>
      requestsOf(read, setup, NOW).groups.map((group) => group.heading);
    expect(headings(CHAINED)).toEqual(["With a team"]);
    expect(text(rowsOf(requestsOf(read, CHAINED, NOW))[0] as Row)[0]).toBe(
      "With 2R/1J, no plan yet",
    );
    expect(headings(READY)).toEqual([undefined]);
    expect(headings(NO_SETUP)).toEqual([undefined]);
    // A setup that is not ready knows no chain, whatever it carries.
    expect(headings({ ...CHAINED, kind: "loading" })).toEqual([undefined]);
    expect(headings({ ...CHAINED, kind: "failed" })).toEqual([undefined]);
  });
});

// The open row, one test for each part: present under its condition, absent just outside it.

describe("the title and the flag", () => {
  test("the title is the mark's name when the mark is on the feed with a point (RequestsPage.titleOf)", () => {
    expect(rowFor({ name: "Drones: Hill" }).title).toBe("Bunker");
  });

  test("a mark with no point is not here: the title is the request's name, else the kind word", () => {
    const noPoint = [mark("mark-r1", { point: undefined })];
    expect(rowFor({ name: "Drones: Hill" }, { marks: noPoint }).title).toBe("Hill");
    expect(rowFor({ name: undefined }, { marks: noPoint }).title).toBe("Strike");
    expect(rowFor({ name: undefined, choices: ["recon"] }, { marks: noPoint }).title).toBe("Recon");
  });

  test("no mark on the feed: the request's name, else the kind word", () => {
    expect(rowFor({ name: "Drones: Hill" }, { marks: [] }).title).toBe("Hill");
    expect(rowFor({ name: undefined, area: true, choices: undefined }, { marks: [] }).title).toBe(
      "Recon",
    );
  });

  test("a mark that is here with a blank name: the request's name, else the request's id (the code, not the kind)", () => {
    const blank = [mark("mark-r1", { name: "  " })];
    expect(rowFor({ name: "Drones: Hill" }, { marks: blank }).title).toBe("Hill");
    expect(rowFor({ name: undefined }, { marks: blank }).title).toBe("r1");
    expect(
      rowFor({ name: undefined }, { marks: [mark("mark-r1", { name: undefined })] }).title,
    ).toBe("r1");
  });

  test("text from the wire is passed on as it is: markup stays text", () => {
    expect(
      rowFor({}, { marks: [mark("mark-r1", { name: "<b>Bunker</b> & <script>" })] }).title,
    ).toBe("<b>Bunker</b> & <script>");
  });

  test("High priority is a warning flag, Low priority dimmed, Normal none", () => {
    expect(rowFor({ choices: ["strike", "high"] }).flag).toEqual({
      text: "High priority",
      tone: "warning",
    });
    expect(rowFor({ choices: ["strike", "low"] }).flag).toEqual({
      text: "Low priority",
      tone: "dimmed",
    });
    expect(rowFor({ choices: ["strike", "normal"] }).flag).toBeUndefined();
  });
});

describe("the parts of an open row", () => {
  test("a row says the kind and who asked and when, and nothing else when all is well (RequestLineTest.aRowSaysTheKindAndWhoAskedAndWhenAndNothingElseWhenAllIsWell)", () => {
    const row = rowFor();
    expect(row.parts).toEqual([
      { text: "Strike", tone: "dimmed" },
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
    ]);
    expect(text(rowFor({ author: undefined }))).toEqual(["Strike", "asked at 1250"]);
    expect(row.parts.some((p) => p.tone === "warning")).toBe(false);
  });

  test("the day shows when the request was not asked today", () => {
    // 0100 on 20 October; asked at 2350 on 19 October.
    const row = rowFor({ askedAt: TODAY - 600 }, {}, { now: (TODAY + 3600) * 1000 });
    expect(text(row)).toContain("asked by KILO-4 at 19.10. 2350");
  });

  test("an area says so right after the kind (RequestLineTest.anAreaSaysSoRightAfterTheKind)", () => {
    expect(rowFor({ area: true, choices: ["recon"] }).parts).toEqual([
      { text: "Recon", tone: "dimmed" },
      { text: "area", tone: "dimmed" },
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
    ]);
    expect(text(rowFor({ area: false }))).not.toContain("area");
  });

  test("a mark not on the feed is the first warning part of a row that has a name (RequestLineTest.aMarkNotOnThisPhoneIsTheFirstAmberPartOfARowThatHasAName)", () => {
    expect(rowFor({}, { marks: [] }).parts).toEqual([
      { text: "Mark not on the feed", tone: "warning" },
      { text: "Strike", tone: "dimmed" },
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
    ]);
    expect(text(rowFor({ area: true, choices: ["recon"] }, { marks: [] }))).toEqual([
      "Area not on the feed",
      "Recon",
      "area",
      "asked by KILO-4 at 1250",
    ]);
    // A mark with no point is not on the feed either.
    expect(text(rowFor({}, { marks: [mark("mark-r1", { point: undefined })] }))[0]).toBe(
      "Mark not on the feed",
    );
    // A mark that is here says nothing.
    expect(text(rowFor())).not.toContain("Mark not on the feed");
  });

  test("a row with no name and no mark is titled with its kind, so the kind is left out and the mark comes after the time (RequestLineTest.aRowWithNoNameAndNoMarkIsTitledWithItsKind...)", () => {
    expect(rowFor({ name: undefined }, { marks: [] }).parts).toEqual([
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
      { text: "Mark not on the feed", tone: "warning" },
    ]);
    expect(
      text(rowFor({ name: undefined, area: true, choices: ["recon"] }, { marks: [] })),
    ).toEqual(["area", "asked by KILO-4 at 1250", "Area not on the feed"]);
    // A nameless request whose mark is here has a title of its own (the mark's): nothing is left out.
    expect(text(rowFor({ name: undefined }))).toEqual(["Strike", "asked by KILO-4 at 1250"]);
  });

  test("a row with another unit says With that unit in plain before the kind (RequestLineTest.aRowWithAnotherUnitSaysWithThatUnitInWhiteBeforeTheKind)", () => {
    const assigned = rowFor({}, { assignments: [held(assignment("r1", "k-j1-r1"))] });
    expect(assigned.parts).toEqual([
      { text: "With Unit not known, no plan yet", tone: "plain" },
      { text: "Strike", tone: "dimmed" },
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
    ]);
    // The unit asked, which the cards name, reads the same; here the setup names it.
    const asked = rowFor(
      { choices: ["strike", "normal", unitValue("k-j1-r1")] },
      { quotas: [held(quota("MIKE-1", "k-j1-r1"))] },
      { setup: { ...READY, path: (id) => (id === "k-j1-r1" ? "1R/1J" : undefined) } },
    );
    expect(asked.parts[0]).toEqual({ text: "With 1R/1J, no plan yet", tone: "plain" });
    expect(text(asked)).not.toContain("for Unit not known");
    // A row on the quota's unit says it too (the desk's addition: a phone's row of its own unit says nothing).
    const byQuota = rowFor({}, { quotas: [held(quota("KILO-4", "k-j1-r2"))] }, { setup: READY });
    expect(byQuota.parts[0]).toEqual({ text: "With 2R/1J, no plan yet", tone: "plain" });
  });

  test("a row asked of a unit the cards do not name says for Unit not known after the time (RequestLineTest.aRowAskedOfAnUnknownUnitSaysSoAfterTheTimeAndHasNoUnit)", () => {
    // The unit asked is nobody's the cards name: the row has no unit to be with, so it says no "With ..." part, only that
    // it was asked of an unknown one (RequestLine.parts: `(assigned?.to ?: asked)`, and `asked` is null).
    const unknown = rowFor({ choices: ["strike", "normal", unitValue("somewhere-else")] });
    expect(unknown.parts).toEqual([
      { text: "Strike", tone: "dimmed" },
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
      { text: "for Unit not known", tone: "dimmed" },
    ]);
    // It stays with a team, as the route is a pick of a unit.
    const read = readOf({
      requests: [ask("r1", { choices: ["strike", "normal", unitValue("somewhere-else")] })],
      marks: [mark("mark-r1")],
    });
    expect(requestsOf(read, READY, NOW).groups.map((g) => g.heading)).toEqual(["With a team"]);
    // A pick the cards do name says the unit and not "for Unit not known", with a setup that does not name it as well.
    const named = rowFor(
      { choices: ["strike", "normal", unitValue("k-j1-r1")] },
      { quotas: [held(quota("MIKE-1", "k-j1-r1"))] },
    );
    expect(text(named)).toEqual([
      "With Unit not known, no plan yet",
      "Strike",
      "asked by KILO-4 at 1250",
    ]);
    // Routes that are not a pick never say it.
    expect(text(rowFor({ choices: ["strike", "normal", "any"] }))).not.toContain(
      "for Unit not known",
    );
    expect(text(rowFor({ choices: ["strike", "normal", "hq"] }))).not.toContain(
      "for Unit not known",
    );
    expect(text(rowFor({}, { assignments: [held(assignment("r1"))] }))).not.toContain(
      "for Unit not known",
    );
    // The same id named twice is one unit.
    expect(
      text(
        rowFor(
          { choices: ["strike", "normal", unitValue("a-1")] },
          { quotas: [held(quota("MIKE-1", "a-1")), held(quota("MIKE-2", "a-1"))] },
        ),
      ),
    ).not.toContain("for Unit not known");
  });

  test("the lines of the phone that are about this phone are left out: who assigned it, where the mark lies", () => {
    const row = rowFor({}, { assignments: [held(assignment("r1", "k-j1-r2"))] });
    // The phone writes the distance with a no-break space before `km` (`away`: "%1$s&#160;km %2$s of you"): `\s` takes it.
    const away = /\skm\b/;
    expect(away.test("3.2\u00a0km NE of you")).toBe(true);
    expect(text(row).some((t) => t.startsWith("from ") || away.test(t))).toBe(false);
  });

  test("an old mark says when it was seen, in a warning, only when more than two minutes older than the request (RequestLineTest.anOldMarkSaysWhenItWasSeen...)", () => {
    const ts = NOW_S - 600;
    const seen = (placedAt: number) =>
      text(rowFor({ askedAt: ts }, { marks: [mark("mark-r1", { placedAt })] })).filter((t) =>
        t.startsWith("mark seen"),
      );
    expect(seen(ts)).toEqual([]);
    expect(seen(ts - 120)).toEqual([]);
    expect(seen(ts - 121)).toEqual(["mark seen 12 min ago"]);
    expect(seen(ts + 500)).toEqual([]);
    const row = rowFor({ askedAt: ts }, { marks: [mark("mark-r1", { placedAt: ts - 121 })] });
    expect(row.parts.find((p) => p.text.startsWith("mark seen"))?.tone).toBe("warning");
  });

  test("the lapse is said in the last twenty minutes and rounded up (RequestLineTest.theLapseIsSaidInTheLastTwentyMinutesAndRoundedUp)", () => {
    const lapses = (left: number) =>
      text(rowFor({ askedAt: NOW_S - (7200 - left) })).filter((t) => t.startsWith("lapses in"));
    expect(lapses(1200)).toEqual(["lapses in 20 min"]);
    expect(lapses(1141)).toEqual(["lapses in 20 min"]);
    expect(lapses(1140)).toEqual(["lapses in 19 min"]);
    expect(lapses(1080)).toEqual(["lapses in 18 min"]);
    expect(lapses(61)).toEqual(["lapses in 2 min"]);
    expect(lapses(60)).toEqual(["lapses in 1 min"]);
    expect(lapses(1)).toEqual(["lapses in 1 min"]);
    // Not in the 20 minutes before: nothing said.
    expect(lapses(1201)).toEqual([]);
    expect(lapses(7200)).toEqual([]);
    expect(rowFor({ askedAt: NOW_S - 6000 }).parts.at(-1)).toEqual({
      text: "lapses in 20 min",
      tone: "warning",
    });
  });

  test("a mission already on the mark is the last part, in a warning (RequestLineTest.aMissionAlreadyOnTheMarkIsTheLastPartInAmber)", () => {
    const row = rowFor(
      {},
      { missions: [held(mission(8, "exe", undefined, { target: "mark-r1" }))] },
    );
    expect(row.parts).toEqual([
      { text: "Strike", tone: "dimmed" },
      { text: "asked by KILO-4 at 1250", tone: "dimmed" },
      { text: "Strike 8 already on this target", tone: "warning" },
    ]);
  });

  test("busy: executing, or accepted with its window not ended more than 15 minutes ago; planned, landed and cancelled are not", () => {
    const busy = (state: MissionState, end = NOW_S + 3600) =>
      text(
        rowFor({}, { missions: [held(mission(8, state, undefined, { target: "mark-r1", end }))] }),
      ).some((t) => t.endsWith("already on this target"));
    expect(busy("exe", NOW_S - 100_000)).toBe(true);
    expect(busy("acc")).toBe(true);
    expect(busy("acc", NOW_S - 900)).toBe(true);
    expect(busy("acc", NOW_S - 901)).toBe(false);
    for (const state of ["plan", "exp", "lnd", "lost", "done", "abort", "cancel"] as const) {
      expect(busy(state), state).toBe(false);
    }
  });

  test("busy looks at the three newest missions on the target only (OnTarget.MAX)", () => {
    const flying = held(mission(1, "exe", undefined, { target: "mark-r1", modified: NOW_S - 100 }));
    const newer = [2, 3, 4].map((n) =>
      held(mission(n, "done", undefined, { target: "mark-r1", modified: NOW_S - 50 + n })),
    );
    expect(text(rowFor({}, { missions: [flying, ...newer.slice(0, 2)] }))).toContain(
      "Strike 1 already on this target",
    );
    expect(text(rowFor({}, { missions: [flying, ...newer] }))).not.toContain(
      "Strike 1 already on this target",
    );
  });

  test("a mission whose own target lies within 50 m of the mark is on it, one 51 m away is not (OnTarget.SAME_PLACE_M)", () => {
    const said = (metres: number) =>
      text(
        rowFor(
          {},
          {
            missions: [held(mission(8, "exe", undefined, { target: "other-mark" }))],
            marks: [mark("mark-r1"), mark("other-mark", { point: move(HERE, 90, metres) })],
          },
        ),
      ).includes("Strike 8 already on this target");
    expect(said(49)).toBe(true);
    expect(said(51)).toBe(false);
  });

  test("a mark that is not on the feed gives no place to be near: only a mission on the very target counts (UavOpsPlugin.busyOn: `at` is the mark's point)", () => {
    // The request's own point is HERE, and the other mark lies 30 m from it; the request's own mark is not on the feed.
    const near = mark("other-mark", { point: move(HERE, 0, 30) });
    const row = rowFor(
      {},
      { marks: [near], missions: [held(mission(8, "acc", undefined, { target: "other-mark" }))] },
    );
    expect(text(row)).not.toContain("Strike 8 already on this target");
    // A mission on the request's target itself counts without the mark.
    const same = rowFor(
      {},
      { marks: [], missions: [held(mission(8, "acc", undefined, { target: "mark-r1" }))] },
    );
    expect(text(same)).toContain("Strike 8 already on this target");
    // With the mark on the feed its own point is the place, not the request's.
    const elsewhere = mark("mark-r1", { point: move(HERE, 0, 500) });
    const moved = rowFor(
      {},
      {
        marks: [elsewhere, near],
        missions: [held(mission(8, "acc", undefined, { target: "other-mark" }))],
      },
    );
    expect(text(moved)).not.toContain("Strike 8 already on this target");
    const together = mark("mark-r1", { point: move(HERE, 0, 500) });
    const closeBy = mark("other-mark", { point: move(HERE, 0, 530) });
    expect(
      text(
        rowFor(
          {},
          {
            marks: [together, closeBy],
            missions: [held(mission(8, "acc", undefined, { target: "other-mark" }))],
          },
        ),
      ),
    ).toContain("Strike 8 already on this target");
  });

  test("an answer that rejected the request is the row's first part, in a warning, as it was received", () => {
    const row = rowFor({}, { answers: [answer("r1", "rej", "Declined: weather")] });
    expect(row.parts[0]).toEqual({ text: "Declined: weather", tone: "warning" });
    // It replaces nothing else.
    expect(text(row).slice(1)).toEqual(["Strike", "asked by KILO-4 at 1250"]);
    // With several, the one with the latest CoT time (the first of equals).
    const several = rowFor(
      {},
      {
        answers: [
          answer("r1", "rej", "Declined: range", NOW - 5000),
          answer("r1", "rej", "Declined: busy", NOW - 1000),
          answer("r1", "rej", "Declined: other", NOW - 3000),
        ],
      },
    );
    expect(several.parts[0]?.text).toBe("Declined: busy");
    const tie = rowFor(
      {},
      { answers: [answer("r1", "rej", "Declined: range"), answer("r1", "rej", "Declined: busy")] },
    );
    expect(tie.parts[0]?.text).toBe("Declined: range");
    // Another state, another request's answer: nothing.
    const none = rowFor(
      {},
      {
        answers: [
          answer("r1", "acc", "Planned: Strike 7, 1410"),
          answer("r2", "rej", "Declined: weather"),
          answer("r1", "rcv", "Assigned 2R/1J"),
          answer("r1", "don", "Hit"),
        ],
      },
    );
    expect(text(none)).toEqual(["Strike", "asked by KILO-4 at 1250"]);
  });

  test("the parts come in the order of the design (RequestLineTest.aRowSaysItsPartsInTheOrderOfTheDesign)", () => {
    const ts = NOW_S - 6000;
    const read = {
      marks: [],
      assignments: [held(assignment("r1", "k-j1-r1"))],
      answers: [answer("r1", "rej", "Declined: weather")],
      missions: [held(mission(8, "exe", undefined, { target: "mark-r1" }))],
    };
    // The mark is not on the feed and was placed 400 s before the request; it lapses in 20 minutes.
    const late = { askedAt: ts, area: true, choices: ["strike"] };
    expect(rowFor(late, { ...read, marks: [] }).parts).toEqual([
      { text: "Declined: weather", tone: "warning" },
      { text: "Area not on the feed", tone: "warning" },
      { text: "With Unit not known, no plan yet", tone: "plain" },
      { text: "Strike", tone: "dimmed" },
      { text: "area", tone: "dimmed" },
      { text: "asked by KILO-4 at 1120", tone: "dimmed" },
      { text: "lapses in 20 min", tone: "warning" },
      { text: "Strike 8 already on this target", tone: "warning" },
    ]);
    // With an old mark on the feed and a pick the cards do not name, every other part shows in its place.
    const full = rowFor(
      { askedAt: ts, area: true, choices: ["strike", "normal", unitValue("somewhere-else")] },
      {
        answers: read.answers,
        missions: read.missions,
        marks: [mark("mark-r1", { placedAt: ts - 400 })],
      },
    );
    expect(text(full)).toEqual([
      "Declined: weather",
      "Strike",
      "area",
      "asked by KILO-4 at 1120",
      "for Unit not known",
      "mark seen 1 h ago",
      "lapses in 20 min",
      "Strike 8 already on this target",
    ]);
  });

  test("the tones: a warning for what needs a look, plain for the unit, dimmed for the rest (RequestLineTest.theColoursAre...)", () => {
    const ts = NOW_S - (7200 - 60);
    const row = rowFor(
      { askedAt: ts },
      {
        marks: [],
        assignments: [held(assignment("r1", "k-j1-r1"))],
        missions: [held(mission(8, "acc", undefined, { target: "mark-r1" }))],
      },
    );
    const tone = (prefix: string) => row.parts.find((p) => p.text.startsWith(prefix))?.tone;
    expect(tone("Mark not")).toBe("warning");
    expect(tone("With ")).toBe("plain");
    expect(tone("Strike")).toBe("dimmed");
    expect(tone("asked by")).toBe("dimmed");
    expect(tone("lapses in")).toBe("warning");
    expect(tone("Strike 8")).toBe("warning");
    expect(row.parts.filter((p) => p.tone === "warning")).toHaveLength(3);
  });
});

// The taken row.

describe("the parts of a taken row", () => {
  const taken = (over: Partial<UavopsMission> = {}, read: Partial<Read> = {}, setup = NO_SETUP) =>
    rowFor({}, { missions: [held(mission(7, "acc", "r1", over))], ...read }, { setup });

  test("a taken row reads the mission, the state, the result, who observed it and the team's path (RequestsPage.takenRow)", () => {
    const row = taken(
      { state: "lnd", result: "hit", source: "obs", observer: "KOIRA12", team: "1j-2" },
      {},
      READY,
    );
    expect(row.title).toBe("Bunker");
    expect(row.flag).toBeUndefined();
    expect(row.parts).toEqual([
      { text: "Strike 7", tone: "dimmed" },
      { text: "Landed", tone: "plain" },
      { text: "Hit", tone: "dimmed" },
      { text: "observed by KOIRA12", tone: "dimmed" },
      { text: "2R/1J", tone: "dimmed" },
    ]);
  });

  test("every part has its condition: no result, no observer unless the source is an observer, no team", () => {
    expect(taken().parts).toEqual([
      { text: "Strike 7", tone: "dimmed" },
      { text: "Accepted", tone: "plain" },
    ]);
    expect(text(taken({ observer: "KOIRA12", source: "rep" }))).not.toContain(
      "observed by KOIRA12",
    );
    expect(text(taken({ observer: "KOIRA12", source: "asm" }))).not.toContain(
      "observed by KOIRA12",
    );
    expect(
      text(taken({ observer: undefined, source: "obs" })).some((t) => t.startsWith("observed")),
    ).toBe(false);
    expect(text(taken({ result: "full" }))).toContain("Done as planned");
    expect(text(taken({ state: "exe" }))).toContain("Flying");
  });

  test("a team the setup does not know reads Unit not known", () => {
    expect(text(taken({ team: "1j-2" }))).toContain("Unit not known");
    expect(text(taken({ team: "9z" }, {}, READY))).toContain("Unit not known");
  });

  test("the mark that is not on the feed is said for a request with no name only", () => {
    const gone = (name: string | undefined) =>
      rowFor({ name }, { marks: [], missions: [held(mission(7, "acc", "r1"))] });
    expect(text(gone(undefined))).toEqual(["Strike 7", "Accepted", "Mark not on the feed"]);
    expect(gone(undefined).title).toBe("Strike");
    expect(text(gone("Drones: Hill"))).toEqual(["Strike 7", "Accepted"]);
    expect(gone("Drones: Hill").title).toBe("Hill");
    const area = rowFor(
      { name: undefined, area: true },
      { marks: [], missions: [held(mission(7, "acc", "r1"))] },
    );
    expect(text(area)).toContain("Area not on the feed");
  });

  test("the mission is the newest change among those that took the request", () => {
    const row = rowFor(
      {},
      {
        missions: [
          held(mission(1, "plan", "r1", { modified: NOW_S - 100 })),
          held(mission(2, "exe", "r1", { modified: NOW_S })),
          held(mission(3, "cancel", "r1", { modified: NOW_S + 100 })),
        ],
      },
    );
    expect(text(row).slice(0, 2)).toEqual(["Strike 2", "Flying"]);
  });

  test("a taken row has no declined line and no lapse warning", () => {
    const row = rowFor(
      { askedAt: NOW_S - 7000 },
      {
        missions: [held(mission(7, "acc", "r1"))],
        answers: [answer("r1", "rej", "Declined: weather")],
      },
    );
    expect(text(row)).toEqual(["Strike 7", "Accepted"]);
  });
});

// The board of requests, whole.

describe("the requests board end to end", () => {
  const world = (): Read =>
    readOf({
      requests: [
        // Waits: asked 1255, High, a recon, the asker holds no quota.
        ask("rw", {
          target: "m-w",
          choices: ["recon", "high"],
          askedAt: NOW_S - 300,
          name: "Drones: Bunker",
        }),
        // Declined by ODMain's answer and still waiting: asked 1235 by another soldier.
        ask("rd", {
          target: "m-d",
          askedAt: NOW_S - 1500,
          author: { callsign: "MIKE-1" },
          name: "Drones: Foxhole",
        }),
        // Assigned to 2R/1J by TOC-1, asked 1230, Low.
        ask("ra", {
          target: "m-a",
          choices: ["strike", "low"],
          askedAt: NOW_S - 1800,
          name: "Drones: Truck column",
        }),
        // Taken by Strike 7, asked 1245.
        ask("rt", { target: "m-t", askedAt: NOW_S - 900, name: "Drones: Depot" }),
        // Lapsed: asked 1100, two hours ago.
        ask("rl", { target: "m-l", askedAt: NOW_S - 7200, name: "Drones: Hill" }),
        // Addressed to another plugin.
        ask("rx", { target: "m-x", provider: "fi.example.other.plugin" }),
      ],
      answers: [answer("rd", "rej", "Declined: weather"), answer("rw", "rcv", "Received")],
      // Each mark is a kilometre from the next, and was placed when its request was asked.
      marks: [
        mark("m-w", { name: "Bunker", point: HERE, placedAt: NOW_S - 300 }),
        mark("m-d", { name: "Foxhole", point: move(HERE, 0, 1000), placedAt: NOW_S - 1500 }),
        mark("m-a", { name: "Truck column", point: move(HERE, 0, 2000), placedAt: NOW_S - 1800 }),
        mark("m-t", { name: "Depot", point: move(HERE, 0, 3000), placedAt: NOW_S - 900 }),
      ],
      assignments: [held(assignment("ra", "1j-2"))],
      missions: [held(mission(7, "acc", "rt", { team: "1j-2", target: "m-t" }))],
    });

  const expected = (unit: string): Board["requests"] => ({
    waiting: 2,
    groups: [
      {
        rows: [
          {
            key: "rw",
            title: "Bunker",
            flag: { text: "High priority", tone: "warning" },
            parts: [
              { text: "Recon", tone: "dimmed" },
              { text: "asked by KILO-4 at 1255", tone: "dimmed" },
            ],
          },
          {
            key: "rd",
            title: "Foxhole",
            parts: [
              { text: "Declined: weather", tone: "warning" },
              { text: "Strike", tone: "dimmed" },
              { text: "asked by MIKE-1 at 1235", tone: "dimmed" },
            ],
          },
        ],
      },
      {
        heading: "With a team",
        rows: [
          {
            key: "ra",
            title: "Truck column",
            flag: { text: "Low priority", tone: "dimmed" },
            parts: [
              { text: `With ${unit}, no plan yet`, tone: "plain" },
              { text: "Strike", tone: "dimmed" },
              { text: "asked by KILO-4 at 1230", tone: "dimmed" },
            ],
          },
        ],
      },
      {
        rows: [
          {
            key: "rt",
            title: "Depot",
            parts: [
              { text: "Strike 7", tone: "dimmed" },
              { text: "Accepted", tone: "plain" },
              { text: unit, tone: "dimmed" },
            ],
          },
        ],
      },
    ],
    empty: "No requests now. A request shows here for two hours after it is asked.",
  });

  test("a waiting, a declined, an assigned, a taken and a lapsed request, with the setup not ready", () => {
    expect(requestsOf(world(), NO_SETUP, NOW)).toEqual(expected("Unit not known"));
  });

  test("the same with a ready setup that names the unit", () => {
    expect(requestsOf(world(), READY, NOW)).toEqual(expected("2R/1J"));
  });

  test("nothing on the feeds: no group and the empty text", () => {
    expect(requestsOf(readOf(), NO_SETUP, NOW)).toEqual({
      waiting: 0,
      groups: [],
      empty: "No requests now. A request shows here for two hours after it is asked.",
    });
  });

  test("the read items are not changed", () => {
    const read = world();
    const before = JSON.stringify(read);
    requestsOf(read, READY, NOW);
    expect(JSON.stringify(read)).toBe(before);
  });
});

describe("a change stamped ahead of the clock (UavopsDetail: mod <= now + CardMod.AHEAD_S)", () => {
  const HOUR = 3600;
  /** The board of one request, with the cards in `over`; its rows are in the heading-less group while it waits. */
  const waiting = (over: Partial<Read>): number =>
    requestsOf(readOf({ requests: [ask("r1")], marks: [mark("mark-r1")], ...over }), NO_SETUP, NOW)
      .waiting;

  test("a mission more than an hour ahead does not take the request; one at the hour does", () => {
    const ahead = (seconds: number): Partial<Read> => ({
      missions: [held(mission(1, "exe", "r1", { modified: NOW_S + seconds }))],
    });
    expect(waiting(ahead(HOUR + 1))).toBe(1);
    expect(waiting(ahead(HOUR))).toBe(0);
  });

  test("an assignment more than an hour ahead does not send the request to a team; one at the hour does", () => {
    const ahead = (seconds: number): Partial<Read> => ({
      assignments: [held(assignment("r1", "k-j1-r2", { modified: NOW_S + seconds }))],
    });
    expect(waiting(ahead(HOUR + 1))).toBe(1);
    expect(waiting(ahead(HOUR))).toBe(0);
  });

  test("a quota more than an hour ahead does not route the request; one at the hour does", () => {
    const ahead = (seconds: number): Partial<Read> => ({
      quotas: [held(quota("KILO-4", "k-j1-r2", { modified: NOW_S + seconds }))],
    });
    expect(waiting(ahead(HOUR + 1))).toBe(1);
    expect(waiting(ahead(HOUR))).toBe(0);
  });
});

describe("a team's Decline (a decline card: Routing.routeUntaken, Inboxes.of, RequestLine.parts)", () => {
  const DAY_S = 86_400;
  const HOUR = 3600;
  const UNIT = "k-j1-r2";
  /** The request asked of `UNIT` by name (`x`'s third value): with no quota on it, it goes straight there. */
  const asked = fire("r1", { who: { kind: "unit", value: unitValue(UNIT) } });
  const DECLINED = { kind: "declined", on: UNIT, reason: "busy", ended: false } as const;

  describe("the route", () => {
    test("a request asked of the unit that declined it is declined, and waits for the HQ with quotas on", () => {
      expect(route(asked, { declines: [decline("r1")] })).toEqual(DECLINED);
    });

    test("with quotas off the Decline ended it: the asker was told too", () => {
      expect(route(asked, { quotasOn: false, declines: [decline("r1")] })).toEqual({
        ...DECLINED,
        ended: true,
      });
    });

    test("a card names its reason as it came", () => {
      for (const reason of ["wx", "range", "eq", "busy", "other"] as const) {
        expect(route(asked, { declines: [decline("r1", UNIT, { reason })] })).toMatchObject({
          kind: "declined",
          reason,
        });
      }
    });

    test("a card from another unit, or for another request, is ignored", () => {
      const team = toTeam(UNIT);
      expect(route(asked, { declines: [decline("r1", "k-j1-r3")] })).toEqual(team);
      expect(route(asked, { declines: [decline("r2")] })).toEqual(team);
      // A unit with no value in the picks cannot be the one asked.
      expect(route(asked, { declines: [decline("r1")], values: new Map() })).toEqual(team);
    });

    test("a card changes no route but a team's or an assignment's", () => {
      const hq = fire("r1", { who: { kind: "hq" } });
      expect(route(hq, { declines: [decline("r1")] })).toEqual({ kind: "hq", why: "picked" });
      const any = fire("r1", { who: { kind: "any" } });
      expect(route(any, { declines: [decline("r1")] })).toEqual({ kind: "teams" });
      const q = quota("KILO-4", UNIT);
      expect(route(fire("r1"), { quotas: [q], declines: [decline("r1")] })).toEqual({
        kind: "quota",
        on: UNIT,
        quota: q,
      });
    });

    test("the newest card wins", () => {
      const older = decline("r1", UNIT, { reason: "wx", modified: NOW_S - 60 });
      const newer = decline("r1", UNIT, { reason: "range", modified: NOW_S - 30 });
      expect(route(asked, { declines: [older, newer] })).toMatchObject({ reason: "range" });
      expect(route(asked, { declines: [newer, older] })).toMatchObject({ reason: "range" });
    });

    test("a card newer than the assignment to the unit declines it, and says who assigned it", () => {
      const given = assignment("r1", UNIT, { by: "TOC-1J", modified: NOW_S - 60 });
      expect(route(asked, { assignments: [given], declines: [decline("r1")] })).toEqual({
        ...DECLINED,
        by: "TOC-1J",
      });
      expect(
        route(asked, {
          quotasOn: false,
          assignments: [given],
          declines: [decline("r1")],
        }),
      ).toEqual({ ...DECLINED, by: "TOC-1J", ended: true });
    });

    test("a card that is not newer than the assignment to the unit is ignored: it was given back", () => {
      const to = { kind: "assigned", to: UNIT, by: "TOC-1J" };
      expect(
        route(asked, {
          assignments: [assignment("r1", UNIT, { modified: NOW_S })],
          declines: [decline("r1", UNIT, { modified: NOW_S })],
        }),
      ).toEqual(to);
      expect(
        route(asked, {
          assignments: [assignment("r1", UNIT, { modified: NOW_S + 60 })],
          declines: [decline("r1", UNIT, { modified: NOW_S })],
        }),
      ).toEqual(to);
    });

    test("a card from a unit the request is assigned to no longer is ignored", () => {
      expect(
        route(asked, {
          assignments: [assignment("r1", "k-j1-r3", { modified: NOW_S - 60 })],
          declines: [decline("r1")],
        }),
      ).toEqual({ kind: "assigned", to: "k-j1-r3", by: "TOC-1J" });
      // The newest assignment is the one that counts, not an older one to the unit.
      expect(
        route(asked, {
          assignments: [
            assignment("r1", UNIT, { modified: NOW_S - 120 }),
            assignment("r1", "k-j1-r3", { modified: NOW_S - 60 }),
          ],
          declines: [decline("r1")],
        }),
      ).toMatchObject({ kind: "assigned", to: "k-j1-r3" });
    });

    test("a card does not hold against an assignment to another unit when the asked unit declined it", () => {
      expect(
        route(asked, {
          assignments: [assignment("r1", "k-j1-r3", { modified: NOW_S - 60 })],
          declines: [decline("r1", UNIT, { modified: NOW_S })],
        }),
      ).toMatchObject({ kind: "assigned", to: "k-j1-r3" });
    });

    test("a mission that took the request leaves the card unread; a cancelled or aborted one does not", () => {
      const cards = [decline("r1")];
      expect(route(asked, { declines: cards, missions: [mission(1, "exe", "r1")] }).kind).toBe(
        "taken",
      );
      expect(
        route(asked, {
          declines: cards,
          missions: [mission(1, "cancel", "r1"), mission(2, "abort", "r1")],
        }),
      ).toEqual(DECLINED);
    });

    test("routeUntaken gives the same route", () => {
      const r = fire("r1", { who: { kind: "unit", value: unitValue(UNIT) } });
      expect(routeUntaken(r, sceneOf({ requests: [r], declines: [decline("r1")] }))).toEqual(
        DECLINED,
      );
    });
  });

  describe("on the board", () => {
    const board = (read: Partial<Read>, setup: DeskSetup = READY): Board["requests"] =>
      requestsOf(
        readOf({
          requests: [ask("r1", { choices: ["strike", "normal", unitValue(UNIT)] })],
          marks: [mark("mark-r1")],
          ...read,
        }),
        setup,
        NOW,
      );
    const lines = (b: Board["requests"]) =>
      b.groups.map((g) => [g.heading, g.rows.map((r) => r.key)]);
    const said = (b: Board["requests"]) => rowsOf(b).flatMap(text);
    const DECLINED_BY = { text: "Declined by 2R/1J: busy", tone: "warning" };

    test("quotas on: the row waits for the HQ, amber, and is counted", () => {
      const b = board({ declines: [held(decline("r1"))] });
      expect(b.waiting).toBe(1);
      expect(lines(b)).toEqual([[undefined, ["r1"]]]);
      expect(rowsOf(b)[0]?.parts).toEqual([
        DECLINED_BY,
        { text: "Strike", tone: "dimmed" },
        { text: "asked by KILO-4 at 1250", tone: "dimmed" },
      ]);
    });

    test("quotas off: the row is with a team, ended, and not counted", () => {
      const b = board({ declines: [held(decline("r1"))] }, { ...READY, quotas: false });
      expect(b.waiting).toBe(0);
      expect(lines(b)).toEqual([["With a team", ["r1"]]]);
      expect(rowsOf(b)[0]?.parts[0]).toEqual(DECLINED_BY);
    });

    test("the reason is said in lower case, and the unit as the setup names it", () => {
      const words = (reason: UavopsDecline["reason"], setup: DeskSetup = READY) =>
        said(board({ declines: [held(decline("r1", UNIT, { reason }))] }, setup))[0];
      expect(words("wx")).toBe("Declined by 2R/1J: weather");
      expect(words("range")).toBe("Declined by 2R/1J: range");
      expect(words("eq")).toBe("Declined by 2R/1J: equipment");
      expect(words("other")).toBe("Declined by 2R/1J: other");
      expect(words("busy", NO_SETUP)).toBe("Declined by Unit not known: busy");
    });

    test("a card from another unit is ignored: the request stays with the team asked", () => {
      const b = board({ declines: [held(decline("r1", "k-j1-r3"))] });
      expect(b.waiting).toBe(0);
      expect(lines(b)).toEqual([["With a team", ["r1"]]]);
      expect(said(b).filter((t) => t.startsWith("Declined"))).toEqual([]);
    });

    test("assigned to the card's unit, and the card is newer: the row says it was declined, with no unit part", () => {
      const b = board({
        assignments: [held(assignment("r1", UNIT, { modified: NOW_S - 60 }))],
        declines: [held(decline("r1"))],
      });
      expect(b.waiting).toBe(1);
      expect(lines(b)).toEqual([[undefined, ["r1"]]]);
      expect(rowsOf(b)[0]?.parts[0]).toEqual(DECLINED_BY);
      expect(said(b).filter((t) => t.startsWith("With"))).toEqual([]);
    });

    test("assigned to the card's unit with a mod equal to or greater than the card's: it stays assigned", () => {
      for (const modified of [NOW_S, NOW_S + 60]) {
        const b = board({
          assignments: [held(assignment("r1", UNIT, { modified }))],
          declines: [held(decline("r1"))],
        });
        expect(b.waiting, String(modified)).toBe(0);
        expect(lines(b)).toEqual([["With a team", ["r1"]]]);
        expect(text(rowsOf(b)[0] as Row)[0]).toBe("With 2R/1J, no plan yet");
      }
    });

    test("assigned to another unit: it stays assigned there", () => {
      const b = board({
        assignments: [held(assignment("r1", "k-j1-r3", { modified: NOW_S - 60 }))],
        declines: [held(decline("r1"))],
      });
      expect(b.waiting).toBe(0);
      expect(lines(b)).toEqual([["With a team", ["r1"]]]);
      expect(said(b).filter((t) => t.startsWith("Declined"))).toEqual([]);
    });

    test("a mission that takes it gives the taken row, with no Decline on it, whatever the setting", () => {
      for (const setup of [READY, { ...READY, quotas: false }]) {
        const b = board(
          {
            declines: [held(decline("r1"))],
            missions: [held(mission(3, "exe", "r1", { team: UNIT }))],
          },
          setup,
        );
        expect(b.waiting).toBe(0);
        expect(text(rowsOf(b)[0] as Row).slice(0, 2)).toEqual(["Strike 3", "Flying"]);
        expect(said(b).filter((t) => t.startsWith("Declined"))).toEqual([]);
      }
    });

    test("a card is kept two days after its mod, and no longer", () => {
      const at = (modified: number) =>
        board({ declines: [held(decline("r1", UNIT, { modified }))] });
      expect(at(NOW_S - 2 * DAY_S).waiting).toBe(1);
      expect(at(NOW_S - 2 * DAY_S - 1).waiting).toBe(0);
      expect(said(at(NOW_S - 2 * DAY_S - 1)).filter((t) => t.startsWith("Declined"))).toEqual([]);
    });

    test("a card whose mod is more than an hour ahead of the clock is ignored; one at the hour is read", () => {
      const at = (modified: number) =>
        board({ declines: [held(decline("r1", UNIT, { modified }))] });
      expect(at(NOW_S + HOUR + 1).waiting).toBe(0);
      expect(at(NOW_S + HOUR).waiting).toBe(1);
    });
  });
});

describe("a feed of many cards and requests", () => {
  // Reading a pick looks up the units the cards name: the board indexes them once for the whole board, not once for each
  // request. The hashing is `readFeeds`'s, so the picks here come ready.
  const CARDS = 3000;
  const ASKS = 300;
  const feed = (): Read =>
    readOf({
      requests: Array.from({ length: ASKS }, (_, i) =>
        ask(`r${i}`, {
          // Half ask a unit that a card names, half one that nobody names.
          choices: ["strike", "normal", unitValue(i % 2 === 0 ? `unit-${i % 50}` : `nobody-${i}`)],
        }),
      ),
      assignments: Array.from({ length: CARDS }, (_, i) =>
        held(assignment(`old-${i}`, `unit-${i}`, { modified: NOW_S - 3600 })),
      ),
    });

  test("reads every pick against the cards in well under a second", () => {
    const read = feed();
    const before = performance.now();
    const board = requestsOf(read, NO_SETUP, NOW);
    const took = performance.now() - before;
    expect(took).toBeLessThan(1000);
    const rows = rowsOf(board);
    expect(rows).toHaveLength(ASKS);
    // The picks the cards name read as that unit, the others say they were asked of one not known.
    expect(rows.filter((row) => text(row).includes("for Unit not known"))).toHaveLength(ASKS / 2);
    expect(
      rows.filter((row) => text(row).includes("With Unit not known, no plan yet")),
    ).toHaveLength(ASKS / 2);
  });

  test("indexes the unit each quota is on once, not once for each request", () => {
    // The asker holds a quota on every one of these units, and asks a unit that none of them is on, so each request is
    // matched against every quota's unit.
    const quotas = Array.from({ length: 1000 }, (_, i) =>
      held(quota("KILO-4", `unit-${i}`, { modified: NOW_S - i })),
    );
    const read = readOf({
      requests: Array.from({ length: 500 }, (_, i) =>
        ask(`r${i}`, { choices: ["strike", "normal", unitValue(`nobody-${i}`)] }),
      ),
      quotas,
    });
    const before = performance.now();
    const board = requestsOf(read, NO_SETUP, NOW);
    const took = performance.now() - before;
    expect(took).toBeLessThan(300);
    expect(rowsOf(board)).toHaveLength(500);
  });
});
