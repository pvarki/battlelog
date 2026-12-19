import { z } from "@hono/zod-openapi";
const label = z.string().trim().min(1).max(200);
const path = label
  .transform((v) => (v.startsWith("data.") ? v.slice(5) : v))
  .refine(
    (v) =>
      v
        .split(".")
        .every((key) => key.trim() && !["__proto__", "prototype", "constructor"].includes(key)),
    "Use a valid dot path inside data",
  );
const definition = z
  .object({
    name: label,
    sourceType: label,
    field: path,
    active: label,
    completed: z.string().trim().max(200),
    targets: z
      .array(
        z.object({
          reference: path,
          targetType: label,
          field: path,
          eligible: z.array(label).max(32),
          active: label,
          released: z.string().trim().max(200),
          completed: z.string().trim().max(200),
          exclusive: z.boolean(),
          valueType: z.enum(["text", "number", "boolean"]).optional(),
        }),
      )
      .min(1)
      .max(16),
    enabled: z.boolean(),
  })
  .strict();
export const savedRule = definition.extend({
  id: z.string().uuid(),
  version: z.string().uuid(),
  updatedBy: z.string(),
});
export const listedRule = savedRule.extend({
  held: z.object({ reservations: z.number().int(), events: z.number().int() }),
});
export const ruleInput = definition
  .refine(
    (r) =>
      r.targets.every((t) =>
        [t.active, t.released, t.completed]
          .filter(Boolean)
          .every((v) =>
            t.valueType === "number"
              ? Number.isFinite(Number(v))
              : t.valueType === "boolean"
                ? ["true", "false"].includes(v)
                : true,
          ),
      ),
    "Enter valid output values for the target field type",
  )
  .refine((r) => r.active !== r.completed, "Activation and completion values must differ")
  .refine(
    (r) =>
      r.targets.every((t) => (!t.exclusive || !!t.released) && (!r.completed || !!t.completed)),
    "Supply a release value for exclusive targets and an output for each completion trigger",
  )
  .refine(
    (r) => new Set(r.targets.map((t) => t.reference)).size === r.targets.length,
    "Each reference must be unique",
  );
export type RuleInput = z.infer<typeof ruleInput>;
export const ruleRequest = z.object({
  id: z.string().uuid().optional(),
  version: z.string().uuid().optional(),
  preview: z.boolean().default(false),
  rule: ruleInput,
});
