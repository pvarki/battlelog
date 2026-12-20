import { OpenAPIHono, z } from "@hono/zod-openapi";
import { eq, sql } from "drizzle-orm";
import { v7 } from "uuid";
import { db } from "../../db/client.ts";
import { dashboards } from "../../db/schema.ts";
import { userIdentity } from "../../middleware/user-identity.ts";

const move = z.object({
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("view"), id: z.string().uuid() }),
    z.object({
      kind: z.literal("group"),
      path: z.string().min(1).max(100),
      /** A new name for the group itself; left out, it keeps the one it has. */
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[^/]+$/)
        .optional(),
    }),
  ]),
  destination: z.string().max(100),
  versions: z.record(z.string().uuid(), z.string().min(1)),
});
const normal = (name: string) =>
  name
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .join("/");
class MoveError extends Error {}
export const moveRoutes = new OpenAPIHono();
moveRoutes.post("/dashboard-moves", userIdentity(), async (c) => {
  const parsed = move.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid move" }, 400);
  const { source, versions } = parsed.data;
  const destination = normal(parsed.data.destination);
  try {
    await db.transaction(async (tx) => {
      // Group membership comes from names. Stabilize it against concurrent creates and renames.
      await tx.execute(sql`LOCK TABLE dashboards IN SHARE ROW EXCLUSIVE MODE`);
      const views = await tx
        .select({ id: dashboards.id, name: dashboards.name, version: dashboards.version })
        .from(dashboards)
        .where(eq(dashboards.isTemplate, false));
      const group = source.kind === "group" ? normal(source.path) : "";
      if (
        source.kind === "group" &&
        (!group || destination === group || destination.startsWith(group + "/"))
      )
        throw new MoveError("A group cannot be moved inside itself");
      const members = views.filter((v) =>
        source.kind === "view" ? v.id === source.id : normal(v.name).startsWith(group + "/"),
      );
      if (
        !members.length ||
        members.length !== Object.keys(versions).length ||
        members.some((v) => versions[v.id] !== v.version)
      )
        throw new MoveError("The views changed. Reopen Move to and try again.");
      const prefix = group.slice(0, group.lastIndexOf("/") + 1);
      // Renaming onto another group would merge the two, with no way to tell them apart again.
      if (source.kind === "group" && source.name) {
        const renamed = [destination, source.name].filter(Boolean).join("/");
        if (renamed !== group && views.some((v) => normal(v.name).startsWith(renamed + "/")))
          throw new MoveError("A group with that name already exists");
      }
      for (const view of members) {
        const path = normal(view.name);
        const kept = path.slice(prefix.length);
        const suffix =
          source.kind === "view"
            ? path.split("/").at(-1)
            : source.name
              ? source.name + kept.slice(group.length - prefix.length)
              : kept;
        const name = [destination, suffix].filter(Boolean).join("/");
        if (!name || name.length > 100)
          throw new MoveError("The resulting path must be 1–100 characters");
        if (name !== view.name)
          await tx
            .update(dashboards)
            .set({
              name,
              version: v7(),
              updatedAt: new Date(),
              updatedBy: c.get("userCn") ?? "anonymous",
            })
            .where(eq(dashboards.id, view.id));
      }
    });
    return c.body(null, 204);
  } catch (err) {
    if (err instanceof MoveError) return c.json({ error: err.message }, 409);
    throw err;
  }
});
moveRoutes.openAPIRegistry.registerPath({
  method: "post",
  path: "/dashboard-moves",
  request: { body: { required: true, content: { "application/json": { schema: move } } } },
  responses: {
    204: { description: "Moved views" },
    400: { description: "Invalid destination or source" },
    409: { description: "Move conflicts with the current group or version" },
  },
});
