// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { type LiveEventsOptions, useLiveEvents } from "../../events/live-events.ts";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { newCorridorEvent } from "../../tak/corridors/events.ts";
import { type TakItem, toChange } from "../../tak/cot.ts";
import { useCallsign } from "../../tak/identity.ts";
import { mgrsAt } from "../../tak/mgrs.ts";
import { NO_SETUP } from "../drone-desk/board/setup.ts";
import { row, task, team } from "../drone-shared/fixtures.ts";
import { applyResourceChanges, runAction } from "../drone-shared/run.ts";
import { renderView } from "../drone-shared/testing.tsx";
import type { TakTask } from "../drone-shared/uavops.ts";
import { type UavopsReading, useUavops, useUavopsReading } from "../drone-shared/useUavops.ts";
import DroneAssignView from "./View.tsx";

const search = vi.hoisted(() => ({
  event: undefined as string | undefined,
  tak: undefined as string | undefined,
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => search }),
}));
vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({ BL_TAG: "-BL", useCallsign: vi.fn() }));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("../drone-shared/useUavops.ts", () => ({
  NO_TAK_TASKS: [],
  useUavops: vi.fn(),
  useUavopsReading: vi.fn(),
}));
// The actions have their own test (`TakRequestActions.test.tsx`): here only where they show.
vi.mock("../drone-shared/TakRequestActions.tsx", () => ({
  TakRequestActions: ({ request }: { request: { id: string } }) => `ACTIONS ${request.id}`,
}));
vi.mock("../drone-shared/run.ts", () => ({ runAction: vi.fn(), applyResourceChanges: vi.fn() }));

const mavic = row({ type: "form-drone", header: "Mavic 3T", data: { malli: "Mavic 3T" } });
const km10 = row({ type: "form-drone-spool", header: "10 km", data: { pituus_km: 10 } });
const stocked = (nimi: string, tila: string, kalusto: Record<string, number>) => {
  const t = team(nimi, tila, []);
  return { ...t, data: { ...(t.data as object), kalusto } };
};
const bravo = stocked("Bravo", "vapaa", { [mavic.eventId]: 3, [km10.eventId]: 2 });
const alfa = stocked("Alfa", "lennossa", { [mavic.eventId]: 5 });
// Not offered either: made unavailable (now, or as an older lepo), or on a task.
const others = [
  stocked("Charlie", "ei käytettävissä", { [mavic.eventId]: 1 }),
  stocked("Delta", "lepo", {}),
  stocked("Echo", "tehtävällä", {}),
];
const ref = (e: EventResponse) => ({ eventId: e.eventId, label: e.header });
const k1 = row({ type: "form-corridor-slot", header: "K1 · 60 m", data: { tila: "Vapaa" } });
const k2 = row({ type: "form-corridor-slot", header: "K2 · 80 m", data: { tila: "Varattu" } });
// Another Bravo task not yet reported still holds one Mavic (an older record's state).
const earlier = task({
  tila: "Lennossa",
  tiimi: ref(bravo),
  kalusto: [{ eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 1 }],
});
let rows: EventResponse[] = [];

beforeEach(() => {
  vi.mocked(useCallsign).mockReturnValue("TOC-1");
  vi.mocked(useOpendefencePlugins).mockReturnValue(false);
  vi.mocked(useUavops).mockReturnValue([]);
  vi.mocked(useUavopsReading).mockReset();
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
  search.tak = undefined;
});

const open = async (selected: EventResponse | undefined) => {
  search.event = selected?.eventId;
  rows = [mavic, km10, bravo, alfa, ...others, earlier, k1, k2, ...(selected ? [selected] : [])];
  const view = await renderView(<DroneAssignView />);
  cleanups.push(view.unmount);
  return view;
};

const request = (over: Record<string, unknown> = {}) =>
  task(
    {
      tila: "Pyyntö",
      tehtavatyyppi: "Tiedustele",
      prioriteetti: "kiireellinen",
      kohde: "35vlg8543272291",
      tot: "2026-12-20T17:45:00.000Z",
      ...over,
    },
    { eventTime: "2026-12-20T17:30:00.000Z" },
  );

test("without a selection it asks for one", async () => {
  const view = await open(undefined);
  expect(view.text()).toContain("Ei valittua tehtävää");
});

