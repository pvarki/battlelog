import { OpenAPIHono } from "@hono/zod-openapi";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.ts";
import { db } from "../../db/client.ts";
import { pushSubscriptions } from "../../db/schema.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import { createLocalPushTransport, MockPushRelay } from "../../services/push/mock-relay.ts";
import { resetVapidCache } from "../../services/push/push.service.ts";
import { createPushRoutes } from "./push.routes.ts";

const dbUp = await checkDbUp("push.api.test");

describe.skipIf(!dbUp)("push API end-to-end with mock Web Push relay", () => {
  const relay = new MockPushRelay();
  const createdEndpoints: string[] = [];

  const testApp = new OpenAPIHono();
  // Wire the production routes with the local mock relay transport for CI.
  testApp.route(
    "/api/v1",
    createPushRoutes({
      transport: createLocalPushTransport(),
      allowLocalhost: true,
      publicOrigin: "https://battlelog.example.com",
      maxPerCallsign: 3,
    }),
  );
  // Also mount a strict production-mode instance to verify SSRF rejection.
  const strictApp = new OpenAPIHono();
  strictApp.route("/api/v1", createPushRoutes());

  const asCallsign = (callsign: string, extra: Record<string, string> = {}) => ({
    "x-clientcert-dn": `CN=${callsign},O=PVARKI`,
    "content-type": "application/json",
    ...extra,
  });

  beforeAll(async () => {
    resetVapidCache();
    await relay.start();
  });

  afterAll(async () => {
    if (createdEndpoints.length > 0) {
      await db
        .delete(pushSubscriptions)
        .where(inArray(pushSubscriptions.endpoint, createdEndpoints));
    }
    await relay.stop();
  });

  it("auto-generates and persists VAPID config, delivers encrypted Declarative Web Push, and prunes 410s", async () => {
    // 1. Fetch VAPID public key (persisted across calls)
    const cfgRes1 = await testApp.request("/api/v1/push/config");
    expect(cfgRes1.status).toBe(200);
    const cfg1 = (await cfgRes1.json()) as { vapidPublicKey: string; subject: string };
    expect(cfg1.vapidPublicKey.length).toBeGreaterThan(80);
    expect(cfg1.subject).toBe("https://battlelog.example.com");

    resetVapidCache();
    const cfgRes2 = await testApp.request("/api/v1/push/config");
    const cfg2 = (await cfgRes2.json()) as { vapidPublicKey: string };
    expect(cfg2.vapidPublicKey).toBe(cfg1.vapidPublicKey);

    // 2. Register a simulated browser device for ALPHA-1
    const device = relay.createDevice("alpha-iphone");
    createdEndpoints.push(device.endpoint);

    const subRes = await testApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("ALPHA-1"),
      body: JSON.stringify({
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)",
      }),
    });
    expect(subRes.status).toBe(201);
    const saved = (await subRes.json()) as { id: string; endpoint: string };
    expect(saved.endpoint).toBe(device.endpoint);

    // Re-saving same endpoint updates in place (200)
    const resaveRes = await testApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("ALPHA-1"),
      body: JSON.stringify({
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
      }),
    });
    expect(resaveRes.status).toBe(200);

    // 3. Callsign isolation: BRAVO-2 cannot list, delete, or hijack ALPHA-1's endpoint
    const bravoList = await testApp.request("/api/v1/push/subscriptions", {
      headers: asCallsign("BRAVO-2"),
    });
    expect(await bravoList.json()).toEqual([]);

    const bravoDelete = await testApp.request(`/api/v1/push/subscriptions/${saved.id}`, {
      method: "DELETE",
      headers: asCallsign("BRAVO-2"),
    });
    expect(bravoDelete.status).toBe(404);

    // Hijack attempt with another device's keys must be rejected with 409
    const attackerDevice = relay.createDevice("bravo-attacker");
    const hijackRes = await testApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("BRAVO-2"),
      body: JSON.stringify({
        endpoint: device.endpoint,
        keys: { p256dh: attackerDevice.p256dh, auth: attackerDevice.auth },
      }),
    });
    expect(hijackRes.status).toBe(409);

    // 4. Send real encrypted test push with spoofed Origin header -> must ignore Origin
    const testRes = await testApp.request("/api/v1/push/test", {
      method: "POST",
      headers: asCallsign("ALPHA-1", { origin: "https://evil.example" }),
      body: JSON.stringify({ endpoint: device.endpoint }),
    });
    expect(testRes.status).toBe(200);
    const summary = (await testRes.json()) as {
      sent: number;
      removed: number;
      failed: number;
      results: Array<{ ok: boolean; status: number }>;
    };
    expect(summary.sent).toBe(1);
    expect(summary.removed).toBe(0);
    expect(summary.failed).toBe(0);
    expect(relay.errors).toEqual([]);
    expect(relay.received).toHaveLength(1);

    const delivered = relay.received[0]!;
    expect(delivered.vapid.publicKey).toBe(cfg1.vapidPublicKey);
    expect(delivered.vapid.sub).toBe("https://battlelog.example.com");
    expect(delivered.headers.urgency).toBe("high");
    expect(delivered.payload.web_push).toBe(8030);
    expect(delivered.payload.notification.title).toBe("BattleLog test notification");
    expect(delivered.payload.notification.navigate).toBe(
      "https://battlelog.example.com/settings/notifications",
    );
    expect(delivered.payload.notification.icon).toBe(
      "https://battlelog.example.com/icons/icon-192.png",
    );

    // Opaque Origin header must never crash /push/config or /push/test
    const opaqueCfg = await testApp.request("/api/v1/push/config", {
      headers: { origin: "data:text/plain,x" },
    });
    expect(opaqueCfg.status).toBe(200);
    expect(((await opaqueCfg.json()) as { subject: string }).subject).toBe(
      "https://battlelog.example.com",
    );

    // lastSuccessAt was recorded on the subscription
    const afterSuccess = (await (
      await testApp.request("/api/v1/push/subscriptions", { headers: asCallsign("ALPHA-1") })
    ).json()) as Array<{ lastSuccessAt: string | null; lastError: string | null }>;
    expect(afterSuccess).toHaveLength(1);
    expect(afterSuccess[0]!.lastSuccessAt).not.toBeNull();
    expect(afterSuccess[0]!.lastError).toBeNull();

    // 5. Legitimate shared-browser transfer (matching p256dh + auth) resets id & lastSuccessAt
    const transferRes = await testApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("BRAVO-2"),
      body: JSON.stringify({
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
      }),
    });
    expect(transferRes.status).toBe(201);
    const transferred = (await transferRes.json()) as {
      id: string;
      lastSuccessAt: string | null;
    };
    expect(transferred.id).not.toBe(saved.id);
    expect(transferred.lastSuccessAt).toBeNull();

    // 6. Simulate 410 Gone from APNs/FCM -> server automatically prunes the row
    relay.setDeviceStatus(device.deviceId, 410, "Expired");
    const goneRes = await testApp.request("/api/v1/push/test", {
      method: "POST",
      headers: asCallsign("BRAVO-2"),
      body: JSON.stringify({}),
    });
    expect(goneRes.status).toBe(200);
    const goneSummary = (await goneRes.json()) as { sent: number; removed: number; failed: number };
    expect(goneSummary.sent).toBe(0);
    expect(goneSummary.removed).toBe(1);

    const afterPrune = await (
      await testApp.request("/api/v1/push/subscriptions", { headers: asCallsign("BRAVO-2") })
    ).json();
    expect(afterPrune).toEqual([]);
  });

  it("enforces per-callsign subscription cap", async () => {
    const devices = Array.from({ length: 4 }, (_, i) => relay.createDevice(`cap-${i}`));
    for (const d of devices) createdEndpoints.push(d.endpoint);

    for (let i = 0; i < 3; i++) {
      const res = await testApp.request("/api/v1/push/subscriptions", {
        method: "POST",
        headers: asCallsign("ECHO-5"),
        body: JSON.stringify({
          endpoint: devices[i]!.endpoint,
          keys: { p256dh: devices[i]!.p256dh, auth: devices[i]!.auth },
        }),
      });
      expect(res.status).toBe(201);
    }

    const overCap = await testApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("ECHO-5"),
      body: JSON.stringify({
        endpoint: devices[3]!.endpoint,
        keys: { p256dh: devices[3]!.p256dh, auth: devices[3]!.auth },
      }),
    });
    expect(overCap.status).toBe(400);
  });

  it("keeps subscription and records lastError on transient 503 relay failure", async () => {
    const device = relay.createDevice("alpha-transient");
    createdEndpoints.push(device.endpoint);
    relay.setDeviceStatus(device.deviceId, 503, "Relay overloaded");

    const subRes = await testApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("CHARLIE-3"),
      body: JSON.stringify({
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
      }),
    });
    expect(subRes.status).toBe(201);

    const testRes = await testApp.request("/api/v1/push/test", {
      method: "POST",
      headers: asCallsign("CHARLIE-3"),
      body: JSON.stringify({}),
    });
    expect(testRes.status).toBe(200);
    const summary = (await testRes.json()) as {
      sent: number;
      removed: number;
      failed: number;
      results: Array<{ ok: boolean; gone?: boolean; status: number | null; reason?: string }>;
    };
    expect(summary.failed).toBe(1);
    expect(summary.removed).toBe(0);
    expect(summary.results[0]).toMatchObject({
      ok: false,
      gone: false,
      status: 503,
      reason: "HTTP 503: Relay overloaded",
    });

    const listed = (await (
      await testApp.request("/api/v1/push/subscriptions", { headers: asCallsign("CHARLIE-3") })
    ).json()) as Array<{ lastError: string | null; lastErrorAt: string | null }>;
    expect(listed).toHaveLength(1);
    expect(listed[0]!.lastError).toBe("HTTP 503: Relay overloaded");
    expect(listed[0]!.lastErrorAt).not.toBeNull();
  });

  it("rejects private/non-HTTPS push endpoints in production mode (SSRF guard)", async () => {
    const device = relay.createDevice("ssrf-check");
    const res = await strictApp.request("/api/v1/push/subscriptions", {
      method: "POST",
      headers: asCallsign("ALPHA-1"),
      body: JSON.stringify({
        endpoint: device.endpoint, // http://127.0.0.1:...
        keys: { p256dh: device.p256dh, auth: device.auth },
      }),
    });
    expect(res.status).toBe(400);
  });

  it("fans out across multiple devices, prunes only expired ones, and deletes by endpoint", async () => {
    const healthy = relay.createDevice("delta-healthy");
    const expired = relay.createDevice("delta-expired");
    createdEndpoints.push(healthy.endpoint, expired.endpoint);
    relay.setDeviceStatus(expired.deviceId, 410, "Unregistered");

    for (const dev of [healthy, expired]) {
      const res = await testApp.request("/api/v1/push/subscriptions", {
        method: "POST",
        headers: asCallsign("DELTA-4"),
        body: JSON.stringify({
          endpoint: dev.endpoint,
          keys: { p256dh: dev.p256dh, auth: dev.auth },
        }),
      });
      expect(res.status).toBe(201);
    }

    const fanoutRes = await testApp.request("/api/v1/push/test", {
      method: "POST",
      headers: asCallsign("DELTA-4"),
      body: JSON.stringify({ title: "Fanout check" }),
    });
    expect(fanoutRes.status).toBe(200);
    const fanout = (await fanoutRes.json()) as { sent: number; removed: number; failed: number };
    expect(fanout).toMatchObject({ sent: 1, removed: 1, failed: 0 });

    const remaining = (await (
      await testApp.request("/api/v1/push/subscriptions", { headers: asCallsign("DELTA-4") })
    ).json()) as Array<{ endpoint: string }>;
    expect(remaining.map((r) => r.endpoint)).toEqual([healthy.endpoint]);

    // Delete by endpoint body succeeds for owner and 404s on repeat
    const delRes = await testApp.request("/api/v1/push/subscriptions", {
      method: "DELETE",
      headers: asCallsign("DELTA-4"),
      body: JSON.stringify({ endpoint: healthy.endpoint }),
    });
    expect(delRes.status).toBe(204);

    const delAgain = await testApp.request("/api/v1/push/subscriptions", {
      method: "DELETE",
      headers: asCallsign("DELTA-4"),
      body: JSON.stringify({ endpoint: healthy.endpoint }),
    });
    expect(delAgain.status).toBe(404);
  });

  it("mounts push routes under both /api and /api/v1 and exposes them in OpenAPI", async () => {
    const fullApp = createApp();
    const [unversioned, versioned, openapi] = await Promise.all([
      fullApp.request("/api/push/config"),
      fullApp.request("/api/v1/push/config"),
      fullApp.request("/openapi.json"),
    ]);
    expect(unversioned.status).toBe(200);
    expect(versioned.status).toBe(200);
    expect(await unversioned.json()).toEqual(await versioned.json());

    if (openapi.status === 200) {
      const spec = (await openapi.json()) as { paths: Record<string, unknown> };
      expect(spec.paths["/api/v1/push/config"]).toBeDefined();
      expect(spec.paths["/api/v1/push/subscriptions"]).toBeDefined();
      expect(spec.paths["/api/v1/push/test"]).toBeDefined();
    }
  });
});
