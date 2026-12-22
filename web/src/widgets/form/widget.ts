import { IconForms } from "@tabler/icons-react";
import { lazy } from "react";
import { z } from "zod";
import type { EventResponse } from "../../api.ts";
import type { WidgetDescriptor } from "../../dashboard/registry.ts";
import { baseWidgetConfig } from "../../dashboard/widget-base.ts";
import { setPath } from "../../event-binding/paths.ts";
import { eventQueryShape } from "../../event-binding/query.ts";
import type { CREDIBILITY, RELIABILITY } from "../../events/admiralty.ts";
import { imageItem, readImages } from "../../media/images.ts";
import { parseTakLink, type TakLink } from "../../tak/links.ts";
import { mgrsAt, readMgrs } from "../../tak/mgrs.ts";

/** Built-in event columns the form can expose, with their input labels. */
export const EVENT_FIELDS = {
  header: "Header",
  eventTime: "Event time",
  tags: "Tags",
  hcoeDomains: "HCOE domains",
  admiraltyReliability: "Reliability (A–F)",
  admiraltyAccuracy: "Credibility (1–6)",
  location: "Location",
  locationPoint: "Coordinates",
  sourceUri: "Source URI",
} as const;
export type EventFieldName = keyof typeof EVENT_FIELDS;
const eventFieldNames = Object.keys(EVENT_FIELDS) as [EventFieldName, ...EventFieldName[]];

const idSchema = z.string().min(1).max(64);

const eventFieldSchema = z.object({
  id: idSchema,
  kind: z.literal("event"),
  field: z.enum(eventFieldNames),
  /** Overrides the built-in EVENT_FIELDS label. */
  label: z.string().max(60).optional(),
  description: z.string().max(200).optional(),
  required: z.boolean().optional(),
  /** Hides the quick-fill button for an event-time field. */
  hideNowButton: z.boolean().optional(),
  /** How a Coordinates field is entered: one MGRS reference, or latitude and longitude when unset. */
  format: z.literal("mgrs").optional(),
});

/** A field set on the selected event after a successful submit. */
const writeBackSchema = z.object({
  id: idSchema,
  /** Dot path into the selected event's `data`; created when missing (the form's author asked for it). */
  field: z.string().max(200).default(""),
  /** "text": set to `value`. "reference": set to the submitted event as { eventId, label }. */
  set: z.enum(["text", "reference"]).default("text"),
  value: z.string().max(200).default(""),
});
export type WriteBack = z.infer<typeof writeBackSchema>;

/** Options of an input:"event" field: the events a query matches, labelled by a field. */
const eventSelectSchema = z.object({
  ...eventQueryShape,
  /** Data path for option labels (and the stored label); the event's header when empty or missing. */
  labelField: z.string().max(200).default(""),
  /** Shown instead of the default when no event matches. */
  emptyText: z.string().max(120).default(""),
  writeBack: z.array(writeBackSchema).max(10).default([]),
});
export type EventSelect = z.infer<typeof eventSelectSchema>;

export const EMPTY_EVENT_SELECT: EventSelect = {
  types: "",
  tags: "",
  dataFilters: [],
  labelField: "",
  emptyText: "",
  writeBack: [],
};

// Empty strings are allowed in label/key/value/reportType: the config editor
// stores every keystroke, and a config that fails the schema resets the
// settings form to defaultConfig. buildEvent skips/falls back on empties.
const dataFieldSchema = z.object({
  id: idSchema,
  kind: z.literal("data"),
  label: z.string().max(60),
  /**
   * Data-blob key. Stored by the settings form so relabelling keeps it;
   * configs without one fall back to the slugified label.
   */
  key: z.string().max(60).optional(),
  description: z.string().max(200).optional(),
  input: z.enum([
    "text",
    "textarea",
    "number",
    "select",
    "radio",
    "multiselect",
    "checkbox",
    "event",
    "images",
    "tak",
  ]),
  /** Choices for input:"select", "radio" and "multiselect". */
  options: z.array(z.string().min(1).max(60)).max(24).default([]),
  /** How input:"multiselect" shows its choices; checkboxes when unset. */
  display: z.enum(["checkboxes", "dropdown"]).optional(),
  /** Query and write-back for input:"event", which stores a reference to the picked event. */
  eventSelect: eventSelectSchema.optional(),
  /** For input:"tak": a pick also fills the form's Coordinates field with where the item was. */
  takSetsLocation: z.boolean().optional(),
  required: z.boolean().optional(),
});

