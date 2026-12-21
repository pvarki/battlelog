import { beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.ts";
import type { StreamEvent } from "../../db/schema.ts";
import { makeEventRow } from "../../db/test-helpers.ts";
import { eventsEmitter } from "../../services/events/events.emitter.ts";
import {
  ConcurrentUpdateError,
  getStreamCursor,
  listEventsSince,
  REPLAY_LIMIT,
  updateEvent,
} from "../../services/events/events.service.ts";

// Exercise the HTTP stream while controlling when the replay query completes.
vi.mock("../../services/events/events.service.ts", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../services/events/events.service.ts")>();
  return { ...orig, getStreamCursor: vi.fn(), listEventsSince: vi.fn(), updateEvent: vi.fn() };
});

const app = createApp();

const uid = (n: number) => `018f0000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const rowAt = (position: number) => makeEventRow(uid(position), BigInt(position));

const readerOf = (res: Response) => {
  if (!res.body) throw new Error("SSE response has no body");
  return res.body.getReader();
};

const readStream = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  doneWhen: (text: string) => boolean,
  timeoutMs = 3000,
): Promise<{ text: string; closed: boolean }> => {
  const decoder = new TextDecoder();
  let text = "";
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`SSE read timeout; got:\n${text}`)), timeoutMs),
  );
  while (!doneWhen(text)) {
    const { value, done } = await Promise.race([reader.read(), timeout]);
    if (done) return { text, closed: true };
    text += decoder.decode(value, { stream: true });
  }
  return { text, closed: false };
};

const sentIds = (text: string) => [...text.matchAll(/^id: (.+)$/gm)].map((m) => m[1]);

beforeEach(() => {
  vi.mocked(getStreamCursor)
    .mockReset()
    .mockResolvedValue({ id: uid(1), position: 1n });
  vi.mocked(listEventsSince).mockReset();
  vi.mocked(updateEvent).mockReset();
});

describe("GET /events/stream", () => {
  test("replays missed rows, dedupes live overlap, flushes buffered rows in order, unsubscribes on abort", async () => {
    const [r1, r2, r3] = [rowAt(3), rowAt(4), makeEventRow(uid(2), 5n)];
    let release!: (rows: StreamEvent[]) => void;
    vi.mocked(listEventsSince).mockReturnValue(new Promise((r) => (release = r)));

    const baseline = eventsEmitter.listenerCount("new");
    const res = await app.request("/api/v1/events/stream", {
      headers: { "last-event-id": uid(1) },
    });
    expect(res.status).toBe(200);
    const reader = readerOf(res);

    // Wait for the stream to subscribe, then emit live rows mid-replay:
    // r2 duplicates a replayed row, r3 is fresh and must arrive after replay.
    await vi.waitFor(() => expect(eventsEmitter.listenerCount("new")).toBe(baseline + 1));
    eventsEmitter.emitNew(r2);
    eventsEmitter.emitNew(r3);
    release([r1, r2]);

    const { text } = await readStream(reader, (t) => sentIds(t).length >= 3);
    expect(sentIds(text)).toEqual([r1.id, r2.id, r3.id]);
    expect([...text.matchAll(/"streamPosition":"(\d+)"/g)].map((m) => m[1])).toEqual([
      "3",
      "4",
      "5",
    ]);

    // A feed transaction can commit after replay with a UUID older than the replay cursor.
    const late = makeEventRow(uid(0), 6n);
    eventsEmitter.emitNew(late);
    const afterReplay = await readStream(reader, (t) => sentIds(t).includes(late.id));
    expect(sentIds(afterReplay.text)).toEqual([late.id]);

    // Cancelling the body is how a client disconnect reaches the stream here.
    await reader.cancel();
    await vi.waitFor(() => expect(eventsEmitter.listenerCount("new")).toBe(baseline));
  });

  test("closes the stream when replay fails, so the client reconnects and retries", async () => {
    vi.mocked(listEventsSince).mockRejectedValue(new Error("db down"));
    const baseline = eventsEmitter.listenerCount("new");

    const res = await app.request("/api/v1/events/stream", {
      headers: { "last-event-id": uid(1) },
    });
    const { text, closed } = await readStream(readerOf(res), () => false);
    expect(closed).toBe(true);
    expect(sentIds(text)).toEqual([]);
    expect(eventsEmitter.listenerCount("new")).toBe(baseline);
  });

  test("closes after a full replay page so the client pages through a large gap", async () => {
    const rows = Array.from({ length: REPLAY_LIMIT }, (_, i) => rowAt(i + 10));
    vi.mocked(listEventsSince).mockResolvedValue(rows);

    const res = await app.request("/api/v1/events/stream", {
      headers: { "last-event-id": uid(1) },
    });
    const { text, closed } = await readStream(readerOf(res), () => false, 10_000);
    expect(closed).toBe(true);
    expect(sentIds(text)).toHaveLength(REPLAY_LIMIT);
  });

  test("accepts the cursor as ?since= when the Last-Event-ID header is absent", async () => {
    const row = rowAt(2);
    vi.mocked(listEventsSince).mockResolvedValue([row]);

    const res = await app.request(`/api/v1/events/stream?since=${uid(1)}`);
    expect(res.status).toBe(200);
    const reader = readerOf(res);
    const { text } = await readStream(reader, (t) => sentIds(t).length >= 1);
    expect(sentIds(text)).toEqual([row.id]);
    // The exact filter matters: ?since= must be a cursor, never a filter key —
    // eventsQuerySchema strips it, and this pins that against a later .passthrough().
    expect(getStreamCursor).toHaveBeenCalledWith(uid(1));
    expect(listEventsSince).toHaveBeenCalledWith(
      1n,
      expect.not.objectContaining({ since: expect.anything() }),
    );
    await reader.cancel();
  });

  test("the Last-Event-ID header beats ?since=, so replay paging advances", async () => {
    // The client repages a large gap by reconnecting with the header while the
    // stale ?since= still sits in the URL; header precedence is what stops it
    // re-requesting the same page forever.
    vi.mocked(getStreamCursor).mockResolvedValue({ id: uid(2), position: 2n });
    vi.mocked(listEventsSince).mockResolvedValue([rowAt(3)]);

    const res = await app.request(`/api/v1/events/stream?since=${uid(1)}`, {
      headers: { "last-event-id": uid(2) },
    });
    const reader = readerOf(res);
    await readStream(reader, (t) => sentIds(t).length >= 1);
    expect(getStreamCursor).toHaveBeenCalledWith(uid(2));
    expect(listEventsSince).toHaveBeenCalledWith(2n, expect.anything());
    await reader.cancel();
  });

  test("a non-UUID ?since= is ignored: live-only, no replay", async () => {
    const baseline = eventsEmitter.listenerCount("new");
    const res = await app.request("/api/v1/events/stream?since=not-a-uuid");
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(eventsEmitter.listenerCount("new")).toBe(baseline + 1));
    expect(vi.mocked(listEventsSince)).not.toHaveBeenCalled();
    await readerOf(res).cancel();
    await vi.waitFor(() => expect(eventsEmitter.listenerCount("new")).toBe(baseline));
  });

  test("rejects malformed query params", async () => {
    const res = await app.request("/api/v1/events/stream?limit=abc");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid input format" });
  });
});

describe("PATCH /events/{eventId}", () => {
  test("maps ConcurrentUpdateError to 409", async () => {
    vi.mocked(updateEvent).mockRejectedValue(new ConcurrentUpdateError(uid(1)));
    const res = await app.request(`/api/v1/events/${uid(1)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ header: "y" }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "Event was updated concurrently; fetch the latest version and retry",
    });
  });
});
