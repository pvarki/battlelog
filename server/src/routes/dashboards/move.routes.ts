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
      /** The group's new name. Groups are one level deep, so renaming is all that can change. */
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[^/]+$/),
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
const groupOf = (name: string) => normal(name).split("/").slice(0, -1).join("/");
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
      // An empty path would mean every view without a group.
      if (source.kind === "group" && !group) throw new MoveError("No such group");
      const members = views.filter((v) =>
        source.kind === "view" ? v.id === source.id : groupOf(v.name) === group,
      );
      if (
        !members.length ||
        members.length !== Object.keys(versions).length ||
        members.some((v) => versions[v.id] !== v.version)
      )
        throw new MoveError("The views changed. Reopen Move to and try again.");
      // A deeper destination is only one that older names already made.
      if (
        source.kind === "group"
          ? destination
          : destination.includes("/") && !views.some((v) => groupOf(v.name) === destination)
      )
        throw new MoveError("A group can't be inside another group");
      // Renaming onto another group would merge the two, with no way to tell them apart again.
      if (
        source.kind === "group" &&
        source.name !== group &&
        views.some((v) => groupOf(v.name) === source.name)
      )
        throw new MoveError("A group with that name already exists");
      for (const view of members) {
        const name = [
          source.kind === "view" ? destination : source.name,
          normal(view.name).split("/").at(-1),
        ]
          .filter(Boolean)
          .join("/");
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
