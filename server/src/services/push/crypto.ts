import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  type JsonWebKey,
  randomBytes,
  sign,
  verify,
} from "node:crypto";
import type { DeclarativePushPayload, PushMessage } from "./types.ts";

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

const DEFAULT_RECORD_SIZE = 4096;
const VAPID_MAX_EXP_SEC = 12 * 60 * 60;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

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

/** Generate a fresh P-256 VAPID keypair in standard base64url raw format. */
export const generateVapidKeys = (): VapidKeyPair => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    publicKey: ecdh.getPublicKey().toString("base64url"),
    privateKey: ecdh.getPrivateKey().toString("base64url"),
  };
};

const publicKeyToJwk = (publicKey: string): JsonWebKey => {
  const bytes = decodeBase64Url(publicKey);
  if (!bytes || bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new Error("Invalid VAPID public key: expected 65-byte uncompressed P-256 key");
  }
  return {
    kty: "EC",
    crv: "P-256",
    x: bytes.subarray(1, 33).toString("base64url"),
    y: bytes.subarray(33, 65).toString("base64url"),
  };
};

const privateKeyToJwk = (publicKey: string, privateKey: string): JsonWebKey => {
  const priv = decodeBase64Url(privateKey);
  if (!priv || priv.length !== 32) {
    throw new Error("Invalid VAPID private key: expected 32-byte P-256 scalar");
  }
  return { ...publicKeyToJwk(publicKey), d: priv.toString("base64url") };
};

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

/** Build RFC 8292 `Authorization: vapid t=<jwt>, k=<pub>` header value. */
export const signVapidAuthorization = (params: {
  endpoint: string;
  subject: string;
  publicKey: string;
  privateKey: string;
  nowSec?: number;
  ttlSec?: number;
}): string => {
  const aud = new URL(params.endpoint).origin;
  const sub = validateVapidSubject(params.subject);
  const now = params.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = now + Math.min(Math.max(params.ttlSec ?? VAPID_MAX_EXP_SEC, 60), VAPID_MAX_EXP_SEC);

  const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({ aud, exp, sub })).toString("base64url");
  const signingInput = `${header}.${claims}`;

  const key = createPrivateKey({
    key: privateKeyToJwk(params.publicKey, params.privateKey),
    format: "jwk",
  });
  const signature = sign("sha256", Buffer.from(signingInput), {
    key,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");

  return `vapid t=${signingInput}.${signature}, k=${params.publicKey}`;
};

export type VerifiedVapid = {
  aud: string;
  exp: number;
  sub: string;
  publicKey: string;
};

/** Verify an RFC 8292 VAPID Authorization header (used by the CI mock push relay). */
export const verifyVapidAuthorization = (
  headerValue: string,
  expectedEndpoint: string,
  nowSec = Math.floor(Date.now() / 1000),
): VerifiedVapid => {
  const match =
    /^vapid\s+t=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+),\s*k=([A-Za-z0-9_-]+)$/.exec(
      headerValue.trim(),
    );
  if (!match) throw new Error("Malformed VAPID Authorization header");
  const [, jwt, publicKey] = match;
  if (!jwt || !publicKey) throw new Error("Malformed VAPID Authorization header");

  const [encodedHeader, encodedClaims, encodedSig] = jwt.split(".");
  if (!encodedHeader || !encodedClaims || !encodedSig) throw new Error("Malformed VAPID JWT");

  const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")) as {
    typ?: string;
    alg?: string;
  };
  if (header.alg !== "ES256") throw new Error(`Unsupported VAPID alg: ${header.alg}`);

  const key = createPublicKey({ key: publicKeyToJwk(publicKey), format: "jwk" });
  const sig = Buffer.from(encodedSig, "base64url");
  const ok = verify(
    "sha256",
    Buffer.from(`${encodedHeader}.${encodedClaims}`),
    {
      key,
      dsaEncoding: "ieee-p1363",
    },
    sig,
  );
  if (!ok) throw new Error("Invalid VAPID signature");

  const claims = JSON.parse(Buffer.from(encodedClaims, "base64url").toString("utf8")) as {
    aud?: string;
    exp?: number;
    sub?: string;
  };
  const expectedAud = new URL(expectedEndpoint).origin;
  if (claims.aud !== expectedAud) {
    throw new Error(`VAPID aud mismatch: expected ${expectedAud}, got ${claims.aud}`);
  }
  if (typeof claims.exp !== "number" || claims.exp <= nowSec) {
    throw new Error("VAPID JWT expired");
  }
  if (typeof claims.sub !== "string") throw new Error("Missing VAPID sub");
  validateVapidSubject(claims.sub);

  return { aud: claims.aud, exp: claims.exp, sub: claims.sub, publicKey };
};

const deriveAes128GcmKeys = (params: {
  ecdhSecret: Buffer;
  authSecret: Buffer;
  uaPublic: Buffer;
  asPublic: Buffer;
  salt: Buffer;
}) => {
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    params.uaPublic,
    params.asPublic,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", params.ecdhSecret, params.authSecret, keyInfo, 32));
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, params.salt, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, params.salt, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12),
  );
  return { cek, nonce };
};

/**
 * Encrypt a Web Push payload using RFC 8291 (`aes128gcm`) single-record coding.
 * Optional `salt`, `asPrivateKey`, and `recordSize` support deterministic RFC test vectors.
 */
