// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventResponse } from "../api.ts";
import * as cache from "./events-cache.ts";
import { type LiveEvents, markArrived, mergeEvents, useLiveEvents } from "./live-events.ts";

const row = (id: string, eventId: string): EventResponse =>
  ({ id, eventId, header: `h-${id}` }) as EventResponse;

describe("mergeEvents", () => {
  it("sorts newest first and dedupes by id", () => {
    const merged = mergeEvents([row("01a", "e1")], [row("01b", "e2"), row("01a", "e1")], 100);
    expect(merged.map((e) => e.id)).toEqual(["01b", "01a"]);
  });

  it("a newer version replaces its event regardless of arrival order", () => {
    const v2 = row("01c", "e1");
    expect(mergeEvents([row("01a", "e1")], [v2], 100)).toEqual([v2]);
    expect(mergeEvents([v2], [row("01a", "e1")], 100)).toEqual([v2]);
  });

  it("trims to limit, dropping the oldest", () => {
    const merged = mergeEvents([row("01a", "e1"), row("01b", "e2")], [row("01c", "e3")], 2);
    expect(merged.map((e) => e.id)).toEqual(["01c", "01b"]);
  });
});

describe("version order", () => {
  it("uses commit order within a chain and logged order between events", () => {
    const first = { ...row("03", "e1"), streamPosition: "9" };
    const next = { ...row("01", "e1"), streamPosition: "10" };
    const other = { ...row("02", "e2"), streamPosition: "8" };
    expect(mergeEvents([next, other], [first], 2)).toEqual([other, next]);
    expect(cache.newestVersion([first, other, next], "e1")).toEqual(next);
  });
});

describe("markArrived", () => {
  it("marks incoming rows, keeps earlier marks, and forgets rows no longer listed", () => {
    const listed = [row("01b", "e2"), row("01a", "e1")];
    const first = markArrived(new Set(), [row("01a", "e1")], listed);
    expect([...first]).toEqual(["01a"]);

    // A second arrival keeps the first mark: both rows are still on screen.
    const second = markArrived(first, [row("01b", "e2")], listed);
    expect([...second].sort()).toEqual(["01a", "01b"]);

    // 01a fell off the end of the list, so its mark goes with it — otherwise
    // the set grows for the life of the session.
    expect([...markArrived(second, [], [row("01b", "e2")])]).toEqual(["01b"]);

    // A row the match predicate rejected is never listed, so it never marks.
    expect([...markArrived(new Set(), [row("01c", "e3")], listed)]).toEqual([]);
  });
});

// A stalled-but-open stream is the failure this state machine exists to catch:
// every widget keeps rendering last-known values and nothing looks wrong.
class FakeEventSource {
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = 0;
  closed = false;
  private handlers = new Map<string, Set<(e: unknown) => void>>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    const set = this.handlers.get(type) ?? new Set();
    set.add(fn);
    this.handlers.set(type, set);
  }
  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(type: string, data?: unknown) {
    for (const fn of this.handlers.get(type) ?? []) fn({ data });
  }
}

