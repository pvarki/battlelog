import { z } from "@hono/zod-openapi";
const text = z.string().max(200);
export const tableQuerySchema = z.object({
  types: z.array(text.min(1)).min(1).max(100),
  tags: z.array(text).max(100).optional(),
  data: z.record(text.min(1), text).optional(),
  search: text,
  timeZone: z
    .string()
    .max(80)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }),
  limit: z.number().int().min(1).max(500),
  columns: z
    .array(
      z.object({
        source: z.enum(["header", "data", "type", "time", "tags", "createdBy"]),
        field: text,
        kind: z.enum(["text", "choice", "multi", "count", "boolean", "images"]),
        filter: z
          .object({
            text: text.optional(),
            min: text.optional(),
            max: text.optional(),
            values: z.array(text).max(24).optional(),
            bool: z.enum(["yes", "no"]).optional(),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(30),
});
export type TableQuery = z.infer<typeof tableQuerySchema>;
