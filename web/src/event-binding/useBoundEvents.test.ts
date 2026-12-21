// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useBoundEvents } from "./useBoundEvents.ts";

const { get, patch, show } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), show: vi.fn() }));
vi.mock("../api.ts", () => ({ api: { events: { ":eventId": { $get: get, $patch: patch } } } }));
vi.mock("../events/live-events.ts", () => ({ subscribeToEvents: () => () => {} }));
vi.mock("@mantine/notifications", () => ({ notifications: { show } }));
const eventId = crypto.randomUUID();
const reply = (id: string, value: string) => ({
  status: 200,
  json: async () => ({ eventId, id, data: { field: value } }),
});
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
let bound: ReturnType<typeof useBoundEvents>;
let root: ReturnType<typeof createRoot>;
const Host = () => {
  bound = useBoundEvents([eventId]);
  return null;
};
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.resetAllMocks();
  get.mockResolvedValue(reply("v1", "old"));
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Host)));
  act(() => bound.write(eventId, "field", "edit"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

test.each([403, 409])("a %i ends the edit and displays the saved value", async (status) => {
  patch.mockResolvedValue({ status, json: async () => ({}) });
  get.mockResolvedValue(reply("v2", "theirs"));
  await tick(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(bound.resolve(eventId, "field")).toEqual({
    state: "ok",
    value: status === 409 ? "theirs" : "old",
  });
  expect(show).toHaveBeenCalledTimes(1);
});

test("temporary failures back off and recover", async () => {
  patch
    .mockResolvedValueOnce({ status: 503 })
    .mockResolvedValueOnce({ status: 408 })
    .mockResolvedValueOnce(reply("v2", "edit"));
  await tick(9599);
  expect(patch).toHaveBeenCalledTimes(2);
  await tick(1);
  expect(patch).toHaveBeenCalledTimes(3);
  expect(bound.heads[eventId]?.id).toBe("v2");
});

test("leaving flushes a pending field once, even if the request fails", async () => {
  patch.mockRejectedValue(new Error("offline"));
  act(() => root.unmount());
  await tick(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
});

test.each([200, 409])("a delayed %i only drains queued typing on a valid base", async (status) => {
  let resolve!: () => void;
  patch
    .mockImplementationOnce(async () => {
      await new Promise<void>((done) => {
        resolve = done;
      });
      return status === 409 ? { status, json: async () => ({}) } : reply("v2", "edit");
    })
    .mockResolvedValue(reply("v3", "next"));
  await tick(600);
  act(() => bound.write(eventId, "field", "next"));
  await tick(600);
  expect(patch).toHaveBeenCalledTimes(1);
  resolve();
  await tick(30_000);
  expect(patch.mock.calls.map(([req]) => req.json.baseId)).toEqual(
    status === 409 ? ["v1"] : ["v1", "v2"],
  );
});