test("the selected task opens with its header, target and time on target", async () => {
  const view = await open(request());
  expect(view.text()).toContain("Tiedustelu B");
  expect(view.text()).toContain("Kiireellinen");
  expect(view.text()).toContain("Tiedustele · ");
  expect(view.text()).toContain("35VLG 85432 72291");
  expect(view.text()).toContain("Time on Target");
  // Only Vapaa teams are offered; the team picks its gear later.
  const picker = view.input("Tiimi");
  await view.click(picker);
  const list = document.getElementById(picker.getAttribute("aria-controls") ?? "");
  const options = [...(list?.querySelectorAll('[role="option"]') ?? [])].map((o) => o.textContent);
  expect(options).toEqual(["Bravo"]);
  // TOC does not see or pick the team's gear.
  expect(view.text()).not.toContain("Droonit");
  expect(view.text()).not.toContain("Muu kalusto");
  expect(view.text()).not.toContain("Tiimi valitsee");
  expect(document.querySelector('input[aria-label^="Määrä"]')).toBeNull();
  expect(view.button("Kohdista")).toBeTruthy();
  expect(view.button("Peru")).toBeTruthy();
});

test("a task sent without Kohde or Alkaa opens with dashes", async () => {
  const bare = task(
    { tila: "Pyyntö", tehtavatyyppi: "Valvo", prioriteetti: "normaali" },
    { eventTime: "2026-12-20T17:30:00.000Z", locationPoint: null },
  );
  const view = await open(bare);
  expect(view.text()).toContain("Kohde—");
  expect(view.text()).toContain("Koordinaatit (MGRS)—");
  expect(view.button("Kohdista")).toBeTruthy();
});

test("TOC sees the task's coordinates as the MGRS reference HQ's form showed", async () => {
  const at = { lat: 60.17, lng: 24.94 };
  const view = await open(
    task(
      { tila: "Pyyntö", tehtavatyyppi: "Valvo", kohde: "Sillan pohjoispää" },
      { locationPoint: at },
    ),
  );
  expect(view.text()).toContain("KohdeSillan pohjoispää");
  expect(view.text()).toContain(`Koordinaatit (MGRS)${mgrsAt(at)}`);
  expect(mgrsAt(at)).toMatch(/^35VLG \d{5} \d{5}$/);
});

test("a task from the Tilaa Form shows its free-text Kohde and typed times", async () => {
  const typed = task(
    {
      tila: "Pyyntö",
      tehtavatyyppi: "Valvo",
      prioriteetti: "normaali",
      kohde: "Mäen takana",
      alkaa: "14:30",
      paattyy: "15:00",
      tot: "14:45",
    },
    { eventTime: null },
  );
  const view = await open(typed);
  expect(view.text()).toContain("KohdeMäen takana");
  expect(view.text()).toContain("Valvo · 14:30–15:00");
  expect(view.text()).toContain("Time on Target14:45");
  const garbage = task(
    { tila: "Pyyntö", tehtavatyyppi: "Valvo", alkaa: "aamulla", tot: "??" },
    { eventTime: null },
  );
  view.unmount();
  const again = await open(garbage);
  expect(again.text()).toContain("Valvo · aamulla");
  expect(again.text()).toContain("Time on Target??");
  expect(again.text()).not.toContain("Invalid");
});

