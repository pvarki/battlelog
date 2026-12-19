import type { ComponentType, LazyExoticComponent } from "react";
import type { z } from "zod";
import type { Widget } from "../api.ts";

export type ChildWidget = Pick<Widget, "id" | "type" | "config">;

export interface WidgetViewProps<TConfig> {
  config: TConfig;
  instanceId: string;
  editMode: boolean;
  dashboardIsTemplate?: boolean;
  updateConfig: (next: TConfig) => void;
  /**
   * Opens this widget's settings drawer. A misconfigured widget is the one
   * place a View must be able to send the user somewhere — telling them to
   * "configure it in settings" without a way there is a dead end.
   */
  onConfigure: () => void;
}

export interface WidgetConfigProps<TConfig> {
  config: TConfig;
  onChange: (next: TConfig) => void;
}

export interface WidgetDocumentDescriptor<TConfig, TDoc> {
  /** Event `type` used when the first save creates the event. */
  eventType: string;
  /** Empty document before an event exists or when loading a missing event. */
  empty: TDoc;
  /** Extract the document from an event's jsonb `data`. */
  parse: (data: unknown) => TDoc;
  /** Event header shown in the log. */
  headerFor: (config: TConfig, doc: TDoc) => string;
  debounceMs?: number;
}

/**
 * The widget contract. One folder per widget under src/widgets/<type>/ with a
 * `widget.ts` default-exporting a descriptor — the glob below discovers it.
 * `type` is the stable id stored in the DB: never rename it.
 * View (and ConfigForm) are React.lazy, so widget code stays out of the
 * initial bundle and only loads when an instance renders.
 */
/**
 * What the widget's (i) button explains. `summary` is the few words shown on
 * hover; the lists open on click — what an operator can do with the widget,
 * and what it does underneath (where data lives, what it sends where).
 */
export interface WidgetHelp {
  summary: string;
  uses: string[];
  technical: string[];
}

/** The headings of the Add widget panel, in the order shown. */
export const WIDGET_GROUPS = {
  events: "Log and events",
  media: "Map and media",
  team: "Team",
  tools: "Tools and layout",
} as const;

export interface WidgetDescriptor<TConfig = unknown, TDoc = unknown> {
  type: string;
  name: string;
  description?: string;
  /** Which heading of the Add widget panel lists it. */
  group: keyof typeof WIDGET_GROUPS;
  /** Required so no widget ships without its (i) explanation. */
  help: WidgetHelp;
  /** Icon for the mobile switcher's bottom nav. */
  Icon?: ComponentType<{ size?: number | string; stroke?: number | string }>;
  /**
   * Whether this widget type is usable on a phone at all. Defaults to true;
   * types that fundamentally need a desktop (pointer, keyboard, width) set
   * false and never appear in the mobile switcher.
   */
  showOnMobile?: boolean;
  /**
   * Applied to the config when its settings close: for values that must not be
   * derived from half-typed input. Returns its argument when nothing changes.
   * `opened` is the config the settings opened with; absent when the widget was
   * added in them. The configs may not match the schema.
   */
  finalizeConfig?: (config: TConfig, opened?: TConfig) => TConfig;
  /** Input typed unknown so schemas may apply defaults (input ≠ output). */
  configSchema: z.ZodType<TConfig, z.ZodTypeDef, unknown>;
  defaultConfig: TConfig;
  /** The settings form draws "Show on mobile" itself, so the drawer doesn't add it on top. */
  ownsShowOnMobile?: boolean;
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
  /**
   * Does a newly added widget need configuring before it is any use? `false`
   * if it works as added, else a test that is true while a required setting is
   * missing: edit mode then fills the widget's ⋯ button with accent ("Needs setup").
   */
  needsSetup: false | ((config: TConfig) => boolean);
  /**
   * Present when the widget owns a versioned event document in addition to its
   * config. The config still stores `eventId`; this is the explicit registry
   * contract that tells shared code how to load/save that document.
   */
  document?: WidgetDocumentDescriptor<TConfig, TDoc>;
  /**
   * Offers "Print" in the widget menu. Off by default: a printable View must
   * render a `.print-only` layout beside its `.screen-only` UI, marked
   * `data-print-pending` while its content is still loading (see print.css).
   */
  printable?: boolean;
  /**
   * Child widgets a container renders. The one on show is marked
   * `data-active-child={child.id}`; the menu offers to print it when its type is
   * printable. Hidden children can't print: Mantine keeps them in a hidden
   * <Activity>, unrendered and with their data unloaded.
   */
  childWidgets?: (config: TConfig) => ChildWidget[];
  /** The config with `children` in place of what `childWidgets` returned. Required with it. */
  withChildWidgets?: (config: TConfig, children: ChildWidget[]) => TConfig;
  View: LazyExoticComponent<ComponentType<WidgetViewProps<TConfig>>>;
  ConfigForm?: LazyExoticComponent<ComponentType<WidgetConfigProps<TConfig>>>;
}

