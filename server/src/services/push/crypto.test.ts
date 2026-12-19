import { createECDH, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildEncryptedPushRequest,
  generateVapidKeys,
  isValidAuthSecret,
  isValidP256PrivateKey,
  isValidP256PublicKey,
  MAX_ENCRYPTED_PAYLOAD_BYTES,
  MAX_PLAINTEXT_PAYLOAD_BYTES,
  serializeDeclarativePayload,
  validateVapidSubject,
} from "./crypto.ts";
import { decryptPushPayload, verifyVapidAuthorization } from "./mock-relay.ts";
import { isApplePushEndpoint, validatePushEndpoint } from "./types.ts";

describe("push crypto & protocol (web-push)", () => {
  it("generates valid P-256 VAPID keys and produces verifiable encrypted Declarative Web Push requests", () => {
    const vapid = generateVapidKeys();
    expect(isValidP256PublicKey(vapid.publicKey)).toBe(true);
    expect(isValidP256PrivateKey(vapid.privateKey)).toBe(true);

    const client = createECDH("prime256v1");
    client.generateKeys();
    const p256dh = client.getPublicKey().toString("base64url");
    const auth = randomBytes(16).toString("base64url");
    expect(isValidP256PublicKey(p256dh)).toBe(true);
    expect(isValidAuthSecret(auth)).toBe(true);

    const endpoint = "https://web.push.apple.com/QSomePushToken";
    const { headers, body } = buildEncryptedPushRequest({
      subscription: { endpoint, p256dh, auth },
      message: {
        title: "Contact spotted",
        body: "Grid 35V LG 1234 5678",
        navigate: "/events?tags=urgent",
        tag: "evt-1",
        urgency: "high",
      },
      vapid: { ...vapid, subject: "https://battlelog.example.com" },
      origin: "https://bl.example.org",
      ttl: 3600,
    });

    expect(headers["content-encoding"]).toBe("aes128gcm");
    expect(headers.urgency).toBe("high");
    expect(headers.ttl).toBe("3600");
    expect(body.length).toBeLessThanOrEqual(MAX_ENCRYPTED_PAYLOAD_BYTES);

    const verified = verifyVapidAuthorization(headers.authorization ?? "", endpoint);
    expect(verified.aud).toBe("https://web.push.apple.com");
    expect(verified.sub).toBe("https://battlelog.example.com");
    expect(verified.publicKey).toBe(vapid.publicKey);

    const decrypted = decryptPushPayload({
      encrypted: body,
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
