// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DashboardResponse, Widget } from "../api.ts";
import { duplicateWidgets } from "../dashboard/duplicate.ts";
import { setEditMode } from "../dashboard/panel-state.ts";
import { useDashboardManager } from "../dashboard/useDashboardManager.tsx";
import { DashboardPage } from "./DashboardPage.tsx";

const { load, post, patch, events } = vi.hoisted(() => ({
  load: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  events: { $post: vi.fn(), ":eventId": { $get: vi.fn() } },
}));
vi.mock("../api.ts", () => ({
  api: { events },
  dashboardsApi: { dashboards: { $post: post, ":dashboardId": { $patch: patch } } },
}));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useLoaderData: load }),
  useRouter: () => ({ invalidate: vi.fn() }),
  useNavigate: vi.fn(),
}));
vi.mock("@mantine/hooks", async (original) => ({
  ...(await original<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ width: 1440, height: 900 }),
}));
vi.mock("../viewport.ts", () => ({ useIsMobile: () => false }));
vi.mock("../dashboard/WidgetWrapper.tsx", () => ({
  WidgetWrapper: ({ onDuplicate }: { onDuplicate: () => void }) => (
    <button onClick={onDuplicate}>Duplicate</button>
  ),
}));

const note = { id: "note", type: "note", config: { title: "Brief", eventId: "n" } };
const tabs = [
  note,
  { id: "tasks", type: "todo", config: { eventId: "t" } },
  { id: "blank", type: "note", config: {} },
  { id: "reports", type: "feed", config: { types: ["report"], tags: ["ops"] } },
  {
    id: "board",
    type: "status",
    config: {
      statuses: [{ id: "r", label: "Fuel", source: { eventId: "shared", field: "fuel" } }],
    },
  },
];
const widget = { id: "tabs", type: "tabs", config: { tabs }, layout: { x: 0, y: 0, w: 12, h: 8 } };
const brief = { type: "note", header: "Brief", data: { text: "Ready" } };
const tasks = {
  type: "todo",
  header: "Todo 1/1",
  data: { items: [{ id: "1", text: "Check fuel", done: true }] },
};

const ViewMenu = () => {
  const view: DashboardResponse = load();
  return useDashboardManager([view]).rowMenu(view);
};

beforeEach(() => {
  setEditMode(true);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  load.mockReturnValue({
    id: "view",
    version: "v1",
    name: "Ops",
    widgets: [widget],
    templateEvents: [],
  });
  post.mockResolvedValue({ ok: true });
  patch.mockImplementation(async ({ json }) => ({
    status: 200,
    json: async () => ({ ...json, version: "v2" }),
  }));
  events[":eventId"].$get.mockImplementation(async ({ param: { eventId } }) => ({
    ok: true,
    status: 200,
    json: async () => (eventId === "n" ? brief : tasks),
  }));
});
afterEach(() => {
  setEditMode(false);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const duplicate = async (
  target: "view" | "widget",
  afterSave?: (node: HTMLElement) => Promise<void>,
) => {
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  try {
    await act(async () =>
      root.render(
        <MantineProvider env="test">
          {target === "view" ? <ViewMenu /> : <DashboardPage />}
        </MantineProvider>,
      ),
    );
    if (target === "view") {
      act(() => node.querySelector<HTMLButtonElement>('[aria-label="Actions for Ops"]')!.click());
    }
    const button = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Duplicate",
    );
    await act(async () => button!.click());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await afterSave?.(node);
  } finally {
    act(() => root.unmount());
    node.remove();
  }
};

const checkTabs = (copy: Widget) => {
  expect(copy.id).not.toBe(widget.id);
  const children: typeof tabs = copy.config.tabs;
  for (const [i, child] of children.entries()) expect(child.id).not.toBe(tabs[i]!.id);
  expect(children.slice(2).map((child) => child.config)).toEqual(
    tabs.slice(2).map((child) => child.config),
  );
  expect(note.config.eventId).toBe("n");
  return children;
};

test.each(["view", "widget"] as const)(
  "duplicating a %s forks both documents under the new tab ids in the layout save",
  async (target) => {
    await duplicate(target);
    const isView = target === "view";
    const body = (isView ? post : patch).mock.lastCall![0].json;
    if (!isView) expect(body.widgets[0]).toEqual(widget);
    const copy = body.widgets.at(-1);
    const [noteTab, todoTab] = checkTabs(copy);
    expect(noteTab!.config).toEqual({ title: "Brief" });
    expect(todoTab!.config).toEqual({});
    expect(isView ? body.templateEvents : copy.forkEvents).toMatchObject([
      { ...brief, widgetId: noteTab!.id },
      { ...tasks, widgetId: todoTab!.id },
    ]);
    expect(events.$post).not.toHaveBeenCalled();
  },
);

test.each(["view", "widget"] as const)(
  "a failed document read stops a %s copy before any writes",
  async (target) => {
    events[":eventId"].$get.mockResolvedValueOnce({ status: 503, ok: false });
    await duplicate(target);
    expect(events.$post).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  },
);

test("redo reuses the saved document instead of requesting another fork", async () => {
  load.mockReturnValue({ ...load(), widgets: [{ ...note, layout: widget.layout }] });
  patch.mockImplementationOnce(async ({ json }) => {
    const [source, copy] = json.widgets;
    const saved = { id: copy.id, layout: copy.layout, type: "note", config: { eventId: "new" } };
    return { status: 200, json: async () => ({ version: "v2", widgets: [source, saved] }) };
  });
  await duplicate("widget", async (node) => {
    for (const action of ["Undo", "Redo"]) {
      act(() => node.querySelector<HTMLButtonElement>(`[aria-label="${action}"]`)!.click());
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
  });
  expect(patch.mock.calls[0]![0].json.widgets[1].forkEvents).toMatchObject([brief]);
  expect(patch.mock.calls[1]![0].json.widgets).toHaveLength(1);
  const copy = patch.mock.calls[2]![0].json.widgets[1];
  expect(copy.config.eventId).toBe("new");
  expect(copy).not.toHaveProperty("forkEvents");
});

test("reused child ids in different groups still get the right documents", async () => {
  const other = { ...widget, id: "more", config: { tabs: [{ ...tabs[1], id: note.id }] } };
  const { widgets, templateEvents } = await duplicateWidgets([widget, other]);
  expect(templateEvents).toMatchObject([
    { ...brief, widgetId: widgets[0]!.config.tabs[0].id },
    { ...tasks, widgetId: widgets[0]!.config.tabs[1].id },
    { ...tasks, widgetId: widgets[1]!.config.tabs[0].id },
  ]);
});

test("a template tab with only a starter document keeps its contents under the new id", async () => {
  const { widgets, templateEvents } = await duplicateWidgets(
    [{ ...widget, config: { tabs: [tabs[2]] } }],
    [{ ...brief, widgetId: "blank" }],
  );
  const id = widgets[0]!.config.tabs[0].id;
  expect(id).not.toBe("blank");
  expect(templateEvents).toEqual([{ ...brief, widgetId: id }]);
});

test("a missing document can only be copied if its snapshot is still available", async () => {
  const source = [{ ...note, layout: widget.layout }];
  const get = events[":eventId"].$get;
  get.mockResolvedValueOnce({ status: 404, ok: false });
  await expect(duplicateWidgets(source)).rejects.toThrow("event n");
  get.mockResolvedValueOnce({ status: 404, ok: false });
  const { widgets, templateEvents } = await duplicateWidgets(source, [
    { ...brief, widgetId: note.id },
  ]);
  expect(templateEvents).toEqual([{ ...brief, widgetId: widgets[0]!.id }]);
});
