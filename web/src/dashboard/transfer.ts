import type { DashboardResponse, EventResponse } from "../api.ts";
import { t } from "../i18n/index.ts";
import { TABS_TYPE } from "../widgets/tabs/widget.ts";
import { getWidget } from "./registry.ts";

/**
 * The export file is exactly the body `POST /dashboards` accepts, so import is
 * parse-and-post with no mapping step. Identity and history (id, version,
 * createdBy, timestamps) are the receiving system's to mint.
 */
export type DashboardExport = {
  name: string;
  description: string | null;
  isTemplate: boolean;
  widgets: DashboardResponse["widgets"];
  templateEvents?: DashboardResponse["templateEvents"];
};

export type WidgetEventPointer = {
  widgetId: string;
  widgetType: string;
  eventId: string;
};

export const TEMPLATE_TAG = "template";

const forkConfig = (config: unknown): unknown => {
  if (!config || typeof config !== "object") return config;
  const rest = { ...(config as Record<string, unknown>) };
  delete rest.eventId;
  if (Array.isArray(rest.tabs)) {
    rest.tabs = rest.tabs.map((tab) => ({ ...tab, config: forkConfig(tab?.config) }));
  }
  return rest;
};

/**
 * Widgets with their content pointer dropped. `eventId` is the one uniform
 * handle on a widget's event chain (note, todo, table, status, schedule all use
 * it), and `useEventDocument` mints a fresh one on first edit when it is absent
 * — so clearing it is what makes a copy its own document instead of a second
 * window onto the original's. Tabs carry child widgets, whose pointers go too.
 */
export const forkWidgets = (widgets: DashboardResponse["widgets"]): DashboardResponse["widgets"] =>
  widgets.map((w) => ({ ...w, config: forkConfig(w.config) }));

type DocumentHolder = Pick<DashboardResponse["widgets"][number], "id" | "type" | "config">;

const tabChildren = (widget: DocumentHolder): DocumentHolder[] => {
  const tabs = (widget.config as { tabs?: unknown } | null)?.tabs;
  if (widget.type !== TABS_TYPE || !Array.isArray(tabs)) return [];
  return tabs.filter(
    (tab): tab is DocumentHolder => typeof tab?.id === "string" && typeof tab?.type === "string",
  );
};

/** Every widget document, including those of widgets inside tabs (keyed by the child's id). */
export const widgetEventPointers = (widgets: DashboardResponse["widgets"]): WidgetEventPointer[] =>
  widgets
    .flatMap((widget) => [widget, ...tabChildren(widget)])
    .flatMap((widget) => {
      if (!getWidget(widget.type)?.document) return [];
      if (!widget.config || typeof widget.config !== "object") return [];
      const { eventId } = widget.config as Record<string, unknown>;
      return typeof eventId === "string"
        ? [{ widgetId: widget.id, widgetType: widget.type, eventId }]
        : [];
    });

export const templateEventFor = (
  pointer: WidgetEventPointer,
  event: EventResponse,
): DashboardResponse["templateEvents"][number] => ({
  widgetId: pointer.widgetId,
  header: event.header,
  type: event.type ?? pointer.widgetType,
  tags: [...new Set([...(event.tags ?? []), TEMPLATE_TAG])],
  ...(event.data === null || event.data === undefined ? {} : { data: event.data }),
});

export const toExportJson = (d: DashboardResponse): string =>
  JSON.stringify(
    {
      name: d.name,
      description: d.description,
      isTemplate: d.isTemplate,
      // The import dialog promises content does not travel with the file; a
      // kept eventId would make that false for an import into this same
      // deployment, where the chain it names still exists.
      widgets: forkWidgets(d.widgets),
      ...(d.templateEvents.length ? { templateEvents: d.templateEvents } : {}),
    },
    null,
    2,
  );

