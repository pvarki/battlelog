import { pushApi, type PushSubscriptionResponse, type TestPushResponse } from "../api.ts";

type WindowWithPushManager = Window & { pushManager?: PushManager };
type NavigatorStandalone = Navigator & { standalone?: boolean };

export type DevicePushState =
  "unsupported" | "needs-install" | "denied" | "prompt" | "lost" | "unregistered" | "enabled";

export type DevicePushStatus = {
  state: DevicePushState;
  endpoint: string | null;
  declarative: boolean;
  isIos: boolean;
  isStandalone: boolean;
  /** Pre-resolved PushManager so click handlers subscribe without losing Safari user activation. */
  pushManager: PushManager | null;
};

export const isIosDevice = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
};

export const isStandalonePwa = (): boolean => {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as NavigatorStandalone).standalone === true
  );
};

export const isDeclarativePushSupported = (): boolean =>
  typeof window !== "undefined" && !!(window as WindowWithPushManager).pushManager;

export const urlBase64ToUint8Array = (base64url: string): Uint8Array<ArrayBuffer> => {
  const padded = base64url + "=".repeat((4 - (base64url.length % 4)) % 4);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/**
 * Prefer `window.pushManager` (Safari / iOS 18.4+ Declarative Web Push, which
 * survives Service Worker purging) and fall back to the Service Worker's
 * `registration.pushManager` on Android, desktop Chrome/Firefox, and older iOS.
 */
const resolvePushManager = async (): Promise<PushManager | null> => {
  const winPm = (window as WindowWithPushManager).pushManager;
  if (winPm) return winPm;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager;
};

const extractKeys = (sub: PushSubscription): { p256dh: string; auth: string } => {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!p256dh || !auth) {
    throw new Error("Browser returned a push subscription without encryption keys.");
  }
  return { p256dh, auth };
};

export const inspectDevicePushStatus = async (
  serverSubscriptions: PushSubscriptionResponse[],
): Promise<DevicePushStatus> => {
  const isIos = isIosDevice();
  const isStandalone = isStandalonePwa();
  const declarative = isDeclarativePushSupported();

  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      state: isIos && !isStandalone ? "needs-install" : "unsupported",
      endpoint: null,
      declarative,
      isIos,
      isStandalone,
      pushManager: null,
    };
  }

  if (isIos && !isStandalone && !declarative && !("PushManager" in window)) {
    return {
      state: "needs-install",
      endpoint: null,
      declarative,
      isIos,
      isStandalone,
      pushManager: null,
    };
  }

  const pm = await resolvePushManager();
  if (!pm) {
    return {
      state: isIos && !isStandalone ? "needs-install" : "unsupported",
      endpoint: null,
      declarative,
      isIos,
      isStandalone,
      pushManager: null,
    };
  }

  const permission = Notification.permission;
  if (permission === "denied") {
    return { state: "denied", endpoint: null, declarative, isIos, isStandalone, pushManager: pm };
  }

  const sub = await pm.getSubscription().catch(() => null);
  if (!sub) {
    return {
      // Permission granted with a missing subscription is the classic iOS
      // silent-push revocation / WebKit bug 273063 symptom.
      state: permission === "granted" ? "lost" : "prompt",
      endpoint: null,
      declarative,
      isIos,
      isStandalone,
      pushManager: pm,
    };
  }

  const registered = serverSubscriptions.some((row) => row.endpoint === sub.endpoint);
  return {
    state: registered ? "enabled" : "unregistered",
    endpoint: sub.endpoint,
    declarative,
    isIos,
    isStandalone,
    pushManager: pm,
  };
};

const saveSubscriptionToServer = async (sub: PushSubscription): Promise<void> => {
  const keys = extractKeys(sub);
  const res = await pushApi.subscriptions.$post({
    json: {
      endpoint: sub.endpoint,
      keys,
      userAgent: navigator.userAgent,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Could not save push subscription (${res.status}).`);
  }
};

/**
 * Subscribe this device to Web Push and persist the subscription on the server.
 *
 * `vapidPublicKey` MUST be prefetched before the click event (e.g. in the route
 * loader): on iOS Safari, awaiting `fetch()` before `pushManager.subscribe()`
 * drops transient user activation and fails with `NotAllowedError`.
 */
export const enableDevicePush = async (
  vapidPublicKey: string,
  cachedPushManager?: PushManager | null,
): Promise<PushSubscription> => {
  if (!("Notification" in window)) {
    throw new Error("This browser does not support Web Push notifications.");
  }

  if (Notification.permission !== "granted") {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      throw new Error("Notification permission was not granted.");
    }
  }

  const pm = cachedPushManager ?? (await resolvePushManager());
  if (!pm) {
    throw new Error(
      "Push manager is unavailable. On iPhone/iPad, install BattleLog to the Home Screen first.",
    );
  }

  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);

  let sub = await pm.getSubscription();
  if (!sub) {
    try {
      sub = await pm.subscribe({ userVisibleOnly: true, applicationServerKey });
    } catch (err) {
      // If a stale local subscription exists under a rotated VAPID key, clear and retry once.
      if (err instanceof DOMException && err.name === "InvalidStateError") {
        const stale = await pm.getSubscription();
        await stale?.unsubscribe();
        sub = await pm.subscribe({ userVisibleOnly: true, applicationServerKey });
      } else {
        throw err;
      }
    }
  }

  // Only hit the network AFTER subscribe() has succeeded within the user gesture.
  await saveSubscriptionToServer(sub);
  return sub;
};

export const disableDevicePush = async (): Promise<void> => {
  const pm = await resolvePushManager();
  const sub = pm ? await pm.getSubscription().catch(() => null) : null;
  if (!sub) return;

  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => {});
  await pushApi.subscriptions.$delete({ json: { endpoint } }).catch(() => {});
};

export const sendTestNotification = async (endpoint?: string): Promise<TestPushResponse> => {
  const res = await pushApi.test.$post({
    json: endpoint ? { endpoint } : {},
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Test notification failed (${res.status}).`);
  }
  return res.json();
};

export const summarizeUserAgent = (ua: string | null): string => {
  if (!ua) return "Unknown device";
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "Device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\/|CriOS\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  return `${os} · ${browser}`;
};
