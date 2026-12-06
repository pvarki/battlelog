import { z } from "@hono/zod-openapi";
import type { RssFeed } from "../../db/schema.ts";
import { publicFeedUrl } from "../../services/rss/reader.ts";

const name = z.string().trim().max(100).nullable().optional();
export const addFeedSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(2048)
      .transform((value, ctx) => {
        const url = publicFeedUrl(value);
        if (url) return url;
        ctx.addIssue({ code: "custom", message: "Enter a public HTTP or HTTPS feed URL." });
        return z.NEVER;
      }),
    name,
  })
  .strict();
export const editFeedSchema = z
  .object({ name, enabled: z.boolean().optional() })
  .strict()
  .refine(
    (patch) => patch.name !== undefined || patch.enabled !== undefined,
    "Supply a name or an enabled setting.",
  );

export const feedSchema = z
  .object({
    id: z.string().uuid(),
    url: z.string(),
    name: z.string().nullable(),
    publisherTitle: z.string().nullable(),
    enabled: z.boolean(),
    pending: z.boolean(),
    lastCheckedAt: z.string().datetime().nullable(),
    lastSuccessAt: z.string().datetime().nullable(),
    lastError: z.string().nullable(),
  })
  .openapi("RssFeed");
export type FeedResponse = z.infer<typeof feedSchema>;
export const toApiFeed = (row: RssFeed): FeedResponse => ({
  id: row.id,
  url: row.url,
  name: row.name,
  publisherTitle: row.publisherTitle,
  enabled: row.enabled,
  pending: row.enabled && (row.leaseId !== null || row.nextPullAt.getTime() <= Date.now()),
  lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
  lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
  lastError: row.lastError,
});
