import "varlock/auto-load";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { ENV } from "varlock/env";
import { z } from "zod";
import { productHealth } from "../../db/health.ts";
import { parseDistinguishedName } from "../../lib/client-cert.ts";
import {
  getManifestProductUri,
  getManifestRmCertCn,
  getOpenDefenceManifest,
} from "../../lib/kraftwerk.ts";
import { logger } from "../../lib/logger.ts";

/**
 * RM (Rasenmaeher) product-integration API — endpoints the deployment app
 * calls INTO Battlelog: product card/instructions for its UI and user-cert
 * lifecycle webhooks. Mounted under /rmapi when RM_API_ENABLED=true.
 * Contract mirrors the previous implementation (typescript-liveloki-app).
 */

export type RmCallerConfig = {
  enforce: boolean;
  header: string;
  expectedCn: string;
};

const defaultRmCallerConfig = (): RmCallerConfig => ({
  enforce: ENV.RM_MTLS_ENFORCE,
  header: ENV.RM_MTLS_HEADER,
  expectedCn: ENV.RM_EXPECTED_CERT_CN || getManifestRmCertCn() || "rasenmaeher",
});

/** Only the RM instance (by mTLS cert CN) may call the gated rmapi endpoints. */
export const requireRmCaller = (cfg?: RmCallerConfig) =>
  createMiddleware(async (c, next) => {
    if (ENV.OPENDEFENCE_MODE) {
      if (c.req.header("l5d-client-id") !== getOpenDefenceManifest().rasenmaeher.certcn) {
        return c.json({ success: false, error: "RM mesh identity required" }, 403);
      }
      return next();
    }
    const { enforce, header, expectedCn } = cfg ?? defaultRmCallerConfig();
    if (!enforce) return next();

    const rawDn = c.req.header(header);
    if (!rawDn) {
      logger.warn("Rejected RM API request due to missing mTLS DN header");
      return c.json({ success: false, error: "Missing mTLS client certificate header" }, 401);
    }
    const cn = parseDistinguishedName(rawDn).CN;
    if (!cn) {
      logger.warn("Rejected RM API request due to malformed mTLS DN header");
      return c.json({ success: false, error: "Invalid mTLS client certificate header" }, 401);
    }
    if (cn !== expectedCn) {
      logger.warn({ cn, expectedCn }, "Rejected RM API request from unexpected CN");
      return c.json({ success: false, error: "Unexpected mTLS client certificate CN" }, 403);
    }
    return next();
  });

/** Product URL RM hands to clients — mTLS-terminated host from the kraftwerk manifest. */
const battlelogUrl = (): string => {
  if (ENV.OPENDEFENCE_MODE) return getOpenDefenceManifest().product.uri;
  const uri = getManifestProductUri();
  if (!uri) return `http://localhost:${ENV.PORT}`;
  try {
    const url = new URL(uri);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "https:" && !local && !url.hostname.startsWith("mtls.")) {
      url.hostname = `mtls.${url.hostname}`;
    }
    return url.toString();
  } catch {
    logger.warn("Invalid product URI in kraftwerk manifest, using raw value");
    return uri;
  }
};

// Same languages as the web UI (web/src/i18n).
const DESCRIPTIONS = {
  en: "Event management and tracking",
  fi: "Tapahtumien hallinta ja seuranta",
  sv: "Händelsehantering och spårning",
} as const;
type Language = keyof typeof DESCRIPTIONS;

/** RM's path language ("fi", "fi-FI", "sv_SE"); undefined when the UI has no such language. */
const supportedLanguage = (tag: string): Language | undefined => {
  const primary = tag.split(/[-_]/)[0]?.toLowerCase() ?? "";
  return Object.hasOwn(DESCRIPTIONS, primary) ? (primary as Language) : undefined;
};

/** Product URL; `?lang=` makes the web UI open in RM's language and remember it. */
const launchUrl = (lang: Language | undefined): string => {
  const base = battlelogUrl();
  if (!lang) return base;
  try {
    const url = new URL(base);
    url.searchParams.set("lang", lang);
    return url.toString();
  } catch {
    return base;
  }
};

