// @vitest-environment happy-dom
// Kohdistus with the real UAVOps actions: what one selected request's actions hold never carries to the next.
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { publish } from "../../tak/commands.ts";
import { team } from "../drone-shared/fixtures.ts";
import { useRecords } from "../drone-shared/live.ts";
import type { TakTask } from "../drone-shared/uavops.ts";
import { useUavops } from "../drone-shared/useUavops.ts";
import DroneAssignView from "./View.tsx";

const search = vi.hoisted(() => ({
  event: undefined as string | undefined,
  tak: undefined as string | undefined,
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => search }),
}));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("../../server-clock.ts", () => ({ clockProblem: () => undefined }));
vi.mock("../../tak/commands.ts", () => ({ publish: vi.fn() }));
vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));
vi.mock("../../tak/session.ts", () => ({ useTakStatus: () => ({ connection: "live" }) }));
vi.mock("../../tak/identity.ts", () => ({
  BL_TAG: "-BL",
  useCallsign: () => "HQ-1",
  takSender: (c: string) => ({ uid: `BattleLog-${c}`, callsign: `${c}-BL` }),
}));
vi.mock("../../tak/missions/store.ts", () => ({
  useMissions: () => ({ missions: [{ name: "UAV" }, { name: "FIRES" }] }),
  refreshFeedItem: async () => {},
}));
vi.mock("../../tak/missions/writes.ts", () => ({ addItem: async () => {} }));
vi.mock("../drone-shared/live.ts", () => ({ useRecords: vi.fn(), useLiveEvent: vi.fn() }));
vi.mock("../drone-shared/useUavops.ts", () => ({
  NO_TAK_TASKS: [],
  useUavops: vi.fn(),
  useUavopsReading: vi.fn(),
}));

const request = (id: string): TakTask => ({
  uid: `odmain-req-${id}`,
  source: "request",
  title: `Kohde ${id}`,
  kind: "Vaikuttaminen",
  priority: "Normaali",
  urgent: false,
  state: "Pyyntö",
  at: 0,
  request: {
    id,
    markPoint: { lat: 60.1, lon: 24.9 },
    markName: `Kohde ${id}`,
    point: { lat: 60.1, lon: 24.9 },
    declinable: true,
    answers: [],
  },
});
const alfa = {
  ...team("Alfa", "vapaa", []),
  data: { nimi: "Alfa", tila: "vapaa", jasenet: [], yksikko: { id: "k-j1", path: "1K/1J" } },
};

let root: ReturnType<typeof createRoot>;
let node: HTMLElement;
const render = async (tak: string) => {
  search.tak = tak;
  await act(async () =>
    root.render(
      <MantineProvider env="test">
        <DroneAssignView />
      </MantineProvider>,
    ),
  );
};
const button = (label: string) =>
  [...node.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label);
const teamInput = () => node.querySelector<HTMLInputElement>("input.mantine-Select-input")!;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavops).mockReturnValue([request("a"), request("b")]);
  vi.mocked(useRecords).mockReturnValue([alfa]);
  node = document.body.appendChild(document.createElement("div"));
  root = createRoot(node);
});
afterEach(() => {
  act(() => root.unmount());
  node.remove();
  vi.clearAllMocks();
});

test("a reason asked on one request is not the next one's: no click declines B", async () => {
  await render("odmain-req-a");
  await act(async () => button("Hylkää")!.click());
  expect(node.textContent).toContain("Miksi hylätään?");
  await render("odmain-req-b");
  expect(node.textContent).toContain("Kohde b");
  expect(node.textContent).not.toContain("Miksi hylätään?");
  expect(button("Varattu")).toBeUndefined();
  expect(publish).not.toHaveBeenCalled();
});

test("a team picked and a failure said on one request are gone on the next", async () => {
  vi.mocked(publish).mockResolvedValue(false);
  await render("odmain-req-a");
  await act(async () => teamInput().click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === "Alfa · 1K/1J",
  );
  await act(async () => option!.click());
  expect(teamInput().value).toBe("Alfa · 1K/1J");
  await act(async () => button("Kohdista tiimille")!.click());
  await vi.waitFor(() => expect(node.textContent).toContain("TAK ei vahvistanut"));

  await render("odmain-req-b");
  expect(node.textContent).toContain("Kohde b");
  expect(teamInput().value).toBe("");
  expect(node.textContent).not.toContain("TAK ei vahvistanut");
  expect(button("Kohdista tiimille")?.disabled).toBe(true);
});
