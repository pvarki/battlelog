// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { clockProblem } from "../../server-clock.ts";
import { publish } from "../../tak/commands.ts";
import { useTakSession } from "../../tak/connect.ts";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { useTakStatus } from "../../tak/session.ts";
import { readOdmain } from "../drone-desk/wire/odmain.ts";
import { readUavops } from "../drone-desk/wire/uavops.ts";
import { team } from "./fixtures.ts";
import { useRecords } from "./live.ts";
import { NO_UNIT_HINT, NOT_DECLINABLE, TakRequestActions } from "./TakRequestActions.tsx";
import { renderView } from "./testing.tsx";
import type { TakRequestFacts } from "./uavops.ts";

vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("../../server-clock.ts", () => ({ clockProblem: vi.fn() }));
vi.mock("../../tak/commands.ts", () => ({ publish: vi.fn() }));
vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));
vi.mock("../../tak/session.ts", () => ({ useTakStatus: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({
  BL_TAG: "-BL",
  useCallsign: () => "HQ-1",
  takSender: (c: string) => ({ uid: `BattleLog-${c}`, callsign: `${c}-BL` }),
}));
vi.mock("../../tak/missions/store.ts", () => ({
  useMissions: () => ({ missions: [{ name: "UAV" }, { name: "fires" }] }),
  refreshFeedItem: vi.fn(async () => {}),
}));
vi.mock("../../tak/missions/writes.ts", () => ({ addItem: vi.fn(async () => {}) }));
vi.mock("./live.ts", () => ({ useRecords: vi.fn() }));

const REQUEST: TakRequestFacts = {
  id: "r7f3c2",
  markPoint: { lat: 60.1699, lon: 24.9384 },
  markName: "Bunker",
  point: { lat: 60.17, lon: 24.94 },
  requester: "KILO-4",
  declinable: true,
  answers: [],
};
const withUnit = (t: ReturnType<typeof team>, id: string, path: string) => ({
  ...t,
  data: { ...(t.data as object), yksikko: { id, path } },
});
const alfa = withUnit(team("Alfa", "vapaa", []), "k-j1-r2", "1K/1J/2R");
const bravo = team("Bravo", "vapaa", []);

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useTakStatus).mockReturnValue({
    connection: "live",
    everConnected: true,
    backfillDaysLeft: 0,
    historyFailed: false,
  });
  vi.mocked(clockProblem).mockReturnValue(undefined);
  vi.mocked(publish).mockResolvedValue(true);
  vi.mocked(useRecords).mockReturnValue([bravo, alfa]);
});
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.clearAllMocks();
});

const open = async (request = REQUEST) => {
  const view = await renderView(<TakRequestActions request={request} />);
  cleanups.push(view.unmount);
  return view;
};
const sent = (): CotEvent[] => vi.mocked(publish).mock.calls.map(([e]) => e);

test("with the OpenDefence plugins support off nothing shows, nothing connects and nothing is written", async () => {
  for (const off of [false, null, undefined]) {
    vi.mocked(useOpendefencePlugins).mockReturnValue(off);
    const view = await open();
    expect(view.node.querySelector("button, h3, input")).toBeNull();
    view.unmount();
    cleanups.pop();
  }
  expect(useTakSession).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

test("Kohdista tiimille writes the assignment to the team's unit on UAV, then Received on FIRES", async () => {
  const view = await open();
  await view.choose(view.input("Tiimi"), "Alfa · 1K/1J/2R");
  await view.click(view.button("Kohdista tiimille"));
  await vi.waitFor(() => expect(sent()).toHaveLength(2));
  const [assignment, answer] = sent();
  expect(await readUavops(assignment!)).toMatchObject({
    k: "asg",
    uid: "uavops.asg.f97790eb2b7969d9effbd66bcb85c109",
    requestId: "r7f3c2",
    to: "k-j1-r2",
    by: "HQ-1-BL",
  });
  expect(readOdmain(answer!)).toMatchObject({ k: "ans", state: "rcv", line: "Osoitettu 1K/1J/2R" });
  const { addItem } = await import("../../tak/missions/writes.ts");
  // The feeds by the name TAK lists them under, as the phones find them.
  expect(vi.mocked(addItem).mock.calls).toEqual([
    ["UAV", assignment!.uid, "BattleLog-HQ-1"],
    ["fires", answer!.uid, "BattleLog-HQ-1"],
  ]);
});

test("a team without a unit can't be picked and says what it lacks", async () => {
  const view = await open();
  await act(async () => view.input("Tiimi").click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === `Bravo – ${NO_UNIT_HINT}`,
  );
  expect(
    option?.getAttribute("data-combobox-disabled") ?? option?.getAttribute("aria-disabled"),
  ).toBeTruthy();
  expect(view.button("Kohdista tiimille")?.disabled).toBe(true);
});

test("Hylkää asks why, then writes Rejected with the reason", async () => {
  const view = await open();
  await view.click(view.button("Hylkää"));
  expect(view.text()).toContain("Miksi hylätään?");
  await view.click(view.button("Varattu"));
  await vi.waitFor(() => expect(sent()).toHaveLength(1));
  const [answer] = sent();
  expect(readOdmain(answer!)).toMatchObject({
    state: "rej",
    line: "Hylätty: varattu",
    label: "Drones",
  });
});

test("Hylkää is not offered where the plugin would not tell the asker, and the panel says why", async () => {
  const why = ["mission", "teams", "unit", "unit-declined"] as const;
  expect(new Set(why.map((w) => NOT_DECLINABLE[w])).size).toBe(why.length);
  for (const notDeclinable of why) {
    const view = await open({ ...REQUEST, declinable: false, notDeclinable });
    expect(view.button("Hylkää")).toBeUndefined();
    expect(view.text()).toContain(NOT_DECLINABLE[notDeclinable]);
    for (const other of why.filter((w) => w !== notDeclinable))
      expect(view.text()).not.toContain(NOT_DECLINABLE[other]);
    view.unmount();
    cleanups.pop();
  }
});

test("without a live TAK connection the actions say so and write nothing", async () => {
  vi.mocked(useTakStatus).mockReturnValue({
    connection: "down",
    everConnected: true,
    backfillDaysLeft: 0,
    historyFailed: false,
  });
  const view = await open();
  expect(view.text()).toContain("TAK ei ole yhteydessä.");
  expect(view.button("Hylkää")?.disabled).toBe(true);
  expect(view.button("Kohdista tiimille")?.disabled).toBe(true);
  expect(publish).not.toHaveBeenCalled();
});

test("without the mark on FIRES the request can't be assigned", async () => {
  const view = await open({ ...REQUEST, markPoint: undefined });
  expect(view.text()).toContain("Kohteen merkki ei ole FIRES-syötteessä");
  expect(view.button("Kohdista tiimille")?.disabled).toBe(true);
});
