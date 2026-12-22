// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { type LiveEventsOptions, useLiveEvents } from "../../events/live-events.ts";
import { useCallsign } from "../../tak/identity.ts";
import { mgrsAt } from "../../tak/mgrs.ts";
import { row, task, team } from "../drone-shared/fixtures.ts";
import { runAction } from "../drone-shared/run.ts";
import { renderView } from "../drone-shared/testing.tsx";
import DroneMissionView from "./View.tsx";
import type { DroneMissionConfig } from "./widget.ts";

vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({}) }),
}));
vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({ useCallsign: vi.fn() }));
// The OpenDefence plugins support is off here: the view is as it was before UAVOps (View.tak.test.tsx has it on).
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: () => false }));
vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));
vi.mock("../drone-shared/run.ts", () => ({ runAction: vi.fn(), applyResourceChanges: vi.fn() }));

const mavic = row({ type: "form-drone", header: "Mavic 3T", data: { malli: "Mavic 3T" } });
const km10 = row({ type: "form-drone-spool", header: "10 km", data: { pituus_km: 10 } });
const pg7 = row({ type: "form-drone-munition", header: "PG-7", data: { nimi: "PG-7" } });
// An older munition: a fuse and ammo type pair, named by its header.
const pair = row({
  type: "form-drone-munition",
  header: "RPG · S1",
  data: { sytytin: "S1", sytytin_tyyppi: "Kineettinen", ammustyyppi: "RPG" },
});
const s2 = row({
  type: "form-drone-fuze",
  header: "S2",
  data: { nimi: "S2", tyyppi: "On-Demand" },
});
const stocked = (nimi: string, jasenet: string[], kalusto: Record<string, number>) => {
  const t = team(nimi, "tehtävällä", jasenet);
  return { ...t, data: { ...(t.data as object), kalusto } };
};
const bravo = stocked("Bravo", ["B-1", "B-2"], { [mavic.eventId]: 3, [km10.eventId]: 2 });
const alfa = stocked("Alfa", ["A-1"], {});
const ref = (e: EventResponse) => ({ eventId: e.eventId, label: e.header });
const KIT = [
  { eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 2 },
  { eventId: km10.eventId, label: "10 km", tyyppi: "form-drone-spool", maara: 1 },
];
/** The ready action of `mission("Kohdistettu")` left as it opens. */
const READY = { kind: "ready", kalusto: KIT, ohjaustaajuus: "DH34", videotaajuus: "V12" };
const mission = (tila: string, tiimi = bravo, kalusto: unknown = KIT) =>
  task(
    {
      tila,
      tiimi: ref(tiimi),
      kalusto,
      ohjaustaajuus: "DH34",
      videotaajuus: "V12",
      kaytava: { eventId: "k", label: "K1 · 60 m" },
    },
    { eventTime: "2026-12-20T17:30:00.000Z", header: tiimi === bravo ? "Oma" : "Vieras" },
  );
let rows: EventResponse[] = [];

beforeEach(() => {
  vi.mocked(useCallsign).mockReturnValue("b-2");
  vi.mocked(useLiveEvents).mockImplementation(({ match }: LiveEventsOptions = {}) => ({
    events: rows.filter((r) => match?.(r) ?? true),
    failed: false,
    arrived: new Set(),
  }));
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.mocked(runAction).mockReset();
});

const open = async (
  tasks: EventResponse[],
  show: DroneMissionConfig["show"] = "both",
  team: EventResponse = bravo,
  extra: EventResponse[] = [],
) => {
  rows = [mavic, km10, pg7, pair, s2, team, alfa, ...extra, ...tasks];
  const view = await renderView(
    <DroneMissionView
      instanceId="m"
      config={{ show }}
      editMode={false}
      onConfigure={() => {}}
      updateConfig={() => {}}
    />,
  );
  cleanups.push(view.unmount);
  return view;
};

test("a callsign in no team gets a placeholder", async () => {
  vi.mocked(useCallsign).mockReturnValue("C-9");
  const view = await open([mission("Kohdistettu")]);
  expect(view.text()).toContain("Ei tiimiä");
  expect(view.text()).not.toContain("Oma");
});

const amount = (label: string) =>
  document.querySelector<HTMLInputElement>(`input[aria-label="Määrä: ${label}"]`)!;

test("the team sees only its own task, with control and video frequency apart", async () => {
  const view = await open([mission("Valmis lähtöön", alfa), mission("Valmis lähtöön")]);
  expect(view.text()).toContain("Oma");
  expect(view.text()).not.toContain("Vieras");
  const fact = (label: string) =>
    [...view.node.querySelectorAll("p")].find((p) => p.textContent === label)?.nextElementSibling
      ?.textContent;
  expect(fact("Ohjaustaajuus")).toBe("DH34");
  expect(fact("Videotaajuus")).toBe("V12");
  expect(fact("Droonit")).toBe("2 × Mavic 3T");
  expect(fact("Muu kalusto")).toBe("1 × 10 km");
  // This task has no Kohde and no location.
  expect(fact("Kohde")).toBe("—");
  expect(fact("Koordinaatit (MGRS)")).toBe("—");
  expect(document.querySelector('input[aria-label^="Määrä"]')).toBeNull();
});

