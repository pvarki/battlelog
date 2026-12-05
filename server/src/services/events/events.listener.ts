import "varlock/auto-load";
import { asc, gt, inArray } from "drizzle-orm";
import pg from "pg";
import { ENV } from "varlock/env";
import { db } from "../../db/client.ts";
import type { EventRow } from "../../db/schema.ts";
import { events } from "../../db/schema.ts";
import { logger } from "../../lib/logger.ts";
import { eventsEmitter } from "./events.emitter.ts";

const RECONNECT_DELAY_MS = 3000;

/**
 * Feeds {@link eventsEmitter} from the Postgres `events_new` channel (see the
 * `events_notify` trigger). Runs on a dedicated connection — LISTEN is
 * per-session state, so it can't live on pooled connections. Reconnects with a
 * fixed delay and replays rows inserted while disconnected.
 */
export const startEventsListener = (): (() => Promise<void>) => {
  let stopped = false;
  let client: pg.Client | undefined;
  let lastSeenId: string | undefined;

  const emitRow = (row: EventRow) => {
    // Concurrent feed transactions can commit in a different order than their UUIDs.
    // The highest ID is a replay cursor, not a reason to drop a live notification.
    if (!lastSeenId || row.id > lastSeenId) lastSeenId = row.id;
    eventsEmitter.emitNew(row);
  };

  // ponytail: id > lastSeenId can miss a concurrent transaction that commits
  // late with an earlier uuid; track a commit-ordered cursor if that ever matters.
  const catchUp = async () => {
    if (!lastSeenId) return; // first connect: live-only, nothing to replay
    const missed = await db
      .select()
      .from(events)
      .where(gt(events.id, lastSeenId))
      .orderBy(asc(events.id));
    for (const row of missed) emitRow(row);
    if (missed.length) logger.info({ count: missed.length }, "events listener: replayed rows");
    return new Set(missed.map((row) => row.id));
  };

  const run = async () => {
    while (!stopped) {
      const c = new pg.Client({ connectionString: ENV.DATABASE_URL });
      client = c;

      // Batch notifications (one per insert), holding new arrivals until replay has finished.
      let pending: string[] = [];
      let ready = false;
      let draining = false;
      const drain = async () => {
        if (draining) return;
        draining = true;
        try {
          while (pending.length) {
            const batch = pending.splice(0, 500);
            const rows = await db
              .select()
              .from(events)
              .where(inArray(events.id, batch))
              .orderBy(asc(events.id));
            for (const row of rows) emitRow(row);
          }
        } catch (err) {
          // Can't just log and move on: the next drain would advance lastSeenId
          // past the failed rows forever. Drop the connection instead, so the
          // reconnect's catchUp() replays them.
          logger.error({ err }, "events listener: failed to fetch notified rows, reconnecting");
          pending.length = 0;
          await c.end().catch(() => {});
        } finally {
          draining = false;
        }
        if (pending.length) void drain();
      };
      c.on("notification", (msg) => {
        if (!msg.payload) return;
        pending.push(msg.payload);
        if (ready) void drain();
      });

      const closed = new Promise<void>((resolve) => {
        c.on("error", (err) => {
          logger.error({ err }, "events listener: connection error");
          resolve();
        });
        c.on("end", () => resolve());
      });
      try {
        await c.connect();
        await c.query("LISTEN events_new");
        const replayed = await catchUp();
        if (replayed?.size) {
          // Finish a round trip on the LISTEN connection so notifications for rows already
          // visible to the replay query have arrived. Only exact overlaps are duplicates.
          await c.query("SELECT 1");
          pending = pending.filter((id) => !replayed.has(id));
        }
        ready = true;
        void drain();
        logger.info("events listener connected");
        await closed;
      } catch (err) {
        logger.error({ err }, "events listener: connection failed");
      }
      await c.end().catch(() => {});
      if (!stopped) {
        logger.warn("events listener disconnected, reconnecting");
        await new Promise((r) => setTimeout(r, RECONNECT_DELAY_MS));
      }
    }
  };

  void run();

  return async () => {
    stopped = true;
    await client?.end().catch(() => {});
  };
};
