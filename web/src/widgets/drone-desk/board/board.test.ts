// @vitest-environment happy-dom
// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 in December, so the events below
// are written in local time with an explicit offset and the expected words read as written.
process.env.TZ = "Europe/Helsinki";

import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { type CotEvent, type TakItem, toChange } from "../../../tak/cot.ts";
import { boardOf } from "./board.ts";
import { readFeeds } from "./read.ts";
import { type DeskSetup, NO_SETUP } from "./setup.ts";
import type { Board, Part, Row } from "./types.ts";

// The fixture is a day of an HQ: Friday 18 December 2026, 1400 in Helsinki. Every item is a CoT event, built from the
// rules of formats.md sections 3 to 14 as the wire tests build theirs, and read by the real readers.

const DAY = "2026-12-18";
/** Epoch milliseconds of a local clock time on `day`, `hh:mm` or `hh:mm:ss`. */
const local = (clock: string, day = DAY): number =>
  Date.parse(`${day}T${clock.length === 5 ? `${clock}:00` : clock}+02:00`);
const sec = (clock: string, day = DAY): number => local(clock, day) / 1000;
const NOW = local("14:00");

const UAVOPS = "fi.opendefence.atak.uavops";
const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 32);
const hex32 = (n: number): string => n.toString(16).padStart(32, "0");

const event = (
  fields: Pick<CotEvent, "uid" | "type" | "time"> & {
    name: string;
    detail: string;
    lat?: number;
    lon?: number;
  },
): CotEvent => ({
  how: "h-e",
  start: 0,
  stale: 0,
  lat: fields.lat ?? 60.17,
  lon: fields.lon ?? 24.94,
  hae: 9_999_999,
  ce: 9_999_999,
  le: 9_999_999,
  uid: fields.uid,
  type: fields.type,
  time: fields.time,
  detail: `<contact callsign="${fields.name}"/>${fields.detail}<archive/>`,
});

const takItem = (source: CotEvent): TakItem => ({
  uid: source.uid,
  type: source.type,
  time: source.time,
  stale: source.time,
  geometry: { type: "Point", coordinates: [source.lon, source.lat] },
  event: source,
});

/**
 * What the store holds of a drone feed's event: BattleLog's own reader (`toChange`) makes the item, as it does for every
 * event TAK sends, and gives a corridor its `corridor`. An event it does not take stays as `takItem` makes it.
 */
const feedItem = (source: CotEvent): TakItem => {
  const change = toChange(source);
  return change?.kind === "upsert" ? change.item : takItem(source);
};

/** The corners of a closed shape: its `<link point>`s, the first one repeated at the end. */
const ring = (corners: [lat: number, lon: number][]): string =>
  [...corners, corners[0]].map((corner) => `<link point="${corner?.join(",")}"/>`).join("");
const SHAPE = ring([
  [60.1, 24.9],
  [60.2, 24.9],
  [60.2, 25],
  [60.1, 25],
]);

// The reader refuses a corridor stamped ahead of the clock it runs on, so the clock stands at the day's 1400.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

const attrs = (values: Record<string, string | number | undefined>): string =>
  Object.entries(values)
    .flatMap(([key, value]) => (value === undefined ? [] : [`${key}="${value}"`]))
    .join(" ");

// The fires feed: ODMain's marks, requests and answers.

type Mark = { uid: string; name: string; placed: string; lat: number; lon: number };
// A kilometre or more apart, so no request is "on the target" of a mission by distance.
const BUNKER: Mark = {
  uid: "odmain-mark-bunker",
  name: "Bunker",
  placed: "12:09:30",
  lat: 60.171,
  lon: 24.941,
};
const TREELINE: Mark = {
  uid: "odmain-mark-treeline",
  name: "Treeline",
  placed: "12:40:00",
  lat: 60.181,
  lon: 24.951,
};
const CROSSING: Mark = {
  uid: "odmain-mark-crossing",
  name: "Crossing",
  placed: "13:19:30",
  lat: 60.191,
  lon: 24.961,
};
const RIDGE: Mark = {
  uid: "odmain-mark-ridge",
  name: "Ridge",
  placed: "12:29:30",
  lat: 60.201,
  lon: 24.971,
};
const MARKS = [BUNKER, TREELINE, CROSSING, RIDGE];

