// @vitest-environment happy-dom
// The zone is fixed: the clock words read the machine's local time. Helsinki is UTC+2 in December, so the events below
// are written in local time with an explicit offset and the expected words read as written.
process.env.TZ = "Europe/Helsinki";

import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useTakSession } from "../../tak/connect.ts";
import { type Unit, useUnits } from "../../tak/corridors/units.ts";
import type { CotEvent } from "../../tak/cot.ts";
import { useCallsign } from "../../tak/identity.ts";
import type { Mission } from "../../tak/missions/missions.ts";
import {
  type MissionContents,
  type MissionsState,
  useMissions,
  useMissionsSync,
} from "../../tak/missions/store.ts";
import { useNow } from "../../use-now.ts";
import { Board } from "./Board.tsx";
import { itemFacts } from "./board/facts.ts";
import type { Copy } from "./board/history.ts";
import { type Read, readFeeds } from "./board/read.ts";
import { useHistory } from "./board/use-history.ts";
import { useRead } from "./board/use-read.ts";
import { ItemPanel } from "./ItemPanel.tsx";
import { feedItems, NO_ITEMS } from "./link.ts";

vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));
vi.mock("../../tak/identity.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tak/identity.ts")>()),
  useCallsign: vi.fn(),
}));
vi.mock("../../tak/corridors/units.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tak/corridors/units.ts")>()),
  useUnits: vi.fn(),
}));
vi.mock("../../tak/missions/store.ts", () => ({ useMissions: vi.fn(), useMissionsSync: vi.fn() }));
vi.mock("../../use-now.ts", () => ({ useNow: vi.fn() }));
vi.mock("./board/use-read.ts", () => ({ useRead: vi.fn() }));
vi.mock("./board/use-history.ts", () => ({ useHistory: vi.fn() }));
// What the board hands on is read from these two, which still do their own work.
vi.mock("./board/facts.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./board/facts.ts")>();
  return { ...actual, itemFacts: vi.fn(actual.itemFacts) };
});
vi.mock("./ItemPanel.tsx", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ItemPanel.tsx")>();
  return { ...actual, ItemPanel: vi.fn(actual.ItemPanel) };
});

type TakItem = Extract<MissionContents, { kind: "loaded" }>["items"][number];

const mission = (name: string) => ({ name }) as Mission;
const items = (count: number, prefix = "item") =>
  Array.from({ length: count }, (_, i) => ({ uid: `${prefix}-${i}` }) as TakItem);
const loadedWith = (list: TakItem[]): MissionContents => ({
  kind: "loaded",
  version: "1",
  items: list,
});
const loaded = (count: number): MissionContents => loadedWith(items(count));

// The board's own tests build the lists; here a reading is only what the board is drawn from.
const NOTHING_READ: Read = {
  requests: [],
  answers: [],
  marks: [],
  missions: [],
  corridors: [],
  quotas: [],
  assignments: [],
  declines: [],
  picks: new Map(),
};

/** 1400 on Friday 18 December 2026 in Helsinki: what the ticking clock says in these tests. */
const NOW = Date.parse("2026-12-18T14:00:00+02:00");

/** Sets what the store and the reading give, as `board` and `openCorridor` draw them. */
const stage = ({
  missions = ["UAV", "FIRES"],
  contents = {},
  listFailed = false,
  read = NOTHING_READ,
  made = "store",
}: {
  missions?: string[] | null;
  contents?: Record<string, MissionContents>;
  listFailed?: boolean;
  /** What `useRead` gives: a reading, or `"none"` for one that is not done yet. */
  read?: Read | "none";
  /**
   * What the reading was made of: the arrays the store holds now (the reading is current), nothing (it was made before
   * the feeds were read) or arrays the store has since replaced (it is the last one, and a newer is on its way).
   */
  made?: "store" | "nothing" | "older";
} = {}) => {
  const state: MissionsState = {
    missions: missions ? missions.map(mission) : null,
    listFailed,
    contents: new Map(Object.entries(contents)),
    invitations: [],
  };
  const [uav, fires] = {
    store: feedItems(state),
    nothing: [NO_ITEMS, NO_ITEMS],
    older: [items(1, "older-uav"), items(1, "older-fires")],
  }[made];
  vi.mocked(useRead).mockReturnValue(read === "none" ? undefined : { read, uav, fires });
  vi.mocked(useMissions).mockReturnValue(state);
};

