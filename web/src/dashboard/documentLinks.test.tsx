// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import type { DashboardResponse } from "../api.ts";
import { DashboardPage } from "../pages/DashboardPage.tsx";

const { post, get, save, reload, invalidate, load, mobile } = vi.hoisted(() => ({
  post: vi.fn(),
  get: vi.fn(),
  save: vi.fn(),
  reload: vi.fn(),
  invalidate: vi.fn(),
  load: vi.fn(),
  mobile: vi.fn(),
}));
vi.mock("../api.ts", () => ({
  api: { events: { $post: post, ":eventId": { $get: get } } },
  dashboardsApi: { dashboards: { ":dashboardId": { $patch: save, $get: reload } } },
}));
vi.mock("../events/live-events.ts", () => ({ subscribeToEvents: () => () => {} }));
vi.mock("../events/events-cache.ts", () => ({ cacheEvents: async () => true }));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useLoaderData: load }),
  useRouter: () => ({ invalidate }),
}));
vi.mock("@mantine/hooks", async (original) => ({
  ...(await original<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ width: 1440, height: 900 }),
}));
vi.mock("../guides/store.ts", () => ({ useAutoGuide: vi.fn(), useBookInMenu: () => [false] }));
vi.mock("../viewport.ts", () => ({ useIsMobile: mobile }));

beforeEach(() => {
  vi.resetAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const layout = { x: 0, y: 0, w: 8, h: 6 };
const renderBoard = (isMobile: boolean) => {
  mobile.mockReturnValue(isMobile);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
  const node = document.createElement("div");
  const root = createRoot(node);
  const mount = (board: object) =>
    act(async () => {
      load.mockReturnValue(board);
      root.render(
        <MantineProvider env="test">
          <DashboardPage />
        </MantineProvider>,
      );
    });
  const unmount = () => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  };
  return { node, mount, unmount };
};

test("switching away before Todo's debounce keeps the first item through return and reload", async () => {
  const dashboard = {
    id: crypto.randomUUID(),
    version: "v1",
    widgets: [
      { id: "list", type: "todo", config: {}, layout },
      { id: "note", type: "note", config: {}, layout: { ...layout, y: 6 } },
    ],
  } as DashboardResponse;
  const eventId = crypto.randomUUID();
  const { node, mount, unmount } = renderBoard(true);
  const switchTo = (label: string) =>
    act(async () => node.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
  try {
    await mount(dashboard);
    await act(async () => vi.dynamicImportSettled());
    vi.useFakeTimers();
    const input = node.querySelector<HTMLInputElement>('input[placeholder="Add item…"]')!;
    let finishCreate!: () => void;
    const create = new Promise<void>((resolve) => (finishCreate = resolve));
    post.mockImplementation(async ({ json }) => {
      await create;
      const event = { id: eventId, eventId, tags: null, data: json.data };
      get.mockResolvedValue({ status: 200, json: async () => event });
      return { status: 201, json: async () => event };
    });
    save.mockRejectedValueOnce(new Error("reply lost")).mockResolvedValue({ status: 409 });
    const saved = () => ({
      ...dashboard,
      version: "v2",
      widgets: save.mock.calls[0]?.[0].json.widgets,
    });
    reload.mockResolvedValue({
      status: 200,
      json: async () => saved(),
    });
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "Pack radio",
    );
    act(() => {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(node.textContent).toContain("Pack radio");
    await switchTo("Note");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(post).toHaveBeenCalledOnce();
    await switchTo("Todo");
    expect(node.textContent).toContain("Pack radio");
    await switchTo("Note");
    await act(async () => finishCreate());
    expect(save).toHaveBeenCalledExactlyOnceWith({
      param: { dashboardId: dashboard.id },
      json: {
        version: "v1",
        widgets: [{ ...dashboard.widgets[0], config: { eventId } }, dashboard.widgets[1]],
      },
    });
    await switchTo("Todo");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    expect(reload).toHaveBeenCalledOnce();
    // Remounting the whole dashboard here would cancel another widget's pending create.
    expect(invalidate).not.toHaveBeenCalled();
    await mount(saved());
    expect(get).toHaveBeenCalledWith({ param: { eventId } });
    expect(node.textContent).toContain("Pack radio");
    expect(post).toHaveBeenCalledOnce();
  } finally {
    unmount();
  }
});

test("simultaneous first replies keep every desktop tab and grid widget linked", async () => {
  const { node, mount, unmount } = renderBoard(false);
  const note = (id: string) => ({ id, type: "note", config: { title: id } });
  const tabs = [note("First"), note("Second")];
  const widgets = [
    { id: "tabs", type: "tabs", layout, config: { tabs } },
    { ...note("Third"), layout: { ...layout, x: 10 } },
  ];
  const ids = new Map<string, string>();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  post.mockImplementation(async ({ json }) => {
    const eventId = crypto.randomUUID();
    ids.set(json.data.text, eventId);
    await gate;
    return { status: 201, json: async () => ({ ...json, eventId, id: eventId }) };
  });
  get.mockResolvedValue({ status: 200, ok: true, json: async () => ({ tags: null }) });
  save.mockResolvedValue({ status: 200, json: async () => ({ version: "v2" }) });
  const type = (label: string) =>
    act(() => {
      const input = node.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        input,
        label,
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  try {
    await mount({ id: "test", name: "Documents", version: "v1", widgets });
    await act(() => vi.dynamicImportSettled());
    vi.useFakeTimers();
    type("First");
    await act(async () => node.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]!.click());
    type("Second");
    type("Third");
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(post).toHaveBeenCalledTimes(3);
    await act(async () => release());
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(save).toHaveBeenCalledOnce();
    const [group, third] = save.mock.lastCall![0].json.widgets;
    expect(group.config.tabs).toMatchObject([
      { config: { eventId: ids.get("First") } },
      { config: { eventId: ids.get("Second") } },
    ]);
    expect(third.config.eventId).toBe(ids.get("Third"));
  } finally {
    unmount();
  }
});