const markEvent = (m: Mark): CotEvent =>
  event({
    uid: m.uid,
    type: "a-h-G-U-C-I",
    time: local(m.placed),
    name: m.name,
    lat: m.lat,
    lon: m.lon,
    detail: `<__odmain ${attrs({ v: 1, k: "obs", o: "KILO-4", t: sec(m.placed) })}/>`,
  });

type Ask = {
  id: string;
  mark: Mark | undefined;
  by: string;
  asked: string;
  x: string;
  unit?: string;
  provider?: string;
};

const requestEvent = ({ id, mark, by, asked, x, unit, provider = UAVOPS }: Ask): CotEvent =>
  event({
    uid: `odmain-req-${id}`,
    type: "b-m-p-s-m",
    time: local(asked),
    name: `Drones: ${mark?.name ?? "◆"}`,
    lat: mark?.lat,
    lon: mark?.lon,
    detail:
      `<__odmain ${attrs({ v: 1, k: "req", id, r: "fires", t: mark?.uid ?? "odmain-mark-gone", to: provider, x, ts: sec(asked), u: unit })}/>` +
      `<link relation="p-p" uid="ANDROID-${by}" type="a-f-G-U-C" parent_callsign="${by}"/>`,
  });

const answerEvent = (id: string, state: string, line: string, at: string, tag: string): CotEvent =>
  event({
    uid: `odmain-ans-${id}-${tag}`,
    type: "b-m-p-s-m",
    time: local(at),
    name: `Drones: ${line}`,
    detail: `<__odmain ${attrs({ v: 1, k: "ans", id, s: state, l: line, by: "Drones" })}/>`,
  });

const FIRES: CotEvent[] = [
  ...MARKS.map(markEvent),
  // Waiting: nobody has it, and the last 10 minutes before it lapses have begun.
  requestEvent({ id: "WAIT0001", mark: BUNKER, by: "ALPHA-1", asked: "12:10", x: "strike,high" }),
  // Waiting, declined by a team: its own line comes first, and its mark is older than the ask.
  requestEvent({ id: "DECLIN01", mark: TREELINE, by: "KILO-9", asked: "13:10", x: "recon,normal" }),
  answerEvent("DECLIN01", "rej", "Declined: weather", "13:15", "1a2b3c4d"),
  // Assigned to a unit by the TOC: with a team, no plan yet.
  requestEvent({
    id: "ASSIGN01",
    mark: CROSSING,
    by: "KILO-4",
    asked: "13:20",
    x: "strike,normal",
    unit: "1j-2",
  }),
  answerEvent("ASSIGN01", "rcv", "Assigned 1R/1J", "13:22", "5e6f7a8b"),
  // Taken: a mission was planned from it.
  requestEvent({
    id: "TAKEN001",
    mark: RIDGE,
    by: "KILO-4",
    asked: "12:30",
    x: "strike,normal",
    unit: "1j-2",
  }),
  answerEvent("TAKEN001", "acc", "Planned: Strike 7, 1340", "13:41", "9c0d1e2f"),
  // Lapsed: asked 130 minutes ago, so off the board, but still a request KILO-4 made today.
  requestEvent({
    id: "LAPSED01",
    mark: undefined,
    by: "KILO-4",
    asked: "11:50",
    x: "strike,normal",
  }),
  // Asked of another plugin: never the board's.
  requestEvent({
    id: "OTHER001",
    mark: BUNKER,
    by: "ALPHA-1",
    asked: "13:30",
    x: "strike,normal",
    provider: "fi.opendefence.atak.voice",
  }),
];

// The drone feed: UAVOps's missions, corridors, quotas and assignments.

type Mission = {
  n: number;
  kind: "strike" | "recon";
  st: string;
  from: string;
  to: string;
  mod: string;
  day?: string;
  more?: Record<string, string | number>;
};

const missionEvent = ({ n, kind, st, from, to, mod, day = DAY, more }: Mission): CotEvent =>
  event({
    uid: `uavops.${hex32(n)}`,
    type: "b-m-r",
    time: local(mod, day),
    // The route's callsign carries the state; it is not the mission's name.
    name: `${kind === "strike" ? "Strike" : "Recon"} ${n} ${st}`,
    detail: `<__uavops ${attrs({ v: 1, k: "mis", n, kind, st, t0: sec(from, day), t1: sec(to, day), mod: sec(mod, day), ...more })}/>`,
  });

