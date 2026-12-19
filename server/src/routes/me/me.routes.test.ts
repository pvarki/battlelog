import "varlock/auto-load";
import { ENV } from "varlock/env";
import { expect, test, vi } from "vitest";
import { meRoutes } from "./me.routes.ts";

test("callsign is the CN of the proxy-verified client cert", async () => {
  const res = await meRoutes.request("/me", {
    headers: { [ENV.RM_MTLS_HEADER]: "CN=KETTU23a, O=PVARKI" },
  });
  expect(await res.json()).toEqual({
    callsign: "KETTU23a",
    opendefencePlugins: ENV.OPENDEFENCE_PLUGINS_SUPPORT,
  });
});

test("no client cert means no callsign", async () => {
  const res = await meRoutes.request("/me");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    callsign: null,
    opendefencePlugins: ENV.OPENDEFENCE_PLUGINS_SUPPORT,
  });
});

test("plugins support is on unless the deployment turns it off", async () => {
  const res = await meRoutes.request("/me");
  expect(await res.json()).toMatchObject({ opendefencePlugins: true });
});

test("a deployment that turns plugins support off says so", async () => {
  vi.resetModules();
  vi.doMock("varlock/env", async (importOriginal) => {
    const real = await importOriginal<typeof import("varlock/env")>();
    const ENV = new Proxy(real.ENV, {
      get: (target, key) =>
        key === "OPENDEFENCE_PLUGINS_SUPPORT" ? false : Reflect.get(target, key),
    });
    return { ...real, ENV };
  });
  try {
    const { meRoutes: off } = await import("./me.routes.ts");
    const res = await off.request("/me");
    expect(await res.json()).toEqual({ callsign: null, opendefencePlugins: false });
  } finally {
    vi.doUnmock("varlock/env");
    vi.resetModules();
  }
});
