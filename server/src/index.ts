import "varlock/auto-load";
import { serve } from "@hono/node-server";
import { ENV } from "varlock/env";
import { createApp } from "./app.ts";
import { runMigrations } from "./db/migrate.ts";
import { seedTemplates } from "./db/seed-templates.ts";
import { logger } from "./lib/logger.ts";
import { startDroneWeatherImporter } from "./services/drone-weather/importer.ts";
import { startEventsListener } from "./services/events/events.listener.ts";
import { startRssPolling } from "./services/rss/importer.ts";

const main = async () => {
  const app = createApp();
  if (ENV.OPENDEFENCE_MODE) {
    // Admission may start the pod without injecting Linkerd. Only a meshed
    // process can authenticate the forwarded identities on the application port.
    const ready = await fetch("http://127.0.0.1:4191/ready", {
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    }).catch((cause: unknown) => {
      throw new Error("OpenDefence requires a ready local Linkerd proxy", { cause });
    });
    if (ready.status !== 200) throw new Error("OpenDefence requires a ready local Linkerd proxy");
  }
  await runMigrations();
  await seedTemplates();
  const stopListener = await startEventsListener();
  const stopWeather = startDroneWeatherImporter();
  const stopRss = startRssPolling();

  const server = serve({ fetch: app.fetch, port: ENV.PORT }, ({ port }) => {
    logger.info({ port }, "Server listening");
  });

  // Stop the listener before exiting so container stops don't log spurious
  // reconnect errors. SSE clients recover via Last-Event-ID replay.
  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down");
    server.close();
    await Promise.all([stopRss(), stopWeather(), stopListener()]);
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
};

main().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
