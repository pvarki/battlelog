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
  test("moves a view into a group, but never makes a group inside a group", async () => {
    const make = async (name: string) =>
      dashboardResponseSchema.parse(await (await post("dashboards", { name })).json());
    const get = async (id: string) =>
      dashboardResponseSchema.parse(await (await app.request("/api/dashboards/" + id)).json());
    const a = await make(actor + "-view");
    const move = (destination: string, version = a.version) =>
      post("dashboard-moves", {
        source: { kind: "view", id: a.id },
        versions: { [a.id]: version },
        destination,
      });
    expect((await move(actor + "-g/Sub")).status).toBe(409);
    expect((await move(actor + "-g", "stale")).status).toBe(409);
    expect((await get(a.id)).name).toBe(a.name);
    expect((await move(actor + "-g")).status).toBe(204);
    expect((await get(a.id)).name).toBe(actor + "-g/" + a.name);
  });
  test("renames a group, keeps deeper names apart, and refuses to merge two", async () => {
    const make = async (name: string) =>
      dashboardResponseSchema.parse(await (await post("dashboards", { name })).json());
    const get = async (id: string) =>
      dashboardResponseSchema.parse(await (await app.request("/api/dashboards/" + id)).json());
    const a = await make(actor + "-old/One"),
      deeper = await make(actor + "-old/Sub/Two");
    await make(actor + "-taken/Three");
    const rename = (name: string, destination = "") =>
      post("dashboard-moves", {
        source: { kind: "group", path: actor + "-old", name },
        versions: { [a.id]: a.version },
        destination,
      });
    const ungrouped = await post("dashboard-moves", {
      source: { kind: "group", path: "/", name: actor + "-all" },
      versions: { [a.id]: a.version },
      destination: "",
    });
    expect(await ungrouped.json()).toEqual({ error: "No such group" });
    expect((await rename(actor + "-taken")).status).toBe(409);
    expect((await rename("A/B")).status).toBe(400);
    expect((await rename(actor + "-new", actor + "-taken")).status).toBe(409);
    expect((await rename(actor + "-new")).status).toBe(204);
    expect((await get(a.id)).name).toBe(actor + "-new/One");
    expect((await get(deeper.id)).name).toBe(deeper.name);
  });
});
