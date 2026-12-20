// The clock words are the browser's local time, so the zone is fixed: Helsinki, UTC+3 until 25 October 2026.
process.env.TZ = "Europe/Helsinki";

import { describe, expect, test } from "vitest";
import type { TakItem } from "../../../tak/cot.ts";
import type { Corridor } from "../../../tak/protocol/corridor-card.ts";
import type { OdmainRequest } from "../wire/odmain.ts";
import type { UavopsQuota } from "../wire/uavops.ts";
import { corridorsOf, quotasOf } from "./cards.ts";
import type { Held, Read } from "./read.ts";
import { type DeskSetup, NO_SETUP } from "./setup.ts";
import type { Row } from "./types.ts";

// Epochs are stated as UTC instants. The tests' "now" is 13:00 on 20 October 2026 in Helsinki, so the local day
// began at 2026-10-19T21:00:00Z.
const epoch = (iso: string): number => Date.parse(iso) / 1000;
const NOW_S = epoch("2026-10-20T10:00:00Z");
const NOW = NOW_S * 1000;
const TODAY_START = epoch("2026-10-19T21:00:00Z");
// 06:00 and 18:00 local on 20 October.
const SIX = epoch("2026-10-20T03:00:00Z");
const EIGHTEEN = epoch("2026-10-20T15:00:00Z");
const HOUR = 3600;
const DAY = 86_400;
const UAVOPS = "fi.opendefence.atak.uavops";

const PATHS: Record<string, string> = { "1j-2": "1J/2", "1j-1": "1R/1J", "1j": "1J" };
/** The chain behind a ready setup that knows one: the platoon `1j` over its squads `1j-1` and `1j-2`. */
const CHAIN: Record<string, string> = { "1j-1": "1j", "1j-2": "1j" };
const underNothing = (unit: string, above: string): boolean => unit === above;
const underChain = (unit: string, above: string): boolean =>
  unit === above || CHAIN[unit] === above;
const ready = (quotas = true, isAtOrUnder = underNothing): DeskSetup => ({
  kind: "ready",
  path: (id) => PATHS[id],
  isAtOrUnder,
  quotas,
});

const uid = (prefix: string, n: number): string =>
  `uavops.${prefix}.${n.toString(16).padStart(32, "0")}`;

/** An item of the drone feed that BattleLog's corridor reader took for a corridor, named `name`. */
const corridor = (n: number, over: Partial<Corridor> = {}, name = "Lehto"): TakItem => ({
  uid: uid("cor", n),
  type: "u-d-f",
  callsign: name,
  time: NOW,
  stale: NOW + 1,
  geometry: { type: "Polygon", coordinates: [] },
  event: {} as TakItem["event"],
  corridor: {
    unit: "1j-2",
    t0: NOW_S - HOUR,
    t1: NOW_S + HOUR,
    by: "HQ-1",
    mod: NOW_S,
    type: "air",
    ...over,
  },
});

/** Daily hours in the zone the tests run in: Helsinki. */
const daily = (periods: [number, number][]) => ({ daily: { periods, zone: "Europe/Helsinki" } });

const quota = (n: number, over: Partial<UavopsQuota> = {}): Held<UavopsQuota> => ({
  item: {
    k: "quo",
    uid: uid("quo", n),
    to: "KILO-4",
    on: "1j-2",
    perDay: 3,
    start: NOW_S - HOUR,
    end: NOW_S + HOUR,
    by: "HQ-1",
    modified: NOW_S,
    ...over,
  },
  time: NOW,
  type: "b-m-p-s-m",
});

type Asking = Partial<OdmainRequest> & { at?: number };

/** A request on the fires feed; `at` is its CoT time in epoch seconds, which `askedAt` overrides when present. */
const request = (id: string, over: Asking = {}): Held<OdmainRequest> => {
  const { at = NOW_S - 600, ...item } = over;
  return {
    item: {
      k: "req",
      uid: `odmain-req-${id}`,
      id,
      topic: "fires",
      target: "odmain-mark",
      area: false,
      provider: UAVOPS,
      askedAt: at,
      author: { callsign: "KILO-4" },
      ...item,
    },
    time: at * 1000,
    type: "b-m-p-s-m",
  };
};

