// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { Mission } from "../../tak/missions/missions.ts";
import { type MissionsState, useMissions } from "../../tak/missions/store.ts";
import { renderView } from "./testing.tsx";
import { useUavops } from "./useUavops.ts";
import { useUavopsArchive } from "./useUavopsArchive.ts";

vi.mock("../../tak/missions/store.ts", () => ({ useMissions: vi.fn(), useMissionsSync: vi.fn() }));
vi.mock("../../tak/corridors/units.ts", () => ({ useUnits: () => ({ units: undefined }) }));
vi.mock("./useUavopsArchive.ts", () => ({ useUavopsArchive: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({ useCallsign: () => "TOC 1", takSender: () => ({}) }));

const state = (over: Partial<MissionsState>): MissionsState => ({
  missions: null,
  listFailed: false,
  contents: new Map(),
  invitations: [],
  ...over,
});
const listed = (...names: string[]) => names.map((name) => ({ name }) as Mission);

let seen: unknown = "not rendered";
const Probe = () => {
  seen = useUavops();
  return null;
};
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const read = async (missions: MissionsState) => {
  vi.mocked(useMissions).mockReturnValue(missions);
  const view = await renderView(<Probe />);
  cleanups.push(view.unmount);
  // The reading of the feeds is asynchronous.
  await act(async () => {});
  return seen;
};

test("undefined while the feed list or a feed is still being read", async () => {
  expect(await read(state({}))).toBeUndefined();
  expect(await read(state({ missions: listed("UAV", "FIRES") }))).toBeUndefined();
});

test("nothing when TAK cannot be reached or the feeds are not there", async () => {
  expect(await read(state({ listFailed: true }))).toEqual([]);
  expect(await read(state({ missions: listed("UAV") }))).toEqual([]);
});

test("the open items once both feeds are read", async () => {
  const contents = new Map([
    ["UAV", { kind: "loaded" as const, version: "1", items: [] }],
    ["FIRES", { kind: "no-access" as const }],
  ]);
  expect(await read(state({ missions: listed("UAV", "FIRES"), contents }))).toEqual([]);
});

test("the archive is given the reading: nothing until the feeds are read, then what they hold", async () => {
  vi.mocked(useUavopsArchive).mockClear();
  await read(state({ listFailed: true }));
  expect(vi.mocked(useUavopsArchive).mock.calls.every(([r]) => r === null)).toBe(true);
  const contents = new Map([
    ["UAV", { kind: "loaded" as const, version: "1", items: [] }],
    ["FIRES", { kind: "no-access" as const }],
  ]);
  await read(state({ missions: listed("UAV", "FIRES"), contents }));
  expect(vi.mocked(useUavopsArchive).mock.calls.at(-1)?.[0]).toMatchObject({
    shown: { read: { missions: [] } },
  });
});
