import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { EventResponse } from "../api.ts";
import { matchesEventFilter } from "../event-binding/filter.ts";
import { queryFilter } from "../event-binding/query.ts";
import { readMgrs } from "../tak/mgrs.ts";
import { TASK_KINDS, TASK_TYPE, taskStatus } from "../widgets/drone-shared/model.ts";
import { taskLater, taskStart, taskTimeRange, timeText } from "../widgets/drone-shared/times.ts";
import { type Action, transition } from "../widgets/drone-shared/workflow.ts";
import { queueRows } from "../widgets/drone-tasks/tasks.ts";
import type { EventTableConfig } from "../widgets/eventtable/widget.ts";
import type { FeedConfig } from "../widgets/feed/widget.ts";
import {
  buildEvent,
  type FormConfig,
  type FormEventPayload,
  invalidMgrs,
  isMgrsField,
  missingRequired,
} from "../widgets/form/widget.ts";
import type { ChildWidget } from "./registry.ts";
import { validateWidgetConfig } from "./registry.ts";

// The HQ Tilaa dashboard sends tasks with the generic Form and lists them with
// an Event table and a Feed; the drone views of Resurssoi and Toteuta move them on. This
// checks the template's own configs against that workflow.
const template = JSON.parse(
  readFileSync(new URL("../../../server/templates/drone-1-tilaa-hq.json", import.meta.url), "utf8"),
) as { widgets: ChildWidget[] };

const config = <T>(id: string, type: string): T => {
  const widget = template.widgets.find((w) => w.id === id);
  expect(widget?.type).toBe(type);
  const parsed = validateWidgetConfig(type, widget?.config);
  if (!parsed.ok) throw new Error(`${id} does not validate`);
  return parsed.value as T;
};
const form = config<FormConfig>("tehtava", "form");
const own = config<EventTableConfig>("omat-tehtavat", "eventtable");
const done = config<FeedConfig>("valmiit", "feed");

const fieldId = (key: string): string => {
  const f = form.fields.find(
    (f) => (f.kind === "data" && f.key === key) || (f.kind === "event" && f.field === key),
  );
  if (!f) throw new Error(`no field ${key}`);
  return f.id;
};

// What the server answers: a UUIDv7 id (12:00 UTC on 20.12.) and no event time.
const SENT = Date.UTC(2026, 11, 20, 12, 0);
const hex = SENT.toString(16).padStart(12, "0");
const ID = `${hex.slice(0, 8)}-${hex.slice(8)}-7000-8000-000000000001`;
const stored = (payload: FormEventPayload): EventResponse => ({
  id: ID,
  eventId: ID,
  createdBy: "HQ-1",
  updatedBy: null,
  createdAt: new Date(SENT).toISOString(),
  header: payload.header,
  eventTime: payload.eventTime ?? null,
  tags: payload.tags ?? null,
  hcoeDomains: null,
  admiraltyReliability: null,
  admiraltyAccuracy: null,
  location: null,
  locationPoint: payload.locationPoint ?? null,
  inputSource: null,
  sourceUri: null,
  type: payload.type,
  data: payload.data ?? null,
  diaryNumber: null,
});

const listedBy = (list: EventTableConfig | FeedConfig, event: EventResponse): boolean => {
  // The Event table's query is comma-separated text; the feed's filter is the arrays the server takes.
  const filter = typeof list.types === "string" ? queryFilter(list as EventTableConfig) : list;
  return !!filter && matchesEventFilter(event, filter as FeedConfig);
};

test("the form offers exactly the task kinds and priorities the drone views know", () => {
  const options = (key: string) =>
    form.fields.flatMap((f) => (f.kind === "data" && f.key === key ? f.options : []));
  expect(options("tehtavatyyppi")).toEqual([...TASK_KINDS]);
  expect(options("prioriteetti")).toEqual(["normaali", "kiireellinen"]);
});

