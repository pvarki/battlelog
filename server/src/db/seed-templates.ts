import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray, notExists, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { logger } from "../lib/logger.ts";
import { widgetSchema } from "../routes/dashboards/dashboards.apiSchema.ts";
import { db } from "./client.ts";
import { dashboards } from "./schema.ts";

/** Built-in templates that were removed: a boot deletes them from servers that seeded them. */
export const RETIRED_TEMPLATES: readonly string[] = [
  "Air alerts",
  "Rekisterit/Kalusto",
  "Rekisterit/Lentäjät",
  "Rekisterit/Tehtävät",
];

const templateFileSchema = z.object({
  name: z.string().min(1).max(100),
  previousName: z.string().min(1).max(100).optional(),
  description: z.string().max(280).optional(),
  widgets: z.array(widgetSchema).max(50),
  templateEvents: z
    .array(
      z.object({
        widgetId: z.string().min(1).max(64),
        header: z.string().min(1).max(100),
        type: z.string().min(1).max(64),
        tags: z.array(z.string().min(1)).optional(),
        data: z.any().optional(),
      }),
    )
    .max(50)
    .default([]),
});

/**
 * Seed system templates by name from *.json in `dir`. Redeploys leave user
 * templates and instantiated dashboards alone. Pre-start templates must not carry
 * eventIds (the events don't exist yet); each instance forks fresh state.
 * Missing dir means nothing to seed.
 */
export const seedTemplates = async (
  dir = "./templates",
  retired: readonly string[] = RETIRED_TEMPLATES,
): Promise<number> => {
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
  } catch {
    return 0;
  }
  if (retired.length > 0)
    await db
      .delete(dashboards)
      .where(
        and(
          eq(dashboards.isTemplate, true),
          eq(dashboards.createdBy, "system"),
          inArray(dashboards.name, [...retired]),
        ),
      );
  let count = 0;
  for (const file of files) {
    let parsed: ReturnType<typeof templateFileSchema.safeParse>;
    try {
      parsed = templateFileSchema.safeParse(
        JSON.parse(await readFile(path.join(dir, file), "utf8")),
      );
    } catch (err) {
      logger.error({ file, err }, "template file unreadable; skipped");
      continue;
    }
    if (!parsed.success) {
      logger.error({ file, issues: parsed.error.issues }, "template file invalid; skipped");
      continue;
    }
    const { name, previousName, description = null, widgets, templateEvents } = parsed.data;
    if (previousName) {
      // Move the existing system template into its new path before upserting.
      const destination = db
        .select({ id: dashboards.id })
        .from(dashboards)
        .where(and(eq(dashboards.isTemplate, true), eq(dashboards.name, name)));
      await db
        .update(dashboards)
        .set({ name })
        .where(
          and(
            eq(dashboards.isTemplate, true),
            eq(dashboards.createdBy, "system"),
            eq(dashboards.name, previousName),
            notExists(destination),
          ),
        )
        .catch((err) => {
          // A concurrent insert can win after NOT EXISTS. Let the upsert check its owner.
          if (err?.code !== "23505" || err.constraint !== "dashboards_template_name_unique")
            throw err;
        });
    }
    // Upsert against the partial unique index — safe under concurrent boots.
    const [seeded] = await db
      .insert(dashboards)
      .values({
        id: uuidv7(),
        name,
        description,
        widgets,
        templateEvents,
        isTemplate: true,
        version: uuidv7(),
        createdBy: "system",
      })
      .onConflictDoUpdate({
        target: dashboards.name,
        targetWhere: sql`${dashboards.isTemplate}`,
        setWhere: eq(dashboards.createdBy, "system"),
        set: {
          description,
          widgets,
          templateEvents,
          version: uuidv7(),
          updatedAt: new Date(),
          updatedBy: "system",
        },
      })
      .returning({ id: dashboards.id });
    if (!seeded) {
      logger.warn({ file, name }, "skipping seed because a user owns the template name");
      continue;
    }
    // Drop the old copy only after the new system template is in place.
    if (previousName && previousName !== name) {
      await db
        .delete(dashboards)
        .where(
          and(
            eq(dashboards.isTemplate, true),
            eq(dashboards.createdBy, "system"),
            eq(dashboards.name, previousName),
          ),
        );
    }
    count++;
  }
  if (count > 0) logger.info({ count }, "templates seeded");
  return count;
};
