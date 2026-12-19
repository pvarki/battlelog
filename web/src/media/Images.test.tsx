// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { useIsMobile } from "../viewport.ts";
import { ImageEditor } from "./Images.tsx";
import { ImageStrip } from "./ImageViewer.tsx";

vi.mock("../viewport.ts", () => ({ useIsMobile: vi.fn() }));

function editor(mobile: boolean, mode: "events" | "attachments" | "single" | "reference") {
  vi.mocked(useIsMobile).mockReturnValue(mobile);
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(
    <MantineProvider>
      <ImageEditor mode={mode} items={[]} onChange={vi.fn()} />
    </MantineProvider>,
  );
  return root;
}

test("mobile capture takes one photo and keeps the separate multi-image picker", () => {
  for (const mode of ["events", "attachments"] as const) {
    const root = editor(true, mode);
    expect(
      root.querySelector(
        'input[type=file][capture="environment"][accept="image/*"]:not([multiple])',
      ),
    ).not.toBeNull();
    expect(root.querySelector("input[type=file][multiple]:not([capture])")).not.toBeNull();
  }
  expect(editor(false, "events").querySelector("[capture]")).toBeNull();
  const single = editor(true, "single");
  expect(single.querySelector("[capture]")).not.toBeNull();
  expect(single.querySelector("[multiple]")).toBeNull();
});

test("the picker can reuse stored photos, including for reference fields without an upload", () => {
  for (const mode of ["events", "attachments", "single", "reference"] as const) {
    expect(editor(true, mode).textContent).toContain("Choose an existing image");
  }
  expect(editor(true, "reference").querySelector("input[type=file]")).toBeNull();
});

test("the carousel follows the selected event even if another event reuses its file", () => {
  const node = document.createElement("div");
  const root = createRoot(node);
  const show = (...names: string[]) => {
    const items = names.map((caption) => ({
      kind: "battlelog-image" as const,
      imageId: "12345678-1234-4123-a123-123456789abc",
      key: caption,
      caption,
    }));
    flushSync(() =>
      root.render(
        <MantineProvider env="test">
          <ImageStrip items={items} layout="carousel" />
        </MantineProvider>,
      ),
    );
  };
  const move = (label: string) =>
    flushSync(() =>
      node.querySelector<HTMLButtonElement>(`[aria-label="${label} image"]`)!.click(),
    );
  const caption = () => node.querySelector("img")?.alt;
  try {
    show("A", "B");
    move("Previous");
    expect(caption()).toBe("B");
    show("New", "A", "B");
    expect(caption()).toBe("B");
    move("Next");
    expect(caption()).toBe("New");
    show("A");
    expect(caption()).toBe("A");
    expect(node.querySelector("[aria-label='Next image']")).toBeNull();
  } finally {
    root.unmount();
  }
});
