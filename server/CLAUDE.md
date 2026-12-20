# server/

Hono + Drizzle + PostgreSQL/PostGIS backend (`@hono/zod-openapi`), serving both the API and the built SPA (`../web/dist`).

## Layout

| Path                                     | Job                                                                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app.ts`                             | Composes `OpenAPIHono`, global error mapping (`RuleConflict` → 409, `MissingImageError` → 400), middleware, route mounts, Swagger, and static SPA fallback. |
| `src/index.ts`, `src/instrumentation.ts` | HTTP server startup, background importers (RSS, drone weather), Postgres NOTIFY listener, and OTel bootstrap (`--import ./dist/instrumentation.js`).        |
| `src/routes/<feature>/`                  | `<feature>.apiSchema.ts` (Zod OpenAPI schemas — shared with `web/` via `@server/*`), `<feature>.routes.ts`, `<feature>.handlers.ts`, and `*.test.ts`.       |
| `src/services/`                          | Domain logic (`events/`, `dashboards/`, `rss/`, `drone-weather/`).                                                                                          |
| `src/db/`                                | `schema.ts`, `client.ts` (`pg.Pool`, `db`), `migrate.ts`, `health.ts`, `seed-templates.ts`, `test-helpers.ts`.                                              |
| `src/middleware/user-identity.ts`        | mTLS / Linkerd identity extraction (`openDefenceUser` and `userIdentity`, setting `c.var.userCn`).                                                          |
| `src/lib/`                               | `logger.ts` (Pino ECS), `client-cert.ts`, `kraftwerk.ts`.                                                                                                   |

## Invariants

- **Dual API mount:** `createApp()` mounts every API router under both `/api` and `/api/v1` (with `BASE_URL` prefix). Mount new routers in that loop, and register narrower paths (`tableQueryRoutes`, `moveRoutes`) before wildcard routers (`eventRoutes`, `dashboardRoutes`).
- **Env config via varlock:** Declare new env vars in `server/.env.schema` and run `pnpm codegen` (`varlock codegen` → gitignored `server/src/env.d.ts`). Never read `process.env` directly for app config.
- **No request/response headers in logs:** Ingress forwards user certificate material — `pinoLogger` intentionally logs only method, path, and status.
- **OpenDefence vs standalone:** In `OPENDEFENCE_MODE=true`, `openDefenceUser` gates all routes via Linkerd (`l5d-client-id`) + verified `Callsign`, and missing `/ui/bl/*` assets return 404 (not `index.html`).
- **Append-only events & migrations:** PATCH creates a new row with `update_for`; never hand-write Drizzle migrations (edit `src/db/schema.ts` → `pnpm -C server db:generate` → `pnpm -C server db:migrate`).

## Tests

- `pnpm -C server test` (or single file: `pnpm -C server exec vitest run src/path/to/file.test.ts`).
- `src/db/test-helpers.ts` exports `checkDbUp(suite)`: integration suites skip locally when Postgres is down unless `CI` or `REQUIRE_DB=1` is set (`pnpm verify` sets `REQUIRE_DB=1`). Always run `docker compose up -d db` before claiming server changes pass.
- `vitest.config.ts` forces `NODE_ENV=development` and `OPENDEFENCE_MODE=false`.
