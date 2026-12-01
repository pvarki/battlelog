# BattleLog

Event log for PVARKI's situational-awareness stack: Hono + Drizzle backend (`server/`), React SPA (`web/`), one pnpm workspace. Read `README.md` for setup.

## Verify before claiming done

```bash
pnpm -C server exec varlock codegen
pnpm check        # ESLint and Prettier
prek run --all-files
pnpm typecheck    # tsc --noEmit in every package
pnpm test         # Vitest in every package
```

**Server tests are integration tests against the local compose DB.** When the DB is down they skip with a warning locally (CI fails instead) — a green run without `docker compose up -d db` proves nothing about server code.

## DB changes

Edit `server/src/db/schema.ts` → `pnpm -C server db:generate` → `pnpm -C server db:migrate`. Never hand-write migrations: drizzle orders them by journal timestamp and skips any older than the newest applied (`migrations.test.ts` guards this).

## Invariants

- Events are **append-only version chains**: PATCH creates a new version; a concurrent PATCH loses to the `update_for` unique constraint and returns 409.
- Routes mount under both `/api` and `/api/v1`; keep both live.
- `routes/<feature>/<feature>.apiSchema.ts` (Zod) is the OpenAPI source of truth.
