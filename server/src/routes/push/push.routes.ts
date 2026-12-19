import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { userIdentity } from "../../middleware/user-identity.ts";
import {
  deletePushSubscriptionByEndpoint,
  deletePushSubscriptionById,
  getVapidKeys,
  InvalidSubscriptionError,
  listPushSubscriptions,
  resolveVapidSubject,
  sendToCallsign,
  upsertPushSubscription,
} from "../../services/push/push.service.ts";
import type { PushTransport } from "../../services/push/types.ts";
import {
  deleteByEndpointSchema,
  pushConfigResponseSchema,
  pushSubscriptionSchema,
  savePushSubscriptionSchema,
  testPushRequestSchema,
  testPushResponseSchema,
  toApiPushSubscription,
} from "./push.apiSchema.ts";

const json = <T extends z.ZodTypeAny>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
});
const error = z.object({ error: z.string() });
const auth = userIdentity();
const authErrors = {
  400: json(error, "Invalid input"),
  401: json(error, "Client certificate identity required"),
};
const idParam = z.object({ id: z.string().uuid() });

/**
 * Derive the public origin from the request (honoring X-Forwarded-Proto/Host
 * behind ingress) so Declarative Web Push `navigate` URLs resolve to the
 * deployment's real address.
 */
const requestOriginOf = (c: Context): string | undefined => {
  const originHeader = c.req.header("origin");
  if (originHeader && URL.canParse(originHeader)) return new URL(originHeader).origin;
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = (c.req.header("x-forwarded-host") ?? c.req.header("host"))?.split(",")[0]?.trim();
  if (host && URL.canParse(`${proto || "https"}://${host}`)) {
    return new URL(`${proto || "https"}://${host}`).origin;
  }
  return URL.canParse(c.req.url) ? new URL(c.req.url).origin : undefined;
};

export type PushRoutesOptions = {
  transport?: PushTransport;
  allowLocalhost?: boolean;
};

export const createPushRoutes = (opts: PushRoutesOptions = {}) =>
  new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success)
        return c.json({ error: result.error.issues[0]?.message ?? "Invalid input" }, 400);
    },
  })
    .openapi(
      createRoute({
        method: "get",
        path: "/push/config",
        responses: {
          200: json(pushConfigResponseSchema, "Web Push VAPID public key and subject"),
        },
      }),
      async (c) => {
        const keys = await getVapidKeys();
        const subject = resolveVapidSubject(requestOriginOf(c));
        return c.json({ vapidPublicKey: keys.publicKey, subject }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/push/subscriptions",
        middleware: auth,
        responses: {
          200: json(z.array(pushSubscriptionSchema), "Caller's registered push devices"),
          401: authErrors[401],
        },
      }),
      async (c) => {
        const callsign = c.get("userCn") ?? "anonymous";
        const rows = await listPushSubscriptions(callsign);
        return c.json(rows.map(toApiPushSubscription), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/push/subscriptions",
        middleware: auth,
        request: {
          body: { ...json(savePushSubscriptionSchema, "Browser PushSubscription"), required: true },
        },
        responses: {
          200: json(pushSubscriptionSchema, "Updated existing subscription"),
          201: json(pushSubscriptionSchema, "Created new subscription"),
          ...authErrors,
        },
      }),
      async (c) => {
        const callsign = c.get("userCn") ?? "anonymous";
        const body = c.req.valid("json");
        try {
          const { row, created } = await upsertPushSubscription(
            {
              callsign,
              endpoint: body.endpoint,
              p256dh: body.keys.p256dh,
              auth: body.keys.auth,
              userAgent: body.userAgent ?? c.req.header("user-agent") ?? null,
            },
            { allowLocalhost: opts.allowLocalhost },
          );
          return c.json(toApiPushSubscription(row), created ? 201 : 200);
        } catch (err) {
          if (err instanceof InvalidSubscriptionError) {
            return c.json({ error: err.message }, 400);
          }
          throw err;
        }
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/push/subscriptions",
        middleware: auth,
        request: {
          body: {
            ...json(deleteByEndpointSchema, "Subscription endpoint to remove"),
            required: true,
          },
        },
        responses: {
          204: { description: "Subscription removed" },
          ...authErrors,
          404: json(error, "Subscription not found"),
        },
      }),
      async (c) => {
        const callsign = c.get("userCn") ?? "anonymous";
        const removed = await deletePushSubscriptionByEndpoint(
          callsign,
          c.req.valid("json").endpoint,
        );
        return removed ? c.body(null, 204) : c.json({ error: "Subscription not found." }, 404);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/push/subscriptions/{id}",
        middleware: auth,
        request: { params: idParam },
        responses: {
          204: { description: "Subscription removed" },
          ...authErrors,
          404: json(error, "Subscription not found"),
        },
      }),
      async (c) => {
        const callsign = c.get("userCn") ?? "anonymous";
        const removed = await deletePushSubscriptionById(callsign, c.req.valid("param").id);
        return removed ? c.body(null, 204) : c.json({ error: "Subscription not found." }, 404);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/push/test",
        middleware: auth,
        request: {
          body: {
            ...json(testPushRequestSchema, "Optional test notification options"),
            required: true,
          },
        },
        responses: {
          200: json(testPushResponseSchema, "Per-device delivery results"),
          ...authErrors,
        },
      }),
      async (c) => {
        const callsign = c.get("userCn") ?? "anonymous";
        const parsed = c.req.valid("json");
        const origin = requestOriginOf(c);
        const summary = await sendToCallsign(
          callsign,
          {
            title: parsed.title ?? "BattleLog test notification",
            body:
              parsed.body ?? `Push delivery is active for ${callsign}. Tap to return to BattleLog.`,
            navigate: "/settings/notifications",
            tag: "battlelog-test",
            icon: "/icons/icon-192.png",
            urgency: "high",
            ttl: 300,
          },
          {
            origin,
            transport: opts.transport,
            onlyEndpoint: parsed.endpoint,
          },
        );
        return c.json(summary, 200);
      },
    );

export const pushRoutes = createPushRoutes();
export type PushApi = typeof pushRoutes;
