import { EMPTY_EVENT_SELECT, EVENT_FIELDS, type EventFieldName, type FormField } from "./widget.ts";

export type DataInput = Extract<FormField, { kind: "data" }>["input"];

/** What each custom input is called in settings. Stored values don't change with these. */
export const INPUT_LABELS: Record<DataInput, { name: string; help: string }> = {
  text: { name: "Short text", help: "One line" },
  textarea: { name: "Long text", help: "Several lines" },
  number: { name: "Number", help: "Counts and measures" },
  select: { name: "Dropdown", help: "Pick one from a list" },
  radio: { name: "Radio buttons", help: "Pick one of the visible options" },
  multiselect: { name: "Multiple choice", help: "Pick several using checkboxes or a dropdown" },
  checkbox: { name: "Yes / No", help: "A single switch" },
  images: { name: "Photos", help: "Images from the device" },
  event: { name: "Event from a list", help: "Pick an event that matches a query" },
  tak: { name: "TAK item", help: "Pick a unit or marker from TAK" },
};

export const INPUT_OPTIONS = Object.entries(INPUT_LABELS).map(([value, { name }]) => ({
  value,
  label: name,
}));

/** Built-in fields no field of the form uses yet. A second one would overwrite the first. */
export const unusedEventFields = (fields: FormField[]): EventFieldName[] => {
  const used = new Set(fields.flatMap((f) => (f.kind === "event" ? [f.field] : [])));
  return (Object.keys(EVENT_FIELDS) as EventFieldName[]).filter((name) => !used.has(name));
};

export type FieldType = {
  id: string;
  name: string;
  help: string;
  /** The field to add; undefined when the form can't take another of this type. */
  create: (fields: FormField[], id: string) => FormField | undefined;
};

const custom = (input: DataInput, label?: string): FieldType => ({
  id: input,
  name: INPUT_LABELS[input].name,
  help: INPUT_LABELS[input].help,
  create: (fields, id) => ({
    id,
    kind: "data",
    label: label ?? `Field ${fields.length + 1}`,
    input,
    options: [],
    ...(input === "event" ? { eventSelect: EMPTY_EVENT_SELECT } : {}),
  }),
});

export const FIELD_TYPES: FieldType[] = [
  custom("text"),
  custom("textarea"),
  custom("number"),
  custom("select"),
  custom("radio"),
  custom("multiselect"),
  custom("checkbox"),
  custom("images"),
  {
    id: "eventField",
    name: "Event field",
    help: "Header and other built-in fields",
    create: (fields, id) => {
      const [field] = unusedEventFields(fields);
      return field && { id, kind: "event", field };
    },
  },
];

export const OTHER_FIELD_TYPES: FieldType[] = [
  custom("event"),
  custom("tak", "TAK item"),
  {
    id: "referenceImages",
    name: "Reference images",
    help: "Images shown on the form, not filled in",
    create: (_, id) => ({ id, kind: "referenceImages", label: "Reference images", images: [] }),
  },
  {
    id: "fixed",
    name: "Fixed value",
    help: "A tag, header or value sent with every event",
    create: (_, id) => ({ id, kind: "fixed", target: "tags", value: "" }),
  },
];
