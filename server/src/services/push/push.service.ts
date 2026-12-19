import { Readable } from "node:stream";
import { and, desc, eq } from "drizzle-orm";
import fetch, { type Response as HttpResponse } from "node-fetch";
import { useAgent } from "request-filtering-agent";
import { ENV } from "varlock/env";
import { db } from "../../db/client.ts";
import { pushConfig, type PushSubscriptionRow, pushSubscriptions } from "../../db/schema.ts";
import { logger } from "../../lib/logger.ts";
import {
  encryptPushPayload,
  generateVapidKeys,
  isValidAuthSecret,
  isValidP256PrivateKey,
  isValidP256PublicKey,
  serializeDeclarativePayload,
  signVapidAuthorization,
  validateVapidSubject,
  type VapidKeyPair,
} from "./crypto.ts";
import {
  type PushDeliveryOutcome,
  type PushHttpRequest,
  type PushMessage,
  type PushSubscriptionTarget,
  type PushTransport,
  validatePushEndpoint,
} from "./types.ts";

const DEFAULT_FALLBACK_SUBJECT = "mailto:noreply@battlelog.app";
const DEFAULT_TTL_SEC = 86_400;
const PUSH_TIMEOUT_MS = 10_000;
const MAX_ERROR_BODY_CHARS = 300;
const TOPIC_RE = /^[A-Za-z0-9_-]{1,32}$/;

let cachedKeys: VapidKeyPair | undefined;

/** Clear cached VAPID keys (for tests). */
export const resetVapidCache = () => {
  cachedKeys = undefined;
};

/**
 * Resolve the VAPID contact URI (`sub`). Priority:
 * 1. Explicit `PUSH_VAPID_SUBJECT` env var (validated as `mailto:` or `https:`).
 * 2. Request origin when it is a public `https:` URL (works zero-config in OpenDefence).
 * 3. Safe `mailto:` fallback (Apple rejects `http:` and bare `localhost`).
 */
export const resolveVapidSubject = (requestOrigin?: string): string => {
  if (ENV.PUSH_VAPID_SUBJECT) return validateVapidSubject(ENV.PUSH_VAPID_SUBJECT);
  if (requestOrigin) {
    try {
      return validateVapidSubject(requestOrigin);
    } catch {
      // Local dev (http://localhost) falls through to the Apple-safe fallback.
    }
  }
  return DEFAULT_FALLBACK_SUBJECT;
};

/**
 * Return the deployment's VAPID keypair. Uses `PUSH_VAPID_PUBLIC_KEY` and
 * `PUSH_VAPID_PRIVATE_KEY` when both are set; otherwise generates once and
 * persists in Postgres (`push_config` singleton row) so keys survive restarts
 * and stay consistent across replicas.
 */
export const getVapidKeys = async (): Promise<VapidKeyPair> => {
  if (ENV.PUSH_VAPID_PUBLIC_KEY || ENV.PUSH_VAPID_PRIVATE_KEY) {
    if (!ENV.PUSH_VAPID_PUBLIC_KEY || !ENV.PUSH_VAPID_PRIVATE_KEY) {
      throw new Error("Both PUSH_VAPID_PUBLIC_KEY and PUSH_VAPID_PRIVATE_KEY must be set together");
    }
    if (
      !isValidP256PublicKey(ENV.PUSH_VAPID_PUBLIC_KEY) ||
      !isValidP256PrivateKey(ENV.PUSH_VAPID_PRIVATE_KEY)
    ) {
      throw new Error("Invalid PUSH_VAPID_PUBLIC_KEY or PUSH_VAPID_PRIVATE_KEY format");
    }
    return {
      publicKey: ENV.PUSH_VAPID_PUBLIC_KEY,
      privateKey: ENV.PUSH_VAPID_PRIVATE_KEY,
    };
  }

  if (cachedKeys) return cachedKeys;

  const [existing] = await db.select().from(pushConfig).where(eq(pushConfig.id, 1)).limit(1);
  if (existing) {
    cachedKeys = { publicKey: existing.vapidPublicKey, privateKey: existing.vapidPrivateKey };
    return cachedKeys;
  }

  const generated = generateVapidKeys();
  await db
    .insert(pushConfig)
    .values({
      id: 1,
      vapidPublicKey: generated.publicKey,
      vapidPrivateKey: generated.privateKey,
    })
    .onConflictDoNothing({ target: pushConfig.id });

  const [saved] = await db.select().from(pushConfig).where(eq(pushConfig.id, 1)).limit(1);
  if (!saved) throw new Error("Failed to persist generated VAPID keys");
  cachedKeys = { publicKey: saved.vapidPublicKey, privateKey: saved.vapidPrivateKey };
  return cachedKeys;
};

