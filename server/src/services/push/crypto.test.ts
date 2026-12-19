import { createECDH, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptPushPayload,
  encryptPushPayload,
  generateVapidKeys,
  isValidAuthSecret,
  isValidP256PrivateKey,
  isValidP256PublicKey,
  MAX_ENCRYPTED_PAYLOAD_BYTES,
  MAX_PLAINTEXT_PAYLOAD_BYTES,
  serializeDeclarativePayload,
  signVapidAuthorization,
  validateVapidSubject,
  verifyVapidAuthorization,
} from "./crypto.ts";
import { isApplePushEndpoint, validatePushEndpoint } from "./types.ts";

describe("push crypto & protocol", () => {
  it("generates valid P-256 VAPID keys and signs/verifies ES256 JWT headers", () => {
    const keys = generateVapidKeys();
    expect(isValidP256PublicKey(keys.publicKey)).toBe(true);
    expect(isValidP256PrivateKey(keys.privateKey)).toBe(true);

    const endpoint = "https://web.push.apple.com/QSomePushToken";
    const now = 1_800_000_000;
    const header = signVapidAuthorization({
      endpoint,
      subject: "https://battlelog.example.com",
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      nowSec: now,
      ttlSec: 3600,
    });

    const verified = verifyVapidAuthorization(header, endpoint, now + 10);
    expect(verified.aud).toBe("https://web.push.apple.com");
    expect(verified.sub).toBe("https://battlelog.example.com");
    expect(verified.publicKey).toBe(keys.publicKey);
    expect(verified.exp).toBe(now + 3600);

    // Reject mismatched audience and expired JWTs
    expect(() =>
      verifyVapidAuthorization(header, "https://fcm.googleapis.com/fcm/send/abc", now + 10),
    ).toThrow(/aud mismatch/i);
    expect(() => verifyVapidAuthorization(header, endpoint, now + 3601)).toThrow(/expired/i);
  });

  it("enforces Apple-compatible VAPID subjects (mailto: or public https: only)", () => {
    expect(validateVapidSubject("mailto:ops@battlelog.example")).toBe(
      "mailto:ops@battlelog.example",
    );
    expect(validateVapidSubject("https://battlelog.example/")).toBe("https://battlelog.example");
    expect(() => validateVapidSubject("http://battlelog.example")).toThrow();
    expect(() => validateVapidSubject("https://localhost")).toThrow();
    expect(() => validateVapidSubject("mailto:ops@localhost")).toThrow();
    expect(() => validateVapidSubject("not-a-uri")).toThrow();
  });

  it("matches the official RFC 8291 Section 5 test vector byte-for-byte", () => {
    // Official IETF RFC 8291 §5 ("Push Message Encryption Example") test vector.
    const plaintext = Buffer.from("When I grow up, I want to be a watermelon", "utf8");
    const auth = "BTBZMqHH6r4Tts7J_aSIgg"; // pragma: allowlist secret
    const uaPrivate = Buffer.from(
      "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", // pragma: allowlist secret
      "base64url",
    );
    const p256dh =
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx" + // pragma: allowlist secret
      "aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"; // pragma: allowlist secret
    const asPrivate = Buffer.from(
      "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", // pragma: allowlist secret
      "base64url",
    );
    const expectedBase64Url =
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" + // pragma: allowlist secret
      "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" + // pragma: allowlist secret
      "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"; // pragma: allowlist secret
    const expected = Buffer.from(expectedBase64Url, "base64url");
    const salt = expected.subarray(0, 16);

    const encrypted = encryptPushPayload({
      payload: plaintext,
      p256dh,
      auth,
      salt,
      asPrivateKey: asPrivate,
      recordSize: 4096,
    });

    expect(encrypted.toString("base64url")).toBe(expectedBase64Url);
    // 86-byte coding header + 41-byte plaintext + 1-byte delimiter + 16-byte GCM tag = 144 bytes.
    expect(encrypted.length).toBe(144);

    const decrypted = decryptPushPayload({
      encrypted: expected,
      uaPrivateKey: uaPrivate,
      auth,
    });
    expect(decrypted.toString("utf8")).toBe("When I grow up, I want to be a watermelon");
  });

  it("encrypts and decrypts RFC 8291 aes128gcm payloads and detects tampering", () => {
    const client = createECDH("prime256v1");
    client.generateKeys();
    const p256dh = client.getPublicKey().toString("base64url");
    const auth = randomBytes(16).toString("base64url");
    expect(isValidP256PublicKey(p256dh)).toBe(true);
    expect(isValidAuthSecret(auth)).toBe(true);

    const payload = serializeDeclarativePayload(
      {
        title: "Contact spotted",
        body: "Grid 35V LG 1234 5678",
        navigate: "/events?tags=urgent",
        tag: "evt-1",
      },
      "https://bl.example.org",
    );

    const encrypted = encryptPushPayload({ payload, p256dh, auth });
    expect(encrypted.length).toBeLessThanOrEqual(MAX_ENCRYPTED_PAYLOAD_BYTES);
    // RFC 8188 header check: salt(16) + rs(4) + idlen(1 = 65) + asPublic(65)
    expect(encrypted.readUInt8(20)).toBe(65);
    expect(encrypted.readUInt8(21)).toBe(0x04);

    const decrypted = decryptPushPayload({
      encrypted,
      uaPrivateKey: client.getPrivateKey(),
      auth,
    });
    expect(JSON.parse(decrypted.toString("utf8"))).toEqual({
      web_push: 8030,
      notification: {
        title: "Contact spotted",
        body: "Grid 35V LG 1234 5678",
        navigate: "https://bl.example.org/events?tags=urgent",
        tag: "evt-1",
      },
    });

    // Flipping one ciphertext byte must fail GCM authentication
    const tampered = Buffer.from(encrypted);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    expect(() =>
      decryptPushPayload({ encrypted: tampered, uaPrivateKey: client.getPrivateKey(), auth }),
    ).toThrow();
  });

  it("caps oversized declarative notification bodies within the 4 KiB Web Push budget", () => {
    const payload = serializeDeclarativePayload(
      {
        title: "Long alert",
        body: "A".repeat(8000),
        navigate: "/events",
      },
      "https://bl.example.org",
    );
    expect(payload.length).toBeLessThanOrEqual(MAX_PLAINTEXT_PAYLOAD_BYTES);
    const parsed = JSON.parse(payload.toString("utf8")) as {
      web_push: number;
      notification: { body: string; navigate: string };
    };
    expect(parsed.web_push).toBe(8030);
    expect(parsed.notification.body.endsWith("…")).toBe(true);
    expect(parsed.notification.navigate).toBe("https://bl.example.org/events");
  });

  it("keeps notification navigate URLs same-origin", () => {
    const payload = serializeDeclarativePayload(
      { title: "Alert", navigate: "https://evil.example/phish" },
      "https://bl.example.org",
    );
    const parsed = JSON.parse(payload.toString("utf8")) as {
      notification: { navigate: string };
    };
    expect(parsed.notification.navigate).toBe("/");
  });

  it("classifies Apple push endpoints and rejects SSRF push endpoints", () => {
    expect(isApplePushEndpoint("https://web.push.apple.com/Qabc")).toBe(true);
    expect(isApplePushEndpoint("https://push.apple.com/Qabc")).toBe(true);
    expect(isApplePushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(false);

    expect(validatePushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(
      "https://fcm.googleapis.com/fcm/send/abc",
    );
    expect(validatePushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBeNull();
    expect(validatePushEndpoint("https://127.0.0.1/push")).toBeNull();
    expect(validatePushEndpoint("https://10.0.0.5/push")).toBeNull();
    expect(validatePushEndpoint("https://169.254.169.254/latest")).toBeNull();
    expect(validatePushEndpoint("https://service.default.svc/push")).toBeNull();
    expect(validatePushEndpoint("http://127.0.0.1:9999/push/dev1", { allowLocalhost: true })).toBe(
      "http://127.0.0.1:9999/push/dev1",
    );
  });
});
