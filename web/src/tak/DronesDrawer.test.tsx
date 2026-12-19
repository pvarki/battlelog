// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { theme } from "../theme.ts";
import type { useUnits } from "./corridors/units.ts";
import type { TakItem } from "./cot.ts";
import { DronesDrawer } from "./DronesDrawer.tsx";

const mocks = vi.hoisted(() => ({ units: {} as ReturnType<typeof useUnits> }));
vi.mock("./corridors/units.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./corridors/units.ts")>()),
  useUnits: () => mocks.units,
}));

const NOW = new Date(2026, 11, 17, 12, 7).getTime();
const nowS = NOW / 1000;
const corridor = (name: string, t0: number, t1: number, unit = "k-j1"): TakItem => ({
  uid: name,
  type: "u-d-f",
  callsign: name,
  time: 0,
  stale: 1,
  geometry: { type: "Polygon", coordinates: [] },
  event: {} as TakItem["event"],
  corridor: { unit, t0, t1, by: "HQ", mod: 1, type: "air" },
});

let root: Root;
const onPick = vi.fn();
const render = (items: TakItem[], selectedUid?: string) =>
  act(async () =>
    root.render(
      <MantineProvider env="test" theme={theme}>
        <DronesDrawer items={items} selectedUid={selectedUid} onPick={onPick} />
      </MantineProvider>,
    ),
  );
const section = (label: string) =>
  document.querySelector(`section[aria-label="${label}"]`)?.textContent ?? "";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  mocks.units = {
    units: [{ id: "k-j1", path: "1R/1J" }],
    failed: false,
    refused: false,
    damaged: false,
    areasOn: true,
    builtIn: false,
    retry: vi.fn(),
  };
  onPick.mockReset();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

test("the Corridors tab lists corridors by state, with unit and state in the phones' words", async () => {
  await render([corridor("K1", nowS - 600, nowS + 3600), corridor("Old", nowS - 9000, nowS - 60)]);
  expect(document.querySelector('[role="tab"]')?.textContent).toBe("Corridors");
  expect(section("Open now")).toContain("Open now (1)");
  expect(section("Open now")).toContain("K1");
  expect(section("Open now")).toContain("1R/1J, 1157 to 1307");
  expect(section("Ended")).toContain("Old");
  expect(section("Ended")).toContain("1R/1J, Ended 1206");
});

test("a type is named in the row unless the corridor is for the air", async () => {
  const supply = corridor("Supply", nowS - 600, nowS + 3600);
  const road = {
    ...supply,
    corridor: { ...(supply.corridor as NonNullable<TakItem["corridor"]>), type: "road" as const },
  };
  await render([corridor("K1", nowS - 600, nowS + 3600), road]);
  expect(section("Open now")).toContain("1R/1J, Road, 1157 to 1307");
  expect(section("Open now")).not.toContain("Air");
});

test("a row is a button that picks the corridor", async () => {
  const k1 = corridor("K1", nowS - 600, nowS + 3600);
  await render([k1]);
  const row = document.querySelector<HTMLButtonElement>('section[aria-label="Open now"] button');
  expect(row?.tagName).toBe("BUTTON");
  await act(async () => row?.click());
  expect(onPick).toHaveBeenCalledWith(k1);
});

test("a corridor ending while the drawer is open moves to Ended by itself", async () => {
  await render([corridor("K1", nowS - 600, nowS + 10)]);
  expect(section("Open now")).toContain("K1");
  await act(async () => vi.advanceTimersByTime(15_000));
  expect(section("Open now")).toBe("");
  expect(section("Ended")).toContain("K1");
});

test("with no corridors it says where they come from", async () => {
  await render([]);
  expect(document.body.textContent).toContain("No corridors");
});

test("a unit the list lacks is 'Unit not known', not its id", async () => {
  await render([corridor("K1", nowS - 600, nowS + 3600, "gone")]);
  expect(section("Open now")).toContain("Unit not known");
  expect(section("Open now")).not.toContain("gone");
});

test("while the unit list loads, no unit is named yet", async () => {
  mocks.units = { ...mocks.units, units: undefined };
  await render([corridor("K1", nowS - 600, nowS + 3600)]);
  expect(section("Open now")).not.toContain("Unit not known");
});

test("with Quotas and corridors off in the setup the list is replaced by a note", async () => {
  mocks.units = { ...mocks.units, areasOn: false };
  await render([corridor("K1", nowS - 600, nowS + 3600)]);
  expect(document.body.textContent).toContain("Corridors are off");
  expect(section("Open now")).toBe("");
  expect(document.querySelector('[aria-label="Unit"]')).toBeNull();
});

test("a stored list from another day says the day, as the area rows do", async () => {
  mocks.units = { ...mocks.units, storedAt: new Date(2026, 11, 16, 9, 5).getTime() };
  await render([]);
  expect(document.body.textContent).toContain("Units from 16.12. 0905. TAK did not answer.");
});

test.each([
  ["refused", { refused: true }],
  ["damaged", { damaged: true }],
])(
  "a stored list standing in for TAK's %s answer says it could not be used",
  async (_why, over) => {
    mocks.units = { ...mocks.units, ...over, storedAt: new Date(2026, 11, 17, 9, 5).getTime() };
    await render([]);
    expect(document.body.textContent).toContain(
      "Units from 0905. TAK's unit list could not be used.",
    );
    expect(document.body.textContent).not.toContain("did not answer");
  },
);

test("a stored list standing in, or the built-in company, is said in one line", async () => {
  mocks.units = { ...mocks.units, storedAt: new Date(2026, 11, 17, 9, 5).getTime() };
  await render([]);
  expect(document.body.textContent).toContain("Units from 0905. TAK did not answer.");
  mocks.units = { ...mocks.units, storedAt: undefined, builtIn: true };
  await render([]);
  expect(document.body.textContent).toContain("No unit list published. Built-in units in use.");
});
