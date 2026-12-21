import "varlock/auto-load";
import { and, isNotNull, like } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { ENV } from "varlock/env";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { eventResponseSchema } from "./events.apiSchema.ts";

// Integration test: requires the local compose DB (docker compose up -d db).
// Full HTTP contract round-trip through the real app: validation shape,
// identity header → createdBy, lat/lng convention, versioning via PATCH.
const dbUp = await checkDbUp("events API round-trip test");

const app = createApp();
const runId = `api-test-${uuidv7()}`;
const dnHeader = { [ENV.RM_MTLS_HEADER]: `CN=${runId}` };
const json = { "content-type": "application/json", ...dnHeader };

describe.runIf(dbUp)("events HTTP contract", () => {
  afterAll(async () => {
    // Children before roots — the chain FK forbids deleting a still-referenced version.
    const mine = like(events.createdBy, `${runId}%`);
    await db.delete(events).where(and(mine, isNotNull(events.updateFor)));
    await db.delete(events).where(mine);
    await pool.end();
  });

  test("diary entries are numbered one after another and keep their number", async () => {
    const post = (body: object) =>
      app.request("/api/v1/events", { method: "POST", headers: json, body: JSON.stringify(body) });
    const responses = await Promise.all(
      [1, 2, 3].map(() => post({ header: "diary entry", diary: true })),
    );
    const created = await Promise.all(
      responses.map(async (r) => eventResponseSchema.parse(await r.json())),
    );
    const sorted = created.map((e) => Number(e.diaryNumber)).sort((a, b) => a - b);
    const [lowest = 0] = sorted;
    expect(sorted).toEqual([lowest, lowest + 1, lowest + 2]);

    const plain = eventResponseSchema.parse(await (await post({ header: "not in diary" })).json());
    expect(plain.diaryNumber).toBeNull();

    const [first] = created;
    if (!first) throw new Error("no entry");
    const patch = await app.request(`/api/v1/events/${first.eventId}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ header: "corrected", diaryNumber: 999999 }),
    });
    expect(eventResponseSchema.parse(await patch.json()).diaryNumber).toBe(first.diaryNumber);
  });

  test("concurrent retries of a document create return the same root for that author", async () => {
    const body = JSON.stringify({
      header: "Note",
      type: "note",
      data: { text: "first" },
      idempotencyKey: crypto.randomUUID(),
    });
    const post = async (author = runId) => {
      const res = await app.request("/api/v1/events", {
        method: "POST",
        headers: { ...json, [ENV.RM_MTLS_HEADER]: `CN=${author}` },
        body,
      });
      expect(res.status).toBe(201);
      return eventResponseSchema.parse(await res.json());
    };
    const [first, retry] = await Promise.all([post(), post()]);
    expect(retry).toEqual(first);
    const patch = await app.request(`/api/v1/events/${first.eventId}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ baseId: first.id, data: { text: "second" } }),
    });
    expect(patch.status).toBe(200);
    expect(await post()).toEqual(first);
    expect((await post(`${runId}-other`)).eventId).not.toBe(first.eventId);
  });

  test("POST → GET → PATCH round-trip", async () => {
    const post = await app.request("/api/v1/events", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        header: "contact report",
        tags: ["alpha"],
        locationPoint: { lat: 60.17, lng: 24.94 },
      }),
    });
    expect(post.status).toBe(201);
    const created = eventResponseSchema.parse(await post.json());
    expect(created.createdBy).toBe(runId);
    expect(created.locationPoint).toEqual({ lat: 60.17, lng: 24.94 });

    const get = await app.request(`/api/v1/events/${created.eventId}`);
    expect(get.status).toBe(200);
    expect(await get.json()).toEqual(created);

    const patch = await app.request(`/api/v1/events/${created.eventId}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ header: "updated report", tags: null }),
    });
    expect(patch.status).toBe(200);
    const updated = eventResponseSchema.parse(await patch.json());
    expect(updated.header).toBe("updated report");
    expect(updated.tags).toBeNull();
    expect(updated.locationPoint).toEqual({ lat: 60.17, lng: 24.94 }); // absent = keep
    expect(updated.updatedBy).toBe(runId);
    expect(updated.eventId).toBe(created.eventId);
    expect(updated.id).not.toBe(created.id);

    // GET now returns the new head
    const head = await app.request(`/api/v1/events/${created.eventId}`);
    expect(await head.json()).toHaveProperty("id", updated.id);
  });

  test("PATCH with a superseded baseId → 409, with the head → 200", async () => {
    const post = await app.request("/api/v1/events", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ header: "presence", data: { status: "inside" } }),
    });
    const created = eventResponseSchema.parse(await post.json());
    const patch = (body: object) =>
      app.request(`/api/v1/events/${created.eventId}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify(body),
      });

    const first = await patch({ baseId: created.id, data: { status: "left" } });
    expect(first.status).toBe(200);
    const stale = await patch({ baseId: created.id, data: { status: "inside" } });
    expect(stale.status).toBe(409);
    expect(
      (await patch({ baseId: eventResponseSchema.parse(await first.json()).id, header: "x" }))
        .status,
    ).toBe(200);
  });

  test("keyset pagination: cursor pages newest-first without overlap", async () => {
    const who = `${runId}-page`;
    const headers = { "content-type": "application/json", [ENV.RM_MTLS_HEADER]: `CN=${who}` };
    const ids: string[] = [];
    for (const n of [1, 2, 3]) {
      const res = await app.request("/api/v1/events", {
        method: "POST",
        headers,
        body: JSON.stringify({ header: `page ${n}` }),
      });
      ids.push(eventResponseSchema.parse(await res.json()).id);
    }

    const list = async (qs: string) => {
      const res = await app.request(`/api/v1/events?createdBy=${who}&${qs}`);
      return eventResponseSchema.array().parse(await res.json());
    };

    const page1 = await list("limit=2");
    expect(page1.map((e) => e.id)).toEqual([ids[2], ids[1]]);

    const last = page1.at(-1);
    if (!last) throw new Error("Missing first page cursor");
    const page2 = await list(`limit=2&cursor=${last.id}`);
    expect(page2.map((e) => e.id)).toEqual([ids[0]]);
  });

  test("sort=happened orders by event time, logged time standing in, and pages by cursor", async () => {
    const who = `${runId}-happened`;
    const headers = { "content-type": "application/json", [ENV.RM_MTLS_HEADER]: `CN=${who}` };
    const post = async (body: object): Promise<{ id: string }> => {
      const res = await app.request("/api/v1/events", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      return (await res.json()) as { id: string };
    };
    const old = await post({ header: "old", eventTime: "2020-01-01T10:00:00Z" });
    const older = await post({ header: "older", eventTime: "2020-01-01T09:00:00Z" });
    const now = await post({ header: "no event time" });

    const list = async (qs: string) => {
      const res = await app.request(`/api/v1/events?createdBy=${who}&sort=happened&${qs}`);
      return ((await res.json()) as { id: string }[]).map((e) => e.id);
    };

    expect(await list("limit=3")).toEqual([now.id, old.id, older.id]);
    const page1 = await list("limit=2");
    expect(page1).toEqual([now.id, old.id]);
    expect(await list(`limit=2&cursor=${page1[1]}`)).toEqual([older.id]);
  });

  test("data filter: needs types, matches exact values", async () => {
    const res = await app.request("/api/v1/events", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ header: "presence", type: runId, data: { status: "inside" } }),
    });
    expect(res.status).toBe(201);
    const q = (data: unknown, types?: string) =>
      app.request(
        `/api/v1/events?${new URLSearchParams({ data: JSON.stringify(data), ...(types ? { types } : {}) })}`,
      );

    expect((await q({ status: "inside" })).status).toBe(400);
    expect(await (await q({ status: "inside" }, runId)).json()).toHaveLength(1);
    expect(await (await q({ status: "left" }, runId)).json()).toHaveLength(0);
    expect((await app.request(`/api/v1/events?types=${runId}&data=nope`)).status).toBe(400);
  });

  test("filtered reads cover replay through the start of the query even when empty", async () => {
    const type = `${runId}-versions`;
    const edit = uuidv7();
    const root = uuidv7();
    const report = { eventId: root, createdBy: runId, type };
    // Two writers can allocate UUIDs in a different order than their commits.
    await db.insert(events).values({ ...report, id: root, header: "open" });
    await db.insert(events).values({ ...report, id: edit, updateFor: root, header: "closed" });
    const history = await app.request(`/api/v1/events?types=${type}&includeHistory=true`);
    const [first, second] = eventResponseSchema.array().parse(await history.json());
    expect(first?.id).toBe(root);
    expect(second?.id).toBe(edit);
    expect(BigInt(second!.streamPosition!)).toBeGreaterThan(BigInt(first!.streamPosition!));

    const filtered = await app.request(`/api/v1/events?types=${type}&search=open`);
    expect(await filtered.json()).toEqual([]);
    expect(BigInt(filtered.headers.get("X-Event-Stream-Position")!)).toBeGreaterThanOrEqual(
      BigInt(second!.streamPosition!),
    );
  });

  test("unknown eventId → 404", async () => {
    const res = await app.request(`/api/v1/events/${uuidv7()}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Event not found" });
  });

  test("invalid body → 400 with the documented error shape", async () => {
    const res = await app.request("/api/v1/events", {
      method: "POST",
      headers: json,
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid input format" });
  });
});
