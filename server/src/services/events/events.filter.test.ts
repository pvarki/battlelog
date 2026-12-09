import "varlock/auto-load";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { db, pool } from "../../db/client.ts";
import { type EventRow, events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import {
  buildEventsWhere,
  type EventsFilter,
  eventsFilterSchema,
  matchesEventsFilter,
} from "./events.filter.ts";

// Integration test: requires the local compose DB (docker compose up -d db).
// Skips (with a warning) when Postgres is unreachable.
const dbUp = await checkDbUp("events.filter parity test");

const runId = `filter-parity-${uuidv7()}`;
const hour = 3600_000;
const t0 = new Date("2026-01-01T00:00:00Z");

const seedInputs = [
  {
    header: "Vihollinen havaittu ÄHTÄRISSÄ",
    tags: ["alpha"],
    hcoeDomains: ["cyber"],
    type: "contact",
    admiraltyReliability: "A",
    admiraltyAccuracy: "1",
    eventTime: t0,
    locationPoint: [24.94, 60.17],
    data: { status: "inside", pax: 12, unit: { name: "alpha" } },
  },
  {
    header: "quiet patrol",
    tags: ["alpha", "bravo"],
    hcoeDomains: ["military"],
    type: "patrol",
    admiraltyReliability: "B",
    admiraltyAccuracy: "2",
    eventTime: new Date(t0.getTime() + hour),
    locationPoint: [23.76, 61.5],
    data: { status: "left", confirmed: true },
  },
  {
    header: "PATROL report",
    tags: ["bravo"],
    type: "patrol",
    admiraltyReliability: "F",
    admiraltyAccuracy: "6",
    data: { tak: { uid: "ANDROID-1" } },
  },
  {
    header: "supply run",
    type: "logistics",
    eventTime: new Date(t0.getTime() + 3 * hour),
    locationPoint: [24.95, 60.18],
  },
] satisfies Omit<typeof events.$inferInsert, "id" | "eventId" | "createdBy">[];

let seeded: EventRow[] = [];

const filter = (f: Record<string, unknown>): EventsFilter =>
  eventsFilterSchema.parse({ ...f, createdBy: runId, includeHistory: true });

const sqlIds = async (f: EventsFilter) => {
  const rows = await db.select().from(events).where(buildEventsWhere(f));
  return new Set(rows.map((r) => r.id));
};

const jsIds = (f: EventsFilter) =>
  new Set(seeded.filter((r) => matchesEventsFilter(r, f)).map((r) => r.id));

describe.runIf(dbUp)("buildEventsWhere / matchesEventsFilter parity", () => {
  beforeAll(async () => {
    seeded = await db
      .insert(events)
      .values(
        seedInputs.map((s) => {
          const id = uuidv7();
          return { ...s, id, eventId: id, updateFor: null, createdBy: runId };
        }),
      )
      .returning();
  });

  afterAll(async () => {
    await db.delete(events).where(eq(events.createdBy, runId));
    await pool.end();
  });

  test.each<[string, Record<string, unknown>]>([
    ["search, ascii case-insensitive", { search: "patrol" }],
    ["search, finnish case-insensitive", { search: "ähtärissä" }],
    ["tags overlap", { tags: ["alpha"] }],
    ["hcoe domains overlap", { hcoeDomains: ["cyber"] }],
    ["types", { types: ["patrol"] }],
    ["reliabilities", { reliabilities: ["A", "B"] }],
    ["credibilities", { credibilities: ["6"] }],
    [
      "eventTime window (null eventTime excluded)",
      { eventTimeFrom: t0.toISOString(), eventTimeTo: new Date(t0.getTime() + hour).toISOString() },
    ],
    ["createdAt in the future matches nothing", { createdAtFrom: "2100-01-01T00:00:00Z" }],
    ["geo radius 5km around Helsinki", { lat: 60.17, lng: 24.94, radiusMeters: 5000 }],
    ["combined tags + types", { tags: ["alpha"], types: ["patrol"] }],
    ["data exact value", { data: { status: "inside" } }],
    ["data number and boolean compare as text", { data: { pax: "12", confirmed: "true" } }],
    ["data nested dot path", { data: { "unit.name": "alpha" } }],
    ["data object at path matches nothing", { data: { unit: "alpha" } }],
    ["data conditions AND together", { data: { status: "inside", pax: "13" } }],
    ["located only", { located: true }],
    [
      "occurred from, logged time standing in",
      { occurredFrom: new Date(t0.getTime() + 2 * hour).toISOString() },
    ],
    ["linked TAK item", { takUid: "ANDROID-1" }],
    ["unknown TAK item matches nothing", { takUid: "ANDROID-2" }],
  ])("%s", async (_name, f) => {
    const parsed = filter(
      "lat" in f ? { ...f, location: { lat: f.lat, lng: f.lng, radiusMeters: f.radiusMeters } } : f,
    );
    expect(await sqlIds(parsed)).toEqual(jsIds(parsed));
  });

  test("eventId scopes to one logical event", async () => {
    const f = filter({ eventId: seeded[0]?.eventId });
    expect(await sqlIds(f)).toEqual(jsIds(f));
    expect((await sqlIds(f)).size).toBe(1);
  });

  test("sanity: seeded filters are not vacuously empty", async () => {
    expect((await sqlIds(filter({ tags: ["alpha"] }))).size).toBe(2);
    expect((await sqlIds(filter({ data: { status: "inside" } }))).size).toBe(1);
    expect((await sqlIds(filter({ located: true }))).size).toBe(3);
    expect((await sqlIds(filter({ takUid: "ANDROID-1" }))).size).toBe(1);
  });
});
