// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type EventResponse } from "../../api.ts";
import { type LiveEventsOptions, useLiveEvents } from "../../events/live-events.ts";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { useUnits } from "../../tak/corridors/units.ts";
import { useCallsign } from "../../tak/identity.ts";
import { drone, row, task, team } from "../drone-shared/fixtures.ts";
import { renderView } from "../drone-shared/testing.tsx";
import DroneTeamsView from "./View.tsx";

vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({ useCallsign: vi.fn() }));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("../../tak/corridors/units.ts", () => ({ useUnits: vi.fn() }));
vi.mock("../../api.ts", () => ({
  api: { events: { $post: vi.fn(), ":eventId": { $get: vi.fn(), $patch: vi.fn() } } },
}));

const ok = (body: unknown = {}) => ({ ok: true, status: 200, json: async () => body }) as never;
const ref = (e: EventResponse) => ({ eventId: e.eventId, label: e.header });
const mavic = row({ type: "form-drone", header: "Mavic 3T", data: { malli: "Mavic 3T" } });
const km10 = row({ type: "form-drone-spool", header: "10 km", data: { pituus_km: 10 } });
const s1 = row({
  type: "form-drone-fuze",
  header: "S1",
  data: { nimi: "S1", tyyppi: "On-Demand" },
});
const pg7 = row({ type: "form-drone-munition", header: "PG-7", data: { nimi: "PG-7" } });
const fpv = row({ type: "form-drone", header: "FPV 7", data: { nimi: "FPV 7", linkki: "Radio" } });
const alfa = {
  ...team("Alfa", "vapaa", ["A-1"]),
  data: {
    nimi: "Alfa",
    tila: "vapaa",
    jasenet: ["A-1"],
    kalusto: { [mavic.eventId]: 2 },
  },
};
const bravo = {
  ...team("Bravo", "tehtävällä", []),
  data: {
    nimi: "Bravo",
    tila: "tehtävällä",
    jasenet: [],
    tehtava: { eventId: "t", label: "Silta" },
  },
};
const gone = {
  ...team("Charlie", "vapaa", []),
  data: { nimi: "Charlie", poistettu: { by: "HQ-1", at: "2026-12-20T16:00:00.000Z" } },
};
// An older drone in a team: drones are types now, and its tiimi is ignored.
const d1 = { ...drone("DR-01", "vapaa"), data: { tunnus: "DR-01", tiimi: ref(alfa) } };
// An earlier task of Alfa's still holds one Mavic.
const flying = task({
  tila: "Lennossa",
  tiimi: { eventId: alfa.eventId, label: "Alfa" },
  kalusto: [{ eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 1 }],
});
const rows = [alfa, bravo, gone, d1, mavic, km10, s1, pg7, fpv, flying];

const get = vi.mocked(api.events[":eventId"].$get);
const patch = vi.mocked(api.events[":eventId"].$patch);

const UNITS = [
  { id: "k", path: "1K" },
  { id: "k-j1-r2", path: "1K/1J/2R" },
];
const units = (over: Record<string, unknown> = {}) =>
  ({ units: UNITS, failed: false, builtIn: false, ...over }) as unknown as ReturnType<
    typeof useUnits
  >;

beforeEach(() => {
  vi.mocked(useCallsign).mockReturnValue("HQ-1");
  vi.mocked(useOpendefencePlugins).mockReturnValue(false);
  vi.mocked(useUnits).mockReturnValue(units());
  vi.mocked(useLiveEvents).mockImplementation(({ match }: LiveEventsOptions = {}) => ({
    events: rows.filter((r) => match?.(r) ?? true),
    failed: false,
    arrived: new Set(),
  }));
  get.mockImplementation(async ({ param }) => ok(rows.find((r) => r.eventId === param.eventId)));
  patch.mockResolvedValue(ok());
  vi.mocked(api.events.$post).mockResolvedValue(ok());
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.clearAllMocks();
});