type Staged = Parameters<typeof stage>[0];

const board = (staged: Staged = {}) => {
  stage(staged);
  return renderToStaticMarkup(
    <MantineProvider>
      <Board />
    </MantineProvider>,
  );
};

/** What `useUnits` gives while it has no list: asking, so neither a list nor a failure. */
const NO_LIST = {
  units: undefined,
  failed: false,
  refused: false,
  damaged: false,
  areasOn: true,
  builtIn: false,
  retry: () => {},
};

/** The unit list `useUnits` gives, as the reader gives it: parents before their children. */
const withUnits = (units: Unit[] | undefined) =>
  vi.mocked(useUnits).mockReturnValue({ ...NO_LIST, units });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useCallsign).mockReturnValue("ALPHA");
  vi.mocked(useUnits).mockReturnValue(NO_LIST);
  vi.mocked(useNow).mockReturnValue(NOW);
  vi.mocked(useHistory).mockReturnValue({ state: "idle" });
});

test("it syncs the two feeds as the user's client", () => {
  board();
  expect(useMissionsSync).toHaveBeenCalledWith(["UAV", "FIRES"], "BattleOps-ALPHA");
});

test("it syncs the feeds under the names the list gives them", () => {
  board({ missions: ["fires", "OTHER", "uav"] });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["uav", "fires"], "BattleOps-ALPHA");
});

test("it syncs the exact name when a lower-case twin is listed", () => {
  board({ missions: ["uav", "UAV", "FIRES"] });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["UAV", "FIRES"], "BattleOps-ALPHA");
});

test("it syncs the exact names until the list has arrived", () => {
  board({ missions: null });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["UAV", "FIRES"], "BattleOps-ALPHA");
  board({ missions: null, listFailed: true });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["UAV", "FIRES"], "BattleOps-ALPHA");
});

test("it syncs a feed missing from the list by its exact name", () => {
  board({ missions: ["fires"] });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["UAV", "fires"], "BattleOps-ALPHA");
  board({ missions: ["uav"] });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["uav", "FIRES"], "BattleOps-ALPHA");
  board({ missions: ["OTHER"] });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["UAV", "FIRES"], "BattleOps-ALPHA");
});

test("it syncs the exact name when two case twins are listed and no exact one", () => {
  board({ missions: ["uav", "Uav", "FIRES"] });
  expect(useMissionsSync).toHaveBeenLastCalledWith(["UAV", "FIRES"], "BattleOps-ALPHA");
});

test("it syncs the feeds before the callsign is known", () => {
  vi.mocked(useCallsign).mockReturnValue(undefined);
  board();
  expect(useMissionsSync).toHaveBeenCalledWith(["UAV", "FIRES"], undefined);
});

test("it syncs the feeds with no client when the user has no callsign", () => {
  vi.mocked(useCallsign).mockReturnValue(null);
  board();
  expect(useMissionsSync).toHaveBeenCalledWith(["UAV", "FIRES"], undefined);
});

test("the client is BattleOps's own uid for the callsign, as the sender of its writes has it", () => {
  vi.mocked(useCallsign).mockReturnValue("Alpha 1");
  board();
  expect(useMissionsSync).toHaveBeenCalledWith(["UAV", "FIRES"], "BattleOps-Alpha 1");
});

test("it opens no TAK connection", () => {
  board();
  board({ missions: null });
  board({ missions: [] });
  expect(useTakSession).not.toHaveBeenCalled();
});

test("a list on its way says the feeds are being read", () => {
  const html = board({ missions: null });
  expect(html).toContain("Reading the feeds");
  expect(html).toContain("mantine-Loader-root");
  expect(html).not.toContain("Reload");
});

test("a list TAK did not give says so and offers a reload", () => {
  const html = board({ missions: null, listFailed: true });
  expect(html).toContain("Cannot read the feeds");
  expect(html).toContain(
    "Open BattleOps from the Deploy App, so your device certificate is used. If that does not help, TAK is unreachable or does not allow BattleOps yet.",
  );
  expect(html).toContain("Reload");
  expect(html).not.toContain("mantine-Loader-root");
});

