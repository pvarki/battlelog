// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import type { Widget } from "../api.ts";
import { WidgetWrapper } from "./WidgetWrapper.tsx";

const widget = (config: Record<string, unknown>): Widget => ({
  id: "w1",
  type: "clock",
  config,
  layout: { x: 0, y: 0, w: 2, h: 2 },
});

const mount = (props: Partial<Parameters<typeof WidgetWrapper>[0]> & { instance: Widget }) => {
  const node = document.createElement("div");
  const root = createRoot(node);
  flushSync(() =>
    root.render(
      <MantineProvider env="test">
        <WidgetWrapper editMode={false} {...props} />
      </MantineProvider>,
    ),
  );
  return { node, root };
};

const button = (node: HTMLElement, label: string) =>
  node.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

test("every widget gets a maximize toggle, in its header or the floating corner", () => {
  for (const config of [{ title: "Clock" }, {}]) {
    const onToggleMaximize = vi.fn();
    const { node, root } = mount({ instance: widget(config), onToggleMaximize });
    try {
      flushSync(() => button(node, "Maximize widget")!.click());
      expect(onToggleMaximize).toHaveBeenCalledOnce();
    } finally {
      root.unmount();
    }
  }
});

test("a maximized widget offers restore", () => {
  const { node, root } = mount({
    instance: widget({}),
    maximized: true,
    onToggleMaximize: vi.fn(),
  });
  try {
    expect(button(node, "Maximize widget")).toBeNull();
    expect(button(node, "Restore widget")).not.toBeNull();
  } finally {
    root.unmount();
  }
});

test("no toggle in edit mode or without a host handler (mobile)", () => {
  for (const props of [{ editMode: true, onToggleMaximize: vi.fn() }, {}]) {
    const { node, root } = mount({ instance: widget({ title: "Clock" }), ...props });
    try {
      expect(button(node, "Maximize widget")).toBeNull();
    } finally {
      root.unmount();
    }
  }
});
