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

## Drone views

The **Drone/1 - Tilaa (HQ)**, **Drone/2 - Resurssoi (TOC)** and **Drone/3 - Toteuta (Pair)** templates follow one `form-flight-task` from request to report. **Hallinta/Droonit ja tiimit** registers what they pick from:

- **Kalusto** is a Tabs widget of generic widgets, so a fresh install can create all its equipment there. A type has no count and no state; teams hold the counts.
  - **Droonit**, **Kuitukelat**, **Panokset** and **Sytyttimet** are Forms (report types `drone`, `drone-spool`, `drone-munition`, `drone-fuze`), whose events `form-drone`, `form-drone-spool`, `form-drone-munition` and `form-drone-fuze` are what the drone views read. **Droonit** takes the UAVOps plugin's drone type with its Finnish labels: **Nimi** (the event's header), **Runko** (Kiinteäsiipinen, VTOL or Multiroottori, the last BattleLog's own: the plugin has no multirotor frame), **Tehtävä** (Tiedustelu, Isku, Pudotus, Monitoimi, Häirintä, Välitys or Rahti) and **Linkki** (Radio or Kuitu) are required; Aseistettu, Linkin kantama, Taajuusväli (MHz, BattleLog's own), Kantama, Lentoaika, Nopeus, Tuuliraja, Pakkasraja, Korkeus and the camera (Kuvakulma vaaka and pysty, Linssi, Kiinteän kameran kallistus ylös) are optional. A spool is its **Pituus (km)** and is listed as `10 km`; a munition or fuze is its **Nimi**.
  - The Forms don't check the plugin's limits: not its name rule (1–10 letters or digits with single spaces), not duplicate names, not the number ranges, and Aseistettu is ticked by hand. Where gear is picked (Valmis lähtöön) and in a team's Kalusto in Tiimit, a drone type whose name breaks the rule is marked **Nimi ei kelpaa UAVOps-pluginille**; it can still be used.
  - **Kalustolista** is an Event table of all four kinds: Tyyppi, Nimi, Runko, Tehtävä, Linkki, Pituus (km) and **Poistettu**. Nimi and a drone's choices can be edited there. Poistettu set to **Kyllä** hides the item from every drone view (set back to **Ei** it shows again); the Forms save every item with Ei. Cells of a field an item doesn't have show a `no field "…"` badge, as the Event table shows any missing field.
  - **Käytävät** is a Form (report type `corridor-slot`, so its events are the `form-corridor-slot` slots typed before) that adds a corridor's height slot: **Käytävä** and **Korkeus (m)**, both required, saved Vapaa. Kohdistus offers it named from the two, like `K1 · 60 m` (the Form's header is the fixed "Käytävä"); a slot typed before keeps its name. The Form doesn't refuse a slot that already exists. **Käytävälista** is an Event table of the slots: Käytävä (editable), Korkeus (m), Tila and **Poistettu**, which set to Kyllä hides the slot from Kohdistus as in Kalustolista. It replaces the earlier `drone-corridors` widget; slots deleted there stay hidden from Kohdistus, but Käytävälista still lists them, with a `no field "poistettu"` badge, as it does a slot added there and never deleted, which therefore can't be deleted in Käytävälista.
  - Equipment registered before this change (event types `drone`, `drone-spool`, `drone-munition`, `drone-fuze`, made by the earlier `drone-registry` widget) is no longer read: it is not listed, its counts in the teams' stock and in tasks are left out of every list and total, and it must be registered again with the Forms. Nothing is migrated or deleted. On a dashboard made from the older template, Kalusto shows as an unknown widget: recreate the dashboard from the template.
