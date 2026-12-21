import { expect, test } from "vitest";
import type { DashboardResponse } from "../api.ts";
import { type ChildWidget, registry, type WidgetDescriptor } from "./registry.ts";
import {
  exportFilename,
  forkWidgets,
  parseDashboardImport,
  templateEventsForWidgets,
  toExportJson,
  widgetEventPointers,
} from "./transfer.ts";

const L = { x: 0, y: 0, w: 4, h: 4 };

const dashboard: DashboardResponse = {
  id: "018f0000-0000-7000-8000-000000000001",
  name: "Recon North",
  description: "Northern sector — patrol reports and sensor status",
  isTemplate: false,
  widgets: [
    {
      id: "w1",
      type: "todo",
      config: { eventId: "018f0000-0000-7000-8000-0000000000aa" },
      layout: { x: 0, y: 0, w: 8, h: 8 },
    },
  ],
  templateEvents: [],
  version: "018f0000-0000-7000-8000-000000000002",
  createdBy: "CN=alice",
  updatedBy: null,
  createdAt: "2026-08-22T10:00:00.000Z",
  updatedAt: "2026-08-22T10:00:00.000Z",
};

test("export drops identity, history, and every widget's event pointer", () => {
  expect(JSON.parse(toExportJson(dashboard))).toEqual({
    name: "Recon North",
    description: dashboard.description,
    isTemplate: false,
    widgets: [{ ...dashboard.widgets[0], config: {} }],
  });
});

test("forkWidgets clears eventId so a copy starts its own chain", () => {
  const widgets = [
    { id: "a", type: "note", config: { eventId: "e1", title: "kept" }, layout: L },
    { id: "b", type: "clock", config: { tz: "UTC" }, layout: L },
    { id: "c", type: "todo", config: null, layout: L },
    { id: "d", type: "note", layout: L },
  ];
  expect(forkWidgets(widgets)).toEqual([
    { id: "a", type: "note", config: { title: "kept" }, layout: L },
    { id: "b", type: "clock", config: { tz: "UTC" }, layout: L },
    { id: "c", type: "todo", config: null, layout: L },
    { id: "d", type: "note", layout: L },
  ]);
  // The source must not be mutated: the caller still renders it.
  expect(widgets[0]?.config).toEqual({ eventId: "e1", title: "kept" });
});

test("widgetEventPointers finds document-backed widgets", () => {
  expect(
    widgetEventPointers([
      {
        id: "a",
        type: "note",
        config: { eventId: "018f0000-0000-7000-8000-0000000000aa", title: "kept" },
        layout: L,
      },
      { id: "b", type: "clock", config: { tz: "UTC" }, layout: L },
      { id: "c", type: "todo", config: { eventId: 42 }, layout: L },
      { id: "d", type: "table", config: null, layout: L },
    ]),
  ).toEqual([
    {
      widgetId: "a",
      widgetType: "note",
      eventId: "018f0000-0000-7000-8000-0000000000aa",
    },
  ]);
});

test("widgetEventPointers includes documents of widgets inside tabs", () => {
  const tabs = {
    id: "t",
    type: "tabs",
    config: {
      tabs: [
        { id: "n", type: "note", config: { eventId: "e1" } },
        { id: "c", type: "clock", config: { eventId: "ignored" } },
        null,
      ],
    },
    layout: L,
  };
  expect(widgetEventPointers([tabs])).toEqual([
    { widgetId: "n", widgetType: "note", eventId: "e1" },
  ]);
});

test("removing a widget or tab drops only its own starter document", () => {
  const snapshots = ["top", "removed", "kept"].map((widgetId) => ({
    widgetId,
    header: widgetId,
    type: "note",
    data: { text: widgetId },
  }));
  const tabs = {
    id: "tabs",
    type: "tabs",
    layout: L,
    config: { tabs: [{ id: "kept", type: "note", config: {} }] },
  };
  expect(templateEventsForWidgets([tabs], snapshots)).toEqual([snapshots[2]]);
  expect(templateEventsForWidgets([], snapshots)).toEqual([]);
});

test("starting fresh clears a linked document, leaving pointerless starters alone", () => {
  const linked = dashboard.widgets[0]!;
  const starter = { ...linked, id: "starter", config: {} };
  const previous = [linked, starter];
  const snapshots = previous.map(({ id }) => ({ widgetId: id, header: id, type: "todo" }));
  const fresh = [{ ...linked, config: {} }, starter];
  expect(templateEventsForWidgets(fresh, snapshots, previous)).toEqual([snapshots[1]]);
});

test("forkWidgets clears eventIds of widgets inside tabs", () => {
  const tabs = {
    id: "t",
    type: "tabs",
    config: { eventId: "e0", tabs: [{ id: "n", type: "note", config: { eventId: "e1" } }] },
    layout: L,
  };
  expect(forkWidgets([tabs])).toEqual([
    { ...tabs, config: { tabs: [{ id: "n", type: "note", config: {} }] } },
  ]);
  expect(tabs.config.tabs[0]?.config).toEqual({ eventId: "e1" });
});

