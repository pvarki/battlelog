// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type EventResponse } from "../../api.ts";
import { type LiveEventsOptions, useLiveEvents } from "../../events/live-events.ts";
import { row, team } from "../drone-shared/fixtures.ts";
import { TEAM_STATE_COLORS } from "../drone-shared/parts.tsx";
import { renderView } from "../drone-shared/testing.tsx";
import DroneResourcesView from "./View.tsx";

vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../api.ts", () => ({
  api: { events: { ":eventId": { $get: vi.fn(), $patch: vi.fn() } } },
}));

const ok = (body: unknown = {}) => ({ ok: true, status: 200, json: async () => body }) as never;
const conflict = () => ({ ok: false, status: 409, json: async () => ({}) }) as never;
const get = vi.mocked(api.events[":eventId"].$get);
const patch = vi.mocked(api.events[":eventId"].$patch);
const patched = () => patch.mock.calls.map((c) => (c[0] as { json: { data: unknown } }).json.data);

const mavic = row({ type: "form-drone", header: "Mavic", data: { malli: "Mavic" } });
const fpv = row({ type: "form-drone", header: "FPV", data: { malli: "FPV" } });
const km10 = row({ type: "form-drone-spool", header: "10 km", data: { pituus_km: 10 } });
const rpg = row({
  type: "form-drone-munition",
  header: "RPG · S1",
  data: { ammustyyppi: "RPG", sytytin: "S1", sytytin_tyyppi: "Kineettinen", maara: 3 },
});
// A drone type with the plugin's fields; a fuze, the fourth kind.
const uusi = row({ type: "form-drone", header: "Bebop", data: { nimi: "Bebop", linkki: "Radio" } });
const s2 = row({
  type: "form-drone-fuze",
  header: "S2",
  data: { nimi: "S2", tyyppi: "On-Demand" },
});
const stocked = (nimi: string, tila: string, kalusto: Record<string, number>, more = {}) => {
  const t = team(nimi, tila, []);
  return { ...t, data: { ...(t.data as object), kalusto, ...more } };
};
const delta = stocked(
  "Delta",
  "lepo",
  { [mavic.eventId]: 2, [rpg.eventId]: 6, [s2.eventId]: 5 },
  { tehtava: { eventId: "t", label: "Silta" } },
);
const alfa = stocked("Alfa", "vapaa", {
  [mavic.eventId]: 1,
  [km10.eventId]: 4,
  [uusi.eventId]: 1,
  [s2.eventId]: 1,
});
const charlie = stocked(
  "Charlie",
  "lennossa",
  {},
  { tehtava: { eventId: "u", label: "Valvonta" } },
);
// A deleted team's stock no longer counts.
const echo = {
  ...stocked("Echo", "vapaa", { [mavic.eventId]: 9 }),
  data: { nimi: "Echo", kalusto: { [mavic.eventId]: 9 }, poistettu: { by: "x", at: "y" } },
};
const all = [mavic, fpv, km10, rpg, uusi, s2, delta, alfa, charlie, echo];

let rows: EventResponse[] | null = [];
beforeEach(() => {
  rows = all;
  vi.mocked(useLiveEvents).mockImplementation(({ match }: LiveEventsOptions = {}) => ({
    events: rows && rows.filter((r) => match?.(r) ?? true),
    failed: false,
    arrived: new Set(),
  }));
  get.mockImplementation(async ({ param }) => ok(all.find((r) => r.eventId === param.eventId)));
  patch.mockResolvedValue(ok());
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.clearAllMocks();
});

const open = async () => {
  const view = await renderView(<DroneResourcesView />);
  cleanups.push(view.unmount);
  return view;
};

const cells = (tr: Element) => [...tr.children].map((c) => c.textContent ?? "");
const head = () => cells(document.querySelector("thead tr")!);
const body = () => [...document.querySelectorAll("tbody tr")].map(cells);
/** The team's state menu: its name says the team and the state it shows. */
const stateButton = (team: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("thead button")].find((b) =>
    b.getAttribute("aria-label")?.startsWith(`${team}: `),
  );
const pick = async (view: Awaited<ReturnType<typeof open>>, team: string, state: string) => {
  await view.click(stateButton(team));
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (i) => i.textContent === state,
  );
  await view.click(item);
  // Let the save's promises settle.
  await act(async () => {});
};

