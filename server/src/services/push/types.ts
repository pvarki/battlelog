import ipaddr from "ipaddr.js";

export type PushUrgency = "very-low" | "low" | "normal" | "high";

/**
 * Domain-level push notification message.
 *
 * This is the clean seam between future content/trigger producers (events,
 * rules, mentions, OPSEC formatters) and the Web Push delivery transport.
 */
export type PushMessage = {
  title: string;
  body?: string;
  /** Same-origin path or full HTTPS URL opened when the notification is tapped. */
  navigate: string;
  tag?: string;
  lang?: string;
  dir?: "auto" | "ltr" | "rtl";
  silent?: boolean;
  icon?: string;
  appBadge?: number;
  urgency?: PushUrgency;
  /** Push service queue lifetime in seconds (RFC 8030). */
  ttl?: number;
  /** Optional RFC 8030 Topic (<= 32 base64url chars) to replace undelivered messages. */
  topic?: string;
};

/**
 * Standard Declarative Web Push JSON payload (WebKit / iOS 18.4+ / Safari 18.5+).
 * Older browsers and Android deliver the exact same JSON to the Service Worker's
 * `push` handler, which reads `notification.*` directly.
 */
export type DeclarativePushPayload = {
  web_push: 8030;
  notification: {
    title: string;
    navigate: string;
    body?: string;
    tag?: string;
    lang?: string;
    dir?: "auto" | "ltr" | "rtl";
    silent?: boolean;
    icon?: string;
    app_badge?: string;
  };
};

/** Extension seam for PR 4+ content and OPSEC payload policies. */
export type PushFormatter<T> = (input: T) => PushMessage | null;

export type PushSubscriptionTarget = {
  id: string;
  callsign: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushHttpRequest = {
  url: string;
  headers: Record<string, string>;
  body: Buffer;
  timeoutMs: number;
};

export type PushHttpResponse = {
  status: number;
  bodyText: string;
};

/**
 * Injectable HTTP transport for Web Push delivery.
 * Production uses SSRF-filtered HTTPS (`request-filtering-agent`); CI tests
 * can route to a local mock push relay without disabling production guards.
 */
export type PushTransport = (req: PushHttpRequest) => Promise<PushHttpResponse>;

export type PushDeliveryOutcome =
  | { subscriptionId: string; endpoint: string; ok: true; status: number }
  | {
      subscriptionId: string;
      endpoint: string;
      ok: false;
      gone: true;
      status: number;
      reason: string;
    }
  | {
      subscriptionId: string;
      endpoint: string;
      ok: false;
      gone: false;
      status: number | null;
      reason: string;
    };

export const isApplePushEndpoint = (endpoint: string): boolean => {
  if (!URL.canParse(endpoint)) return false;
  const host = new URL(endpoint).hostname.toLowerCase().replace(/\.$/, "");
  return host === "push.apple.com" || host.endsWith(".push.apple.com");
};

const GLOBAL_UNICAST_IPV6 = ipaddr.parseCIDR("2000::/3") as [ipaddr.IPv6, number];

/**
 * Validate a browser-supplied Web Push endpoint URL before storing or posting.
 * Push endpoints are user-controlled URLs; rejecting private/local addresses
 * prevents SSRF against cluster/Linkerd internals.
 */
export const validatePushEndpoint = (
  value: string,
  opts?: { allowLocalhost?: boolean },
): string | null => {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.username || url.password) return null;
  const host = url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();

  if (opts?.allowLocalhost) {
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      url.hash = "";
      return url.href.length <= 2048 ? url.href : null;
    }
  }

  if (url.protocol !== "https:") return null;
  if (ipaddr.isValid(host)) {
    const ip = ipaddr.process(host);
    if (ip.range() !== "unicast") return null;
    if (ip.kind() === "ipv6" && !(ip as ipaddr.IPv6).match(GLOBAL_UNICAST_IPV6)) return null;
  } else if (
    !host.includes(".") ||
    /(?:^|\.)(?:localhost|local|internal|intranet|lan|home\.arpa|svc|test|invalid)$/.test(host)
  ) {
    return null;
  }
  url.hash = "";
  return url.href.length <= 2048 ? url.href : null;
};