test("Peru opens the reason dialog and refuses an empty reason", async () => {
  const view = await open(request());
  await view.click(view.button("Peru"));
  expect(view.text()).toContain("Syy");
  await view.click(view.button("Peru tehtävä"));
  expect(view.text()).toContain("Pakollinen");
  expect(runAction).not.toHaveBeenCalled();
  await view.type(view.input("Syy"), "Sää");
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  await view.click(view.button("Peru tehtävä"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual({
    kind: "cancel",
    reason: "Sää",
    menetetty: [],
  });
});

test("Kohdista needs only a team; it sends no gear", async () => {
  const empty = await open(request());
  await empty.click(empty.button("Kohdista"));
  expect(empty.text()).toContain("Pakollinen");
  expect(runAction).not.toHaveBeenCalled();
  empty.unmount();
  cleanups.pop();

  const view = await open(request({ tiimi: ref(bravo) }));
  expect(document.querySelector("table")).toBeNull();
  const failed = [
    { ...ref(bravo), kind: "claim" as const, tila: "tehtävällä" as const, task: ref(bravo) },
  ];
  vi.mocked(runAction).mockResolvedValue({ kind: "partial", failed });
  vi.mocked(applyResourceChanges).mockResolvedValue([]);
  await view.click(view.button("Kohdista"));
  expect(view.text()).not.toContain("Valitse vähintään yksi drooni");
  const sent = vi.mocked(runAction).mock.calls[0]?.[1];
  expect(sent).toMatchObject({ kind: "assign", tiimi: ref(bravo) });
  expect(sent).not.toHaveProperty("kalusto");
  expect(view.text()).toContain("Resurssin tila ei päivittynyt");
  expect(view.text()).toContain("Bravo → Tehtävällä");
  await view.click(view.button("Yritä uudelleen"));
  expect(applyResourceChanges).toHaveBeenCalledWith(failed);
  expect(view.text()).not.toContain("Resurssin tila ei päivittynyt");
});

test("Huomio tiimille is a multi-line field that takes a long note", async () => {
  const view = await open(request({ tiimi: ref(bravo) }));
  const field = view.input("Huomio tiimille");
  expect(field).toBeInstanceOf(HTMLTextAreaElement);
  const note = `Lähestykää etelästä.\nVarokaa voimalinjaa.\n${"x".repeat(400)}`;
  await view.type(field, note);
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  await view.click(view.button("Kohdista"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toMatchObject({ kind: "assign", huomio: note });
});

test("a refusal is shown", async () => {
  vi.mocked(runAction).mockResolvedValue({
    kind: "refused",
    message: "Tehtävää muutettiin toisaalla. Tarkista ja yritä uudelleen.",
    failed: [],
  });
  const view = await open(request({ tiimi: ref(bravo) }));
  await view.click(view.button("Kohdista"));
  expect(view.text()).toContain("Tehtävää muutettiin toisaalla");
});

test("buttons show only in their statuses, and wait for the callsign", async () => {
  const flying = await open(
    request({
      tila: "Lennossa",
      tiimi: ref(bravo),
      kalusto: [{ eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 2 }],
    }),
  );
  expect(flying.button("Kohdista")).toBeUndefined();
  expect(flying.button("Peru")).toBeUndefined();
  expect(flying.input("Tiimi").disabled).toBe(true);
  // The team's gear is not TOC's: no Droonit row, even once picked.
  expect(flying.text()).not.toContain("Droonit");
  flying.unmount();
  cleanups.pop();

  const assigned = await open(request({ tila: "Kohdistettu", tiimi: ref(bravo) }));
  expect(assigned.button("Kohdista")).toBeUndefined();
  expect(assigned.button("Peru")).toBeTruthy();
  expect(assigned.text()).not.toContain("Tiimi valitsee");
  assigned.unmount();
  cleanups.pop();

  vi.mocked(useCallsign).mockReturnValue(undefined);
  const loading = await open(request());
  expect(loading.button("Kohdista")?.disabled).toBe(true);
  expect(loading.button("Peru")?.disabled).toBe(true);
});

const takMission: TakTask = {
  uid: "uavops.1",
  source: "mission",
  title: "Panssari",
  kind: "Vaikuttaminen",
  priority: "Kiireellinen",
  urgent: true,
  state: "Hyväksytty",
  target: "35VLG 85000 72000",
  asker: "FOO 1",
  team: "2R/1J",
  start: Date.parse("2026-12-20T17:00:00Z"),
  end: Date.parse("2026-12-20T18:00:00Z"),
  at: Date.parse("2026-12-20T17:00:00Z"),
};

test("a TAK mission selected by its uid shows its facts, and nothing to act on", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavops).mockReturnValue([takMission]);
  search.tak = "uavops.1";
  const view = await open(undefined);
  const text = view.text();
  for (const fact of [
    "TAK",
    "Panssari",
    "Kiireellinen",
    "UAVOps-tehtävä",
    "Hyväksytty",
    "35VLG 85000 72000",
    "Vaikuttaminen",
    "FOO 1",
    "2R/1J",
  ])
    expect(text).toContain(fact);
  expect(text).toMatch(/Aikaikkuna\d\d:\d\d–\d\d:\d\d/);
  expect(text).not.toContain("ACTIONS");
  expect(document.querySelectorAll("button")).toHaveLength(0);
});

test("a TAK request selected by its uid shows HQ's actions, and the unit an assignment gave it", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavops).mockReturnValue([
    {
      ...takMission,
      uid: "odmain-req-r1",
      source: "request",
      state: "Kohdistettu: 1K/1J/2R",
      request: { id: "r1", declinable: true, answers: [] },
    },
  ]);
  search.tak = "odmain-req-r1";
  const view = await open(undefined);
  expect(view.text()).toContain("UAVOps-pyyntö");
  expect(view.text()).toContain("Kohdistettu: 1K/1J/2R");
  expect(view.text()).toContain("ACTIONS r1");
});

