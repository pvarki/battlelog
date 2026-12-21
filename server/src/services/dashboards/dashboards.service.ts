import { and, desc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { db, type Transaction } from "../../db/client.ts";
import type {
  DashboardInsert,
  DashboardRow,
  DashboardTemplateEvent,
  DashboardWidget,
} from "../../db/schema.ts";
import { dashboards, events } from "../../db/schema.ts";
import { createEvent } from "../events/events.service.ts";

export type CreateDashboardInput = Omit<
  DashboardInsert,
  "id" | "version" | "createdAt" | "updatedAt"
>;
export type UpdateDashboardPatch = Partial<
  Pick<DashboardInsert, "name" | "description" | "templateEvents">
> & {
  widgets?: (DashboardWidget & { forkEvents?: DashboardTemplateEvent[] })[];
};

/**
 * Thrown when a template name is already taken. Template names are the seeding
 * upsert key (a partial unique index), so this is a real constraint the caller
 * has to be able to explain — not an accident worth a 500.
 */
export class DuplicateTemplateNameError extends Error {
  constructor(name: string) {
    super(`A template named "${name}" already exists`);
    this.name = "DuplicateTemplateNameError";
  }
}

const isUniqueViolation = (err: unknown, constraint: string): boolean =>
  typeof err === "object" &&
  err !== null &&
  (err as { code?: unknown }).code === "23505" &&
  (err as { constraint?: unknown }).constraint === constraint;

/** Thrown when the caller's version is stale — the dashboard was edited elsewhere. */
export class VersionConflictError extends Error {
  constructor(id: string) {
    super(`Dashboard ${id} was edited elsewhere`);
    this.name = "VersionConflictError";
  }
}

const TEMPLATE_TAG = "template";

const withTemplateTag = (tags: string[] | null | undefined): string[] => [
  ...new Set([...(tags ?? []), TEMPLATE_TAG]),
];

export const listDashboards = async (): Promise<DashboardRow[]> =>
  db.select().from(dashboards).orderBy(desc(dashboards.createdAt));

export const getDashboard = async (id: string): Promise<DashboardRow | null> => {
  const [row] = await db.select().from(dashboards).where(eq(dashboards.id, id));
  return row ?? null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Container widget types and the config key holding their child widgets; each
 * child owns its own document, keyed in templateEvents by the child's id.
 * Mirrors the web descriptors' `childWidgets` (web/src/widgets/<type>/widget.ts).
 */
export const CHILD_WIDGET_KEYS: Record<string, string> = { tabs: "tabs" };

const withForkedTemplateEvents = (
  widgets: DashboardWidget[],
  templateEvents: DashboardTemplateEvent[],
): {
  widgets: DashboardWidget[];
  eventRows: (typeof events.$inferInsert)[];
} => {
  const documents = new Map(templateEvents.map((doc) => [doc.widgetId, doc]));
  const eventRows: (typeof events.$inferInsert)[] = [];

  const forkDocument = <T extends { id: string; config?: unknown }>(item: T): T => {
    const document = documents.get(item.id);
    if (!document) return item;

    const id = uuidv7();
    eventRows.push({
      id,
      eventId: id,
      updateFor: null,
      createdBy: "",
      updatedBy: null,
      header: document.header,
      type: document.type,
      data: document.data ?? null,
      eventTime: null,
      tags: withTemplateTag(document.tags),
      hcoeDomains: null,
      admiraltyReliability: null,
      admiraltyAccuracy: null,
      location: null,
      locationPoint: null,
      inputSource: null,
      sourceUri: null,
    });
    return { ...item, config: { ...(isRecord(item.config) ? item.config : {}), eventId: id } };
  };

  const forkChildren = (widget: DashboardWidget): DashboardWidget => {
    const key = Object.hasOwn(CHILD_WIDGET_KEYS, widget.type)
      ? CHILD_WIDGET_KEYS[widget.type]
      : undefined;
    const config = isRecord(widget.config) ? widget.config : undefined;
    const children = key && config?.[key];
    if (!key || !Array.isArray(children)) return widget;
    return {
      ...widget,
      config: {
        ...config,
        [key]: children.map((child) =>
          isRecord(child) && typeof child.id === "string"
            ? forkDocument({ ...child, id: child.id })
            : child,
        ),
      },
    };
  };

  return { widgets: widgets.map((w) => forkChildren(forkDocument(w))), eventRows };
};

/**
 * Insert one dashboard (forking its template events into a fresh chain) inside
 * a caller-supplied transaction. Kept tx-scoped so {@link createDashboards} can
 * land a whole batch atomically — one rollback undoes every insert in it.
 */
const insertDashboard = async (
  input: CreateDashboardInput,
  tx: Transaction,
): Promise<DashboardRow> => {
  const templateEvents = input.templateEvents ?? [];
  const widgets = input.widgets ?? [];
  const forked = input.isTemplate
    ? { widgets, eventRows: [] }
    : withForkedTemplateEvents(widgets, templateEvents);
  const eventRows = forked.eventRows.map((row) => ({ ...row, createdBy: input.createdBy }));
  for (const row of eventRows) await createEvent(row, tx, row.id);

  const [row] = await tx
    .insert(dashboards)
    .values({
      ...input,
      widgets: forked.widgets,
      templateEvents: input.isTemplate ? templateEvents : [],
      id: uuidv7(),
      version: uuidv7(),
    })
    .returning();
  if (!row) throw new Error("createDashboard: insert returned no row");
  return row;
};

/**
 * Create several dashboards in one transaction: all land or none do. Multi-
 * template import uses this so a mid-batch failure can't leave the list with
 * half the chosen views and no sign the rest were meant to be there. The
 * unique-name index is caught per item so the 409 can name the one that
 * collided rather than the whole batch.
 */
export const createDashboards = async (inputs: CreateDashboardInput[]): Promise<DashboardRow[]> =>
  db.transaction(async (tx) => {
    const rows: DashboardRow[] = [];
    for (const input of inputs) {
      try {
        rows.push(await insertDashboard(input, tx));
      } catch (err) {
        if (isUniqueViolation(err, "dashboards_template_name_unique")) {
          throw new DuplicateTemplateNameError(input.name);
        }
        throw err;
      }
    }
    return rows;
  });

export const createDashboard = async (input: CreateDashboardInput): Promise<DashboardRow> => {
  const [row] = await createDashboards([input]);
  if (!row) throw new Error("createDashboard: insert returned no row");
  return row;
};

/**
 * Optimistic concurrency: the update only applies if `expectedVersion` still
 * matches. A miss means either the row is gone (null) or someone else saved
 * in between ({@link VersionConflictError}).
 */
export const updateDashboard = async (
  id: string,
  patch: UpdateDashboardPatch,
  updatedBy: string,
  expectedVersion: string,
): Promise<DashboardRow | null> => {
  const save = (connection: Pick<typeof db, "update">, changes: UpdateDashboardPatch) =>
    connection
      .update(dashboards)
      .set({ ...changes, updatedBy, updatedAt: new Date(), version: uuidv7() })
      .where(and(eq(dashboards.id, id), eq(dashboards.version, expectedVersion)))
      .returning();
  const widgets = patch.widgets;
  const [row] = widgets?.some((widget) => widget.forkEvents)
    ? await db.transaction(async (tx) => {
        const eventRows: (typeof events.$inferInsert)[] = [];
        const templateEvents = patch.templateEvents?.slice();
        const next = widgets.flatMap(({ forkEvents, ...widget }) => {
          if (!forkEvents) return [widget];
          const forked = withForkedTemplateEvents([widget], forkEvents);
          eventRows.push(...forked.eventRows);
          templateEvents?.push(...forkEvents);
          return forked.widgets;
        });
        const saved = await save(tx, {
          ...patch,
          widgets: next,
          templateEvents,
        });
        // Check the version first. A retry or stale layout must never create stray events.
        if (saved[0]) {
          for (const event of eventRows) {
            const tags = saved[0].isTemplate
              ? event.tags
              : event.tags?.filter((t) => t !== TEMPLATE_TAG);
            await createEvent({ ...event, tags, createdBy: updatedBy }, tx, event.id);
          }
        }
        return saved;
      })
    : await save(db, patch);
  if (row) return row;
  const exists = await getDashboard(id);
  if (!exists) return null;
  throw new VersionConflictError(id);
};

export const deleteDashboard = async (id: string): Promise<boolean> => {
  const rows = await db
    .delete(dashboards)
    .where(eq(dashboards.id, id))
    .returning({ id: dashboards.id });
  return rows.length > 0;
};
