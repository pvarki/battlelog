import "varlock/auto-load";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, test, vi } from "vitest";
import { db, pool } from "../../db/client.ts";
import { events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventsEmitter } from "./events.emitter.ts";
import { startEventsListener } from "./events.listener.ts";
import { createEvent } from "./events.service.ts";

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

  test("delivers committed rows even when feed transactions finish out of UUID order", {
    timeout: 15_000,
  }, async () => {
    const stop = startEventsListener();
    const received = new Set<string>();
    const unsubscribe = eventsEmitter.onNew((row) => {
      if (row.createdBy === runId) received.add(row.id);
    });
    try {
      // The listener connects asynchronously with no ready signal; insert
      // until a notification gets through.
      for (let i = 0; i < 20 && received.size === 0; i++) {
        await createEvent({ createdBy: runId, updatedBy: null, header: `ping ${i}` });
        await new Promise((r) => setTimeout(r, 250));
      }
      expect(received.size).toBeGreaterThan(0);
      const late = await db.transaction(async (tx) => {
        const earlier = await createEvent(
          { createdBy: runId, type: "rss-news", header: "First feed" },
          tx,
        );
        const later = await createEvent({
          createdBy: runId,
          type: "rss-news",
          header: "Second feed",
        });
        await vi.waitFor(() => expect(received.has(later.id)).toBe(true));
        return earlier;
      });
      await vi.waitFor(() => expect(received.has(late.id)).toBe(true));
    } finally {
      unsubscribe();
      await stop();
    }
  });
});