/**
 * Hidden value submitted with every event: an extra tag, a data entry under
 * `key`, or the header for forms that don't let the user type one.
 */
const fixedFieldSchema = z.object({
  id: idSchema,
  kind: z.literal("fixed"),
  target: z.enum(["tags", "data", "header"]),
  key: z.string().max(60).optional(),
  value: z.string().max(200),
});

const fieldSchema = z.discriminatedUnion("kind", [
  eventFieldSchema,
  dataFieldSchema,
  fixedFieldSchema,
  z.object({
    id: idSchema,
    kind: z.literal("referenceImages"),
    label: z.string().max(60),
    description: z.string().max(200).optional(),
    images: z.array(imageItem).default([]),
  }),
]);
export type FormField = z.infer<typeof fieldSchema>;

const configSchema = z
  .object({
    ...baseWidgetConfig,
    /**
     * Submitted as type "form-<reportType>": the prefix keeps form events out
     * of the widget-owned chains (note/status/todo) other widgets follow.
     */
    reportType: z.string().max(40).default("report"),
    submitLabel: z.string().max(40).optional(),
    /** Load this form's events for editing when a feed row selects one. */
    allowEdit: z.boolean().optional(),
    fields: z.array(fieldSchema).max(30).default([]),
  })
  .strict();

export type FormConfig = z.infer<typeof configSchema>;

/** Field values entered in the view, keyed by field id. */
export type FormValues = Record<string, unknown>;

export type FormEventPayload = {
  header: string;
  type: string;
  eventTime?: string;
  tags?: string[];
  hcoeDomains?: string[];
  admiraltyReliability?: (typeof RELIABILITY)[number];
  admiraltyAccuracy?: (typeof CREDIBILITY)[number];
  location?: string;
  locationPoint?: { lat: number; lng: number };
  sourceUri?: string;
  data?: Record<string, unknown>;
};

/** PATCH body: absent keeps the stored value, null clears it. */
export type FormEventPatch = { [K in keyof FormEventPayload]?: FormEventPayload[K] | null } & {
  header?: string;
};

export type VisibleField = Exclude<FormField, { kind: "fixed" }>;

type DataField = Extract<FormField, { kind: "data" }>;

/** A Coordinates field entered as MGRS: its value is the reference as typed or picked. */
export const isMgrsField = (f: FormField): boolean =>
  f.kind === "event" && f.field === "locationPoint" && f.format === "mgrs";

/** The error an MGRS field shows for text that isn't MGRS. */
export const MGRS_INVALID = "Invalid MGRS";

/**
 * Data-blob key of a custom field: its explicit key, else the slugified label.
 * A TAK item defaults to `tak`, where the server's `takUid` filter looks.
 */
export const dataKey = (f: DataField): string =>
  storedKey(f) || (f.input === "tak" ? "tak" : slugify(f.label));

// Imported and API-made configs are unchecked: the key may not be text.
const storedKey = (f: DataField): string => (typeof f.key === "string" ? f.key.trim() : "");

/** The schema's limit on a data key. */
export const KEY_MAX = 60;

/**
 * A label edit that keeps the data key: a field without a stored one first
 * stores what its current label gives. Not for a field still being named.
 */
export const relabel = (f: DataField, label: string): Partial<DataField> =>
  // A TAK item's default key doesn't come from the label.
  storedKey(f) || f.input === "tak" ? { label } : { label, key: dataKey(f).slice(0, KEY_MAX) };

/**
 * An input type change. A TAK item's link belongs under the default `tak`, so a
 * key that is only the label's own is dropped; any other key stays.
 */
