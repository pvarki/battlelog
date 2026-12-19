import type { Widget } from "../../api.ts";
import { childWidgetsOf } from "../../dashboard/registry.ts";
import {
  dataKey,
  fieldLabel,
  type FormConfig,
  formEventType,
  type FormField,
} from "../form/widget.ts";
import { columnLabel, MAX_CHOICES, type TableColumn } from "./widget.ts";

type AnyWidget = Pick<Widget, "id" | "type" | "config">;

/** A column the table can be given: everything but what the user sets on it later. */
export type ColumnChoice = Pick<TableColumn, "label" | "source" | "field" | "kind" | "options">;

export type Candidate = ColumnChoice & { typeName: string };

/** The forms posting one event type, as one source of columns. */
export type FormSource = { type: string; title: string; fields: Candidate[] };

const KIND_NAME: Record<TableColumn["kind"], string> = {
  text: "Text",
  count: "Number",
  choice: "Choice",
  multi: "Multiple choice",
  boolean: "Yes / No",
  images: "Images",
};

const EVENT_FIELD_NAME = "Event field";

const data = (
  label: string,
  field: string,
  kind: TableColumn["kind"],
  options: string[] = [],
): Candidate => ({
  label: label.slice(0, 60),
  source: "data",
  field,
  kind,
  options: options.slice(0, MAX_CHOICES).map((value) => ({ value, color: "gray" })),
  typeName: KIND_NAME[kind],
});

const builtin = (source: TableColumn["source"], label: string): Candidate => ({
  label,
  source,
  field: "",
  kind: "text",
  options: [],
  typeName: EVENT_FIELD_NAME,
});

/** The built-in event columns every table can show. */
export const EVENT_COLUMNS: Candidate[] = [
  builtin("header", "Header"),
  builtin("time", "Time"),
  builtin("createdBy", "Author"),
  builtin("tags", "Tags"),
  builtin("type", "Type"),
];

/** What a form field shows in a table; undefined when the table has no column for it. */
const candidate = (f: FormField): Candidate | undefined => {
  if (f.kind === "referenceImages") return;
  if (f.kind === "fixed") {
    return f.target === "data" && f.key ? data(f.key, f.key, "text") : undefined;
  }
  if (f.kind === "event") {
    const source = ({ header: "header", eventTime: "time", tags: "tags" } as const)[
      f.field as "header"
    ];
    return source && { ...builtin(source, fieldLabel(f)), typeName: EVENT_FIELD_NAME };
  }
  const key = dataKey(f);
  const label = f.label || key;
  switch (f.input) {
    case "number":
      return data(label, key, "count");
    case "select":
    case "radio":
      return data(label, key, "choice", f.options);
    case "multiselect":
      return data(label, key, "multi", f.options);
    case "checkbox":
      return data(label, key, "boolean");
    case "images":
      return data(label, key, "images");
    // A TAK link is an object; its callsign is the readable part.
    case "tak":
      return data(label, `${key}.callsign`, "text");
    default:
      return data(label, key, "text");
  }
};

/** What makes two columns show the same thing. */
export const columnKey = (c: Pick<TableColumn, "source" | "field">): string =>
  c.source === "data" ? `data:${c.field}` : c.source;

/** A config as stored in a view: it may be half typed or imported, so nothing is assumed. */
const asForm = (config: unknown): FormConfig | undefined => {
  const c = config as Partial<FormConfig> | null | undefined;
  if (!c || !Array.isArray(c.fields)) return;
  return {
    ...c,
    reportType: typeof c.reportType === "string" ? c.reportType : "report",
    fields: c.fields.filter(
      (f) => f && (f.kind !== "data" || (typeof f.label === "string" && Array.isArray(f.options))),
    ),
  };
};

const formsIn = (widgets: AnyWidget[]): FormConfig[] =>
  widgets.flatMap((w) => {
    if (w.type !== "form") return formsIn(childWidgetsOf(w) as AnyWidget[]);
    const form = asForm(w.config);
    return form ? [form] : [];
  });

/**
 * The forms of the given widgets, one source per event type: copies of a form
 * post the same events. Also lists what other forms write onto those events.
 * Widgets listed first win where two disagree.
 */
export const formSources = (widgets: AnyWidget[]): FormSource[] => {
  const forms = formsIn(widgets);
  const sources = new Map<string, FormSource & { titled: boolean }>();
  const add = (source: FormSource, field: Candidate) => {
    if (!source.fields.some((f) => columnKey(f) === columnKey(field))) source.fields.push(field);
  };
  for (const form of forms) {
    const type = formEventType(form);
    const title = typeof form.title === "string" ? form.title.trim() : "";
    let source = sources.get(type);
    if (!source) {
      source = { type, title: title || type.slice("form-".length), titled: !!title, fields: [] };
      sources.set(type, source);
    } else if (!source.titled && title) Object.assign(source, { title, titled: true });
    for (const f of form.fields) {
      const field = candidate(f);
      if (field) add(source, field);
    }
  }
  for (const form of forms) {
    for (const f of form.fields) {
      if (f.kind !== "data" || f.input !== "event" || !f.eventSelect) continue;
      const types = String(f.eventSelect.types ?? "").split(",");
      for (const type of types) {
        const target = sources.get(type.trim());
        if (!target) continue;
        for (const rule of f.eventSelect.writeBack ?? []) {
          const path = rule.field?.trim();
          if (path) add(target, data(path, path, "text"));
        }
      }
    }
  }
  return [...sources.values()]
    .map(({ type, title, fields }) => ({ type, title, fields }))
    .sort((a, b) => a.title.localeCompare(b.title));
};

/** What "Add columns" lists: the form's fields, then event fields, without those shown. */
export const addableColumns = (
  source: FormSource | undefined,
  detected: ColumnChoice[],
  columns: TableColumn[],
): Candidate[] => {
  const seen = new Set(columns.map(columnKey));
  const found = source
    ? source.fields
    : detected.map((c) => ({ ...c, typeName: KIND_NAME[c.kind] }));
  return [...found, ...EVENT_COLUMNS].filter((c) => {
    const key = columnKey(c);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Whether a data column reads something the form still writes, at or under one of its keys. */
export const inForm = (source: FormSource, column: TableColumn): boolean =>
  column.source !== "data" ||
  !column.field ||
  source.fields.some(
    (f) =>
      f.source === "data" && (f.field === column.field || column.field.startsWith(`${f.field}.`)),
  );

/** The sort choices: each column both ways, worded by what it holds. */
export const sortChoices = (columns: TableColumn[]) => {
  const words = (col: Pick<TableColumn, "kind" | "source">) =>
    col.source === "time"
      ? ["oldest first", "newest first"]
      : col.source === "data" && col.kind === "count"
        ? ["low to high", "high to low"]
        : ["A to Z", "Z to A"];
  const pair = (by: string, label: string, [asc, desc]: string[]) => [
    { value: `asc:${by}`, label: `${label}, ${asc}` },
    { value: `desc:${by}`, label: `${label}, ${desc}` },
  ];
  return [
    ...columns
      // A column id equal to a reserved key would be a duplicate choice.
      .filter((c) => c.id !== "header" && c.id !== "created")
      .flatMap((c) => pair(c.id, columnLabel(c), words(c))),
    ...pair("header", "Header", ["A to Z", "Z to A"]),
    ...pair("created", "Created", ["oldest first", "newest first"]),
  ];
};
