// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../../api.ts";
import { type LiveEventsOptions, useLiveEvents } from "../../events/live-events.ts";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { useCallsign } from "../../tak/identity.ts";
import { task } from "../drone-shared/fixtures.ts";
import { renderView } from "../drone-shared/testing.tsx";
import type { TakTask } from "../drone-shared/uavops.ts";
import { useUavops } from "../drone-shared/useUavops.ts";
import DroneTasksView from "./View.tsx";
import type { DroneTasksConfig } from "./widget.ts";

const search = vi.hoisted(() => ({ event: undefined as string | undefined }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => search, useNavigate: () => navigate }),
}));
vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../tak/identity.ts", () => ({ useCallsign: vi.fn() }));
vi.mock("../../opendefence-plugins.ts", () => ({ useOpendefencePlugins: vi.fn() }));
vi.mock("../drone-shared/useUavops.ts", () => ({ NO_TAK_TASKS: [], useUavops: vi.fn() }));

const at = (hhmm: string) => `2026-12-20T${hhmm}:00.000Z`;
const sent = (header: string, hhmm: string, data: Record<string, unknown>, createdBy = "HQ-1") =>
  task(data, { header, eventTime: at(hhmm), createdBy });
let rows: EventResponse[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at("17:40")));
  vi.mocked(useCallsign).mockReturnValue("HQ-1");
  vi.mocked(useOpendefencePlugins).mockReturnValue(false);
  vi.mocked(useUavops).mockReturnValue([]);
  vi.mocked(useLiveEvents).mockImplementation(({ match }: LiveEventsOptions = {}) => ({
    events: rows.filter((r) => match?.(r) ?? true),
    failed: false,
    arrived: new Set(),
  }));
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  navigate.mockReset();
  search.event = undefined;
  vi.useRealTimers();
});

const open = async (config: DroneTasksConfig) => {
  const view = await renderView(
    <DroneTasksView
      instanceId="t"
      config={config}
      editMode={false}
      onConfigure={() => {}}
      updateConfig={() => {}}
    />,
  );
  cleanups.push(view.unmount);
  return view;
};
const bodyRows = () => [...document.querySelectorAll("tbody tr")];
const cells = (tr: Element) => [...tr.querySelectorAll("td")].map((td) => td.textContent);

const normal = sent("Uusi", "17:02", {
  tila: "Pyyntö",
  tehtavatyyppi: "Valvo",
  prioriteetti: "normaali",
  kohde: "35VLG8121070455",
});
const urgent = sent("Tiedustelu B", "17:34", {
  tila: "Pyyntö",
  tehtavatyyppi: "Tiedustele",
  prioriteetti: "kiireellinen",
  kohde: "35VLG8543272291",
  alkaa: at("17:30"),
  tot: at("17:45"),
});

test("the queue lists requests, urgent first, with target, start, TOT and wait", async () => {
  rows = [normal, urgent, sent("Vanha", "16:00", { tila: "Kohdistettu" })];
  await open({ mode: "queue", waitMinutes: 30 });
  const [first, second] = bodyRows();
  expect(bodyRows()).toHaveLength(2);
  const [name, target, start, tot, waited] = cells(first!);
  expect(name).toBe("Tiedustelu BTiedustele · Kiireellinen");
  expect(target).toBe("35VLG 85432 72291");
  expect(start).toMatch(/^\d\d:\d\d$/);
  expect(tot).toMatch(/^\d\d:\d\d$/);
  expect(waited).toBe("6 min");
  // Without Alkaa, an older task starts at its event time.
  const [oldName, oldTarget, oldStart, oldTot, oldWait] = cells(second!);
  expect([oldName, oldTarget, oldTot, oldWait]).toEqual([
    "UusiValvo · Normaali",
    "35VLG 81210 70455",
    "—",
    "38 min",
  ]);
  expect(oldStart).toMatch(/^\d\d:\d\d$/);
});

test("a task sent with only Tehtävä and name lists with a dash for its target", async () => {
  const bare = task(
    { tila: "Pyyntö", tehtavatyyppi: "Valvo", prioriteetti: "normaali" },
    { header: "Ei kohdetta", eventTime: at("17:30"), createdBy: "HQ-1", locationPoint: null },
  );
  rows = [bare];
  await open({ mode: "queue", waitMinutes: 30 });
  const [name, target, start, tot] = cells(bodyRows()[0]!);
  expect([name, target, tot]).toEqual(["Ei kohdettaValvo · Normaali", "—", "—"]);
  // No Alkaa: it starts when sent.
  expect(start).toMatch(/^\d\d:\d\d$/);
});

