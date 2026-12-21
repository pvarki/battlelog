// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setEditMode } from "../dashboard/panel-state.ts";
import { currentTemplateEvents, parseDashboardImport } from "../dashboard/transfer.ts";
import { DashboardPage } from "./DashboardPage.tsx";

const { load, patch, events, size } = vi.hoisted(() => ({
  load: vi.fn(),
  patch: vi.fn(),
  events: { $post: vi.fn(), ":eventId": { $get: vi.fn(), $patch: vi.fn() } },
  size: vi.fn(),
}));
vi.mock("@mantine/hooks", async (original) => ({
  ...(await original<typeof import("@mantine/hooks")>()),
  useElementSize: size,
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useLoaderData: load }),
  useRouter: () => ({ invalidate: vi.fn() }),
}));
vi.mock("../api.ts", () => ({
  api: { events },
  dashboardsApi: { dashboards: { ":dashboardId": { $patch: patch } } },
}));
vi.mock("../events/live-events.ts", () => ({ subscribeToEvents: () => () => {} }));
vi.mock("../guides/store.ts", () => ({ useAutoGuide: vi.fn(), useBookInMenu: () => [false] }));
vi.mock("../viewport.ts", () => ({ useIsMobile: () => false }));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  setEditMode(true);
  size.mockReturnValue({ width: 0, height: 0 });
  patch.mockReset().mockImplementation(async ({ json }) => {
    load.mockReturnValue({ ...load(), ...json, version: crypto.randomUUID() });
    return { status: 200, json: load };
  });
});
afterEach(() => {
  setEditMode(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mount = async (template: object) => {
  load.mockReturnValue({ ...template, isTemplate: true, id: "test", version: "v1" });
  const node = document.createElement("div");
  const root = createRoot(node);
  await act(async () =>
    root.render(
      <MantineProvider env="test">
        <DashboardPage />
      </MantineProvider>,
    ),
  );
  return { node, unmount: () => act(() => root.unmount()) };
};

test.each(["paivystaja", "paivystajan-taulukot", "target-pack"])(
  "Done leaves %s and its starter documents untouched",
  async (name) => {
    const seed = JSON.parse(readFileSync(`../server/templates/${name}.json`, "utf8"));
    const { node, unmount } = await mount(seed);
    try {
      const done = node.querySelector<HTMLButtonElement>('[title^="Toggle edit mode"]')!;
      expect(done.textContent).toBe("Done");
      act(() => done.click());
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(patch).not.toHaveBeenCalled();
      expect(await currentTemplateEvents(seed.widgets, seed.templateEvents)).toEqual(
        seed.templateEvents,
      );
    } finally {
      unmount();
    }
  },
);

test("a missing link keeps its snapshot, but a failed lookup still stops the save", async () => {
  const layout = { x: 0, y: 0, w: 12, h: 12 };
  const widgets = [{ id: "n", type: "note", config: { eventId: crypto.randomUUID() }, layout }];
  const snapshots = [{ widgetId: "n", type: "note", header: "Brief", data: { text: "ready" } }];
  events[":eventId"].$get.mockResolvedValueOnce({ status: 404, ok: false });
  expect(await currentTemplateEvents(widgets, snapshots)).toEqual(snapshots);
  events[":eventId"].$get.mockResolvedValueOnce({ status: 503, ok: false });
  await expect(currentTemplateEvents(widgets, snapshots)).rejects.toThrow("event");
});

test("editing an imported tab keeps the other starter documents, even after the first save", async () => {
  const layout = { x: 0, y: 0, w: 12, h: 12 };
  const note = (id: string) => ({ id, type: "note", config: { title: id } });
  const snapshots = ["top", "child", "inactive"].map((widgetId) => ({
    widgetId,
    type: "note",
    header: widgetId,
    tags: ["brief"],
    data: { text: widgetId },
  }));
  const imported = parseDashboardImport(
    JSON.stringify({
      name: "Brief",
      isTemplate: true,
      widgets: [
        { ...note("top"), layout },
        {
          id: "tabs",
          type: "tabs",
          layout: { ...layout, x: 12 },
          config: { tabs: [note("child"), note("inactive")] },
        },
      ],
      templateEvents: snapshots,
    }),
  );
  if (!imported.ok) throw new Error(imported.error);
  size.mockReturnValue({ width: 1440, height: 900 });
  const eventId = crypto.randomUUID();
  const save =
    (status: number) =>
    async ({ json }: { json: object }) => {
      const row = { ...json, eventId, type: "note", id: crypto.randomUUID() };
      const response = { status: 200, ok: true, json: async () => row };
      events[":eventId"].$get.mockResolvedValue(response);
      return { ...response, status };
    };
  events.$post.mockImplementation(save(201));
  events[":eventId"].$patch.mockImplementation(save(200));
  const flush = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", flush);
  const { node, unmount } = await mount(imported.value);
  try {
    await act(() => vi.dynamicImportSettled());
    const child = node.querySelector<HTMLTextAreaElement>('textarea[aria-label="child"]')!;
    expect(child.value).toBe("child");
    const type = (text: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
          child,
          text,
        );
        child.dispatchEvent(new Event("input", { bubbles: true }));
      });
    for (const text of ["First", "Second"]) {
      type(text);
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(patch.mock.lastCall?.[0].json.templateEvents).toEqual([
        snapshots[0],
        { ...snapshots[1], data: { text }, header: text, tags: ["brief", "template"] },
        snapshots[2],
      ]);
    }
    expect(events.$post).toHaveBeenCalledTimes(1);
    expect(events[":eventId"].$patch).toHaveBeenCalledTimes(1);
    // Navigate after the note is saved but before the dashboard debounce fires.
    type("Last");
    await act(() => vi.advanceTimersByTimeAsync(2000));
  } finally {
    unmount();
  }
  const [url, options] = flush.mock.lastCall!;
  expect(url).toBe("/api/v1/dashboards/test");
  expect(options.keepalive).toBe(true);
  expect(JSON.parse(options.body).templateEvents).toEqual([
    snapshots[0],
    expect.objectContaining({ widgetId: "child", data: { text: "Last" } }),
    snapshots[2],
  ]);
});
