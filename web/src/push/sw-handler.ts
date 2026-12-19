export type ParsedPushNotification = {
  title: string;
  body?: string;
  navigate: string;
  tag?: string;
  icon: string;
  silent?: boolean;
};

export type SwClientLike = {
  url: string;
  focused?: boolean;
  visibilityState?: string;
  focus(): Promise<unknown>;
  navigate?(url: string): Promise<unknown>;
};

export type SwSubscriptionLike = {
  endpoint: string;
  options?: { applicationServerKey?: BufferSource | null };
  toJSON(): { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
};

export type SwPushHost = {
  origin: string;
  getSubscriptionEndpoint(): Promise<string | undefined>;
  listWindowClients(): Promise<SwClientLike[]>;
  showNotification(
    title: string,
    options: NotificationOptions & { data?: { navigate?: string } },
  ): Promise<void>;
  openWindow(url: string): Promise<unknown>;
};

export type SwSubscriptionChangeHost = {
  subscribe(applicationServerKey: BufferSource): Promise<SwSubscriptionLike>;
  fetchVapidPublicKey(): Promise<string | null>;
  saveSubscription(body: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }): Promise<void>;
  deleteSubscription(endpoint: string): Promise<void>;
};

const DEFAULT_ICON = "/icons/icon-192.png";

export const isApplePushEndpoint = (endpoint: string | undefined): boolean => {
  if (!endpoint || !URL.canParse(endpoint)) return false;
  const host = new URL(endpoint).hostname.toLowerCase().replace(/\.$/, "");
  return host === "push.apple.com" || host.endsWith(".push.apple.com");
};

/**
 * Resolve a notification URL (`navigate` or `icon`) against the SW origin,
 * rejecting protocol-relative URLs (`//evil.example`) and foreign origins.
 */
export const safeSameOriginUrl = (
  candidate: unknown,
  origin: string,
  fallbackPath: string,
): string => {
  const fallback = new URL(fallbackPath, origin).href;
  if (typeof candidate !== "string") return fallback;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith("//")) return fallback;
  try {
    const base = new URL(origin);
    const resolved = new URL(trimmed, base);
    if (["http:", "https:"].includes(resolved.protocol) && resolved.origin === base.origin) {
      return resolved.href;
    }
  } catch {
    // Fall back to default same-origin path.
  }
  return fallback;
};

/**
 * Resolve a notification target URL against the SW origin, rejecting any
 * foreign origin so a push payload can never redirect outside BattleLog.
 */
export const safeNavigateUrl = (navigate: unknown, origin: string): string =>
  safeSameOriginUrl(navigate, origin, "/");

/**
 * Parse Declarative Web Push JSON (`{ web_push: 8030, notification: {...} }`),
 * plain notification JSON, or raw text fallback. Never throws.
 */
export const parsePushPayload = (
  rawText: string | null,
  origin: string,
): ParsedPushNotification => {
  const fallback: ParsedPushNotification = {
    title: "BattleLog",
    body: "You have a new notification.",
    navigate: safeNavigateUrl("/", origin),
    icon: DEFAULT_ICON,
  };
  if (!rawText || !rawText.trim()) return fallback;

  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const source =
      parsed && typeof parsed.notification === "object" && parsed.notification !== null
        ? (parsed.notification as Record<string, unknown>)
        : parsed;

    const title =
      typeof source.title === "string" && source.title.trim() ? source.title.trim() : "BattleLog";
    const body =
      typeof source.body === "string" && source.body.trim() ? source.body.trim() : undefined;
    const tag = typeof source.tag === "string" && source.tag.trim() ? source.tag.trim() : undefined;
    const icon =
      typeof source.icon === "string" && source.icon.trim()
        ? safeSameOriginUrl(source.icon, origin, DEFAULT_ICON)
        : DEFAULT_ICON;
    const silent = typeof source.silent === "boolean" ? source.silent : undefined;
    const navigate = safeNavigateUrl(source.navigate, origin);

    return {
      title,
      ...(body ? { body } : {}),
      navigate,
      ...(tag ? { tag } : {}),
      icon,
      ...(silent !== undefined ? { silent } : {}),
    };
  } catch {
    return {
      title: "BattleLog",
      body: rawText.trim().slice(0, 240),
      navigate: safeNavigateUrl("/", origin),
      icon: DEFAULT_ICON,
    };
  }
};

