// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EventResponse } from "../api.ts";
import { useEventDocument } from "./useEventDocument.ts";

const { api, live, notify } = vi.hoisted(() => ({
  notify: vi.fn(),
  api: {
    events: {
      $post: vi.fn(),
      ":eventId": { $get: vi.fn(), $patch: vi.fn() },
    },
  },
  live: { emit: (() => {}) as (row: EventResponse) => void },
}));
vi.mock("../api.ts", () => ({ api }));
vi.mock("@mantine/notifications", () => ({ notifications: { show: notify } }));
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

const renderDoc = (eventId?: string) => {
  const capture = vi.fn();
  let doc!: ReturnType<typeof useEventDocument<Doc>>;
  const Host = ({ id }: { id?: string }) => {
    doc = useEventDocument<Doc>({
      eventId: id,
      eventType: "note",
      headerFor: (d) => d.text,
      empty: { text: "" },
      parse: (data) => data as Doc,
      onEventIdCaptured: capture,
    });
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Host, { id: eventId })));
  return {
    capture,
    current: () => doc,
    unmount: () => act(() => root.unmount()),
    repoint: (id: string) => act(() => root.render(createElement(Host, { id }))),
  };
};

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const sentBaseIds = () => patch.mock.calls.map(([req]) => req.json.baseId);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  notify.mockReset();
  api.events.$post.mockReset();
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

test("a lost create reply retries the same request, then saves newer typing on that chain", async () => {
  const post = api.events.$post;
  post
    .mockRejectedValueOnce(new Error("reply lost"))
    .mockResolvedValueOnce(reply(201, row("v1", "first")));
  patch.mockResolvedValueOnce(reply(200, row("v2", "second")));
  const doc = renderDoc();
  act(() => doc.current().update({ text: "first" }));
  await settle(2000);
  act(() => doc.current().update({ text: "second" }));
  await settle(5000);
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[0]?.[0].json.idempotencyKey).toEqual(expect.any(String));
  expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  expect(doc.capture).toHaveBeenCalledExactlyOnceWith("e1");
  expect(patch.mock.calls[0]?.[0]).toMatchObject({
    param: { eventId: "e1" },
    json: { baseId: "v1", data: { text: "second" } },
  });
  expect(doc.current().value.text).toBe("second");
});

test("a delayed save reply cannot rewind a newer live version or its base", async () => {
  const doc = renderDoc("e1");
  await settle();
  const save = deferred<ReturnType<typeof reply>>();
  patch.mockReturnValueOnce(save.promise);
  act(() => doc.current().update({ text: "mine" }));
  await settle(2000);
  act(() => live.emit(row("v3", "remote")));
  act(() => live.emit(row("v2", "mine")));
  save.resolve(reply(200, row("v2", "mine")));
  await settle();
  expect(doc.current().value.text).toBe("remote");
  patch.mockResolvedValueOnce(reply(200, row("v4", "next")));
  act(() => doc.current().update({ text: "next" }));
  await settle(2000);
  expect(sentBaseIds()).toEqual(["v1", "v3"]);
});

test("a stale base with unchanged content retries on the new version", async () => {
  const doc = renderDoc("e1");
  await settle();
  patch.mockResolvedValueOnce(reply(409)).mockResolvedValueOnce(reply(200, row("v3", "mine")));
  get.mockResolvedValueOnce(reply(200, { ...row("v2", "a"), tags: ["template", "keep"] }));
  act(() => doc.current().update({ text: "mine" }));
  await settle(2000);
  expect(sentBaseIds()).toEqual(["v1", "v2"]);
  expect(patch.mock.calls[1]?.[0].json).toMatchObject({ data: { text: "mine" }, tags: ["keep"] });
  expect(doc.current().status).toBe("saved");
  expect(notify).not.toHaveBeenCalled();
});

test("a lost PATCH reply can be confirmed without dropping the next edit", async () => {
  const doc = renderDoc("e1");
  await settle();
  patch
    .mockRejectedValueOnce(new Error("lost reply"))
    .mockResolvedValueOnce(reply(409))
    .mockResolvedValueOnce(reply(200, row("v3", "next")));
  act(() => doc.current().update({ text: "first" }));
  await settle(2000);
  get.mockResolvedValueOnce(reply(200, row("v2", "first")));
  act(() => doc.current().update({ text: "next" }));
  await settle(5000);
  expect(sentBaseIds()).toEqual(["v1", "v1", "v2"]);
  expect(patch.mock.lastCall?.[0].json.data).toEqual({ text: "next" });
  expect(notify).not.toHaveBeenCalled();
});

