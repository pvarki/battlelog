import type { RuleInput } from "@server/routes/rules/rules.apiSchema.ts";
import type { Widget } from "../api.ts";
import { childWidgetsOf } from "../dashboard/registry.ts";
import { dataKey, type FormConfig, formEventType, type FormField } from "../widgets/form/widget.ts";

export type Target = RuleInput["targets"][number];
/** A rule as the server lists it. */
export type SavedRule = RuleInput & {
  id: string;
  version: string;
  held: { reservations: number; events: number };
};
export type Choice = { value: string; label: string };

/** A data field as the forms define it. */
export type RuleField = {
  path: string;
  label: string;
  /** The only values it can hold; absent when the forms don't say, so they are typed. */
  values?: Choice[];
  valueType?: "number" | "boolean";
  /** Set for a field that stores a reference to an event: the types it can pick. */
  refTypes?: string[];
};
export type RuleForm = { type: string; title: string; fields: RuleField[] };

type AnyWidget = Pick<Widget, "id" | "type" | "config">;

const YES_NO: Choice[] = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];
const plain = (values: string[]): Choice[] => values.map((value) => ({ value, label: value }));
const csv = (value: unknown): string[] =>
  (typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : ""
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** A config as stored in a view: it may be half typed or imported, so nothing is assumed. */
const formsIn = (widgets: AnyWidget[]): FormConfig[] =>
  widgets.flatMap((w) => {
    if (w.type !== "form") return formsIn(childWidgetsOf(w) as AnyWidget[]);
    const c = w.config as Partial<FormConfig> | null | undefined;
    if (!c || !Array.isArray(c.fields)) return [];
    return [
      {
        ...c,
        reportType: typeof c.reportType === "string" ? c.reportType : "report",
        fields: c.fields.filter(
          (f) => f && (f.kind !== "data" || typeof f.label === "string"),
        ) as FormField[],
      },
    ];
  });

const ruleField = (f: FormField): RuleField | undefined => {
  if (f.kind === "fixed") {
    return f.target === "data" && f.key ? { path: f.key, label: f.key } : undefined;
  }
  if (f.kind !== "data" || ["images", "tak", "multiselect"].includes(f.input)) return;
  const path = dataKey(f);
  const field: RuleField = { path, label: f.label || path };
  if (f.input === "select" || f.input === "radio") {
    field.values = plain(Array.isArray(f.options) ? f.options : []);
  }
  if (f.input === "checkbox") Object.assign(field, { values: YES_NO, valueType: "boolean" });
  if (f.input === "number") field.valueType = "number";
  if (f.input === "event") field.refTypes = csv(f.eventSelect?.types);
  return field;
};

const union = <T>(a: T[] | undefined, b: T[] | undefined, key: (x: T) => string) =>
  a && b ? [...a, ...b.filter((x) => !a.some((y) => key(x) === key(y)))] : (a ?? b);

/** Forms by the event type they post, with what other forms write onto those events. */
export const ruleForms = (widgets: AnyWidget[]): RuleForm[] => {
  const configs = formsIn(widgets);
  const forms = new Map<string, RuleForm>();
  const add = (form: RuleForm, field: RuleField) => {
    const old = form.fields.find((f) => f.path === field.path);
    if (!old) form.fields.push(field);
    else
      Object.assign(old, {
        ...(old.values || field.values
          ? { values: union(old.values, field.values, (v) => v.value) }
          : {}),
        ...(old.refTypes || field.refTypes
          ? { refTypes: union(old.refTypes, field.refTypes, String) }
          : {}),
      });
  };
  for (const config of configs) {
    const type = formEventType(config);
    const title = typeof config.title === "string" ? config.title.trim() : "";
    let form = forms.get(type);
    if (!form) forms.set(type, (form = { type, title: title || type.slice(5), fields: [] }));
    else if (title && form.title === type.slice(5)) form.title = title;
    for (const f of config.fields) {
      const field = ruleField(f);
      if (field) add(form, field);
    }
  }
  for (const config of configs) {
    for (const f of config.fields) {
      if (f.kind !== "data" || f.input !== "event") continue;
      for (const type of csv(f.eventSelect?.types)) {
        const target = forms.get(type);
        for (const write of f.eventSelect?.writeBack ?? []) {
          const path = write.field?.trim();
          if (target && path && !target.fields.some((x) => x.path === path)) {
            add(target, { path, label: path });
          }
        }
      }
    }
  }
  return [...forms.values()].sort((a, b) => a.title.localeCompare(b.title));
};

export const formOf = (forms: RuleForm[], type: string) => forms.find((f) => f.type === type);
export const fieldOf = (forms: RuleForm[], type: string, path: string) =>
  formOf(forms, type)?.fields.find((f) => f.path === path);

export const blankTarget = (): Target => ({
  reference: "",
  targetType: "",
  field: "status",
  eligible: [],
  active: "",
  released: "",
  completed: "",
  exclusive: true,
});
export const blankRule = (): RuleInput => ({
  name: "",
  sourceType: "",
  field: "",
  active: "",
  completed: "",
  enabled: false,
  targets: [blankTarget()],
});

/** Exactly what a save sends: the stored values, untouched ones included. */
export const ruleOf = (r: SavedRule): RuleInput => ({
  name: r.name,
  sourceType: r.sourceType,
  field: r.field,
  active: r.active,
  completed: r.completed,
  enabled: r.enabled,
  targets: r.targets,
});

export const pickSource = (rule: RuleInput, sourceType: string): RuleInput =>
  sourceType === rule.sourceType
    ? rule
    : { ...blankRule(), name: rule.name, enabled: rule.enabled, sourceType };

export const pickField = (rule: RuleInput, field: string): RuleInput =>
  field === rule.field ? rule : { ...rule, field, active: "", completed: "" };

/** A target field's type decides how its values are written; text is the unset default. */
const typed = (target: Target, field: RuleField | undefined): Target => {
  const next: Target = { ...target, eligible: [], active: "", released: "", completed: "" };
  delete next.valueType;
  if (field?.valueType) next.valueType = field.valueType;
  return next;
};

/** "status" when the target has it, else its first choice field, else today's default. */
const defaultField = (forms: RuleForm[], type: string): RuleField | undefined => {
  const fields = formOf(forms, type)?.fields ?? [];
  return fields.find((f) => f.path === "status") ?? fields.find((f) => f.values && !f.refTypes);
};

const offers = (field: RuleField | undefined, value: string) =>
  !field?.values || field.values.some((v) => v.value === value);

/** One value all items share; "" when they differ. */
export const shared = (targets: Target[], key: "released" | "completed"): string | undefined =>
  targets.every((t) => t[key] === targets[0]?.[key]) ? (targets[0]?.[key] ?? "") : undefined;

const retype = (rule: RuleInput, index: number, next: Target, forms: RuleForm[]): RuleInput => {
  const field = fieldOf(forms, next.targetType, next.field);
  const others = rule.targets.filter((t, j) => j !== index && t.reference);
  // A new item takes the line the others share, where its field can hold it.
  for (const key of ["released", "completed"] as const) {
    const value = others.length ? shared(others, key) : "";
    if (value && offers(field, value)) next[key] = value;
  }
  return { ...rule, targets: rule.targets.map((t, j) => (j === index ? next : t)) };
};

export const pickReference = (
  rule: RuleInput,
  index: number,
  reference: string,
  targetType: string,
  forms: RuleForm[],
): RuleInput => {
  const old = rule.targets[index]!;
  if (old.reference === reference && old.targetType === targetType) return rule;
  const field = defaultField(forms, targetType);
  const next = typed({ ...old, reference, targetType, field: field?.path ?? "status" }, field);
  return retype(rule, index, next, forms);
};

export const pickTargetField = (
  rule: RuleInput,
  index: number,
  path: string,
  forms: RuleForm[],
): RuleInput => {
  const old = rule.targets[index]!;
  if (old.field === path) return rule;
  const next = typed({ ...old, field: path }, fieldOf(forms, old.targetType, path));
  return retype(rule, index, next, forms);
};

export const patchTargets = (
  rule: RuleInput,
  patch: Partial<Target>,
  index?: number,
): RuleInput => ({
  ...rule,
  targets: rule.targets.map((t, j) =>
    index === undefined || index === j ? { ...t, ...patch } : t,
  ),
});

/** What the server would refuse, in the order the sentence is filled; undefined when it can save. */
export const problem = (rule: RuleInput): string | undefined => {
  if (!rule.sourceType || !rule.field || !rule.active)
    return "Fill in the blanks from left to right.";
  if (rule.targets.some((t) => !t.reference || !t.targetType || !t.field || !t.active)) {
    return "Fill in the blanks from left to right.";
  }
  if (rule.active === rule.completed) return "The two values that start and finish must differ.";
  if (new Set(rule.targets.map((t) => t.reference)).size !== rule.targets.length) {
    return "Each change must use a different reference.";
  }
  if (rule.targets.some((t) => t.exclusive && !t.released)) {
    return "Choose what to set reserved items back to.";
  }
  if (rule.completed && rule.targets.some((t) => !t.completed)) {
    return "Choose what to set them to, or clear the line.";
  }
  const fits = (t: Target, v: string) =>
    !v ||
    (t.valueType === "number"
      ? Number.isFinite(Number(v))
      : t.valueType === "boolean"
        ? v === "true" || v === "false"
        : true);
  if (!rule.targets.every((t) => [t.active, t.released, t.completed].every((v) => fits(t, v)))) {
    return "A value doesn't fit its field's type.";
  }
  if (!rule.name.trim()) return "Give the rule a name.";
};

const behavior = (rule: RuleInput) => ({ ...rule, name: undefined });
const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
/** Whether saving would change what the rule does (a rename doesn't). */
export const behaviorChanged = (saved: RuleInput, draft: RuleInput) =>
  stable(behavior(saved)) !== stable(behavior(draft));
