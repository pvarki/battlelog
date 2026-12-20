// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 in December.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { TakItem } from "../../../tak/cot.ts";
import type { Corridor } from "../../../tak/protocol/corridor-card.ts";
import type { OdmainMark, OdmainRequest } from "../wire/odmain.ts";
import type { UavopsMission, UavopsQuota } from "../wire/uavops.ts";
import { boardOf } from "./board.ts";
import { type Fact, itemFacts, missionFacts, type Opened } from "./facts.ts";
import type { Held, Read } from "./read.ts";
import { type DeskSetup, NO_SETUP } from "./setup.ts";

const sec = (iso: string): number => Date.parse(iso) / 1000;

// Friday 18 December 2026, 14:00 in Helsinki.
const NOW = Date.parse("2026-12-18T14:00:00+02:00");
const NOW_S = NOW / 1000;
const UAVOPS = "fi.opendefence.atak.uavops";

const uidOf = (n: number): string => `uavops.${n.toString(16).padStart(32, "0")}`;
const corridorUid = (n: number): string => `uavops.cor.${n.toString(16).padStart(32, "0")}`;

const MISSION = uidOf(4);
const CORRIDOR = corridorUid(1);
// The first 32 hex of the SHA-256 of `KILO-4|1j-2`: the uid of the quota of KILO-4 on 1j-2.
const QUOTA = "uavops.quo.5e676c1dc2ea6269dae2717474b9bf9e";

/** A mission with only what the reader requires: today 1000 to 1100, Done, nothing else. */
const bare = (over: Partial<UavopsMission> = {}): UavopsMission => ({
  k: "mis",
  uid: MISSION,
  points: [],
  number: 4,
  kind: "recon",
  state: "done",
  start: sec("2026-12-18T10:00:00+02:00"),
  end: sec("2026-12-18T11:00:00+02:00"),
  modified: sec("2026-12-18T11:05:00+02:00"),
  priority: "normal",
  ...over,
});

/** A mission that holds every value a fact is made of, and two the desk shows no fact for. */
const full = (over: Partial<UavopsMission> = {}): UavopsMission =>
  bare({
    team: "1j-2",
    altitude: 120,
    corridor: CORRIDOR,
    requestId: "REQ00001",
    requester: "ALPHA-1",
    result: "full",
    comment: "Two trucks under nets by the barn",
    drone: "wing_eo",
    weather: "go",
    ...over,
  });

type CorridorOver = Partial<Corridor> & { name?: string; uid?: string };

/** An item of the drone feed that BattleOps's corridor reader took for a corridor: open from an hour ago to an hour on. */
const corridor = ({ name = "Lehto", uid = CORRIDOR, ...over }: CorridorOver = {}): TakItem => ({
  uid,
  type: "u-d-f",
  callsign: name,
  time: NOW,
  stale: NOW + 1,
  geometry: { type: "Polygon", coordinates: [] },
  event: {} as TakItem["event"],
  corridor: {
    unit: "1j-2",
    t0: NOW_S - 3600,
    t1: NOW_S + 3600,
    by: "HQ-1",
    mod: NOW_S,
    type: "air",
    ...over,
  },
});

const quota = (over: Partial<UavopsQuota> = {}): Held<UavopsQuota> => ({
  item: {
    k: "quo",
    uid: QUOTA,
    to: "KILO-4",
    on: "1j-2",
    perDay: 3,
    start: NOW_S - 8 * 3600,
    end: NOW_S + 4 * 3600,
    by: "HQ-1",
    modified: NOW_S - 8 * 3600,
    ...over,
  },
  time: NOW,
  type: "b-m-p-s-m",
});

const request = (over: Partial<OdmainRequest> = {}, time = NOW - 600_000): Held<OdmainRequest> => ({
  item: {
    k: "req",
    uid: "odmain-req-REQ00001",
    id: "REQ00001",
    topic: "fires",
    target: "odmain-mark",
    area: false,
    provider: UAVOPS,
    askedAt: sec("2026-12-18T04:51:00+02:00"),
    ...over,
  },
  time,
  type: "b-m-p-s-m",
});

const held = (item: UavopsMission): Held<UavopsMission> => ({ item, time: NOW, type: "b-m-r" });

const readOf = (part: Partial<Read> & { mission?: UavopsMission }): Read => {
  const { mission, ...rest } = part;
  return {
    requests: [],
    answers: [],
    marks: [],
    missions: mission === undefined ? [] : [held(mission)],
    corridors: [],
    quotas: [],
    assignments: [],
    declines: [],
    picks: new Map(),
    ...rest,
  };
};