test("a task from the Tilaa Form shows its typed times and free-text Kohde; garbage as typed", async () => {
  // The Form sets no event time and stores the times as typed.
  const form = (header: string, data: Record<string, unknown>) =>
    task(
      { tila: "Pyyntö", tehtavatyyppi: "Valvo", prioriteetti: "normaali", ...data },
      { header, eventTime: null, createdAt: at("17:20"), createdBy: "HQ-1" },
    );
  rows = [
    form("Typed", { kohde: "Mäen takana", alkaa: "14:30", tot: "1445" }),
    form("Garbage", { alkaa: "aamulla", tot: "kun ehtii" }),
  ];
  await open({ mode: "queue", waitMinutes: 30 });
  const byName = Object.fromEntries(bodyRows().map((tr) => [cells(tr)[0], cells(tr)]));
  const [, target, start, tot, waited] = byName["TypedValvo · Normaali"]!;
  expect([target, start, tot, waited]).toEqual(["Mäen takana", "14:30", "14:45", "20 min"]);
  const [, , garbageStart, garbageTot] = byName["GarbageValvo · Normaali"]!;
  expect([garbageStart, garbageTot]).toEqual(["aamulla", "kun ehtii"]);
  expect(document.body.textContent).not.toContain("Invalid");
});

test("a row click selects the task on the dashboard; the selected row is highlighted", async () => {
  rows = [normal, urgent];
  search.event = normal.eventId;
  const view = await open({ mode: "queue", waitMinutes: 30 });
  const [first, second] = bodyRows();
  expect(second?.getAttribute("aria-selected")).toBe("true");
  expect(first?.getAttribute("aria-selected")).toBe("false");
  await view.click(first as HTMLElement);
  const call = navigate.mock.calls[0]![0] as { search: (p: object) => object; replace: boolean };
  expect(call.replace).toBe(true);
  expect(call.search({ tak: "x" })).toEqual({ tak: "x", event: urgent.eventId });
});

test("an empty queue says so", async () => {
  rows = [];
  const view = await open({ mode: "queue", waitMinutes: 30 });
  expect(view.text()).toContain("Jono on tyhjä");
});

test("own tasks: chips with counts switch the list; long waits are yellow", async () => {
  const tiimi = { eventId: "t", label: "Alfa" };
  rows = [
    sent("Valvo", "17:28", { tila: "Lennossa", tiimi }),
    sent("Etsi", "17:02", { tila: "Pyyntö" }),
    sent("Uusi", "17:30", { tila: "Pyyntö" }),
    sent("Tiedustele", "16:00", { tila: "Raportoitu", tiimi }),
    sent("Peruttu", "16:00", { tila: "Peruttu" }),
    sent("Muiden", "17:00", { tila: "Lennossa" }, "HQ-2"),
  ];
  const view = await open({ mode: "own", waitMinutes: 30 });
  expect(view.button("Aktiiviset 1")?.getAttribute("aria-pressed")).toBe("true");
  expect(view.button("Odottaa 2")).toBeTruthy();
  expect(view.button("Valmiit 1")).toBeTruthy();
  expect(bodyRows().map(cells)).toEqual([["Valvo", "Lennossa", "Alfa", "12 min"]]);

  await view.click(view.button("Odottaa 2"));
  expect(bodyRows().map(cells)).toEqual([
    ["Uusi", "Pyyntö", "—", "10 min"],
    ["Etsi", "Pyyntö", "—", "38 min"],
  ]);
  // happy-dom drops colour variables from styles: a long wait is the bold (warning) one.
  const ages = bodyRows().map((r) => r.querySelector("td:last-child span"));
  expect(ages[0]).toBeNull();
  expect(ages[1]?.getAttribute("style")).toContain("font-weight: 700");

  await view.click(view.button("Valmiit 1"));
  expect(bodyRows().map(cells)).toEqual([["Tiedustele", "Raportoitu", "Alfa", "1 h"]]);
});

test("own tasks follow the configured threshold", async () => {
  rows = [sent("Uusi", "17:30", { tila: "Pyyntö" })];
  const view = await open({ mode: "own", waitMinutes: 5 });
  await view.click(view.button("Odottaa 1"));
  const age = bodyRows()[0]?.querySelector("td:last-child span");
  expect(age?.getAttribute("style")).toContain("font-weight: 700");
});

test("own tasks without a callsign say so", async () => {
  vi.mocked(useCallsign).mockReturnValue(null);
  rows = [];
  const view = await open({ mode: "own", waitMinutes: 30 });
  expect(view.text()).toContain("Ei käyttäjää");
});

// UAVOps items read from TAK.
const takRequest: TakTask = {
  uid: "odmain-req-a",
  source: "request",
  title: "Panssari",
  kind: "Vaikuttaminen",
  priority: "Kiireellinen",
  urgent: true,
  state: "Pyyntö",
  target: "35VLG 85000 72000",
  asker: "FOO 1",
  askedAt: Date.parse(at("17:20")),
  end: Date.parse(at("19:20")),
  at: Date.parse(at("17:20")),
};
const takMission: TakTask = {
  uid: "uavops.1",
  source: "mission",
  title: "Tiedustelu 4",
  kind: "Tiedustelu",
  priority: "Normaali",
  urgent: false,
  state: "Lennossa",
  team: "2R/1J",
  start: Date.parse(at("17:00")),
  end: Date.parse(at("18:00")),
  at: Date.parse(at("17:00")),
};
const withTak = () => {
  vi.mocked(useOpendefencePlugins).mockReturnValue(true);
  vi.mocked(useUavops).mockReturnValue([takRequest, takMission]);
};
const badged = () => bodyRows().filter((r) => r.textContent?.startsWith("TAK"));