const DRONE: CotEvent[] = [
  // Flying, planned from TAKEN001, at the Ridge mark.
  missionEvent({
    n: 7,
    kind: "strike",
    st: "exe",
    from: "13:40",
    to: "14:40",
    mod: "13:50",
    more: { team: "1j-2", tgt: RIDGE.uid, lnk: "TAKEN001" },
  }),
  // Planned and high priority: first of the active ones, though it starts later.
  missionEvent({
    n: 2,
    kind: "recon",
    st: "plan",
    from: "14:30",
    to: "15:30",
    mod: "13:55",
    more: { team: "1j-2", pri: "high" },
  }),
  // Landed, hit.
  missionEvent({
    n: 5,
    kind: "strike",
    st: "lnd",
    from: "12:30",
    to: "13:30",
    mod: "13:20",
    more: { team: "1j-1", res: "hit", src: "rep" },
  }),
  // Done, seen by an observer.
  missionEvent({
    n: 3,
    kind: "recon",
    st: "done",
    from: "12:00",
    to: "13:00",
    mod: "13:00",
    more: { team: "1j-2", res: "full", src: "obs", cby: "KOIRA12" },
  }),
  // Lost, with no result reported.
  missionEvent({
    n: 4,
    kind: "strike",
    st: "lost",
    from: "11:30",
    to: "12:30",
    mod: "12:50",
    more: { team: "1j-1" },
  }),
  // Eight days old: past its 7 days, so off the board.
  missionEvent({
    n: 1,
    kind: "strike",
    st: "done",
    from: "10:00",
    to: "11:00",
    mod: "11:00",
    day: "2026-12-10",
    more: { team: "1j-1", res: "hit", src: "rep" },
  }),
  // A corridor running now, and one that ended at 1230.
  event({
    uid: `uavops.cor.${hex32(1)}`,
    type: "u-d-f",
    time: local("05:40"),
    name: "Lehto",
    detail: `${SHAPE}<__uavops ${attrs({ v: 1, k: "cor", on: "1j-2", t0: sec("06:00"), t1: sec("18:00"), by: "HQ-1", mod: sec("05:40") })}/>`,
  }),
  event({
    uid: `uavops.cor.${hex32(2)}`,
    type: "u-d-f",
    time: local("05:45"),
    name: "Suo",
    detail: `${SHAPE}<__uavops ${attrs({ v: 1, k: "cor", on: "1j-1", t0: sec("06:00"), t1: sec("12:30"), by: "HQ-1", mod: sec("05:45") })}/>`,
  }),
  // KILO-4 may ask 2R/1J twice a day until 1800, and has asked three times today; ALPHA-1's quota ended at 1300.
  event({
    uid: `uavops.quo.${hash("KILO-4|1j-2")}`,
    type: "b-m-p-s-m",
    time: local("05:50"),
    name: "Quota KILO-4 on 2R/1J",
    detail: `<__uavops ${attrs({ v: 1, k: "quo", to: "KILO-4", on: "1j-2", n: 2, t0: sec("06:00"), t1: sec("18:00"), by: "HQ-1", mod: sec("05:50") })}/>`,
  }),
  event({
    uid: `uavops.quo.${hash("ALPHA-1|1j-1")}`,
    type: "b-m-p-s-m",
    time: local("05:55"),
    name: "Quota ALPHA-1 on 1R/1J",
    detail: `<__uavops ${attrs({ v: 1, k: "quo", to: "ALPHA-1", on: "1j-1", n: 3, t0: sec("06:00"), t1: sec("13:00"), by: "HQ-1", mod: sec("05:55") })}/>`,
  }),
  // The TOC assigned ASSIGN01 to 1R/1J.
  event({
    uid: `uavops.asg.${hash("ASSIGN01")}`,
    type: "b-m-p-s-m",
    time: local("13:22"),
    name: "Assigned 1R/1J",
    detail: `<__uavops ${attrs({ v: 1, k: "asg", lnk: "ASSIGN01", to: "1j-1", by: "TOC-1", mod: sec("13:22") })}/>`,
  }),
];