export const switchInput = (f: DataField, input: DataField["input"]): Partial<DataField> => {
  const own = slugify(f.label).slice(0, KEY_MAX);
  // Its own includes the numbered form a new field gets when the plain one is taken.
  const automatic = storedKey(f).replace(/-\d+$/, "") === own || storedKey(f) === own;
  return input === "tak" && automatic ? { input, key: undefined } : { input };
};

/** `key`, numbered when another field has it, so two fields don't share one value. */
const freeKey = (key: string, taken: ReadonlySet<string>): string => {
  let free = key.slice(0, KEY_MAX);
  for (let n = 2; taken.has(free); n++) free = `${key.slice(0, KEY_MAX - `-${n}`.length)}-${n}`;
  return free;
};

/**
 * Stores every label-derived key that isn't stored yet; run when the settings
 * close, so a new field is keyed by its finished label. `opened` is the config
 * the settings opened with: its fields keep the key their events already use,
 * while a new field's key avoids the others'. Returns `config` itself when
 * there is nothing to store.
 */
export const storeDataKeys = (config: FormConfig, opened?: FormConfig): FormConfig => {
  // Settings can hold a config the schema rejects.
  if (!Array.isArray(config.fields)) return config;
  const existing = new Set(Array.isArray(opened?.fields) ? opened.fields.map((f) => f?.id) : []);
  const unkeyed = (f: FormField): f is DataField =>
    f?.kind === "data" && f.input !== "tak" && !storedKey(f) && typeof f.label === "string";
  const taken = new Set(
    config.fields.flatMap((f) => {
      if (f?.kind === "fixed") return f.target === "data" && f.key ? [f.key] : [];
      if (f?.kind !== "data" || (unkeyed(f) && !existing.has(f.id))) return [];
      return typeof f.label === "string" ? [dataKey(f)] : [];
    }),
  );
  let changed = false;
  const fields = config.fields.map((f) => {
    if (!unkeyed(f)) return f;
    changed = true;
    if (existing.has(f.id)) return { ...f, key: dataKey(f).slice(0, KEY_MAX) };
    const key = freeKey(dataKey(f), taken);
    taken.add(key);
    return { ...f, key };
  });
  return changed ? { ...config, fields } : config;
};

/** Input label: the configured override, else the built-in name of an event field. */
export const fieldLabel = (f: VisibleField): string =>
  f.label?.trim() ||
  (f.kind === "event"
    ? EVENT_FIELDS[f.field]
    : f.kind === "referenceImages"
      ? "Reference images"
      : "");

/** Data key made from a label. Colliding keys: last one wins. */
export const slugify = (label: string): string =>
  label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "field";

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

const point = (v: unknown): { lat: number; lng: number } | undefined => {
  const p = v as { lat?: unknown; lng?: unknown } | undefined | null;
  return p && typeof p.lat === "number" && typeof p.lng === "number"
    ? { lat: p.lat, lng: p.lng }
    : undefined;
};

const mgrsPoint = (v: unknown): { lat: number; lng: number } | undefined => {
  const text = str(v);
  return text ? readMgrs(text)?.point : undefined;
};

const padDatePart = (value: number): string => value.toString().padStart(2, "0");

export const datetimeLocalValue = (date = new Date()): string =>
  `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}T${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`;

const reportTypeOf = (config: FormConfig): string => config.reportType.trim() || "report";

/** Event type this form posts, and the only type it will load for editing. */
export const formEventType = (config: FormConfig): string => `form-${reportTypeOf(config)}`;

