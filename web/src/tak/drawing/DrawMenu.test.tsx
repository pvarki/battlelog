// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { theme } from "../../theme.ts";
import { DrawMenu } from "./DrawMenu.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement;
const onChoose = vi.fn();

const render = async (disabledReason?: string, droneTools = true) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <MantineProvider theme={theme}>
        <DrawMenu
          opened
          onChange={() => {}}
          active={false}
          disabledReason={disabledReason}
          droneTools={droneTools}
          onChoose={onChoose}
          onChooseGraphic={() => {}}
          onMeasure={() => {}}
          onRab={() => {}}
          onLasso={() => {}}
          onLaser={() => {}}
          mapImage={undefined}
          undo={{ run: () => {}, reason: undefined }}
          shortcut={undefined}
          compact={false}
        />
      </MantineProvider>,
    ),
  );
  await vi.waitFor(() => expect(document.body.querySelector('[role="menuitem"]')).toBeTruthy());
};

beforeEach(() => onChoose.mockReset());
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
});

const items = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const corridors = () => items().filter((i) => i.textContent?.includes("Corridor"));

test("Drone tools lists Corridor, and choosing it chooses the corridor tool", async () => {
  await render();
  expect(document.body.textContent).toContain("Drone tools");
  expect(corridors()).toHaveLength(1);
  expect(corridors()[0]?.textContent).toContain("K");
  await act(async () => corridors()[0]?.click());
  expect(onChoose).toHaveBeenCalledWith("corridor");
});

test("with drawing unavailable Corridor is disabled and shows why", async () => {
  await render("Not connected");
  const corridor = corridors()[0];
  expect(corridor?.hasAttribute("disabled") || corridor?.dataset.disabled === "true").toBe(true);
  expect(corridor?.title).toBe("Not connected");
});

test("without the drone tools there is no Drone tools section, and Corridor is nowhere", async () => {
  await render(undefined, false);
  expect(document.body.textContent).not.toContain("Drone tools");
  expect(corridors()).toEqual([]);
});
