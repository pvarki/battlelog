import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import { db } from "../../db/client.ts";
import { dashboards } from "../../db/schema.ts";
import { logger } from "../../lib/logger.ts";
import { createEvent, listEvents, updateEvent } from "../events/events.service.ts";
import { fetchFmiForecast } from "./fmi.ts";
import { locations } from "./locations.ts";
import { DRONE_WEATHER, FMI_SOURCE, type Forecast, forecastUrl, stationTag } from "./model.ts";

/** A saved widget subscribes a location, even when nobody has the dashboard open. */
export async function subscribedLocations(): Promise<string[]> {
  const { rows } = await db.execute<{ geoid: string }>(sql`
    SELECT DISTINCT place.geoid
    FROM ${dashboards}
    CROSS JOIN LATERAL jsonb_array_elements_text(
      jsonb_path_query_array(${dashboards.widgets}, '$[*] ? (@.type == "drone-weather").config.geoid') ||
      jsonb_path_query_array(${dashboards.widgets}, '$[*] ? (@.type == "tabs").config.tabs[*] ? (@.type == "drone-weather").config.geoid')
    ) AS place(geoid)
    WHERE NOT ${dashboards.isTemplate}
  `);
  return rows.map(({ geoid }) => geoid).filter((geoid) => locations.has(geoid));
}

export async function storeForecast(forecast: Forecast): Promise<void> {
  const name = locations.get(forecast.geoid);
  if (!name) throw new Error("Unknown FMI location");
  const tag = stationTag(forecast.geoid);
  const issued = new Date(forecast.generatedAt);
  await db.transaction(async (tx) => {
    // Two replicas can receive the first forecast simultaneously. Serialize the
    // head lookup and append per location; the upstream HTTP call is already over.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('battlelog:fmi-drone-weather'), ${Number(forecast.geoid)}::int)`,
    );
    const [head] = await listEvents(
      {
        types: [DRONE_WEATHER],
        createdBy: FMI_SOURCE,
        tags: [tag],
        limit: 1,
        offset: 0,
        sort: "logged",
        includeHistory: false,
      },
      tx,
    );
    if (!head) {
      await createEvent(
        {
          type: DRONE_WEATHER,
          createdBy: FMI_SOURCE,
          inputSource: FMI_SOURCE,
          header: `Drone weather · ${name}`,
          location: name,
          tags: [tag],
          eventTime: issued,
          sourceUri: forecastUrl(forecast.geoid),
          data: forecast,
        },
        tx,
      );
      return;
    }
    if (head.eventTime && head.eventTime > issued) return;
    if (head.eventTime?.getTime() === issued.getTime()) {
      const previous = head.data as Partial<Forecast> | null;
      if (
        previous?.modifiedAt &&
        previous.modifiedAt > (forecast.modifiedAt ?? forecast.generatedAt)
      )
        return;
      if (isDeepStrictEqual(head.data, forecast)) return;
    }
    await updateEvent(head.eventId, { eventTime: issued, data: forecast }, FMI_SOURCE, head.id, tx);
  });
}

const RECONCILE_MS = 15_000;
const REFRESH_MS = 5 * 60_000; // Matches FMI's Cache-Control and the source page.

export function startDroneWeatherImporter(): () => Promise<void> {
  const stop = new AbortController();
  const nextCheck = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void>;

  const refresh = async (geoid: string) => {
    nextCheck.set(geoid, Date.now() + REFRESH_MS);
    try {
      const forecast = await fetchFmiForecast(geoid, stop.signal);
      if (!stop.signal.aborted) await storeForecast(forecast);
    } catch (err) {
      if (!stop.signal.aborted) logger.warn({ err, geoid }, "Could not import FMI drone forecast");
    }
  };
  const poll = async () => {
    const due = (await subscribedLocations()).filter(
      (id) => (nextCheck.get(id) ?? 0) <= Date.now(),
    );
    for (let i = 0; i < due.length && !stop.signal.aborted; i += 4) {
      await Promise.all(due.slice(i, i + 4).map(refresh));
    }
  };
  const schedule = () => {
    running = poll()
      .catch((err) => logger.error({ err }, "Could not read drone weather subscriptions"))
      .finally(() => {
        if (!stop.signal.aborted) timer = setTimeout(schedule, RECONCILE_MS);
      });
  };
  schedule();
  return async () => {
    stop.abort();
    clearTimeout(timer);
    await running;
  };
}
