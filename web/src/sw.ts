import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import {
  handleNotificationClick,
  handlePushPayload,
  handlePushSubscriptionChange,
  type SwClientLike,
  type SwPushHost,
  type SwSubscriptionChangeHost,
  type SwSubscriptionLike,
} from "./push/sw-handler.ts";

// Minimal structural typing so sw.ts compiles under web/tsconfig.json (DOM lib)
// without pulling conflicting WebWorker globals into the entire React app.
type ExtendableEventLike = Event & { waitUntil(promise: Promise<unknown>): void };
type PushEventLike = ExtendableEventLike & { data?: { text(): string } | null };
type NotificationClickEventLike = ExtendableEventLike & {
  notification: Notification & { data?: { navigate?: string } };
};
type PushSubscriptionChangeEventLike = ExtendableEventLike & {
  oldSubscription?: SwSubscriptionLike | null;
  newSubscription?: SwSubscriptionLike | null;
};
type SwGlobal = {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: Location;
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll(opts: { type: "window"; includeUncontrolled?: boolean }): Promise<SwClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install", listener: () => void): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "push", listener: (event: PushEventLike) => void): void;
  addEventListener(
    type: "notificationclick",
    listener: (event: NotificationClickEventLike) => void,
  ): void;
  addEventListener(
    type: "pushsubscriptionchange",
    listener: (event: PushSubscriptionChangeEventLike) => void,
  ): void;
};

const sw = self as unknown as SwGlobal;

// Match VitePWA registerType: "autoUpdate" — new builds activate immediately.
sw.addEventListener("install", () => {
  void sw.skipWaiting();
});
sw.addEventListener("message", (event) => {
  if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") {
    void sw.skipWaiting();
  }
});
clientsClaim();

// Workbox injects the precache array by matching the literal `self.__WB_MANIFEST` token.
const manifest =
  (self as unknown as { __WB_MANIFEST?: Array<PrecacheEntry | string> }).__WB_MANIFEST ?? [];
cleanupOutdatedCaches();
precacheAndRoute(manifest);

// Only bind offline SPA navigation fallback when index.html was precached
// (production builds; dev mode runs with an empty manifest).
const hasIndexHtml = manifest.some((entry) =>
  typeof entry === "string" ? entry.endsWith("index.html") : entry.url.endsWith("index.html"),
);
if (hasIndexHtml) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL("index.html"), {
      denylist: [/^\/(api|uploads|rmapi|healthz|openapi\.json|ui\/bl)/],
    }),
  );
}

// Map tiles seen once stay available offline for a while; downloaded areas for good.
// Map tiles only: MapLibre fetches them cross-origin, without credentials, asking
// for image/*. TAK's own files (photos, packages) and our uploads carry the user's
// credentials and must never outlive the session in a cache.
registerRoute(
  ({ request, url, sameOrigin }) =>
    !sameOrigin &&
    request.mode === "cors" &&
    request.credentials !== "include" &&
    !url.pathname.startsWith("/Marti/") &&
    !!request.headers.get("accept")?.startsWith("image/"),
  new CacheFirst({
    cacheName: "map-tiles",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 20_000,
        maxAgeSeconds: 60 * 60 * 24 * 60,
        purgeOnQuotaError: true,
      }),
      new CacheableResponsePlugin({ statuses: [200] }),
      {
        // Downloaded areas (tak/map/offline-area.ts) keep their tiles apart, never expired.
        cachedResponseWillBeUsed: async ({ cachedResponse, request }) =>
          cachedResponse ??
          (await caches.match(request.url, {
            cacheName: "offline-areas",
            ignoreVary: true,
          })) ??
          null,
      },
    ],
  }),
);

const pushHost: SwPushHost = {
  origin: sw.location.origin,
  getSubscriptionEndpoint: async () => {
    const sub = await sw.registration.pushManager.getSubscription().catch(() => null);
    return sub?.endpoint;
  },
  listWindowClients: () => sw.clients.matchAll({ type: "window", includeUncontrolled: true }),
  showNotification: (title, options) => sw.registration.showNotification(title, options),
  openWindow: (url) => sw.clients.openWindow(url),
};

// Always show incoming pushes by default (including foreground) so iOS 16.4-18.3
// never hits WebKit's silent-push revocation limit and test pushes always appear
// while viewing Settings -> Notifications.
sw.addEventListener("push", (event) => {
  const rawText = event.data ? event.data.text() : null;
  event.waitUntil(handlePushPayload(pushHost, rawText, { suppressFocusedNonApple: false }));
});

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(handleNotificationClick(pushHost, event.notification.data?.navigate));
});

const subscriptionChangeHost: SwSubscriptionChangeHost = {
  subscribe: (applicationServerKey) =>
    sw.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }),
  fetchVapidPublicKey: async () => {
    const res = await fetch("/api/v1/push/config", { credentials: "same-origin" });
    if (!res.ok) return null;
    const data = (await res.json()) as { vapidPublicKey?: string };
    return data.vapidPublicKey ?? null;
  },
  saveSubscription: async (body) => {
    const res = await fetch("/api/v1/push/subscriptions", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to save rotated push subscription (${res.status})`);
  },
  deleteSubscription: async (endpoint) => {
    await fetch("/api/v1/push/subscriptions", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint }),
    });
  },
};

sw.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(handlePushSubscriptionChange(subscriptionChangeHost, event).catch(() => {}));
});
