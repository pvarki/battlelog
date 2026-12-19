// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { WidgetHeaderSlotContext } from "../../dashboard/WidgetHeaderSlot.tsx";
import { useLiveEvents } from "../../events/live-events.ts";
import FeedView from "./View.tsx";
import type { FeedConfig } from "./widget.ts";

vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({}), useNavigate: () => vi.fn() }),
  useNavigate: () => vi.fn(),
}));

const config: FeedConfig = {
  title: "Desk log",
  rows: 10,
  columns: [{ id: "header", label: "", source: "header", dataPath: "" }],
};

test("Explore events sits in the widget header and opens the explorer", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.mocked(useLiveEvents).mockReturnValue({ events: [], failed: false, arrived: new Set() });
  const header = document.createElement("div");
  const body = document.createElement("div");
  document.body.append(header, body);
  const setActions = vi.fn();
  const root = createRoot(body);
  try {
    await act(async () =>
      root.render(
        <MantineProvider env="test">
          <WidgetHeaderSlotContext value={{ element: header, setActions }}>
            <FeedView
              instanceId="feed"
              config={config}
              editMode={false}
              onConfigure={() => {}}
              updateConfig={() => {}}
            />
          </WidgetHeaderSlotContext>
        </MantineProvider>,
      ),
    );
    // Asks for a header row, so an untitled feed gets one for the button.
    expect(setActions).toHaveBeenCalled();
    expect(body.querySelector('[aria-label="Explore events"]')).toBeNull();
    const explore = header.querySelector<HTMLButtonElement>('[aria-label="Explore events"]');
    expect(explore?.title).toBe("Explore events");

    await act(async () => explore!.click());
    await vi.waitFor(() =>
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Filters"),
    );
  } finally {
    act(() => root.unmount());
    header.remove();
    body.remove();
  }
});
