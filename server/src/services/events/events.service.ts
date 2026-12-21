import { and, asc, desc, eq, getTableColumns, gt, isNull, lt, sql } from "drizzle-orm";
import { NIL, v7 as uuidv7 } from "uuid";
import { db } from "../../db/client.ts";
import {
  type EventInsert,
  type EventRow,
  events,
  eventStream,
  type StreamEvent,
} from "../../db/schema.ts";
import { linkEventImages } from "./event-images.ts";
import { applyRules, isHead, protectClaim, rulesForWrite } from "./event-rules.ts";
import { buildEventsWhere, type EventsFilter } from "./events.filter.ts";

export type CreateEventInput = Omit<
  EventInsert,
  "id" | "eventId" | "updateFor" | "createdAt" | "diaryNumber"
> & {
  /** Give the entry the diary's next number. */
  diary?: boolean;
};

export type UpdateEventPatch = Partial<
  Omit<
    EventInsert,
    "id" | "eventId" | "updateFor" | "createdAt" | "createdBy" | "diaryNumber" | "idempotencyKey"
  >
>;

// Held to the end of the transaction, so diary numbers are given one at a time and without gaps.
const DIARY_LOCK = 0x6469_6172;

const nextDiaryNumber = async (tx: Pick<typeof db, "execute">) => {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${DIARY_LOCK})`);
  return sql<number>`(SELECT COALESCE(MAX(${events.diaryNumber}), 0) + 1 FROM ${events})`;
};

/** Thrown when a concurrent update already superseded the head this update was based on. */
export class ConcurrentUpdateError extends Error {
  constructor(eventId: string) {
    super(`Event ${eventId} was updated concurrently`);
    this.name = "ConcurrentUpdateError";
  }
}

const isUpdateForConflict = (err: unknown): boolean => {
  // drizzle may throw the pg DatabaseError directly or wrapped as `cause`
  const e = err as { code?: unknown; constraint?: unknown; cause?: unknown } | null;
  const pg = (e?.code ? e : e?.cause) as { code?: unknown; constraint?: unknown } | undefined;
  return pg?.code === "23505" && pg?.constraint === "events_update_for_unique";
};

export const createEventWithRules = async (
  { diary, ...input }: CreateEventInput,
  connection: Pick<typeof db, "transaction"> = db,
  id = uuidv7(),
) =>
  connection.transaction(async (tx) => {
    const rules = await rulesForWrite(tx, input.type);
    const diaryNumber = diary ? await nextDiaryNumber(tx) : null;
    const [inserted] = await tx
      .insert(events)
      .values({ ...input, id, eventId: id, updateFor: null, diaryNumber })
      .onConflictDoNothing({
        target: [events.createdBy, events.idempotencyKey],
        where: sql`update_for IS NULL AND idempotency_key IS NOT NULL`,
      })
      .returning();
    // The unique index also covers a retry arriving before the first transaction commits.
    let row = inserted;
    if (!row && input.idempotencyKey) {
      [row] = await tx
        .select()
        .from(events)
        .where(
          and(
            eq(events.createdBy, input.createdBy),
            eq(events.idempotencyKey, input.idempotencyKey),
            isNull(events.updateFor),
          ),
        );
    }
    if (!row) throw new Error("createEvent: insert returned no row");
    if (inserted) {
      await linkEventImages(tx, row);
      await applyRules(tx, rules, null, row, input.createdBy);
    }
    const managedWriteBacks = rules
      .filter((r) => r.sourceType === row.type)
      .flatMap((r) => r.targets.map((t) => [t.reference, t.field]));
    return { row, managedWriteBacks };
  });

export const createEvent = async (
  input: CreateEventInput,
  connection: Pick<typeof db, "transaction"> = db,
  id = uuidv7(),
): Promise<EventRow> => (await createEventWithRules(input, connection, id)).row;

/**
 * Insert a new version row for the given logical event. Reads the current
 * head, applies `patch`, and inserts a new row with `updateFor = head.id`.
 * Linear-history is enforced at the DB by the unique constraint on
 * `update_for` — concurrent updates throw {@link ConcurrentUpdateError}.
 * `baseId` widens that to the whole edit session: the version the caller
 * loaded must still be the head, or the update is rejected the same way.
 */
export const updateEvent = async (
  eventId: string,
  patch: UpdateEventPatch,
  updatedBy: string,
  baseId?: string,
  connection: Pick<typeof db, "transaction"> = db,
): Promise<EventRow | null> => {
  try {
    return await connection.transaction(async (tx) => {
      const [head] = await tx
        .select()
        .from(events)
        .where(and(eq(events.eventId, eventId), isHead));
      if (!head) return null;
      if (baseId && head.id !== baseId) throw new ConcurrentUpdateError(eventId);

      const rules = await rulesForWrite(tx, head.type, patch.type);
      await protectClaim(tx, rules, head, { ...head, ...patch });
      const next: EventInsert = {
        ...head,
        ...patch,
        id: uuidv7(),
        eventId: head.eventId,
        updateFor: head.id,
        updatedBy,
        createdAt: new Date(),
      };
      const [row] = await tx.insert(events).values(next).returning();
      if (!row) throw new Error("updateEvent: insert returned no row");
      await linkEventImages(tx, row);
      await applyRules(tx, rules, head, row, updatedBy);
      return row;
    });
  } catch (err) {
    if (isUpdateForConflict(err)) throw new ConcurrentUpdateError(eventId);
    throw err;
  }
};

/** Returns the current head row for the given logical eventId. */
export const getEvent = async (eventId: string): Promise<EventRow | null> => {
  const [row] = await db
    .select()
    .from(events)
    .where(and(eq(events.eventId, eventId), isHead));
  return row ?? null;
};

/** Max rows per SSE replay; a full page makes the stream close so the client reconnects for the next page. */
export const REPLAY_LIMIT = 500;

/** Resolve a browser's UUID to its commit position, or start a fresh stream at the head. */
export const getStreamCursor = async (id?: string) => {
  const [cursor] = await db
    .select({ id: eventStream.eventRowId, position: eventStream.position })
    .from(eventStream)
    .where(id ? eq(eventStream.eventRowId, id) : undefined)
    .orderBy(desc(eventStream.position))
    .limit(1);
  // An empty database or a cursor whose row is gone can safely replay from the beginning.
  return cursor ?? { id: NIL, position: 0n };
};

/** Read the same commit-ordered log for LISTEN catch-up and browser replay. */
export const listEventsSince = async (
  position: bigint,
  filter?: EventsFilter,
): Promise<StreamEvent[]> => {
  const where = filter && buildEventsWhere({ ...filter, includeHistory: true });
  return db
    .select({ ...getTableColumns(events), streamPosition: eventStream.position })
    .from(eventStream)
    .innerJoin(events, eq(events.id, eventStream.eventRowId))
    .where(and(gt(eventStream.position, position), where))
    .orderBy(asc(eventStream.position))
    .limit(REPLAY_LIMIT);
};

/** When an event happened: its event time, else when it was logged. Indexed as `events_happened_id_idx`. */
const happened = sql`COALESCE(${events.eventTime}, ${events.createdAt})`;

// UUIDs order the list, but only the stream orders versions across writers.
// The deferred trigger hasn't assigned a position yet inside a writing transaction.
export const eventRows = (connection: Pick<typeof db, "select"> = db) =>
  connection
    .select({ ...getTableColumns(events), streamPosition: eventStream.position })
    .from(events)
    .leftJoin(eventStream, eq(events.id, eventStream.eventRowId));

// Ordered by id, not createdAt: ids are UUIDv7 (same chronology), but unique —
// createdAt ties made offset page boundaries able to duplicate or skip rows.
// By happened time, id breaks ties, and the cursor row (any version, so a newer
// edit can't move the boundary) is looked up to know where the page ends.
export const listEvents = async (
  filter: EventsFilter,
  connection: Pick<typeof db, "select"> = db,
) => {
  const where = buildEventsWhere(filter);
  const byHappened = filter.sort === "happened";
  const after = !filter.cursor
    ? undefined
    : byHappened
      ? sql`(${happened}, ${events.id}) < (
          SELECT COALESCE(c.event_time, c.created_at), c.id FROM ${events} c WHERE c.id = ${filter.cursor}
        )`
      : lt(events.id, filter.cursor);
  return eventRows(connection)
    .where(after ? and(after, where) : where)
    .orderBy(...(byHappened ? [desc(happened), desc(events.id)] : [desc(events.id)]))
    .limit(filter.limit)
    .offset(filter.cursor ? 0 : filter.offset);
};
