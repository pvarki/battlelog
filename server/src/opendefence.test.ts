import { expect, test, vi } from "vitest";
import { createApp } from "./app.ts";
import { makeEventRow } from "./db/test-helpers.ts";
import * as events from "./services/events/events.service.ts";

const ingress = "traefik.traefik-system.serviceaccount.identity.linkerd.cluster.local";
const rm = "rmapi.opendefence-system.serviceaccount.identity.linkerd.cluster.local";
const uri = "https://bl.example.test/";
vi.mock("varlock/env", () => ({
  ENV: {
    BASE_URL: "/",
    LOG_LEVEL: "silent",
    OPENDEFENCE_MODE: true,
    RM_API_ENABLED: true,
    get OPENDEFENCE_INGRESS_IDENTITY() {
      return ingress;
    },
  },
}));
vi.mock("./lib/kraftwerk.ts", () => ({
  getOpenDefenceManifest: () => ({ product: { uri }, rasenmaeher: { certcn: rm } }),
}));

test("only RM receives product metadata, with the exact configured URL", async () => {
  const app = createApp();
  const path = "/rmapi/api/v2/description/en";
  const good = await app.request(path, { headers: { "l5d-client-id": rm } });
  expect((await good.json()).component).toEqual({ type: "link", ref: uri });
  const other = await app.request(path, {
    headers: { "l5d-client-id": ingress, "Callsign-Valid": "true", Callsign: "TEST" },
  });
  expect(other.status).toBe(403);
});

test("the first heartbeat gives an idle browser a replay cursor for renewal", async () => {
  const cursor = "00000000-0000-0000-0000-000000000000";
  const latest = vi.spyOn(events, "latestEventId").mockResolvedValue(cursor);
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
    expect(id).toBe(cursor);
    if (!id) throw new Error("Missing heartbeat cursor");
    const missed = makeEventRow("018f0000-0000-7000-8000-000000000001");
    replay.mockClear().mockResolvedValueOnce([missed]);
    const frame = await firstFrame(
      await app.request(path, { headers: { ...headers, "last-event-id": id } }),
    );
    expect(frame).toContain("event: event");
    expect(frame).toContain(`id: ${missed.id}`);
    expect(latest).toHaveBeenCalledTimes(1);
    expect(replay).toHaveBeenCalledWith(cursor, expect.anything());
  } finally {
    latest.mockRestore();
    replay.mockRestore();
  }
});

test("browser requests need the trusted peer and RM's positive callsign verdict", async () => {
  const app = createApp();
  for (const [peer, valid, callsign, status] of [
    [rm, "true", "TEST", 403],
    [ingress, "false", "TEST", 401],
    [ingress, "true", "", 401],
    [ingress, "true", "TEST", 400],
  ] as const) {
    // Invalid application input reaches validation only after authentication.
    const res = await app.request("/api/v1/dashboards", {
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
});