test("a TAK uid that is no UAVOps item, or the support off, is no selection", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavops).mockReturnValue([takMission]);
  search.tak = "ANDROID-somebody";
  let view = await open(undefined);
  expect(view.text()).toContain("Ei valittua tehtävää");
  view.unmount();
  cleanups.pop();

  vi.mocked(useOpendefencePlugins).mockReturnValue(false);
  search.tak = "uavops.1";
  view = await open(undefined);
  expect(view.text()).toContain("Ei valittua tehtävää");
  expect(view.text()).not.toContain("Panssari");
});

test("a selected event wins over a TAK selection", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavops).mockReturnValue([takMission]);
  search.tak = "uavops.1";
  const view = await open(request());
  expect(view.text()).not.toContain("Toiminnot tulevat");
  expect(view.button("Kohdista")).toBeTruthy();
});

const nowS = Math.floor(Date.now() / 1000);
let drawnCount = 0;
const drawn = (name: string, t0: number, t1: number, hgt?: number): TakItem => {
  drawnCount++;
  const change = toChange(
    newCorridorEvent(
      { name, type: "air", unit: "k", t0, t1, hgt },
      [
        [22, 60],
        [23, 60],
        [23, 61],
        [22, 61],
      ],
      { uid: "me", callsign: "HQ" },
      "1K",
      Date.now(),
      `uavops.cor.${drawnCount.toString(16).padStart(32, "0")}`,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected a corridor");
  return change.item;
};
const pohjoinen = drawn("Pohjoinen", nowS - 600, nowS + 3600, 60);
const etela = drawn("Etelä", nowS + 600, nowS + 7200);
const vanha = drawn("Vanha", nowS - 7200, nowS - 60);
const reading = (corridors: TakItem[]) =>
  ({
    shown: { read: { corridors } },
    setup: NO_SETUP,
    now: Date.now(),
  }) as unknown as UavopsReading;

/** The Käytävä list as shown: group headings and options in order. */
const corridorList = async (view: Awaited<ReturnType<typeof open>>) => {
  const picker = view.input("Käytävä");
  await view.click(picker);
  const list = document.getElementById(picker.getAttribute("aria-controls") ?? "");
  return [...(list?.querySelectorAll('[class*="groupLabel"], [role="option"]') ?? [])].map(
    (o) => o.textContent,
  );
};

test("Käytävä offers TAK's open and upcoming air corridors, then BattleLog's free slots", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavopsReading).mockReturnValue(reading([pohjoinen, etela, vanha]));
  const view = await open(request());
  expect(await corridorList(view)).toEqual([
    "TAK",
    "Pohjoinen · 60 m",
    "Etelä (tuleva)",
    "BattleLog",
    "K1 · 60 m",
  ]);
});

test("an upcoming TAK corridor is picked by its label without the marker", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavopsReading).mockReturnValue(reading([etela]));
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  const view = await open(request({ tiimi: ref(bravo) }));
  await view.choose(view.input("Käytävä"), "Etelä (tuleva)");
  expect(view.input("Käytävä").value).toBe("Etelä (tuleva)");
  await view.click(view.button("Kohdista"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toMatchObject({
    kaytava: { uid: etela.uid, label: "Etelä" },
  });
});

