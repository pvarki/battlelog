import "varlock/auto-load";
import { serveStatic } from "@hono/node-server/serve-static";
import { swaggerUI } from "@hono/swagger-ui";
import { OpenAPIHono } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import { pinoLogger } from "hono-pino";
import { ENV } from "varlock/env";
import pkg from "../package.json" with { type: "json" };
import { productHealth } from "./db/health.ts";
import { getOpenDefenceManifest } from "./lib/kraftwerk.ts";
import { logger } from "./lib/logger.ts";
import { openDefenceUser } from "./middleware/user-identity.ts";
import { dashboardRoutes } from "./routes/dashboards/dashboards.routes.ts";
import { moveRoutes } from "./routes/dashboards/move.routes.ts";
import { eventRoutes } from "./routes/events/events.routes.ts";
import { tableQueryRoutes } from "./routes/events/table-query.routes.ts";
import { imageRoutes } from "./routes/images/images.routes.ts";
import { meRoutes } from "./routes/me/me.routes.ts";
import { pushRoutes } from "./routes/push/push.routes.ts";
import { rmRoutes } from "./routes/rmapi/rmapi.routes.ts";
import { rssRoutes } from "./routes/rss/rss.routes.ts";
import { ruleRoutes } from "./routes/rules/rules.routes.ts";
import { MissingImageError } from "./services/events/event-images.ts";
import { RuleConflict } from "./services/events/event-rules.ts";

const joinBase = (path: string) => {
  const base = ENV.BASE_URL.replace(/\/$/, "");
  return `${base}${path}`;
};

export const createApp = () => {
  const app = new OpenAPIHono();

  app.onError((err, c) => {
    if (err instanceof RuleConflict)
      return c.json({ error: err.message, code: "rule_conflict", resourceId: err.resourceId }, 409);
    if (err instanceof MissingImageError) return c.json({ error: err.message }, 400);
    logger.error({ err }, "unhandled error");
    return c.json({ error: "Internal server error" }, 500);
  });

  app.use(
    "*",
    pinoLogger({
      pino: logger,
      // The ingress forwards user certificate material. Log the request path
      // and outcome without copying request or response headers into pod logs.
      http: {
        onReqBindings: (c) => ({ "http.request.method": c.req.method, "url.path": c.req.path }),
        onResBindings: (c) => ({ "http.response.status_code": c.res.status }),
      },
    }),
  );
  app.use(
    "*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["*"],
    }),
  );

  app.get("/healthz", (c) => c.json({ ok: true }));
  if (ENV.RM_API_ENABLED) {
    app.route(joinBase("/rmapi"), rmRoutes);
    app.get(joinBase("/api/v1/healthcheck"), productHealth);
  }
  app.all(joinBase("/rmapi/*"), (c) => c.json({ error: "Not found" }, 404));

  if (ENV.OPENDEFENCE_MODE) {
    if (!ENV.RM_API_ENABLED) throw new Error("OpenDefence requires RM_API_ENABLED");
    getOpenDefenceManifest();
    app.use("*", openDefenceUser);
  }

  // Paths are relative to the server's working directory.
  app.use(
    "/uploads/*",
    serveStatic({ root: "./uploads", rewriteRequestPath: (p) => p.replace(/^\/uploads\//, "/") }),
  );

  for (const versioned of ["/api", "/api/v1"]) {
    const base = joinBase(versioned);
    app.route(base, tableQueryRoutes);
    app.route(base, moveRoutes);
    app.route(base, ruleRoutes);
    app.route(base, imageRoutes);
    app.route(base, eventRoutes);
    app.route(base, dashboardRoutes);
    app.route(base, rssRoutes);
    app.route(base, pushRoutes);
    app.route(base, meRoutes);
  }

  if (ENV.USE_SWAGGER) {
    const openapiPath = joinBase("/openapi.json");
    app.doc(openapiPath, {
      openapi: "3.1.0",
      info: { title: "BattleLog API", version: pkg.version },
    });
    app.get(joinBase("/api-docs"), swaggerUI({ url: openapiPath }));
  }

  // SPA build output (web/dist, cwd-relative to server/). Mounted last so it
  // only serves what no API route matched; unmatched paths fall back to
  // index.html for client-side routing.
  app.use("*", serveStatic({ root: "../web/dist" }));
  // Deploy App serves this path on its own origin. Missing guide assets must return 404.
  if (ENV.OPENDEFENCE_MODE) app.all("/ui/bl/*", (c) => c.notFound());
  app.get("*", serveStatic({ path: "../web/dist/index.html" }));

  return app;
};