const readOf = (part: Partial<Read>): Read => ({
  requests: [],
  answers: [],
  marks: [],
  missions: [],
  corridors: [],
  quotas: [],
  assignments: [],
  declines: [],
  picks: new Map(),
  ...part,
});

const keys = (rows: Row[] | undefined): string[] => (rows ?? []).map(({ key }) => key);
const texts = (row: Row | undefined): string[] => (row?.parts ?? []).map(({ text }) => text);

describe("corridorsOf", () => {
  test("is null while the setup turns quotas and corridors off, and on while the setup is not ready", () => {
    const read = readOf({ corridors: [corridor(1)] });
    expect(corridorsOf(read, ready(false), NOW)).toBeNull();
    expect(corridorsOf(read, ready(true), NOW)?.running).toHaveLength(1);
    // A setup that is not ready says nothing of its own: quotas are on.
    expect(
      corridorsOf(read, { ...NO_SETUP, kind: "failed", quotas: false }, NOW)?.running,
    ).toHaveLength(1);
    expect(corridorsOf(read, NO_SETUP, NOW)?.running).toHaveLength(1);
  });

  test("says what it holds when it holds nothing", () => {
    expect(corridorsOf(readOf({}), ready(), NOW)).toEqual({
      live: 0,
      running: [],
      ended: [],
      empty: "No corridors yet. The HQ draws one on a phone.",
    });
  });

  test("a running row has the item's uid as its key, the corridor's name, its unit's path and the list's note, in two dimmed parts", () => {
    const read = readOf({ corridors: [corridor(1, { t0: SIX, t1: EIGHTEEN })] });
    const row = corridorsOf(read, ready(), NOW)?.running[0];
    expect(row).toEqual({
      key: uid("cor", 1),
      title: "Lehto",
      parts: [
        { text: "1J/2", tone: "dimmed" },
        { text: "0600 to 1800", tone: "dimmed" },
      ],
    });
  });

  test("an ended row has the path and the list's `ended 1800` in place of the hours", () => {
    const read = readOf({ corridors: [corridor(1, { t0: SIX, t1: EIGHTEEN })] });
    const board = corridorsOf(read, ready(), epoch("2026-10-20T16:00:00Z") * 1000);
    expect(board?.running).toEqual([]);
    expect(board?.live).toBe(0);
    expect(board?.ended[0]).toEqual({
      key: uid("cor", 1),
      title: "Lehto",
      parts: [
        { text: "1J/2", tone: "dimmed" },
        { text: "Ended 1800", tone: "dimmed" },
      ],
    });
  });

  test("a unit the setup does not name reads `Unit not known`, whether the setup is not ready or lacks the unit", () => {
    const read = readOf({ corridors: [corridor(1, { unit: "zz-9" })] });
    expect(texts(corridorsOf(read, ready(), NOW)?.running[0])[0]).toBe("Unit not known");
    const known = readOf({ corridors: [corridor(1)] });
    expect(texts(corridorsOf(known, NO_SETUP, NOW)?.running[0])[0]).toBe("Unit not known");
  });

  test("the four states: open, closed and upcoming are the running list in that order, ended is apart, and live counts the open", () => {
    // 1300 on 20 October. The daily corridors repeat from 1200 to 1400 and from 1800 to 2200.
    const week = { t0: NOW_S - DAY, t1: NOW_S + DAY };
    const read = readOf({
      corridors: [
        corridor(1, { t0: NOW_S - 10 * HOUR, t1: NOW_S - HOUR }, "Over"),
        corridor(2, { t0: NOW_S + 2 * HOUR, t1: NOW_S + 4 * HOUR }, "Later"),
        corridor(3, { ...week, ...daily([[18 * 60, 22 * 60]]) }, "Evening"),
        corridor(4, { ...week, ...daily([[12 * 60, 14 * 60]]) }, "Noon"),
        corridor(5, { t1: NOW_S + 30 * 60 }, "Plain"),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    // Open (Noon, Plain), closed (Evening), upcoming (Later); one `mod` for all, so by name within a state.
    expect(board?.running.map(({ title }) => title)).toEqual(["Noon", "Plain", "Evening", "Later"]);
    expect(board?.ended.map(({ title }) => title)).toEqual(["Over"]);
    expect(board?.live).toBe(2);
  });

  test("the line's note is the corridor list's, in the phone's words, with the day when it is not today", () => {
    const week = { t0: NOW_S - DAY, t1: NOW_S + DAY };
    const read = readOf({
      corridors: [
        corridor(1, { t1: epoch("2026-10-20T19:00:00Z") }, "Until"),
        corridor(2, { t1: epoch("2026-10-21T01:30:00Z") }, "Tomorrow"),
        corridor(3, { ...week, ...daily([[18 * 60, 22 * 60]]) }, "Opens"),
        corridor(
          4,
          { t0: epoch("2026-10-21T03:00:00Z"), t1: epoch("2026-10-21T15:00:00Z") },
          "From",
        ),
        corridor(5, { t0: SIX, t1: epoch("2026-10-20T08:00:00Z") }, "Ended"),
        corridor(
          6,
          { t0: epoch("2026-10-18T03:00:00Z"), t1: epoch("2026-10-18T06:00:00Z") },
          "Old",
        ),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    const noteOf = (title: string) =>
      texts(
        [...(board?.running ?? []), ...(board?.ended ?? [])].find((row) => row.title === title),
      )[1];
    expect(noteOf("Until")).toBe("1200 to 2200");
    expect(noteOf("Tomorrow")).toBe("20.10. 1200 to 21.10. 0430");
    expect(noteOf("Opens")).toBe("Closed, opens 1800");
    expect(noteOf("From")).toBe("21.10. 0600 to 1800");
    expect(noteOf("Ended")).toBe("Ended 1100");
    expect(noteOf("Old")).toBe("Ended 18.10. 0900");
  });

  test("a corridor with daily hours is on the board, open or closed", () => {
    const week = { t0: NOW_S - DAY, t1: NOW_S + DAY };
    const read = readOf({
      corridors: [
        corridor(1, { ...week, ...daily([[12 * 60, 14 * 60]]) }, "Open now"),
        corridor(2, { ...week, ...daily([[18 * 60, 22 * 60]]) }, "Closed now"),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    expect(board?.running.map(({ title }) => title)).toEqual(["Open now", "Closed now"]);
    expect(texts(board?.running[0])).toEqual(["1J/2", "Open until 1400"]);
    expect(texts(board?.running[1])).toEqual(["1J/2", "Closed, opens 1800"]);
    expect(board?.live).toBe(1);
  });

  test("a corridor in daily hours of another zone says which zone the times are in", () => {
    const hours = { periods: [[12 * 60, 14 * 60]] as [number, number][], zone: "UTC" };
    const read = readOf({ corridors: [corridor(1, { t1: NOW_S + DAY, daily: hours })] });
    // 1300 in Helsinki is 1000 UTC: 1200 to 1400 UTC is two hours away, and the note is in Helsinki's clock.
    expect(texts(corridorsOf(read, ready(), NOW)?.running[0])[1]).toBe(
      "Closed, opens 1500 (Europe/Helsinki)",
    );
  });

  test("a corridor has ended once its end is before now", () => {
    const read = readOf({
      corridors: [
        corridor(1, { t1: NOW_S }),
        corridor(2, { t1: NOW_S - 1 }),
        corridor(3, { t1: NOW_S + 1 }),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    expect(keys(board?.running)).toEqual([uid("cor", 1), uid("cor", 3)]);
    expect(keys(board?.ended)).toEqual([uid("cor", 2)]);
  });

  test("live counts the open ones, the start and the end of the hours included", () => {
    const read = readOf({
      corridors: [
        corridor(1, { t0: NOW_S, t1: NOW_S + 10 }),
        corridor(2, { t0: NOW_S - 10, t1: NOW_S }),
        corridor(3, { t0: NOW_S - 10, t1: NOW_S - 1 }),
        corridor(4, { t0: NOW_S + 1, t1: NOW_S + 10 }),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    expect(board?.live).toBe(2);
    // The one that has not started is listed with the running ones; the one that ended a second ago is ended.
    expect(keys(board?.running)).toEqual([uid("cor", 1), uid("cor", 2), uid("cor", 4)]);
    expect(keys(board?.ended)).toEqual([uid("cor", 3)]);
  });

  test("a corridor leaves the board 7 days after its end", () => {
    const read = readOf({
      corridors: [
        corridor(1, { t0: NOW_S - 8 * DAY, t1: NOW_S - 7 * DAY - 1 }),
        corridor(2, { t0: NOW_S - 8 * DAY, t1: NOW_S - 7 * DAY }),
        corridor(3),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    expect(keys(board?.ended)).toEqual([uid("cor", 2)]);
    expect(keys(board?.running)).toEqual([uid("cor", 3)]);
  });

  test("each list is in the corridor list's order: the newest change first, as the phones list them", () => {
    const read = readOf({
      corridors: [
        corridor(1, { t1: NOW_S + HOUR, mod: NOW_S - 30 }),
        corridor(2, { t1: NOW_S + 3 * HOUR, mod: NOW_S - 10 }),
        corridor(3, { t1: NOW_S + 2 * HOUR, mod: NOW_S - 20 }),
        corridor(4, { t0: NOW_S - 5 * HOUR, t1: NOW_S - HOUR, mod: NOW_S - 6 * HOUR }),
        corridor(5, { t0: NOW_S - 5 * HOUR, t1: NOW_S - 3 * HOUR, mod: NOW_S - 4 * HOUR }),
        corridor(6, { t0: NOW_S - 5 * HOUR, t1: NOW_S - 2 * HOUR, mod: NOW_S - 5 * HOUR }),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    expect(keys(board?.running)).toEqual([uid("cor", 2), uid("cor", 3), uid("cor", 1)]);
    expect(keys(board?.ended)).toEqual([uid("cor", 5), uid("cor", 6), uid("cor", 4)]);
  });

  test("the newest change of each uid wins", () => {
    const read = readOf({
      corridors: [
        corridor(1, { mod: NOW_S }, "First"),
        corridor(1, { unit: "1j", mod: NOW_S - 5 }, "Older"),
        corridor(1, { mod: NOW_S }, "Same mod"),
        corridor(2, { mod: NOW_S - 50 }, "Other"),
        corridor(1, { unit: "1j-1", mod: NOW_S + 5 }, "Newer"),
      ],
    });
    const board = corridorsOf(read, ready(), NOW);
    expect(board?.running.map(({ key, title }) => [key, title])).toEqual([
      [uid("cor", 1), "Newer"],
      [uid("cor", 2), "Other"],
    ]);
    expect(texts(board?.running[0])[0]).toBe("1R/1J");
  });

  test("two copies with one `mod` are settled by their area data, as the map and the phones settle them", () => {
    const read = readOf({
      corridors: [corridor(1, {}, "First"), corridor(1, { unit: "1j" }, "Second")],
    });
    const rows = corridorsOf(read, ready(), NOW)?.running;
    expect(rows?.map(({ title }) => title)).toEqual(["Second"]);
  });

  test("an item without a corridor is not listed, whatever it is called", () => {
    const plain: TakItem = { ...corridor(2), corridor: undefined };
    const read = readOf({ corridors: [plain] });
    expect(corridorsOf(read, ready(), NOW)).toMatchObject({ live: 0, running: [], ended: [] });
    const both = readOf({ corridors: [plain, corridor(1)] });
    expect(keys(corridorsOf(both, ready(), NOW)?.running)).toEqual([uid("cor", 1)]);
  });

  test("passes the name on as it came, markup and all", () => {
    const read = readOf({ corridors: [corridor(1, {}, "<b>Lehto</b> & co")] });
    expect(corridorsOf(read, ready(), NOW)?.running[0]?.title).toBe("<b>Lehto</b> & co");
  });
});

describe("quotasOf", () => {
  test("is null while the setup turns quotas and corridors off, and on while the setup is not ready", () => {
    const read = readOf({ quotas: [quota(1)] });
    expect(quotasOf(read, ready(false), NOW)).toBeNull();
    expect(quotasOf(read, ready(true), NOW)?.running).toHaveLength(1);
    expect(
      quotasOf(read, { ...NO_SETUP, kind: "failed", quotas: false }, NOW)?.running,
    ).toHaveLength(1);
    expect(quotasOf(read, NO_SETUP, NOW)?.running).toHaveLength(1);
  });

  test("says what it holds when it holds nothing", () => {
    expect(quotasOf(readOf({}), ready(), NOW)).toEqual({
      live: 0,
      running: [],
      ended: [],
      empty: "No quotas yet. A quota needs a corridor on its team.",
    });
  });

  test("a running row names the unit, how many a day, the count used today and the hours (QuotasTest.theLineNamesWhoOnWhomHowManyAndTheHours)", () => {
    const read = readOf({ quotas: [quota(1, { start: SIX, end: EIGHTEEN })] });
    expect(quotasOf(read, ready(), NOW)?.running[0]).toEqual({
      key: uid("quo", 1),
      title: "KILO-4",
      parts: [
        { text: "asks 1J/2", tone: "dimmed" },
        { text: "3 a day", tone: "dimmed" },
        { text: "0 used today", tone: "dimmed" },
        { text: "0600 to 1800", tone: "dimmed" },
      ],
    });
  });

  test("the title is the holder's path, else the holder as written, a callsign or an id the setup does not know", () => {
    const read = readOf({
      quotas: [quota(1, { to: "1j-1" }), quota(2, { to: "zz-9" }), quota(3, { to: "KILO-4" })],
    });
    expect(quotasOf(read, ready(), NOW)?.running.map(({ title }) => title)).toEqual([
      "1R/1J",
      "zz-9",
      "KILO-4",
    ]);
    // While the setup is not ready no unit has a path: the holder as written, the unit it is on unknown.
    const unready = quotasOf(read, NO_SETUP, NOW)?.running;
    expect(unready?.map(({ title }) => title)).toEqual(["1j-1", "zz-9", "KILO-4"]);
    expect(texts(unready?.[0])[0]).toBe("asks Unit not known");
  });

  test("an ended row has the unit and `Ended 1800`, with no count and no hours (QuotasPage.endedLine)", () => {
    const read = readOf({
      quotas: [quota(1, { start: SIX, end: EIGHTEEN })],
      requests: [request("r1", { at: epoch("2026-10-20T07:00:00Z") })],
    });
    const board = quotasOf(read, ready(), epoch("2026-10-20T16:00:00Z") * 1000);
    expect(board?.running).toEqual([]);
    expect(board?.ended[0]).toEqual({
      key: uid("quo", 1),
      title: "KILO-4",
      parts: [
        { text: "1J/2", tone: "dimmed" },
        { text: "Ended 1800", tone: "dimmed" },
      ],
    });
  });

  test("hours never carry a date, even when they cross midnight", () => {
    const read = readOf({
      quotas: [
        quota(1, { start: epoch("2026-10-20T19:00:00Z"), end: epoch("2026-10-20T23:00:00Z") }),
      ],
    });
    expect(texts(quotasOf(read, ready(), NOW)?.running[0])[3]).toBe("2200 to 0200");
  });

  test("a quota has ended once its end is before now, and is in force at both edges of its hours (QuotasTest.aQuotaIsInForceAtBothEdgesOfItsHoursAndNotASecondAfter)", () => {
    const read = readOf({ quotas: [quota(1, { start: NOW_S - 100, end: NOW_S + 100 })] });
    const at = (t: number) => quotasOf(read, ready(), (NOW_S + t) * 1000);
    expect(at(-100)?.live).toBe(1);
    expect(at(100)?.live).toBe(1);
    expect(keys(at(100)?.running)).toEqual([uid("quo", 1)]);
    // A second before the hours it is not in force, but running; a second after them it has ended.
    expect(at(-101)?.live).toBe(0);
    expect(keys(at(-101)?.running)).toEqual([uid("quo", 1)]);
    expect(at(101)?.live).toBe(0);
    expect(at(101)?.running).toEqual([]);
    expect(keys(at(101)?.ended)).toEqual([uid("quo", 1)]);
  });

  test("a quota leaves the board 7 days after its end (QuotasTest.aQuotaLeavesSevenDaysAfterItsEnd)", () => {
    const read = readOf({
      quotas: [
        quota(1, { start: NOW_S - 8 * DAY, end: NOW_S - 7 * DAY - 1 }),
        quota(2, { start: NOW_S - 8 * DAY, end: NOW_S - 7 * DAY }),
        quota(3),
      ],
    });
    const board = quotasOf(read, ready(), NOW);
    expect(keys(board?.ended)).toEqual([uid("quo", 2)]);
    expect(keys(board?.running)).toEqual([uid("quo", 3)]);
  });

  test("lists the newest change first and keeps the feed's order on an equal `mod`", () => {
    const read = readOf({
      quotas: [
        quota(1, { modified: NOW_S - 5 }),
        quota(2, { modified: NOW_S }),
        quota(3, { modified: NOW_S - 5 }),
        quota(4, { modified: NOW_S }),
      ],
    });
    expect(keys(quotasOf(read, ready(), NOW)?.running)).toEqual([
      uid("quo", 2),
      uid("quo", 4),
      uid("quo", 1),
      uid("quo", 3),
    ]);
  });

  test("the newest change of each uid wins, and one stamped more than an hour ahead is refused (QuotasTest.theNewestChangeOfEachUidWins)", () => {
    const read = readOf({
      quotas: [
        quota(1, { perDay: 3, modified: NOW_S }),
        quota(1, { perDay: 9, modified: NOW_S - 5 }),
        quota(1, { perDay: 4, modified: NOW_S + 5 }),
        quota(2, { perDay: 6, modified: NOW_S + HOUR + 1 }),
        quota(3, { perDay: 7, modified: NOW_S + HOUR }),
      ],
    });
    const board = quotasOf(read, ready(), NOW);
    expect(board?.running.map(({ key, parts }) => [key, parts[1]?.text])).toEqual([
      [uid("quo", 3), "7 a day"],
      [uid("quo", 1), "4 a day"],
    ]);
  });

  describe("the count used today (QuotaLine.used, Routing.usedToday)", () => {
    const used = (
      requests: Held<OdmainRequest>[],
      over: Partial<UavopsQuota> = {},
      setup: DeskSetup = ready(),
    ) => texts(quotasOf(readOf({ quotas: [quota(1, over)], requests }), setup, NOW)?.running[0])[2];

    test("counts the requests the holder's callsign made today, each one (QuotaLineTest.usedIsTheHoldersRequestsTodayBeforeNowByTheRoutingCount)", () => {
      expect(used([])).toBe("0 used today");
      expect(used([request("r1")])).toBe("1 used today");
      expect(used([request("r1"), request("r2", { at: NOW_S - 300 })])).toBe("2 used today");
    });

    test("leaves out yesterday's, another holder's and one made at or after now", () => {
      const held = [
        request("old", { at: TODAY_START - 1 }),
        request("other", { author: { callsign: "MIKE-1" }, unit: "2j-1" }),
        request("same", { at: NOW_S }),
        request("ahead", { at: NOW_S + 600 }),
      ];
      expect(used(held)).toBe("0 used today");
    });

    test("counts from the local midnight, and a request a second before now (QuotaLineTest.aRequestMadeExactlyNowIsNotCountedAgainstTheDayButOneASecondEarlierIs)", () => {
      expect(used([request("midnight", { at: TODAY_START })])).toBe("1 used today");
      expect(used([request("before", { at: NOW_S - 1 })])).toBe("1 used today");
      expect(used([request("same", { at: NOW_S }), request("before", { at: NOW_S - 1 })])).toBe(
        "1 used today",
      );
    });

    test("counts lapsed requests too (QuotaLineTest.theRequestsOfTodayCountAgainstTheQuota)", () => {
      // Asked three hours ago, past its two hours on the Requests list, still today.
      expect(used([request("lapsed", { at: NOW_S - 3 * HOUR })])).toBe("1 used today");
    });

    test("compares the callsign exactly (QuotaLineTest.aQuotaToTheCallsignLeavesItsCountAndItsUnit)", () => {
      expect(used([request("r1", { author: { callsign: "kilo-4" } })])).toBe("0 used today");
      expect(used([request("r1", { author: { callsign: "KILO" } })])).toBe("0 used today");
      expect(used([request("r1", { author: { callsign: "KILO-4 " } })])).toBe("0 used today");
    });

    test("a quota to a unit counts the requests from that unit, whoever asked", () => {
      const held = [
        request("r1", { author: { callsign: "NOVEM-2" }, unit: "1j-1" }),
        request("r2", { author: undefined, unit: "1j-1" }),
        request("r3", { author: { callsign: "NOVEM-2" }, unit: "1j-2" }),
      ];
      expect(used(held, { to: "1j-1" })).toBe("2 used today");
    });

    test("a quota to a platoon counts the requests of its squads when the setup knows the chain (QuotaLineTest.usedIsTheHoldersRequestsTodayBeforeNowByTheRoutingCount)", () => {
      const held = [
        request("r1", { author: undefined, unit: "1j-1" }),
        request("r2", { author: { callsign: "NOVEM-2" }, unit: "1j" }),
        request("r3", { author: { callsign: "NOVEM-2" }, unit: "2j-1" }),
      ];
      expect(used(held, { to: "1j" }, ready(true, underChain))).toBe("2 used today");
      // A quota to a squad does not count the platoon's requests, which are above it.
      expect(used(held, { to: "1j-1" }, ready(true, underChain))).toBe("1 used today");
    });

    test("counts only the unit itself while the setup knows no chain", () => {
      const held = [request("r1", { author: undefined, unit: "1j-1" })];
      expect(used(held, { to: "1j" })).toBe("0 used today");
      expect(used(held, { to: "1j" }, { ...ready(true, underChain), kind: "loading" })).toBe(
        "0 used today",
      );
    });

    test("counts only the requests addressed to UAVOps", () => {
      const held = [request("r1", { provider: "fi.opendefence.atak.voice" }), request("r2")];
      expect(used(held)).toBe("1 used today");
    });

    test("falls back to the CoT time when a request has no asked time", () => {
      const held = [
        { ...request("r1", { askedAt: undefined }), time: (NOW_S - 600) * 1000 },
        { ...request("r2", { askedAt: undefined }), time: (TODAY_START - 1) * 1000 },
      ];
      expect(used(held)).toBe("1 used today");
    });

    test("an asker whose callsign is not a text of 1 to 24 characters counts for no callsign", () => {
      const long = "A".repeat(25);
      expect(used([request("r1", { author: { callsign: long } })], { to: long })).toBe(
        "0 used today",
      );
      expect(
        used([request("r2", { author: { callsign: "A".repeat(24) } })], { to: "A".repeat(24) }),
      ).toBe("1 used today");
    });
  });

  describe("the used part's tone (QuotasPage.liveLine)", () => {
    const tone = (asked: number, perDay: number) =>
      quotasOf(
        readOf({
          quotas: [quota(1, { perDay })],
          requests: Array.from({ length: asked }, (_, i) =>
            request(`r${i}`, { at: NOW_S - 100 - i }),
          ),
        }),
        ready(),
        NOW,
      )?.running[0]?.parts[2];

    test("is warning when the holder has used more than the quota allows", () => {
      expect(tone(2, 1)).toEqual({ text: "2 used today", tone: "warning" });
    });

    test("is dimmed at the quota and below it", () => {
      expect(tone(1, 1)).toEqual({ text: "1 used today", tone: "dimmed" });
      expect(tone(0, 1)).toEqual({ text: "0 used today", tone: "dimmed" });
    });
  });
});
