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

## Event rules and images

On a desktop screen, open the **⋯** menu at the bottom of the views panel and choose **Event rules** to configure a source event type, a field in its data, and the reference fields whose targets should change. Form event types have the prefix `form-`. Each target can have its own eligibility, assignment, release, and completion values. Preview checks existing assignments in a rolled-back transaction. Enabling the rule reconciles them atomically. Disabling it releases its active reservations. Rules may update text, numbers, or booleans. Linked updates are versioned and audited, and a circular dependency rolls the transaction back. A conflicting booking returns HTTP 409 with the unavailable resource ID. Form write-backs for fields managed by an enabled rule are handled by the server. API clients patching an event replace its entire `data` object and should include any references they want to keep.

Set `RULE_EDITORS` to a comma-separated list of verified callsigns to grant rule management. Standalone local development allows the anonymous editor when identity enforcement is off and the list is empty.

Use **Events → Upload images** to publish one `image` event per picture. Edit the captions before publishing to change the event headers. Tags and optional coordinates apply to the whole selection. Cancelling leaves the log unchanged. Form and curated gallery uploads remain attachments in their own workflows.

Filter widgets by event type `image`. In **Event feed**, select the **Image** column. In **Event Table**, choose **Add image column**. In **Image gallery**, choose **Event image field** and keep the field set to `images`. The gallery can publish new pictures with its tags.

API clients first stage each picture with `POST /api/v1/images`, then send one `POST /api/v1/events` per returned ID. An image event requires exactly one picture in `data.images`.

```json
{
  "type": "image",
  "header": "North gate",
  "data": {
    "images": [{ "kind": "battlelog-image", "imageId": "<returned UUID>", "caption": "North gate" }]
  }
}
```

A curated gallery can also choose an existing event photo and give it a gallery-specific caption. The form **Images** field, Event Table image column, and gallery share PostgreSQL storage. Upload a still JPEG, PNG, or WebP to `POST /api/v1/images` (up to 12 MiB and 25 megapixels). Store the returned ID in an ordered event data field such as `photos` as `[{"kind":"battlelog-image","imageId":"…","caption":"…"}]`. Use `GET /api/v1/images/{id}/thumbnail` or `/original` for the bytes. A database backup includes all attached originals, thumbnails, captions, and historical versions. Uploads left unattached for seven days are eligible for cleanup.

## Drone weather

Add **Drone weather** to a dashboard, choose an FMI forecast location in the widget settings, and save the dashboard. The server checks the selected locations every five minutes, including when the dashboard is closed. Widgets inside Tabs work the same way. Removing the last widget for a location stops future imports. Dashboard templates start collecting when someone creates a dashboard from them.

The table displays up to 36 hourly forecasts in UTC. Its 39 measurement rows include surface conditions, pressure-height change, and wind and temperature at all ten heights from 10 to 1,000 metres. On phones the hours run down the left. Each hour takes the highest-priority color across its measurements, including all heights. The browser applies FMI’s thresholds to the original values before rounding them for display. [FMI table rules](https://drone.weatherproof.fi/fmi.js) · [FMI colors](https://drone.weatherproof.fi/css/styles.css)

Dashboards share one `drone-weather` event per location. BattleLog appends a version when the forecast changes and skips repeat imports. In Events, filter by type `drone-weather` and a tag such as `fmi-geoid:658225` for Helsinki. Each version records the upstream URL, issue time and hourly measurements. A failed fetch preserves the last forecast.

The importer reads the JSON endpoint used by FMI’s Drone Forecast website. It accepts a location’s GeoID without an API key. [Helsinki JSON](https://drone.weatherproof.fi/interfaces/forecast.php?geoid=658225) · [FMI service description](https://en.ilmatieteenlaitos.fi/news/1gfxRDnS9RWuP4nAQaWAKd)

FMI’s website terms restrict copying updated forecasts into other applications. Its open-data licence covers designated datasets. Confirm that this particular feed is covered before distributing forecasts in a shared deployment. [FMI website terms](https://en.ilmatieteenlaitos.fi/site-information) · [FMI open-data licence](https://en.ilmatieteenlaitos.fi/open-data-licence)

## Tech stack

Hono · `@hono/zod-openapi` · Drizzle · Postgres + PostGIS · Zod · Pino (ECS JSON on stdout) · OpenTelemetry · varlock · ESLint · Prettier · Vitest · React · Vite · TanStack Router · Mantine

## Docs

- [OpenDefence platform deployment](https://github.com/pvarki/opendefence-platform). The platform registers BattleLog as `bl` and serves its UI and API at `https://bl.<deployment-domain>/`.
- [LICENSE](./LICENSE)