test("a column per team with its state and task, a row per resource under its kind", async () => {
  await open();
  expect(head()).toEqual([
    "Kalusto",
    "AlfaVapaa",
    "CharlieTehtävälläValvonta",
    "DeltaEi käytettävissäSilta",
    "Yhteensä",
  ]);
  expect(body()).toEqual([
    ["Droonit"],
    ["Bebop", "1", "—", "—", "1"],
    // No team holds one: still listed.
    ["FPV", "—", "—", "—", "0"],
    ["Mavic", "1", "—", "2", "3"],
    ["Kuitukelat"],
    ["10 km", "4", "—", "—", "4"],
    // An older munition's own maara is ignored: teams hold the counts.
    ["Panokset"],
    ["RPG · S1", "—", "—", "6", "6"],
    ["Sytyttimet"],
    ["S2", "1", "—", "5", "6"],
  ]);
  // The state menu's name holds the state it shows.
  expect(stateButton("Delta")?.getAttribute("aria-label")).toBe("Delta: Ei käytettävissä");
  // Colour by meaning: Vapaa success, Tehtävällä accent, Ei käytettävissä grey.
  expect(TEAM_STATE_COLORS).toEqual({
    vapaa: "success.4",
    tehtävällä: "accent.4",
    "ei käytettävissä": "dimmed",
  });
  // Each kind is its own row group, headed by the app's SectionHeading; each row by its name.
  expect([...document.querySelectorAll('th[scope="rowgroup"]')]).toHaveLength(4);
  expect([...document.querySelectorAll('tbody th[scope="row"]')].map((t) => t.textContent)).toEqual(
    ["Bebop", "FPV", "Mavic", "10 km", "RPG · S1", "S2"],
  );
  expect([...document.querySelectorAll("tbody h3")].map((h) => h.textContent)).toEqual([
    "Droonit",
    "Kuitukelat",
    "Panokset",
    "Sytyttimet",
  ]);
});

test("TOC sets any state; it saves a new version of the team with only tila changed", async () => {
  const view = await open();
  await view.click(stateButton("Alfa"));
  const checked = [...document.querySelectorAll('[role="menuitem"]')].map((i) => [
    i.textContent,
    i.getAttribute("aria-current"),
  ]);
  expect(checked).toEqual([
    ["Vapaa", "true"],
    ["Tehtävällä", null],
    ["Ei käytettävissä", null],
  ]);
  await view.click(stateButton("Alfa"));
  await pick(view, "Alfa", "Ei käytettävissä");
  // Even a team a task holds can be set Vapaa; its task stays.
  await pick(view, "Charlie", "Vapaa");
  await pick(view, "Delta", "Tehtävällä");
  expect(patched()).toEqual([
    { ...alfa.data, tila: "ei käytettävissä" },
    { ...charlie.data, tila: "vapaa" },
    { ...delta.data, tila: "tehtävällä" },
  ]);
  expect(patch.mock.calls[0]?.[0]).toMatchObject({
    param: { eventId: alfa.eventId },
    json: { baseId: alfa.id },
  });
  expect(document.querySelector('[role="status"]')).toBeNull();
});

test("a state changed meanwhile (409) is refused with a message, never overwritten", async () => {
  const changed = { ...alfa, id: "v2", data: { ...alfa.data, tila: "tehtävällä" } };
  get.mockResolvedValueOnce(ok(alfa)).mockResolvedValueOnce(ok(changed));
  patch.mockResolvedValueOnce(conflict());
  const view = await open();
  await pick(view, "Alfa", "Ei käytettävissä");
  expect(patch).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="status"]')?.textContent).toBe(
    "Alfa: tila on nyt Tehtävällä",
  );
});

test("repeated conflicts end in a message too", async () => {
  patch.mockResolvedValue(conflict());
  const view = await open();
  await pick(view, "Alfa", "Ei käytettävissä");
  expect(patch).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="status"]')?.textContent).toBe("Tallennus epäonnistui");
});

test("no teams, or no equipment, says so; loading shows a loader", async () => {
  rows = [mavic];
  const view = await open();
  expect(view.text()).toContain("Ei tiimejä");
  view.unmount();
  cleanups.pop();
  rows = [alfa];
  const second = await open();
  expect(head()).toEqual(["Kalusto", "AlfaVapaa", "Yhteensä"]);
  expect(second.text()).toContain("Ei kalustoa");
  second.unmount();
  cleanups.pop();
  rows = null;
  await open();
  expect(document.querySelector(".mantine-Loader-root")).not.toBeNull();
});
