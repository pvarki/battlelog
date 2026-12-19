import { pushApi, type PushSubscriptionResponse, type TestPushResponse } from "../api.ts";

type WindowWithPushManager = Window & { pushManager?: PushManager };
type NavigatorStandalone = Navigator & { standalone?: boolean };

export const PUSH_OPTED_IN_KEY = "battlelog.push.optedIn";
const SW_READY_TIMEOUT_MS = 3000;

export type DevicePushState =
  "unsupported" | "needs-install" | "denied" | "prompt" | "lost" | "unregistered" | "enabled";

export type DevicePushStatus = {
  state: DevicePushState;
  endpoint: string | null;
  declarative: boolean;
  isIos: boolean;
  isStandalone: boolean;
  /** True when the browser has no active SW (e.g. dev mode without VITE_PWA_DEV=1 or private mode). */
  serviceWorkerMissing: boolean;
  /** Pre-resolved PushManager so click handlers subscribe without losing Safari user activation. */
  pushManager: PushManager | null;
  /** Pre-resolved existing local subscription, if any. */
  subscription: PushSubscription | null;
};

const readOptedIn = (): boolean => {
  try {
    return localStorage.getItem(PUSH_OPTED_IN_KEY) === "1";
  } catch {
    return false;
  }
};

const writeOptedIn = (value: boolean): void => {
  try {
    if (value) localStorage.setItem(PUSH_OPTED_IN_KEY, "1");
    else localStorage.removeItem(PUSH_OPTED_IN_KEY);
  } catch {
    // Storage denied (private mode); fall back gracefully.
  }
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

const toBytes = (buf: BufferSource | null | undefined): Uint8Array | null => {
  if (!buf) return null;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
};

/**
 * Compare a local PushSubscription's `applicationServerKey` against the server's
 * current VAPID public key. Returns `true` if they match (or if the browser does
 * not expose `options.applicationServerKey`), `false` on a confirmed key mismatch.
 */
export const hasMatchingApplicationServerKey = (
  sub: PushSubscription,
  vapidPublicKey?: string,
): boolean => {
  if (!vapidPublicKey) return true;
  const current = toBytes(sub.options?.applicationServerKey);
  if (!current || current.length === 0) return true;
  const expected = urlBase64ToUint8Array(vapidPublicKey);
  if (current.length !== expected.length) return false;
  for (let i = 0; i < current.length; i++) {
    if (current[i] !== expected[i]) return false;
  }
  return true;
};

/**
 * Prefer `window.pushManager` (Safari / iOS 18.4+ Declarative Web Push, which
 * survives Service Worker purging) and fall back to the Service Worker's
 * `registration.pushManager`. Checks `getRegistration()` first so it never hangs
 * indefinitely on `navigator.serviceWorker.ready` when no SW is registered
 * (such as default `pnpm dev` without `VITE_PWA_DEV=1` or Firefox Private mode).
 */
const resolvePushManager = async (): Promise<{
  pm: PushManager | null;
  serviceWorkerMissing: boolean;
}> => {
  const winPm = (window as WindowWithPushManager).pushManager;
  if (winPm) return { pm: winPm, serviceWorkerMissing: false };
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { pm: null, serviceWorkerMissing: false };
  }

  const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (!reg) return { pm: null, serviceWorkerMissing: true };
  if (reg.active) return { pm: reg.pushManager, serviceWorkerMissing: false };

  const ready = await Promise.race([
    navigator.serviceWorker.ready.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), SW_READY_TIMEOUT_MS)),
  ]);
  return ready
    ? { pm: ready.pushManager, serviceWorkerMissing: false }
    : { pm: null, serviceWorkerMissing: true };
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
  vapidPublicKey?: string,
): Promise<DevicePushStatus> => {
  const isIos = isIosDevice();
  const isStandalone = isStandalonePwa();
  const declarative = isDeclarativePushSupported();

  const unavailable = (
    state: "needs-install" | "unsupported",
    serviceWorkerMissing = false,
  ): DevicePushStatus => ({
    state,
    endpoint: null,
    declarative,
    isIos,
    isStandalone,
    serviceWorkerMissing,
    pushManager: null,
    subscription: null,
  });

  if (typeof window === "undefined" || !("Notification" in window)) {
    return unavailable(isIos && !isStandalone ? "needs-install" : "unsupported");
  }

  if (isIos && !isStandalone && !declarative && !("PushManager" in window)) {
    return unavailable("needs-install");
  }

  const { pm, serviceWorkerMissing } = await resolvePushManager();
  if (!pm) {
    return unavailable(
      isIos && !isStandalone ? "needs-install" : "unsupported",
      serviceWorkerMissing,
    );
  }

  const permission = Notification.permission;
  if (permission === "denied") {
    return {
      state: "denied",
      endpoint: null,
      declarative,
      isIos,
      isStandalone,
      serviceWorkerMissing: false,
      pushManager: pm,
      subscription: null,
    };
  }

  const sub = await pm.getSubscription().catch(() => null);
  if (!sub) {
    // Only flag "lost" when the user explicitly opted into push on this device;
    // intentional opt-out keeps Notification.permission === "granted" and clears
    // PUSH_OPTED_IN_KEY so it shows as "Off" instead of a warning.
    return {
      state: permission === "granted" && readOptedIn() ? "lost" : "prompt",
      endpoint: null,
      declarative,
      isIos,
      isStandalone,
      serviceWorkerMissing: false,
      pushManager: pm,
      subscription: null,
    };
  }

  const keyMatches = hasMatchingApplicationServerKey(sub, vapidPublicKey);
  const registered = keyMatches && serverSubscriptions.some((row) => row.endpoint === sub.endpoint);
  if (registered) writeOptedIn(true);

  return {
    state: registered ? "enabled" : "unregistered",
    endpoint: sub.endpoint,
    declarative,
    isIos,
    isStandalone,
    serviceWorkerMissing: false,
    pushManager: pm,
    subscription: sub,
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
 * `vapidPublicKey` and `cachedStatus` MUST be prefetched before the click event:
 * on iOS Safari, awaiting network `fetch()` (or even an extra permission prompt
 * pause) before `pushManager.subscribe()` can drop transient user activation
 * (`NotAllowedError`). Calling `pm.subscribe()` directly prompts permission
 * atomically within the single click gesture.
 */
export const enableDevicePush = async (
  vapidPublicKey: string,
  cachedStatus?: Pick<DevicePushStatus, "pushManager" | "subscription"> | null,
): Promise<PushSubscription> => {
  if (!("Notification" in window)) {
    throw new Error("This browser does not support Web Push notifications.");
  }

  const pm = cachedStatus?.pushManager ?? (await resolvePushManager()).pm;
  if (!pm) {
    throw new Error(
      "Push manager is unavailable. On iPhone/iPad, install BattleLog to the Home Screen first.",
    );
  }

  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = cachedStatus?.subscription ?? null;

  // If a local subscription exists under an older rotated VAPID key, drop it so
  // we mint a fresh subscription bound to the current key.
  if (sub && !hasMatchingApplicationServerKey(sub, vapidPublicKey)) {
    const oldEndpoint = sub.endpoint;
    await sub.unsubscribe();
    await pushApi.subscriptions.$delete({ json: { endpoint: oldEndpoint } }).catch(() => {});
    sub = null;
  }

  if (!sub) {
    try {
      sub = await pm.subscribe({ userVisibleOnly: true, applicationServerKey });
    } catch (err) {
      // Fallback when browser doesn't expose options.applicationServerKey and rejects
      // due to a rotated key already stored locally.
      if (err instanceof DOMException && err.name === "InvalidStateError") {
        const stale = await pm.getSubscription().catch(() => null);
        await stale?.unsubscribe();
        sub = await pm.subscribe({ userVisibleOnly: true, applicationServerKey });
      } else if (
        err instanceof DOMException &&
        err.name === "NotAllowedError" &&
        Notification.permission !== "granted"
      ) {
        throw new Error("Notification permission was not granted.", { cause: err });
      } else {
        throw err;
      }
    }
  }

  // Only hit the network AFTER subscribe() has succeeded within the user gesture.
  await saveSubscriptionToServer(sub);
  writeOptedIn(true);
  return sub;
};

export const disableDevicePush = async (
  cachedStatus?: Pick<DevicePushStatus, "pushManager" | "subscription"> | null,
): Promise<void> => {
  const pm = cachedStatus?.pushManager ?? (await resolvePushManager()).pm;
  const sub =
    cachedStatus?.subscription ?? (pm ? await pm.getSubscription().catch(() => null) : null);
  writeOptedIn(false);
  if (!sub) return;

  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  const res = await pushApi.subscriptions.$delete({ json: { endpoint } });
  if (!res.ok && res.status !== 404) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Could not remove push subscription (${res.status}).`);
  }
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