const PATHS: Record<string, string> = { "1j-2": "2R/1J", "1j-1": "1R/1J" };
const ready = (quotas = true): DeskSetup => ({
  kind: "ready",
  path: (id) => PATHS[id],
  isAtOrUnder: (unit, above) => unit === above,
  quotas,
});

const board = async (setup: DeskSetup, now = NOW): Promise<Board> =>
  boardOf(await readFeeds(DRONE.map(feedItem), FIRES.map(takItem)), setup, now);

const part = (text: string, tone: Part["tone"]): Part => ({ text, tone });
const plain = (text: string): Part => part(text, "plain");
const dimmed = (text: string): Part => part(text, "dimmed");
const warning = (text: string): Part => part(text, "warning");

const EMPTY_REQUESTS = "No requests now. A request shows here for two hours after it is asked.";

const rows = (list: Row[]): string[] => list.map(({ key }) => key);

describe("boardOf, end to end from CoT events", () => {
  test("says the whole board of the day, in the phones' words", async () => {
    expect(await board(ready())).toEqual({
      requests: {
        waiting: 2,
        groups: [
          {
            rows: [
              {
                key: "WAIT0001",
                title: "Bunker",
                flag: warning("High priority"),
                parts: [
                  dimmed("Strike"),
                  dimmed("asked by ALPHA-1 at 1210"),
                  warning("lapses in 10 min"),
                ],
              },
              {
                key: "DECLIN01",
                title: "Treeline",
                parts: [
                  warning("Declined: weather"),
                  dimmed("Recon"),
                  dimmed("asked by KILO-9 at 1310"),
                  warning("mark seen 1 h ago"),
                ],
              },
            ],
          },
          {
            heading: "With a team",
            rows: [
              {
                key: "ASSIGN01",
                title: "Crossing",
                parts: [
                  plain("With 1R/1J, no plan yet"),
                  dimmed("Strike"),
                  dimmed("asked by KILO-4 at 1320"),
                ],
              },
            ],
          },
          {
            rows: [
              {
                key: "TAKEN001",
                title: "Ridge",
                parts: [dimmed("Strike 7"), plain("Flying"), dimmed("2R/1J")],
              },
            ],
          },
        ],
        empty: EMPTY_REQUESTS,
      },
      missions: {
        numbers: "This week: 4 launched, 1 hit, 1 lost",
        active: [
          {
            key: `uavops.${hex32(2)}`,
            title: "Recon 2",
            parts: [plain("Planned"), dimmed("2R/1J"), dimmed("1430 to 1530")],
          },
          {
            key: `uavops.${hex32(7)}`,
            title: "Ridge",
            parts: [plain("Flying since 1350"), dimmed("Strike 7"), dimmed("2R/1J")],
          },
        ],
        finished: [
          {
            key: `uavops.${hex32(5)}`,
            title: "Strike 5",
            parts: [plain("Landed, hit"), dimmed("1R/1J"), dimmed("1230 to 1330")],
          },
          {
            key: `uavops.${hex32(3)}`,
            title: "Recon 3",
            parts: [
              plain("Done as planned"),
              dimmed("observed by KOIRA12"),
              dimmed("2R/1J"),
              dimmed("1200 to 1300"),
            ],
          },
          {
            key: `uavops.${hex32(4)}`,
            title: "Strike 4",
            parts: [warning("Lost, not reported"), dimmed("1R/1J"), dimmed("1130 to 1230")],
          },
        ],
        emptyActive: "No active missions. A team's plan shows here.",
        emptyFinished: "Nothing finished yet.",
      },
      corridors: {
        live: 1,
        running: [
          {
            key: `uavops.cor.${hex32(1)}`,
            title: "Lehto",
            parts: [dimmed("2R/1J"), dimmed("0600 to 1800")],
          },
        ],
        ended: [
          {
            key: `uavops.cor.${hex32(2)}`,
            title: "Suo",
            parts: [dimmed("1R/1J"), dimmed("Ended 1230")],
          },
        ],
        empty: "No corridors yet. The HQ draws one on a phone.",
      },
      quotas: {
        live: 1,
        running: [
          {
            key: `uavops.quo.${hash("KILO-4|1j-2")}`,
            title: "KILO-4",
            parts: [
              dimmed("asks 2R/1J"),
              dimmed("2 a day"),
              warning("3 used today"),
              dimmed("0600 to 1800"),
            ],
          },
        ],
        ended: [
          {
            key: `uavops.quo.${hash("ALPHA-1|1j-1")}`,
            title: "ALPHA-1",
            parts: [dimmed("1R/1J"), dimmed("Ended 1300")],
          },
        ],
        empty: "No quotas yet. A quota needs a corridor on its team.",
      },
    });
  });

  test("leaves out the request that lapsed, the other plugin's and the mission eight days old", async () => {
    const { requests, missions } = await board(ready());
    const keys = rows(requests.groups.flatMap((group) => group.rows));
    expect(keys).not.toContain("LAPSED01");
    expect(keys).not.toContain("OTHER001");
    expect(rows([...missions.active, ...missions.finished])).not.toContain(`uavops.${hex32(1)}`);
  });

  test("a request leaves two hours after it was asked, the taken one with it", async () => {
    // 1431: WAIT0001 (asked 1210) and TAKEN001 (asked 1230) have left; DECLIN01 (1310) and ASSIGN01 (1320) stay.
    const later = await board(ready(), local("14:31"));
    expect(rows(later.requests.groups.flatMap((group) => group.rows))).toEqual([
      "DECLIN01",
      "ASSIGN01",
    ]);
    expect(later.requests.waiting).toBe(1);
    // 1521: they are all gone, and the page says what an empty one says.
    const empty = await board(ready(), local("15:21"));
    expect(empty.requests).toEqual({ waiting: 0, groups: [], empty: EMPTY_REQUESTS });
  });

  test("with no feed items the lists are empty and say so", async () => {
    const none = boardOf(await readFeeds([], []), ready(), NOW);
    expect(none.requests.groups).toEqual([]);
    expect(none.requests.waiting).toBe(0);
    expect(none.missions).toMatchObject({
      active: [],
      finished: [],
      numbers: "This week: 0 launched, 0 hit, 0 lost",
    });
    expect(none.corridors).toMatchObject({ live: 0, running: [], ended: [] });
    expect(none.quotas).toMatchObject({ live: 0, running: [], ended: [] });
  });
});