test("one missing feed is named", () => {
  const html = board({ missions: ["FIRES"] });
  expect(html).toContain("Feed UAV is not listed");
  expect(html).toContain(
    "It does not exist yet, or you are not invited to it. A TAK administrator creates it once for the OpenDefence plugins.",
  );
  expect(html).not.toContain("Reload");
  expect(board({ missions: ["UAV"] })).toContain("Feed FIRES is not listed");
});

test("both feeds missing are named together", () => {
  const html = board({ missions: ["OTHER"] });
  expect(html).toContain("Feeds UAV and FIRES are not listed");
  expect(html).toContain(
    "They do not exist yet, or you are not invited to them. A TAK administrator creates them once for the OpenDefence plugins.",
  );
  expect(html).not.toContain("Reload");
});

// A day of an HQ in small: what the two feeds hold, as the board's own tests build it, read by the real readers.

const DAY = "2026-12-18";
const local = (clock: string): number => Date.parse(`${DAY}T${clock}:00+02:00`);
const sec = (clock: string): number => local(clock) / 1000;

const event = (
  fields: Pick<CotEvent, "uid" | "type" | "time"> & { name: string; detail: string },
): CotEvent => ({
  how: "h-e",
  start: 0,
  stale: 0,
  lat: 60.171,
  lon: 24.941,
  hae: 9_999_999,
  ce: 9_999_999,
  le: 9_999_999,
  ...fields,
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

const hex32 = (n: number): string => n.toString(16).padStart(32, "0");

const FIRES = [
  event({
    uid: "odmain-mark-bunker",
    type: "a-h-G-U-C-I",
    time: local("12:09"),
    name: "Bunker",
    detail: `<__odmain v="1" k="obs" o="KILO-4" t="${sec("12:09")}"/>`,
  }),
  // Asked at 1205: it lapses at 1405, so at 1400 it has five minutes left, and a request only shows while it lasts.
  event({
    uid: "odmain-req-WAIT0001",
    type: "b-m-p-s-m",
    time: local("12:05"),
    name: "Drones: Bunker",
    detail:
      `<__odmain v="1" k="req" id="WAIT0001" r="fires" t="odmain-mark-bunker" to="fi.opendefence.atak.uavops" x="strike,high" ts="${sec("12:05")}"/>` +
      `<link relation="p-p" uid="ANDROID-ALPHA-1" type="a-f-G-U-C" parent_callsign="ALPHA-1"/>`,
  }),
].map(takItem);

// The store's item of a corridor: BattleOps's reader has taken the event for one and made its `corridor`.
const corridorItem = (name: string, unit: string, n: number): TakItem => {
  const source = event({
    uid: `uavops.cor.${hex32(n)}`,
    type: "u-d-f",
    time: local("05:40"),
    name,
    detail: `<__uavops v="1" k="cor" on="${unit}" t0="${sec("06:00")}" t1="${sec("18:00")}" by="HQ-1" mod="${sec("05:40")}"/>`,
  });
  return {
    ...takItem(source),
    callsign: name,
    corridor: {
      unit,
      t0: sec("06:00"),
      t1: sec("18:00"),
      by: "HQ-1",
      mod: sec("05:40"),
      type: "air",
    },
  };
};

const MISSION = takItem(
  event({
    uid: `uavops.${hex32(7)}`,
    type: "b-m-r",
    time: local("13:50"),
    name: "Strike 7 exe",
    detail: `<__uavops v="1" k="mis" n="7" kind="strike" st="exe" t0="${sec("13:40")}" t1="${sec("14:40")}" mod="${sec("13:50")}" team="1j-2"/>`,
  }),
);

const DRONE = [MISSION, corridorItem("Lehto", "1j-2", 1)];

test("a reading is drawn as the board's four panels, with what the feeds hold", async () => {
  const html = board({
    contents: { UAV: loadedWith(DRONE), FIRES: loadedWith(FIRES) },
    read: await readFeeds(DRONE, FIRES),
  });
  for (const title of ["Requests", "Missions", "Corridors", "Quotas"]) {
    expect(html).toContain(`<section aria-label="${title}">`);
  }
  // The waiting request, at the time the ticking clock gives: five minutes before it lapses.
  expect(html).toContain(">1 waiting<");
  expect(html).toContain(">Bunker<");
  expect(html).toContain(">High priority<");
  expect(html).toContain("lapses in 5 min");
  // The mission flying and the corridor running, their unit not known until a setup is read.
  expect(html).toContain(">Strike 7<");
  expect(html).toContain("Flying since 1350");
  expect(html).toContain("Unit not known");
  expect(html).toContain(">Lehto<");
  expect(html).toContain(">1 live<");
  // The corridor's line is the corridor list's: its hours, 0600 to 1800.
  expect(html).toContain("0600 to 1800");
  expect(html).not.toContain("Reading the feeds");
  expect(html).not.toContain("TAK did not answer");
});

// The unit words: the unit list of BattleOps's corridors gives the paths.

const UNITS: Unit[] = [
  { id: "1j", path: "1K / 1J" },
  { id: "1j-2", path: "1K / 1J / 2R", parent: "1j" },
];

/** The second line of each row of a panel: its parts, which are what a row says besides its title. */
const lineOf = (html: string, title: string): string[] =>
  rowsOf(html, title).map((row) => [...row.querySelectorAll("p")].at(-1)?.textContent ?? "");

const drawn = async (uav: TakItem[]) =>
  board({
    contents: { UAV: loadedWith(uav), FIRES: loadedWith(FIRES) },
    read: await readFeeds(uav, FIRES),
  });

test("with no unit list every unit reads Unit not known: the mission's team and the corridor's unit", async () => {
  withUnits(undefined);
  const html = await drawn(DRONE);
  expect(lineOf(html, "Missions")).toEqual(["Flying since 1350, Unit not known"]);
  expect(lineOf(html, "Corridors")).toEqual(["Unit not known, 0600 to 1800"]);
  expect(html).not.toContain("1K / 1J");
});

test("a unit list that failed is no list: every unit still reads Unit not known", async () => {
  vi.mocked(useUnits).mockReturnValue({ ...NO_LIST, failed: true, refused: true });
  const html = await drawn(DRONE);
  expect(html).toContain("Unit not known");
  expect(html).not.toContain("1K / 1J");
});

test("with a unit list a unit it holds is written as its path", async () => {
  withUnits(UNITS);
  const html = await drawn(DRONE);
  expect(lineOf(html, "Missions")).toEqual(["Flying since 1350, 1K / 1J / 2R"]);
  expect(lineOf(html, "Corridors")).toEqual(["1K / 1J / 2R, 0600 to 1800"]);
  expect(html).not.toContain("Unit not known");
});

test("a unit the list does not hold still reads Unit not known, beside one it holds", async () => {
  withUnits(UNITS);
  const html = await drawn([MISSION, corridorItem("Suo", "9z", 2)]);
  expect(lineOf(html, "Missions")).toEqual(["Flying since 1350, 1K / 1J / 2R"]);
  expect(lineOf(html, "Corridors")).toEqual(["Unit not known, 0600 to 1800"]);
});

test("a list with no unit in it is a list: no unit is known", async () => {
  withUnits([]);
  const html = await drawn(DRONE);
  expect(lineOf(html, "Corridors")).toEqual(["Unit not known, 0600 to 1800"]);
});

test("a unit list TAK refused that has a stored list still gives the paths", async () => {
  vi.mocked(useUnits).mockReturnValue({ ...NO_LIST, units: UNITS, refused: true });
  const html = await drawn(DRONE);
  expect(lineOf(html, "Missions")).toEqual(["Flying since 1350, 1K / 1J / 2R"]);
  expect(lineOf(html, "Corridors")).toEqual(["1K / 1J / 2R, 0600 to 1800"]);
  expect(html).not.toContain("Unit not known");
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

/** The board on a page as a browser draws it, with its corridor row clicked: the panel is open on the corridor. */
const openCorridor = async (uav: TakItem[]) => {
  stage({
    contents: { UAV: loadedWith(uav), FIRES: loadedWith(FIRES) },
    read: await readFeeds(uav, FIRES),
  });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <MantineProvider env="test">
        <Board />
      </MantineProvider>,
    );
  });
  const row = host.querySelector<HTMLElement>('section[aria-label="Corridors"] button');
  expect(row).not.toBeNull();
  await act(async () => row?.click());
};

/** A stored copy of the corridor the board lists, as the history hook gives it. */
const storedCopy = (): Copy => ({
  item: {
    k: "cor",
    uid: `uavops.cor.${hex32(1)}`,
    name: "Lehto",
    on: "1j-2",
    start: sec("06:00"),
    end: sec("18:00"),
    by: "HQ-1",
    modified: sec("05:40"),
  },
  time: local("05:40"),
  type: "u-d-f",
});

test("with a unit list the board hands the list's setup, not the empty one, to the facts and to the panel", async () => {
  withUnits(UNITS);
  vi.mocked(useHistory).mockReturnValue({ state: "loaded", copies: [storedCopy()] });
  await openCorridor(DRONE);
  const toFacts = vi.mocked(itemFacts).mock.lastCall?.[2];
  const toPanel = vi.mocked(ItemPanel).mock.lastCall?.[0].setup;
  for (const setup of [toFacts, toPanel]) {
    expect(setup?.kind).toBe("ready");
    expect(setup?.path("1j-2")).toBe("1K / 1J / 2R");
    expect(setup?.path("9z")).toBeUndefined();
  }
  expect(toPanel).toBe(toFacts);
  // What each makes of it, on the page: the facts' line under the title and the history's line.
  const text = document.body.textContent ?? "";
  expect(text).toContain("For 1K / 1J / 2R, 0600 to 1800");
  expect(text).toContain("0540 Lehto, 1K / 1J / 2R, 0600 to 1800 by HQ-1");
  expect(text).not.toContain("Unit not known");
});

test("with no unit list the board hands the empty setup to the facts and to the panel", async () => {
  vi.mocked(useHistory).mockReturnValue({ state: "loaded", copies: [storedCopy()] });
  await openCorridor(DRONE);
  const toFacts = vi.mocked(itemFacts).mock.lastCall?.[2];
  const toPanel = vi.mocked(ItemPanel).mock.lastCall?.[0].setup;
  for (const setup of [toFacts, toPanel]) {
    expect(setup?.kind).toBe("loading");
    expect(setup?.path("1j-2")).toBeUndefined();
  }
  const text = document.body.textContent ?? "";
  expect(text).toContain("For Unit not known, 0600 to 1800");
  expect(text).toContain("0540 Lehto, Unit not known, 0600 to 1800 by HQ-1");
});

test("the unit list comes from the corridors' own reader, once per render of the board", async () => {
  await drawn(DRONE);
  expect(useUnits).toHaveBeenCalledTimes(1);
  expect(useUnits).toHaveBeenCalledWith();
});

test("a missing feed is named as wanted even when the other is lower case", () => {
  const html = board({ missions: ["fires"] });
  expect(html).toContain("Feed UAV is not listed");
  expect(board({ missions: ["uav"] })).toContain("Feed FIRES is not listed");
});

test("the old list of feed lines is gone", () => {
  const html = board({ contents: { UAV: loaded(12), FIRES: loaded(1) } });
  expect(html).not.toMatch(/(UAV|FIRES): \d+ items?/);
  expect(html).not.toContain(">Feeds<");
});

test("the clock ticks every 30 seconds", () => {
  board();
  expect(useNow).toHaveBeenCalledWith(30_000);
});

test("the reading is made of the store's own arrays, the drone feed's first", () => {
  const uav = items(3, "uav");
  const fires = items(2, "fires");
  board({ contents: { UAV: loadedWith(uav), FIRES: loadedWith(fires) } });
  const [first, second] = vi.mocked(useRead).mock.lastCall ?? [];
  expect(first).toBe(uav);
  expect(second).toBe(fires);
});

test("the reading is made of the feeds under the names the list gives them", () => {
  const uav = items(3, "uav");
  const fires = items(2, "fires");
  board({
    missions: ["fires", "uav"],
    contents: { uav: loadedWith(uav), fires: loadedWith(fires) },
  });
  expect(vi.mocked(useRead).mock.lastCall?.[0]).toBe(uav);
  expect(vi.mocked(useRead).mock.lastCall?.[1]).toBe(fires);
});

test("an exact name wins over a lower-case twin in the reading", () => {
  const exact = items(2, "exact");
  board({
    missions: ["uav", "UAV", "FIRES"],
    contents: { uav: loadedWith(items(7, "twin")), UAV: loadedWith(exact), FIRES: loaded(1) },
  });
  expect(vi.mocked(useRead).mock.lastCall?.[0]).toBe(exact);
});

test("a feed with no items gives one empty array, in every render and every state", () => {
  board({ contents: { UAV: { kind: "no-access" }, FIRES: { kind: "failed" } } });
  board({ contents: { UAV: { kind: "no-access" }, FIRES: { kind: "failed" } } });
  board({ contents: { UAV: { kind: "loading" } } });
  board({ contents: { FIRES: { kind: "failed" } } });
  const arrays = vi.mocked(useRead).mock.calls.flat();
  expect(arrays).toHaveLength(8);
  for (const array of arrays) expect(array).toBe(arrays[0]);
  expect(arrays[0]).toEqual([]);
});

test("the hooks run in every state, with the empty array until the link is ready", () => {
  const states = [
    board({ missions: null }),
    board({ missions: null, listFailed: true }),
    // One feed is listed and read, the other is not listed: the link is not ready, so nothing is read from either.
    board({ missions: ["UAV"], contents: { UAV: loaded(3) } }),
    board({ missions: ["OTHER"] }),
  ];
  expect(states).toHaveLength(4);
  expect(useRead).toHaveBeenCalledTimes(4);
  expect(useNow).toHaveBeenCalledTimes(4);
  const arrays = vi.mocked(useRead).mock.calls.flat();
  for (const array of arrays) expect(array).toBe(arrays[0]);
  expect(arrays[0]).toEqual([]);
  // A ready link with feeds that gave nothing hands out the same array.
  board({ contents: { UAV: { kind: "no-access" }, FIRES: { kind: "failed" } } });
  expect(vi.mocked(useRead).mock.lastCall?.[0]).toBe(arrays[0]);
});

test("a reading that is not done yet shows the loader and no board", () => {
  const html = board({ contents: { UAV: loaded(3), FIRES: loaded(1) }, read: "none" });
  expect(html).toContain("Reading the feeds");
  expect(html).toContain("mantine-Loader-root");
  expect(html).not.toContain("<section");
});

test("a feed still being read holds the loader, whatever the last reading was", () => {
  const feeds: Record<string, MissionContents>[] = [
    { UAV: loaded(3), FIRES: { kind: "loading" } },
    { UAV: loaded(3) },
    { FIRES: loaded(3) },
    { UAV: { kind: "no-access" } },
  ];
  for (const contents of feeds) {
    const html = board({ contents });
    expect(html).toContain("Reading the feeds");
    expect(html).toContain("mantine-Loader-root");
    expect(html).not.toContain("<section");
  }
});

test("a loaded feed whose reading is not made yet shows the loader, not empty lists", () => {
  const html = board({
    contents: { UAV: loaded(3), FIRES: loaded(1) },
    read: NOTHING_READ,
    made: "nothing",
  });
  expect(html).toContain("Reading the feeds");
  expect(html).toContain("mantine-Loader-root");
  expect(html).not.toContain("<section");
  expect(html).not.toContain("No requests now");
  expect(html).not.toContain("No active missions");
});

test("one loaded feed with no reading made of it holds the loader, whichever feed it is", () => {
  for (const contents of [
    { UAV: loaded(3), FIRES: { kind: "failed" } },
    { UAV: { kind: "no-access" }, FIRES: loaded(1) },
  ] as const) {
    const html = board({ contents, made: "nothing" });
    expect(html).toContain("mantine-Loader-root");
    expect(html).not.toContain("<section");
  }
});

test("feeds that gave nothing are no reason to wait for a reading of them", () => {
  const html = board({
    contents: { UAV: { kind: "failed" }, FIRES: { kind: "no-access" } },
    made: "nothing",
  });
  expect(html).not.toContain("mantine-Loader-root");
  expect(html).toContain("could not read");
});

test("a later change of a loaded feed keeps the last reading on screen, with no loader", () => {
  const html = board({ contents: { UAV: loaded(3), FIRES: loaded(1) }, made: "older" });
  expect(html.match(/<section/g)).toHaveLength(4);
  expect(html).not.toContain("mantine-Loader-root");
  expect(html).not.toContain("Reading the feeds");
});

/** The element a notice's words stand in: a `StaleNotice` puts its icon beside them in the same element. */
const noticeOf = (html: string, words: string): Element | undefined => {
  const page = document.createElement("div");
  page.innerHTML = html;
  return (
    [...page.querySelectorAll("p")].find((p) => p.textContent === words)?.parentElement ?? undefined
  );
};

const NOTICE_ICON = "svg.tabler-icon-cloud-off";

test("both feeds read draw the board and no notice", () => {
  const html = board({ contents: { UAV: loaded(12), FIRES: loaded(1) } });
  expect(html.match(/<section/g)).toHaveLength(4);
  expect(html).not.toContain("mantine-Loader-root");
  expect(html).not.toContain("TAK did not answer");
  expect(html).not.toContain("locked with a password");
  expect(html).not.toContain("could not read");
});

test("a feed behind a password has its notice, and the board shows only what the other feed gives", () => {
  const html = board({ contents: { UAV: { kind: "no-access" }, FIRES: loaded(1) } });
  const words = "UAV: locked with a password. Subscribe to it on the Map page.";
  expect(html).toContain(`>${words}<`);
  expect(noticeOf(html, words)?.querySelector(NOTICE_ICON)).toBeTruthy();
  expect(html).not.toContain("FIRES: ");
  expect(html).toContain('<section aria-label="Requests">');
  expect(html).not.toContain('<section aria-label="Missions">');
  expect(html.match(/<section/g)).toHaveLength(1);
  expect(html).not.toContain("mantine-Loader-root");
  expect(html.indexOf("UAV: locked")).toBeLessThan(html.indexOf("<section"));
});

test("a feed that failed has its notice, and the board shows only what the other feed gives", () => {
  const html = board({ contents: { UAV: loaded(1), FIRES: { kind: "failed" } } });
  const words = "FIRES: could not read. BattleOps tries again.";
  expect(html).toContain(`>${words}<`);
  expect(noticeOf(html, words)?.querySelector(NOTICE_ICON)).toBeTruthy();
  expect(html).not.toContain("UAV: ");
  expect(html).not.toContain('<section aria-label="Requests">');
  for (const title of ["Missions", "Corridors", "Quotas"]) {
    expect(html).toContain(`<section aria-label="${title}">`);
  }
  expect(html.match(/<section/g)).toHaveLength(3);
  expect(html).not.toContain("mantine-Loader-root");
  expect(html.indexOf("FIRES: could")).toBeLessThan(html.indexOf("<section"));
});

test("a drone feed that failed leaves the requests and none of the drone panels", () => {
  const html = board({ contents: { UAV: { kind: "failed" }, FIRES: loaded(1) } });
  expect(html).toContain(">UAV: could not read. BattleOps tries again.<");
  expect(html).toContain('<section aria-label="Requests">');
  expect(html).not.toContain('<section aria-label="Missions">');
  expect(html.match(/<section/g)).toHaveLength(1);
});

test("a fires feed behind a password leaves no requests panel", () => {
  const html = board({ contents: { UAV: loaded(1), FIRES: { kind: "no-access" } } });
  expect(html).toContain(">FIRES: locked with a password. Subscribe to it on the Map page.<");
  expect(html).not.toContain('<section aria-label="Requests">');
  expect(html).toContain('<section aria-label="Missions">');
});

test("two feeds that gave nothing have a notice each, in feed order, and no panel", () => {
  const html = board({ contents: { UAV: { kind: "failed" }, FIRES: { kind: "no-access" } } });
  expect(html).toContain(">UAV: could not read. BattleOps tries again.<");
  expect(html).toContain(">FIRES: locked with a password. Subscribe to it on the Map page.<");
  expect(html.indexOf("UAV: could")).toBeLessThan(html.indexOf("FIRES: locked"));
  expect(html).not.toContain("<section");
  // No panel and no empty box: the notices are all there is.
  expect(html).not.toContain("mantine-SimpleGrid");
  expect(html).not.toContain("mantine-Paper");
  expect(html).not.toContain("No requests now");
  expect(html).not.toContain("mantine-Loader-root");
});

test("a list that failed after one arrived keeps the board under a notice", () => {
  const html = board({ listFailed: true, contents: { UAV: loaded(12), FIRES: loaded(1) } });
  expect(html).toContain("TAK did not answer the last check. This is what was read before.");
  expect(html.match(/<section/g)).toHaveLength(4);
  expect(html).not.toContain("Cannot read the feeds");
  expect(html).not.toContain("Retry");
  expect(html.indexOf("TAK did not answer")).toBeLessThan(html.indexOf("<section"));
});

test("the stale notice comes before a feed's notice, and both before the board", () => {
  const html = board({
    listFailed: true,
    contents: { UAV: { kind: "failed" }, FIRES: loaded(1) },
  });
  expect(html.indexOf("TAK did not answer")).toBeLessThan(html.indexOf("UAV: could not read"));
  expect(html.indexOf("UAV: could not read")).toBeLessThan(html.indexOf("<section"));
});

const rowsOf = (html: string, title: string): HTMLElement[] => {
  const page = document.createElement("div");
  page.innerHTML = html;
  const panel = page.querySelector(`section[aria-label="${title}"]`);
  return [...(panel?.querySelectorAll<HTMLElement>("li") ?? [])];
};

test("the board lets a mission row and a corridor row open: each one is a button, and a request row is not", async () => {
  const html = board({
    contents: { UAV: loadedWith(DRONE), FIRES: loadedWith(FIRES) },
    read: await readFeeds(DRONE, FIRES),
  });
  const page = document.createElement("div");
  page.innerHTML = html;
  const missions = rowsOf(html, "Missions");
  expect(missions).toHaveLength(1);
  const missionButtons = [...(missions[0]?.querySelectorAll("button") ?? [])];
  expect(missionButtons).toHaveLength(1);
  expect(missionButtons[0]?.getAttribute("aria-haspopup")).toBe("dialog");
  expect(missionButtons[0]?.textContent).toContain("Strike 7");
  expect(missionButtons[0]?.textContent).toContain("Flying since 1350");
  const corridors = rowsOf(html, "Corridors");
  expect(corridors).toHaveLength(1);
  const corridorButtons = [...(corridors[0]?.querySelectorAll("button") ?? [])];
  expect(corridorButtons).toHaveLength(1);
  expect(corridorButtons[0]?.getAttribute("aria-haspopup")).toBe("dialog");
  expect(corridorButtons[0]?.textContent).toContain("Lehto");
  // The request row is no button.
  const requests = rowsOf(html, "Requests");
  expect(requests).toHaveLength(1);
  expect(requests[0]?.querySelectorAll("button")).toHaveLength(0);
  expect(page.querySelectorAll("button")).toHaveLength(2);
  expect(page.querySelectorAll("li")).toHaveLength(3);
});

test("the history is asked for nothing until a row is asked to open the panel", async () => {
  board({
    contents: { UAV: loadedWith(DRONE), FIRES: loadedWith(FIRES) },
    read: await readFeeds(DRONE, FIRES),
  });
  expect(vi.mocked(useHistory)).toHaveBeenLastCalledWith(undefined, undefined);
});

test("the history hook runs in every state, and reads nothing while no panel is open", async () => {
  board({ missions: null });
  board({ missions: null, listFailed: true });
  board({ missions: ["UAV"], contents: { UAV: loaded(3) } });
  board({ missions: ["OTHER"] });
  board({ contents: { UAV: loaded(3), FIRES: loaded(1) }, read: "none" });
  board({ contents: { UAV: { kind: "no-access" }, FIRES: { kind: "failed" } } });
  board({
    contents: { UAV: loadedWith(DRONE), FIRES: loadedWith(FIRES) },
    read: await readFeeds(DRONE, FIRES),
  });
  expect(useHistory).toHaveBeenCalledTimes(7);
  expect(useRead).toHaveBeenCalledTimes(7);
  for (const args of vi.mocked(useHistory).mock.calls) expect(args).toEqual([undefined, undefined]);
});