test("the card names the corridor: a typed slot or one drawn on TAK, by the label stored", async () => {
  const fact = (view: Awaited<ReturnType<typeof open>>) =>
    [...view.node.querySelectorAll("p")].find((p) => p.textContent === "Käytävä")
      ?.nextElementSibling?.textContent;
  const typed = await open([mission("Kohdistettu")]);
  expect(fact(typed)).toBe("K1 · 60 m");
  typed.unmount();
  cleanups.pop();
  const drawn = mission("Kohdistettu");
  const tak = {
    ...drawn,
    data: {
      ...(drawn.data as object),
      kaytava: { uid: "uavops.cor.0123456789abcdef0123456789abcdef", label: "Pohjoinen · 80 m" },
    },
  };
  const view = await open([tak]);
  expect(fact(view)).toBe("Pohjoinen · 80 m");
});

test("the card shows the task's Kohde: MGRS spaced as in Resurssoi, free text as typed", async () => {
  const withKohde = (kohde: string) => {
    const t = mission("Kohdistettu");
    return { ...t, data: { ...(t.data as object), kohde } };
  };
  const fact = (view: { node: HTMLElement }, label: string) =>
    [...view.node.querySelectorAll("p")].find((p) => p.textContent === label)?.nextElementSibling
      ?.textContent;
  const mgrs = await open([withKohde("35vlg8543272291")]);
  expect(fact(mgrs, "Kohde")).toBe("35VLG 85432 72291");
  mgrs.unmount();
  const free = await open([withKohde("Sillan pohjoispää")]);
  expect(fact(free, "Kohde")).toBe("Sillan pohjoispää");
});

test("the card shows the task's location as the MGRS reference HQ's form showed", async () => {
  const at = { lat: 60.17, lng: 24.94 };
  const view = await open([{ ...mission("Kohdistettu"), locationPoint: at }]);
  const fact = (label: string) =>
    [...view.node.querySelectorAll("p")].find((p) => p.textContent === label)?.nextElementSibling
      ?.textContent;
  expect(fact("Koordinaatit (MGRS)")).toBe(mgrsAt(at));
  expect(fact("Koordinaatit (MGRS)")).toMatch(/^35VLG \d{5} \d{5}$/);
});

test("a task from the Tilaa Form shows its typed times; text no time is read from, as typed", async () => {
  const typed = (data: Record<string, unknown>) => {
    const t = mission("Kohdistettu");
    return { ...t, eventTime: null, data: { ...(t.data as object), ...data } };
  };
  const fact = (view: { node: HTMLElement }, label: string) =>
    [...view.node.querySelectorAll("p")].find((p) => p.textContent === label)?.nextElementSibling
      ?.textContent;
  const view = await open([typed({ alkaa: "14:30", paattyy: "15:00" })]);
  expect(fact(view, "Aika")).toBe("14:30–15:00");
  view.unmount();
  const garbage = await open([typed({ alkaa: "aamulla", paattyy: "??" })]);
  expect(fact(garbage, "Aika")).toBe("aamulla–??");
  expect(garbage.text()).not.toContain("Invalid");
});