test("a newer live edit blocks replay of further typing after a successful save", async () => {
  const doc = renderDoc("e1");
  await settle();
  const save = deferred<ReturnType<typeof reply>>();
  patch.mockReturnValueOnce(save.promise);
  act(() => doc.current().update({ text: "mine" }));
  await settle(2000);
  act(() => doc.current().update({ text: "unsaved" }));
  act(() => live.emit(row("v3", "theirs")));
  save.resolve(reply(200, row("v2", "mine")));
  await settle(10_000);
  expect(sentBaseIds()).toEqual(["v1"]);
  expect(doc.current().value.text).toBe("theirs");
  expect(decodeURIComponent(notify.mock.calls[0]?.[0].message.props.href)).toContain("unsaved");
});

test("409 shows the other version and offers the latest draft, including typing mid-save", async () => {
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
  expect(notify).toHaveBeenCalledOnce();
  const notice = notify.mock.calls[0]?.[0];
  expect(notice.autoClose).toBe(false);
  expect(decodeURIComponent(notice.message.props.href)).toContain("mine, typed during the save");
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
  expect(doc.current().value.text).toBe("mine");
  expect(notify).toHaveBeenCalledOnce();
});

test("a late create cannot relink a widget or block saves to its new document", async () => {
  const create = deferred<ReturnType<typeof reply>>();
  api.events.$post.mockReturnValueOnce(create.promise);
  const doc = renderDoc();
  act(() => doc.current().update({ text: "unlinked" }));
  await settle(2000);
  doc.repoint("e1");
  await settle();
  patch.mockResolvedValueOnce(reply(200, row("v2", "current")));
  act(() => doc.current().update({ text: "current" }));
  await settle(2000);
  expect(sentBaseIds()).toEqual(["v1"]);
  create.resolve(reply(201, row("v9", "unlinked", "other")));
  await settle();
  expect(doc.capture).not.toHaveBeenCalled();
  expect(doc.current().value.text).toBe("current");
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

test("only a versioned edit removes the template tag and a concurrent tag change wins", async () => {
  get.mockResolvedValueOnce(reply(200, { ...row("v1", "a"), tags: ["template", "old"] }));
  const doc = renderDoc("e1");
  await settle();
  patch.mockResolvedValueOnce(reply(409));
  get.mockResolvedValueOnce(reply(200, { ...row("v2", "remote"), tags: ["template", "new"] }));
  act(() => doc.current().update({ text: "mine" }));
  await settle(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(patch.mock.calls[0]![0].json).toMatchObject({ baseId: "v1", tags: ["old"] });
  patch.mockResolvedValueOnce(reply(200, row("v3", "next")));
  act(() => doc.current().update({ text: "next" }));
  await settle(2000);
  expect(patch.mock.calls[1]![0].json).toMatchObject({ baseId: "v2", tags: ["new"] });
});

test.each([400, 403, 404])(
  "a rejected edit (%i) stays visible without a retry on blur or teardown",
  async (status) => {
    const doc = renderDoc("e1");
    await settle();
    patch.mockResolvedValue(reply(status));
    const send = vi.spyOn(globalThis, "fetch");
    try {
      act(() => doc.current().update({ text: "unsaved" }));
      await settle(30_000);
      act(() => doc.current().flush());
      expect(doc.current().status).toBe("rejected");
      expect(doc.current().value.text).toBe("unsaved");
      doc.unmount();
      expect(patch).toHaveBeenCalledTimes(1);
      expect(send).not.toHaveBeenCalled();
    } finally {
      send.mockRestore();
    }
  },
);

test("a missing document is editable but a rejected create is never replayed", async () => {
  get.mockResolvedValueOnce(reply(404));
  api.events.$post.mockReset().mockResolvedValue(reply(409));
  const doc = renderDoc("e1");
  await settle();
  act(() => doc.current().update({ text: "new" }));
  await settle(30_000);
  expect(doc.current().status).toBe("rejected");
  expect(api.events.$post).toHaveBeenCalledTimes(1);
});

test("a document retries temporary failures with backoff and the same base", async () => {
  patch
    .mockResolvedValueOnce(reply(429))
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(reply(200, row("v2", "b")));
  const doc = renderDoc("e1");
  await settle();
  act(() => doc.current().update({ text: "b" }));
  await settle(10_999);
  expect(sentBaseIds()).toEqual(["v1", "v1"]);
  await settle(1);
  expect(doc.current().status).toBe("saved");
  expect(sentBaseIds()).toEqual(["v1", "v1", "v1"]);
});

test("a forbidden load stays read-only and stops retrying", async () => {
  get.mockResolvedValue(reply(403));
  const doc = renderDoc("e1");
  await settle(30_000);
  act(() => doc.current().update({ text: "ignored" }));
  await settle(2000);
  expect(get).toHaveBeenCalledTimes(1);
  expect(doc.current().status).toBe("unavailable");
  expect(patch).not.toHaveBeenCalled();
});

test("a transient response arriving after unmount never schedules a save", async () => {
  const save = deferred<ReturnType<typeof reply>>();
  patch.mockReturnValueOnce(save.promise);
  const doc = renderDoc("e1");
  await settle();
  act(() => doc.current().update({ text: "mine" }));
  await settle(2000);
  doc.unmount();
  save.resolve(reply(503));
  await settle(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
});