- **Tiimit** gives each team its members (typed-in callsigns) and its stock: how many of each drone type, spool length, munition and fuze it has.
- A team is **Vapaa**, **Tehtävällä** or **Ei käytettävissä**. Kohdistus offers only Vapaa teams and makes the team Tehtävällä; it stays so through take-off (the task, not the team, is Lennossa), and the task's report or cancellation makes it Vapaa again unless it was made Ei käytettävissä meanwhile. Tiimit (Hallinta) toggles a free team Ei käytettävissä and back. Teams saved before these states read `lennossa` as Tehtävällä and `lepo` as Ei käytettävissä; any other value reads as Ei käytettävissä.
- **Resurssit** (TOC) is a table of what each team holds: a column per team, a row per drone type, spool length, munition and fuze under Droonit, Kuitukelat, Panokset and Sytyttimet, and **Yhteensä**; "—" is none. Each team's column header shows its state and, when a task holds it, the task's name. TOC sets any team to any of the three states from that menu, even one a task holds (the task keeps it until it ends or another task takes the team). Each change saves a new version of the team; if its state changed meanwhile, the change is refused with a message.
- **Tilaa (HQ)** is built from generic widgets. **Tehtävä** is a Form (report type `flight-task`) that needs only Tehtävänimi and Tehtävä; it saves the task as Pyyntö and tags it `tilaaja-hq`. Kohde, Alkaa, Päättyy and TOT are free text and are not checked. The drone views read a time like `14:30` (also `1430` or `14.30`) by the older form's rules: Alkaa is that time on the day the task was sent, or the next day if it was over 12 hours earlier; Päättyy and TOT are the first such time at or after the start. Other text is shown as typed. Without an Alkaa the task starts when it was sent. The map places the task only at **Koordinaatit (MGRS)**, because free text can't be located: one MGRS reference, typed or picked on the map with the pin button beside it (a pick fills in the point at 1 m, as `35VLG 85432 72291`). The form refuses text there that isn't MGRS at 10 m precision or finer, and saves the point as the event's location; it is the Form's **Enter as MGRS** setting on its Coordinates field. **Omat tehtävät** is an Event table and **Valmiit** a Feed; both list the `tilaaja-hq` tasks. Valmiit shows only Raportoitu tasks, newest first, with Tiimi, Tulos and Havainnot, and its time column is when the report was saved. To read a whole report, open Valmiit's **Explore events** and click the task: it shows every field and the task's earlier versions, who moved it through each status and when. An empty cell in Omat tehtävät shows a `no field "…"` badge (for example `no field "kohde"` on a task sent without one), as the Event table shows any field an event lacks; this is a known limitation for now.
- Compared with the earlier drone-specific widgets for Tehtävä, Omat tehtävät and Valmiit: Kohde is not checked as MGRS; "own" means the `tilaaja-hq` tag rather than your callsign, so every dashboard made from the template shares the same lists; the tables have no UAVOps items from TAK, no Aktiiviset/Odottaa/Valmiit chips, no wait warning and no **Kuittaa**. On a dashboard made from the older template, the removed Tehtävä and Valmiit widgets show as unknown widgets; recreate it from the template.
- **Kohdistus** (TOC) shows the task's Kohde, its Koordinaatit (MGRS) and Time on Target, then picks a free team, a corridor and the frequencies. Only the team is reserved. The frequencies are TOC's proposal, which the team may change. **Käytävä** lists the free corridor slots typed in Kalusto's Käytävät under **BattleLog**, and, with the OpenDefence plugins support on, the corridors drawn on the TAK map under **TAK** (see below).
- **Nykyinen tehtävä** (Pair) shows the task's time, Kohde (as HQ typed it), Koordinaatit (MGRS), corridor and frequencies. It picks how much of the team's stock (drones, spools, munitions and fuzes) the task takes, if any (it may be left empty), and keeps or changes the control and video frequencies; **Valmis lähtöön** saves both. What is free is the team's stock minus what its other tasks that are not Raportoitu or Peruttu took, and more than that is refused.
- **Menetetty kalusto.** The report (**Raportti**, Pair) asks, per item the task took, how many were lost, from 0 to the amount taken: spools, munitions and fuzes start at all of it (used up), drones at none. **Peru** in Kohdistus asks the same for a task that took gear (a task can only be cancelled before take-off, so there all start at none). Saving takes the losses off the team's stock first and stores them on the task (`menetetty`, shown in Kohdistus as `Menetetty: 1 × Mavic 3T`); an item whose count reaches 0 leaves the stock. The losses come off the counts as they are when the report is saved (read just before), so a count changed earlier, say in Tiimit while the form was open, is lowered from its new value; only a change in the moment between that read and the save refuses the report with a message, with nothing saved. A second or stale report of the same task (from another screen, or one already reported) is refused by the task's own version check, and its losses are put back. If the task can't be saved, the losses are put back; if that fails, or it is unclear whether the task was saved, the message says to check the team's stock in Tiimit before reporting again.
- **Taajuushallinta** (Pair) is a read-only Event table of the tasks that are Kohdistettu, Valmis lähtöön or Lennossa, by Tiimi, with each task's control (Ohjaus) and video frequency and its Tila. The statuses are the Tila column's default filter and the table offers no filter buttons. It replaces the earlier `drone-frequencies` widget, which put your own team first and showed the teams' states; on a dashboard made from the older template it shows as an unknown widget (remove it in edit mode, or recreate the dashboard from the template).
- Delete in Tiimit saves a new version marked `poistettu` (in Kalustolista and Käytävälista, Poistettu set to Kyllä), which every drone view hides; the history stays. A team a task holds can't be deleted, and tasks keep the names they stored.
- The video slots on all three are **Striimit** Tabs widgets, one stream per tab, so one slot follows several streams: each starts with a tab for its team and an empty **Striimi 2**, both set to **MediaMTX** with no camera picked yet: choose the camera in the tab's Settings. Add, remove or rename tabs (up to 8) in the widget's Settings.

With the OpenDefence plugins support on, the views also list the UAVOps plugin's open requests and missions from the TAK feeds `UAV` and `FIRES`:

