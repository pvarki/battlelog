import { and, arrayContains, eq } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { db, pool } from "../../db/client.ts";
import { dashboards, events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { createDashboard } from "../dashboards/dashboards.service.ts";
import { storeForecast, subscribedLocations } from "./importer.ts";
import { locations } from "./locations.ts";
import { DRONE_WEATHER, FMI_SOURCE, type Forecast, forecastUrl, stationTag } from "./model.ts";

const dbUp = await checkDbUp("drone weather ingestion");
const geoid = String(1_000_000_000 + Math.floor(Math.random() * 1_000_000_000));
const creator = `weather-test-${geoid}`;
const tag = stationTag(geoid);
const where = and(eq(events.createdBy, FMI_SOURCE), arrayContains(events.tags, [tag]));
const first: Forecast = {
  geoid,
  forecastId: "7",
  generatedAt: "2026-12-04T22:06:04Z",
  modifiedAt: null,
  hours: [{ time: "2026-12-04T23:00:00Z", levels: { surface: { Temperature: 0 } } }],
};

describe.runIf(dbUp)("weather event history", () => {
  // Use a test-only location so this suite never writes to a real forecast chain.
  locations.set(geoid, "Test location");
  afterAll(async () => {
    locations.delete(geoid);
    await db.delete(events).where(where);
    await db.delete(dashboards).where(eq(dashboards.createdBy, creator));
    await pool.end();
  });
  test("repeated, concurrent and out-of-order imports keep one linear history with source attribution", async () => {
    await Promise.all([storeForecast(first), storeForecast(first), storeForecast(first)]);
    const corrected = {
      ...first,
      modifiedAt: "2026-12-04T22:15:00Z",
      hours: [{ time: "2026-12-04T23:00:00Z", levels: { surface: { Temperature: -1 } } }],
    };
    await storeForecast(corrected);
    await storeForecast(first);
    const next = { ...first, forecastId: "8", generatedAt: "2026-12-04T23:06:04Z" };
    await Promise.all([storeForecast(next), storeForecast(next)]);
    await storeForecast(corrected);
    const chain = await db.select().from(events).where(where).orderBy(events.id);
    expect(chain).toHaveLength(3);
    expect(chain.map((row) => row.updateFor)).toEqual([null, chain[0]?.id, chain[1]?.id]);
    expect(new Set(chain.map((row) => row.eventId)).size).toBe(1);
    expect(chain[2]).toMatchObject({
      data: next,
      location: "Test location",
      type: DRONE_WEATHER,
      sourceUri: forecastUrl(geoid),
      inputSource: FMI_SOURCE,
    });
  });
  test("only saved dashboards subscribe; duplicates and tab children share a station", async () => {
    const weather = {
      id: "wx",
      type: DRONE_WEATHER,
      config: { geoid },
      layout: { x: 0, y: 0, w: 6, h: 5 },
    };
    const board = { createdBy: creator, name: creator, widgets: [weather] };
    await createDashboard({ ...board, isTemplate: true });
    expect(await subscribedLocations()).not.toContain(geoid);
    const tabs = { ...weather, id: "tabs", type: "tabs", config: { tabs: [weather] } };
    await createDashboard({ ...board, widgets: [tabs] });
    expect(await subscribedLocations()).toContain(geoid);
    await createDashboard(board);
    expect((await subscribedLocations()).filter((value) => value === geoid)).toHaveLength(1);
  });
});