test("a TAK corridor saves its uid and label; a typed one its event id, as before", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavopsReading).mockReturnValue(reading([pohjoinen]));
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  const view = await open(request({ tiimi: ref(bravo) }));
  await view.choose(view.input("Käytävä"), "Pohjoinen · 60 m");
  await view.click(view.button("Kohdista"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toMatchObject({
    kind: "assign",
    kaytava: { uid: pohjoinen.uid, label: "Pohjoinen · 60 m" },
  });
  await view.choose(view.input("Käytävä"), "K1 · 60 m");
  await view.click(view.button("Kohdista"));
  expect(vi.mocked(runAction).mock.calls[1]?.[1]).toMatchObject({
    kind: "assign",
    kaytava: { eventId: k1.eventId, label: "K1 · 60 m" },
  });
});

test("without the plugins support only BattleLog's slots, and TAK is never read", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(false);
  const view = await open(request());
  expect(await corridorList(view)).toEqual(["BattleLog", "K1 · 60 m"]);
  expect(useUavopsReading).not.toHaveBeenCalled();
});

test("with TAK out of reach, only BattleLog's slots, and no error", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavopsReading).mockReturnValue(null);
  const view = await open(request());
  expect(await corridorList(view)).toEqual(["BattleLog", "K1 · 60 m"]);
});

test("a TAK corridor already picked stays shown after it has ended", async () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavopsReading).mockReturnValue(reading([vanha]));
  const view = await open(
    request({
      tila: "Kohdistettu",
      tiimi: ref(bravo),
      kaytava: { uid: vanha.uid, label: "Vanha" },
    }),
  );
  expect(view.input("Käytävä").value).toBe("Vanha");
});

const pg7 = row({ type: "form-drone-munition", header: "PG-7", data: {} });
const readyTask = () =>
  task({
    tila: "Valmis lähtöön",
    tiimi: ref(bravo),
    kalusto: [
      { eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 2 },
      { eventId: pg7.eventId, label: "PG-7", tyyppi: "form-drone-munition", maara: 3 },
    ],
  });
const lostInput = (label: string) =>
  document.querySelector<HTMLInputElement>(`input[aria-label="Menetetty: ${label}"]`)!;

test("Peru before take-off asks what of the gear was lost, all starting at none", async () => {
  const view = await open(readyTask());
  await view.click(view.button("Peru"));
  expect(view.text()).toContain("Menetetty kalusto");
  expect(lostInput("Mavic 3T").value).toBe("0");
  expect(lostInput("PG-7").value).toBe("0");
  await view.type(view.input("Syy"), "Kaatui lähdössä");
  // More than the task took is refused.
  await view.type(lostInput("Mavic 3T"), "3");
  await view.click(view.button("Peru tehtävä"));
  expect(view.text()).toContain("Enintään 2");
  expect(runAction).not.toHaveBeenCalled();
  await view.type(lostInput("Mavic 3T"), "1");
  vi.mocked(runAction).mockResolvedValue({ kind: "done" });
  await view.click(view.button("Peru tehtävä"));
  expect(vi.mocked(runAction).mock.calls[0]?.[1]).toEqual({
    kind: "cancel",
    reason: "Kaatui lähdössä",
    menetetty: [{ eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 1 }],
  });
});

test("a refused cancel says why in the dialog", async () => {
  vi.mocked(runAction).mockResolvedValue({
    kind: "refused",
    message: "Bravo: kalusto muuttui toisaalla. Tarkista tiimin kalusto ja raportoi uudelleen.",
    failed: [],
  });
  const view = await open(readyTask());
  await view.click(view.button("Peru"));
  await view.type(view.input("Syy"), "Sää");
  await view.click(view.button("Peru tehtävä"));
  expect(document.querySelector(".mantine-Modal-body")?.textContent).toContain(
    "kalusto muuttui toisaalla",
  );
});

test("a task without gear asks nothing lost; an ended task shows what was lost", async () => {
  const view = await open(request());
  await view.click(view.button("Peru"));
  expect(view.text()).not.toContain("Menetetty kalusto");
  view.unmount();
  cleanups.pop();
  const ended = await open(
    task({
      tila: "Raportoitu",
      tiimi: ref(bravo),
      menetetty: [
        { eventId: mavic.eventId, label: "Mavic 3T", tyyppi: "form-drone", maara: 1 },
        { eventId: pg7.eventId, label: "PG-7", tyyppi: "form-drone-munition", maara: 3 },
      ],
    }),
  );
  expect(ended.text()).toContain("Menetetty: 1 × Mavic 3T, 3 × PG-7");
});
