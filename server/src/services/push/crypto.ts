import { createECDH } from "node:crypto";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import type { DeclarativePushPayload, PushMessage, PushSubscriptionTarget } from "./types.ts";

export type VapidKeyPair = {
  /** Base64url-encoded 65-byte uncompressed P-256 public key (0x04 || x || y). */
  publicKey: string;
  /** Base64url-encoded 32-byte P-256 private scalar (d). */
  privateKey: string;
};

/** Maximum encrypted Web Push body accepted across APNs, FCM, and Mozilla (4 KiB). */
export const MAX_ENCRYPTED_PAYLOAD_BYTES = 4096;
/** RFC 8188 coding header (86 bytes) + delimiter (1 byte) + GCM auth tag (16 bytes). */
const ENCRYPTION_OVERHEAD_BYTES = 86 + 1 + 16;
export const MAX_PLAINTEXT_PAYLOAD_BYTES = MAX_ENCRYPTED_PAYLOAD_BYTES - ENCRYPTION_OVERHEAD_BYTES;

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const TOPIC_RE = /^[A-Za-z0-9_-]{1,32}$/;

export const decodeBase64Url = (value: string): Buffer | null => {
  if (!value || !BASE64URL_RE.test(value)) return null;
  return Buffer.from(value, "base64url");
};

export const isValidP256PublicKey = (value: string): boolean => {
  const bytes = decodeBase64Url(value);
  return !!bytes && bytes.length === 65 && bytes[0] === 0x04;
};

export const isValidP256PrivateKey = (value: string): boolean => {
  const bytes = decodeBase64Url(value);
  return !!bytes && bytes.length === 32;
};

export const isValidAuthSecret = (value: string): boolean => {
  const bytes = decodeBase64Url(value);
  return !!bytes && bytes.length === 16;
};

/** Verify that a P-256 public key actually derives from the given private scalar. */
export const isMatchingVapidKeyPair = (publicKey: string, privateKey: string): boolean => {
  const pub = decodeBase64Url(publicKey);
  const priv = decodeBase64Url(privateKey);
  if (!pub || pub.length !== 65 || pub[0] !== 0x04 || !priv || priv.length !== 32) return false;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(priv);
    return ecdh.getPublicKey().equals(pub);
  } catch {
    return false;
  }
};

/** Generate a fresh P-256 VAPID keypair via `web-push`. */
export const generateVapidKeys = (): VapidKeyPair => generateVAPIDKeys();

/**
 * Validate a VAPID `sub` claim. Apple Push Service responds 403 `BadJwtToken`
 * when `sub` is not a valid `mailto:` address (with a dotted domain) or `https:` URL.
 */
export const validateVapidSubject = (subject: string): string => {
  const trimmed = subject.trim();
  if (trimmed.startsWith("mailto:")) {
    const addr = trimmed.slice("mailto:".length);
    const at = addr.indexOf("@");
    const domain = at > 0 ? addr.slice(at + 1) : "";
    if (at <= 0 || !domain.includes(".") || /\s/.test(addr)) {
      throw new Error("VAPID subject mailto: address must include a valid domain");
    }
    return trimmed;
  }
  if (!URL.canParse(trimmed)) {
    throw new Error("VAPID subject must be a mailto: or https: URL");
  }
  const url = new URL(trimmed);
  if (url.protocol !== "https:" || !url.hostname.includes(".")) {
    throw new Error("VAPID subject must be a mailto: or public https: URL");
  }
  return url.origin + (url.pathname === "/" ? "" : url.pathname);
};

const parseHttpOrigin = (origin?: string): URL | null => {
  if (!origin || !URL.canParse(origin)) return null;
  const parsed = new URL(origin);
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin === "null") return null;
  return new URL(parsed.origin);
};

const isSafeRelativePath = (value: string): boolean =>
  value.startsWith("/") && !value.startsWith("//");

/**
 * Resolve a notification URL (`navigate` or `icon`) strictly to same-origin.
 * Rejects protocol-relative URLs (`//evil.example`) and foreign origins; always
 * emits an absolute URL when `origin` is known (required by WebKit Declarative Web Push).
 */
const resolveSameOriginUrl = (
  raw: string | undefined,
  origin: string | undefined,
  fallbackPath: string | null,
): string | undefined => {
  const base = parseHttpOrigin(origin);
  const trimmed = raw?.trim() ?? "";

  if (base) {
    if (trimmed && !trimmed.startsWith("//") && URL.canParse(trimmed, base.href)) {
      const resolved = new URL(trimmed, base);
      if (["http:", "https:"].includes(resolved.protocol) && resolved.origin === base.origin) {
        return resolved.href;
      }
    }
    return fallbackPath ? new URL(fallbackPath, base).href : undefined;
  }

  if (trimmed && isSafeRelativePath(trimmed)) return trimmed;
  return fallbackPath ?? undefined;
};

