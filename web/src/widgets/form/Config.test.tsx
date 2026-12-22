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

  const buttons = () => [...document.querySelectorAll<HTMLElement>("button")];
  const press = (el: HTMLElement) => flushSync(() => el.click());
  const click = (match: (b: HTMLElement) => boolean) => press(buttons().find(match)!);
  const byText = (text: string) => (b: HTMLElement) => b.textContent === text;
  const byName = (name: string) => (b: HTMLElement) => b.getAttribute("aria-label") === name;
  /** The field rows: closed rows and the open one, in order. */
  const rows = () => [...node.querySelectorAll<HTMLElement>("[data-sortable]")];
  /** Opens the nth field, as clicking its row does. */
  const open = (index: number) => {
    const row = rows()[index]!.querySelector<HTMLElement>('button[aria-expanded="false"]');
    if (row) press(row);
  };
  const input = (label: string, index = 0): HTMLInputElement => {
    if (node.querySelector("[data-sortable]")) open(index);
    if (label === "Data key") {
      const advanced = buttons().find(byText("Advanced"))!;
      if (advanced.getAttribute("aria-expanded") === "false") press(advanced);
    }
    const found = [...node.querySelectorAll("label")].find(
      (l) => l.textContent?.replace(/\s*\*$/, "") === label,
    );
    return document.getElementById(found!.htmlFor) as HTMLInputElement;
  };
  return {
    input,
    /** Picks an option of the first field's Answer type select. */
    chooseInput: (option: string) => {
      press(input("Answer type"));
      press(
        [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
          (o) => o.textContent === option,
        )!,
      );
    },
    open,
    click,
    byText,
    byName,
    rows,
    addField: (type = "Short text") => {
      click(byText("Add"));
      click((b) => b.textContent!.startsWith(type));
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

test("a new field is keyed by its finished label, not a half-typed one", () => {
  const settings = openSettings({ reportType: "flight", fields: [] });
  settings.addField();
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

test("a new field doesn't take the key a renamed field kept", () => {
  const settings = openSettings({
    reportType: "flight",
    fields: [
      { id: "a", kind: "data", label: "Ohjaaja", key: "pilot", input: "text", options: [] },
      { id: "f", kind: "fixed", target: "data", key: "pilot-2", value: "x" },
    ],
  });
  settings.addField();
  settings.type(settings.input("Label", 2), "Pilot");
  expect(settings.input("Data key", 2).placeholder).toBe("pilot-3");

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

/** Every form widget a shipped template holds, tabs included. */
const templateForms = (): [string, FormConfig][] => {
  const files = import.meta.glob<unknown>("../../../../server/templates/*.json", {
    eager: true,
    import: "default",
  });
  const found: [string, FormConfig][] = [];
  const walk = (name: string, value: unknown) => {
    if (typeof value !== "object" || value === null) return;
    const { type, config } = value as { type?: unknown; config?: unknown };
    if (type === "form" && config) found.push([name, config as FormConfig]);
    Object.values(value).forEach((v) => walk(name, v));
  };
  Object.entries(files).forEach(([path, file]) => walk(path.split("/").pop()!, file));
  return found;
};

/** What the form stores for a value in every custom field. */
const storedData = (config: FormConfig) =>
  buildEvent(
    config,
    Object.fromEntries(config.fields.flatMap((f) => (f.kind === "data" ? [[f.id, "value"]] : []))),
  ).data;

test("the templates have forms to check", () => {
  expect(templateForms().length).toBeGreaterThan(0);
});

test.each(templateForms())("%s: looking through the settings changes nothing", (_, config) => {
  const settings = openSettings(config);
  config.fields.forEach((_, i) => settings.open(i));
  settings.click(settings.byText("More options"));
  settings.click(settings.byName("Back"));
  // Untouched settings are never written back: the page saves only a changed config.
  expect(settings.stored()).toBe(config);
});

test.each(templateForms())("%s: an edit keeps report type, keys and values", (_, config) => {
  const settings = openSettings(config);
  settings.type(settings.input("Title"), "Renamed");
  const closed = settings.close();
  expect(closed.reportType).toBe(config.reportType);
  expect(storedData(closed)).toEqual(storedData(config));
  expect(closed.fields.map((f) => ({ ...f, key: undefined }))).toEqual(
    config.fields.map((f) => ({ ...f, key: undefined })),
  );
});

const choice: FormConfig = {
  reportType: "flight",
  fields: [
    { id: "s", kind: "data", label: "Tila", key: "tila", input: "select", options: ["a", "b"] },
    { id: "h", kind: "event", field: "header" },
  ],
};

test("a saved dropdown stays a dropdown until the user changes it", () => {
  const settings = openSettings(choice);
  expect(settings.input("Answer type").value).toBe("Dropdown");
  expect(settings.stored()).toBe(choice);
  settings.chooseInput("Radio buttons");
  expect(settings.stored().fields[0]).toMatchObject({ input: "radio", options: ["a", "b"] });
  settings.chooseInput("Multiple choice");
  expect(settings.input("Shown as").value).toBe("Checkboxes");
  expect(settings.close().fields[0]).toMatchObject({
    key: "tila",
    input: "multiselect",
    options: ["a", "b"],
  });
});

test.each(["select", "radio", "multiselect"] as const)(
  "%s options accept Enter and pasted lists without empty or repeated ones",
  (inputType) => {
    const settings = openSettings({
      ...choice,
      fields: choice.fields.map((f) => (f.kind === "data" ? { ...f, input: inputType } : f)),
    });
    settings.open(0);
    settings.click((b) => b.textContent === "a, b");
    const input = document.querySelector<HTMLInputElement>('input[aria-label="New option"]')!;
    settings.type(input, "c, a, ,d");
    flushSync(() =>
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    expect(settings.stored().fields[0]).toMatchObject({ options: ["a", "b", "c", "d"] });
    settings.click(settings.byName("Remove b"));
    expect(settings.stored().fields[0]).toMatchObject({ options: ["a", "c", "d"] });
  },
);

test("a removed field comes back in its place with Undo", () => {
  const settings = openSettings(choice);
  settings.click(settings.byName("Remove Tila"));
  expect(settings.stored().fields.map((f) => f.id)).toEqual(["h"]);
  settings.click(settings.byText("Undo"));
  expect(settings.stored()).toEqual(choice);
});

test("arrow keys on a handle reorder the fields", () => {
  const settings = openSettings(choice);
  const handle = settings.rows()[0]!.querySelector("button")!;
  flushSync(() =>
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
  );
  expect(settings.stored().fields.map((f) => f.id)).toEqual(["h", "s"]);
});

test("a new field opens focused, and a used event field isn't offered again", () => {
  const settings = openSettings(choice);
  settings.addField("Event field");
  expect(settings.stored().fields[2]).toMatchObject({ kind: "event", field: "eventTime" });
  expect(document.activeElement).toBe(settings.input("Label", 2));
});

test("the report type is stored only after the warning is confirmed", async () => {
  const settings = openSettings(choice);
  settings.click(settings.byText("More options"));
  const input = () => settings.input("Report type");
  expect(input().readOnly).toBe(true);
  settings.click(settings.byText("Change report type"));
  settings.type(input(), "sortie");
  expect(settings.stored().reportType).toBe("flight");
  settings.click(settings.byText("Save"));
  await expect.poll(() => document.body.textContent).toContain("will not load in this form");
  expect(settings.stored().reportType).toBe("flight");
  settings.click(settings.byText("Change"));
  expect(settings.stored().reportType).toBe("sortie");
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

test("Coordinates can be set to MGRS, and back to latitude and longitude", () => {
  const settings = openSettings({
    reportType: "task",
    fields: [{ id: "p", kind: "event", field: "locationPoint" }],
  });
  const toggle = () => settings.input("Enter as MGRS");
  expect(toggle().checked).toBe(false);
  flushSync(() => toggle().click());
  expect(settings.stored().fields[0]).toMatchObject({ format: "mgrs" });
  flushSync(() => toggle().click());
  expect(settings.stored().fields[0]).toMatchObject({ format: undefined });
});

test("only a Coordinates field offers MGRS", () => {
  openSettings(unkeyed).open(0);
  expect([...document.querySelectorAll("label")].map((l) => l.textContent)).not.toContain(
    "Enter as MGRS",
  );
});