/**
 * Default production HTTP transport: uses `request-filtering-agent` to enforce
 * public IP resolution at connect time, disables redirects, and bounds response reads.
 */
export const createDefaultPushTransport = (): PushTransport => async (req: PushHttpRequest) => {
  let response: HttpResponse | undefined;
  try {
    response = await fetch(req.url, {
      method: "POST",
      agent: useAgent(req.url),
      headers: req.headers,
      body: req.body,
      redirect: "error",
      size: 16 * 1024,
      signal: AbortSignal.timeout(req.timeoutMs),
    });
    const bodyText = (await response.text()).slice(0, MAX_ERROR_BODY_CHARS);
    return { status: response.status, bodyText };
  } finally {
    if (response?.body instanceof Readable) response.body.destroy();
  }
};

export type UpsertSubscriptionInput = {
  callsign: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
};

export class InvalidSubscriptionError extends Error {}

export const upsertPushSubscription = async (
  input: UpsertSubscriptionInput,
  opts?: { allowLocalhost?: boolean },
): Promise<{ row: PushSubscriptionRow; created: boolean }> => {
  const endpoint = validatePushEndpoint(input.endpoint, opts);
  if (!endpoint) {
    throw new InvalidSubscriptionError("Push endpoint must be a valid public HTTPS URL.");
  }
  if (!isValidP256PublicKey(input.p256dh)) {
    throw new InvalidSubscriptionError("Invalid p256dh subscription key.");
  }
  if (!isValidAuthSecret(input.auth)) {
    throw new InvalidSubscriptionError("Invalid auth subscription secret.");
  }
  const userAgent = input.userAgent?.trim().slice(0, 512) || null;
  const now = new Date();

  const [existing] = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, endpoint))
    .limit(1);

  const [row] = await db
    .insert(pushSubscriptions)
    .values({
      callsign: input.callsign,
      endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        callsign: input.callsign,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent,
        updatedAt: now,
        lastError: null,
        lastErrorAt: null,
      },
    })
    .returning();

  if (!row) throw new Error("Failed to save push subscription");
  return { row, created: !existing };
};

export const listPushSubscriptions = async (callsign: string): Promise<PushSubscriptionRow[]> =>
  db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.callsign, callsign))
    .orderBy(desc(pushSubscriptions.updatedAt));

export const deletePushSubscriptionById = async (
  callsign: string,
  id: string,
): Promise<boolean> => {
  const deleted = await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.callsign, callsign)))
    .returning({ id: pushSubscriptions.id });
  return deleted.length > 0;
};

export const deletePushSubscriptionByEndpoint = async (
  callsign: string,
  endpoint: string,
): Promise<boolean> => {
  const deleted = await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.callsign, callsign)))
    .returning({ id: pushSubscriptions.id });
  return deleted.length > 0;
};

export type SendPushOptions = {
  /** Base origin for resolving relative `navigate` URLs (and default VAPID `sub`). */
  origin?: string;
  transport?: PushTransport;
  vapidKeys?: VapidKeyPair;
  subject?: string;
  timeoutMs?: number;
};

/**
 * Send a Declarative Web Push notification to one subscription.
 * Never throws on remote relay or egress failures: records delivery state and
 * automatically prunes subscriptions that return HTTP 404 or 410.
 */
