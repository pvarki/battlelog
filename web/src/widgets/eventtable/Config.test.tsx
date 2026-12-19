// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import EventTableConfigForm from "./Config.tsx";
import descriptor, { type EventTableConfig } from "./widget.ts";

const form = {
  title: "Droonimalli",
  reportType: "drone",
  fields: [
    { id: "m", kind: "data", key: "mode", label: "Muoto", input: "select", options: ["a", "b"] },
  ],
};

vi.mock("../../api.ts", () => {
  const json = async () => [
    { isTemplate: false, widgets: [{ id: "f", type: "form", config: form }] },
  ];
  return {
    api: { events: { $get: async () => ({ ok: true, json: async () => [] }) } },
    dashboardsApi: { dashboards: { $get: async () => ({ ok: true, json }) } },
  };
});

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const openSettings = async (initial: EventTableConfig) => {
  let stored = initial;
  let changes = 0;
  const Harness = () => {
    const [config, setConfig] = useState(initial);
    return (
      <EventTableConfigForm
        config={config}
        onChange={(next) => {
          changes++;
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
  const press = (el: HTMLElement) => flushSync(() => el.click());
  const buttons = () => [...document.querySelectorAll<HTMLElement>("button")];
  const click = (text: string) =>
    press(buttons().find((b) => b.textContent === text || b.getAttribute("aria-label") === text)!);
  const input = (label: string): HTMLInputElement => {
    const found = [...node.querySelectorAll("label")].find((l) => l.textContent === label);
    return document.getElementById(found!.htmlFor) as HTMLInputElement;
  };
  await expect.poll(() => input("Show events from").disabled).toBe(false);
  return {
    node,
    click,
    press,
    input,
    stored: () => stored,
    changes: () => changes,
  };
};

/** Every event table a shipped template holds, tabs included. */
const templateTables = (): [string, EventTableConfig][] => {
  const files = import.meta.glob<unknown>("../../../../server/templates/*.json", {
    eager: true,
    import: "default",
  });
  const found: [string, EventTableConfig][] = [];
  const walk = (name: string, value: unknown) => {
    if (typeof value !== "object" || value === null) return;
    const { type, config } = value as { type?: unknown; config?: unknown };
    if (type === "eventtable" && config) {
      found.push([name, descriptor.configSchema.parse(config)]);
    }
    Object.values(value).forEach((v) => walk(name, v));
  };
  Object.entries(files).forEach(([path, file]) => walk(path.split("/").pop()!, file));
  return found;
};

const existing: [string, EventTableConfig][] = [
  [
    "a hand-built table",
    descriptor.configSchema.parse({
      types: "drone, vehicle",
      sortBy: "gone",
      columns: [
        { id: "h", source: "header" },
        { id: "s", field: "status", kind: "choice", defaultFilter: { values: ["ready"] } },
        { id: "n", field: "n", kind: "count", defaultFilter: { min: "2" }, width: 90 },
      ],
    }),
  ],
  ...templateTables(),
];

test.each(existing)("%s: looking through the settings rewrites nothing", async (_, config) => {
  const settings = await openSettings(config);
  for (const row of [...settings.node.querySelectorAll<HTMLElement>("[data-sortable]")]) {
    const closed = row.querySelector<HTMLElement>('button[aria-expanded="false"]');
    if (!closed) continue;
    settings.press(closed);
    settings.click("Advanced");
  }
  settings.click("Add");
  settings.click("Back");
  settings.click("More options");
  settings.click("Back");
  expect(settings.changes()).toBe(0);
});

test("several types show as Custom", async () => {
  const settings = await openSettings(existing[0]![1]);
  expect(settings.input("Show events from").value).toBe("Custom");
});

test("a table is set up from a form without typing", async () => {
  const settings = await openSettings(descriptor.defaultConfig);
  settings.press(settings.input("Show events from"));
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === "Droonimalli (form)",
  )!;
  settings.press(option);
  expect(settings.stored().types).toBe("form-drone");

  settings.click("Add");
  const box = [...document.querySelectorAll<HTMLLabelElement>("label")].find((l) =>
    l.textContent!.startsWith("Muoto"),
  )!;
  settings.press(box);
  settings.click("Add column");
  expect(settings.stored().columns.at(-1)).toMatchObject({
    label: "Muoto",
    source: "data",
    field: "mode",
    kind: "choice",
    options: [{ value: "a" }, { value: "b" }],
  });
  expect(descriptor.configSchema.safeParse(settings.stored()).success).toBe(true);
});

test("a column of a field the form dropped is kept and marked", async () => {
  const settings = await openSettings(
    descriptor.configSchema.parse({ types: "form-drone", columns: [{ id: "o", field: "old" }] }),
  );
  expect(settings.node.textContent).toContain("Not in the form any more");
});
