import "varlock/auto-load";
import { createMiddleware } from "hono/factory";
import { ENV } from "varlock/env";
import { cnFromDn } from "../lib/client-cert.ts";

declare module "hono" {
  interface ContextVariableMap {
    /** Verified user callsign used for server-side attribution. */
    userCn: string | undefined;
  }
}

// Linkerd authorizes the ingress route and supplies the immediate peer identity.
// Only that peer may forward the callsign established by RM's certificate check.
export const openDefenceUser = createMiddleware(async (c, next) => {
  if (c.req.header("l5d-client-id") !== ENV.OPENDEFENCE_INGRESS_IDENTITY) {
    return c.json({ error: "Trusted ingress required" }, 403);
  }
  const callsign = c.req.header("Callsign")?.trim();
  if (c.req.header("Callsign-Valid") !== "true" || !callsign || callsign.includes(",")) {
    return c.json({ error: "Verified callsign required" }, 401);
  }
  c.set("userCn", callsign);
  return next();
});

export const userIdentity = (opts?: { header?: string; required?: boolean }) =>
  createMiddleware(async (c, next) => {
    if (ENV.OPENDEFENCE_MODE) {
      // The application-wide gate also protects reads, downloads and streams.
      if (!c.get("userCn")) return c.json({ error: "Verified callsign required" }, 401);
      return next();
    }
    const header = opts?.header ?? ENV.RM_MTLS_HEADER;
    const required = opts?.required ?? ENV.RM_MTLS_USER_ENFORCE;
    const cn = cnFromDn(c.req.header(header));
    c.set("userCn", cn);
    if (required && !cn) {
      return c.json({ error: "Client certificate identity required" }, 401);
    }
    return next();
  });
