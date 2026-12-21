import "varlock/auto-load";
import { like } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { ENV } from "varlock/env";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { dashboards, events } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { CHILD_WIDGET_KEYS } from "../../services/dashboards/dashboards.service.ts";
import { dashboardResponseSchema, dashboardsBatchResponseSchema } from "./dashboards.apiSchema.ts";

// Integration test: requires the local compose DB (docker compose up -d db).
const dbUp = await checkDbUp("dashboards API round-trip test");

const app = createApp();
const runId = `dash-test-${uuidv7()}`;
const dnHeader = { [ENV.RM_MTLS_HEADER]: `CN=${runId}` };
const json = { "content-type": "application/json", ...dnHeader };

const clockWidget = { id: "w1", type: "clock", config: {}, layout: { x: 0, y: 0, w: 5, h: 4 } };

describe.runIf(dbUp)("dashboards HTTP contract", () => {
  afterAll(async () => {
    await db.delete(events).where(like(events.createdBy, `${runId}%`));
    await db.delete(dashboards).where(like(dashboards.createdBy, `${runId}%`));
    await pool.end();
  });

  test("POST → GET → PATCH → DELETE round-trip with version handling", async () => {
    const post = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: "Ops overview", widgets: [clockWidget] }),
    });
    expect(post.status).toBe(201);
    const created = dashboardResponseSchema.parse(await post.json());
    expect(created.createdBy).toBe(runId);
    expect(created.widgets).toEqual([clockWidget]);
    expect(created.version).toBeTruthy();

    const list = await app.request("/api/v1/dashboards");
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: created.id })]),
    );

    const moved = { ...clockWidget, layout: { x: 4, y: 0, w: 6, h: 4 } };
    const patch = await app.request(`/api/v1/dashboards/${created.id}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ version: created.version, widgets: [moved] }),
    });
    expect(patch.status).toBe(200);
    const patched = dashboardResponseSchema.parse(await patch.json());
    expect(patched.widgets).toEqual([moved]);
    expect(patched.updatedBy).toBe(runId);
    expect(patched.version).not.toBe(created.version);

    // Stale version → 409, and the write must not apply.
    const stale = await app.request(`/api/v1/dashboards/${created.id}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ version: created.version, name: "clobbered" }),
    });
    expect(stale.status).toBe(409);
    const after = await app.request(`/api/v1/dashboards/${created.id}`);
    expect(await after.json()).toHaveProperty("name", "Ops overview");

    const del = await app.request(`/api/v1/dashboards/${created.id}`, {
      method: "DELETE",
      headers: dnHeader,
    });
    expect(del.status).toBe(204);
    const gone = await app.request(`/api/v1/dashboards/${created.id}`);
    expect(gone.status).toBe(404);
  });

  test("templates carry the isTemplate flag; plain dashboards default off", async () => {
    const post = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: "Soldier template", isTemplate: true, widgets: [clockWidget] }),
    });
    expect(post.status).toBe(201);
    const created = dashboardResponseSchema.parse(await post.json());
    expect(created.isTemplate).toBe(true);

    const templateEvents = [
      {
        widgetId: clockWidget.id,
        header: "Clock state",
        type: "clock",
        tags: ["template"],
        data: { zone: "UTC" },
      },
    ];
    const patch = await app.request(`/api/v1/dashboards/${created.id}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ version: created.version, templateEvents }),
    });
    expect(patch.status).toBe(200);
    const patched = dashboardResponseSchema.parse(await patch.json());
    expect(patched.templateEvents).toEqual(templateEvents);
    expect(patched.version).not.toBe(created.version);

    const plain = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: "Plain", widgets: [] }),
    });
    expect(await plain.json()).toHaveProperty("isTemplate", false);
  });

  test("a second template with the same name is a 409, not a 500", async () => {
    // Template names are the seeding upsert key, so the collision is real — but
    // a raw constraint violation reaches the UI as an unfixable "try again".
    const body = JSON.stringify({
      name: `Duplicate ${runId}`,
      isTemplate: true,
      widgets: [],
    });
    expect(
      (await app.request("/api/v1/dashboards", { method: "POST", headers: json, body })).status,
    ).toBe(201);

    const again = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body,
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: expect.stringContaining("already exists") });

    // The same name is fine for a plain dashboard: the index is partial.
    const plain = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: `Duplicate ${runId}`, widgets: [] }),
    });
    expect(plain.status).toBe(201);
  });

  test("templateEvents fork into fresh widget event chains when creating a dashboard", async () => {
    const widget = { id: "note", type: "note", config: {}, layout: { x: 0, y: 0, w: 6, h: 4 } };
    const post = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        name: "From template",
        widgets: [widget],
        templateEvents: [
          {
            widgetId: widget.id,
            header: "Initial note",
            type: "note",
            data: { text: "ready" },
          },
        ],
      }),
    });
    expect(post.status).toBe(201);
    const created = dashboardResponseSchema.parse(await post.json());
    const eventId = created.widgets[0]?.config.eventId;
    expect(eventId).toEqual(expect.any(String));
    expect(created.templateEvents).toEqual([]);

    const event = await app.request(`/api/v1/events/${eventId}`);
    expect(event.status).toBe(200);
    expect(await event.json()).toMatchObject({
      eventId,
      header: "Initial note",
      type: "note",
      tags: ["template"],
      data: { text: "ready" },
      createdBy: runId,
    });
  });

  test("two views from a saved template get independent tab documents", async () => {
    const templateEventId = uuidv7();
    const tabs = {
      id: "tabs",
      type: "tabs",
      config: {
        tabs: [
          { id: "child-note", type: "note", config: { eventId: templateEventId, title: "Brief" } },
          { id: "child-clock", type: "clock", config: {} },
        ],
      },
      layout: { x: 0, y: 0, w: 16, h: 12 },
    };
    const post = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        name: `Tabs ${runId}`,
        isTemplate: true,
        widgets: [tabs],
        templateEvents: [
          { widgetId: "child-note", header: "Brief", type: "note", data: { text: "ready" } },
        ],
      }),
    });
    expect(post.status).toBe(201);
    const template = dashboardResponseSchema.parse(await post.json());
    const url = `/api/v1/dashboards/${template.id}`;
    const saved = await app.request(url, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({
        version: template.version,
        widgets: [tabs],
        templateEvents: template.templateEvents,
      }),
    });
    expect(saved.status).toBe(200);
    const { widgets, templateEvents } = dashboardResponseSchema.parse(
      await (await app.request(url)).json(),
    );
    const batch = await app.request("/api/v1/dashboards/batch", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        items: ["One", "Two"].map((name) => ({ name, widgets, templateEvents })),
      }),
    });
    expect(batch.status).toBe(201);
    const { created } = dashboardsBatchResponseSchema.parse(await batch.json());
    expect(created).toHaveLength(2);
    const ids = created.map((row) => {
      const [note, clock] = row.widgets[0]!.config.tabs;
      expect(note.config.title).toBe("Brief");
      expect(note.config.eventId).toEqual(expect.any(String));
      expect(note.config.eventId).not.toBe(templateEventId);
      expect(clock).toEqual(tabs.config.tabs[1]);
      return note.config.eventId;
    });
    expect(ids[0]).not.toBe(ids[1]);
    const edited = await app.request(`/api/v1/events/${ids[0]}`, {
      method: "PATCH",
      headers: json,
      body: JSON.stringify({ data: { text: "changed" } }),
    });
    expect(edited.status).toBe(200);
    const other = await app.request(`/api/v1/events/${ids[1]}`);
    expect(await other.json()).toMatchObject({ header: "Brief", data: { text: "ready" } });
    expect(await (await app.request(url)).json()).toHaveProperty(
      "templateEvents",
      template.templateEvents,
    );
  });

  test("templateEvents fork children of any container in CHILD_WIDGET_KEYS", async () => {
    CHILD_WIDGET_KEYS["test-box"] = "items";
    try {
      const box = {
        id: "box",
        type: "test-box",
        config: {
          tabs: [{ id: "not-a-child", type: "note", config: {} }],
          items: [{ id: "child", type: "note", config: {} }],
        },
        layout: { x: 0, y: 0, w: 16, h: 12 },
      };
      const post = await app.request("/api/v1/dashboards", {
        method: "POST",
        headers: json,
        body: JSON.stringify({
          name: "Box from template",
          widgets: [box],
          templateEvents: [
            { widgetId: "child", header: "Child", type: "note" },
            { widgetId: "not-a-child", header: "Ignored", type: "note" },
          ],
        }),
      });
      expect(post.status).toBe(201);
      const created = (await post.json()) as {
        widgets: { config: { items: { config: { eventId?: string } }[]; tabs?: unknown } }[];
      };
      const config = created.widgets[0]!.config;
      expect(config.items[0]!.config.eventId).toEqual(expect.any(String));
      expect(config.tabs).toEqual(box.config.tabs);
    } finally {
      delete CHILD_WIDGET_KEYS["test-box"];
    }
  });

  test("malformed widget structure is rejected", async () => {
    const res = await app.request("/api/v1/dashboards", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        name: "bad",
        widgets: [{ id: "w1", type: "clock", config: {}, layout: { x: 0, y: 0, w: 0, h: 2 } }],
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid input format" });
  });

  test("a widget copy saves its documents with the layout or rolls them all back", async () => {
    const url = "/api/v1/dashboards";
    const res = await app.request(url, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: "Ops", widgets: [clockWidget] }),
    });
    const board = dashboardResponseSchema.parse(await res.json());
    const copy = {
      ...clockWidget,
      id: "copy",
      type: "tabs",
      config: { tabs: ["first", "second"].map((id) => ({ id, type: "note", config: {} })) },
    };
    const patch = (data: unknown) =>
      app.request(`${url}/${board.id}`, {
        method: "PATCH",
        headers: json,
        body: JSON.stringify({
          version: board.version,
          widgets: [
            clockWidget,
            {
              ...copy,
              forkEvents: [
                { widgetId: "first", header: "First", type: "note", data: { text: "One" } },
                { widgetId: "second", header: "Second", type: "note", data },
              ],
            },
          ],
        }),
      });
    const count = async () =>
      (await db.select({ id: events.id }).from(events).where(like(events.createdBy, runId))).length;
    const before = await count();
    expect((await patch({ kind: "battlelog-image" })).status).toBe(400);
    expect(await count()).toBe(before);
    const saved = await patch({ text: "Two" });
    expect(saved.status).toBe(200);
    const raw = await (await app.request(`${url}/${board.id}`)).json();
    expect(raw).not.toHaveProperty("widgets[1].forkEvents");
    const reloaded = dashboardResponseSchema.parse(raw);
    const [first, second] = reloaded.widgets[1]!.config.tabs;
    expect(first.config.eventId).not.toBe(second.config.eventId);
    for (const [tab, text] of [
      [first, "One"],
      [second, "Two"],
    ]) {
      const event = await app.request(`/api/v1/events/${tab.config.eventId}`);
      expect(await event.json()).toMatchObject({ createdBy: runId, data: { text } });
    }
    expect((await patch({ text: "Retry" })).status).toBe(409);
    expect(await count()).toBe(before + 2);
  });

  test("POST /dashboards/batch creates every item and forks their documents", async () => {
    const note = { id: "note", type: "note", config: {}, layout: { x: 0, y: 0, w: 6, h: 4 } };
    const res = await app.request("/api/v1/dashboards/batch", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        items: [
          {
            // Multi-import keeps each template's own name, folder path included.
            name: "Pack/Alpha",
            widgets: [note],
            templateEvents: [
              { widgetId: "note", header: "Brief", type: "note", data: { text: "ready" } },
            ],
          },
          { name: "Pack/Bravo", widgets: [clockWidget] },
        ],
      }),
    });
    expect(res.status).toBe(201);
    const { created } = (await res.json()) as { created: unknown[] };
    const rows = created.map((d) => dashboardResponseSchema.parse(d));
    expect(rows.map((d) => d.name)).toEqual(["Pack/Alpha", "Pack/Bravo"]);
    expect(rows.every((d) => d.createdBy === runId)).toBe(true);

    // Each item forks its template events into a fresh chain, as single create does.
    const eventId = rows[0]?.widgets[0]?.config.eventId;
    expect(eventId).toEqual(expect.any(String));
    const event = await app.request(`/api/v1/events/${eventId}`);
    expect(await event.json()).toMatchObject({ header: "Brief", data: { text: "ready" } });
  });

  test("a mid-batch failure rolls the whole transaction back", async () => {
    // Two templates share a name: the second trips the unique index, which must
    // undo the first rather than leave the list half-imported.
    const name = `Batch rollback ${runId}`;
    const res = await app.request("/api/v1/dashboards/batch", {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        items: [
          { name, isTemplate: true, widgets: [] },
          { name, isTemplate: true, widgets: [] },
        ],
      }),
    });
    expect(res.status).toBe(409);
    const list = (await (await app.request("/api/v1/dashboards")).json()) as { name: string }[];
    expect(list.filter((d) => d.name === name)).toHaveLength(0);
  });

  test("an empty batch is rejected", async () => {
    const res = await app.request("/api/v1/dashboards/batch", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ items: [] }),
    });
    expect(res.status).toBe(400);
  });
});
