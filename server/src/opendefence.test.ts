import { expect, test, vi } from "vitest";
import { createApp } from "./app.ts";
import { makeEventRow } from "./db/test-helpers.ts";
import * as events from "./services/events/events.service.ts";

const ingress = "traefik.traefik-system.serviceaccount.identity.linkerd.cluster.local";
let ruleEditors = "*";
const rm = "rmapi.opendefence-system.serviceaccount.identity.linkerd.cluster.local";
const uri = "https://bl.example.test/";
vi.mock("varlock/env", () => ({
  ENV: {
    BASE_URL: "/",
    LOG_LEVEL: "silent",
    OPENDEFENCE_MODE: true,
    // A deployment with its own copy of the docs; the slash at the end must not double.
    DOCS_BASE_URL: "https://docs.island.example/",
    get RULE_EDITORS() {
      return ruleEditors;
    },
    RM_API_ENABLED: true,
    get OPENDEFENCE_INGRESS_IDENTITY() {
      return ingress;
    },
  },
}));
vi.mock("./lib/kraftwerk.ts", () => ({
  getOpenDefenceManifest: () => ({ product: { uri }, rasenmaeher: { certcn: rm } }),
}));

test("only RM receives product metadata and the exact configured launch URL", async () => {
  const app = createApp();
  const path = "/rmapi/api/v2/description/en";
  const good = await app.request(path, { headers: { "l5d-client-id": rm } });
  expect(await good.json()).toMatchObject({
    component: { type: "component", ref: "/ui/bl/remoteEntry.js" },
    icon: "/ui/bl/battlelog.svg",
    docs: "https://docs.island.example/en/guides/battlelog-guide",
  });
  const data = await app.request("/rmapi/api/v2/clients/data", {
    method: "POST",
    headers: { "l5d-client-id": rm },
    body: JSON.stringify({
      uuid: "3ede23ae-eff2-4aa8-b7ef-7fac68c39988",
      callsign: "TEST",
      x509cert: "",
    }),
  });
  expect(await data.json()).toHaveProperty("data.url", uri);
  const other = await app.request(path, {
    headers: { "l5d-client-id": ingress, "Callsign-Valid": "true", Callsign: "TEST" },
  });
  expect(other.status).toBe(403);
});

test("the first heartbeat resumes across renewal when a smaller UUID commits later", async () => {
  const cursor = { id: "018f0000-0000-7000-8000-000000000002", position: 17n };
  const lookup = vi.spyOn(events, "getStreamCursor").mockResolvedValue(cursor);
  const replay = vi.spyOn(events, "listEventsSince").mockResolvedValue([]);
  const app = createApp();
  const path = "/api/v1/events/stream";
  const headers = { "l5d-client-id": ingress, "Callsign-Valid": "true", Callsign: "TEST" };
  const firstFrame = async (response: Response) => {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Missing stream body");
    try {
      return new TextDecoder().decode((await reader.read()).value);
    } finally {
      await reader.cancel();
    }
  };
  try {
    const ping = await firstFrame(await app.request(path, { headers }));
    expect(ping).toContain("event: ping");
    const id = /^id: (.+)$/m.exec(ping)?.[1];
    expect(id).toBe(cursor.id);
    if (!id) throw new Error("Missing heartbeat cursor");
    const missed = makeEventRow("018f0000-0000-7000-8000-000000000001", 18n);
    replay.mockClear().mockResolvedValueOnce([missed]);
    const frame = await firstFrame(
      await app.request(path, { headers: { ...headers, "last-event-id": id } }),
    );
    expect(frame).toContain("event: event");
    expect(frame).toContain(`id: ${missed.id}`);
    expect(lookup).toHaveBeenNthCalledWith(1);
    expect(lookup).toHaveBeenNthCalledWith(2, id);
    expect(replay).toHaveBeenCalledWith(cursor.position, expect.anything());
  } finally {
    lookup.mockRestore();
    replay.mockRestore();
  }
});

test.each(["dashboards", "event-rules"])(
  "%s writes need the trusted peer and a verified callsign",
  async (path) => {
    const app = createApp();
    for (const [peer, valid, callsign, status] of [
      [rm, "true", "TEST", 403],
      [ingress, "false", "TEST", 401],
      [ingress, "true", "", 401],
      [ingress, "true", "TEST", 400],
    ] as const) {
      // Invalid application input reaches validation only after authentication.
      const res = await app.request(`/api/v1/${path}`, {
        method: "POST",
        headers: {
          "l5d-client-id": peer,
          Callsign: callsign,
          "Callsign-Valid": valid,
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(res.status).toBe(status);
    }
  },
);

test.each([
  ["", 403],
  ["ALPHA,BRAVO", 403],
  ["ALPHA, TEST", 400],
  ["ALPHA, *", 403],
] as const)("rule editors %j retain explicit access control", async (editors, status) => {
  ruleEditors = editors;
  try {
    const result = await createApp().request("/api/v1/event-rules", {
      method: "POST",
      headers: { "l5d-client-id": ingress, "Callsign-Valid": "true", Callsign: "TEST" },
      body: "{}",
    });
    expect(result.status).toBe(status);
  } finally {
    ruleEditors = "*";
  }
});
