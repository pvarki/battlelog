// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 in December.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { OdmainMark, OdmainRequest } from "../wire/odmain.ts";
import {
  MISSION_RESULTS,
  MISSION_STATES,
  type MissionResult,
  type MissionState,
  type UavopsMission,
} from "../wire/uavops.ts";
import { missionsOf } from "./missions.ts";
import type { Held, Read } from "./read.ts";
import { type DeskSetup, NO_SETUP } from "./setup.ts";
import type { Part } from "./types.ts";

const ms = (iso: string): number => Date.parse(iso);
const sec = (iso: string): number => Date.parse(iso) / 1000;

const HOUR = 3600;
const DAY = 86_400;
// Friday 18 December 2026, 14:00 in Helsinki.
const NOW = ms("2026-12-18T14:00:00+02:00");
const NOW_S = NOW / 1000;

const uidOf = (n: number): string => `uavops.${n.toString(16).padStart(32, "0")}`;

/** A mission as the reader gives it: today 1400 to 1500, Planned, normal priority, `mod` one second per number. */
const mission = (n: number, over: Partial<UavopsMission> = {}): UavopsMission => ({
  k: "mis",
  uid: uidOf(n),
  points: [],
  number: n,
  kind: "strike",
  state: "plan",
  start: NOW_S,
  end: NOW_S + HOUR,
  modified: NOW_S + n,
  priority: "normal",
  ...over,
});

const mark = (uid: string, name?: string): OdmainMark => ({ k: "obs", uid, name });

/** A request as the reader gives it: `name` is the wire's callsign, the plugin's label and `: ` before the mark's name. */
const request = (id: string, name?: string): OdmainRequest => ({
  k: "req",
  uid: `odmain-req-${id}`,
  name,
  id,
  topic: "fires",
  target: "odmain-mark",
  area: false,
  provider: "fi.opendefence.atak.uavops",
});

const held = <T>(item: T): Held<T> => ({ item, time: NOW, type: "b-m-r" });

type Feeds = { marks?: OdmainMark[]; requests?: OdmainRequest[] };

const readOf = (missions: UavopsMission[], { marks = [], requests = [] }: Feeds = {}): Read => ({
  requests: requests.map(held),
  answers: [],
  marks: marks.map(held),
  missions: missions.map(held),
  corridors: [],
  quotas: [],
  assignments: [],
  declines: [],
  picks: new Map(),
});

