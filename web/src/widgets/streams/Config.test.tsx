// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import StreamsConfigForm from "./Config.tsx";
import type { StreamsConfig } from "./widget.ts";

function render(config: StreamsConfig) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const onChange = vi.fn();
  flushSync(() =>
    root.render(
      <MantineProvider env="test">
        <StreamsConfigForm config={config} onChange={onChange} />
      </MantineProvider>,
    ),
  );
  const choose = (source: string) =>
    flushSync(() => node.querySelector<HTMLInputElement>(`input[value="${source}"]`)!.click());
  const type = (placeholder: string, value: string) => {
    const input = node.querySelector<HTMLInputElement>(`input[placeholder^="${placeholder}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
  };
  return { node, root, onChange, choose, type };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test("typing a replacement URL never autosaves a partial address or password", () => {
  const saved = { sourceType: "mediamtx", streamId: "live/cam", showOnMobile: false } as const;
  const { node, root, choose, type, onChange } = render(saved);
  try {
    choose("external");
    const apply = node.querySelector<HTMLButtonElement>("button")!;
    expect(apply.disabled).toBe(true);
    const secret = crypto.randomUUID();
    for (const url of [
      "https://",
      `https://user:${secret}@camera.test`,
      `https://camera.test/?pass=${secret}`,
    ]) {
      type("https", url);
      expect(apply.disabled).toBe(true);
    }
    type("https", "https://camera.test/hls/");
    expect(onChange).not.toHaveBeenCalled();
    type("Shown", "New title");
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...saved, title: "New title" });
    const url = "https://camera.test/hls/index.m3u8";
    type("https", url);
    flushSync(() => apply.click());
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({ sourceType: "auto", url, showOnMobile: false });
  } finally {
    root.unmount();
  }
});

test("browsing cameras and returning keeps the saved external stream", () => {
  const url = "https://camera.test/whep";
  const { root, node, choose, onChange } = render({ sourceType: "whep", url });
  try {
    choose("mediamtx");
    expect(fetch).toHaveBeenCalledOnce();
    choose("external");
    expect(node.querySelector<HTMLInputElement>('input[placeholder^="https"]')!.value).toBe(url);
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});
