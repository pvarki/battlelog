import { z } from "@hono/zod-openapi";
import type { PushSubscriptionRow } from "../../db/schema.ts";
import { isApplePushEndpoint } from "../../services/push/types.ts";

export const pushConfigResponseSchema = z.object({
  vapidPublicKey: z.string(),
  subject: z.string(),
});

export const pushSubscriptionSchema = z.object({
  id: z.string().uuid(),
  endpoint: z.string(),
  userAgent: z.string().nullable(),
  isApple: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  lastSuccessAt: z.string().datetime().nullable(),
  lastErrorAt: z.string().datetime().nullable(),
  lastError: z.string().nullable(),
});

export type PushSubscriptionResponse = z.infer<typeof pushSubscriptionSchema>;

export const toApiPushSubscription = (row: PushSubscriptionRow): PushSubscriptionResponse => ({
  id: row.id,
  endpoint: row.endpoint,
  userAgent: row.userAgent,
  isApple: isApplePushEndpoint(row.endpoint),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
  lastErrorAt: row.lastErrorAt?.toISOString() ?? null,
  lastError: row.lastError,
});

export const savePushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(128),
  }),
  userAgent: z.string().max(512).optional(),
});

export const deleteByEndpointSchema = z.object({
  endpoint: z.string().url().max(2048),
});

export const testPushRequestSchema = z.object({
  endpoint: z.string().url().max(2048).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(500).optional(),
});

export const pushDeliveryOutcomeSchema = z.discriminatedUnion("ok", [
  z.object({
    subscriptionId: z.string().uuid(),
    endpoint: z.string(),
    ok: z.literal(true),
    status: z.number().int(),
  }),
  z.object({
    subscriptionId: z.string().uuid(),
    endpoint: z.string(),
    ok: z.literal(false),
    gone: z.boolean(),
    status: z.number().int().nullable(),
    reason: z.string(),
  }),
]);

export const testPushResponseSchema = z.object({
  sent: z.number().int(),
  removed: z.number().int(),
  failed: z.number().int(),
  results: z.array(pushDeliveryOutcomeSchema),
});

export type TestPushResponse = z.infer<typeof testPushResponseSchema>;