test("the queue lists TAK's requests and missions among the tasks, marked TAK", async () => {
  withTak();
  rows = [normal, urgent];
  await open({ mode: "queue", waitMinutes: 30 });
  expect(bodyRows().map((r) => cells(r)[0])).toEqual([
    "TAKPanssariVaikuttaminen · Pyyntö · Kiireellinen",
    "Tiedustelu BTiedustele · Kiireellinen",
    "TAKTiedustelu 4Tiedustelu · Lennossa · Normaali",
    "UusiValvo · Normaali",
  ]);
  const [request, mission] = badged();
  expect(cells(request!).slice(1)).toEqual(["35VLG 85000 72000", "—", "—", "20 min"]);
  const [, target, start, tot, waited] = cells(mission!);
  expect([target, tot, waited]).toEqual(["—", "—", "—"]);
  expect(start).toMatch(/^\d\d:\d\d$/);
});

test("a TAK row selects its uid on the dashboard, not an event", async () => {
  withTak();
  rows = [normal];
  const view = await open({ mode: "queue", waitMinutes: 30 });
  await view.click(badged()[1] as HTMLElement);
  const call = navigate.mock.calls[0]![0] as { search: (p: object) => object };
  expect(call.search({ event: normal.eventId })).toEqual({ event: undefined, tak: "uavops.1" });
});

test("the selected TAK row is highlighted while no event is selected", async () => {
  withTak();
  rows = [];
  const selection = search as { event?: string; tak?: string };
  selection.tak = "uavops.1";
  await open({ mode: "queue", waitMinutes: 30 });
  expect(badged().map((r) => r.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  selection.tak = undefined;
});

test("HQ's Aktiiviset holds TAK's items too", async () => {
  withTak();
  rows = [sent("Valvo", "17:28", { tila: "Lennossa", tiimi: { eventId: "t", label: "Alfa" } })];
  const view = await open({ mode: "own", waitMinutes: 30 });
  expect(view.button("Aktiiviset 3")).toBeTruthy();
  expect(bodyRows().map(cells)).toEqual([
    ["Valvo", "Lennossa", "Alfa", "12 min"],
    ["TAKPanssari", "Pyyntö", "—", "20 min"],
    ["TAKTiedustelu 4", "Lennossa", "2R/1J", "—"],
  ]);
  await view.click(view.button("Odottaa 0"));
  expect(badged()).toEqual([]);
});

test("with the OpenDefence plugins support off, TAK is not asked and no TAK row shows", async () => {
  vi.mocked(useUavops).mockClear().mockReturnValue([takRequest, takMission]);
  for (const plugins of [false, null, undefined]) {
    vi.mocked(useOpendefencePlugins).mockReturnValue(plugins);
    rows = [normal];
    await open({ mode: "queue", waitMinutes: 30 });
    expect(badged()).toEqual([]);
    expect(bodyRows()).toHaveLength(1);
    cleanups.splice(0).forEach((c) => c());
  }
  rows = [];
  const view = await open({ mode: "queue", waitMinutes: 30 });
  expect(view.text()).toContain("Jono on tyhjä");
  expect(useUavops).not.toHaveBeenCalled();
});

test("a UAVOps mission's record is in every HQ's Valmiit, marked UAVOps; its duplicate is not", async () => {
  const copy = (who: string, kopioitu: string) =>
    sent(
      "Bunkkeri",
      "15:00",
      {
        tila: "Raportoitu",
        tiimi: { eventId: "t", label: "Alfa" },
        lahde: "UAVOps",
        tak: { uid: "uavops.1", cotType: "b-m-r", observedAt: at("16:30") },
        uavops: { kopioitu },
      },
      who,
    );
  rows = [
    sent("Tiedustele", "16:00", { tila: "Raportoitu" }),
    copy("TOC-1", at("16:31")),
    copy("HQ-2", at("16:32")),
    sent("Muiden", "16:00", { tila: "Raportoitu" }, "HQ-2"),
  ];
  const view = await open({ mode: "own", waitMinutes: 30 });
  await view.click(view.button("Valmiit 2"));
  expect(bodyRows().map(cells)).toEqual([
    ["Tiedustele", "Raportoitu", "—", "1 h"],
    ["UAVOpsBunkkeri", "Raportoitu", "Alfa", "2 h"],
  ]);
});
