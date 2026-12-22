import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { EventResponse } from "../api.ts";
import { matchesEventFilter } from "../event-binding/filter.ts";
import { queryFilter } from "../event-binding/query.ts";
import { TASK_STATUSES, TASK_TYPE } from "../widgets/drone-shared/model.ts";
import { defaultFilters, matchesFilter } from "../widgets/eventtable/table.ts";
import type { EventTableConfig } from "../widgets/eventtable/widget.ts";
import type { ChildWidget } from "./registry.ts";
import { validateWidgetConfig } from "./registry.ts";

// The Pair's Taajuushallinta is a generic Event table: a fixed, read-only list
// of the tasks in flight or about to be, with their teams and frequencies.
const read = (file: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../server/templates/${file}`, import.meta.url), "utf8"),
  ) as { widgets: (ChildWidget & { layout?: unknown })[] };
const toteuta = read("drone-3-toteuta-pair.json");
const tilaa = read("drone-1-tilaa-hq.json");

const tableConfig = (template: { widgets: ChildWidget[] }, id: string): EventTableConfig => {
  const widget = template.widgets.find((w) => w.id === id);
  expect(widget?.type).toBe("eventtable");
  const parsed = validateWidgetConfig("eventtable", widget?.config);
  if (!parsed.ok) throw new Error(`${id} does not validate`);
  return parsed.value as EventTableConfig;
};
const table = tableConfig(toteuta, "taajuushallinta");

const task = (data: Record<string, unknown>): EventResponse => ({
  id: "v1",
  eventId: "task-1",
  createdBy: "HQ-1",
  updatedBy: null,
  createdAt: "2026-12-20T12:00:00.000Z",
  header: "Silta 3",
  eventTime: null,
  tags: ["tilaaja-hq"],
  hcoeDomains: null,
  admiraltyReliability: null,
  admiraltyAccuracy: null,
  location: null,
  locationPoint: null,
  inputSource: null,
  sourceUri: null,
  type: TASK_TYPE,
  data,
  diaryNumber: null,
});

/** Whether the table lists the task, by its query and its fixed column filters. */
const listed = (event: EventResponse): boolean => {
  const filter = queryFilter(table);
  if (!filter || !matchesEventFilter(event, filter)) return false;
  const filters = defaultFilters(table.columns);
  return table.columns.every((col) => {
    if (col.source !== "data") return true;
    const value = (event.data as Record<string, unknown>)[col.field];
    return matchesFilter({ state: "ok", value: value as string }, col.kind, filters[col.id], "");
  });
};

test("Taajuushallinta keeps its place, size and title", () => {
  const widget = toteuta.widgets.find((w) => w.id === "taajuushallinta");
  expect(widget?.layout).toEqual({ h: 10, w: 16, x: 32, y: 14 });
  expect(table.title).toBe("Taajuushallinta");
});

test("it lists only the tasks that are Kohdistettu, Valmis lähtöön or Lennossa", () => {
  const shown = TASK_STATUSES.filter((tila) => listed(task({ tila })));
  expect(shown).toEqual(["Kohdistettu", "Valmis lähtöön", "Lennossa"]);
  expect(listed({ ...task({ tila: "Lennossa" }), type: "drone-team" })).toBe(false);
});

test("it shows the task, its team, both frequencies and its status", () => {
  expect(table.columns.map((c) => [c.label, c.source, c.source === "data" ? c.field : ""])).toEqual(
    [
      ["Tehtävä", "header", ""],
      ["Tiimi", "data", "tiimi"],
      ["Ohjaus", "data", "ohjaustaajuus"],
      ["Video", "data", "videotaajuus"],
      ["Tila", "data", "tila"],
    ],
  );
  expect(table.sortBy).toBe("tiimi");
});

test("it is read-only and offers no filters", () => {
  expect(table.columns.every((c) => !c.editable)).toBe(true);
  expect(table.allowFiltering).toBe(false);
});

test("its statuses are coloured as in Tilaa's Omat tehtävät", () => {
  const colours = (t: EventTableConfig) =>
    Object.fromEntries(
      t.columns.find((c) => c.id === "tila")?.options.map((o) => [o.value, o.color]) ?? [],
    );
  const own = colours(tableConfig(tilaa, "omat-tehtavat"));
  const here = colours(table);
  expect(Object.keys(here)).toEqual(["Kohdistettu", "Valmis lähtöön", "Lennossa"]);
  for (const [value, color] of Object.entries(here)) expect(color).toBe(own[value]);
});