const open = async () => {
  const view = await renderView(<DroneTeamsView />);
  cleanups.push(view.unmount);
  return view;
};
const toggleOf = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((b) =>
    b.textContent?.startsWith(name),
  );
const patched = () => patch.mock.calls.map((c) => (c[0] as { json: { data: unknown } }).json.data);

test("teams show their state and member count; deleted teams and drones are not listed", async () => {
  const view = await open();
  expect(toggleOf("Alfa")?.textContent).toBe("AlfaVapaa2 droonia · 1 jäsen");
  expect(toggleOf("Bravo")?.textContent).toBe("BravoTehtävällä0 droonia · 0 jäsentä");
  expect(toggleOf("Charlie")).toBeUndefined();
  await view.click(toggleOf("Alfa"));
  // The older drone's tiimi doesn't put it in the team's stock.
  expect(document.querySelector('button[aria-label="Poista DR-01 tiimistä"]')).toBeNull();
});

test("a team is deleted after a confirmation; a team a task holds can't be", async () => {
  const view = await open();
  await view.click(toggleOf("Bravo"));
  const del = (name: string) =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="Poista ${name}"]`)!;
  expect(del("Bravo").disabled).toBe(true);
  expect(view.text()).toContain("Tehtävällä: Silta");
  await view.click(toggleOf("Alfa"));
  await view.click(del("Alfa"));
  await view.click(view.button("Poista"));
  expect(patched()).toEqual([{ ...alfa.data, poistettu: { by: "HQ-1", at: expect.any(String) } }]);
});

test("a team taken by a task meanwhile is refused with a message", async () => {
  const view = await open();
  // The list shows Alfa free, but a task holds it now.
  get.mockResolvedValueOnce(ok({ ...alfa, data: { ...bravo.data, nimi: "Alfa" } }));
  await view.click(toggleOf("Alfa"));
  await view.click(document.querySelector<HTMLButtonElement>('button[aria-label="Poista Alfa"]')!);
  await view.click(view.button("Poista"));
  expect(patch).not.toHaveBeenCalled();
  expect(view.text()).toContain("Alfa: tehtävällä (Silta)");
});

test("a team's stock is listed and set; a count can't go below what its tasks hold", async () => {
  const view = await open();
  await view.click(toggleOf("Alfa"));
  expect(view.text()).toContain("Mavic 3TDroonit · tehtävillä 12 kpl");
  const remove = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Poista Mavic 3T tiimistä"]',
  )!;
  expect(remove.disabled).toBe(true);
  const picker = document.querySelector<HTMLInputElement>(
    'input[aria-label="Kalusto tiimiin Alfa"]',
  )!;
  await view.choose(picker, "10 km");
  await view.type(
    document.querySelector<HTMLInputElement>('input[aria-label="Määrä (kpl)"]')!,
    "4",
  );
  await view.click(view.button("Aseta"));
  expect(patched()).toEqual([{ ...alfa.data, kalusto: { [mavic.eventId]: 2, [km10.eventId]: 4 } }]);
  // Mavic picked again shows its count; going below the one in flight is refused.
  await view.choose(picker, "Mavic 3T");
  const count = document.querySelector<HTMLInputElement>('input[aria-label="Määrä (kpl)"]')!;
  expect(count.value).toBe("2");
  await view.type(count, "0");
  await view.click(view.button("Aseta"));
  expect(patch).toHaveBeenCalledTimes(1);
  expect(view.text()).toContain("Mavic 3T: tehtävillä 1 kpl");
});

test("the stock picker offers every kind, fuzes too, and sets a fuze's count", async () => {
  const view = await open();
  await view.click(toggleOf("Alfa"));
  const picker = document.querySelector<HTMLInputElement>(
    'input[aria-label="Kalusto tiimiin Alfa"]',
  )!;
  await view.click(picker);
  const groups = [...document.querySelectorAll('[class*="groupLabel"]')].map((g) => g.textContent);
  expect(groups).toEqual(["Droonit", "Kuitukelat", "Panokset", "Sytyttimet"]);
  const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
  // The older DR-01 (a tunnus only) and Mavic 3T (a Malli) stock like a new type.
  expect(options).toEqual(["DR-01", "FPV 7", "Mavic 3T", "10 km", "PG-7", "S1"]);
  await view.choose(picker, "S1");
  await view.type(
    document.querySelector<HTMLInputElement>('input[aria-label="Määrä (kpl)"]')!,
    "6",
  );
  await view.click(view.button("Aseta"));
  expect(patched()).toEqual([{ ...alfa.data, kalusto: { [mavic.eventId]: 2, [s1.eventId]: 6 } }]);
});

test("a free team is made Ei käytettävissä and back; a held team can't", async () => {
  const view = await open();
  await view.click(toggleOf("Bravo"));
  expect(view.button("→ Ei käytettävissä")).toBeUndefined();
  await view.click(toggleOf("Alfa"));
  await view.click(view.button("→ Ei käytettävissä"));
  expect(patched()).toEqual([{ ...alfa.data, tila: "ei käytettävissä" }]);
});

test("an unavailable team (or an older lepo one) shows so and is made Vapaa", async () => {
  const delta = team("Delta", "lepo", []);
  rows.push(delta);
  try {
    const view = await open();
    expect(toggleOf("Delta")?.textContent).toBe("DeltaEi käytettävissä0 droonia · 0 jäsentä");
    await view.click(toggleOf("Delta"));
    await view.click(view.button("→ Vapaa"));
    expect(patched()).toEqual([{ ...(delta.data as object), tila: "vapaa" }]);
  } finally {
    rows.pop();
  }
});

test("member callsigns are added and removed; one in another team is refused", async () => {
  const view = await open();
  await view.click(toggleOf("Bravo"));
  const input = document.querySelector<HTMLInputElement>(
    'input[aria-label="Uusi jäsen tiimiin Bravo"]',
  )!;
  await view.type(input, "a-1");
  await view.click(document.querySelector<HTMLButtonElement>('button[aria-label="Lisää jäsen"]')!);
  expect(view.text()).toContain("Tiimissä Alfa");
  expect(patch).not.toHaveBeenCalled();
  await view.type(input, "B-1");
  await view.click(document.querySelector<HTMLButtonElement>('button[aria-label="Lisää jäsen"]')!);
  expect(patched()).toEqual([{ ...bravo.data, jasenet: ["B-1"] }]);
  await view.click(toggleOf("Alfa"));
  await view.click(document.querySelector<HTMLButtonElement>('button[aria-label="Poista A-1"]')!);
  expect(patched()[1]).toEqual({ ...alfa.data, jasenet: [] });
});

test("+ Tiimi creates a free team with a new name", async () => {
  const view = await open();
  const name = document.querySelector<HTMLInputElement>('input[aria-label="Uuden tiimin nimi"]')!;
  await view.type(name, "alfa");
  await view.click(view.button("+ Tiimi"));
  expect(view.text()).toContain("Nimi on jo käytössä");
  await view.type(name, "Charlie");
  await view.click(view.button("+ Tiimi"));
  expect(api.events.$post).toHaveBeenCalledWith({
    json: {
      header: "Charlie",
      type: "drone-team",
      data: { nimi: "Charlie", jasenet: [], tila: "vapaa" },
    },
  });
});

/** The options of the unit picker's own list; none while it has no list open. */
const unitOptions = () => {
  const list = unitPicker()?.getAttribute("aria-controls");
  const box = list ? document.getElementById(list) : null;
  return [...(box?.querySelectorAll('[role="option"]') ?? [])].map((o) => o.textContent);
};
const unitPicker = () =>
  document.querySelector<HTMLInputElement>('input[aria-label="ORBAT-yksikkö tiimille Alfa"]');

test("without the OpenDefence plugins support a team has no ORBAT unit to pick", async () => {
  const view = await open();
  await view.click(toggleOf("Alfa"));
  expect(unitPicker()).toBeNull();
  expect(useUnits).not.toHaveBeenCalled();
});

test("a team's ORBAT unit is picked from the published units, and cleared; its stock stays", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  const view = await open();
  await view.click(toggleOf("Alfa"));
  await view.choose(unitPicker()!, "1K/1J/2R");
  expect(patched()).toEqual([{ ...alfa.data, yksikko: { id: "k-j1-r2", path: "1K/1J/2R" } }]);

  view.unmount();
  cleanups.pop();
  const withUnit = {
    ...alfa,
    data: { ...alfa.data, yksikko: { id: "k-j1-r2", path: "1K/1J/2R" } },
  };
  rows.splice(rows.indexOf(alfa), 1, withUnit);
  try {
    patch.mockClear();
    const again = await open();
    await again.click(toggleOf("Alfa"));
    expect(unitPicker()?.value).toBe("1K/1J/2R");
    const clear =
      unitPicker()!.parentElement!.parentElement!.querySelector<HTMLButtonElement>("button");
    await again.click(clear!);
    expect(patched()).toEqual([alfa.data]);
  } finally {
    rows.splice(rows.indexOf(withUnit), 1, alfa);
  }
});

test("with no ORBAT published the picker says so and offers no unit, not the built-in company", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  // What `useUnits` gives then: the built-in company, which the phones fall back to.
  vi.mocked(useUnits).mockReturnValue(units({ builtIn: true }));
  const view = await open();
  await view.click(toggleOf("Alfa"));
  expect(view.text()).toContain("OpenDefence Main ei ole julkaissut ORBAT-yksiköitä TAKiin.");
  expect(unitPicker()?.disabled).toBe(true);
  await view.click(unitPicker()!);
  expect(unitOptions()).toEqual([]);
  view.unmount();
  cleanups.pop();

  vi.mocked(useUnits).mockReturnValue(units({ units: undefined, failed: true }));
  const failed = await open();
  await failed.click(toggleOf("Alfa"));
  expect(failed.text()).toContain("ORBAT-yksiköitä ei saatu TAKista.");
  expect(unitPicker()?.disabled).toBe(true);
});

test("with no ORBAT published a team keeps its unit, which shows and can be cleared, and is the only option", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUnits).mockReturnValue(units({ builtIn: true }));
  const withUnit = { ...alfa, data: { ...alfa.data, yksikko: { id: "x-9", path: "9X" } } };
  rows.splice(rows.indexOf(alfa), 1, withUnit);
  try {
    const view = await open();
    await view.click(toggleOf("Alfa"));
    expect(unitPicker()?.value).toBe("9X");
    await view.click(unitPicker()!);
    expect(unitOptions()).toEqual(["9X"]);
    const clear =
      unitPicker()!.parentElement!.parentElement!.querySelector<HTMLButtonElement>("button");
    await view.click(clear!);
    expect(patched()).toEqual([alfa.data]);
  } finally {
    rows.splice(rows.indexOf(withUnit), 1, alfa);
  }
});

test("a drone type whose name breaks the UAVOps plugin's rule is marked, not refused", async () => {
  // The Kalusto Form can't check the name: too long, and with a dash.
  const bad = row({ type: "form-drone", header: "Mavic-3T Pro", data: { linkki: "Radio" } });
  const delta = {
    ...team("Delta", "vapaa", []),
    data: {
      nimi: "Delta",
      tila: "vapaa",
      jasenet: [],
      kalusto: { [bad.eventId]: 1, [mavic.eventId]: 1 },
    },
  };
  rows.push(bad, delta);
  try {
    const view = await open();
    await view.click(toggleOf("Delta"));
    expect(view.text()).toContain("Mavic-3T ProDroonitNimi ei kelpaa UAVOps-pluginille1 kpl");
    expect(view.text()).toContain("Mavic 3TDroonit1 kpl");
    expect(view.text().match(/Nimi ei kelpaa/g)).toHaveLength(1);
  } finally {
    rows.splice(rows.indexOf(bad), 2);
  }
});
