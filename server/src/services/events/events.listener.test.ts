import "varlock/auto-load";
import { eq, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, describe, expect, test, vi } from "vitest";
import { db, pool } from "../../db/client.ts";
import { events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventsEmitter } from "./events.emitter.ts";
import { eventsFilterSchema } from "./events.filter.ts";
import { startEventsListener } from "./events.listener.ts";
import { createEvent, getStreamCursor, listEventsSince } from "./events.service.ts";

// Integration test: requires the local compose DB (docker compose up -d db).
// Pins the whole realtime chain: events_notify trigger → events_new channel →
// listener → emitter. A migration renaming any of those breaks streaming
// silently everywhere else — this is the only test that would catch it.
const dbUp = await checkDbUp("events.listener test");

const runId = `listener-test-${Date.now()}`;

describe.runIf(dbUp)("events listener", () => {
  afterAll(async () => {
    await db.delete(events).where(eq(events.createdBy, runId));
    await pool.end();
  });

  test("delivers inserted rows to the emitter via NOTIFY", { timeout: 15_000 }, async () => {
    const stop = await startEventsListener();
    const received: string[] = [];
    const unsubscribe = eventsEmitter.onNew((row) => {
      if (row.createdBy === runId) received.push(row.id);
    });
    try {
      const event = await createEvent({ createdBy: runId, updatedBy: null, header: "first event" });
      await vi.waitFor(() => expect(received).toEqual([event.id]), { timeout: 5000 });
    } finally {
      unsubscribe();
      await stop();
    }
  });

  test(
    "live delivery and replay include a lower UUID committed after the cursor",
    {
      timeout: 15_000,
    },
    async () => {
      const stop = await startEventsListener();
      const received: string[] = [];
      const unsubscribe = eventsEmitter.onNew((row) => {
        if (row.createdBy === runId) received.push(row.id);
      });
      const slowId = uuidv7();
      const fastId = uuidv7();
      expect(slowId < fastId).toBe(true);
      const values = (id: string) => ({
        id,
        eventId: id,
        createdBy: runId,
        header: "commit order",
      });
      try {
        const baseline = await db.transaction(async (slow) => {
          await slow.insert(events).values(values(slowId));
          // A separate writer can finish while the lower UUID is still uncommitted.
          await db.transaction(async (fast) => {
            await fast.execute(sql`SET LOCAL lock_timeout = '4s'`);
            await fast.insert(events).values(values(fastId));
          });
          const head = await getStreamCursor();
          expect(head.position).toBeGreaterThanOrEqual((await getStreamCursor(fastId)).position);
          return head;
        });

        const rows = await listEventsSince(
          baseline.position,
          eventsFilterSchema.parse({ createdBy: runId }),
        );
        expect(rows.map((row) => row.id)).toEqual([slowId]);
        await vi.waitFor(() => expect(received).toEqual([fastId, slowId]), { timeout: 5000 });
      } finally {
        unsubscribe();
        await stop();
      }
    },
  );
});
