// @vitest-environment happy-dom
// The Pair view with the OpenDefence plugins support on: the team's UAVOps work under its BattleLog task.
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { type LiveEventsOptions, useLiveEvents } from "../../events/live-events.ts";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { publish } from "../../tak/commands.ts";
import type { TakItem } from "../../tak/cot.ts";
import { useCallsign } from "../../tak/identity.ts";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { useTakStatus } from "../../tak/session.ts";
import type { Read } from "../drone-desk/board/read.ts";
import type { DeskSetup } from "../drone-desk/board/setup.ts";
import { readOdmain } from "../drone-desk/wire/odmain.ts";
import { readUavops, type UavopsMission } from "../drone-desk/wire/uavops.ts";
import { row, task, team } from "../drone-shared/fixtures.ts";
import { renderView } from "../drone-shared/testing.tsx";
import { newMissionEvent } from "../drone-shared/uavops-mission.ts";
import { useUavopsReading } from "../drone-shared/useUavops.ts";
import { useUavopsArchive } from "../drone-shared/useUavopsArchive.ts";
import DroneMissionView from "./View.tsx";

vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({}) }),
}));
vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("../../server-clock.ts", () => ({ clockProblem: () => undefined }));
vi.mock("../../tak/commands.ts", () => ({ publish: vi.fn() }));
vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));
vi.mock("../../tak/session.ts", () => ({ useTakStatus: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({
  BL_TAG: "-BL",
  useCallsign: vi.fn(),
  takSender: (c: string) => ({ uid: `BattleLog-${c}`, callsign: `${c}-BL` }),
}));
vi.mock("../../tak/missions/store.ts", () => ({
  useMissions: () => ({ missions: [{ name: "UAV" }, { name: "fires" }] }),
  refreshFeedItem: vi.fn(async () => {}),
}));
vi.mock("../../tak/missions/writes.ts", () => ({ addItem: vi.fn(async () => {}) }));
vi.mock("../drone-shared/run.ts", () => ({ runAction: vi.fn(), applyResourceChanges: vi.fn() }));
vi.mock("../drone-shared/useUavops.ts", () => ({ useUavopsReading: vi.fn() }));
// The archive has its own tests (`uavops-archive.test.ts`, `useUavopsArchive.test.tsx`): here only that it is fed.
vi.mock("../drone-shared/useUavopsArchive.ts", () => ({ useUavopsArchive: vi.fn() }));

const NOW = Date.now();
const NOW_S = Math.floor(NOW / 1000);
const UNIT = { id: "k-j1-r1", path: "2R/1J" };
const withUnit = (t: EventResponse, unit?: typeof UNIT) => ({
  ...t,
  data: { ...(t.data as object), ...(unit ? { yksikko: unit } : {}) },
});
const bravo = withUnit(team("Bravo", "tehtävällä", ["B-1", "B-2"]), UNIT);
const alfa = withUnit(team("Alfa", "vapaa", ["A-1"]));
const mavic = row({ type: "form-drone", header: "Mavic 3T", data: { malli: "Mavic 3T" } });

const SETUP: DeskSetup = {
  kind: "ready",
  path: (id) => (id === UNIT.id ? UNIT.path : undefined),
  isAtOrUnder: (a, b) => a === b,
  quotas: false,
};
const REQUEST = {
  k: "req" as const,
  uid: "odmain-req-a",
  id: "a",
  topic: "fires",
  target: "mark-a",
  area: false,
  provider: "fi.opendefence.atak.uavops",
  askedAt: NOW_S - 600,
  point: { lat: 60.17, lon: 24.94 },
  author: { callsign: "KILO-4" },
};
const MARK = {
  k: "obs" as const,
  uid: "mark-a",
  name: "Bunker",
  point: { lat: 60.1699, lon: 24.9384 },
};

/** A mission of the unit on the drone feed, as TAK holds it, moved to `st`. */
const missionEvent = (kind: "strike" | "recon", st: string): CotEvent => {
  const event = newMissionEvent({
    request: {
      id: "a",
      kind,
      priority: "normal",
      requester: "KILO-4",
      target: "mark-a",
      markPoint: MARK.point,
    },
    unit: UNIT,
    uid: `uavops.${"d".repeat(32)}`,
    number: 4,
    start: NOW_S - 600,
    end: NOW_S + 3000,
    from: { lat: 60.165, lon: 24.93 },
    sender: { uid: "ANDROID-1", callsign: "KOIRA11" },
    now: NOW - 60_000,
  });
  return { ...event, detail: event.detail.replace('st="acc"', `st="${st}"`) };
};

const reading = async (opts: { request?: boolean; mission?: CotEvent }) => {
  const missions: UavopsMission[] = [];
  if (opts.mission) {
    const item = await readUavops(opts.mission);
    if (item?.k !== "mis") throw new Error("not a mission");
    missions.push(item);
  }
  const read: Read = {
    requests: opts.request ? [{ item: REQUEST, time: NOW, type: "b-m-p-s-m" }] : [],
    answers: [],
    marks: [{ item: MARK, time: NOW, type: "a-h-G" }],
    missions: missions.map((item) => ({ item, time: NOW, type: "b-m-r" })),
    corridors: [],
    quotas: [],
    assignments: [],
    declines: [],
    picks: new Map(),
  };
  const uav = opts.mission ? [{ uid: opts.mission.uid, event: opts.mission } as TakItem] : [];
  vi.mocked(useUavopsReading).mockReturnValue({
    shown: { read, uav, fires: [] },
    setup: SETUP,
    now: NOW,
  });
};

let rows: EventResponse[] = [];
const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.mocked(useCallsign).mockReturnValue("b-2");
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useTakStatus).mockReturnValue({
    connection: "live",
    everConnected: true,
    backfillDaysLeft: 0,
    historyFailed: false,
  });
  vi.mocked(publish).mockResolvedValue(true);
  vi.mocked(useLiveEvents).mockImplementation(({ match }: LiveEventsOptions = {}) => ({
    events: rows.filter((r) => match?.(r) ?? true),
    failed: false,
    arrived: new Set(),
  }));
});
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.clearAllMocks();
});

