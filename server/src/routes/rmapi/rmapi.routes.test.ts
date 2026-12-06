import "varlock/auto-load";
import { Hono } from "hono";
import type { PoolClient } from "pg";
import { expect, test, vi } from "vitest";
import { pool } from "../../db/client.ts";
import { checkDbUp } from "../../db/test-helpers.ts";
import * as kraftwerk from "../../lib/kraftwerk.ts";
import { userIdentity } from "../../middleware/user-identity.ts";
import { requireRmCaller, rmRoutes } from "./rmapi.routes.ts";

test("healthcheck reports database readiness without app credentials", async () => {
  const healthy = await checkDbUp("RM readiness");
  const res = await rmRoutes.request("/api/v1/healthcheck");
  expect(res.status).toBe(healthy ? 200 : 503);
  expect(await res.json()).toEqual({ healthy });
});

test("v2 description carries the home-grid card", async () => {
  const res = await rmRoutes.request("/api/v2/description/fi");
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    shortname: "bl",
    language: "fi",
    component: { type: "link" },
    docs: "https://docs.opendefence.fi/fi/guides/battlelog-guide",
  });
});

test.each([
  ["https://bl.example.test/path", "https://mtls.bl.example.test/path?lang=en"],
  ["https://mtls.bl.example.test/", "https://mtls.bl.example.test/?lang=en"],
  ["https://localhost:3000/", "https://localhost:3000/?lang=en"],
  ["https://[::1]:3000/", "https://[::1]:3000/?lang=en"],
  ["http://bl.example.test/", "http://bl.example.test/?lang=en"],
])("standalone launch URL for %s", async (manifestUri, expected) => {
  const uri = vi.spyOn(kraftwerk, "getManifestProductUri").mockReturnValue(manifestUri);
  try {
    const res = await rmRoutes.request("/api/v2/description/en");
    expect(await res.json()).toHaveProperty("component.ref", expected);
  } finally {
    uri.mockRestore();
  }
});

test("standalone readiness returns 503 when all pool clients are occupied", async () => {
  if (!(await checkDbUp("pool acquisition timeout"))) return;
  const held: PoolClient[] = [];
  try {
    for (let i = 0; i < (pool.options.max ?? 10); i++) held.push(await pool.connect());
    const res = await rmRoutes.request("/api/v1/healthcheck");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ healthy: false });
  } finally {
    for (const client of held) client.release();
  }
}, 10_000);

// RM's v1 ProductDescription model is extra="forbid": any extra key makes RM
// drop the product from the list entirely, so v1 must stay trimmed.
test("v1 description omits the v2-only fields", async () => {
  const res = await rmRoutes.request("/api/v1/description/en");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    description: expect.any(String),
    icon: null,
    language: "en",
    shortname: "bl",
    title: expect.any(String),
  });
});

// Serving this would list BattleLog under admin tools as well as the main grid.
test("v2 admin description 404s so the card is not duplicated", async () => {
  const res = await rmRoutes.request("/api/v2/admin/description/en");
  expect(res.status).toBe(404);
});

test("unknown language falls back to en", async () => {
  const res = await rmRoutes.request("/api/v2/description/xx");
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    language: "en",
    docs: "https://docs.opendefence.fi/en/guides/battlelog-guide",
  });
});

const withProductUri = async (run: () => Promise<void>) => {
  const uri = vi
    .spyOn(kraftwerk, "getManifestProductUri")
    .mockReturnValue("https://bl.example.test/");
  try {
    await run();
  } finally {
    uri.mockRestore();
  }
};

test.each([
  ["fi", "fi"],
  ["sv", "sv"],
  ["fi-FI", "fi"],
  ["SV_se", "sv"],
])("the card opens the web UI in RM's language %s", (language, expected) =>
  withProductUri(async () => {
    const res = await rmRoutes.request(`/api/v2/description/${language}`);
    expect(await res.json()).toMatchObject({
      language: expected,
      component: { ref: `https://mtls.bl.example.test/?lang=${expected}` },
    });
  }),
);

