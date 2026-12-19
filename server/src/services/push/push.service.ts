import { timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import { and, count, desc, eq } from "drizzle-orm";
import fetch, { type Response as HttpResponse } from "node-fetch";
import { useAgent } from "request-filtering-agent";
import { ENV } from "varlock/env";
import { db } from "../../db/client.ts";
import { pushConfig, type PushSubscriptionRow, pushSubscriptions } from "../../db/schema.ts";
import { getManifestProductUri, getOpenDefenceManifest } from "../../lib/kraftwerk.ts";
import { logger } from "../../lib/logger.ts";
import {
  buildEncryptedPushRequest,
  generateVapidKeys,
  isMatchingVapidKeyPair,
  isValidAuthSecret,
  isValidP256PublicKey,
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
const MAX_TTL_SEC = 2_419_200;
const PUSH_TIMEOUT_MS = 10_000;
const MAX_ERROR_BODY_CHARS = 300;
export const MAX_SUBSCRIPTIONS_PER_CALLSIGN = 25;
const FANOUT_CONCURRENCY = 5;

let cachedKeys: VapidKeyPair | undefined;

/** Clear cached VAPID keys (for tests). */
export const resetVapidCache = () => {
  cachedKeys = undefined;
};

const safeOrigin = (raw: string | undefined): string | undefined => {
  if (!raw || !URL.canParse(raw)) return undefined;
  const parsed = new URL(raw);
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin === "null") return undefined;
  return parsed.origin;
};

/**
 * Resolve the server's authoritative public origin (for Declarative Web Push
 * absolute `navigate`/`icon` URLs and default VAPID `sub`). Never trusts
 * client-supplied `Origin` headers.
 */
export const resolveConfiguredOrigin = (): string | undefined => {
  if (ENV.PUSH_PUBLIC_ORIGIN) return safeOrigin(ENV.PUSH_PUBLIC_ORIGIN);
  if (ENV.OPENDEFENCE_MODE) {
    try {
      return safeOrigin(getOpenDefenceManifest().product.uri);
    } catch {
      return undefined;
    }
  }
  return safeOrigin(getManifestProductUri());
};

/**
 * Resolve the VAPID contact URI (`sub`). Priority:
 * 1. Explicit `PUSH_VAPID_SUBJECT` env var (validated as `mailto:` or `https:`).
 * 2. Authoritative deployment origin when it is a public `https:` URL.
 * 3. Safe `mailto:` fallback (Apple rejects `http:` and bare `localhost`).
 */
export const resolveVapidSubject = (deploymentOrigin?: string): string => {
  if (ENV.PUSH_VAPID_SUBJECT) return validateVapidSubject(ENV.PUSH_VAPID_SUBJECT);
  const origin = deploymentOrigin ?? resolveConfiguredOrigin();
  if (origin) {
    try {
      return validateVapidSubject(origin);
    } catch {
      // Local dev (http://localhost) falls through to the Apple-safe fallback.
    }
  }
  return DEFAULT_FALLBACK_SUBJECT;
};

/**
 * Return the deployment's VAPID keypair. Uses `PUSH_VAPID_PUBLIC_KEY` and
 * `PUSH_VAPID_PRIVATE_KEY` when both are set (verifying the public key derives
 * from the private key); otherwise generates once and persists in Postgres
 * (`push_config` singleton row) so keys survive restarts and stay consistent
 * across replicas.
 */
export const getVapidKeys = async (): Promise<VapidKeyPair> => {
  if (ENV.PUSH_VAPID_PUBLIC_KEY || ENV.PUSH_VAPID_PRIVATE_KEY) {
    if (!ENV.PUSH_VAPID_PUBLIC_KEY || !ENV.PUSH_VAPID_PRIVATE_KEY) {
      throw new Error("Both PUSH_VAPID_PUBLIC_KEY and PUSH_VAPID_PRIVATE_KEY must be set together");
    }
    if (!isMatchingVapidKeyPair(ENV.PUSH_VAPID_PUBLIC_KEY, ENV.PUSH_VAPID_PRIVATE_KEY)) {
      throw new Error(
        "Invalid PUSH_VAPID_PUBLIC_KEY or PUSH_VAPID_PRIVATE_KEY: keys must be a matching P-256 keypair",
      );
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
 * Default production HTTP transport: enforces HTTPS, uses `request-filtering-agent`
 * to validate public IP resolution at connect time, disables redirects, and
 * bounds response reads.
 */
export const createDefaultPushTransport = (): PushTransport => async (req: PushHttpRequest) => {
  if (!URL.canParse(req.url) || new URL(req.url).protocol !== "https:") {
    throw new Error("Push transport only allows HTTPS endpoints");
  }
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
export class SubscriptionConflictError extends Error {}
export class SubscriptionLimitError extends Error {}

const constantTimeMatch = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
};

export const upsertPushSubscription = async (
  input: UpsertSubscriptionInput,
  opts?: { allowLocalhost?: boolean; maxPerCallsign?: number },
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
  const maxPerCallsign = opts?.maxPerCallsign ?? MAX_SUBSCRIPTIONS_PER_CALLSIGN;
  const now = new Date();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .limit(1);

    if (existing) {
      if (existing.callsign !== input.callsign) {
        // Prevent cross-callsign endpoint hijacking: only allow transferring a
        // shared browser's endpoint when the caller proves possession of both
        // subscription encryption keys, and reset all previous-user state.
        const ownsDeviceKeys =
          constantTimeMatch(existing.p256dh, input.p256dh) &&
          constantTimeMatch(existing.auth, input.auth);
        if (!ownsDeviceKeys) {
          throw new SubscriptionConflictError(
            "This push endpoint is already registered to another callsign.",
          );
        }

        const [countRow] = await tx
          .select({ value: count() })
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.callsign, input.callsign));
        if ((countRow?.value ?? 0) >= maxPerCallsign) {
          throw new SubscriptionLimitError(
            `Maximum of ${maxPerCallsign} registered push devices per callsign reached.`,
          );
        }

        await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.id, existing.id));
        const [transferred] = await tx
          .insert(pushSubscriptions)
          .values({
            callsign: input.callsign,
            endpoint,
            p256dh: input.p256dh,
            auth: input.auth,
            userAgent,
            preferences: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        if (!transferred) throw new Error("Failed to transfer push subscription");
        return { row: transferred, created: true };
      }

      const [updated] = await tx
        .update(pushSubscriptions)
        .set({
          p256dh: input.p256dh,
          auth: input.auth,
          userAgent,
          updatedAt: now,
          lastError: null,
          lastErrorAt: null,
        })
        .where(eq(pushSubscriptions.id, existing.id))
        .returning();
      if (!updated) throw new Error("Failed to update push subscription");
      return { row: updated, created: false };
    }

    const [countRow] = await tx
      .select({ value: count() })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.callsign, input.callsign));
    if ((countRow?.value ?? 0) >= maxPerCallsign) {
      throw new SubscriptionLimitError(
        `Maximum of ${maxPerCallsign} registered push devices per callsign reached.`,
      );
    }

    const [created] = await tx
      .insert(pushSubscriptions)
      .values({
        callsign: input.callsign,
        endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent,
        updatedAt: now,
      })
      .returning();
    if (!created) throw new Error("Failed to save push subscription");
    return { row: created, created: true };
  });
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