const PATHS: Record<string, string> = { "1j-2": "2R/1J" };
const READY: DeskSetup = {
  kind: "ready",
  path: (id) => PATHS[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas: true,
};

/** The board's missions part. */
const boardOf = (
  missions: UavopsMission[],
  feeds: Feeds = {},
  setup: DeskSetup = NO_SETUP,
  now: number = NOW,
) => missionsOf(readOf(missions, feeds), setup, now);

const keys = (rows: { key: string }[]): string[] => rows.map((r) => r.key);
const uids = (...numbers: number[]): string[] => numbers.map(uidOf);

const plain = (text: string): Part => ({ text, tone: "plain" });
const dimmed = (text: string): Part => ({ text, tone: "dimmed" });
const warning = (text: string): Part => ({ text, tone: "warning" });

/** The parts of the only row of a board with one mission. */
const partsOf = (m: UavopsMission, feeds: Feeds = {}, setup: DeskSetup = NO_SETUP): Part[] => {
  const { active, finished } = boardOf([m], feeds, setup);
  const row = [...active, ...finished][0];
  if (row === undefined) throw new Error("the mission is not on the board");
  return row.parts;
};

const leadOf = (m: UavopsMission): Part | undefined => partsOf(m)[0];

describe("which list a mission is in, and in what order", () => {
  // MissionsTest.activeIsEverythingBeforeExpendedByRankAndFinishedIsTheNewestChangeFirst, without the Draft the wire
  // never carries (its mission 4).
  test("active is Planned, Accepted and Executing by rank; finished the rest, newest change first", () => {
    const board = boardOf([
      mission(1, { state: "plan", start: NOW_S + 300, modified: NOW_S + 10 }),
      mission(2, { state: "exe", start: NOW_S + 200, modified: NOW_S + 20 }),
      mission(3, { state: "done", start: NOW_S + 100, modified: NOW_S + 30 }),
      mission(5, { state: "cancel", start: NOW_S, modified: NOW_S + 50 }),
      mission(6, { state: "lnd", start: NOW_S + 50, modified: NOW_S + 60 }),
      mission(7, { state: "acc", start: NOW_S + 500, modified: NOW_S + 70 }),
    ]);
    expect(keys(board.active)).toEqual(uids(2, 1, 7));
    expect(keys(board.finished)).toEqual(uids(6, 5, 3));
  });

  test("every state is in exactly one list: Planned, Accepted and Executing are active", () => {
    for (const state of MISSION_STATES) {
      const board = boardOf([mission(1, { state })]);
      const active = state === "plan" || state === "acc" || state === "exe";
      expect(keys(board.active), state).toEqual(active ? uids(1) : []);
      expect(keys(board.finished), state).toEqual(active ? [] : uids(1));
    }
  });

  test("finished holds Expended, Landed, Lost, Done, Aborted and Cancelled", () => {
    const states: MissionState[] = ["exp", "lnd", "lost", "done", "abort", "cancel"];
    const board = boardOf(states.map((state, i) => mission(i + 1, { state })));
    expect(board.active).toEqual([]);
    expect(board.finished).toHaveLength(6);
  });

  // MissionsTest.ranksHighFirstThenByTheWindowsStart
  test("ranks high priority first, then normal, then low, and within one the earlier window start", () => {
    const board = boardOf([
      mission(1, { start: NOW_S + 300, priority: "low" }),
      mission(2, { start: NOW_S + 200 }),
      mission(3, { start: NOW_S + 100, priority: "normal" }),
      mission(4, { start: NOW_S + 400, priority: "high" }),
      mission(5, { start: NOW_S, priority: "low" }),
      mission(6, { start: NOW_S + 500, priority: "high" }),
    ]);
    expect(keys(board.active)).toEqual(uids(4, 6, 3, 2, 5, 1));
  });

  test("rank ignores `mod` and the state: Executing is not ahead of Planned", () => {
    const board = boardOf([
      mission(1, { state: "exe", start: NOW_S + 60, modified: NOW_S + 900 }),
      mission(2, { state: "plan", start: NOW_S + 30, modified: NOW_S }),
    ]);
    expect(keys(board.active)).toEqual(uids(2, 1));
  });

  test("missions of one rank keep the feed's order (Kotlin's sort is stable)", () => {
    const three = [mission(1), mission(2), mission(3)].map((m) => ({ ...m, start: NOW_S + 60 }));
    expect(keys(boardOf(three).active)).toEqual(uids(1, 2, 3));
    expect(keys(boardOf([...three].reverse()).active)).toEqual(uids(3, 2, 1));
  });

  test("finished missions with one `mod` keep the feed's order", () => {
    const three = [1, 2, 3].map((n) => mission(n, { state: "done", modified: NOW_S + 5 }));
    expect(keys(boardOf(three).finished)).toEqual(uids(1, 2, 3));
    expect(keys(boardOf([...three].reverse()).finished)).toEqual(uids(3, 2, 1));
  });

  test("finished puts a later `mod` ahead of an earlier one whatever the feed's order", () => {
    const board = boardOf([
      mission(1, { state: "done", modified: NOW_S + 1 }),
      mission(2, { state: "lost", modified: NOW_S + 2 }),
    ]);
    expect(keys(board.finished)).toEqual(uids(2, 1));
  });

  test("a row's key is its mission's uid", () => {
    const board = boardOf([mission(255, { state: "exe" })]);
    expect(board.active[0]?.key).toBe("uavops.000000000000000000000000000000ff");
  });

  test("a board with no mission says what each list is for", () => {
    expect(boardOf([])).toEqual({
      numbers: "This week: 0 launched, 0 hit, 0 lost",
      active: [],
      finished: [],
      emptyActive: "No active missions. A team's plan shows here.",
      emptyFinished: "Nothing finished yet.",
    });
  });
});

describe("the 7-day rule", () => {
  // Missions.prune: dropped when `t1 + 7 days < now`.
  test("a mission stays until 7 days after the end of its window, to the second", () => {
    const end = NOW_S - 7 * DAY;
    const open = mission(1, { start: end - HOUR, end });
    const done = mission(2, { state: "done", start: end - HOUR, end });
    const board = boardOf([open, done]);
    expect(keys(board.active)).toEqual(uids(1));
    expect(keys(board.finished)).toEqual(uids(2));
    const later = boardOf([open, done], {}, NO_SETUP, NOW + 1000);
    expect(later.active).toEqual([]);
    expect(later.finished).toEqual([]);
  });

  test("the phone counts whole seconds, so the next second starts only at the full second", () => {
    const end = NOW_S - 7 * DAY;
    const m = mission(1, { start: end - HOUR, end });
    expect(boardOf([m], {}, NO_SETUP, NOW + 999).active).toHaveLength(1);
    expect(boardOf([m], {}, NO_SETUP, NOW + 1000).active).toHaveLength(0);
  });

  test("a mission whose window is still to come is kept", () => {
    const m = mission(1, { start: NOW_S + 5 * DAY, end: NOW_S + 5 * DAY + HOUR });
    expect(keys(boardOf([m]).active)).toEqual(uids(1));
  });

  test("a hidden mission is not in the numbers either", () => {
    // Started 8 days ago: already outside the week, and its window ended long ago.
    const old = mission(1, {
      state: "done",
      start: NOW_S - 8 * DAY,
      end: NOW_S - 8 * DAY + HOUR,
      result: "hit",
    });
    expect(boardOf([old])).toMatchObject({ numbers: "This week: 0 launched, 0 hit, 0 lost" });
  });
});

describe("a change stamped ahead of the clock", () => {
  // UavopsDetail.mission: `mod` is refused when it is more than CardMod.AHEAD_S (an hour) ahead of the phone's clock.
  test("a mission more than an hour ahead is refused, one at the hour is held", () => {
    const board = boardOf([
      mission(1, { modified: NOW_S + HOUR + 1 }),
      mission(2, { modified: NOW_S + HOUR }),
    ]);
    expect(keys(board.active)).toEqual(uids(2));
  });

  test("a refused mission is not in the numbers", () => {
    const flying = mission(1, { state: "exe", modified: NOW_S + HOUR + 1 });
    expect(boardOf([flying])).toMatchObject({ numbers: "This week: 0 launched, 0 hit, 0 lost" });
    const held = mission(2, { state: "exe", modified: NOW_S + HOUR });
    expect(boardOf([held])).toMatchObject({ numbers: "This week: 1 launched, 0 hit, 0 lost" });
  });
});

describe("the lead of a row", () => {
  test("is the state word: Planned, Accepted, Aborted, Cancelled, and Done with no result", () => {
    expect(leadOf(mission(1, { state: "plan" }))).toEqual(plain("Planned"));
    expect(leadOf(mission(1, { state: "acc" }))).toEqual(plain("Accepted"));
    expect(leadOf(mission(1, { state: "abort" }))).toEqual(plain("Aborted"));
    expect(leadOf(mission(1, { state: "cancel" }))).toEqual(plain("Cancelled"));
    expect(leadOf(mission(1, { state: "done" }))).toEqual(plain("Done"));
  });

  test("an Aborted mission says Aborted, not its reason (the card's outcome line says the reason)", () => {
    expect(leadOf(mission(1, { state: "abort", reason: "wx" }))).toEqual(plain("Aborted"));
  });

  test("Executing says since when, from the copy's `mod`", () => {
    const m = mission(1, { state: "exe", modified: sec("2026-12-18T13:33:00+02:00") });
    expect(leadOf(m)).toEqual(plain("Flying since 1333"));
  });

  test("Executing takes its time from `mod`, not from the window or the feed's time", () => {
    const m = mission(1, {
      state: "exe",
      start: sec("2026-12-18T06:40:00+02:00"),
      end: sec("2026-12-18T23:40:00+02:00"),
      modified: sec("2026-12-18T09:05:00+02:00"),
    });
    expect(leadOf(m)).toEqual(plain("Flying since 0905"));
  });

  test("Done leads with its result", () => {
    const words: Record<MissionResult, string> = {
      ahit: "Assumed hit",
      amiss: "Assumed miss",
      dest: "Destroyed",
      dmg: "Damaged",
      hit: "Hit",
      miss: "Miss",
      unk: "No info",
      full: "Done as planned",
      part: "Partly done",
      nil: "Nothing seen",
    };
    for (const result of MISSION_RESULTS) {
      expect(leadOf(mission(1, { state: "done", result })), result).toEqual(plain(words[result]));
    }
  });

  // MissionCardTest.aSortieIsNotReportedWhileItIsOverWithoutAResultAndNotFinal
  test("a sortie that is over and has no result says not reported, in warning, and no other state does", () => {
    const words: Partial<Record<MissionState, string>> = {
      exp: "Expended, not reported",
      lnd: "Landed, not reported",
      lost: "Lost, not reported",
    };
    for (const state of MISSION_STATES) {
      const lead = leadOf(mission(1, { state }));
      const text = words[state];
      if (text === undefined) expect(lead?.tone, state).not.toBe("warning");
      else expect(lead, state).toEqual(warning(text));
    }
  });

  test("a sortie that is over with a result leads with the outcome, the result in lower case", () => {
    expect(leadOf(mission(1, { state: "lnd", result: "hit" }))).toEqual(plain("Landed, hit"));
    expect(leadOf(mission(1, { state: "lost", result: "dest" }))).toEqual(plain("Lost, destroyed"));
    expect(leadOf(mission(1, { state: "exp", result: "full" }))).toEqual(
      plain("Expended, done as planned"),
    );
  });

  // MissionCardTest.aSortieIsNotReportedWhileItIsOverWithoutAResultAndNotFinal, last assertion.
  test("an assumed result is a result: the lead is the outcome, not not reported", () => {
    expect(leadOf(mission(1, { state: "exp", result: "ahit" }))).toEqual(
      plain("Expended, assumed hit"),
    );
    expect(leadOf(mission(1, { state: "exp", result: "amiss" }))).toEqual(
      plain("Expended, assumed miss"),
    );
  });

  // MissionCardTest.theCardColoursAHitDestroyedDamagedOrDoneAsPlannedGreen: the phone draws that on the card's outcome
  // line. A closed row's lead is white (or amber), so the desk's lead is never `success`.
  test("is never success, whatever the result: the phone's closed row is not green", () => {
    for (const result of MISSION_RESULTS) {
      expect(leadOf(mission(1, { state: "done", result }))?.tone, result).toBe("plain");
      expect(leadOf(mission(1, { state: "lnd", result }))?.tone, result).toBe("plain");
    }
  });

  test("a result on a state that is not Done or over does not change the lead", () => {
    expect(leadOf(mission(1, { state: "abort", result: "hit" }))).toEqual(plain("Aborted"));
    expect(leadOf(mission(1, { state: "plan", result: "hit" }))).toEqual(plain("Planned"));
  });
});

describe("the title and the mission's name", () => {
  test("with no mark and no request the title is the mission's own name, and it is not said twice", () => {
    const board = boardOf([mission(7, { kind: "strike" })]);
    expect(board.active[0]?.title).toBe("Strike 7");
    expect(board.active[0]?.parts.map((p) => p.text)).not.toContain("Strike 7");
  });

  test("the name is the kind word and the number, with no state suffix", () => {
    expect(boardOf([mission(7, { kind: "recon", state: "exe" })]).active[0]?.title).toBe("Recon 7");
    expect(boardOf([mission(12, { kind: "other", state: "done" })]).finished[0]?.title).toBe(
      "Other 12",
    );
  });

  test("the title is the target mark's name when the mark is on the fires feed", () => {
    const m = mission(7, { target: "odmain-mark-1" });
    const board = boardOf([m], { marks: [mark("odmain-mark-1", "Bunker")] });
    expect(board.active[0]?.title).toBe("Bunker");
  });

  test("and then the mission's name is a part of the row, dimmed", () => {
    const m = mission(7, { target: "odmain-mark-1" });
    const parts = partsOf(m, { marks: [mark("odmain-mark-1", "Bunker")] });
    expect(parts).toContainEqual(dimmed("Strike 7"));
  });

  test("a mark that is not on the feed leaves the request's name, which is the mark's name without the plugin's label (Words.target)", () => {
    const m = mission(7, { target: "odmain-gone", requestId: "r1" });
    const board = boardOf([m], {
      marks: [mark("odmain-other", "Elsewhere")],
      requests: [request("r1", "Drones: Mill")],
    });
    expect(board.active[0]?.title).toBe("Mill");
  });

  test("the request's name is read as the Requests page reads it: up to the first `: ` is the label", () => {
    const titleFor = (name: string): string | undefined =>
      boardOf([mission(7, { requestId: "r1" })], { requests: [request("r1", name)] }).active[0]
        ?.title;
    expect(titleFor("Drones: Mill")).toBe("Mill");
    expect(titleFor("Drones: Mill: east")).toBe("Mill: east");
    expect(titleFor("Mill")).toBe("Mill");
  });

  test("a request ODMain sent with no name leaves the mission's name, not the stand-in mark (RequestsPage.titleOf)", () => {
    const m = mission(7, { requestId: "r1" });
    expect(boardOf([m], { requests: [request("r1", "Drones: ◆")] }).active[0]?.title).toBe(
      "Strike 7",
    );
    expect(boardOf([m], { requests: [request("r1", "◆")] }).active[0]?.title).toBe("Strike 7");
  });

  test("the mark's name comes before the request's", () => {
    const m = mission(7, { target: "odmain-mark-1", requestId: "r1" });
    const board = boardOf([m], {
      marks: [mark("odmain-mark-1", "Bunker")],
      requests: [request("r1", "Drones: Mill")],
    });
    expect(board.active[0]?.title).toBe("Bunker");
  });

  test("a mark with no name or a blank one is skipped, as the phone skips a blank title", () => {
    const m = mission(7, { target: "odmain-mark-1", requestId: "r1" });
    const feeds = (name?: string): Feeds => ({
      marks: [mark("odmain-mark-1", name)],
      requests: [request("r1", "Drones: Mill")],
    });
    expect(boardOf([m], feeds(undefined)).active[0]?.title).toBe("Mill");
    expect(boardOf([m], feeds("   ")).active[0]?.title).toBe("Mill");
  });

  test("a request that is not on the feed, or has no name, leaves the mission's name", () => {
    const m = mission(7, { requestId: "r1" });
    expect(boardOf([m]).active[0]?.title).toBe("Strike 7");
    expect(boardOf([m], { requests: [request("r2", "Drones: Mill")] }).active[0]?.title).toBe(
      "Strike 7",
    );
    expect(boardOf([m], { requests: [request("r1")] }).active[0]?.title).toBe("Strike 7");
  });

  test("a mission with no target uses no mark, even one the feed holds", () => {
    const board = boardOf([mission(7)], { marks: [mark("odmain-mark-1", "Bunker")] });
    expect(board.active[0]?.title).toBe("Strike 7");
  });

  test("text from the wire is passed on as it came: no markup is built or removed", () => {
    const m = mission(7, { target: "odmain-mark-1", observer: "<i>KOIRA12</i>", source: "obs" });
    const row = boardOf([m], { marks: [mark("odmain-mark-1", "<b>Bunker</b> & co")] }).active[0];
    expect(row?.title).toBe("<b>Bunker</b> & co");
    expect(row?.parts).toContainEqual(dimmed("observed by <i>KOIRA12</i>"));
  });
});

describe("who observed the result", () => {
  // MissionCardTest.aResultIsGivenByThePluginTheTeamOrTheObserver (the observer case),
  // MissionCardTest.aResultWithNoKnownGiverHasNone
  test("is a part when a recon team observed it, with its callsign", () => {
    const m = mission(1, { state: "done", result: "dest", source: "obs", observer: "KOIRA12" });
    expect(partsOf(m)).toContainEqual(dimmed("observed by KOIRA12"));
  });

  test("is no part for a result the team reported or the plugin assumed", () => {
    const text = (m: UavopsMission): string[] => partsOf(m).map((p) => p.text);
    const rep = mission(1, { state: "done", result: "hit", source: "rep", observer: "KOIRA12" });
    const asm = mission(1, { state: "exp", result: "ahit", source: "asm", observer: "KOIRA12" });
    expect(text(rep).join()).not.toContain("observed");
    expect(text(asm).join()).not.toContain("observed");
  });

  test("is no part for an observation with no callsign, or a callsign with no observation", () => {
    const none = mission(1, { state: "done", result: "hit", source: "obs" });
    const noSource = mission(1, { state: "done", result: "hit", observer: "KOIRA12" });
    expect(
      partsOf(none)
        .map((p) => p.text)
        .join(),
    ).not.toContain("observed");
    expect(
      partsOf(noSource)
        .map((p) => p.text)
        .join(),
    ).not.toContain("observed");
  });
});

describe("the team", () => {
  test("is the unit's path from a ready setup, dimmed", () => {
    expect(partsOf(mission(1, { team: "1j-2" }), {}, READY)).toContainEqual(dimmed("2R/1J"));
  });

  test("reads Unit not known while the setup is not ready, and for a unit a ready setup lacks", () => {
    const m = mission(1, { team: "1j-2" });
    expect(partsOf(m)).toContainEqual(dimmed("Unit not known"));
    expect(partsOf(m, {}, { ...READY, kind: "loading" })).toContainEqual(dimmed("Unit not known"));
    expect(partsOf(m, {}, { ...READY, kind: "failed" })).toContainEqual(dimmed("Unit not known"));
    expect(partsOf(mission(1, { team: "9z" }), {}, READY)).toContainEqual(dimmed("Unit not known"));
  });

  test("is no part for a mission with no team", () => {
    const parts = partsOf(mission(1), {}, READY).map((p) => p.text);
    expect(parts).toEqual(["Planned", "1400 to 1500"]);
  });
});

describe("the window", () => {
  test("is the hours, dimmed, when the window starts today", () => {
    expect(partsOf(mission(1)).at(-1)).toEqual(dimmed("1400 to 1500"));
  });

  test("carries the date of the start when that is not today", () => {
    const m = mission(1, {
      start: sec("2026-12-17T19:55:00+02:00"),
      end: sec("2026-12-20T20:10:00+02:00"),
    });
    expect(partsOf(m).at(-1)).toEqual(dimmed("17.12. 1955 to 2010"));
  });

  test("today runs from local midnight: the minute before it has the date, the minute after has none", () => {
    const before = mission(1, {
      start: sec("2026-12-17T23:59:00+02:00"),
      end: sec("2026-12-18T20:00:00+02:00"),
    });
    const after = mission(1, {
      start: sec("2026-12-18T00:00:00+02:00"),
      end: sec("2026-12-18T20:00:00+02:00"),
    });
    expect(partsOf(before).at(-1)).toEqual(dimmed("17.12. 2359 to 2000"));
    expect(partsOf(after).at(-1)).toEqual(dimmed("0000 to 2000"));
  });

  test("a window still to come has its date, from tomorrow on", () => {
    const m = mission(1, {
      start: sec("2026-12-19T06:00:00+02:00"),
      end: sec("2026-12-19T07:00:00+02:00"),
    });
    expect(partsOf(m).at(-1)).toEqual(dimmed("19.12. 0600 to 0700"));
  });

  test("the date is the local one: 23:30 UTC on the 17th is already the 18th in Helsinki", () => {
    const m = mission(1, {
      state: "done",
      start: sec("2026-12-17T23:30:00Z"),
      end: sec("2026-12-18T00:30:00Z"),
    });
    expect(partsOf(m).at(-1)).toEqual(dimmed("0130 to 0230"));
  });

  test("is no part while the mission flies", () => {
    const parts = partsOf(mission(1, { state: "exe", modified: NOW_S - 60 }));
    expect(parts.map((p) => p.text)).toEqual(["Flying since 1359"]);
  });

  test("is still said by a finished mission, as the hours of its window", () => {
    const m = mission(1, {
      state: "done",
      result: "hit",
      start: NOW_S - 3 * HOUR,
      end: NOW_S - 2 * HOUR,
    });
    expect(partsOf(m).at(-1)).toEqual(dimmed("1100 to 1200"));
  });

  // MissionCardTest.aWindowEndsOnlyOnAMissionStillOpenAndOnlyAfterItsEnd
  test("says window ended, in warning, for a mission still open past its end", () => {
    for (const state of ["plan", "acc", "exe"] as const) {
      const m = mission(1, {
        state,
        start: NOW_S - 2 * HOUR,
        end: sec("2026-12-18T13:47:00+02:00"),
      });
      expect(partsOf(m).at(-1), state).toEqual(warning("window ended 1347"));
    }
  });

  test("never says it for a state that is not open: those keep the hours", () => {
    const states: MissionState[] = ["exp", "lnd", "lost", "done", "abort", "cancel"];
    for (const state of states) {
      const m = mission(1, {
        state,
        start: NOW_S - 2 * HOUR,
        end: sec("2026-12-18T13:47:00+02:00"),
      });
      const last = partsOf(m).at(-1);
      expect(last, state).toEqual(dimmed("1200 to 1347"));
    }
  });

  test("a window ends after its end, never at it: at the second it has not ended, a second later it has", () => {
    const m = mission(1, { state: "acc", start: NOW_S - HOUR, end: NOW_S });
    expect(partsOf(m).at(-1)).toEqual(dimmed("1300 to 1400"));
    const later = boardOf([m], {}, NO_SETUP, NOW + 1000).active[0];
    expect(later?.parts.at(-1)).toEqual(warning("window ended 1400"));
  });

  test("and the phone's whole seconds: 999 ms past the end is still the same second", () => {
    const m = mission(1, { state: "acc", start: NOW_S - HOUR, end: NOW_S });
    const row = boardOf([m], {}, NO_SETUP, NOW + 999).active[0];
    expect(row?.parts.at(-1)).toEqual(dimmed("1300 to 1400"));
  });

  test("the hour of a window that ended on an earlier day carries no date", () => {
    const m = mission(1, {
      state: "plan",
      start: sec("2026-12-16T06:00:00+02:00"),
      end: sec("2026-12-16T18:00:00+02:00"),
    });
    expect(partsOf(m).at(-1)).toEqual(warning("window ended 1800"));
  });
});

describe("a whole row", () => {
  test("lists the lead, the name, who observed, the team and the window, in that order, with the phone's tones", () => {
    const m = mission(7, {
      state: "lnd",
      result: "dest",
      source: "obs",
      observer: "KOIRA12",
      target: "odmain-mark-1",
      team: "1j-2",
      start: sec("2026-12-18T12:00:00+02:00"),
      end: sec("2026-12-18T13:00:00+02:00"),
    });
    const row = boardOf([m], { marks: [mark("odmain-mark-1", "Bunker")] }, READY).finished[0];
    expect(row).toEqual({
      key: m.uid,
      title: "Bunker",
      parts: [
        plain("Landed, destroyed"),
        dimmed("Strike 7"),
        dimmed("observed by KOIRA12"),
        dimmed("2R/1J"),
        dimmed("1200 to 1300"),
      ],
    });
    expect(row?.flag).toBeUndefined();
  });

  test("an open mission past its window is amber twice over when nothing was reported", () => {
    const m = mission(7, {
      state: "plan",
      start: sec("2026-12-18T12:00:00+02:00"),
      end: sec("2026-12-18T13:00:00+02:00"),
    });
    expect(partsOf(m)).toEqual([plain("Planned"), warning("window ended 1300")]);
  });
});

describe("the numbers line", () => {
  // FollowTest.theNumbersCountLaunchedHitAndLost, from the states alone: the desk keeps no record of earlier states,
  // so the Kotlin's mission 6 (seen Executing before it was Aborted) is not a launch here.
  test("counts launched, hit and lost from the stored copies' states", () => {
    const board = boardOf([
      mission(1, { state: "done", result: "dest" }),
      mission(2, { state: "done", result: "miss" }),
      mission(3, { state: "lost" }),
      mission(4, { state: "abort", reason: "wx" }),
      mission(5, { state: "plan" }),
      mission(6, { state: "abort", reason: "other" }),
    ]);
    expect(board.numbers).toBe("This week: 3 launched, 1 hit, 1 lost");
  });

  test("a mission that is Planned, Accepted, Aborted or Cancelled is not a launch", () => {
    const states: MissionState[] = ["plan", "acc", "abort", "cancel"];
    const board = boardOf(states.map((state, i) => mission(i + 1, { state, result: "hit" })));
    expect(board.numbers).toBe("This week: 0 launched, 0 hit, 0 lost");
  });

  test("Executing, Expended, Landed, Lost and Done are launches", () => {
    const states: MissionState[] = ["exe", "exp", "lnd", "lost", "done"];
    const board = boardOf(states.map((state, i) => mission(i + 1, { state })));
    expect(board.numbers).toBe("This week: 5 launched, 0 hit, 1 lost");
  });

  // MissionCardTest.theCardsGoodResultsAreTheWeekLinesHitsAndDoneAsPlanned
  test("a hit is Destroyed, Damaged or Hit, and Done as planned is not", () => {
    const results: MissionResult[] = ["dest", "dmg", "hit", "full"];
    const board = boardOf(results.map((result, i) => mission(i + 1, { state: "done", result })));
    expect(board.numbers).toBe("This week: 4 launched, 3 hit, 0 lost");
  });

  test("no other result is a hit", () => {
    const results: MissionResult[] = ["ahit", "amiss", "miss", "unk", "part", "nil"];
    const board = boardOf(results.map((result, i) => mission(i + 1, { state: "done", result })));
    expect(board.numbers).toBe("This week: 6 launched, 0 hit, 0 lost");
  });

  test("a hit on a launch that has no result yet is not counted", () => {
    const board = boardOf([
      mission(1, { state: "lnd" }),
      mission(2, { state: "lnd", result: "hit" }),
    ]);
    expect(board.numbers).toBe("This week: 2 launched, 1 hit, 0 lost");
  });

  // MissionCardTest.theWeekCountsTheMissionsWhoseWindowStartedInTheLastSevenDays
  test("the week is the missions whose window started in the last 7 days: exactly 7 days back counts, a second before does not", () => {
    const missions = [
      mission(1, { state: "lnd", start: NOW_S - 7 * DAY }),
      mission(2, { state: "lnd", start: NOW_S - 7 * DAY - 1 }),
      mission(3, { state: "lnd", start: NOW_S }),
      mission(4, { state: "lnd", start: NOW_S + HOUR }),
    ];
    expect(boardOf(missions).numbers).toBe("This week: 3 launched, 0 hit, 0 lost");
  });

  test("the week turns over with the whole second, as the phone's does", () => {
    const m = mission(1, { state: "lnd", start: NOW_S - 7 * DAY });
    expect(boardOf([m], {}, NO_SETUP, NOW + 999).numbers).toBe(
      "This week: 1 launched, 0 hit, 0 lost",
    );
    expect(boardOf([m], {}, NO_SETUP, NOW + 1000).numbers).toBe(
      "This week: 0 launched, 0 hit, 0 lost",
    );
  });

  // MissionCardTest.theWeekNumbersAreFollowsOverTheWeeksMissionsAndTheUnitsOwnWhenAskedFor, over every unit's.
  test("counts every unit's missions, and one from more than a week ago is out", () => {
    const board = boardOf([
      mission(1, { state: "lnd", start: NOW_S - 100, team: "1j-2", result: "hit" }),
      mission(2, { state: "lost", start: NOW_S - 100, team: "other" }),
      mission(3, { state: "exe", start: NOW_S - 100, team: "1j-2" }),
      mission(4, { state: "lost", start: NOW_S - 7 * DAY - 5, team: "1j-2" }),
    ]);
    expect(board.numbers).toBe("This week: 3 launched, 1 hit, 1 lost");
  });

  // FollowTest.aLossStaysCountedOnceItIsReported is left out: it needs the record of earlier states.
  test("a loss that was reported as Done is not a loss: the desk holds only the last state", () => {
    const board = boardOf([mission(1, { state: "done", result: "nil" })]);
    expect(board.numbers).toBe("This week: 1 launched, 0 hit, 0 lost");
  });

  test("the line does not depend on the list a mission is in: both lists feed it", () => {
    const board = boardOf([
      mission(1, { state: "exe" }),
      mission(2, { state: "done", result: "hit" }),
    ]);
    expect(board.numbers).toBe("This week: 2 launched, 1 hit, 0 lost");
  });
});
