import "varlock/auto-load";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, like } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, describe, expect, test } from "vitest";
import { db, pool } from "./client.ts";
import { dashboards } from "./schema.ts";
import { seedTemplates } from "./seed-templates.ts";
import { checkDbUp } from "./test-helpers.ts";

const dbUp = await checkDbUp("template seeding test");
const runName = `seed-test-${uuidv7()}`;

describe.runIf(dbUp)("seedTemplates", () => {
  afterAll(async () => {
    await db.delete(dashboards).where(like(dashboards.name, `${runName}%`));
    await pool.end();
  });

  test("upserts by name idempotently and skips invalid files", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "tmpl-"));
    const clock = { id: "c1", type: "clock", config: {}, layout: { x: 0, y: 0, w: 8, h: 6 } };
    const templateEvents = [
      { widgetId: "c1", header: "Clock state", type: "clock", data: { zone: "UTC" } },
    ];
    await writeFile(
      path.join(dir, "a.json"),
      JSON.stringify({ name: runName, widgets: [clock], templateEvents }),
    );
    await writeFile(path.join(dir, "bad.json"), "{nope");
    expect(await seedTemplates(dir)).toBe(1);

    // Redeploy with changed widgets: updates the template in place.
    await writeFile(path.join(dir, "a.json"), JSON.stringify({ name: runName, widgets: [] }));
    expect(await seedTemplates(dir)).toBe(1);

    const rows = await db.select().from(dashboards).where(eq(dashboards.name, runName));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.isTemplate).toBe(true);
    expect(rows[0]?.widgets).toEqual([]);
    expect(rows[0]?.templateEvents).toEqual([]);

    const newName = `${runName}/Renamed`;
    await writeFile(
      path.join(dir, "a.json"),
      JSON.stringify({ name: newName, previousName: runName, widgets: [clock] }),
    );
    expect(await seedTemplates(dir)).toBe(1);
    expect(await seedTemplates(dir)).toBe(1);

    const renamed = await db
      .select()
      .from(dashboards)
      .where(like(dashboards.name, `${runName}%`));
    expect(renamed).toHaveLength(1);
    expect(renamed[0]).toMatchObject({ id: rows[0]?.id, name: newName, widgets: [clock] });

    // Both names seeded (an earlier boot seeded the new one): the old copy goes.
    await db.insert(dashboards).values({
      id: uuidv7(),
      name: runName,
      widgets: [],
      templateEvents: [],
      isTemplate: true,
      version: uuidv7(),
      createdBy: "system",
    });
    expect(await seedTemplates(dir)).toBe(1);
    expect(await db.select().from(dashboards).where(eq(dashboards.name, runName))).toHaveLength(0);

    // A retired template is deleted on the next boot.
    expect(await seedTemplates(dir, [newName])).toBe(1);
    const afterRetire = await db.select().from(dashboards).where(eq(dashboards.name, newName));
    expect(afterRetire).toHaveLength(1);
    expect(afterRetire[0]?.id).not.toBe(rows[0]?.id);
    await rm(path.join(dir, "a.json"));
    expect(await seedTemplates(dir, [newName])).toBe(0);
    expect(await db.select().from(dashboards).where(eq(dashboards.name, newName))).toHaveLength(0);
    await rm(dir, { recursive: true, force: true });
  });

  test("missing dir seeds nothing", async () => {
    expect(await seedTemplates("./no-such-templates-dir")).toBe(0);
  });
});
