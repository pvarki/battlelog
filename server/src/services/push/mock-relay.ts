import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  type JsonWebKey,
  randomBytes,
  verify,
} from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import fetch from "node-fetch";
import { decodeBase64Url, validateVapidSubject } from "./crypto.ts";
import type { DeclarativePushPayload, PushHttpRequest, PushTransport } from "./types.ts";

export type VerifiedVapid = {
  aud: string;
  exp: number;
  sub: string;
  publicKey: string;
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

/** Test-only RFC 8292 VAPID Authorization verifier for the CI mock push relay. */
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
    alg?: string;
  };
  if (header.alg !== "ES256") throw new Error(`Unsupported VAPID alg: ${header.alg}`);

  const key = createPublicKey({ key: publicKeyToJwk(publicKey), format: "jwk" });
  const sig = Buffer.from(encodedSig, "base64url");
  const ok = verify(
    "sha256",
    Buffer.from(`${encodedHeader}.${encodedClaims}`),
    { key, dsaEncoding: "ieee-p1363" },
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

/** Test-only RFC 8291 (`aes128gcm`) decryptor for the CI mock push relay. */
export const decryptPushPayload = (params: {
  encrypted: Buffer;
  uaPrivateKey: Buffer;
  auth: string;
}): Buffer => {
  if (params.encrypted.length < 86 + 1 + 16) throw new Error("Encrypted payload too short");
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

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdhSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12),
  );

  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  let end = decrypted.length - 1;
  while (end >= 0 && decrypted[end] === 0) end--;
  if (end < 0 || decrypted[end] !== 0x02) throw new Error("Invalid RFC 8188 record delimiter");
  return decrypted.subarray(0, end);
};

export type SimulatedDevice = {
  deviceId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  uaPrivateKey: Buffer;
};

export type ReceivedPush = {
  deviceId: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  vapid: VerifiedVapid;
  rawEncrypted: Buffer;
  plaintext: string;
  payload: DeclarativePushPayload;
};

/**
 * In-process HTTP mock Web Push service for CI and integration tests.
 * Validates real VAPID ES256 signatures and decrypts RFC 8291 `aes128gcm`
 * ciphertexts generated by `web-push`, with per-device status overrides
 * (e.g. 410 Gone) and zero external network calls.
 */
export class MockPushRelay {
  private server: Server;
  private origin = "";
  private devices = new Map<string, SimulatedDevice>();
  private statusOverrides = new Map<string, { status: number; body?: string }>();
  public readonly received: ReceivedPush[] = [];
  public readonly errors: string[] = [];

  constructor() {
    this.server = createServer((req, res) => {
      void this.handle(req, res);
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const addr = this.server.address() as AddressInfo;
    this.origin = `http://127.0.0.1:${addr.port}`;
    return this.origin;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) =>
      this.server.close((err) => (err ? reject(err) : resolve())),
    );
  }

  createDevice(deviceId = randomBytes(6).toString("hex")): SimulatedDevice {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const device: SimulatedDevice = {
      deviceId,
      endpoint: `${this.origin}/push/${deviceId}`,
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
      uaPrivateKey: ecdh.getPrivateKey(),
    };
    this.devices.set(deviceId, device);
    return device;
  }

  setDeviceStatus(deviceId: string, status: number, body?: string) {
    this.statusOverrides.set(deviceId, { status, body });
  }

  clearDeviceStatus(deviceId: string) {
    this.statusOverrides.delete(deviceId);
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const rawEncrypted = Buffer.concat(chunks);
    const url = `${this.origin}${req.url ?? "/"}`;
    const match = /^\/push\/([^/?#]+)$/.exec(req.url ?? "");
    const deviceId = match?.[1];
    if (!deviceId) {
      res.writeHead(404).end("Unknown push path");
      return;
    }

    const override = this.statusOverrides.get(deviceId);
    if (override) {
      res.writeHead(override.status).end(override.body ?? "");
      return;
    }

    const device = this.devices.get(deviceId);
    if (!device) {
      res.writeHead(410).end("Subscription gone");
      return;
    }

    try {
      const authHeader = req.headers.authorization;
      if (typeof authHeader !== "string") throw new Error("Missing Authorization header");
      const vapid = verifyVapidAuthorization(authHeader, url);
      if (req.headers["content-encoding"] !== "aes128gcm") {
        throw new Error(
          `Expected Content-Encoding: aes128gcm, got ${req.headers["content-encoding"]}`,
        );
      }
      if (!req.headers.ttl) throw new Error("Missing TTL header");

      const plaintextBuf = decryptPushPayload({
        encrypted: rawEncrypted,
        uaPrivateKey: device.uaPrivateKey,
        auth: device.auth,
      });
      const plaintext = plaintextBuf.toString("utf8");
      const payload = JSON.parse(plaintext) as DeclarativePushPayload;

      this.received.push({
        deviceId,
        url,
        headers: req.headers,
        vapid,
        rawEncrypted,
        plaintext,
        payload,
      });
      res.writeHead(201).end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.errors.push(msg);
      res.writeHead(400).end(msg);
    }
  }
}

/** Plain HTTP transport for routing test deliveries to a local MockPushRelay. */
export const createLocalPushTransport = (): PushTransport => async (req: PushHttpRequest) => {
  const res = await fetch(req.url, {
    method: "POST",
    headers: req.headers,
    body: req.body,
    redirect: "error",
    signal: AbortSignal.timeout(req.timeoutMs),
  });
  return { status: res.status, bodyText: await res.text() };
};