describe("the corridors of the board", () => {
  const corridorEvent = (
    n: number,
    name: string,
    element: Record<string, string | number>,
    shape = SHAPE,
  ): CotEvent =>
    event({
      uid: `uavops.cor.${hex32(n)}`,
      type: "u-d-f",
      time: local("05:40"),
      name,
      detail: `${shape}<__uavops ${attrs({ k: "cor", on: "1j-2", by: "HQ-1", mod: sec("05:40"), ...element })}/>`,
    });
  const boardOfEvents = async (events: CotEvent[]): Promise<Board> =>
    boardOf(await readFeeds(events.map(feedItem), []), ready(), NOW);

  test("a corridor with daily hours is listed, open or closed, with the corridor list's note", async () => {
    // Daily 1300 to 1500 and daily 1800 to 2000, for a week from 0600 on the 18th, in the zone of the phones.
    const week = { t0: sec("06:00"), t1: sec("06:00") + 7 * 86_400 };
    const day = (periods: string) => ({ v: 2, typ: "road", day: periods, tz: "Europe/Helsinki" });
    const { corridors } = await boardOfEvents([
      corridorEvent(3, "Evening", { ...week, ...day("1800-2000") }),
      corridorEvent(4, "Afternoon", { ...week, ...day("1300-1500") }),
    ]);
    expect(corridors).toEqual({
      live: 1,
      running: [
        {
          key: `uavops.cor.${hex32(4)}`,
          title: "Afternoon",
          parts: [dimmed("2R/1J"), dimmed("Open until 1500")],
        },
        {
          key: `uavops.cor.${hex32(3)}`,
          title: "Evening",
          parts: [dimmed("2R/1J"), dimmed("Closed, opens 1800")],
        },
      ],
      ended: [],
      empty: "No corridors yet. The HQ draws one on a phone.",
    });
  });

  test("a corridor of either version and any type is listed", async () => {
    const { corridors } = await boardOfEvents([
      corridorEvent(5, "Road", { v: 2, typ: "road", t0: sec("06:00"), t1: sec("18:00") }),
      corridorEvent(6, "Tunnel", { v: 2, typ: "under", t0: sec("06:00"), t1: sec("17:00") }),
      corridorEvent(7, "Air", { v: 1, t0: sec("06:00"), t1: sec("19:00") }),
    ]);
    expect(corridors?.running.map(({ title }) => title)).toEqual(["Air", "Road", "Tunnel"]);
    expect(corridors?.live).toBe(3);
  });

  test("an item that is no corridor for BattleLog's reader is not listed, whatever the desk could read of it", async () => {
    const element = { v: 1, t0: sec("06:00"), t1: sec("18:00") };
    const { corridors } = await boardOfEvents([
      corridorEvent(8, "Fine", element),
      // No name the phones take, no shape, a shape of two corners, a uid that is no corridor's.
      corridorEvent(9, "", element),
      corridorEvent(10, "Flat", element, ""),
      corridorEvent(11, "Line", element, ring([[60.1, 24.9]])),
      { ...corridorEvent(12, "Foreign", element), uid: "someone-elses-drawing" },
    ]);
    expect(corridors?.running.map(({ title }) => title)).toEqual(["Fine"]);
  });

  test("a corridor's unit reads as the setup names it, and a unit it does not name as not known", async () => {
    const element = { v: 1, t0: sec("06:00"), t1: sec("18:00") };
    const events = [
      corridorEvent(13, "Known", element),
      corridorEvent(14, "Unnamed", { ...element, on: "9z" }),
    ];
    const read = await readFeeds(events.map(feedItem), []);
    expect(boardOf(read, ready(), NOW).corridors?.running.map(({ parts }) => parts[0])).toEqual([
      dimmed("2R/1J"),
      dimmed("Unit not known"),
    ]);
    expect(boardOf(read, NO_SETUP, NOW).corridors?.running.map(({ parts }) => parts[0])).toEqual([
      dimmed("Unit not known"),
      dimmed("Unit not known"),
    ]);
  });
});

