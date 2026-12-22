import { MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

/**
 * Renders a view for a DOM test (`// @vitest-environment happy-dom`), with
 * the few interactions the drone view tests need. Call `unmount` when done.
 */
export const renderView = async (view: ReactNode) => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // happy-dom has no FontFaceSet; Mantine's autosizing Textarea listens to it.
  if (!("fonts" in document))
    Object.defineProperty(document, "fonts", { value: new EventTarget() });
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  await act(async () => root.render(<MantineProvider env="test">{view}</MantineProvider>));
  const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
  return {
    node,
    text: () => document.body.textContent ?? "",
    /** The button with exactly this text, or undefined. */
    button: (label: string) => buttons().find((b) => b.textContent === label),
    click: async (el: HTMLElement | undefined) => {
      if (!el) throw new Error("nothing to click");
      await act(async () => el.click());
    },
    /** The input a label names (ignoring the required star). */
    input: (label: string) => {
      const found = [...document.querySelectorAll("label")].find(
        (l) => l.textContent?.replace(/\s*\*$/, "") === label,
      );
      if (!found) throw new Error(`no field ${label}`);
      return document.getElementById(found.htmlFor) as HTMLInputElement;
    },
    type: async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      const setValue = Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!;
      await act(async () => {
        el.focus();
        setValue.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    blur: async (el: HTMLElement) => act(async () => el.blur()),
    /** Picks an option of a Mantine Select. */
    choose: async (el: HTMLInputElement, option: string) => {
      await act(async () => el.click());
      const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => o.textContent === option,
      );
      if (!found) throw new Error(`no option ${option}`);
      await act(async () => found.click());
    },
    unmount: () => {
      act(() => root.unmount());
      node.remove();
    },
  };
};
