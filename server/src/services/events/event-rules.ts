import { and, eq, sql } from "drizzle-orm";
import { v7, validate } from "uuid";
import type { Transaction } from "../../db/client.ts";
import {
  type EventRow,
  eventRules,
  events,
  reservations,
  ruleAudit,
  type RuleTarget,
} from "../../db/schema.ts";
import { linkEventImages } from "./event-images.ts";

export type EventRule = typeof eventRules.$inferSelect;
export class RuleConflict extends Error {
  constructor(
    message: string,
    readonly resourceId?: string,
  ) {
    super(message);
  }
}
export const isHead = sql`NOT EXISTS (SELECT 1 FROM ${events} child WHERE child.update_for = ${events.id})`;
export const readHead = async (tx: Transaction, id: string) =>
  (
    await tx
      .select()
      .from(events)
      .where(and(eq(events.eventId, id), isHead))
  )[0];

// Rule activation reconciles existing heads while holding the exclusive side of this gate.
export const configurationGate = (tx: Transaction, write: boolean) =>
  tx.execute(
    write
      ? sql`SELECT pg_advisory_xact_lock(80474031)`
      : sql`SELECT pg_advisory_xact_lock_shared(80474031)`,
  );

export async function rulesForWrite(tx: Transaction, ...types: (string | null | undefined)[]) {
  await configurationGate(tx, false);
  const enabled = await tx
    .select()
    .from(eventRules)
    .where(eq(eventRules.enabled, true))
    .orderBy(eventRules.id);
  const relevant = enabled.filter(
    (rule) =>
      types.includes(rule.sourceType) ||
      rule.targets.some((target) => types.includes(target.targetType)),
  );
  // Serialize participating writers before any event version or claim is inserted.
  // Unrelated event types retain their normal optimistic concurrency.
  if (relevant.length) await tx.execute(sql`SELECT pg_advisory_xact_lock(80474032)`);
  return relevant.length ? enabled : [];
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const read = (value: unknown, path: string) => {
  for (const key of path.split("."))
    value = object(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  return value;
};
const set = (
  data: unknown,
  path: string,
  value: string | boolean | number,
): Record<string, unknown> => {
  const keys = path.split(".");
  if (data != null && !object(data))
    throw new RuleConflict("The target event data must be an object");
  const result = { ...(object(data) ? data : {}) };
  let cursor = result;
  for (const key of keys.slice(0, -1)) {
    const prev = cursor[key];
    if (prev != null && !object(prev))
      throw new RuleConflict(`Field ${path} crosses a non-object value`);
    const child = { ...(object(prev) ? prev : {}) };
    cursor[key] = child;
    cursor = child;
  }
  cursor[keys[keys.length - 1]!] = value;
  return result;
};
const reference = (row: EventRow | null, rule: EventRule, target: RuleTarget) => {
  if (row?.type !== rule.sourceType) return undefined;
  const ref = read(row.data, target.reference);
  if (ref == null || ref === "") return undefined;
  const id = object(ref) ? ref.eventId : ref;
  if (typeof id !== "string" || !validate(id))
    throw new RuleConflict(`Invalid event reference in ${target.reference}`);
  return id.toLowerCase();
};
const state = (row: EventRow | null, rule: EventRule) => {
  const value = row?.type === rule.sourceType ? read(row.data, rule.field) : undefined;
  return typeof value === "boolean" || typeof value === "number" || typeof value === "string"
    ? String(value)
    : undefined;
};

export async function protectClaim(
  tx: Transaction,
  rules: EventRule[],
  before: EventRow,
  after: { data?: unknown; type?: string | null },
) {
  if (!rules.some((r) => r.targets.some((t) => t.targetType === before.type))) return;
  const [claim] = await tx
    .select()
    .from(reservations)
    .where(eq(reservations.targetId, before.eventId));
  if (!claim) return;
  const target = rules
    .find((r) => r.id === claim.ruleId)
    ?.targets.find((t) => t.reference === claim.reference);
  if (
    target &&
    (before.type !== after.type ||
      read(before.data, target.field) !== read(after.data, target.field))
  )
    throw new RuleConflict(
      `${before.header} is reserved; change the owning event first`,
      before.eventId,
    );
}

type Operation = {
  rule: EventRule;
  target: RuleTarget;
  id: string;
  action: "claim" | "release" | "complete";
};
function actions(rule: EventRule, before: EventRow | null, after: EventRow): Operation[] {
  const previous = state(before, rule),
    next = state(after, rule);
  const was = previous === rule.active,
    active = next === rule.active;
  const complete = !!rule.completed && next === rule.completed && previous !== next;
  if (!was && !active && !complete) return [];
  const operations: Operation[] = [];
  for (const target of rule.targets) {
    const oldId = was ? reference(before, rule, target) : undefined;
    const id = active || complete ? reference(after, rule, target) : undefined;
    if (oldId && (!active || id !== oldId))
      operations.push({
        rule,
        target,
        id: oldId,
        action: complete && (!id || id === oldId) ? "complete" : "release",
      });
    if (id && active && (!was || id !== oldId))
      operations.push({ rule, target, id, action: "claim" });
    if (id && complete && id !== oldId && !target.exclusive)
      operations.push({ rule, target, id, action: "complete" });
  }
  return operations;
}

export async function applyRules(
  tx: Transaction,
  rules: EventRule[],
  before: EventRow | null,
  source: EventRow,
  actor: string,
  reconcile = false,
) {
  if (!rules.length) return;
  const enabled = reconcile
    ? await tx.select().from(eventRules).where(eq(eventRules.enabled, true)).orderBy(eventRules.id)
    : rules;
  const queue = [{ before, source, rules, ancestors: [source.eventId], adopt: reconcile }];
  for (const job of queue) {
    const operations = job.rules.flatMap((r) => actions(r, job.before, job.source));
    // Release first so a reference can move into a newly freed slot in this transaction.
    operations.sort((a, b) => Number(a.action === "claim") - Number(b.action === "claim"));
    for (const op of operations) {
      if (job.ancestors.includes(op.id))
        throw new RuleConflict("Event rules contain a circular reference", op.id);
      const changed = await updateTarget(tx, op, job.source, actor, job.adopt, enabled);
      if (changed) {
        if (queue.length >= 256) throw new RuleConflict("Event rule chain exceeds 256 updates");
        queue.push({
          ...changed,
          rules: enabled,
          ancestors: [...job.ancestors, op.id],
          adopt: false,
        });
      }
    }
  }
}

async function updateTarget(
  tx: Transaction,
  { rule, target, id, action }: Operation,
  source: EventRow,
  actor: string,
  reconcile: boolean,
  rules: EventRule[],
) {
  const row = await readHead(tx, id);
  if (!row || row.type !== target.targetType)
    throw new RuleConflict(`Invalid ${target.reference} target`, id);
  const current = read(row.data, target.field);
  const [claim] = await tx.select().from(reservations).where(eq(reservations.targetId, id));
  const owned =
    claim?.sourceId === source.eventId &&
    claim.ruleId === rule.id &&
    claim.reference === target.reference;
  if (claim && !owned) {
    const held = rules
      .find((r) => r.id === claim.ruleId)
      ?.targets.find((t) => t.reference === claim.reference)?.field;
    if (
      target.exclusive ||
      !held ||
      target.field === held ||
      target.field.startsWith(held + ".") ||
      held.startsWith(target.field + ".")
    )
      throw new RuleConflict(`${row.header} is already reserved`, id);
  }
  if (action === "claim") {
    const currentText =
      typeof current === "string" || typeof current === "number" || typeof current === "boolean"
        ? String(current)
        : "";
    if (
      target.eligible.length &&
      !target.eligible.includes(currentText) &&
      !(reconcile && currentText === target.active)
    )
      throw new RuleConflict(`${row.header} is not available`, id);
    if (target.exclusive && !owned)
      await tx.insert(reservations).values({
        targetId: id,
        sourceId: source.eventId,
        ruleId: rule.id,
        reference: target.reference,
      });
  } else if (target.exclusive) {
    if (!owned) return;
    await tx.delete(reservations).where(eq(reservations.targetId, id));
  }
  const output =
    action === "claim" ? target.active : action === "complete" ? target.completed : target.released;
  if (!output) return;
  const value =
    target.valueType === "number"
      ? Number(output)
      : target.valueType === "boolean"
        ? output === "true"
        : output;
  if (current === value) return;
  const [version] = await tx
    .insert(events)
    .values({
      ...row,
      id: v7(),
      updateFor: row.id,
      createdAt: new Date(),
      updatedBy: actor,
      data: set(row.data, target.field, value),
    })
    .returning();
  if (!version) throw new Error("Missing derived event version");
  await linkEventImages(tx, version);
  await tx
    .insert(ruleAudit)
    .values({ versionId: version.id, ruleId: rule.id, sourceVersion: source.id });
  return { before: row, source: version };
}
