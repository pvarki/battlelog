# web/

Vite + React SPA (TanStack Router, Mantine, dark-only theme). Responsive: desktop (1024px+) gets the full grid/management UI; below that (and on landscape phones) every page renders a mobile layout — the gate is `useIsMobile()` / `MOBILE_QUERY` in `src/viewport.ts`, mirrored in `global.css` for the font-size bumps. Dashboards on mobile render as the `MobileSwitcher` (one widget fullscreen, bottom bar); editing and management are desktop-only by construction.

React Compiler is enabled (`babel-plugin-react-compiler` in `vite.config.ts`): don't add `useMemo`/`useCallback`/`memo` for render performance, and don't name plain functions `use*` — the compiler treats them as hooks.

## UI text

All UI text goes through `t("key")` from `src/i18n/index.ts`; add each key to `en.ts`, `fi.ts` and `sv.ts` (`i18n.test.ts` checks they match). Use `tx` when a placeholder holds markup. The language is fixed per page load, so module-level `t()` calls are fine. Text saved into events (headers, default labels the server sees) stays in English.

Write the Finnish and Swedish texts as a native speaker would, not word for word from the English: natural word order and idiom, Finnish case endings and verb forms instead of English sentence structure (not "Avaa oppaan sivulle, jolla olet" but "Painike avaa kulloisenkin sivun oppaan"), full sentences where English uses fragments or semicolons. Name buttons and pages exactly as they read in that language's UI (`Mallin pohjalta…`, `Käytä`, `Tapahtumat`). Guide bodies stay within about 170 characters in every language.

## Widget system

- The registry auto-discovers `src/widgets/*/widget.ts` via `import.meta.glob` — a new widget is one folder (descriptor with a `.strict()` Zod config schema, lazy `View.tsx` / `Config.tsx`, `widget.test.ts`), no registration step. Copy an existing widget.
- Descriptors load eagerly at startup: keep heavy deps (mathjs etc.) out of `widget.ts`, import them only in the lazy View/Config chunks.
- Every config schema MUST spread `...baseWidgetConfig` (from `registry.ts`: optional `title` + `showOnMobile`). The settings drawer writes `showOnMobile` into any widget's config, so a `.strict()` schema without it gets bricked by the toggle.
- Widget types that don't work on a phone set `showOnMobile: false` on the descriptor (see table).
- Every new widget gets its (i) info button: fill the descriptor's `help` (`WidgetHelp` in `registry.ts`) the way the existing widgets do, e.g. `widgets/note/widget.ts`. `summary` is the few words shown on hover; `uses` lists what an operator can do with the widget; `technical` says what it does underneath (where its data lives, what it sends where). Write them for the operator, in plain words, and add each string to `en.ts`, `fi.ts` and `sv.ts`.

## Systems

Dependencies point down this list; a lower system never imports a higher one.