test("an order with only Tehtävä and Tehtävänimi runs from Pyyntö to Raportoitu", () => {
  const minimal = { [fieldId("header")]: "Silta 3", [fieldId("tehtavatyyppi")]: "Valvo" };
  expect(missingRequired(form, minimal)).toEqual([]);
  expect(invalidMgrs(form, minimal)).toEqual([]);
  const payload = buildEvent(form, minimal);
  expect(payload).toEqual({
    header: "Silta 3",
    type: TASK_TYPE,
    tags: ["tilaaja-hq"],
    data: { tehtavatyyppi: "Valvo", tila: "Pyyntö" },
  });
  let task = stored(payload);
  // Sent: in Omat tehtävät and in Resurssoi's queue, not yet in Valmiit.
  expect(listedBy(own, task)).toBe(true);
  expect(queueRows([task])).toEqual([task]);
  expect(listedBy(done, task)).toBe(false);

  const team = { eventId: "team-1", label: "Bravo" };
  const actions: Action[] = [
    {
      kind: "assign",
      tiimi: team,
      kaytava: undefined,
      ohjaustaajuus: "",
      videotaajuus: "",
      huomio: "",
    },
    { kind: "ready", kalusto: [], ohjaustaajuus: "DH34", videotaajuus: "V12" },
    { kind: "launch" },
    { kind: "report", tulos: "Onnistunut", havainnot: "Silta ehjä" },
  ];
  let now = SENT;
  for (const action of actions) {
    now += 10 * 60_000;
    const next = transition(task, action, { by: "X-1", now: new Date(now) });
    if ("error" in next) throw new Error(`${action.kind}: ${next.error}`);
    task = {
      ...task,
      id: `v-${action.kind}`,
      createdAt: new Date(now).toISOString(),
      data: next.data,
    };
    expect(listedBy(own, task)).toBe(true);
  }
  expect(taskStatus(task)).toBe("Raportoitu");
  expect(queueRows([task])).toEqual([]);
  expect(listedBy(done, task)).toBe(true);
  expect(task.data).toMatchObject({ tiimi: team, tulos: "Onnistunut", havainnot: "Silta ehjä" });
  // Valmiit shows the columns the report step writes.
  const paths = done.columns.filter((c) => c.source === "data").map((c) => c.dataPath);
  for (const p of paths) expect(task.data).toHaveProperty(p.split("."));
  // Started when sent, though the later versions were made later.
  expect(taskStart(task)).toEqual({ at: new Date(SENT) });
});

test("Kohde is free text, and Koordinaatit take MGRS", () => {
  const kohde = form.fields.find((f) => f.id === fieldId("kohde"));
  expect(kohde).toMatchObject({ kind: "data", input: "text", label: "Kohde" });
  const coordinates = form.fields.find((f) => f.id === fieldId("locationPoint"));
  expect(coordinates && isMgrsField(coordinates)).toBe(true);
  expect(coordinates).toMatchObject({
    label: "Koordinaatit (MGRS)",
    description: "Kirjoita MGRS tai valitse kartalta, niin kohde näkyy kartoilla.",
  });
  // Free text in Kohde is fine; in Koordinaatit it is refused before sending.
  expect(invalidMgrs(form, { [fieldId("kohde")]: "sillan pohjoispää" })).toEqual([]);
  expect(invalidMgrs(form, { [fieldId("locationPoint")]: "sillan pohjoispää" })).toEqual([
    { id: fieldId("locationPoint"), label: "Koordinaatit (MGRS)" },
  ]);
});

test("an order with every field keeps Kohde as typed, places it at its MGRS, and keeps its typed times", () => {
  const values = {
    [fieldId("header")]: "Silta 4",
    [fieldId("tehtavatyyppi")]: "Tiedustele",
    [fieldId("prioriteetti")]: "kiireellinen",
    [fieldId("kohde")]: "Sillan pohjoispää",
    [fieldId("locationPoint")]: "35V LG 85432 72291",
    [fieldId("alkaa")]: "14:30",
    [fieldId("paattyy")]: "15:00",
    [fieldId("tot")]: "huomenna",
    [fieldId("ohje")]: "Tarkista silta",
  };
  expect(missingRequired(form, values)).toEqual([]);
  expect(invalidMgrs(form, values)).toEqual([]);
  const payload = buildEvent(form, values);
  expect(payload.locationPoint).toEqual(readMgrs("35VLG 85432 72291")?.point);
  expect(payload.locationPoint?.lat).toBeCloseTo(60.2, 1);
  expect(payload.data).toEqual({
    tila: "Pyyntö",
    tehtavatyyppi: "Tiedustele",
    prioriteetti: "kiireellinen",
    kohde: "Sillan pohjoispää",
    alkaa: "14:30",
    paattyy: "15:00",
    tot: "huomenna",
    ohje: "Tarkista silta",
  });
  const task = stored(payload);
  expect(taskTimeRange(task)).toBe("14:30–15:00");
  expect(timeText(taskLater(task, "tot"))).toBe("huomenna");
});
