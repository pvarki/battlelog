// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { enableDevicePush, inspectDevicePushStatus } from "./client.ts";

const makeSub = (endpoint: string): PushSubscription =>
  ({
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: "p256dh-val", auth: "auth-val" } }),
    unsubscribe: vi.fn(async () => true),
  }) as unknown as PushSubscription;

const setWindowProp = (key: string, value: unknown) => {
  Object.defineProperty(window, key, { value, configurable: true, writable: true });
};

const setNavigatorProp = (key: string, value: unknown) => {
  Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
};

describe("push client lifecycle", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).pushManager;
  });

  it("reports needs-install on iPhone Safari tabs outside standalone mode", async () => {
    setNavigatorProp(
      "userAgent",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
    );
    setNavigatorProp("standalone", false);
    setWindowProp("matchMedia", () => ({ matches: false }));
    setWindowProp("Notification", undefined);
    setWindowProp("PushManager", undefined);

    const status = await inspectDevicePushStatus([]);
    expect(status.state).toBe("needs-install");
    expect(status.isIos).toBe(true);
    expect(status.isStandalone).toBe(false);
  });

  it("detects lost iOS subscriptions (permission granted, getSubscription null)", async () => {
    setNavigatorProp(
      "userAgent",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
    );
    setNavigatorProp("standalone", true);
    setWindowProp("Notification", { permission: "granted", requestPermission: vi.fn() });
    const pm = { getSubscription: vi.fn(async () => null) } as unknown as PushManager;
    setWindowProp("pushManager", pm);

    const status = await inspectDevicePushStatus([]);
    expect(status.state).toBe("lost");
    expect(status.declarative).toBe(true);
    expect(status.pushManager).toBe(pm);
  });

  it("subscribes BEFORE calling fetch so iOS Safari preserves transient user activation", async () => {
    const order: string[] = [];
    const sub = makeSub("https://web.push.apple.com/Qtoken");

    setWindowProp("Notification", {
      permission: "default",
      requestPermission: vi.fn(async () => {
        order.push("requestPermission");
        return "granted";
      }),
    });

    const pm = {
      getSubscription: vi.fn(async () => null),
      subscribe: vi.fn(async () => {
        order.push("subscribe");
        return sub;
      }),
    } as unknown as PushManager;

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      order.push("fetch");
      return new Response(JSON.stringify({ id: "sub-1", endpoint: sub.endpoint }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    });

    await enableDevicePush("AQID_-8", pm);
    expect(order).toEqual(["requestPermission", "subscribe", "fetch"]);
  });

  it("recovers once from InvalidStateError when VAPID key rotated", async () => {
    const stale = makeSub("https://fcm.googleapis.com/fcm/send/old");
    const fresh = makeSub("https://fcm.googleapis.com/fcm/send/new");
    let attempts = 0;

    setWindowProp("Notification", { permission: "granted", requestPermission: vi.fn() });
    const pm = {
      getSubscription: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(stale),
      subscribe: vi.fn(async () => {
        attempts++;
        if (attempts === 1) throw new DOMException("Different key", "InvalidStateError");
        return fresh;
      }),
    } as unknown as PushManager;

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "sub-2", endpoint: fresh.endpoint }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await enableDevicePush("AQID_-8", pm);
    expect(result.endpoint).toBe(fresh.endpoint);
    expect(stale.unsubscribe).toHaveBeenCalledTimes(1);
    expect(attempts).toBe(2);
  });
});
