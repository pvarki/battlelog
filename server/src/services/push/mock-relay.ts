import { createECDH, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fetch from "node-fetch";
import { decryptPushPayload, type VerifiedVapid, verifyVapidAuthorization } from "./crypto.ts";
import type { DeclarativePushPayload, PushHttpRequest, PushTransport } from "./types.ts";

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
 * Validates real VAPID ES256 signatures, decrypts RFC 8291 `aes128gcm`
 * ciphertexts with simulated browser keys, and supports per-device status
 * overrides (e.g. 410 Gone) without making any external network calls.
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

  private async handle(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
  ) {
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
