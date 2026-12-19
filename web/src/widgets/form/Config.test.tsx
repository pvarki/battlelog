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
import descriptor, { buildEvent, eventToValues, type FormConfig } from "./widget.ts";

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const pilotField = {
  id: "p",
  kind: "data" as const,
  label: "Lentäjä",
  input: "text" as const,
  options: [],
};
const unkeyed: FormConfig = { reportType: "flight", fields: [pilotField] };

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
    /** Picks an option of the first field's Input select. */
    chooseInput: (option: string) => {
      flushSync(() => input("Input").click());
      const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => o.textContent === option,
      );
      flushSync(() => found!.click());
    },
    addField: async () => {
      const click = (text: string) =>
        flushSync(() =>
          [...document.querySelectorAll<HTMLElement>("button")]
            .find((b) => b.textContent === text)!
            .click(),
        );
      click("Add field");
      await expect.poll(() => document.body.textContent).toContain("Custom field");
      click("Custom field");
    },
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
    stored: () => stored,
    /** What closing the settings leaves stored. */
    close: () =>
      finalizedConfig(
        { id: "w", type: "form", config: stored },
        { id: "w", type: "form", config: initial },
      ) as FormConfig,
  };
};

const keyOf = (config: FormConfig, index = 0) => {
  const field = config.fields[index];
  return field?.kind === "data" ? field.key : undefined;
};

test("a new field is keyed by its finished label, not a half-typed one", async () => {
  const settings = openSettings({ reportType: "flight", fields: [] });
  await settings.addField();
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

test("a new field doesn't take the key a renamed field kept", async () => {
  const settings = openSettings({
    reportType: "flight",
    fields: [
      { id: "a", kind: "data", label: "Ohjaaja", key: "pilot", input: "text", options: [] },
      { id: "f", kind: "fixed", target: "data", key: "pilot-2", value: "x" },
    ],
  });
  await settings.addField();
  settings.type(settings.input("Label", 1), "Pilot");
  expect(settings.input("Data key", 1).placeholder).toBe("pilot-3");

  const closed = settings.close();
  expect(keyOf(closed, 2)).toBe("pilot-3");
  const ids = closed.fields.map((f) => f.id);
  expect(buildEvent(closed, { [ids[0]!]: "Virtanen", [ids[2]!]: "Korhonen" }).data).toEqual({
    pilot: "Virtanen",
    "pilot-2": "x",
    "pilot-3": "Korhonen",
  });
});

test("fields that already share a key keep sharing it", () => {
  const settings = openSettings({
    reportType: "x",
    fields: [
      { id: "a", kind: "data", label: "Note", input: "text", options: [] },
      { id: "b", kind: "data", label: "Note", input: "text", options: [] },
    ],
  });
  settings.type(settings.input("Label"), "Remark");
  const closed = settings.close();
  expect([keyOf(closed, 0), keyOf(closed, 1)]).toEqual(["note", "note"]);
});

test("an over-long label doesn't leave an over-long key behind", () => {
  const long = { ...unkeyed.fields[0]!, label: "a".repeat(70) };
  const settings = openSettings({ ...unkeyed, fields: [long] });
  expect(settings.input("Label").maxLength).toBe(60);
  settings.type(settings.input("Label"), "Short");
  expect(descriptor.configSchema.safeParse(settings.close()).success).toBe(true);
});

test("a key that isn't text doesn't break the settings", () => {
  const broken = { ...unkeyed.fields[0]!, key: 5 as unknown as string };
  const settings = openSettings({ ...unkeyed, fields: [broken] });
  settings.type(settings.input("Label"), "Ohjaaja");
  expect(keyOf(settings.close())).toBe("lent-j");
});

test.each([
  ["the label's own key", "lent-j", undefined],
  ["the label's numbered key", "lent-j-2", undefined],
  ["a key that isn't the label's", "pilot", "pilot"],
])("switching to a TAK item handles %s", (_, key, kept) => {
  const settings = openSettings({ ...unkeyed, fields: [{ ...pilotField, key }] });
  settings.chooseInput("TAK item");
  const closed = settings.close();
  expect(closed.fields[0]).toMatchObject({ input: "tak" });
  expect(keyOf(closed)).toBe(kept);
  const link = { uid: "drone-1" };
  expect(buildEvent(closed, { p: link }).data).toEqual({ [kept ?? "tak"]: link });
});

test("the data key input can't produce an over-long key", () => {
  const long = { ...unkeyed.fields[0]!, label: "a".repeat(70) };
  const settings = openSettings({ ...unkeyed, fields: [long] });
  expect(settings.input("Data key").maxLength).toBe(60);
  settings.type(settings.input("Data key"), "x");
  settings.type(settings.input("Data key"), "");
  expect(keyOf(settings.stored())).toBe("a".repeat(60));
});