describe("the setup", () => {
  /** The board of a ready setup with every unit the setup names written as the phones write an unknown one. */
  const unknown = (known: Board): Board =>
    JSON.parse(
      JSON.stringify(known)
        .replaceAll("2R/1J", "Unit not known")
        .replaceAll("1R/1J", "Unit not known"),
    );

  test("not ready: every unit reads `Unit not known`, whatever the setup would say", async () => {
    const withPaths = await board(ready());
    for (const setup of [
      NO_SETUP,
      { ...ready(), kind: "loading" as const },
      { ...ready(), kind: "failed" as const },
    ]) {
      expect(await board(setup)).toEqual(unknown(withPaths));
    }
  });

  test("not ready: the rows name an unknown unit where the ready board names a path", async () => {
    const { requests, missions, corridors, quotas } = await board(NO_SETUP);
    expect(requests.groups[1]?.rows[0]?.parts[0]).toEqual(
      plain("With Unit not known, no plan yet"),
    );
    expect(requests.groups[2]?.rows[0]?.parts.at(-1)).toEqual(dimmed("Unit not known"));
    expect(missions.active[0]?.parts[1]).toEqual(dimmed("Unit not known"));
    expect(corridors?.running[0]?.parts[0]).toEqual(dimmed("Unit not known"));
    expect(quotas?.running[0]?.parts[0]).toEqual(dimmed("asks Unit not known"));
  });

  test("not ready: the quotas and corridors stay on", async () => {
    const { corridors, quotas } = await board(NO_SETUP);
    expect(corridors?.live).toBe(1);
    expect(quotas?.live).toBe(1);
  });

  test("quotas off: corridors and quotas are null, and the requests and missions are what they were", async () => {
    const on = await board(ready());
    const off = await board(ready(false));
    expect(off.corridors).toBeNull();
    expect(off.quotas).toBeNull();
    expect(off.requests).toEqual(on.requests);
    expect(off.missions).toEqual(on.missions);
  });
});
