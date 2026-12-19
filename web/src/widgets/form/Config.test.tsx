// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import type { EventResponse } from "../../api.ts";
import { finalizedConfig } from "../../dashboard/registry.ts";
import { getPath } from "../../event-binding/paths.ts";
import FormConfigForm from "./Config.tsx";
import { buildEvent, eventToValues, type FormConfig } from "./widget.ts";

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const unkeyed: FormConfig = {
  reportType: "flight",
  fields: [{ id: "p", kind: "data", label: "Lentäjä", input: "text", options: [] }],
};

/** The settings form as the drawer runs it: every change is stored at once. */
const openSettings = (initial: FormConfig) => {
  let stored = initial;
  const Harness = () => {
    const [config, setConfig] = useState(initial);
    return (
      <FormConfigForm
        config={config}
        onChange={(next) => {
          stored = next;
          setConfig(next);
        }}
      />
    );
  };
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  flushSync(() =>
    root.render(
      <MantineProvider env="test">
        <Harness />
      </MantineProvider>,
    ),
  );
  cleanups.push(() => {
    root.unmount();
    node.remove();
  });

  const input = (label: string, index = 0): HTMLInputElement => {
    const found = [...node.querySelectorAll("label")].filter((l) => l.textContent === label)[index];
    return document.getElementById(found!.htmlFor) as HTMLInputElement;
  };
  return {
    input,
    /** Types `text` one character at a time over what the input holds. */
    type: (el: HTMLInputElement, text: string) => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      el.focus();
      for (let length = text ? 1 : 0; length <= text.length; length++) {
        flushSync(() => {
          setValue.call(el, text.slice(0, length));
          el.dispatchEvent(new Event("input", { bubbles: true }));
        });
      }
    },
    blur: (el: HTMLInputElement) => flushSync(() => el.blur()),
    click: (text: string) => {
      const el = [...document.querySelectorAll<HTMLElement>("button")].find(
        (b) => b.textContent === text,
      );
      flushSync(() => el!.click());
    },
    stored: () => stored,
    /** What closing the settings leaves stored. */
    close: () => finalizedConfig({ id: "w", type: "form", config: stored }) as FormConfig,
  };
};

const keyOf = (config: FormConfig, index = 0) => {
  const field = config.fields[index];
  return field?.kind === "data" ? field.key : undefined;
};

test("a new field is keyed by its finished label, not a half-typed one", async () => {
  const settings = openSettings({ reportType: "flight", fields: [] });
  settings.click("Add field");
  await expect.poll(() => document.body.textContent).toContain("Custom field");
  settings.click("Custom field");
  settings.type(settings.input("Label"), "Pilot name");
  expect(keyOf(settings.stored())).toBeUndefined();

  const closed = settings.close();
  expect(keyOf(closed)).toBe("pilot-name");

  const reopened = openSettings(closed);
  reopened.type(reopened.input("Label"), "Aircrew");
  expect(keyOf(reopened.close())).toBe("pilot-name");
});

test("renaming an unkeyed field keeps its events in the form and the same column", () => {
  const column = "lent-j";
  const before = buildEvent(unkeyed, { p: "Virtanen" });
  expect(getPath(before.data, column)).toBe("Virtanen");

  const settings = openSettings(unkeyed);
  settings.type(settings.input("Label"), "Ohjaaja");
  const renamed = settings.close();

  expect(renamed.fields[0]).toMatchObject({ label: "Ohjaaja", key: column });
  expect(eventToValues(renamed, before as EventResponse)).toEqual({ p: "Virtanen" });
  expect(getPath(buildEvent(renamed, { p: "Korhonen" }).data, column)).toBe("Korhonen");
});

test("a hand-set key survives renaming", () => {
  const settings = openSettings(unkeyed);
  settings.type(settings.input("Data key"), "pilot");
  settings.blur(settings.input("Data key"));
  settings.type(settings.input("Label"), "Ohjaaja");
  expect(keyOf(settings.close())).toBe("pilot");
});

test.each([
  ["a stored key", { ...unkeyed.fields[0]!, key: "pilot" }, "pilot"],
  ["a derived key", unkeyed.fields[0]!, "lent-j"],
])("emptying the key input keeps %s", (_, field, key) => {
  const settings = openSettings({ ...unkeyed, fields: [field] });
  const input = () => settings.input("Data key");
  settings.type(input(), "other");
  settings.type(input(), "");
  expect(input().value).toBe("");
  expect(keyOf(settings.stored())).toBe(key);

  settings.blur(input());
  expect(input().value).toBe(key);
  settings.type(settings.input("Label"), "Ohjaaja");
  expect(keyOf(settings.close())).toBe(key);
});

test("closing the settings keys fields inside tabs, and leaves keyed or TAK ones alone", () => {
  const tabs = (config: FormConfig) => ({
    id: "w",
    type: "tabs",
    config: { tabs: [{ id: "t", type: "form", config }] },
  });
  const closed = finalizedConfig(tabs(unkeyed)) as { tabs: { config: FormConfig }[] };
  expect(keyOf(closed.tabs[0]!.config)).toBe("lent-j");

  const done = tabs({
    reportType: "x",
    fields: [{ id: "i", kind: "data", label: "Item", input: "tak", options: [] }],
  });
  expect(finalizedConfig(done)).toBe(done.config);
});