| System                                                                           | Job                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages/`, `routes.tsx`                                                           | Routes and page layout.                                                                                                                                                                                                                                                                                                                                               |
| `widgets/<type>/`                                                                | One dashboard widget each. Never imported by `tak/` or shared code.                                                                                                                                                                                                                                                                                                   |
| `dashboard/`                                                                     | Grid, registry, widget documents (`useEventDocument`), export/import. Containers are traversed through the descriptor's `childWidgets`/`withChildWidgets`, never by type.                                                                                                                                                                                             |
| `tak/TakWorkspace.tsx`                                                           | The Map page's TAK client: composes the systems below, owns layout and selection. Policy goes in hooks beside it (`picture.ts`, `use-tak-writes.ts`, `use-map-tools.ts` (one map tool at a time), `use-workspace-keys.ts`, `event-layers/useShownEventLayers.ts`, `drawing/useDrawingWorkflow.tsx`); pieces of its frame in `WorkspaceRail.tsx` and `MapButtons.tsx`. |
| `tak/TakMapView.tsx`                                                             | The read-only map for dashboards and pickers: what it shows and offers is set by props (the map widget's config), with `view/` for its card and layer toggles. Changing TAK is the Map page's job; "Open in Map" links there via `/map?at=&tak=&event=`.                                                                                                              |
| `tak/<feature>/`                                                                 | Drawers and their stores: `missions/` (Data Sync), `checklists/` (ExCheck), `plans/`, `chat/`, `contacts/`, `drawing/`, `replay/`, `items/`, `layers/` (the Layers drawer: what is drawn and the background maps), `event-layers/` (BattleLog events drawn on the map).                                                                                               |
| `tak/map/`                                                                       | MapLibre rendering: `MapCanvas` keeps lifecycle; features, symbols, selection and rasters live in their own modules.                                                                                                                                                                                                                                                  |
| `tak/session.ts`, `tak/store.ts`                                                 | The one TAK connection per tab and the picture it feeds. The store is framework-free. A feature that takes events from the stream (chat, Data Sync changes, packages, checklists) registers with `addTakReceiver` in its own module; the session imports no feature. Pages hold the connection through `tak/connect.ts`, which loads every such feature first.        |
| `tak/protocol/`                                                                  | CoT XML and TAK protobuf. Imports nothing else from the app and nothing from React.                                                                                                                                                                                                                                                                                   |
| `event-binding/`                                                                 | Event queries (`filter.ts`), data paths, bound cells and versioned field writes.                                                                                                                                                                                                                                                                                      |
| `components/`                                                                    | UI pieces several systems use (`Placeholder`, `SectionHeading`, `ConfirmDialog`, `StaleNotice`, `EventDetail`).                                                                                                                                                                                                                                                       |
| `events/`, `api.ts`                                                              | BattleLog events: the SSE stream, offline cache, explorer filters; the typed API client (API types come from the server's schemas, never redeclared).                                                                                                                                                                                                                 |
| `map-pick.ts`, `viewport.ts`, `form-utils.ts`, `time.ts`, `use-now.ts`, `media/` | Small shared pieces: pick-on-map requests, the mobile breakpoint, config-form text, house time formats and a ticking clock, the video player.                                                                                                                                                                                                                         |

## UI conventions

One look across pages, dashboards, widgets and the Map page:

- **Headings** over a group of fields or rows: `SectionHeading` (`components/`). Not `Divider` labels, bold `Text` or ad-hoc uppercase. A long settings form may fold its sections in an `Accordion`.
- **Colour by meaning**: `danger`, `warning`, `success` (and `accent` for links/selection). Never `red`, `yellow`, `orange`, `green`, `blue` or raw hex in UI code; hex is for data (team and map colours).
- **Confirming** something destructive: `ConfirmDialog` (`components/`). Never `window.confirm`.
- **Empty and failure states**: `Placeholder` (`components/`), saying what's missing and why.
- **Buttons**: `variant="default"` for actions, filled only for the one submit/confirm of a form or dialog, `color="danger"` for destructive ones. `size="xs"` inside panels, drawers, widgets and settings forms; icon-only buttons are `ActionIcon variant="subtle" color="gray"`.
- **Icons**: Tabler, 14px in buttons and menu items, 16px in `ActionIcon`s, default stroke; `stroke={1.5}` only on the large navigation icons (the map rail, the mobile bottom bar).
- **Time**: `time.ts` only: absolute times in the house format (`formatDateTime` and friends), relative ones with `formatAge`. Never `toLocale*` or `Intl` with a browser locale.
- **Close/back** in panels: `CloseButton size="sm"`; back is an `ActionIcon` with `IconArrowLeft` 16.
- **Map drawers**: the header is only the title, a `PanelMenu` (⋯, via `PanelActions` in `tak/panel.tsx`) and close. The drawer's main action (New feed, New plan…) sits at its foot via `PanelFooter`; secondary actions and the few display options (`ViewOption`) go under ⋯. What's listed is filtered in the drawer's search, not the menu. No help sentence under the title (put it in the empty state or a tooltip). Buttons keep their own width; a full-width button reads as the page's one main action. In item details, secondary and destructive actions go under More, Delete last.

## Invariants

- **Config forms persist every keystroke**, so mid-edit configs may be schema-invalid. They must round-trip through the settings drawer untouched — never fall back to `defaultConfig` on invalid input (that wipes the user's config). Use the shared `TitleInput` for titles.
- **Event-backed widgets must use `useEventDocument`** (`src/dashboard/useEventDocument.ts`) for load/save/SSE/retry. Never hand-roll the save machinery — the todo widget once did, diverged, and silently lost remote edits.

## Tests

`pnpm -C web test` — pure Vitest, no DB needed. Widget logic tests live next to the widget as `widget.test.ts`.
