import "varlock/auto-load";
import pg from "pg";
import { ENV } from "varlock/env";
import { logger } from "../../lib/logger.ts";
import { eventsEmitter } from "./events.emitter.ts";
import { getStreamCursor, listEventsSince, REPLAY_LIMIT } from "./events.service.ts";

const RECONNECT_DELAY_MS = 3000;

/** NOTIFY wakes the reader. The database retains its place across disconnects. */
export const startEventsListener = async (): Promise<() => Promise<void>> => {
  // Capture a baseline before serving HTTP. Inserts before LISTEN becomes ready
  // are included in the first read, even if their notifications have passed.
  let { position } = await getStreamCursor();
  let stopped = false;
  let client: pg.Client | undefined;

  const run = async () => {
    while (!stopped) {
      const c = new pg.Client({ connectionString: ENV.DATABASE_URL });
      client = c;
      let pending = true;
      let closed = false;
      let onWake: (() => void) | undefined;
      const wake = () => {
        pending = true;
        onWake?.();
      };
      c.on("notification", wake);
      c.on("error", (err) => {
        logger.error({ err }, "events listener: connection error");
        closed = true;
        wake();
      });
      c.on("end", () => {
        closed = true;
        wake();
      });
      try {
        await c.connect();
        await c.query("LISTEN events_new");
        logger.info("events listener connected");
        while (!stopped && !closed) {
          if (!pending) {
            await new Promise<void>((resolve) => {
              onWake = resolve;
            });
            onWake = undefined;
            continue;
          }
          // Notifications arriving during this read schedule another pass.
          pending = false;
          const rows = await listEventsSince(position);
          for (const row of rows) {
            eventsEmitter.emitNew(row);
            position = row.streamPosition;
          }
          if (rows.length === REPLAY_LIMIT) pending = true;
        }
      } catch (err) {
        logger.error({ err }, "events listener: failed to read stream");
      }
      await c.end().catch(() => {});
      client = undefined;
      if (!stopped) {
        logger.warn("events listener disconnected, reconnecting");
        await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
      }
    }
  };

  const running = run();
  return async () => {
    stopped = true;
    await client?.end().catch(() => {});
    await running;
  };
};
