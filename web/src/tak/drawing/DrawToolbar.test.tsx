// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { theme } from "../../theme.ts";
import { DrawToolbar } from "./DrawToolbar.tsx";
import type { Tool } from "./useDrawing.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement;
const onChoose = vi.fn();

const render = async (tool?: Tool, disabledReason?: string, droneTools = true) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <MantineProvider theme={theme}>
        <DrawToolbar
          tool={tool}
          onChoose={onChoose}
          graphic={undefined}
          onChooseGraphic={() => {}}
          symbol={undefined}
          onChooseSymbol={() => {}}
          disabledReason={disabledReason}
          droneTools={droneTools}
          planName={undefined}
          measuring={false}
          onToggleMeasure={() => {}}
          lassoing={false}
          onToggleLasso={() => {}}
          laser={false}
          onToggleLaser={() => {}}
        />
      </MantineProvider>,
    ),
  );
};

beforeEach(() => {
  localStorage.clear();
  onChoose.mockReset();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
});

const drone = () => host.querySelector<HTMLButtonElement>('button[title="Drone tools"]');
const open = async () => {
  await act(async () => drone()?.click());
  await vi.waitFor(() => expect(document.body.querySelector('[role="menuitem"]')).toBeTruthy());
};
const items = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];

test("Drone tools lists Corridor, and choosing it chooses the corridor tool", async () => {
  await render();
  expect(drone()).toBeTruthy();
  await open();
  const corridor = items().find((i) => i.textContent?.includes("Corridor"));
  expect(corridor?.textContent).toContain("K");
  await act(async () => corridor?.click());
  expect(onChoose).toHaveBeenCalledWith("corridor");
});

test("Corridor is nowhere else in the toolbar", async () => {
  await render();
  const outside = [...host.querySelectorAll("button")].filter(
    (b) => b !== drone() && b.textContent?.includes("Corridor"),
  );
  expect(outside).toEqual([]);
});

test("while Corridor is active the button is filled, and choosing it again stops it", async () => {
  await render("corridor");
  expect(drone()?.getAttribute("data-variant")).toBe("filled");
  await open();
  await act(async () =>
    items()
      .find((i) => i.textContent?.includes("Corridor"))
      ?.click(),
  );
  expect(onChoose).toHaveBeenCalledWith(undefined);
});

test("another tool leaves the button unfilled", async () => {
  await render("marker");
  expect(drone()?.getAttribute("data-variant")).toBe("subtle");
});

test("with drawing unavailable the button is disabled and shows why", async () => {
  await render(undefined, "Not connected");
  const button = [...host.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Drone tools"),
  );
  expect(button?.disabled).toBe(true);
  expect(button?.title).toBe("Not connected");
});

test("without the drone tools there is no Drone tools menu, and Corridor is nowhere", async () => {
  await render(undefined, undefined, false);
  expect(drone()).toBeNull();
  expect(host.textContent).not.toContain("Corridor");
});