describe("filtered live events", () => {
  const open = { ...row("02", "report"), header: "open" };
  const closed = { ...row("03", "report"), header: "closed" };
  const other = { ...open, eventId: "other", id: "01" };
  const request = vi.fn<typeof fetch>();
  const roots: ReturnType<typeof createRoot>[] = [];
  const mount = (limit = 2, table = false) => {
    let result!: LiveEvents;
    const Host = () => {
      result = useLiveEvents({
        limit,
        query: table ? undefined : { search: "open" },
        tableQuery: table
          ? {
              types: ["report"],
              limit,
              search: "open",
              columns: [{ source: "header", field: "", kind: "text" }],
              timeZone: "UTC",
            }
          : undefined,
        match: (r) => r.header === "open",
      });
      return null;
    };
    const root = createRoot(document.createElement("div"));
    roots.push(root);
    act(() => root.render(createElement(Host)));
    return () => result;
  };
  const emit = (event: EventResponse) =>
    act(() => FakeEventSource.instances[0]!.emit("event", JSON.stringify(event)));
  const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
  const page = (events: EventResponse[], through: string) =>
    Response.json(events, { headers: { "X-Event-Stream-Position": through } });

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("fetch", request.mockReset());
    vi.spyOn(cache, "cacheEvents").mockResolvedValue(false);
    vi.spyOn(cache, "loadCachedEvents").mockResolvedValue([]);
  });
  afterEach(() => {
    act(() => roots.splice(0).forEach((root) => root.unmount()));
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    [open, closed],
    [closed, open],
  ])("selects cached heads before filtering and limiting (%s first)", async (first, second) => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    request.mockRejectedValueOnce(new TypeError("offline"));
    vi.mocked(cache.loadCachedEvents).mockResolvedValue([first, other, second]);
    const current = mount(1);
    act(() => FakeEventSource.instances[0]!.emit("open"));
    await settle();
    expect(current()).toMatchObject({ events: [other], failed: true });
    emit(open);
    expect(current().events).toEqual([other]);
  });

  it("merges live arrivals with cached history even if the request fails late", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    request.mockRejectedValueOnce(new TypeError("offline"));
    vi.mocked(cache.loadCachedEvents).mockResolvedValue([open, other]);
    const current = mount();
    emit(closed);
    const fresh = { ...open, eventId: "fresh", id: "04" };
    emit(fresh);
    await settle();
    expect(current()).toMatchObject({ events: [fresh, other], failed: true });
  });

  it("shares one stream and ignores replay covered by an empty GET or table query", async () => {
    request.mockResolvedValueOnce(page([], "10")).mockResolvedValueOnce(page([], "10"));
    const feed = mount();
    const table = mount(2, true);
    await settle();
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(request.mock.calls[1]?.[0]).toBe("/api/v1/event-table/query");
    emit({ ...open, streamPosition: "9" });
    expect(feed().events).toEqual([]);
    expect(table().events).toEqual([]);
    const latest = { ...open, streamPosition: "11" };
    emit(latest);
    expect(feed().events).toEqual([latest]);
    expect(table().events).toEqual([latest]);
    emit({ ...closed, id: "00", streamPosition: "12" });
    emit(latest);
    expect(feed().events).toEqual([]);
    expect(table().events).toEqual([]);
    expect(table().arrived.size).toBe(0);
  });

  it("keeps a closure received before a delayed GET through replay, then accepts a reopen", async () => {
    request.mockResolvedValueOnce(Response.json([open]));
    const current = mount();
    emit(closed);
    await settle();
    expect(current().events).toEqual([]);
    emit(open);
    expect(current().events).toEqual([]);
    expect(current().arrived.size).toBe(0);
    const reopened = { ...open, id: "04" };
    emit(reopened);
    emit(closed);
    expect(current().events).toEqual([reopened]);
    expect([...current().arrived]).toEqual(["04"]);
  });

  it("refills a full page when a live update removes a row", async () => {
    const older = { ...other, id: "00", eventId: "older" };
    request.mockResolvedValueOnce(Response.json([open, other]));
    const current = mount();
    await settle();
    request.mockResolvedValueOnce(Response.json([other, older]));
    emit(closed);
    expect(current().events).toEqual([other]);
    await settle();
    expect(current().events).toEqual([other, older]);
    emit(open);
    expect(current().events).toEqual([other, older]);
  });

  it("refills a delayed full page if a later commit already excluded its only row", async () => {
    request
      .mockResolvedValueOnce(page([{ ...open, streamPosition: "20" }], "20"))
      .mockResolvedValueOnce(page([other], "21"));
    const current = mount(1);
    emit({ ...closed, id: "00", streamPosition: "21" });
    await settle();
    expect(current().events).toEqual([other]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("ignores an offline read that finishes after online revalidation", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    let finish!: (rows: EventResponse[]) => void;
    vi.mocked(cache.loadCachedEvents).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    request.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(page([], "30"));
    const current = mount();
    await settle();
    expect(current().failed).toBe(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await settle();
    finish([open]);
    await settle();
    expect(current()).toMatchObject({ events: [], failed: false });
  });

  it("replaces a stale cache on recovery, keeping edits that race the refresh", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    request.mockRejectedValueOnce(new TypeError("offline"));
    vi.mocked(cache.loadCachedEvents).mockResolvedValue([open, other]);
    const current = mount();
    await settle();
    expect(current()).toMatchObject({ events: [open, other], failed: true });
    request.mockResolvedValueOnce(Response.json([]));
    act(() => FakeEventSource.instances[0]!.emit("open"));
    expect(current().failed).toBe(true);
    const fresh = { ...other, id: "05" };
    emit(fresh);
    await settle();
    expect(current()).toMatchObject({ events: [fresh], failed: false });
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("warns on a failed refresh, skips warnings for routine renewals and retries while live", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    request
      .mockResolvedValueOnce(page([open], "7"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(page([], "10"));
    const current = mount();
    const source = FakeEventSource.instances[0]!;
    act(() => source.emit("open"));
    await settle();
    act(() => source.emit("error"));
    expect(current()).toMatchObject({ events: [open], failed: false });
    act(() => source.emit("open"));
    await settle();
    expect(cache.loadCachedEvents).not.toHaveBeenCalled();
    expect(current()).toMatchObject({ events: [open], failed: true });
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(current()).toMatchObject({ events: [], failed: false });
    emit({ ...open, streamPosition: "7" });
    expect(current().events).toEqual([]);
    expect(request).toHaveBeenCalledTimes(3);
  });
});

describe("connection state", () => {
  it("goes live on open, reconnects a stalled stream, and reports down once EventSource quits", async () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    // Fresh module: the stream and its state are module-level singletons.
    vi.resetModules();
    const { subscribeToConnectionState } = await import("./live-events.ts");

    const seen: string[] = [];
    const stop = subscribeToConnectionState((s) => seen.push(s));
    expect(seen).toEqual(["connecting"]);

    const instance = (i: number) => {
      const es = FakeEventSource.instances[i];
      if (!es) throw new Error(`no EventSource #${i} was opened`);
      return es;
    };

    const first = instance(0);
    first.readyState = 1;
    first.emit("open");
    expect(seen.at(-1)).toBe("live");

    // Server pings every 15s; silence past two of them means stalled, so the
    // stream is torn down and reopened rather than left quietly dead.
    vi.advanceTimersByTime(35_000);
    expect(seen.at(-1)).toBe("connecting");
    expect(first.closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(2);

    // CLOSED means EventSource has given up retrying on its own.
    const second = instance(1);
    second.readyState = FakeEventSource.CLOSED;
    second.emit("error");
    expect(seen.at(-1)).toBe("down");

    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