test("an unsupported language leaves the web UI language to the user", () =>
  withProductUri(async () => {
    const res = await rmRoutes.request("/api/v2/description/de");
    expect(await res.json()).toHaveProperty("component.ref", "https://mtls.bl.example.test/");
  }));

test("the instructions link carries the language", () =>
  withProductUri(async () => {
    const res = await rmRoutes.request("/api/v1/instructions/sv", {
      method: "POST",
      body: JSON.stringify({
        uuid: "3ede23ae-eff2-4aa8-b7ef-7fac68c39988",
        callsign: "TEST",
        x509cert: "",
      }),
    });
    expect(await res.json()).toMatchObject({
      language: "sv",
      instructions: [
        { type: "paragraph", body: "Händelsehantering och spårning" },
        { type: "link", body: "https://mtls.bl.example.test/?lang=sv" },
      ],
    });
  }));

const user = { uuid: "3ede23ae-eff2-4aa8-b7ef-7fac68c39988", callsign: "TEST", x509cert: "test" };
test.each([
  ["/api/v1/instructions/en", 200],
  ["/api/v1/clients/fragment", 200],
  ["/api/v2/clients/data", 200],
  ["/api/v2/admin/clients/data", 400],
  ["/api/v1/users/created", 400],
] as const)("handles RM's empty proxy certificate at %s", async (path, status) => {
  const res = await rmRoutes.request(path, {
    method: "POST",
    body: JSON.stringify({ ...user, x509cert: "" }),
  });
  expect(res.status).toBe(status);
});
test.each(["created", "revoked", "promoted", "demoted", "updated"])(
  "acknowledges repeated %s",
  async (action) => {
    const method = action === "updated" ? "PUT" : "POST";
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await rmRoutes.request(`/api/v1/users/${action}`, {
        method,
        body: JSON.stringify(user),
      });
      expect(await res.json()).toEqual({ success: true });
    }
  },
);

test.each(["/api/v1/users/created", "/api/v1/instructions/en"])(
  "rejects malformed RM input at %s",
  async (path) => {
    expect((await rmRoutes.request(path, { method: "POST", body: "{}" })).status).toBe(400);
  },
);

const enforced = requireRmCaller({
  enforce: true,
  header: "x-clientcert-dn",
  expectedCn: "rasenmaeher",
});
const harness = new Hono();
harness.get("/gated", enforced, (c) => c.json({ ok: true }));

test("enforcement: missing header -> 401", async () => {
  const res = await harness.request("/gated");
  expect(res.status).toBe(401);
});

test("enforcement: malformed DN -> 401", async () => {
  const res = await harness.request("/gated", { headers: { "x-clientcert-dn": "garbage" } });
  expect(res.status).toBe(401);
});

test("enforcement: wrong CN -> 403", async () => {
  const res = await harness.request("/gated", {
    headers: { "x-clientcert-dn": "/O=PVARKI/CN=intruder" },
  });
  expect(res.status).toBe(403);
});

test("enforcement: expected CN -> 200", async () => {
  const res = await harness.request("/gated", {
    headers: { "x-clientcert-dn": "/O=PVARKI/CN=rasenmaeher" },
  });
  expect(res.status).toBe(200);
});

const idHarness = new Hono();
idHarness.post("/write", userIdentity({ header: "x-clientcert-dn", required: true }), (c) =>
  c.json({ user: c.get("userCn") }),
);
idHarness.post("/lax", userIdentity({ header: "x-clientcert-dn", required: false }), (c) =>
  c.json({ user: c.get("userCn") ?? "anonymous" }),
);

test("user identity: required write without cert -> 401", async () => {
  const res = await idHarness.request("/write", { method: "POST" });
  expect(res.status).toBe(401);
});

test("user identity: CN flows into context", async () => {
  const res = await idHarness.request("/write", {
    method: "POST",
    headers: { "x-clientcert-dn": "CN=KETTU23a, O=PVARKI" },
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ user: "KETTU23a" });
});

test("user identity: not required falls back to anonymous", async () => {
  const res = await idHarness.request("/lax", { method: "POST" });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ user: "anonymous" });
});
