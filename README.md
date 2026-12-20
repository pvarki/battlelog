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
- `OPENDEFENCE_PLUGINS_SUPPORT` defaults to `true`. The Map page and the dashboard then offer the views that work with the OpenDefence ATAK plugins. Set it to `false` for a deployment that does not use them.
- `RM_API_ENABLED` mounts the RASENMAEHER product API under `/rmapi` and must be enabled for OpenDefence.
- `DOCS_BASE_URL` defaults to `https://docs.opendefence.fi`. The guide link RASENMAEHER shows for BattleLog starts with it. Set it for a deployment that cannot reach the public docs site and has its own copy.
- `OTEL_EXPORTER_OTLP_ENDPOINT` — when set, boots the OTel SDK in prod

The web app has one build-time knob, for local dev only: `VITE_PVARKI_DEPLOYMENT` in `web/.env.local` names the PVARKI deployment to talk to (e.g. `diverse-labrador.solution.dev.pvarki.fi`; the chat widget then uses `https://synapse.<deployment>`). Deployed, it's derived from BattleLog's own hostname. See `web/.env.example`.

## Event rules and images

On a desktop screen, open the settings cog beside **Edit** on a view and choose **Event rules**. A rule reads as a sentence: when a form's field is set to a value, change a field of the events it refers to. The blanks offer what the forms in your views define, and take typed values elsewhere. Form event types have the prefix `form-`. Each target can have its own eligibility, assignment, release, and completion values; the release value applies when the watched field changes to anything but the trigger or completion value. Preview runs the save in a rolled-back transaction and reports how many active events it would touch, or the first conflict. Enabling the rule reconciles them atomically. Disabling it releases its active reservations. Rules may update text, numbers, or booleans. Linked updates are versioned and audited, and a circular dependency rolls the transaction back. A conflicting booking returns HTTP 409 with the unavailable resource ID. Form write-backs for fields managed by an enabled rule are handled by the server. API clients patching an event replace its entire `data` object and should include any references they want to keep.

With `OPENDEFENCE_MODE=true`, set `RULE_EDITORS=*` to let everyone who can edit dashboards preview, save, enable and disable event rules. This requires a verified callsign from the trusted ingress. To restrict rule management, set `RULE_EDITORS` to a comma-separated list of callsigns. An empty list grants no access in OpenDefence. Standalone local development allows the anonymous editor when identity enforcement is off and the list is empty.

Use **Events → Upload images** to publish one `image` event per picture. Edit the captions before publishing to change the event headers. Use **Tags for all pictures** for shared tags and the field below each caption for tags specific to that picture. Coordinates apply to the whole selection. Cancelling leaves the log unchanged. Form and curated gallery uploads remain attachments in their own workflows.

On a phone, choose **Take photo** to request the rear camera. Repeat for more shots or use **Add images** to include saved pictures in the same batch. Some browsers show a picker instead of opening the camera directly.

Use **Choose an existing image** in a form's **Images** field, an editable table image column, a curated gallery in edit mode, or **Upload images**. Search by all or part of the event name, a tag, or both. The picker lists photos attached to current events. Reusing a photo keeps its stored file and lets you change the caption independently. Only the **Upload images** dialog publishes a separate image event for each selection.

To show instructions on a form, open the widget settings and choose **Add → Reference images**. Select existing pictures, arrange them and edit their captions. The pictures appear on the form and its printed copy. Respondents can open them full screen. Submitted reports include only pictures added to editable fields.

Gallery settings offer **Grid** (default) and **Carousel** for both sources. With **Event image field**, combine **Event name contains** with types and tags to filter incoming pictures. Open a thumbnail for the full-screen viewer. Use the arrows, keyboard arrow keys or a horizontal swipe to browse. Zoom in and scroll to inspect details, then press the percentage to fit the picture again.

To add or remove tags later, open a current image event in Events or the full-screen feed, or find it in an event-based gallery. Choose **Edit tags** and **Save tags**. The update keeps the same picture and event ID and records a new version. Earlier versions remain read-only.

Filter widgets by event type `image`. In **Event feed**, select the **Image** column. In **Event Table**, choose **Add → Image column**. In **Image gallery**, choose **Event image field** and keep the field set to `images`. The gallery can publish new pictures with its tags.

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

The form **Images** field, Event Table image column, and gallery share PostgreSQL storage. Upload a still JPEG, PNG, or WebP to `POST /api/v1/images` (up to 12 MiB and 25 megapixels). Store the returned ID in an ordered event data field such as `photos` as `[{"kind":"battlelog-image","imageId":"…","caption":"…"}]`. Use `GET /api/v1/images/library?q=harbor&tag=ferry` to search existing photos by event name and tag. Use `GET /api/v1/images/{id}/thumbnail` or `/original` for the bytes. A database backup includes all attached originals, thumbnails, captions, and historical versions. Uploads left unattached for seven days are eligible for cleanup.

## Live cameras

Add a **Stream** widget, choose **MediaMTX** in its settings and pick a live **Camera**. Use **Refresh cameras** to check for new publishers. HLS is the default. WebRTC (WHEP) also requires network access to the media server's ICE transport. If a camera goes offline, the widget keeps its selection and retries.

An integrated widget stores the stream ID, source type and any optional display or protocol settings. Each viewer uses their own OpenDefence certificate and MediaMTX account. Sharing a dashboard grants no camera permissions. Choose **External URL** for other video servers. External URLs are visible to dashboard readers, so leave credentials out of them.

OpenDefence routes only `/api/v1/playback/` on the BattleLog host to the MediaMTX integration through its authenticated ingress. The integration handles discovery, HLS and WHEP signaling. Standalone installations without this route can still use external URLs.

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