test("child traversal goes through the descriptor, not the tabs type", () => {
  type Box = { items: ChildWidget[] };
  const box: WidgetDescriptor<Box> = {
    ...(registry.get("tabs") as WidgetDescriptor<Box>),
    type: "test-box",
    childWidgets: (config) => config.items,
    withChildWidgets: (config, items) => ({ ...config, items }),
  };
  const widgets = registry as Map<string, WidgetDescriptor>;
  widgets.set(box.type, box as WidgetDescriptor);
  try {
    const container = {
      id: "b",
      type: "test-box",
      config: { tabs: [], items: [{ id: "n", type: "note", config: { eventId: "e1" } }] },
      layout: L,
    };
    expect(widgetEventPointers([container])).toEqual([
      { widgetId: "n", widgetType: "note", eventId: "e1" },
    ]);
    expect(forkWidgets([container])[0]?.config).toEqual({
      tabs: [],
      items: [{ id: "n", type: "note", config: {} }],
    });
  } finally {
    widgets.delete(box.type);
  }
});

test("export round-trips through import", () => {
  const parsed = parseDashboardImport(toExportJson(dashboard));
  expect(parsed).toEqual({
    ok: true,
    value: {
      name: "Recon North",
      description: dashboard.description,
      isTemplate: false,
      widgets: [{ ...dashboard.widgets[0], config: {} }],
    },
  });
});

test("templateEvents are accepted but not required in imports", () => {
  const templateEvents = [
    { widgetId: "w1", header: "Initial todo", type: "todo", tags: ["template"], data: [] },
  ];
  expect(
    parseDashboardImport(
      JSON.stringify({
        name: "Template",
        isTemplate: true,
        widgets: dashboard.widgets,
        templateEvents,
      }),
    ),
  ).toEqual({
    ok: true,
    value: {
      name: "Template",
      description: null,
      isTemplate: true,
      widgets: dashboard.widgets,
      templateEvents,
    },
  });
  expect(parseDashboardImport('{"name":"Plain","widgets":[]}')).toEqual({
    ok: true,
    value: { name: "Plain", description: null, isTemplate: false, widgets: [] },
  });
});

test("import names what is wrong instead of posting garbage", () => {
  expect(parseDashboardImport("{oops")).toEqual({ ok: false, error: "Not valid JSON" });
  expect(parseDashboardImport("[]").ok).toBe(false);
  expect(parseDashboardImport("null").ok).toBe(false);
  expect(parseDashboardImport('"a string"').ok).toBe(false);
  expect(parseDashboardImport('{"widgets":[]}').ok).toBe(false);
  expect(parseDashboardImport('{"name":"  ","widgets":[]}').ok).toBe(false);
  expect(parseDashboardImport(`{"name":"${"x".repeat(101)}","widgets":[]}`)).toEqual({
    ok: false,
    error: "View name is too long — the maximum is 100 characters",
  });
  expect(parseDashboardImport('{"name":"x","description":42,"widgets":[]}')).toEqual({
    ok: false,
    error: "Description must be a string or null",
  });
  expect(parseDashboardImport('{"name":"x","isTemplate":"yes","widgets":[]}')).toEqual({
    ok: false,
    error: "isTemplate must be true or false",
  });
  expect(parseDashboardImport('{"name":"x"}').ok).toBe(false);
  expect(parseDashboardImport('{"name":"x","widgets":{}}').ok).toBe(false);
  expect(parseDashboardImport('{"name":"x","widgets":[{"id":"w1","type":"note"}]}')).toEqual({
    ok: false,
    error: "Widget 1 is missing a layout object",
  });
  expect(
    parseDashboardImport(
      '{"name":"x","widgets":[{"id":"w1","type":"note","layout":{"x":0,"y":0,"w":0,"h":1}}]}',
    ),
  ).toEqual({
    ok: false,
    error: "Widget 1 layout must contain integer x/y >= 0 and w/h >= 1",
  });
  expect(parseDashboardImport('{"name":"x","widgets":[],"templateEvents":{}}').ok).toBe(false);
  expect(
    parseDashboardImport('{"name":"x","widgets":[],"templateEvents":[{"widgetId":"w1"}]}'),
  ).toEqual({
    ok: false,
    error: "Template event 1 is missing a header",
  });
});

test("import trims the name and defaults a missing isTemplate to false", () => {
  expect(parseDashboardImport('{"name":" x ","widgets":[]}')).toEqual({
    ok: true,
    value: { name: "x", description: null, isTemplate: false, widgets: [] },
  });
  expect(parseDashboardImport('{"name":"x","isTemplate":true,"widgets":[]}')).toEqual({
    ok: true,
    value: { name: "x", description: null, isTemplate: true, widgets: [] },
  });
});

test("import normalises every flavour of absent description to null", () => {
  const description = (json: string) => {
    const parsed = parseDashboardImport(json);
    return parsed.ok ? parsed.value.description : "not parsed";
  };
  expect(description('{"name":"x","widgets":[]}')).toBe(null);
  expect(description('{"name":"x","description":null,"widgets":[]}')).toBe(null);
  expect(description('{"name":"x","description":"  ","widgets":[]}')).toBe(null);
  expect(description('{"name":"x","description":" kept ","widgets":[]}')).toBe("kept");
});

test("filename slugifies, with a fallback for names that slugify to nothing", () => {
  expect(exportFilename("Recon North")).toBe("recon-north.dashboard.json");
  expect(exportFilename("!!!")).toBe("dashboard.dashboard.json");
});
