// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { theme } from "../theme.ts";
import { ShortcutsDialog } from "./ShortcutsDialog.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const render = (hiddenActions: ReadonlySet<string>) =>
  act(async () =>
    root.render(
      <MantineProvider env="test" theme={theme}>
        <ShortcutsDialog
          opened
          onClose={() => {}}
          onEdit={() => {}}
          hiddenActions={hiddenActions}
        />
      </MantineProvider>,
    ),
  );

beforeEach(() => {
  localStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

test("every shortcut is listed, the drone plugins' too", async () => {
  await render(new Set());
  expect(document.body.textContent).toContain("Corridor");
  expect(document.body.textContent).toContain("Open or close Drones");
});

test("a shortcut for what this page doesn't offer has no row", async () => {
  await render(new Set(["draw.corridor", "drawer.drones"]));
  expect(document.body.textContent).not.toContain("Corridor");
  expect(document.body.textContent).not.toContain("Drones");
  expect(document.body.textContent).toContain("Mark (palette)");
});