- **Tiimit** can give a team its unit in OpenDefence Main's ORBAT, as published on TAK. With none published it offers no unit, though a team keeps the one it has. The unit only names the team on TAK; its stock stays BattleLog's.
- **Käytävä** in Kohdistus also lists, under **TAK**, the air corridors in the `UAV` feed that are open now, then those upcoming, marked _(tuleva)_, read live from TAK; BattleLog keeps no copy. The task stores the corridor's CoT uid and its name as picked, without the marker (`kaytava: { uid, label }`), the uid that a UAVOps mission names its corridor by; a typed slot is stored as before (`{ eventId, label }`). A corridor picked earlier stays shown after it has closed or ended. Neither kind is reserved. Without TAK, or with the setup switching quotas and corridors off, only the BattleLog slots are offered.
- **Corridor height.** The Map page's Drones → Corridors form has **Height (m)** for an air corridor: whole metres, 1 to 9999, or none. BattleLog writes it on the corridor card as its own attribute `hgt`, shows it in the corridor list, the item's details and Kohdistus (`K1 · 60 m`), and keeps it when it edits, reopens or ends the corridor. The UAVOps plugin doesn't know `hgt`: ATAK phones don't show the height, and any phone that re-sends the corridor, an edit included, sends it without one.
- **Kohdistus** on a selected request: **Kohdista tiimille** writes the plugin's assignment to that team's unit and answers the asker _Received_. **Hylkää** answers _Rejected_ with a reason, and is offered only where the plugin's HQ would tell the asker. Both need a live TAK connection. The row then shows `Kohdistettu: <unit>` as read back from TAK, and a rejected request leaves the list. Missions stay read only there.
- **Nykyinen tehtävä** (Pair) lists, under the team's BattleLog task, the UAVOps work of the team's unit: the open requests assigned to it, given it by a quota, asked of every team or of the unit itself, and the unit's missions until Done. **Ota tehtävä** on a request whose target is a hostile or unknown mark writes the team's mission as the team's phone would, Accepted, from a start 300 to 1000 m off the target, for the length given (60 minutes by default), and tells the asker. A mission then offers only the steps the plugin lets a team take (Hyväksy, Nousi ilmaan, Laskeutunut, Käytetty for a strike, Menetetty, Keskeytä with a reason, Takaisin lentoon, Raportoi with the result and a comment), each written over the copy TAK holds and told to the asker as the phone tells it. The mission names no drone type, corridor or stream: BattleLog's stock stays its own. A team without an ORBAT unit sees no UAVOps section there; Tiimit (Hallinta) still sets one.
- **A record of each ended mission.** When a UAVOps mission is Done, Aborted or Cancelled, any open drone view with the support on (Omat tehtävät, Tehtäväjono, Nykyinen tehtävä, Kohdistus on a selected TAK item) saves BattleLog's own record of it: a `form-flight-task` with `lahde: "UAVOps"`, linked to the mission's CoT uid at `data.tak.uid`. Done is Raportoitu with the result, the comment and the number of finds; Aborted and Cancelled are Peruttu with the reason. The record maps the kind, the target's MGRS, the team's ORBAT unit (and the BattleLog team, when exactly one team has that unit), the priority, the time window and the asker. TAK stays the source of truth: the record is read only in BattleLog, nothing is written to TAK, and a later change to the mission makes a new version of the same record. A mission set flying again hides its record (a version marked `poistettu`) until it ends again. `drone-tasks` in own mode lists the Done ones under Valmiit for every HQ, marked UAVOps. Before saving, a browser looks the mission up by its uid; if two still save one at once, the views show the older and the browser that saved the newer marks it `poistettu`. The record's creator is whoever's browser saved it; the asker is `uavops.tilaaja`.

Task targets on the maps need a one-time setup, because a template cannot ship a map layer. On the Map page, open **Maps** and choose **New layer** at its foot. Set **Event types** to `form-flight-task` and **Events from** to **Any time**. A new layer defaults to the last 24 hours and would drop older queued tasks. Set **Colour by** to `tila` and use **Add option** to make Raportoitu and Peruttu grey: layer filters can only match values, so finished tasks can't be hidden. Alternatively, create one layer per active status (Pyyntö, Kohdistettu, Valmis lähtöön, Lennossa), but the single layer is simpler. Switch the layer on, or pin it under **BattleLog layers** in each map widget's settings. Selecting a task in a list already centres the maps on its target. A new task shows on the maps within about a minute, or at once after a reload.

`drone-tasks` in own mode lists the tasks whose creator is your callsign. Under plain `pnpm dev`, without the mTLS proxy, events are saved as `anonymous` and `/api/me` has no callsign, so the list stays empty. To see them, set `VITE_TAK_CALLSIGN=anonymous` in `web/.env.local` (without the TAK dev proxy, which sets the callsign from its certificate) and restart `pnpm dev`.

## Tech stack

Hono · `@hono/zod-openapi` · Drizzle · Postgres + PostGIS · Zod · Pino (ECS JSON on stdout) · OpenTelemetry · varlock · ESLint · Prettier · Vitest · React · Vite · TanStack Router · Mantine

## Docs

- [OpenDefence platform deployment](https://github.com/pvarki/opendefence-platform). The platform registers BattleLog as `bl` and serves its UI and API at `https://bl.<deployment-domain>/`.
- [LICENSE](./LICENSE)