export const encryptPushPayload = (params: {
  payload: Buffer;
  p256dh: string;
  auth: string;
  salt?: Buffer;
  asPrivateKey?: Buffer;
  recordSize?: number;
}): Buffer => {
  const uaPublic = decodeBase64Url(params.p256dh);
  if (!uaPublic || uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("Invalid subscription p256dh key");
  }
  const authSecret = decodeBase64Url(params.auth);
  if (!authSecret || authSecret.length !== 16) {
    throw new Error("Invalid subscription auth secret");
  }
  if (params.payload.length > MAX_PLAINTEXT_PAYLOAD_BYTES) {
    throw new Error(
      `Push payload exceeds ${MAX_PLAINTEXT_PAYLOAD_BYTES} bytes (${params.payload.length} bytes)`,
    );
  }

  const ecdh = createECDH("prime256v1");
  if (params.asPrivateKey) ecdh.setPrivateKey(params.asPrivateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);

  const salt = params.salt ?? randomBytes(16);
  if (salt.length !== 16) throw new Error("Salt must be 16 bytes");
  const { cek, nonce } = deriveAes128GcmKeys({
    ecdhSecret,
    authSecret,
    uaPublic,
    asPublic,
    salt,
  });

  // RFC 8188 §2: final record ends with delimiter byte 0x02.
  const record = Buffer.concat([params.payload, Buffer.from([0x02])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const rs = params.recordSize ?? DEFAULT_RECORD_SIZE;
  const header = Buffer.alloc(16 + 4 + 1 + 65);
  salt.copy(header, 0);
  header.writeUInt32BE(rs, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);

  const encoded = Buffer.concat([header, ciphertext]);
  if (encoded.length > MAX_ENCRYPTED_PAYLOAD_BYTES) {
    throw new Error(`Encrypted push payload exceeds ${MAX_ENCRYPTED_PAYLOAD_BYTES} bytes`);
  }
  return encoded;
};

/**
 * Decrypt an RFC 8291 (`aes128gcm`) single-record payload using the client's
 * private key and auth secret (used in tests and the CI mock push relay).
 */
export const decryptPushPayload = (params: {
  encrypted: Buffer;
  uaPrivateKey: Buffer;
  auth: string;
}): Buffer => {
  if (params.encrypted.length < ENCRYPTION_OVERHEAD_BYTES) {
    throw new Error("Encrypted payload too short");
  }
  const authSecret = decodeBase64Url(params.auth);
  if (!authSecret || authSecret.length !== 16) throw new Error("Invalid auth secret");

  const salt = params.encrypted.subarray(0, 16);
  const idlen = params.encrypted.readUInt8(20);
  if (idlen !== 65) throw new Error(`Unexpected keyid length: ${idlen}`);
  const asPublic = params.encrypted.subarray(21, 21 + idlen);
  const body = params.encrypted.subarray(21 + idlen);
  const ciphertext = body.subarray(0, body.length - 16);
  const authTag = body.subarray(body.length - 16);

  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(params.uaPrivateKey);
  const uaPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(asPublic);

  const { cek, nonce } = deriveAes128GcmKeys({
    ecdhSecret,
    authSecret,
    uaPublic,
    asPublic,
    salt,
  });

  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  // Strip trailing RFC 8188 zero padding and locate the final 0x02 delimiter.
  let end = decrypted.length - 1;
  while (end >= 0 && decrypted[end] === 0) end--;
  if (end < 0 || decrypted[end] !== 0x02) {
    throw new Error("Invalid RFC 8188 record delimiter");
  }
  return decrypted.subarray(0, end);
};

const resolveNavigateUrl = (navigate: string, origin?: string): string => {
  const trimmed = navigate.trim() || "/";
  if (origin && URL.canParse(trimmed, origin)) {
    const resolved = new URL(trimmed, origin);
    const base = new URL(origin);
    // Keep notification clicks same-origin.
    if (resolved.origin === base.origin) return resolved.href;
  }
  return trimmed.startsWith("/") ? trimmed : "/";
};

/**
 * Serialize a PushMessage into the Declarative Web Push JSON format
 * (`web_push: 8030`), enforcing the 4 KiB encrypted payload budget.
 */
export const serializeDeclarativePayload = (message: PushMessage, origin?: string): Buffer => {
  const title = message.title.trim().slice(0, 200) || "BattleLog";
  const navigate = resolveNavigateUrl(message.navigate, origin);

  const build = (body?: string): Buffer => {
    const notification: DeclarativePushPayload["notification"] = {
      title,
      navigate,
      ...(body ? { body } : {}),
      ...(message.tag ? { tag: message.tag.slice(0, 128) } : {}),
      ...(message.lang ? { lang: message.lang } : {}),
      ...(message.dir ? { dir: message.dir } : {}),
      ...(message.silent !== undefined ? { silent: message.silent } : {}),
      ...(message.icon ? { icon: message.icon } : {}),
      ...(message.appBadge !== undefined ? { app_badge: String(message.appBadge) } : {}),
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
    while (buf.length > MAX_PLAINTEXT_PAYLOAD_BYTES && body && body.length > 4) {
      body = `${body.slice(0, Math.floor(body.length / 2))}…`;
      buf = build(body);
    }
  }
  if (buf.length > MAX_PLAINTEXT_PAYLOAD_BYTES) {
    throw new Error("Push notification metadata exceeds 4 KiB Web Push limit");
  }
  return buf;
};