const READY: DeskSetup = {
  kind: "ready",
  path: (id) => ({ "1j-2": "2R/1J" })[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

/** The facts of a mission, the board built from the same reading. */
const factsOf = (
  read: Read,
  { uid = MISSION, setup = NO_SETUP, now = NOW } = {},
): ReturnType<typeof missionFacts> =>
  missionFacts(boardOf(read, setup, now), read, setup, uid, now);

/** What the facts of a mission say, as label and text. */
const said = (
  mission: UavopsMission,
  over: Partial<Read> = {},
  setup: DeskSetup = NO_SETUP,
): Fact[] => factsOf(readOf({ mission, ...over }), { setup })?.facts ?? [];

const labels = (facts: Fact[]): string[] => facts.map(({ label }) => label);

describe("a full mission", () => {
  test("says every fact with its words, in the panel's order", () => {
    expect(said(full(), { corridors: [corridor()], requests: [request()] }, READY)).toEqual([
      { label: "State", text: "Done" },
      { label: "Team", text: "2R/1J" },
      { label: "Window", text: "1000 to 1100" },
      { label: "Height", text: "120 m" },
      { label: "Corridor", text: "Lehto" },
      { label: "Asked by", text: "ALPHA-1 at 0451" },
      { label: "Result", text: "Done as planned" },
      { label: "Comment", text: "Two trucks under nets by the barn" },
    ]);
  });

  test("has no fact for the drone type and none for the weather verdict", () => {
    const facts = said(full(), { corridors: [corridor()], requests: [request()] }, READY);
    expect(labels(facts)).not.toContain("Drone");
    expect(labels(facts)).not.toContain("Weather");
    const text = facts.map(({ text }) => text).join(" ");
    expect(text).not.toContain("wing_eo");
    expect(text).not.toMatch(/\bgo\b/);
  });

  test("a team the setup does not know reads Unit not known, as the row writes it", () => {
    expect(said(full())[1]).toEqual({ label: "Team", text: "Unit not known" });
  });

  test("carries the item's uid and the time of its copy", () => {
    const facts = factsOf(readOf({ mission: full() }));
    expect(facts?.uid).toBe(MISSION);
    expect(facts?.modified).toBe(sec("2026-12-18T11:05:00+02:00"));
  });

  test("holds the kind, a title, the uid, the time and the facts, no lead and no copy of the row's line", () => {
    const facts = factsOf(readOf({ mission: full() }));
    expect(Object.keys(facts ?? {}).sort()).toEqual(["facts", "kind", "modified", "title", "uid"]);
    expect(facts?.kind).toBe("mission");
  });
});

describe("the State fact", () => {
  const stateOf = (state: UavopsMission["state"]): string | undefined =>
    said(full({ state, end: NOW_S + 3600 })).find(({ label }) => label === "State")?.text;

  test("is the state's word", () => {
    expect(stateOf("plan")).toBe("Planned");
    expect(stateOf("acc")).toBe("Accepted");
    expect(stateOf("exe")).toBe("Flying");
    expect(stateOf("lnd")).toBe("Landed");
    expect(stateOf("done")).toBe("Done");
    expect(stateOf("abort")).toBe("Aborted");
  });

  test("comes first, and is there for a mission that holds nothing else", () => {
    expect(labels(said(full()))[0]).toBe("State");
    expect(said(bare())[0]).toEqual({ label: "State", text: "Done" });
  });

  test("says the state with no result in it, which the Result fact holds", () => {
    const facts = said(full({ state: "lnd", result: "hit" }));
    expect(facts.find(({ label }) => label === "State")?.text).toBe("Landed");
    expect(facts.find(({ label }) => label === "Result")?.text).toBe("Hit");
  });
});

describe("a fact is left out, label and all, when the mission holds no value", () => {
  test("Team", () => {
    expect(labels(said(full({ team: undefined })))).not.toContain("Team");
    expect(labels(said(full({ team: undefined })))).toContain("Window");
  });

  test("Height", () => {
    expect(labels(said(full({ altitude: undefined })))).not.toContain("Height");
  });

  test("Height holds 0 m", () => {
    expect(said(full({ altitude: 0 })).find(({ label }) => label === "Height")?.text).toBe("0 m");
  });

  test("Corridor, when the mission names none", () => {
    expect(labels(said(full({ corridor: undefined }), { corridors: [corridor()] }))).not.toContain(
      "Corridor",
    );
  });

  test("Asked by", () => {
    expect(labels(said(full({ requester: undefined }), { requests: [request()] }))).not.toContain(
      "Asked by",
    );
  });

  test("Result", () => {
    expect(labels(said(full({ result: undefined })))).not.toContain("Result");
  });

  test("Comment", () => {
    expect(labels(said(full({ comment: undefined })))).not.toContain("Comment");
  });

  test("everything but the state and the window, for a mission with only what the reader requires", () => {
    expect(said(bare())).toEqual([
      { label: "State", text: "Done" },
      { label: "Window", text: "1000 to 1100" },
    ]);
  });
});

describe("the corridor", () => {
  const nameOfCorridor = (
    corridors: Read["corridors"],
    setup: DeskSetup = NO_SETUP,
  ): string | undefined =>
    said(full(), { corridors }, setup).find(({ label }) => label === "Corridor")?.text;

  test("is the title of the board's row for the uid", () => {
    expect(nameOfCorridor([corridor()])).toBe("Lehto");
    const board = boardOf(readOf({ mission: full(), corridors: [corridor()] }), NO_SETUP, NOW);
    expect(board.corridors?.running.map(({ key, title }) => [key, title])).toEqual([
      [CORRIDOR, "Lehto"],
    ]);
  });

  test("is left out when the corridors hold another uid", () => {
    expect(nameOfCorridor([corridor({ uid: corridorUid(2) })])).toBeUndefined();
    expect(nameOfCorridor([])).toBeUndefined();
  });

  test("is left out when the item carries no corridor, whatever it is called", () => {
    expect(nameOfCorridor([{ ...corridor(), corridor: undefined }])).toBeUndefined();
  });

  test("is left out when the mission names no corridor, whatever the board holds", () => {
    expect(labels(said(full({ corridor: undefined }), { corridors: [corridor()] }))).not.toContain(
      "Corridor",
    );
  });

  test("is the name of a corridor that has ended and is still on the board", () => {
    expect(nameOfCorridor([corridor({ t0: NOW_S - 7200, t1: NOW_S - 3600 })])).toBe("Lehto");
    const week = 7 * 86_400;
    expect(nameOfCorridor([corridor({ t0: NOW_S - week - 3600, t1: NOW_S - week })])).toBe("Lehto");
  });

  test("is the name of a corridor with daily hours, open or closed", () => {
    const hours = (periods: [number, number][]) => ({ periods, zone: "Europe/Helsinki" });
    expect(nameOfCorridor([corridor({ daily: hours([[13 * 60, 15 * 60]]) })])).toBe("Lehto");
    expect(nameOfCorridor([corridor({ daily: hours([[18 * 60, 20 * 60]]) })])).toBe("Lehto");
  });

  test("is left out for a corridor the board has dropped for its age, which the reading still holds", () => {
    const week = 7 * 86_400;
    const gone = corridor({ t0: NOW_S - week - 3600, t1: NOW_S - week - 1 });
    const read = readOf({ mission: full(), corridors: [gone] });
    expect(read.corridors).toHaveLength(1);
    expect(boardOf(read, NO_SETUP, NOW).corridors?.ended).toEqual([]);
    expect(nameOfCorridor([gone])).toBeUndefined();
  });

  test("is left out while the setup turns corridors off, though the reading holds the corridor", () => {
    const off: DeskSetup = { ...READY, quotas: false };
    const read = readOf({ mission: full(), corridors: [corridor()] });
    expect(boardOf(read, off, NOW).corridors).toBeNull();
    expect(nameOfCorridor([corridor()], off)).toBeUndefined();
    expect(nameOfCorridor([corridor()], READY)).toBe("Lehto");
  });

  test("takes the name of the copy the board holds, the newest, whichever the feed lists first", () => {
    const older = corridor({ name: "Old name", mod: NOW_S - 600 });
    const newer = corridor({ name: "Lehto", mod: NOW_S });
    expect(nameOfCorridor([older, newer])).toBe("Lehto");
    expect(nameOfCorridor([newer, older])).toBe("Lehto");
  });

  test("takes the name from the copy that is a corridor when a newer one of the uid is none", () => {
    const newerButNone: TakItem = { ...corridor({ name: "Not one" }), corridor: undefined };
    expect(nameOfCorridor([newerButNone, corridor({ name: "Harju" })])).toBe("Harju");
  });
});

describe("Asked by", () => {
  const askedBy = (mission: UavopsMission, requests: Read["requests"]): string | undefined =>
    said(mission, { requests }).find(({ label }) => label === "Asked by")?.text;

  test("is the requester and the time asked when the reading holds the request", () => {
    expect(askedBy(full(), [request()])).toBe("ALPHA-1 at 0451");
  });

  test("is the requester alone when the reading does not hold the request", () => {
    expect(askedBy(full(), [])).toBe("ALPHA-1");
    expect(askedBy(full(), [request({ id: "OTHER001" })])).toBe("ALPHA-1");
    expect(askedBy(full({ requestId: undefined }), [request()])).toBe("ALPHA-1");
  });

  test("takes the time from the CoT copy when the request says none", () => {
    const at = Date.parse("2026-12-18T12:15:00+02:00");
    expect(askedBy(full(), [request({ askedAt: undefined }, at)])).toBe("ALPHA-1 at 1215");
  });

  test("carries the date of a request that was not asked today", () => {
    const yesterday = sec("2026-12-17T22:15:00+02:00");
    expect(askedBy(full(), [request({ askedAt: yesterday })])).toBe("ALPHA-1 at 17.12. 2215");
  });

  test("shows the time of now for a request asked after now, as the board's counts do", () => {
    const ahead = sec("2026-12-18T15:30:00+02:00");
    expect(askedBy(full(), [request({ askedAt: ahead })])).toBe("ALPHA-1 at 1400");
    expect(askedBy(full(), [request({ askedAt: NOW_S })])).toBe("ALPHA-1 at 1400");
    expect(askedBy(full(), [request({ askedAt: NOW_S - 60 })])).toBe("ALPHA-1 at 1359");
  });

  test("shows the time of now for a request with no asked time, copied after now", () => {
    expect(askedBy(full(), [request({ askedAt: undefined }, NOW + 3_600_000)])).toBe(
      "ALPHA-1 at 1400",
    );
  });

  test("is not made of a request the mission does not name", () => {
    expect(askedBy(full(), [request({ id: "OTHER001" }), request()])).toBe("ALPHA-1 at 0451");
  });
});

describe("the window", () => {
  const windowOf = (start: string, end: string): string | undefined =>
    said(full({ start: sec(start), end: sec(end), modified: NOW_S })).find(
      ({ label }) => label === "Window",
    )?.text;

  test("is the hours when both ends fall on today", () => {
    expect(windowOf("2026-12-18T05:03:00+02:00", "2026-12-18T07:00:00+02:00")).toBe("0503 to 0700");
  });

  test("gives the end on another day its date, across midnight", () => {
    expect(windowOf("2026-12-18T23:30:00+02:00", "2026-12-19T00:30:00+02:00")).toBe(
      "2330 to 19.12. 0030",
    );
  });

  test("gives the start on another day its date", () => {
    expect(windowOf("2026-12-17T23:30:00+02:00", "2026-12-18T00:30:00+02:00")).toBe(
      "17.12. 2330 to 0030",
    );
  });

  test("gives both ends their date when the window is on another day", () => {
    expect(windowOf("2026-12-17T10:00:00+02:00", "2026-12-17T11:00:00+02:00")).toBe(
      "17.12. 1000 to 17.12. 1100",
    );
  });
});

describe("what the facts open", () => {
  test("is undefined for a uid that is not on the board", () => {
    const read = readOf({ mission: full() });
    expect(factsOf(read, { uid: uidOf(99) })).toBeUndefined();
    expect(factsOf(read, { uid: "" })).toBeUndefined();
  });

  test("is undefined for a mission the board leaves out", () => {
    // The window ended more than 7 days ago.
    const old = full({
      start: sec("2026-12-01T10:00:00+02:00"),
      end: sec("2026-12-01T11:00:00+02:00"),
    });
    expect(factsOf(readOf({ mission: old }))).toBeUndefined();
  });

  test("is undefined for a row the reading holds no item for", () => {
    const read = readOf({ mission: full() });
    const board = boardOf(read, NO_SETUP, NOW);
    expect(missionFacts(board, readOf({}), NO_SETUP, MISSION, NOW)).toBeUndefined();
    expect(missionFacts(board, read, NO_SETUP, MISSION, NOW)).toBeDefined();
  });

  test("finds a mission in the finished list and one in the active list", () => {
    const active = full({ uid: uidOf(5), number: 5, state: "acc", requester: undefined });
    const read = readOf({ missions: [held(full()), held(active)] });
    const board = boardOf(read, NO_SETUP, NOW);
    expect(board.missions.finished.map(({ key }) => key)).toEqual([MISSION]);
    expect(board.missions.active.map(({ key }) => key)).toEqual([uidOf(5)]);
    expect(factsOf(read, { uid: MISSION })?.uid).toBe(MISSION);
    expect(factsOf(read, { uid: uidOf(5) })?.uid).toBe(uidOf(5));
  });

  test("a mission is in no other list: a corridor's uid opens nothing", () => {
    const read = readOf({ mission: full(), corridors: [corridor()] });
    expect(factsOf(read, { uid: CORRIDOR })).toBeUndefined();
  });
});

describe("the title", () => {
  const MARK = "odmain-mark-1";
  const mark = (name?: string): Held<OdmainMark> => ({
    item: { k: "obs", uid: MARK, name },
    time: NOW,
    type: "b-m-p-s-m",
  });
  const titleOf = (mission: UavopsMission, over: Partial<Read> = {}): string | undefined =>
    factsOf(readOf({ mission, ...over }))?.title;

  test("is the mission's name and its target, as the draft writes it", () => {
    expect(titleOf(full({ target: MARK }), { marks: [mark("Truck")] })).toBe("Recon 4 on Truck");
  });

  test("names the target by the request's name when the mark is not on the feed", () => {
    const named = request({ name: "ALPHA-1: Barn" });
    expect(titleOf(full(), { requests: [named] })).toBe("Recon 4 on Barn");
  });

  test("is the name alone, never said twice, when the row's title already is the name", () => {
    expect(titleOf(full())).toBe("Recon 4");
    expect(titleOf(full({ target: MARK }), { marks: [mark(undefined)] })).toBe("Recon 4");
    expect(titleOf(full({ target: MARK }), { marks: [mark("Recon 4")] })).toBe("Recon 4");
    expect(titleOf(full({ kind: "strike", number: 12 }))).toBe("Strike 12");
  });

  test("keeps the target's name as it came, hostile text included", () => {
    const nasty = '<img src=x onerror="a()">';
    expect(titleOf(full({ target: MARK }), { marks: [mark(nasty)] })).toBe(`Recon 4 on ${nasty}`);
  });

  test("is made from the board's row: the row's title behind the name", () => {
    const read = readOf({ mission: full({ target: MARK }), marks: [mark("Truck")] });
    const board = boardOf(read, NO_SETUP, NOW);
    const row = board.missions.finished[0];
    expect(row?.title).toBe("Truck");
    expect(missionFacts(board, read, NO_SETUP, MISSION, NOW)?.title).toBe(
      `Recon 4 on ${row?.title}`,
    );
  });
});

// A corridor's and a quota's panel: what the phone's own page of the card says.

/** The facts a row opens, the board built from the same reading. */
const openedFacts = (
  read: Read,
  opened: Opened,
  { setup = NO_SETUP, now = NOW }: { setup?: DeskSetup; now?: number } = {},
): ReturnType<typeof itemFacts> => itemFacts(boardOf(read, setup, now), read, setup, opened, now);

const OPEN_CORRIDOR: Opened = { kind: "corridor", uid: CORRIDOR };
const OPEN_QUOTA: Opened = { kind: "quota", uid: QUOTA };

/** Two units the setup names: the quota's team and another. */
const UNITS: DeskSetup = {
  ...READY,
  path: (id) => ({ "1j-2": "2R/1J", "1j-3": "3R/1J" })[id],
};

describe("a corridor's facts", () => {
  const corridorOf = (items: TakItem[], setup: DeskSetup = READY) =>
    openedFacts(readOf({ corridors: items }), OPEN_CORRIDOR, { setup });

  test("a running corridor has its name as the title, the phone's line under it and no fact", () => {
    expect(corridorOf([corridor()])).toEqual({
      kind: "corridor",
      uid: CORRIDOR,
      modified: NOW_S,
      title: "Lehto",
      lead: "For 2R/1J, 1300 to 1500",
      facts: [],
    });
  });

  test("an ended corridor says when it ended", () => {
    const ended = corridor({
      t0: sec("2026-12-18T00:30:00+02:00"),
      t1: sec("2026-12-18T01:47:00+02:00"),
      mod: sec("2026-12-18T00:30:00+02:00"),
    });
    expect(corridorOf([ended])).toEqual({
      kind: "corridor",
      uid: CORRIDOR,
      modified: sec("2026-12-18T00:30:00+02:00"),
      title: "Lehto",
      lead: "For 2R/1J, ended 0147",
      facts: [],
    });
  });

  test("a corridor valid on another day carries the date in its line, and one valid today reads plain", () => {
    const another = corridor({
      t0: sec("2026-12-17T06:00:00+02:00"),
      t1: sec("2026-12-19T18:00:00+02:00"),
    });
    expect(corridorOf([another])?.lead).toBe("For 2R/1J, 17.12. 0600 to 19.12. 1800");
    const startsToday = corridor({
      t0: sec("2026-12-18T06:00:00+02:00"),
      t1: sec("2026-12-19T18:00:00+02:00"),
    });
    expect(corridorOf([startsToday])?.lead).toBe("For 2R/1J, 0600 to 19.12. 1800");
    const today = corridor({
      t0: sec("2026-12-18T06:00:00+02:00"),
      t1: sec("2026-12-18T18:00:00+02:00"),
    });
    expect(corridorOf([today])?.lead).toBe("For 2R/1J, 0600 to 1800");
  });

  test("an ended corridor that ended on another day says its date, and one that ended today does not", () => {
    const yesterday = corridor({
      t0: sec("2026-12-17T20:00:00+02:00"),
      t1: sec("2026-12-17T23:59:00+02:00"),
    });
    expect(corridorOf([yesterday])?.lead).toBe("For 2R/1J, ended 17.12. 2359");
    const today = corridor({
      t0: sec("2026-12-18T10:00:00+02:00"),
      t1: sec("2026-12-18T12:15:00+02:00"),
    });
    expect(corridorOf([today])?.lead).toBe("For 2R/1J, ended 1215");
  });

  test("one that has not started yet is running", () => {
    const later = corridor({ t0: NOW_S + 3600, t1: NOW_S + 3 * 3600 });
    expect(corridorOf([later])?.lead).toBe("For 2R/1J, 1500 to 1700");
  });

  test("one that ended at once, or a second ago, is ended; one that ends now is running", () => {
    expect(corridorOf([corridor({ t0: NOW_S - 3600, t1: NOW_S - 1 })])?.lead).toBe(
      "For 2R/1J, ended 1359",
    );
    expect(corridorOf([corridor({ t0: NOW_S - 3600, t1: NOW_S })])?.lead).toBe(
      "For 2R/1J, 1300 to 1400",
    );
  });

  test("one with daily hours that are closed now is running, and its line says the corridor's hours", () => {
    const closed = corridor({ daily: { periods: [[18 * 60, 20 * 60]], zone: "Europe/Helsinki" } });
    expect(corridorOf([closed])).toMatchObject({
      title: "Lehto",
      lead: "For 2R/1J, 1300 to 1500",
      modified: NOW_S,
    });
  });

  test("says the unit as the board's row says it, and the hours as the phone's page does", () => {
    const read = readOf({ corridors: [corridor()] });
    const row = boardOf(read, READY, NOW).corridors?.running[0];
    // The row says the unit and the corridor list's note; the page's line says the unit and the hours.
    expect(row?.parts.map(({ text }) => text)).toEqual(["2R/1J", "1300 to 1500"]);
    expect(openedFacts(read, OPEN_CORRIDOR, { setup: READY })?.lead).toBe(
      `For ${row?.parts[0]?.text}, 1300 to 1500`,
    );
    const ended = readOf({ corridors: [corridor({ t0: NOW_S - 7200, t1: NOW_S - 3600 })] });
    const endedRow = boardOf(ended, READY, NOW).corridors?.ended[0];
    expect(endedRow?.parts.map(({ text }) => text)).toEqual(["2R/1J", "Ended 1300"]);
    expect(openedFacts(ended, OPEN_CORRIDOR, { setup: READY })?.lead).toBe("For 2R/1J, ended 1300");
  });

  test("says Unit not known while the setup does not name the unit, as the row does", () => {
    expect(corridorOf([corridor()], NO_SETUP)?.lead).toBe("For Unit not known, 1300 to 1500");
  });

  test("takes the title as the row writes it, hostile text included", () => {
    const nasty = '<img src=x onerror="a()">';
    expect(corridorOf([corridor({ name: nasty })])?.title).toBe(nasty);
  });

  test("is of the copy the board shows when the reading holds two of one uid", () => {
    const older = corridor({
      name: "Old name",
      unit: "1j-3",
      t0: NOW_S - 7200,
      t1: NOW_S + 7200,
      mod: NOW_S - 600,
    });
    const newer = corridor({ mod: NOW_S - 60 });
    const shown = {
      kind: "corridor",
      uid: CORRIDOR,
      modified: NOW_S - 60,
      title: "Lehto",
      lead: "For 2R/1J, 1300 to 1500",
      facts: [],
    };
    expect(corridorOf([older, newer], UNITS)).toEqual(shown);
    expect(corridorOf([newer, older], UNITS)).toEqual(shown);
  });

  test("is of the copy that is a corridor when a newer one of the uid is none", () => {
    const newerButNone: TakItem = { ...corridor({ name: "Not one" }), corridor: undefined };
    expect(corridorOf([newerButNone, corridor({ mod: NOW_S - 60 })])).toMatchObject({
      title: "Lehto",
      modified: NOW_S - 60,
    });
  });

  test("is undefined for a uid that is not on the board", () => {
    const read = readOf({ corridors: [corridor()] });
    expect(openedFacts(read, { kind: "corridor", uid: corridorUid(2) })).toBeUndefined();
    expect(openedFacts(read, { kind: "corridor", uid: "" })).toBeUndefined();
    expect(corridorOf([])).toBeUndefined();
  });

  test("is undefined for a corridor the board leaves out", () => {
    const week = 7 * 86_400;
    // Ended more than 7 days ago; an item that carries no corridor.
    expect(
      corridorOf([corridor({ t0: NOW_S - week - 3600, t1: NOW_S - week - 1 })]),
    ).toBeUndefined();
    expect(corridorOf([{ ...corridor(), corridor: undefined }])).toBeUndefined();
    expect(corridorOf([corridor({ t0: NOW_S - week - 3600, t1: NOW_S - week })])).toBeDefined();
  });

  test("is undefined while the setup turns corridors off", () => {
    const off: DeskSetup = { ...READY, quotas: false };
    const read = readOf({ corridors: [corridor()] });
    expect(boardOf(read, off, NOW).corridors).toBeNull();
    expect(openedFacts(read, OPEN_CORRIDOR, { setup: off })).toBeUndefined();
    expect(openedFacts(read, OPEN_CORRIDOR, { setup: READY })).toBeDefined();
  });

  test("is opened by its own kind only: a mission's and a quota's kind open nothing under its uid", () => {
    const read = readOf({ corridors: [corridor()], quotas: [quota()] });
    expect(openedFacts(read, { kind: "mission", uid: CORRIDOR })).toBeUndefined();
    expect(openedFacts(read, { kind: "quota", uid: CORRIDOR })).toBeUndefined();
    expect(openedFacts(read, { kind: "corridor", uid: QUOTA })).toBeUndefined();
  });
});

describe("a quota's facts", () => {
  const quotaOf = (held: Held<UavopsQuota>[], setup: DeskSetup = UNITS, now = NOW) =>
    openedFacts(readOf({ quotas: held }), OPEN_QUOTA, { setup, now });

  test("a running quota has the holder and the team as the title, no line under it and five facts", () => {
    const facts = quotaOf([quota()]);
    expect(facts).toEqual({
      kind: "quota",
      uid: QUOTA,
      modified: NOW_S - 8 * 3600,
      title: "Quota KILO-4 on 2R/1J",
      facts: [
        { label: "Who may ask", text: "KILO-4" },
        { label: "Team that flies", text: "2R/1J" },
        { label: "Requests a day", text: "3" },
        { label: "Valid from", text: "0600" },
        { label: "Valid until", text: "1800" },
      ],
    });
    expect(Object.keys(facts ?? {})).not.toContain("lead");
  });

  test("an ended quota says when it ended under the title, and holds the same five facts", () => {
    const ended = quota({ end: sec("2026-12-18T13:30:00+02:00") });
    expect(quotaOf([ended])).toEqual({
      kind: "quota",
      uid: QUOTA,
      modified: NOW_S - 8 * 3600,
      title: "Quota KILO-4 on 2R/1J",
      lead: "Ended 1330",
      facts: [
        { label: "Who may ask", text: "KILO-4" },
        { label: "Team that flies", text: "2R/1J" },
        { label: "Requests a day", text: "3" },
        { label: "Valid from", text: "0600" },
        { label: "Valid until", text: "1330" },
      ],
    });
  });

  test("one that has not started yet is running, with no line under the title", () => {
    const later = quota({ start: NOW_S + 3600, end: NOW_S + 7200 });
    const facts = quotaOf([later]);
    expect(Object.keys(facts ?? {})).not.toContain("lead");
    expect(facts?.facts.slice(3)).toEqual([
      { label: "Valid from", text: "1500" },
      { label: "Valid until", text: "1600" },
    ]);
  });

  test("gives an end on another day its date, as a clock on another day is written", () => {
    const days = quota({
      start: sec("2026-12-17T22:00:00+02:00"),
      end: sec("2026-12-19T06:00:00+02:00"),
    });
    expect(quotaOf([days])?.facts.slice(3)).toEqual([
      { label: "Valid from", text: "17.12. 2200" },
      { label: "Valid until", text: "19.12. 0600" },
    ]);
  });

  test("names a holder that is a unit by its path, as the row's title does", () => {
    const read = readOf({ quotas: [quota({ to: "1j-3" })] });
    expect(boardOf(read, UNITS, NOW).quotas?.running[0]?.title).toBe("3R/1J");
    const facts = openedFacts(read, OPEN_QUOTA, { setup: UNITS });
    expect(facts?.title).toBe("Quota 3R/1J on 2R/1J");
    expect(facts?.facts[0]).toEqual({ label: "Who may ask", text: "3R/1J" });
  });

  test("says a holder as written, and Unit not known, while the setup names no unit", () => {
    const facts = quotaOf([quota({ to: "1j-3" })], NO_SETUP);
    expect(facts?.title).toBe("Quota 1j-3 on Unit not known");
    expect(facts?.facts.slice(0, 2)).toEqual([
      { label: "Who may ask", text: "1j-3" },
      { label: "Team that flies", text: "Unit not known" },
    ]);
  });

  test("takes the holder as the row writes it, hostile text included", () => {
    const nasty = "<b>KILO</b>";
    const facts = quotaOf([quota({ to: nasty })]);
    expect(facts?.title).toBe(`Quota ${nasty} on 2R/1J`);
    expect(facts?.facts[0]?.text).toBe(nasty);
  });

  test("says the number a day as a number", () => {
    expect(quotaOf([quota({ perDay: 12 })])?.facts[2]).toEqual({
      label: "Requests a day",
      text: "12",
    });
  });

  test("is of the copy the board shows when the reading holds two of one uid", () => {
    const older = quota({ perDay: 3, by: "OLD", modified: NOW_S - 600, end: NOW_S + 2 * 3600 });
    const newer = quota({ perDay: 5, modified: NOW_S - 60 });
    for (const held of [
      [older, newer],
      [newer, older],
    ]) {
      const facts = quotaOf(held);
      expect(facts?.modified).toBe(NOW_S - 60);
      expect(facts?.facts.map(({ text }) => text)).toEqual([
        "KILO-4",
        "2R/1J",
        "5",
        "0600",
        "1800",
      ]);
    }
  });

  test("is of the first copy when two of one uid were written at the same time, as the board holds it", () => {
    const first = quota({ perDay: 3, modified: NOW_S - 60 });
    const second = quota({ perDay: 5, modified: NOW_S - 60 });
    expect(quotaOf([first, second])?.facts[2]?.text).toBe("3");
    expect(quotaOf([second, first])?.facts[2]?.text).toBe("5");
  });

  test("is undefined for a uid that is not on the board", () => {
    const read = readOf({ quotas: [quota()] });
    expect(
      openedFacts(read, { kind: "quota", uid: `uavops.quo.${"1".repeat(32)}` }),
    ).toBeUndefined();
    expect(openedFacts(read, { kind: "quota", uid: "" })).toBeUndefined();
    expect(quotaOf([])).toBeUndefined();
  });

  test("is undefined for a quota the board leaves out", () => {
    const week = 7 * 86_400;
    expect(quotaOf([quota({ start: NOW_S - week - 3600, end: NOW_S - week - 1 })])).toBeUndefined();
    expect(quotaOf([quota({ modified: NOW_S + 3601 })])).toBeUndefined();
    expect(quotaOf([quota({ modified: NOW_S + 3600 })])).toBeDefined();
  });

  test("is undefined while the setup turns quotas off", () => {
    const off: DeskSetup = { ...UNITS, quotas: false };
    const read = readOf({ quotas: [quota()] });
    expect(boardOf(read, off, NOW).quotas).toBeNull();
    expect(openedFacts(read, OPEN_QUOTA, { setup: off })).toBeUndefined();
    expect(openedFacts(read, OPEN_QUOTA, { setup: UNITS })).toBeDefined();
  });

  test("is opened by its own kind only", () => {
    const read = readOf({ quotas: [quota()], corridors: [corridor()] });
    expect(openedFacts(read, { kind: "mission", uid: QUOTA })).toBeUndefined();
    expect(openedFacts(read, { kind: "corridor", uid: QUOTA })).toBeUndefined();
    expect(openedFacts(read, { kind: "quota", uid: CORRIDOR })).toBeUndefined();
  });
});

describe("itemFacts", () => {
  test("opens the kind it is asked for: the mission's facts, the corridor's and the quota's", () => {
    const read = readOf({ mission: full(), corridors: [corridor()], quotas: [quota()] });
    const open = (opened: Opened) => openedFacts(read, opened, { setup: UNITS });
    expect(open({ kind: "mission", uid: MISSION })).toMatchObject({
      kind: "mission",
      uid: MISSION,
    });
    expect(open(OPEN_CORRIDOR)).toMatchObject({ kind: "corridor", uid: CORRIDOR });
    expect(open(OPEN_QUOTA)).toMatchObject({ kind: "quota", uid: QUOTA });
  });

  test("gives a mission the facts missionFacts gives it", () => {
    const read = readOf({ mission: full() });
    const board = boardOf(read, NO_SETUP, NOW);
    expect(itemFacts(board, read, NO_SETUP, { kind: "mission", uid: MISSION }, NOW)).toEqual(
      missionFacts(board, read, NO_SETUP, MISSION, NOW),
    );
  });
});