test("before Valmis lähtöön the team picks its gear from what its stock has free", async () => {
  // Another Bravo task not yet reported still holds one Mavic (an older record's state).
  const earlier = mission("Lennossa", bravo, [{ ...KIT[0], maara: 1 }]);
  const view = await open([mission("Kohdistettu", bravo, null), earlier]);
  expect(document.querySelector("table")?.textContent).toBe(
    "NimikeVapaanaMääräMavic 3T Droonit2 / 310 km Kuitukelat2 / 2",
  );
  expect(view.text()).not.toContain("Droonit2 ×");
  // Picking is optional, but more than is free is refused.
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  await view.type(amount("10 km"), "1");
  await view.type(amount("Mavic 3T"), "3");
  await view.click(view.button("Valmis lähtöön"));
  expect(view.text()).toContain("Vain 2 vapaana");
  expect(runAction).not.toHaveBeenCalled();
  // The amounts go with the status.
  await view.type(amount("Mavic 3T"), "2");
  await view.click(view.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual(READY);
});

test("at Valmis lähtöön the team takes munitions and fuzes, an older pair too", async () => {
  const armed = {
    ...bravo,
    data: {
      ...(bravo.data as object),
      kalusto: { [pg7.eventId]: 4, [pair.eventId]: 1, [s2.eventId]: 6 },
    },
  };
  const view = await open([mission("Kohdistettu", bravo, null)], "both", armed);
  expect(document.querySelector("table")?.textContent).toBe(
    "NimikeVapaanaMääräPG-7 Panokset4 / 4RPG · S1 Panokset1 / 1S2 Sytyttimet6 / 6",
  );
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  await view.type(amount("PG-7"), "2");
  await view.type(amount("RPG · S1"), "1");
  await view.type(amount("S2"), "3");
  await view.click(view.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual({
    ...READY,
    kalusto: [
      { eventId: pg7.eventId, label: "PG-7", tyyppi: "form-drone-munition", maara: 2 },
      { eventId: pair.eventId, label: "RPG · S1", tyyppi: "form-drone-munition", maara: 1 },
      { eventId: s2.eventId, label: "S2", tyyppi: "form-drone-fuze", maara: 3 },
    ],
  });
});

test("a run-level refusal is shown on the card", async () => {
  vi.mocked(runAction).mockResolvedValue({
    kind: "refused",
    message: "Bravo: kalustoa ei ole enää tarpeeksi (Mavic 3T 1 / 2)",
    failed: [],
  });
  const view = await open([mission("Kohdistettu")]);
  // Amounts already stored (from an older Kohdistus) come prefilled.
  expect(amount("Mavic 3T").value).toBe("2");
  await view.click(view.button("Valmis lähtöön"));
  expect(view.text()).toContain("kalustoa ei ole enää tarpeeksi");
});

test("a team without stock is told it can fly without", async () => {
  vi.mocked(useCallsign).mockReturnValue("A-1");
  const view = await open([mission("Kohdistettu", alfa, null)]);
  expect(view.text()).toContain("Tiimillä Alfa ei ole kalustoa. Tehtävän voi lentää ilman sitä.");
});

test("a team flies without gear: Valmis lähtöön with nothing picked, then dashes, not Tiimi valitsee", async () => {
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  vi.mocked(useCallsign).mockReturnValue("A-1");
  const empty = await open([mission("Kohdistettu", alfa, null)]);
  expect(empty.text()).not.toContain("Valitse vähintään yksi drooni");
  expect(empty.button("Valmis lähtöön")?.disabled).toBe(false);
  await empty.click(empty.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual({ ...READY, kalusto: [] });
  empty.unmount();
  cleanups.pop();

  // A team with stock may still take none of it.
  vi.mocked(useCallsign).mockReturnValue("b-2");
  const stockedNone = await open([mission("Kohdistettu", bravo, null)]);
  await stockedNone.click(stockedNone.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[1]?.[1]).toEqual({ ...READY, kalusto: [] });
  stockedNone.unmount();
  cleanups.pop();

  const flew = await open([mission("Valmis lähtöön", bravo, [])]);
  const fact = (label: string) =>
    [...flew.node.querySelectorAll("p")].find((p) => p.textContent === label)?.nextElementSibling
      ?.textContent;
  expect(fact("Droonit")).toBe("—");
  expect(fact("Muu kalusto")).toBe("—");
  expect(flew.text()).not.toContain("Tiimi valitsee");
  expect(flew.button("Lähtö")).toBeTruthy();
});

test("at Kohdistettu the team may change the frequencies TOC assigned; they go with Valmis lähtöön", async () => {
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  const view = await open([mission("Kohdistettu")]);
  const ohjaus = view.input("Ohjaustaajuus");
  const video = view.input("Videotaajuus");
  // Prefilled with what TOC set, and editable.
  expect(ohjaus.value).toBe("DH34");
  expect(video.value).toBe("V12");
  expect(ohjaus.disabled).toBe(false);
  expect(ohjaus.maxLength).toBe(40);
  await view.type(ohjaus, "2.4 GHz");
  await view.type(video, "");
  await view.click(view.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual({
    ...READY,
    ohjaustaajuus: "2.4 GHz",
    videotaajuus: "",
  });
});

test("TOC set no frequencies: the inputs start empty", async () => {
  const bare = task(
    { tila: "Kohdistettu", tiimi: ref(bravo) },
    { eventTime: "2026-12-20T17:30:00.000Z", header: "Oma", locationPoint: null },
  );
  const view = await open([bare]);
  expect(view.input("Ohjaustaajuus").value).toBe("");
  expect(view.input("Videotaajuus").value).toBe("");
  // A task sent without Kohde or Alkaa shows its send time.
  expect(view.text()).toContain("Oma");
  expect(view.text()).toContain("Aika");
});

test("buttons follow the status: Valmis lähtöön, then Lähtö, then the report", async () => {
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  const assigned = await open([mission("Kohdistettu")]);
  expect(assigned.button("Valmis lähtöön")?.disabled).toBe(false);
  expect(assigned.button("Lähtö")).toBeUndefined();
  expect(assigned.button("Lähetä")?.disabled).toBe(true);
  await assigned.click(assigned.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual(READY);
  assigned.unmount();
  cleanups.pop();

  const ready = await open([mission("Valmis lähtöön")]);
  expect(ready.button("Valmis lähtöön")).toBeUndefined();
  expect(ready.button("Lähtö")).toBeTruthy();
  ready.unmount();
  cleanups.pop();

  const flying = await open([mission("Lennossa")]);
  expect(flying.button("Valmis lähtöön")).toBeUndefined();
  expect(flying.button("Lähtö")).toBeUndefined();
  await flying.click(flying.button("Lähetä"));
  expect(flying.text()).toContain("Pakollinen");
  expect(runAction).toHaveBeenCalledTimes(1);
});

test("with the OpenDefence plugins support off the view shows nothing of UAVOps", async () => {
  const view = await open([mission("Kohdistettu")]);
  expect(view.text()).not.toContain("UAVOps");
  expect(view.text()).not.toContain("ORBAT");
});

test("buttons wait for the callsign check", async () => {
  vi.mocked(useCallsign).mockReturnValue(undefined);
  const view = await open([mission("Kohdistettu")]);
  expect(view.button("Valmis lähtöön")).toBeUndefined();
});

test("Valmis lähtöön marks a drone type whose name the UAVOps plugin won't take, and still lets it go", async () => {
  const bad = row({ type: "form-drone", header: "Liian pitkä nimi", data: {} });
  const armed = {
    ...bravo,
    data: { ...(bravo.data as object), kalusto: { [bad.eventId]: 1, [mavic.eventId]: 1 } },
  };
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  const view = await open([mission("Kohdistettu", bravo, null)], "task", armed, [bad]);
  expect(document.querySelector("table")?.textContent).toBe(
    "NimikeVapaanaMääräLiian pitkä nimi DroonitNimi ei kelpaa UAVOps-pluginille1 / 1Mavic 3T Droonit1 / 1",
  );
  await view.type(amount("Liian pitkä nimi"), "1");
  await view.click(view.button("Valmis lähtöön"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toMatchObject({
    kalusto: [{ eventId: bad.eventId, label: "Liian pitkä nimi", tyyppi: "form-drone", maara: 1 }],
  });
});

const lostInput = (label: string) =>
  document.querySelector<HTMLInputElement>(`input[aria-label="Menetetty: ${label}"]`)!;

test("the report asks what was lost: consumables start used up, drones at none", async () => {
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  const armed = [
    ...KIT,
    { eventId: pg7.eventId, label: "PG-7", tyyppi: "form-drone-munition", maara: 2 },
    { eventId: s2.eventId, label: "S2", tyyppi: "form-drone-fuze", maara: 2 },
  ];
  const view = await open([mission("Lennossa", bravo, armed)], "report");
  expect(view.text()).toContain("Menetetty kalusto");
  expect(["Mavic 3T", "10 km", "PG-7", "S2"].map((l) => [l, lostInput(l).value])).toEqual([
    ["Mavic 3T", "0"],
    ["10 km", "1"],
    ["PG-7", "2"],
    ["S2", "2"],
  ]);
  await view.choose(view.input("Tulos"), "Onnistunut");
  await view.type(view.input("Havainnot"), "Kohde tuhottu");
  // One drone lost, one fuze came back unused; more than taken is refused.
  await view.type(lostInput("Mavic 3T"), "3");
  await view.click(view.button("Lähetä"));
  expect(view.text()).toContain("Enintään 2");
  expect(runAction).not.toHaveBeenCalled();
  await view.type(lostInput("Mavic 3T"), "1");
  await view.type(lostInput("S2"), "1");
  await view.click(view.button("Lähetä"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual({
    kind: "report",
    tulos: "Onnistunut",
    havainnot: "Kohde tuhottu",
    menetetty: [
      { eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 1 },
      { eventId: km10.eventId, label: "10 km", tyyppi: "form-drone-spool", maara: 1 },
      { eventId: pg7.eventId, label: "PG-7", tyyppi: "form-drone-munition", maara: 2 },
      { eventId: s2.eventId, label: "S2", tyyppi: "form-drone-fuze", maara: 1 },
    ],
  });
});

test("before take-off the losses are shown but not editable; a task without gear has none", async () => {
  const ready = await open([mission("Valmis lähtöön")], "report");
  expect(lostInput("Mavic 3T").disabled).toBe(true);
  ready.unmount();
  cleanups.pop();
  const bare = await open([mission("Lennossa", bravo, [])], "report");
  expect(bare.text()).not.toContain("Menetetty kalusto");
});
