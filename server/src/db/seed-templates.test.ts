import "varlock/auto-load";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, like } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, describe, expect, onTestFinished, test } from "vitest";
import { db, pool } from "./client.ts";
import { dashboards } from "./schema.ts";
import { RETIRED_TEMPLATES, seedTemplates } from "./seed-templates.ts";
import { checkDbUp } from "./test-helpers.ts";

const dbUp = await checkDbUp("template seeding test");

// A shipped template under a retired name would be deleted and seeded again on every boot.
test("no shipped template carries a retired name", async () => {
  const dir = path.join(import.meta.dirname, "../../templates");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
  expect(files.length).toBeGreaterThan(0);
  const names = await Promise.all(
    files.map(
      async (f) => (JSON.parse(await readFile(path.join(dir, f), "utf8")) as { name: string }).name,
    ),
  );
  expect(names.filter((n) => RETIRED_TEMPLATES.includes(n))).toEqual([]);
});

const runPrefix = `seed-test-${uuidv7()}`;
const clock = { id: "c1", type: "clock", config: {}, layout: { x: 0, y: 0, w: 8, h: 6 } };
const templateEvents = [
  { widgetId: "c1", header: "Clock state", type: "clock", data: { zone: "UTC" } },
];
const readTemplates = (prefix: string) =>
  db
    .select()
    .from(dashboards)
    .where(like(dashboards.name, `${prefix}%`))
    .orderBy(dashboards.name);

describe.runIf(dbUp)("seedTemplates", () => {
  afterAll(async () => {
    await db.delete(dashboards).where(like(dashboards.name, `${runPrefix}%`));
    await pool.end();
  });

  test("upserts by name idempotently and skips invalid files", async () => {
    const runName = `${runPrefix}/system`;
    const dir = await mkdtemp(path.join(tmpdir(), "tmpl-"));
    onTestFinished(() => rm(dir, { recursive: true, force: true }));
    await writeFile(
      path.join(dir, "a.json"),
      JSON.stringify({ name: runName, widgets: [clock], templateEvents }),
    );
    await writeFile(path.join(dir, "bad.json"), "{nope");
    expect(await seedTemplates(dir)).toBe(1);
    const [original] = await readTemplates(runName);
    expect(original).toMatchObject({ createdBy: "system", widgets: [clock], templateEvents });

    // Redeploy with changed widgets: updates the template in place.
    await writeFile(path.join(dir, "a.json"), JSON.stringify({ name: runName, widgets: [] }));
    expect(await seedTemplates(dir)).toBe(1);

    const rows = await readTemplates(runName);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(original?.id);
    expect(rows[0]?.version).not.toBe(original?.version);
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

    const renamed = await readTemplates(runName);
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
  });

  test.each(["new", "renamed"])("skips a %s seed when a user owns the name", async (kind) => {
    const dir = await mkdtemp(path.join(tmpdir(), "tmpl-"));
    onTestFinished(() => rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, "a.json");
    const name = `${runPrefix}/${kind}`;
    const previousName = kind === "renamed" ? `${name}/old` : undefined;
    if (previousName) {
      await writeFile(
        file,
        JSON.stringify({ name: previousName, widgets: [clock], templateEvents }),
      );
      expect(await seedTemplates(dir, [])).toBe(1);
    }
    await db.insert(dashboards).values({
      id: uuidv7(),
      name,
      description: "My clock",
      widgets: [clock],
      templateEvents,
      isTemplate: true,
      version: uuidv7(),
      createdBy: "alice",
    });
    const before = await readTemplates(name);
    expect(before).toHaveLength(previousName ? 2 : 1);
    await writeFile(file, JSON.stringify({ name, previousName, widgets: [] }));

    for (let boot = 0; boot < 2; boot++) {
      const count = await seedTemplates(dir, []);
      expect(await readTemplates(name)).toEqual(before);
      expect(count).toBe(0);
    }
  });

  test("missing dir seeds nothing", async () => {
    expect(await seedTemplates("./no-such-templates-dir")).toBe(0);
  });
});
