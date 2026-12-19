import { expect, test } from "vitest";
import { addableColumns, formSources, inForm, sortChoices } from "./forms.ts";
import descriptor, { type TableColumn } from "./widget.ts";

const data = (id: string, label: string, input: string, extra = {}) => ({
  id,
  kind: "data",
  label,
  input,
  options: [],
  ...extra,
});

const drone = {
  title: "Droonimalli",
  reportType: "drone",
  fields: [
    { id: "h", kind: "event", field: "header", label: "Malli" },
    data("m", "Liikkumismuoto", "select", { key: "mode", options: ["Lentävä", "Ajava"] }),
    data("p", "Paino (kg)", "number"),
    data("t", "Kohde", "tak"),
    { id: "w", kind: "event", field: "location" },
  ],
};
const booking = {
  reportType: "booking",
  fields: [
    data("e", "Drone", "event", {
      eventSelect: { types: "form-drone", writeBack: [{ id: "r", field: "status", set: "text" }] },
    }),
  ],
};
const widget = (id: string, config: unknown) => ({ id, type: "form", config });
const views = [
  { id: "tabs", type: "tabs", config: { tabs: [widget("a", drone)] } },
  widget("b", booking),
  // A copy of the same form lists nothing twice.
  widget("c", drone),
];

const column = (field: string): TableColumn => ({
  id: field,
  label: "",
  source: "data",
  field,
  kind: "text",
  options: [],
  editable: false,
});

test("forms become one source per event type, tabs included", () => {
  const sources = formSources(views);
  expect(sources.map((s) => [s.type, s.title])).toEqual([
    ["form-booking", "booking"],
    ["form-drone", "Droonimalli"],
  ]);
  expect(sources[1]!.fields.map((f) => [f.label, f.source, f.field, f.kind])).toEqual([
    ["Malli", "header", "", "text"],
    ["Liikkumismuoto", "data", "mode", "choice"],
    ["Paino (kg)", "data", "paino-kg", "count"],
    ["Kohde", "data", "tak.callsign", "text"],
    // Written onto drone events by the booking form.
    ["status", "data", "status", "text"],
  ]);
});

test("shown columns aren't offered, and event fields follow the form's", () => {
  const [, source] = formSources(views);
  const offered = addableColumns(source, [], [column("mode")]).map((c) => c.label);
  expect(offered).toEqual([
    "Malli",
    "Paino (kg)",
    "Kohde",
    "status",
    "Time",
    "Author",
    "Tags",
    "Type",
  ]);
});

test.each([
  ["select", "choice"],
  ["radio", "choice"],
  ["multiselect", "multi"],
] as const)("%s fields keep all their options in a valid table", (input, expectedKind) => {
  const long = data("l", "a".repeat(70), input, {
    options: Array.from({ length: 24 }, (_, i) => `${i}`.padEnd(60, "x")),
  });
  const [source] = formSources([widget("x", { reportType: "x", fields: [long] })]);
  const columns = addableColumns(source, [], []).map(
    ({ label, source, field, kind, options }, i) => ({
      label,
      source,
      field,
      kind,
      options,
      id: `c${i}`,
    }),
  );
  const parsed = descriptor.configSchema.safeParse({ ...descriptor.defaultConfig, columns });
  expect(parsed.success).toBe(true);
  expect(columns[0]!.kind).toBe(expectedKind);
  expect(columns[0]!.options).toHaveLength(24);
});

test("a column of a removed field is told apart", () => {
  const [, source] = formSources(views);
  expect(inForm(source!, column("mode"))).toBe(true);
  expect(inForm(source!, column("tak.callsign"))).toBe(true);
  expect(inForm(source!, column("old-field"))).toBe(false);
});

test("sort choices carry column and direction, without clashing keys", () => {
  const values = sortChoices([{ ...column("mode"), id: "header" }, column("p")]).map(
    (c) => c.value,
  );
  expect(values).toEqual([
    "asc:p",
    "desc:p",
    "asc:header",
    "desc:header",
    "asc:created",
    "desc:created",
  ]);
});