export const exportFilename = (name: string): string => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "dashboard"}.dashboard.json`;
};

export type ImportResult = { ok: true; value: DashboardExport } | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const intAtLeast = (value: unknown, min: number): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= min;

const validateWidgets = (widgets: unknown[]): string | null => {
  if (widgets.length > 50) return t("import.tooManyWidgets", { max: 50 });
  for (const [index, widget] of widgets.entries()) {
    const label = t("import.widgetLabel", { n: index + 1 });
    if (!isRecord(widget)) return t("import.notObject", { label });
    if (typeof widget.id !== "string" || !widget.id.trim()) return t("import.missingId", { label });
    if (widget.id.length > 64) return t("import.idTooLong", { label });
    if (typeof widget.type !== "string" || !widget.type.trim())
      return t("import.missingType", { label });
    if (widget.type.length > 64) return t("import.typeTooLong", { label });
    if (!isRecord(widget.layout)) return t("import.missingLayout", { label });
    const { x, y, w, h } = widget.layout;
    if (!intAtLeast(x, 0) || !intAtLeast(y, 0) || !intAtLeast(w, 1) || !intAtLeast(h, 1)) {
      return t("import.badLayout", { label });
    }
  }
  return null;
};

const validateTemplateEvents = (events: unknown[]): string | null => {
  if (events.length > 400) return t("import.tooManyEvents", { max: 400 });
  for (const [index, event] of events.entries()) {
    const label = t("import.templateEventLabel", { n: index + 1 });
    if (!isRecord(event)) return t("import.notObject", { label });
    if (typeof event.widgetId !== "string" || !event.widgetId.trim())
      return t("import.missingWidgetId", { label });
    if (event.widgetId.length > 64) return t("import.widgetIdTooLong", { label });
    if (typeof event.header !== "string" || !event.header.trim())
      return t("import.missingHeader", { label });
    if (event.header.length > 100) return t("import.headerTooLong", { label });
    if (typeof event.type !== "string" || !event.type.trim())
      return t("import.missingEventType", { label });
    if (event.type.length > 64) return t("import.typeTooLong", { label });
    if (
      event.tags !== undefined &&
      (!Array.isArray(event.tags) || event.tags.some((tag) => typeof tag !== "string" || !tag))
    ) {
      return t("import.badTags", { label });
    }
  }
  return null;
};

/**
 * Validates the dashboard JSON format produced by `toExportJson`. Widget config
 * is intentionally kept opaque here; each widget validates its own config
 * against the registry schema when it renders.
 */
export const parseDashboardImport = (text: string): ImportResult => {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: t("import.notJson") };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return { ok: false, error: t("import.notExportObject") };
  const d = raw as Partial<DashboardExport>;
  if (typeof d.name !== "string" || !d.name.trim())
    return { ok: false, error: t("import.missingName") };
  if (d.name.trim().length > 100)
    return { ok: false, error: t("import.nameTooLong", { max: 100 }) };
  if (d.description !== undefined && d.description !== null && typeof d.description !== "string")
    return { ok: false, error: t("import.descriptionType") };
  if (typeof d.description === "string" && d.description.length > 280)
    return { ok: false, error: t("import.descriptionTooLong", { max: 280 }) };
  if (d.isTemplate !== undefined && typeof d.isTemplate !== "boolean")
    return { ok: false, error: t("import.isTemplateType") };
  if (!Array.isArray(d.widgets)) return { ok: false, error: t("import.missingWidgets") };
  const widgetError = validateWidgets(d.widgets);
  if (widgetError) return { ok: false, error: widgetError };
  if (d.templateEvents !== undefined && !Array.isArray(d.templateEvents))
    return { ok: false, error: t("import.templateEventsType") };
  if (d.templateEvents) {
    const templateEventError = validateTemplateEvents(d.templateEvents);
    if (templateEventError) return { ok: false, error: templateEventError };
  }
  return {
    ok: true,
    value: {
      name: d.name.trim(),
      // Absent, blank and null all mean "no description" — normalise so the
      // list never has to distinguish an empty string from nothing at all.
      description:
        typeof d.description === "string" && d.description.trim() ? d.description.trim() : null,
      isTemplate: d.isTemplate === true,
      widgets: d.widgets,
      ...(d.templateEvents ? { templateEvents: d.templateEvents } : {}),
    },
  };
};