const descriptionFor = (language: string) => {
  const supported = supportedLanguage(language);
  const lang = supported ?? "en";
  return {
    shortname: "bl",
    title: "BattleLog",
    icon: ENV.OPENDEFENCE_MODE ? "/ui/bl/battlelog.svg" : null,
    description: DESCRIPTIONS[lang],
    language: lang,
    // An unsupported language leaves the choice to the user's cookie or browser.
    component: ENV.OPENDEFENCE_MODE
      ? { type: "component", ref: "/ui/bl/remoteEntry.js" }
      : { type: "link", ref: launchUrl(supported) },
    docs: `https://docs.opendefence.fi/${lang}/guides/battlelog-guide`,
  };
};

/** RM's v1 description model forbids extra keys, so drop the v2-only fields. */
const descriptionV1For = (language: string) => {
  const { shortname, title, description, language: resolved } = descriptionFor(language);
  return { shortname, title, icon: null, description, language: resolved };
};

export const rmRoutes = new Hono();
const rmOnly = requireRmCaller();
const userRequest = z.object({
  uuid: z.string().uuid(),
  callsign: z.string().trim().min(1),
  x509cert: z.string(),
});
const parseUser = (schema: typeof userRequest) =>
  createMiddleware<{ Variables: { rmCallsign: string } }>(async (c, next) => {
    const body = schema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ success: false, error: "Invalid RM user request" }, 400);
    c.set("rmCallsign", body.data.callsign);
    return next();
  });
// RM omits certificate contents for end-user product proxy requests.
const rmUser = parseUser(userRequest);
const rmCertifiedUser = parseUser(userRequest.extend({ x509cert: z.string().min(1) }));

rmRoutes.get("/api/v1/healthcheck", productHealth);

// RM routes the card by which endpoint answers: the Deploy App home grid reads
// v2, the admin-tools list reads v2/admin. Serving only the user-facing pair
// puts BattleLog on the main grid instead of duplicating it under admin tools.
rmRoutes.get("/api/v1/description/:language", rmOnly, (c) =>
  c.json(descriptionV1For(c.req.param("language"))),
);
rmRoutes.get("/api/v2/description/:language", rmOnly, (c) =>
  c.json(descriptionFor(c.req.param("language"))),
);
rmRoutes.get("/api/v2/admin/description/:language", rmOnly, (c) =>
  c.json({ error: "Not found" }, 404),
);

rmRoutes.post("/api/v1/instructions/:language", rmOnly, rmUser, (c) => {
  const language = c.req.param("language");
  const description = descriptionFor(language);
  return c.json({
    callsign: c.get("rmCallsign"),
    language: description.language,
    instructions: [
      { type: "paragraph", body: description.description },
      { type: "link", body: launchUrl(supportedLanguage(language)) },
    ],
  });
});

rmRoutes.post("/api/v1/clients/fragment", rmOnly, rmUser, (c) => c.json([]));
rmRoutes.get("/api/v1/admins/fragment", rmOnly, (c) => c.json({ html: "" }));
rmRoutes.post("/api/v2/clients/data", rmOnly, rmUser, (c) =>
  c.json({ data: { url: battlelogUrl() } }),
);
rmRoutes.post("/api/v2/admin/clients/data", rmOnly, rmCertifiedUser, (c) =>
  c.json({ data: { url: battlelogUrl(), admin: true } }),
);

// RM owns membership. Notifications may be retried or missed and never grant access.
const acknowledge = (c: Context) => c.json({ success: true });
for (const action of ["created", "revoked", "promoted", "demoted"]) {
  rmRoutes.post(`/api/v1/users/${action}`, rmOnly, rmCertifiedUser, acknowledge);
}
rmRoutes.put("/api/v1/users/updated", rmOnly, rmCertifiedUser, acknowledge);