const open = async (tasks: EventResponse[] = []) => {
  rows = [mavic, bravo, alfa, ...tasks];
  const view = await renderView(
    <DroneMissionView
      instanceId="m"
      config={{ show: "both" }}
      editMode={false}
      onConfigure={() => {}}
      updateConfig={() => {}}
    />,
  );
  cleanups.push(view.unmount);
  return view;
};
const sent = (): CotEvent[] => vi.mocked(publish).mock.calls.map(([e]) => e);
/** The writes after a click: they go out once the hashes are made, after the click's own turn. */
const written = async (count: number): Promise<CotEvent[]> => {
  await act(() => vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(count)));
  return sent();
};
const attrs = (event: CotEvent) => {
  const doc = new DOMParser().parseFromString(`<d>${event.detail}</d>`, "application/xml");
  const el = [...doc.documentElement.children].find((e) => e.tagName === "__uavops")!;
  return Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]));
};

test("a team without an ORBAT unit sees no UAVOps section, and nothing is read or written", async () => {
  vi.mocked(useCallsign).mockReturnValue("A-1");
  await reading({ request: true });
  const view = await open();
  expect(view.text()).not.toContain("UAVOps");
  expect(view.text()).not.toContain("ORBAT");
  expect(view.button("Ota tehtävä")).toBeUndefined();
  expect(useUavopsReading).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

test("the team's view keeps BattleLog's record of ended missions from the feeds it reads", async () => {
  await reading({ request: true });
  await open();
  expect(useUavopsArchive).toHaveBeenCalledWith(vi.mocked(useUavopsReading).mock.results[0]?.value);
});

test("the BattleLog task keeps its flow beside the UAVOps work", async () => {
  await reading({ request: true });
  const ref = { eventId: bravo.eventId, label: "Bravo" };
  const view = await open([task({ tila: "Valmis lähtöön", tiimi: ref }, { header: "Oma" })]);
  expect(view.text()).toContain("Oma");
  expect(view.button("Lähtö")).toBeTruthy();
  expect(view.text()).toContain("UAVOps (TAK)");
  expect(view.text()).toContain("Bunker");
});

test("Ota tehtävä writes an Accepted mission for the team's unit, then the asker's Accepted", async () => {
  await reading({ request: true });
  const view = await open();
  expect(view.text()).toContain("Ei tehtävää");
  await view.click(view.button("Ota tehtävä"));
  const [mission, answer] = await written(2);
  expect(await readUavops(mission!)).toMatchObject({
    k: "mis",
    state: "acc",
    team: UNIT.id,
    requestId: "a",
    target: "mark-a",
    number: 1,
    changedBy: "b-2-BL",
  });
  const { start, end } = (await readUavops(mission!)) as UavopsMission;
  expect(end - start).toBeGreaterThanOrEqual(3600);
  expect(end - start).toBeLessThan(3600 + 300);
  expect(readOdmain(answer!)).toMatchObject({ k: "ans", id: "a", state: "acc" });
});

test("only the steps the plugin lets a team take are offered", async () => {
  const offered = async (kind: "strike" | "recon", st: string) => {
    await reading({ mission: missionEvent(kind, st) });
    const view = await open();
    const labels = [...view.node.querySelectorAll("button")]
      .map((b) => b.textContent)
      .filter((t) => t !== "Ota tehtävä");
    view.unmount();
    cleanups.pop();
    return labels;
  };
  expect(await offered("strike", "plan")).toEqual(["Hyväksy", "Keskeytä"]);
  expect(await offered("strike", "acc")).toEqual(["Nousi ilmaan", "Keskeytä"]);
  expect(await offered("strike", "exe")).toEqual([
    "Käytetty",
    "Laskeutunut",
    "Menetetty",
    "Keskeytä",
  ]);
  expect(await offered("recon", "exe")).toEqual(["Laskeutunut", "Menetetty", "Keskeytä"]);
  expect(await offered("strike", "lnd")).toEqual(["Takaisin lentoon", "Raportoi"]);
  expect(await offered("strike", "done")).toEqual([]);
});

test("a step rewrites the held mission, and the report carries the tile and comment", async () => {
  const held = missionEvent("strike", "exe");
  await reading({ mission: held });
  let view = await open();
  await view.click(view.button("Laskeutunut"));
  const landed = (await written(1))[0]!;
  expect(attrs(landed)).toEqual({
    ...attrs(held),
    st: "lnd",
    mod: expect.any(String),
    by: "b-2-BL",
  });
  expect(Number(attrs(landed).mod)).toBeGreaterThan(Number(attrs(held).mod));
  view.unmount();
  cleanups.pop();
  vi.mocked(publish).mockClear();

  await reading({ mission: landed });
  view = await open();
  await view.click(view.button("Raportoi"));
  expect(view.button("Lähetä")?.disabled).toBe(true);
  await view.click(view.button("Osuma"));
  await view.type(view.input("Kommentti"), "Bunkkeri osui");
  await view.click(view.button("Lähetä"));
  expect(attrs((await written(1))[0]!)).toMatchObject({
    st: "done",
    res: "hit",
    src: "rep",
    cmt: "Bunkkeri osui",
  });
});

test("Keskeytä asks why, and Menetetty asks once", async () => {
  await reading({ mission: missionEvent("strike", "exe") });
  const view = await open();
  await view.click(view.button("Menetetty"));
  expect(view.text()).toContain("Menetetty?");
  expect(publish).not.toHaveBeenCalled();
  await view.click(view.button("Peruuta"));
  await view.click(view.button("Keskeytä"));
  await view.click(view.button("Sää"));
  expect(attrs((await written(1))[0]!)).toMatchObject({ st: "abort", reason: "wx" });
});

test("with TAK down nothing can be written", async () => {
  vi.mocked(useTakStatus).mockReturnValue({
    connection: "connecting",
    everConnected: false,
    backfillDaysLeft: 0,
    historyFailed: false,
  });
  await reading({ request: true });
  const asked = await open();
  expect(asked.text()).toContain("TAK ei ole yhteydessä.");
  expect(asked.button("Ota tehtävä")?.disabled).toBe(true);
  await asked.click(asked.button("Ota tehtävä"));
  asked.unmount();
  cleanups.pop();
  await reading({ mission: missionEvent("strike", "acc") });
  const view = await open();
  expect(view.button("Nousi ilmaan")?.disabled).toBe(true);
  await view.click(view.button("Nousi ilmaan"));
  expect(publish).not.toHaveBeenCalled();
});
