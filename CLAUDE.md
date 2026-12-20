# BattleLog

Event log for PVARKI's situational-awareness stack: Hono + Drizzle backend (`server/`), React SPA (`web/`), one pnpm workspace. Read `README.md` for setup.

## Verify before claiming done

```bash
pnpm verify           # codegen + type-aware check + typecheck + tests (REQUIRE_DB=1)
prek run --all-files
```

For fast inner-loop edits, run targeted checks first:

```bash
pnpm check                                            # Oxlint (--type-aware) and Oxfmt
pnpm typecheck:server                                 # or typecheck:web / typecheck:rm-guide
pnpm -C web exec vitest run src/path/to/file.test.ts  # or -C server
```

`pnpm check` and `pnpm typecheck` auto-run `varlock codegen` if `server/src/env.d.ts` is missing. **Server tests are integration tests against the local compose DB** — `pnpm verify` sets `REQUIRE_DB=1` so tests fail instead of silently skipping when `docker compose up -d db` is down.

See `server/CLAUDE.md` and `web/CLAUDE.md` for package-specific layout and invariants.

## DB changes

Edit `server/src/db/schema.ts` → `pnpm -C server db:generate` → `pnpm -C server db:migrate`. Never hand-write migrations: drizzle orders them by journal timestamp and skips any older than the newest applied (`migrations.test.ts` guards this).

## Invariants

- Events are **append-only version chains**: PATCH creates a new version; a concurrent PATCH loses to the `update_for` unique constraint and returns 409.
- Routes mount under both `/api` and `/api/v1`; keep both live.
- `routes/<feature>/<feature>.apiSchema.ts` (Zod) is the OpenAPI source of truth.