/**
 * Serialize a PushMessage into the Declarative Web Push JSON format
 * (`web_push: 8030`), enforcing the 4 KiB encrypted payload budget.
 */
export const serializeDeclarativePayload = (message: PushMessage, origin?: string): Buffer => {
  const title = message.title.trim().slice(0, 200) || "BattleLog";
  const navigate = resolveSameOriginUrl(message.navigate, origin, "/") ?? "/";
  const icon = message.icon ? resolveSameOriginUrl(message.icon, origin, null) : undefined;
  const appBadge =
    typeof message.appBadge === "number" &&
    Number.isInteger(message.appBadge) &&
    message.appBadge >= 0
      ? String(message.appBadge)
      : undefined;

  const build = (body?: string): Buffer => {
    const notification: DeclarativePushPayload["notification"] = {
      title,
      navigate,
      ...(body ? { body } : {}),
      ...(message.tag ? { tag: message.tag.slice(0, 128) } : {}),
      ...(message.lang ? { lang: message.lang } : {}),
      ...(message.dir ? { dir: message.dir } : {}),
      ...(message.silent !== undefined ? { silent: message.silent } : {}),
      ...(icon ? { icon } : {}),
      ...(appBadge !== undefined ? { app_badge: appBadge } : {}),
    };
    const payload: DeclarativePushPayload = { web_push: 8030, notification };
    return Buffer.from(JSON.stringify(payload), "utf8");
  };

  let body = message.body?.trim();
  let buf = build(body);
  if (buf.length <= MAX_PLAINTEXT_PAYLOAD_BYTES) return buf;

  // Trim body until the JSON fits safely under the 4 KiB encrypted ceiling.
  if (body) {
    const excess = buf.length - MAX_PLAINTEXT_PAYLOAD_BYTES + 16;
    const targetLen = Math.max(0, body.length - excess);
    body = targetLen > 1 ? `${body.slice(0, targetLen - 1)}…` : undefined;
    buf = build(body);
    while (buf.length > MAX_PLAINTEXT_PAYLOAD_BYTES && body && body.length > 1) {
      body = `${body.slice(0, Math.floor(body.length / 2))}…`;
      buf = build(body);
    }
    if (buf.length > MAX_PLAINTEXT_PAYLOAD_BYTES) {
      buf = build(undefined);
    }
  }
  if (buf.length > MAX_PLAINTEXT_PAYLOAD_BYTES) {
    throw new Error("Push notification metadata exceeds 4 KiB Web Push limit");
  }
  return buf;
};

/**
 * Build an RFC 8291 (`aes128gcm`) encrypted & RFC 8292 VAPID-signed Web Push
 * request via `web-push`, returning headers and encrypted body so delivery can
 * run through our SSRF-filtered HTTP transport.
 */
export const buildEncryptedPushRequest = (params: {
  subscription: Pick<PushSubscriptionTarget, "endpoint" | "p256dh" | "auth">;
  message: PushMessage;
  vapid: VapidKeyPair & { subject: string };
  origin?: string;
  ttl: number;
}): { headers: Record<string, string>; body: Buffer } => {
  const subject = validateVapidSubject(params.vapid.subject);
  const plaintext = serializeDeclarativePayload(params.message, params.origin);
  const topic =
    params.message.topic && TOPIC_RE.test(params.message.topic) ? params.message.topic : undefined;

  const details = generateRequestDetails(
    {
      endpoint: params.subscription.endpoint,
      keys: {
        p256dh: params.subscription.p256dh,
        auth: params.subscription.auth,
      },
    },
    plaintext,
    {
      vapidDetails: {
        subject,
        publicKey: params.vapid.publicKey,
        privateKey: params.vapid.privateKey,
      },
      TTL: params.ttl,
      urgency: params.message.urgency ?? "high",
      contentEncoding: "aes128gcm",
      ...(topic ? { topic } : {}),
    },
  );

  if (!details.body || details.body.length > MAX_ENCRYPTED_PAYLOAD_BYTES) {
    throw new Error(`Encrypted push payload exceeds ${MAX_ENCRYPTED_PAYLOAD_BYTES} bytes`);
  }

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(details.headers)) {
    if (v !== undefined) headers[k.toLowerCase()] = String(v);
  }
  return { headers, body: details.body };
};
