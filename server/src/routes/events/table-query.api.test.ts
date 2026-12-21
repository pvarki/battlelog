import "varlock/auto-load";
import { eq } from "drizzle-orm";
import { v7 } from "uuid";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventResponseSchema } from "./events.apiSchema.ts";
const app = createApp(),
  type = "cells-" + v7();
describe.runIf(await checkDbUp("table cell search"))("table cell search", () => {
  afterAll(async () => {
    await db.delete(events).where(eq(events.type, type));
    await pool.end();
  });
  test("searches visible nested labels and captions before limiting and combines column filters", async () => {
    const rows = Array.from({ length: 505 }, (_, i) => {
      const id = v7();
      return {
        id,
        eventId: id,
        type,
        createdBy: type,
        header: "row " + i,
        data: {
          internal: "hidden-only",
          score: i,
          photo: [{ kind: "battlelog-image", imageId: v7(), caption: "äiti %_" + i }],
          link: { eventId: v7(), label: "Äänekoski " + i },
        },
      };
    });
    await db.insert(events).values(rows);
    const query = (search: string, min = "") =>
      app.request("/api/v1/event-table/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          types: [type],
          limit: 1,
          timeZone: "Europe/Helsinki",
          search,
          columns: [
            { source: "data", field: "link", kind: "text" },
            { source: "data", field: "score", kind: "count", filter: { min } },
            { source: "data", field: "photo", kind: "images" },
          ],
        }),
      });
    const response = await query("NEKOSKI 0");
    const [match] = eventResponseSchema.array().parse(await response.json());
    expect(match?.id).toBe(rows[0]!.id);
    expect(BigInt(response.headers.get("X-Event-Stream-Position")!)).toBeGreaterThanOrEqual(
      BigInt(match!.streamPosition!),
    );
    expect(await (await query("NEKOSKI 0", "1")).json()).toEqual([]);
    expect(eventResponseSchema.array().parse(await (await query("%_0")).json())[0]?.id).toBe(
      rows[0]!.id,
    );
    expect(await (await query("hidden-only")).json()).toEqual([]);
  });
  test("shows a list joined, and filters it by any of the picked values", async () => {
    const insert = async (header: string, crew: unknown) => {
      const id = v7();
      await db
        .insert(events)
        .values({ id, eventId: id, type, createdBy: type, header, data: { crew } });
      return id;
    };
    const both = await insert("both", ["Aino", "Pekka"]);
    const single = await insert("single", "Pekka");
    await insert("other", ["Liisa"]);
    await insert("objects", [{ name: "Pekka" }]);
    const query = async (search: string, values?: string[]) => {
      const res = await app.request("/api/v1/event-table/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          types: [type],
          limit: 10,
          timeZone: "Europe/Helsinki",
          search,
          columns: [{ source: "data", field: "crew", kind: "multi", filter: { values } }],
        }),
      });
      return eventResponseSchema
        .array()
        .parse(await res.json())
        .map((row) => row.id);
    };
    expect(await query("", ["Pekka", "Nobody"])).toEqual([single, both]);
    expect(await query("aino, pek")).toEqual([both]);
  });
});
