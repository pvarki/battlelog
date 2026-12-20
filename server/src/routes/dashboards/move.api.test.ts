import "varlock/auto-load";
import { eq } from "drizzle-orm";
import { v7 } from "uuid";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../../app.ts";
import { db, pool } from "../../db/client.ts";
import { dashboards } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { dashboardResponseSchema } from "./dashboards.apiSchema.ts";
const app = createApp(),
  actor = "move-" + v7(),
  json = { "Content-Type": "application/json", "x-clientcert-dn": "CN=" + actor };
const post = (path: string, data: unknown) =>
  app.request("/api/v1/" + path, { method: "POST", headers: json, body: JSON.stringify(data) });
describe.runIf(await checkDbUp("dashboard moves"))("shared navigation", () => {
  afterAll(async () => {
    await db.delete(dashboards).where(eq(dashboards.createdBy, actor));
    await pool.end();
  });
  test("moves the subtree together, rejects descendant and stale moves, keeps dashboard IDs", async () => {
    const make = async (name: string) =>
      dashboardResponseSchema.parse(await (await post("dashboards", { name })).json());
    const a = await make(actor + "/From/One"),
      b = await make(actor + "/From/Sub/Two");
    const source = { kind: "group", path: actor + "/From" },
      versions = { [a.id]: a.version, [b.id]: b.version };
    const move = (destination: string, expected = versions) =>
      post("dashboard-moves", { source, versions: expected, destination });
    expect((await move(actor + "/From/Sub")).status).toBe(409);
    expect((await move(actor + "/Next", { ...versions, [b.id]: "stale" })).status).toBe(409);
    const get = async (id: string) =>
      dashboardResponseSchema.parse(await (await app.request("/api/dashboards/" + id)).json());
    expect((await get(a.id)).name).toBe(a.name);
    expect((await move(actor + "/Next")).status).toBe(204);
    expect((await get(a.id)).name).toBe(actor + "/Next/From/One");
    expect((await get(b.id)).name).toBe(actor + "/Next/From/Sub/Two");
  });
  test("renames a group in place, and refuses to merge it into another", async () => {
    const make = async (name: string) =>
      dashboardResponseSchema.parse(await (await post("dashboards", { name })).json());
    const a = await make(actor + "/R/Old/One");
    await make(actor + "/R/Taken/Two");
    const rename = (name: string) =>
      post("dashboard-moves", {
        source: { kind: "group", path: actor + "/R/Old", name },
        versions: { [a.id]: a.version },
        destination: actor + "/R",
      });
    expect((await rename("Taken")).status).toBe(409);
    expect((await rename("A/B")).status).toBe(400);
    expect((await rename("New")).status).toBe(204);
    const renamed = await (await app.request("/api/dashboards/" + a.id)).json();
    expect(dashboardResponseSchema.parse(renamed).name).toBe(actor + "/R/New/One");
  });
});
