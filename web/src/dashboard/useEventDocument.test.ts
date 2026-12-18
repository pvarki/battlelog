// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../api.ts";
import { useEventDocument } from "./useEventDocument.ts";

const { api, live } = vi.hoisted(() => ({
  api: {
    events: {
      $post: vi.fn(),
      ":eventId": { $get: vi.fn(), $patch: vi.fn() },
    },
  },
  live: { emit: (() => {}) as (row: EventResponse) => void },
}));
vi.mock("../api.ts", () => ({ api }));
vi.mock("../events/live-events.ts", () => ({
  subscribeToEvents: (listener: (row: EventResponse) => void) => {
    live.emit = listener;
    return () => {};
  },
}));
vi.mock("../events/events-cache.ts", () => ({
  cacheEvents: async () => true,
  loadCachedEventHead: async () => undefined,
}));

type Doc = { text: string };
const get = api.events[":eventId"].$get;
const patch = api.events[":eventId"].$patch;

// Ids compare as strings, like the UUIDv7s they stand in for.
const row = (id: string, text: string, eventId = "e1") =>
  ({ id, eventId, tags: null, data: { text } }) as unknown as EventResponse;
const reply = (status: number, body?: unknown) => ({ status, json: async () => body });
const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const renderDoc = (eventId: string) => {
  let doc!: ReturnType<typeof useEventDocument<Doc>>;
  const Host = ({ id }: { id: string }) => {
    doc = useEventDocument<Doc>({
      eventId: id,
      eventType: "note",
      headerFor: (d) => d.text,
      empty: { text: "" },
      parse: (data) => data as Doc,
      onEventIdCaptured: () => {},
    });
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Host, { id: eventId })));
  return {
    current: () => doc,
    repoint: (id: string) => act(() => root.render(createElement(Host, { id }))),
  };
};

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const sentBaseIds = () => patch.mock.calls.map(([req]) => req.json.baseId);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  get.mockReset().mockResolvedValue(reply(200, row("v1", "a")));
  patch.mockReset();
});
afterEach(() => vi.useRealTimers());

test("saves send the shown version as baseId, then the version each save created", async () => {
  const doc = renderDoc("e1");
  await settle();
  patch.mockResolvedValueOnce(reply(200, row("v2", "b")));
  act(() => doc.current().update({ text: "b" }));
  await settle(2000);
  patch.mockResolvedValueOnce(reply(200, row("v3", "c")));
  act(() => doc.current().update({ text: "c" }));
  await settle(2000);
  expect(sentBaseIds()).toEqual(["v1", "v2"]);
});

test("a live version from elsewhere becomes the base; a late echo of an older one is ignored", async () => {
  const doc = renderDoc("e1");
  await settle();
  act(() => live.emit(row("v3", "remote")));
  act(() => live.emit(row("v2", "older echo")));
  expect(doc.current().value).toEqual({ text: "remote" });
  patch.mockResolvedValueOnce(reply(200, row("v4", "x")));
  act(() => doc.current().update({ text: "x" }));
  await settle(2000);
  expect(sentBaseIds()).toEqual(["v3"]);
});

test("a slow initial load can't rewind a newer live version", async () => {
  const load = deferred<ReturnType<typeof reply>>();
  get.mockReturnValueOnce(load.promise);
  const doc = renderDoc("e1");
  act(() => live.emit(row("v2", "newer")));
  load.resolve(reply(200, row("v1", "older")));
  await settle();
  expect(doc.current().value).toEqual({ text: "newer" });
  patch.mockResolvedValueOnce(reply(200, row("v3", "x")));
  act(() => doc.current().update({ text: "x" }));
  await settle(2000);
  expect(sentBaseIds()).toEqual(["v2"]);
});

test("409 shows the other version and drops the edit, including keystrokes typed mid-save", async () => {
  const doc = renderDoc("e1");
  await settle();
  const save = deferred<ReturnType<typeof reply>>();
  patch.mockReturnValueOnce(save.promise);
  act(() => doc.current().update({ text: "mine" }));
  await settle(2000);
  act(() => doc.current().update({ text: "mine, typed during the save" }));
  get.mockResolvedValueOnce(reply(200, row("v2", "theirs")));
  save.resolve(reply(409));
  await settle(10_000);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(doc.current().value).toEqual({ text: "theirs" });
  expect(doc.current().status).toBe("stale");
});

test("a failed reload after 409 doesn't resurrect the edit into a retry loop", async () => {
  const doc = renderDoc("e1");
  await settle();
  patch.mockResolvedValueOnce(reply(409));
  get.mockRejectedValueOnce(new Error("offline"));
  act(() => doc.current().update({ text: "mine" }));
  await settle(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(doc.current().status).toBe("stale");
});

test("a save answering for a document the widget has moved away from is ignored", async () => {
  get.mockImplementation(async ({ param }: { param: { eventId: string } }) =>
    param.eventId === "e1" ? reply(200, row("v1", "a")) : reply(200, row("w5", "b doc", "e2")),
  );
  const doc = renderDoc("e1");
  await settle();
  const save = deferred<ReturnType<typeof reply>>();
  patch.mockReturnValueOnce(save.promise);
  act(() => doc.current().update({ text: "a edit" }));
  await settle(2000);
  doc.repoint("e2");
  await settle();
  save.resolve(reply(200, row("v9", "a edit")));
  await settle();
  expect(doc.current().value).toEqual({ text: "b doc" });
  patch.mockResolvedValueOnce(reply(200, row("w6", "b edit", "e2")));
  act(() => doc.current().update({ text: "b edit" }));
  await settle(2000);
  expect(patch.mock.calls[1]?.[0]).toMatchObject({
    param: { eventId: "e2" },
    json: { baseId: "w5" },
  });
});
