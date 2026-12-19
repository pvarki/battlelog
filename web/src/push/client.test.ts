// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  disableDevicePush,
  enableDevicePush,
  inspectDevicePushStatus,
  PUSH_OPTED_IN_KEY,
  urlBase64ToUint8Array,
} from "./client.ts";

const makeSub = (endpoint: string, vapidPublicKey?: string): PushSubscription =>
  ({
    endpoint,
    options: {
      userVisibleOnly: true,
      applicationServerKey: vapidPublicKey ? urlBase64ToUint8Array(vapidPublicKey).buffer : null,
    },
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
    localStorage.removeItem(PUSH_OPTED_IN_KEY);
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

  it("does not hang on navigator.serviceWorker.ready when no SW is registered", async () => {
    setNavigatorProp("userAgent", "Mozilla/5.0 (X11; Linux x86_64) Chrome/135.0.0.0");
    setWindowProp("Notification", { permission: "default" });
    setWindowProp("PushManager", function PushManager() {});
    setNavigatorProp("serviceWorker", {
      getRegistration: vi.fn(async () => undefined),
      // Spec-accurate: `ready` never resolves when no SW is registered.
      ready: new Promise(() => {}),
    });

    const status = await inspectDevicePushStatus([]);
    expect(status.state).toBe("unsupported");
    expect(status.serviceWorkerMissing).toBe(true);
  });

  it("detects lost iOS subscriptions only when user previously opted in (not after intentional Turn off)", async () => {
    setNavigatorProp(
      "userAgent",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
    );
    setNavigatorProp("standalone", true);
    setWindowProp("Notification", { permission: "granted", requestPermission: vi.fn() });
    const pm = { getSubscription: vi.fn(async () => null) } as unknown as PushManager;
    setWindowProp("pushManager", pm);

    // Without opt-in flag (e.g. after intentional Turn off), show "prompt" (Off), not "lost".
    const offStatus = await inspectDevicePushStatus([]);
    expect(offStatus.state).toBe("prompt");

    // With opt-in flag set, missing subscription surfaces as "lost".
    localStorage.setItem(PUSH_OPTED_IN_KEY, "1");
    const lostStatus = await inspectDevicePushStatus([]);
    expect(lostStatus.state).toBe("lost");
    expect(lostStatus.declarative).toBe(true);
    expect(lostStatus.pushManager).toBe(pm);
  });

  it("calls pm.subscribe() directly before fetch so iOS Safari preserves transient user activation", async () => {
    const order: string[] = [];
    const sub = makeSub("https://web.push.apple.com/Qtoken", "AQID_-8");

    const requestPermission = vi.fn(async () => {
      order.push("requestPermission");
      return "granted";
    });
    setWindowProp("Notification", { permission: "default", requestPermission });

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

    await enableDevicePush("AQID_-8", { pushManager: pm, subscription: null });
    expect(order).toEqual(["subscribe", "fetch"]);
    expect(requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem(PUSH_OPTED_IN_KEY)).toBe("1");
  });

  it("detects VAPID key mismatch and re-subscribes with the new key instead of reusing the stale subscription", async () => {
    const oldSub = makeSub("https://fcm.googleapis.com/fcm/send/old", "AQID_-8");
    const newSub = makeSub("https://fcm.googleapis.com/fcm/send/new", "BAUG_-8");

    setWindowProp("Notification", { permission: "granted" });
    const pm = {
      getSubscription: vi.fn(async () => oldSub),
      subscribe: vi.fn(async () => newSub),
    } as unknown as PushManager;
    setWindowProp("pushManager", pm);

    // Even when server still lists oldSub.endpoint, key mismatch flags "unregistered"
    const status = await inspectDevicePushStatus(
      [
        {
          id: "sub-old",
          endpoint: oldSub.endpoint,
          userAgent: null,
          isApple: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastSuccessAt: null,
          lastErrorAt: null,
          lastError: null,
        },
      ],
      "BAUG_-8",
    );
    expect(status.state).toBe("unregistered");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "sub-new", endpoint: newSub.endpoint }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await enableDevicePush("BAUG_-8", status);
    expect(oldSub.unsubscribe).toHaveBeenCalledTimes(1);
    expect(pm.subscribe).toHaveBeenCalledTimes(1);
    expect(result.endpoint).toBe(newSub.endpoint);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("clears opt-in flag on disableDevicePush and surfaces server delete errors", async () => {
    const sub = makeSub("https://fcm.googleapis.com/fcm/send/del", "AQID_-8");
    localStorage.setItem(PUSH_OPTED_IN_KEY, "1");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 204 }));
    await disableDevicePush({ pushManager: null, subscription: sub });
    expect(sub.unsubscribe).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(PUSH_OPTED_IN_KEY)).toBeNull();

    // Non-404 server error must be surfaced, not swallowed
    const sub2 = makeSub("https://fcm.googleapis.com/fcm/send/fail", "AQID_-8");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "DB unavailable" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(disableDevicePush({ pushManager: null, subscription: sub2 })).rejects.toThrow(
      "DB unavailable",
    );
  });
});
