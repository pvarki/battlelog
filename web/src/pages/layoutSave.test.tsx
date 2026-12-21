// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Widget } from "../api.ts";
import { DashboardPage } from "./DashboardPage.tsx";

const { load, mobile, invalidate, patch, event } = vi.hoisted(() => ({
  load: vi.fn(),
  mobile: vi.fn(),
  invalidate: vi.fn(),
  patch: vi.fn(),
  event: { $get: vi.fn(), $patch: vi.fn() },
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useLoaderData: load }),
  useRouter: () => ({ invalidate }),
}));
vi.mock("../api.ts", () => ({
  api: { events: { ":eventId": event } },
  dashboardsApi: { dashboards: { ":dashboardId": { $patch: patch } } },
}));
vi.mock("../viewport.ts", () => ({ useIsMobile: mobile }));
vi.mock("../guides/store.ts", () => ({ useAutoGuide: vi.fn(), useBookInMenu: () => [false] }));
vi.mock("@mantine/hooks", async (original) => ({
  ...(await original<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ width: 1440, height: 900 }),
}));
// Isolate requests made by the layout from those made by the document itself.
vi.mock("../dashboard/WidgetWrapper.tsx", () => ({
  WidgetWrapper: ({
    instance,
    onUpdateConfig,
  }: {
    instance: Widget;
    onUpdateConfig: (config: unknown) => void;
  }) => (
    <button data-change onClick={() => onUpdateConfig({ ...instance.config, title: "New" })}>
      Change
    </button>
  ),
}));

const note = {
  id: "n",
  type: "note",
  layout: { x: 0, y: 0, w: 12, h: 12 },
  config: { eventId: crypto.randomUUID() },
};
const board = { id: "board", version: "v1", widgets: [note], name: "View", templateEvents: [] };
const saved = { status: 200, json: async () => ({ ...board, version: "v2" }) };
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const keepalive = vi.fn();
let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.stubGlobal("fetch", keepalive.mockResolvedValue(new Response()));
  node = document.createElement("div");
  root = createRoot(node);
  patch.mockResolvedValue(saved);
  invalidate.mockResolvedValue(undefined);
  event.$get.mockResolvedValue({ status: 200, ok: true, json: async () => ({ tags: null }) });
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const delayPatch = () => {
  let resolve!: (value: { status: number }) => void;
  patch.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  return resolve;
};

const change = () => act(() => node.querySelector<HTMLButtonElement>("[data-change]")!.click());
const edit = async (isMobile = false, isTemplate = false) => {
  mobile.mockReturnValue(isMobile);
  load.mockReturnValue({ ...board, isTemplate });
  await act(async () =>
    root.render(
      <MantineProvider env="test">
        <DashboardPage />
      </MantineProvider>,
    ),
  );
  change();
  await tick(800);
};

test("a missing imported document costs no event requests and cannot block a layout edit", async () => {
  event.$get.mockResolvedValue({ status: 404, ok: false });
  await edit();
  await tick(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(patch.mock.calls[0]![0].json).toEqual({
    version: "v1",
    widgets: [{ ...note, config: { ...note.config, title: "New" } }],
  });
  expect(event.$get).not.toHaveBeenCalled();
  expect(event.$patch).not.toHaveBeenCalled();
});

test("a stale dashboard reloads without touching the document's tags", async () => {
  event.$get.mockResolvedValue({ ok: true, json: async () => ({ tags: ["template", "other"] }) });
  event.$patch.mockResolvedValue({ ok: true });
  patch.mockResolvedValue({ status: 409 });
  await edit();
  await tick(30_000);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(event.$patch).not.toHaveBeenCalled();
});

for (const phone of [false, true]) {
  const view = phone ? "mobile" : "desktop";
  test(`${view} reloads a deleted dashboard without retrying`, async () => {
    patch.mockResolvedValue({ status: 404 });
    await edit(phone);
    await tick(30_000);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  test(`${view} stops on rejection, including teardown`, async () => {
    patch.mockResolvedValue({ status: 403 });
    await edit(phone);
    await tick(30_000);
    expect(patch).toHaveBeenCalledTimes(1);
    if (!phone) expect(node.textContent).toContain("Save rejected");
    act(() => root.unmount());
    expect(keepalive).not.toHaveBeenCalled();
  });

  test(`${view} backs off, recovers and uses the returned version`, async () => {
    patch.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce({ status: 503 });
    await edit(phone);
    await tick(7000);
    expect(patch).toHaveBeenCalledTimes(2);
    await tick(2000);
    expect(patch).toHaveBeenCalledTimes(3);
    change();
    await tick(30_000);
    expect(patch.mock.calls.map(([req]) => req.json.version)).toEqual(["v1", "v1", "v1", "v2"]);
  });

  test(`${view} does not start a retry after unmount`, async () => {
    const resolve = delayPatch();
    await edit(phone);
    act(() => root.unmount());
    resolve({ status: 503 });
    await tick(30_000);
    expect(patch).toHaveBeenCalledTimes(1);
  });
}

test("a template still snapshots its linked note", async () => {
  event.$get.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      header: "Plan",
      type: "note",
      tags: ["one"],
      data: { text: "ready" },
    }),
  });
  await edit(false, true);
  expect(patch.mock.calls[0]![0].json.templateEvents).toEqual([
    {
      widgetId: "n",
      header: "Plan",
      type: "note",
      tags: ["one", "template"],
      data: { text: "ready" },
    },
  ]);
});

test("a forbidden template read cannot trigger repeated lookups or a partial save", async () => {
  event.$get.mockResolvedValue({ status: 403, ok: false });
  await edit(false, true);
  await tick(30_000);
  act(() => root.unmount());
  expect(event.$get).toHaveBeenCalledTimes(1);
  expect(patch).not.toHaveBeenCalled();
  expect(keepalive).not.toHaveBeenCalled();
});

test("unmount within the debounce window sends one versioned keepalive", async () => {
  await edit();
  change();
  act(() => root.unmount());
  await tick(30_000);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(keepalive).toHaveBeenCalledTimes(1);
  const [url, options] = keepalive.mock.calls[0]!;
  expect(url).toBe("/api/v1/dashboards/board");
  expect(options).toMatchObject({ method: "PATCH", keepalive: true });
  expect(JSON.parse(options.body)).toMatchObject({ version: "v2", widgets: [{ id: note.id }] });
});

test("a conflict discards the queued save before the old grid unmounts", async () => {
  const resolve = delayPatch();
  await edit();
  change();
  resolve({ status: 409 });
  await tick(0);
  act(() => root.unmount());
  await tick(30_000);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(keepalive).not.toHaveBeenCalled();
});