/** Assemble the event to POST from the configured fields and entered values. */
export const buildEvent = (config: FormConfig, values: FormValues): FormEventPayload => {
  const reportType = reportTypeOf(config);
  const payload: FormEventPayload = { header: "", type: formEventType(config) };
  const data: Record<string, unknown> = {};
  const tags: string[] = [];
  let fixedHeader = "";

  for (const f of config.fields) {
    if (f.kind === "referenceImages") continue;
    if (f.kind === "fixed") {
      if (!f.value) continue;
      if (f.target === "tags") tags.push(f.value);
      else if (f.target === "header") fixedHeader = f.value;
      else if (f.key) data[f.key] = f.value;
      continue;
    }
    const v = values[f.id];
    if (f.kind === "data") {
      const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
      if (!empty) data[dataKey(f)] = v;
      continue;
    }
    switch (f.field) {
      case "header":
        payload.header = str(v) ?? "";
        break;
      case "eventTime":
        if (typeof v === "string" && v) payload.eventTime = new Date(v).toISOString();
        break;
      case "tags":
        if (Array.isArray(v)) tags.push(...(v as string[]));
        break;
      case "hcoeDomains":
        if (Array.isArray(v) && v.length) payload.hcoeDomains = v as string[];
        break;
      case "admiraltyReliability":
        payload.admiraltyReliability = str(v) as FormEventPayload["admiraltyReliability"];
        break;
      case "admiraltyAccuracy":
        payload.admiraltyAccuracy = str(v) as FormEventPayload["admiraltyAccuracy"];
        break;
      case "location":
        payload.location = str(v);
        break;
      case "locationPoint":
        payload.locationPoint = isMgrsField(f) ? mgrsPoint(v) : point(v);
        break;
      case "sourceUri":
        payload.sourceUri = str(v);
        break;
    }
  }

  if (tags.length) payload.tags = [...new Set(tags)];
  if (Object.keys(data).length) payload.data = data;
  // The API rejects an empty header, so a form without a header input still
  // gets one: the fixed header, else the widget title, else the report type.
  payload.header ||= fixedHeader.trim() || config.title?.trim() || reportType;
  return payload;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * What an input:"event" field stores: the stable id is the link; the label is
 * the name at submit time — a fallback for when the event can't be looked up.
 */
export type EventReference = { eventId: string; label: string };

export const isReference = (v: unknown): v is EventReference =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as EventReference).eventId === "string" &&
  typeof (v as EventReference).label === "string";

/** The selected event's data after the write-back rules; rules without a field are skipped. */
export const writeBackData = (
  data: unknown,
  rules: WriteBack[],
  submitted: EventReference,
): unknown =>
  rules
    .filter((r) => r.field.trim())
    .reduce<unknown>(
      (acc, r) => setPath(acc, r.field.trim(), r.set === "reference" ? submitted : r.value),
      isRecord(data) ? data : {},
    );

export type PendingWriteBack = { label: string; target: EventReference; rules: WriteBack[] };

/** Write-backs a submit with these values triggers: one per event field with a pick and rules. */
export const pendingWriteBacks = (
  config: FormConfig,
  values: FormValues,
  managed: string[][] = [],
): PendingWriteBack[] =>
  config.fields.flatMap((f) => {
    const target = values[f.id];
    const rules =
      f.kind === "data" && f.input === "event"
        ? f.eventSelect?.writeBack.filter(
            (r) =>
              !managed.some(
                ([reference, field]) => reference === dataKey(f) && field === r.field.trim(),
              ),
          )
        : undefined;
    return rules?.some((r) => r.field.trim()) && isReference(target)
      ? [{ label: target.label, target, rules }]
      : [];
  });

const fixedTags = (config: FormConfig): string[] =>
  config.fields.flatMap((f) => (f.kind === "fixed" && f.target === "tags" ? [f.value] : []));

const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** A stored value as an input shows it; `lost` when part of the stored value can't be shown. */
type Fitted = { value: unknown; lost: boolean };
const shown = (value: unknown): Fitted => ({ value, lost: false });
const notShown: Fitted = { value: undefined, lost: true };

const scalarText = (v: unknown): string | undefined =>
  typeof v === "string"
    ? v
    : typeof v === "number" || typeof v === "boolean"
      ? String(v)
      : undefined;

/**
 * Fit a stored data value to its field's input. Event data is free JSON that
 * forms, tables, rules and the API all write, and a field's input can change
 * under old events, so an input must never get a value it can't render.
 */
