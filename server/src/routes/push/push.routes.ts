import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { userIdentity } from "../../middleware/user-identity.ts";
import {
  deletePushSubscriptionByEndpoint,
  deletePushSubscriptionById,
  getVapidKeys,
  InvalidSubscriptionError,
  listPushSubscriptions,
  resolveConfiguredOrigin,
  resolveVapidSubject,
  sendToCallsign,
  SubscriptionConflictError,
  SubscriptionLimitError,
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
 * Derive the deployment origin for Declarative Web Push `navigate`/`icon` URLs
 * and default VAPID `sub`. Prefers authoritative server config (`PUSH_PUBLIC_ORIGIN`
 * or OpenDefence `kraftwerk-init.json`) and never trusts client-supplied `Origin`
 * headers. Falls back to the request's `Host` (and `http:`/`https:` scheme) only
 * for standalone/local deployments without configured origin.
 */
const deploymentOriginFor = (c: Context, explicitOrigin?: string): string | undefined => {
  const configured = explicitOrigin ?? resolveConfiguredOrigin();
  if (configured) return configured;

  const host = c.req.header("host")?.split(",")[0]?.trim();
  const reqProto = URL.canParse(c.req.url) ? new URL(c.req.url).protocol : "http:";
  const proto = reqProto === "https:" ? "https:" : "http:";
  if (host && URL.canParse(`${proto}//${host}`)) {
    const parsed = new URL(`${proto}//${host}`);
    if (["http:", "https:"].includes(parsed.protocol) && parsed.origin !== "null") {
      return parsed.origin;
    }
  }
  if (URL.canParse(c.req.url)) {
    const parsed = new URL(c.req.url);
    if (["http:", "https:"].includes(parsed.protocol) && parsed.origin !== "null") {
      return parsed.origin;
    }
  }
  return undefined;
};

export type PushRoutesOptions = {
  transport?: PushTransport;
  allowLocalhost?: boolean;
  /** Explicit public origin override (primarily for tests). */
  publicOrigin?: string;
  maxPerCallsign?: number;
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
        const subject = resolveVapidSubject(deploymentOriginFor(c, opts.publicOrigin));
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
          409: json(error, "Endpoint already registered to another callsign"),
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
            { allowLocalhost: opts.allowLocalhost, maxPerCallsign: opts.maxPerCallsign },
          );
          return c.json(toApiPushSubscription(row), created ? 201 : 200);
        } catch (err) {
          if (err instanceof InvalidSubscriptionError || err instanceof SubscriptionLimitError) {
            return c.json({ error: err.message }, 400);
          }
          if (err instanceof SubscriptionConflictError) {
            return c.json({ error: err.message }, 409);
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
          { allowLocalhost: opts.allowLocalhost },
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
        const origin = deploymentOriginFor(c, opts.publicOrigin);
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
            allowLocalhost: opts.allowLocalhost,
          },
        );
        return c.json(summary, 200);
      },
    );

export const pushRoutes = createPushRoutes();
export type PushApi = typeof pushRoutes;