// Each widget declares its config and document types at the export site.
// At discovery time its config is unknown until checked by its own schema.
const modules = import.meta.glob<{ default: WidgetDescriptor }>("../widgets/*/widget.ts", {
  eager: true,
});

export const registry: ReadonlyMap<string, WidgetDescriptor> = new Map(
  Object.values(modules).map((m) => [m.default.type, m.default]),
);

export const getWidget = (type: string): WidgetDescriptor | undefined => registry.get(type);

export type ValidationResult =
  | { ok: true; value: unknown }
  | { ok: false; reason: "unknown-type" | "invalid-config"; details?: string };

export const validateWidgetConfig = (type: string, config: unknown): ValidationResult => {
  const descriptor = registry.get(type);
  if (!descriptor) return { ok: false, reason: "unknown-type" };
  const result = descriptor.configSchema.safeParse(config ?? {});
  if (!result.success) {
    return {
      ok: false,
      reason: "invalid-config",
      details: result.error.issues.map((i) => i.message).join("; "),
    };
  }
  return { ok: true, value: result.data };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isChildWidget = (value: unknown): value is ChildWidget =>
  isRecord(value) && typeof value.id === "string" && typeof value.type === "string";

// Stored and imported configs are unvalidated, so a container's descriptor may
// see a malformed config here; only well-formed children are traversed.
const rawChildren = (widget: ChildWidget): unknown[] => {
  const children = isRecord(widget.config)
    ? getWidget(widget.type)?.childWidgets?.(widget.config)
    : undefined;
  return Array.isArray(children) ? children : [];
};

export const childWidgetsOf = (widget: ChildWidget): ChildWidget[] =>
  rawChildren(widget).filter(isChildWidget);

/** The widget's config with `fn` applied to each child; unchanged for non-containers. */
export const mapChildWidgets = (
  widget: ChildWidget,
  fn: (child: ChildWidget) => ChildWidget,
): unknown => {
  const withChildWidgets = getWidget(widget.type)?.withChildWidgets;
  const children = rawChildren(widget);
  if (!withChildWidgets || children.length === 0) return widget.config;
  return withChildWidgets(
    widget.config,
    children.map((child) => (isChildWidget(child) ? fn(child) : child)) as ChildWidget[],
  );
};

/**
 * The widget's config after `finalizeConfig`, its children's included; the
 * same object when nothing changes. `opened` is the widget as its settings
 * opened.
 */
export const finalizedConfig = (widget: ChildWidget, opened?: ChildWidget): unknown => {
  const finalize = getWidget(widget.type)?.finalizeConfig;
  if (finalize) {
    return isRecord(widget.config) ? finalize(widget.config, opened?.config) : widget.config;
  }
  const openedChildren = opened ? childWidgetsOf(opened) : [];
  let changed = false;
  const config = mapChildWidgets(widget, (child) => {
    const next = finalizedConfig(
      child,
      openedChildren.find((c) => c.id === child.id),
    );
    if (next === child.config) return child;
    changed = true;
    return { ...child, config: next };
  });
  return changed ? config : widget.config;
};