const fitData = (f: DataField, v: unknown): Fitted => {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return shown(undefined);
  switch (f.input) {
    case "text":
    case "textarea": {
      const text = scalarText(v);
      return text === undefined ? notShown : shown(text);
    }
    case "number": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
      return Number.isFinite(n) ? shown(n) : notShown;
    }
    case "select":
    case "radio": {
      // A field switched to one choice: a one-item list becomes the choice; several can't.
      const text = scalarText(Array.isArray(v) && v.length === 1 ? v[0] : v);
      return text !== undefined && f.options.includes(text) ? shown(text) : notShown;
    }
    case "multiselect": {
      // A field switched to multiple choice still has single values on old events.
      const items: unknown[] = Array.isArray(v) ? v : [v];
      const texts = [...new Set(items.map(scalarText).filter((t): t is string => !!t))];
      return { value: texts.length ? texts : undefined, lost: texts.length < items.length };
    }
    case "checkbox":
      return typeof v === "boolean" ? shown(v) : notShown;
    case "event":
      return isReference(v) ? shown(v) : notShown;
    case "tak":
      return parseTakLink(v) ? shown(v) : notShown;
    case "images": {
      if (!Array.isArray(v)) return notShown;
      const items = readImages(v);
      return items.length < v.length
        ? { value: items.length ? items : undefined, lost: true }
        : shown(v);
    }
  }
};

/** Per visible field: what its input shows of `event`. */
const loadEvent = (config: FormConfig, event: EventResponse): Record<string, Fitted> => {
  const data = isRecord(event.data) ? event.data : {};
  const loaded: Record<string, Fitted> = {};
  for (const f of config.fields) {
    if (f.kind === "fixed" || f.kind === "referenceImages") continue;
    if (f.kind === "data") {
      loaded[f.id] = fitData(f, data[dataKey(f)]);
      continue;
    }
    if (isMgrsField(f)) {
      // Beyond MGRS's reach (the poles) the stored point can't be shown.
      const p = point(event.locationPoint);
      const text = p && mgrsAt(p);
      loaded[f.id] = p && !text ? notShown : shown(text);
      continue;
    }
    const v =
      f.field === "eventTime"
        ? event.eventTime && datetimeLocalValue(new Date(event.eventTime))
        : f.field === "tags"
          ? event.tags?.filter((t) => !fixedTags(config).includes(t))
          : event[f.field];
    loaded[f.id] = shown(v ?? undefined);
  }
  return loaded;
};

/** Inverse of buildEvent: the values that prefill the form when editing `event`. */
export const eventToValues = (config: FormConfig, event: EventResponse): FormValues => {
  const values: FormValues = {};
  for (const [id, { value }] of Object.entries(loadEvent(config, event))) {
    if (value !== undefined) values[id] = value;
  }
  return values;
};

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fields of `event` whose stored value the form can't fully show. `kept` while
 * the field is as loaded: saving then keeps the stored value instead of what
 * the input shows, so opening and saving an event never loses data.
 */
export const unshownValues = (
  config: FormConfig,
  values: FormValues,
  event: EventResponse,
): { id: string; kept: boolean }[] =>
  Object.entries(loadEvent(config, event)).flatMap(([id, fit]) =>
    fit.lost ? [{ id, kept: sameValue(values[id], fit.value) }] : [],
  );

/**
 * The PATCH that turns `event` into what the form now shows. Emptied inputs
 * clear their column (buildEvent omits them, and PATCH treats absent as keep),
 * and data keys the form doesn't own survive the edit.
 */