/**
 * Decide whether to skip `showNotification` when a window is already focused.
 *
 * Apple / WebKit enforces a strict silent-push quota (reported at 3) and revokes
 * the push subscription if a push event completes without calling `showNotification`,
 * even when the PWA is open in the foreground. Always show on Apple endpoints.
 */
export const shouldSuppressForegroundPush = (params: {
  hasFocusedClient: boolean;
  endpoint: string | undefined;
  suppressFocusedNonApple?: boolean;
}): boolean => {
  if (!params.suppressFocusedNonApple || !params.hasFocusedClient) return false;
  if (isApplePushEndpoint(params.endpoint)) return false;
  return true;
};

/**
 * Handle an incoming Web Push event on browsers that do not render Declarative
 * Web Push natively (Android Chrome, Firefox, and iOS 16.4–18.3).
 */
export const handlePushPayload = async (
  host: SwPushHost,
  rawText: string | null,
  opts?: { suppressFocusedNonApple?: boolean },
): Promise<{ shown: boolean; notification: ParsedPushNotification }> => {
  const notification = parsePushPayload(rawText, host.origin);

  if (opts?.suppressFocusedNonApple) {
    const [clients, endpoint] = await Promise.all([
      host.listWindowClients(),
      host.getSubscriptionEndpoint(),
    ]);
    const hasFocusedClient = clients.some(
      (c) => c.focused === true || c.visibilityState === "visible",
    );
    if (
      shouldSuppressForegroundPush({
        hasFocusedClient,
        endpoint,
        suppressFocusedNonApple: true,
      })
    ) {
      return { shown: false, notification };
    }
  }

  await host.showNotification(notification.title, {
    body: notification.body,
    tag: notification.tag,
    icon: notification.icon,
    silent: notification.silent,
    data: { navigate: notification.navigate },
  });
  return { shown: true, notification };
};

/**
 * Handle a tap on a displayed notification: focus an existing BattleLog tab
 * (navigating it to the target route if needed) or open a new window.
 */
export const handleNotificationClick = async (
  host: SwPushHost,
  rawNavigate: unknown,
): Promise<void> => {
  const targetUrl = safeNavigateUrl(rawNavigate, host.origin);
  const clients = await host.listWindowClients();
  const sameOrigin = clients.filter((c) => {
    try {
      return new URL(c.url).origin === new URL(host.origin).origin;
    } catch {
      return false;
    }
  });

  const exact = sameOrigin.find((c) => c.url === targetUrl);
  if (exact) {
    await exact.focus();
    return;
  }

  const existing = sameOrigin[0];
  if (existing) {
    if (existing.navigate && existing.url !== targetUrl) {
      await existing.navigate(targetUrl).catch(() => {});
    }
    await existing.focus();
    return;
  }

  await host.openWindow(targetUrl);
};

const base64UrlToBytes = (base64url: string): Uint8Array<ArrayBuffer> => {
  const padded = base64url + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/**
 * Handle browser-initiated push subscription rotation (`pushsubscriptionchange`
 * on Firefox and Safari) so delivery continues without manual re-enabling.
 */
export const handlePushSubscriptionChange = async (
  host: SwSubscriptionChangeHost,
  event: {
    oldSubscription?: SwSubscriptionLike | null;
    newSubscription?: SwSubscriptionLike | null;
  },
): Promise<{ renewed: boolean; endpoint?: string }> => {
  let active = event.newSubscription ?? null;
  if (!active) {
    let appKey: BufferSource | null = event.oldSubscription?.options?.applicationServerKey ?? null;
    if (!appKey) {
      const vapidPublicKey = await host.fetchVapidPublicKey().catch(() => null);
      if (vapidPublicKey) appKey = base64UrlToBytes(vapidPublicKey);
    }
    if (!appKey) return { renewed: false };
    active = await host.subscribe(appKey);
  }

  const json = active.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!p256dh || !auth) return { renewed: false };

  await host.saveSubscription({
    endpoint: active.endpoint,
    keys: { p256dh, auth },
  });

  if (event.oldSubscription?.endpoint && event.oldSubscription.endpoint !== active.endpoint) {
    await host.deleteSubscription(event.oldSubscription.endpoint).catch(() => {});
  }

  return { renewed: true, endpoint: active.endpoint };
};