export const sendToSubscription = async (
  sub: PushSubscriptionTarget,
  message: PushMessage,
  opts: SendPushOptions = {},
): Promise<PushDeliveryOutcome> => {
  const transport = opts.transport ?? createDefaultPushTransport();
  const keys = opts.vapidKeys ?? (await getVapidKeys());
  const subject = opts.subject ?? resolveVapidSubject(opts.origin);
  const ttl = Math.max(0, Math.min(message.ttl ?? DEFAULT_TTL_SEC, 2_419_200));

  let body: Buffer;
  let authorization: string;
  try {
    const plaintext = serializeDeclarativePayload(message, opts.origin);
    body = encryptPushPayload({ payload: plaintext, p256dh: sub.p256dh, auth: sub.auth });
    authorization = signVapidAuthorization({
      endpoint: sub.endpoint,
      subject,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Failed to prepare push payload";
    logger.warn({ err, subscriptionId: sub.id }, "push: failed to build encrypted request");
    return {
      subscriptionId: sub.id,
      endpoint: sub.endpoint,
      ok: false,
      gone: false,
      status: null,
      reason,
    };
  }

  const headers: Record<string, string> = {
    authorization,
    "content-encoding": "aes128gcm",
    "content-type": "application/octet-stream",
    "content-length": String(body.length),
    ttl: String(ttl),
    urgency: message.urgency ?? "high",
  };
  if (message.topic && TOPIC_RE.test(message.topic)) headers.topic = message.topic;

  let res: { status: number; bodyText: string };
  try {
    res = await transport({
      url: sub.endpoint,
      headers,
      body,
      timeoutMs: opts.timeoutMs ?? PUSH_TIMEOUT_MS,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Push service unreachable";
    const now = new Date();
    await db
      .update(pushSubscriptions)
      .set({ lastError: reason.slice(0, MAX_ERROR_BODY_CHARS), lastErrorAt: now })
      .where(eq(pushSubscriptions.id, sub.id))
      .catch(() => {});
    logger.warn({ err, subscriptionId: sub.id }, "push: delivery request failed");
    return {
      subscriptionId: sub.id,
      endpoint: sub.endpoint,
      ok: false,
      gone: false,
      status: null,
      reason,
    };
  }

  if (res.status >= 200 && res.status < 300) {
    await db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: new Date(), lastError: null, lastErrorAt: null })
      .where(eq(pushSubscriptions.id, sub.id))
      .catch(() => {});
    return { subscriptionId: sub.id, endpoint: sub.endpoint, ok: true, status: res.status };
  }

  if (res.status === 404 || res.status === 410) {
    await db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.id, sub.id))
      .catch(() => {});
    logger.info(
      { subscriptionId: sub.id, status: res.status },
      "push: pruned expired subscription",
    );
    return {
      subscriptionId: sub.id,
      endpoint: sub.endpoint,
      ok: false,
      gone: true,
      status: res.status,
      reason: res.bodyText || `Subscription expired (HTTP ${res.status})`,
    };
  }

  const reason = res.bodyText ? `HTTP ${res.status}: ${res.bodyText}` : `HTTP ${res.status}`;
  await db
    .update(pushSubscriptions)
    .set({ lastError: reason.slice(0, MAX_ERROR_BODY_CHARS), lastErrorAt: new Date() })
    .where(eq(pushSubscriptions.id, sub.id))
    .catch(() => {});
  logger.warn(
    { subscriptionId: sub.id, status: res.status },
    "push: push service rejected message",
  );
  return {
    subscriptionId: sub.id,
    endpoint: sub.endpoint,
    ok: false,
    gone: false,
    status: res.status,
    reason,
  };
};

export type BatchPushSummary = {
  sent: number;
  removed: number;
  failed: number;
  results: PushDeliveryOutcome[];
};

/**
 * Fan out a notification to all subscriptions owned by a callsign (or one
 * specific endpoint when `onlyEndpoint` is provided, e.g. for device testing).
 */
export const sendToCallsign = async (
  callsign: string,
  message: PushMessage,
  opts: SendPushOptions & { onlyEndpoint?: string } = {},
): Promise<BatchPushSummary> => {
  const all = await listPushSubscriptions(callsign);
  const targets = opts.onlyEndpoint ? all.filter((s) => s.endpoint === opts.onlyEndpoint) : all;
  if (targets.length === 0) return { sent: 0, removed: 0, failed: 0, results: [] };

  const vapidKeys = opts.vapidKeys ?? (await getVapidKeys());
  const results = await Promise.all(
    targets.map((sub) => sendToSubscription(sub, message, { ...opts, vapidKeys })),
  );
  return {
    sent: results.filter((r) => r.ok).length,
    removed: results.filter((r) => !r.ok && r.gone).length,
    failed: results.filter((r) => !r.ok && !r.gone).length,
    results,
  };
};