export const buildPatch = (
  config: FormConfig,
  values: FormValues,
  event: EventResponse,
): FormEventPatch => {
  const { data: formData, ...patch }: FormEventPatch = buildEvent(config, values);
  // Only new reports get a default header. Compare before trimming the stored text.
  const headerField = config.fields.find((f) => f.kind === "event" && f.field === "header");
  const header = headerField && values[headerField.id];
  if (!str(header) || header === event.header) delete patch.header;
  const data = isRecord(event.data) ? { ...event.data } : {};
  for (const f of config.fields) {
    if (f.kind === "event" && f.field !== "header" && patch[f.field] === undefined) {
      patch[f.field] = null;
    }
    if (f.kind === "data") delete data[dataKey(f)];
  }
  // datetime-local is lossy (no seconds, ambiguous in the repeated DST hour),
  // so an untouched time input keeps the stored instant instead of rewriting it.
  const timeField = config.fields.find((f) => f.kind === "event" && f.field === "eventTime");
  if (timeField && values[timeField.id] === eventToValues(config, event)[timeField.id]) {
    delete patch.eventTime;
  }
  // MGRS is a 1 m cell: untouched, the field keeps the stored point instead of
  // moving it to the cell's centre.
  const mgrsField = config.fields.find(isMgrsField);
  if (mgrsField && values[mgrsField.id] === eventToValues(config, event)[mgrsField.id]) {
    delete patch.locationPoint;
  }
  Object.assign(data, formData);
  // A value the input couldn't fully show survives an edit that leaves its field alone.
  const kept = unshownValues(config, values, event).filter((u) => u.kept);
  for (const f of config.fields) {
    if (f.kind !== "data" || !kept.some((u) => u.id === f.id)) continue;
    data[dataKey(f)] = (event.data as Record<string, unknown>)[dataKey(f)];
  }
  return { ...patch, data: Object.keys(data).length ? data : null };
};

/** Values a TAK item pick sets: the link, plus the item's position when the field fills Coordinates. */
export const takPickValues = (
  config: FormConfig,
  field: DataField,
  link: TakLink | undefined,
  point: { lat: number; lng: number } | undefined,
): FormValues => {
  const values: FormValues = { [field.id]: link };
  const coordinates = config.fields.find((f) => f.kind === "event" && f.field === "locationPoint");
  // An item without a position clears it: the last item's position would be a false one.
  if (field.takSetsLocation && coordinates && link) {
    values[coordinates.id] = isMgrsField(coordinates) ? point && mgrsAt(point) : point;
  }
  return values;
};

/** MGRS fields holding text that isn't MGRS (id for marking, label for the summary). */
export const invalidMgrs = (
  config: FormConfig,
  values: FormValues,
): { id: string; label: string }[] =>
  config.fields.flatMap((f) =>
    f.kind === "event" && isMgrsField(f) && str(values[f.id]) && !mgrsPoint(values[f.id])
      ? [{ id: f.id, label: fieldLabel(f) }]
      : [],
  );

/** Required fields the user hasn't filled in (id for marking, label for the summary). */
export const missingRequired = (
  config: FormConfig,
  values: FormValues,
): { id: string; label: string }[] => {
  const missing: { id: string; label: string }[] = [];
  for (const f of config.fields) {
    if (!("required" in f) || !f.required) continue;
    const v = values[f.id];
    const empty = isMgrsField(f)
      ? !str(v)
      : f.kind === "event" && f.field === "locationPoint"
        ? point(v) === undefined
        : isEmpty(v);
    if (empty) missing.push({ id: f.id, label: fieldLabel(f) });
  }
  return missing;
};

const descriptor: WidgetDescriptor<FormConfig> = {
  type: "form",
  Icon: IconForms,
  name: "Form",
  description: "Log events with your own fields",
  group: "events",
  help: {
    summary: "Fill in fields and post a report as an event.",
    uses: [
      "Submit a standard report with the fields set up in Settings",
      "View reference images and attach photos to your report",
      "Pick a related event from a list, and update it on submit",
      "Edit a report you posted earlier, from the event feed",
      "Print the form",
    ],
    technical: [
      "Each submit creates one event of type form-<report type>",
      "Fields map to the event's header, time, tags, source rating, location or data",
      "Write-back fields update the picked event by adding a new version",
    ],
  },
  configSchema,
  finalizeConfig: storeDataKeys,
  defaultConfig: { reportType: "report", fields: [] },
  defaultSize: { w: 8, h: 10 },
  minSize: { w: 5, h: 4 },
  needsSetup: (c) => c.fields.length === 0,
  printable: true,
  ownsShowOnMobile: true,
  View: lazy(() => import("./View.tsx")),
  ConfigForm: lazy(() => import("./Config.tsx")),
};

export default descriptor;
