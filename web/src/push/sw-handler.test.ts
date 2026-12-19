import { describe, expect, it, vi } from "vitest";
import { summarizeUserAgent, urlBase64ToUint8Array } from "./client.ts";
import {
  handleNotificationClick,
  handlePushPayload,
  handlePushSubscriptionChange,
  isApplePushEndpoint,
  parsePushPayload,
  safeNavigateUrl,
  shouldSuppressForegroundPush,
  type SwClientLike,
  type SwPushHost,
  type SwSubscriptionChangeHost,
  type SwSubscriptionLike,
} from "./sw-handler.ts";

const makeHost = (overrides: Partial<SwPushHost> = {}): SwPushHost => ({
  origin: "https://battlelog.example.com",
  getSubscriptionEndpoint: vi.fn(async () => "https://fcm.googleapis.com/fcm/send/abc"),
  listWindowClients: vi.fn(async () => []),
  showNotification: vi.fn(async () => {}),
  openWindow: vi.fn(async () => {}),
  ...overrides,
});

describe("service worker push handler", () => {
  it("parses Declarative Web Push JSON payloads and preserves same-origin navigate URL", () => {
    const parsed = parsePushPayload(
      JSON.stringify({
        web_push: 8030,
        notification: {
          title: "BattleLog test notification",
          body: "Push delivery is active.",
          navigate: "https://battlelog.example.com/settings/notifications",
          tag: "battlelog-test",
        },
      }),
      "https://battlelog.example.com",
    );

    expect(parsed).toEqual({
      title: "BattleLog test notification",
      body: "Push delivery is active.",
      navigate: "https://battlelog.example.com/settings/notifications",
      tag: "battlelog-test",
      icon: "/icons/icon-192.png",
    });
  });

  it("handles malformed or empty payloads gracefully without throwing", () => {
    expect(parsePushPayload(null, "https://battlelog.example.com")).toMatchObject({
      title: "BattleLog",
      navigate: "https://battlelog.example.com/",
    });
    expect(parsePushPayload("Plain alert text", "https://battlelog.example.com")).toMatchObject({
      title: "BattleLog",
      body: "Plain alert text",
      navigate: "https://battlelog.example.com/",
    });
  });

  it("rejects foreign-origin and protocol-relative navigate and icon URLs", () => {
    expect(safeNavigateUrl("https://evil.example/phish", "https://battlelog.example.com")).toBe(
      "https://battlelog.example.com/",
    );
    expect(safeNavigateUrl("//evil.example/phish", "https://battlelog.example.com")).toBe(
      "https://battlelog.example.com/",
    );
    expect(safeNavigateUrl("/events?tags=urgent", "https://battlelog.example.com")).toBe(
      "https://battlelog.example.com/events?tags=urgent",
    );

    const parsed = parsePushPayload(
      JSON.stringify({
        web_push: 8030,
        notification: {
          title: "Alert",
          navigate: "//evil.example/phish",
          icon: "https://evil.example/tracker.png",
        },
      }),
      "https://battlelog.example.com",
    );
    expect(parsed.navigate).toBe("https://battlelog.example.com/");
    expect(parsed.icon).toBe("https://battlelog.example.com/icons/icon-192.png");
  });

  it("never suppresses foreground notifications on Apple push endpoints", async () => {
    expect(isApplePushEndpoint("https://web.push.apple.com/Qtoken")).toBe(true);
    expect(
      shouldSuppressForegroundPush({
        hasFocusedClient: true,
        endpoint: "https://web.push.apple.com/Qtoken",
        suppressFocusedNonApple: true,
      }),
    ).toBe(false);
    expect(
      shouldSuppressForegroundPush({
        hasFocusedClient: true,
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        suppressFocusedNonApple: true,
      }),
    ).toBe(true);

    const focusedClient: SwClientLike = {
      url: "https://battlelog.example.com/",
      focused: true,
      focus: vi.fn(async () => {}),
    };

    const appleHost = makeHost({
      getSubscriptionEndpoint: vi.fn(async () => "https://web.push.apple.com/Qtoken"),
      listWindowClients: vi.fn(async () => [focusedClient]),
    });
    const appleResult = await handlePushPayload(
      appleHost,
      JSON.stringify({ web_push: 8030, notification: { title: "Alert", navigate: "/" } }),
      { suppressFocusedNonApple: true },
    );
    expect(appleResult.shown).toBe(true);
    expect(appleHost.showNotification).toHaveBeenCalledTimes(1);

    const androidHost = makeHost({
      getSubscriptionEndpoint: vi.fn(async () => "https://fcm.googleapis.com/fcm/send/abc"),
      listWindowClients: vi.fn(async () => [focusedClient]),
    });
    const androidResult = await handlePushPayload(
      androidHost,
      JSON.stringify({ web_push: 8030, notification: { title: "Alert", navigate: "/" } }),
      { suppressFocusedNonApple: true },
    );
    expect(androidResult.shown).toBe(false);
    expect(androidHost.showNotification).not.toHaveBeenCalled();
  });

  it("focuses existing window on notificationclick or opens a new one when closed", async () => {
    const exactClient: SwClientLike = {
      url: "https://battlelog.example.com/events",
      focus: vi.fn(async () => {}),
      navigate: vi.fn(async () => {}),
    };
    const hostWithExact = makeHost({ listWindowClients: vi.fn(async () => [exactClient]) });
    await handleNotificationClick(hostWithExact, "/events");
    expect(exactClient.focus).toHaveBeenCalledTimes(1);
    expect(exactClient.navigate).not.toHaveBeenCalled();
    expect(hostWithExact.openWindow).not.toHaveBeenCalled();

    const otherTab: SwClientLike = {
      url: "https://battlelog.example.com/",
      focus: vi.fn(async () => {}),
      navigate: vi.fn(async () => {}),
    };
    const hostWithOther = makeHost({ listWindowClients: vi.fn(async () => [otherTab]) });
    await handleNotificationClick(hostWithOther, "/settings/notifications");
    expect(otherTab.navigate).toHaveBeenCalledWith(
      "https://battlelog.example.com/settings/notifications",
    );
    expect(otherTab.focus).toHaveBeenCalledTimes(1);

    const emptyHost = makeHost();
    await handleNotificationClick(emptyHost, "/settings/notifications");
    expect(emptyHost.openWindow).toHaveBeenCalledWith(
      "https://battlelog.example.com/settings/notifications",
    );
  });

  it("renews and cleans up rotated endpoints on pushsubscriptionchange", async () => {
    const makeSub = (endpoint: string, key?: Uint8Array<ArrayBuffer>): SwSubscriptionLike => ({
      endpoint,
      options: key ? { applicationServerKey: key } : undefined,
      toJSON: () => ({ endpoint, keys: { p256dh: "p256-key", auth: "auth-key" } }),
    });

    const host: SwSubscriptionChangeHost = {
      subscribe: vi.fn(async () => makeSub("https://web.push.apple.com/new-token")),
      fetchVapidPublicKey: vi.fn(async () => "AQID"),
      saveSubscription: vi.fn(async () => {}),
      deleteSubscription: vi.fn(async () => {}),
    };

    // Case 1: browser supplies newSubscription directly
    const direct = await handlePushSubscriptionChange(host, {
      oldSubscription: makeSub("https://web.push.apple.com/old-token"),
      newSubscription: makeSub("https://web.push.apple.com/direct-new"),
    });
    expect(direct).toEqual({ renewed: true, endpoint: "https://web.push.apple.com/direct-new" });
    expect(host.subscribe).not.toHaveBeenCalled();
    expect(host.saveSubscription).toHaveBeenCalledWith({
      endpoint: "https://web.push.apple.com/direct-new",
      keys: { p256dh: "p256-key", auth: "auth-key" },
    });
    expect(host.deleteSubscription).toHaveBeenCalledWith("https://web.push.apple.com/old-token");

    // Case 2: browser omits newSubscription and oldSubscription key -> falls back to server VAPID key
    const fallback = await handlePushSubscriptionChange(host, {
      oldSubscription: makeSub("https://web.push.apple.com/old-2"),
      newSubscription: null,
    });
    expect(fallback).toEqual({ renewed: true, endpoint: "https://web.push.apple.com/new-token" });
    expect(host.fetchVapidPublicKey).toHaveBeenCalledTimes(1);
    expect(host.subscribe).toHaveBeenCalledTimes(1);
    expect(host.deleteSubscription).toHaveBeenCalledWith("https://web.push.apple.com/old-2");

    // Case 3: saving the new subscription fails -> must NOT delete old endpoint
    const deleteSpy = vi.fn(async () => {});
    const failingHost: SwSubscriptionChangeHost = {
      subscribe: vi.fn(async () => makeSub("https://web.push.apple.com/new-3")),
      fetchVapidPublicKey: vi.fn(async () => "AQID"),
      saveSubscription: vi.fn(async () => {
        throw new Error("503");
      }),
      deleteSubscription: deleteSpy,
    };
    await expect(
      handlePushSubscriptionChange(failingHost, {
        oldSubscription: makeSub("https://web.push.apple.com/old-3"),
        newSubscription: makeSub("https://web.push.apple.com/new-3"),
      }),
    ).rejects.toThrow("503");
    expect(deleteSpy).not.toHaveBeenCalled();
  });
});

describe("push client helpers", () => {
  it("converts base64url VAPID public keys to Uint8Array", () => {
    const bytes = urlBase64ToUint8Array("AQID_-8");
    expect([...bytes]).toEqual([1, 2, 3, 255, 239]);
  });

  it("summarizes common mobile and desktop user agents", () => {
    expect(
      summarizeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Safari");
    expect(
      summarizeUserAgent(
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("Android · Chrome");
    expect(summarizeUserAgent(null)).toBe("Unknown device");
  });
});