const normalizeEndpointForLookup = (endpoint: string, allowLocalhost?: boolean): string =>
  validatePushEndpoint(endpoint, { allowLocalhost }) ?? endpoint;

export const deletePushSubscriptionByEndpoint = async (
  callsign: string,
  endpoint: string,
  opts?: { allowLocalhost?: boolean },
): Promise<boolean> => {
  const normalized = normalizeEndpointForLookup(endpoint, opts?.allowLocalhost);
  const deleted = await db
    .delete(pushSubscriptions)
    .where(
      and(eq(pushSubscriptions.endpoint, normalized), eq(pushSubscriptions.callsign, callsign)),
    )
    .returning({ id: pushSubscriptions.id });
  return deleted.length > 0;
};

export type SendPushOptions = {
  /** Authoritative origin for resolving relative `navigate`/`icon` URLs (and default VAPID `sub`). */
  origin?: string;
  transport?: PushTransport;
  vapidKeys?: VapidKeyPair;
  subject?: string;
  timeoutMs?: number;
  allowLocalhost?: boolean;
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
  const origin = opts.origin ?? resolveConfiguredOrigin();
  const subject = opts.subject ?? resolveVapidSubject(origin);
  const rawTtl = Number.isFinite(message.ttl) ? Math.trunc(message.ttl!) : DEFAULT_TTL_SEC;
  const ttl = Math.max(0, Math.min(rawTtl, MAX_TTL_SEC));

  let headers: Record<string, string>;
  let body: Buffer;
  try {
    ({ headers, body } = buildEncryptedPushRequest({
      subscription: sub,
      message,
      vapid: { ...keys, subject },
      origin,
      ttl,
    }));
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

const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      out[idx] = await worker(items[idx]!);
    }
  });
  await Promise.all(runners);
  return out;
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
  const onlyNormalized = opts.onlyEndpoint
    ? normalizeEndpointForLookup(opts.onlyEndpoint, opts.allowLocalhost)
    : undefined;
  const targets = onlyNormalized ? all.filter((s) => s.endpoint === onlyNormalized) : all;
  if (targets.length === 0) return { sent: 0, removed: 0, failed: 0, results: [] };

  const vapidKeys = opts.vapidKeys ?? (await getVapidKeys());
  const results = await mapWithConcurrency(targets, FANOUT_CONCURRENCY, (sub) =>
    sendToSubscription(sub, message, { ...opts, vapidKeys }),
  );
  return {
    sent: results.filter((r) => r.ok).length,
    removed: results.filter((r) => !r.ok && r.gone).length,
    failed: results.filter((r) => !r.ok && !r.gone).length,
    results,
  };
};
