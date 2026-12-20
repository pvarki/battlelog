import { isDeepStrictEqual } from "node:util";
import { OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, sql } from "drizzle-orm";
import { v7 } from "uuid";
import { ENV } from "varlock/env";
import type { Transaction } from "../../db/client.ts";
import { db } from "../../db/client.ts";
import { eventRules, events, reservations } from "../../db/schema.ts";
import { userIdentity } from "../../middleware/user-identity.ts";
import {
  applyRules,
  configurationGate,
  isHead,
  RuleConflict,
} from "../../services/events/event-rules.ts";
import { listedRule, type RuleInput, ruleRequest, savedRule } from "./rules.apiSchema.ts";

function canManage(user: string | undefined) {
  // OpenDefence dashboard writes and rule writes both pass through userIdentity().
  if (user && ENV.OPENDEFENCE_MODE && ENV.RULE_EDITORS?.trim() === "*") return true;
  if (user)
    return (ENV.RULE_EDITORS ?? "")
      .split(",")
      .map((s) => s.trim())
      .includes(user);
  return (
    !ENV.RULE_EDITORS?.trim() &&
    !ENV.OPENDEFENCE_MODE &&
    !ENV.RM_MTLS_USER_ENFORCE &&
    ENV.NODE_ENV === "development"
  );
}
const behavior = ({ sourceType, field, active, completed, targets, enabled }: RuleInput) => ({
  sourceType,
  field,
  active,
  completed,
  targets,
  enabled,
});
const activeHeads = (tx: Transaction, r: RuleInput) =>
  tx
    .select()
    .from(events)
    .where(
      and(
        isHead,
        eq(events.type, r.sourceType),
        sql`${events.data} #>> string_to_array(${r.field},'.') = ${r.active}`,
      ),
    )
    .orderBy(events.eventId);
/** Every rule, with how many reservations it holds and for how many events. */
const listRules = async () => {
  const rules = await db.select().from(eventRules).orderBy(eventRules.name);
  const held = await db
    .select({
      ruleId: reservations.ruleId,
      reservations: sql<number>`count(*)::int`,
      events: sql<number>`count(DISTINCT ${reservations.sourceId})::int`,
    })
    .from(reservations)
    .groupBy(reservations.ruleId);
  return rules.map((rule) => {
    const found = held.find((h) => h.ruleId === rule.id);
    return {
      ...rule,
      held: { reservations: found?.reservations ?? 0, events: found?.events ?? 0 },
    };
  });
};
class Preview extends Error {
  constructor(readonly count: number) {
    super("Preview");
  }
}
export const ruleRoutes = new OpenAPIHono();
ruleRoutes
  .use("/event-rules", userIdentity())
  .get("/event-rules", async (c) =>
    c.json({
      canManage: canManage(c.get("userCn")),
      rules: await listRules(),
    }),
  )
  .post("/event-rules", async (c) => {
    if (!canManage(c.get("userCn")))
      return c.json({ error: "Rule editor permission required" }, 403);
    const parsed = ruleRequest.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid rule" }, 400);
    const { id, version, rule, preview } = parsed.data;
    const actor = c.get("userCn") ?? "anonymous";
    try {
      const result = await db.transaction(async (tx) => {
        await configurationGate(tx, true);
        const affected = new Set<string>();
        let changed = true;
        if (id) {
          const [old] = await tx.select().from(eventRules).where(eq(eventRules.id, id));
          if (!old || old.version !== version)
            throw new RuleConflict("This rule changed. Reopen it and try again.");
          changed = !isDeepStrictEqual(behavior(old), behavior(rule));
          if (old.enabled && changed) {
            for (const head of await activeHeads(tx, old)) {
              await applyRules(tx, [old], head, { ...head, type: null }, actor, true);
              affected.add(head.eventId);
            }
          }
        }
        const fields = { ...rule, updatedBy: actor, version: v7() };
        const [saved] = id
          ? await tx.update(eventRules).set(fields).where(eq(eventRules.id, id)).returning()
          : await tx.insert(eventRules).values(fields).returning();
        if (!saved) throw new Error("Rule was not saved");
        if (saved.enabled && changed) {
          for (const head of await activeHeads(tx, saved)) {
            await applyRules(tx, [saved], null, head, actor, true);
            affected.add(head.eventId);
          }
        }
        if (preview) throw new Preview(affected.size);
        return { rule: saved, count: affected.size };
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof Preview) return c.json({ count: err.count });
      if (err instanceof RuleConflict)
        return c.json(
          { error: err.message, code: "rule_conflict", resourceId: err.resourceId },
          409,
        );
      throw err;
    }
  });
ruleRoutes.openAPIRegistry.registerPath({
  method: "get",
  path: "/event-rules",
  responses: {
    200: {
      description: "Configured rules and editor access",
      content: {
        "application/json": {
          schema: z.object({ canManage: z.boolean(), rules: listedRule.array() }),
        },
      },
    },
  },
});
ruleRoutes.openAPIRegistry.registerPath({
  method: "post",
  path: "/event-rules",
  request: { body: { required: true, content: { "application/json": { schema: ruleRequest } } } },
  responses: {
    200: {
      description: "Saved rule or rollback-only preview",
      content: {
        "application/json": { schema: z.object({ count: z.number(), rule: savedRule.optional() }) },
      },
    },
    400: { description: "Invalid rule" },
    403: { description: "Editor permission required" },
    409: { description: "Conflicting rule, version or reservation" },
  },
});
