// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { theme } from "../../theme.ts";
import { AreaConflict } from "./AreaConflict.tsx";

let root: Root;
const onLoad = vi.fn();
const onKeep = vi.fn();

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  onLoad.mockReset();
  onKeep.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const button = (label: string) => {
  const found = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
};

test("says who changed the area, and offers the form's two choices", async () => {
  await act(async () =>
    root.render(
      <MantineProvider env="test" theme={theme}>
        <AreaConflict by="Phone-2" onLoad={onLoad} onKeep={onKeep} />
      </MantineProvider>,
    ),
  );
  expect(document.body.textContent).toContain("Changed on TAK by Phone-2 while you reshaped it.");
  await act(async () => button("Load the new version").click());
  expect(onLoad).toHaveBeenCalledOnce();
  expect(onKeep).not.toHaveBeenCalled();
  await act(async () => button("Send mine anyway").click());
  expect(onKeep).toHaveBeenCalledOnce();
});
