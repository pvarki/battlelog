# BattleLog

Event log for PVARKI's situational-awareness stack: a Hono + Drizzle backend and a React UI in one pnpm workspace.

The backend captures, versions, and queries geo-tagged hybrid-threat events — a PostGIS-backed append-only event log with NATO Admiralty-Code reliability/credibility ratings and Hybrid CoE threat-domain tagging. The UI (`web/`) is a Vite + React SPA (TanStack Router, Mantine) served by the same Hono server in production.

## Quickstart

Prerequisites: a tool-version manager ([mise](https://mise.jdx.dev/) or [asdf](https://asdf-vm.com/)) and Docker. Pinned versions live in [`.tool-versions`](./.tool-versions): Node 24, pnpm 11, [prek](https://github.com/j178/prek) 0.4 (a single-binary reimplementation of `pre-commit`).

For standalone development, set `OPENDEFENCE_MODE=false` in `server/.env`.

```bash
mise install                    # or: asdf install
pnpm install --frozen-lockfile
pnpm -C server exec varlock codegen
prek install                    # register git hooks
docker compose up -d db         # local Postgres + PostGIS
pnpm -C server db:migrate
pnpm dev                        # server on :3000, UI (vite) on :5173
```

Then open:

- UI (dev, hot reload): <http://localhost:5173/> (proxies `/api` to :3000)
- API: <http://localhost:3000/api/v1/events>
- Swagger UI: <http://localhost:3000/api-docs> (enabled by default in dev)
- Health: <http://localhost:3000/healthz>

In production there is no separate UI server: `pnpm build` emits `web/dist`, which Hono serves (with an `index.html` fallback for client-side routes).

### Standalone app and database via Docker

```bash
docker compose up --build       # app + db
```

## Scripts

Root scripts fan out to both packages; run package-specific ones with `pnpm -C server <script>` / `pnpm -C web <script>`.

| Command                              | Purpose                                                      |
| ------------------------------------ | ------------------------------------------------------------ |
| `pnpm dev`                           | Both watch-mode servers (Hono :3000, Vite :5173)             |
| `pnpm build`                         | Compile server to `server/dist`, bundle UI to `web/dist`     |
| `pnpm test`                          | Vitest for the server and web app (start the database first) |
| `pnpm check` / `pnpm check:fix`      | ESLint and Prettier across the workspace                     |
| `pnpm typecheck`                     | Strict server and browser type checks, including tests       |
| `prek run --all-files`               | Run the PVARKI TypeScript pre-commit checks used by CI       |
| `pnpm -C server start`               | Run the compiled server                                      |
| `pnpm -C server db:generate`         | Generate migration from schema diff                          |
| `pnpm -C server db:migrate`          | Apply migrations (ensures `postgis` extension)               |
| `pnpm -C server db:seed` / `db:fake` | Seed / insert fake dev data                                  |
| `pnpm -C server db:studio`           | Drizzle Studio                                               |
| `pnpm -C server perf`                | Load-test suite (see `server/scripts/perf.ts`)               |

## Configuration

All runtime config flows through [varlock](https://varlock.dev/) and is declared in [`server/.env.schema`](./server/.env.schema). Schema changes regenerate `server/src/env.d.ts` via `pnpm -C server exec varlock codegen`. Notable knobs:

- `DATABASE_URL` — Postgres connection (defaults to the local compose DB in dev)
- `USE_SWAGGER` — Swagger UI exposure (on by default in dev)
- `OPENDEFENCE_MODE` defaults to `true`. BattleLog reads its public URL and RASENMAEHER service identity from `/pvarki/kraftwerk-init.json` and requires a ready Linkerd proxy before startup. Standalone deployments must set `OPENDEFENCE_MODE=false` and configure their existing `RM_MTLS_*` settings.
- `RM_API_ENABLED` mounts the RASENMAEHER product API under `/rmapi` and must be enabled for OpenDefence.
- `OTEL_EXPORTER_OTLP_ENDPOINT` — when set, boots the OTel SDK in prod

The web app has one build-time knob, for local dev only: `VITE_PVARKI_DEPLOYMENT` in `web/.env.local` names the PVARKI deployment to talk to (e.g. `diverse-labrador.solution.dev.pvarki.fi`; the chat widget then uses `https://synapse.<deployment>`). Deployed, it's derived from BattleLog's own hostname. See `web/.env.example`.

## Tech stack

Hono · `@hono/zod-openapi` · Drizzle · Postgres + PostGIS · Zod · Pino (ECS JSON on stdout) · OpenTelemetry · varlock · ESLint · Prettier · Vitest · React · Vite · TanStack Router · Mantine

## Docs

- [OpenDefence platform deployment](https://github.com/pvarki/opendefence-platform). The platform registers BattleLog as `bl` and serves its UI and API at `https://bl.<deployment-domain>/`.
- [LICENSE](./LICENSE)
