// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import type { RuleInput } from "@server/routes/rules/rules.apiSchema.ts";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { MOBILE_QUERY } from "../viewport.ts";
import { RuleManager } from "./RuleManager.tsx";

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((c) => c());
  vi.unstubAllGlobals();
});

const target = (over: Partial<RuleInput["targets"][number]>) => ({
  reference: "drone",
  targetType: "form-drone",
  field: "status",
  eligible: ["free"],
  active: "busy",
  released: "free",
  completed: "charging",
  exclusive: true,
  ...over,
});
/** No `valueType`, per-item values that differ, and a second type nothing defines. */
const stored: RuleInput = {
  name: "Reserve drone",
  sourceType: "form-task",
  field: "state",
  active: "flying",
  completed: "reported",
  enabled: false,
  targets: [
    target({ eligible: ["spare", "free"] }),
    target({
      reference: "gear.battery",
      targetType: "custom-battery",
      field: "a.level",
      eligible: [],
      completed: "empty",
      exclusive: false,
      released: "",
      valueType: "text",
    }),
  ],
};

const select = (label: string, options: string[]) => ({
  id: label,
  kind: "data",
  label,
  input: "select",
  options,
});
const views = [
  {
    isTemplate: false,
    widgets: [
      {
        id: "1",
        type: "form",
        config: {
          title: "Tasks",
          reportType: "task",
          fields: [
            select("State", ["planned", "flying", "reported"]),
            {
              id: "d",
              kind: "data",
              label: "Drone",
              input: "event",
              options: [],
              eventSelect: { types: "form-drone" },
            },
          ],
        },
      },
      {
        id: "2",
        type: "form",
        // Holds none of the stored values but one, as after the form was edited.
        config: { title: "Drones", reportType: "drone", fields: [select("Status", ["free"])] },
      },
    ],
  },
];

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const open = async (
  rule: RuleInput,
  dashboards: unknown = views,
  previewCount = 0,
  events: unknown[] = [],
) => {
  const saved = { ...rule, id: "r1", version: "v1", held: { reservations: 2, events: 1 } };
  const posted: { id?: string; preview: boolean; rule: RuleInput }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body));
    if (url.includes("/dashboards")) return json(dashboards);
    if (url.includes("/events?")) return json(events);
    if (url.includes("/event-rules")) {
      if (init?.method !== "POST") return json({ canManage: true, rules: [saved] });
      if (typeof init.body !== "string") throw new Error("Expected JSON string request body");
      const body = JSON.parse(init.body);
      posted.push(body);
      return json({ count: previewCount, rule: saved });
    }
    return json([]);
  });
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  flushSync(() =>
    root.render(
      <MantineProvider env="test">
        <RuleManager>{(show) => <button onClick={show}>Open</button>}</RuleManager>
      </MantineProvider>,
    ),
  );
  cleanups.push(() => {
    root.unmount();
    node.remove();
  });
  const find = <T extends Element>(selector: string, text?: string) =>
    [...document.querySelectorAll<T & HTMLElement>(selector)].find(
      (e) => text === undefined || e.textContent === text,
    );
  const press = async (el: HTMLElement | undefined) => {
    expect(el).toBeDefined();
    flushSync(() => el!.click());
    await flush();
    await flush();
  };
  const button = (text: string) => find<HTMLButtonElement>("button", text);
  const blank = (name: string) => find<HTMLButtonElement>(`button[aria-label^="${name}:"]`);
  /** Closed lists stay in the document, so only the visible one is looked in. */
  const choose = async (name: string, option: string) => {
    await press(blank(name));
    const shown = [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(
      (o) => o.textContent === option && !o.closest('[style*="display: none"]'),
    );
    expect(shown).toHaveLength(1);
    await press(shown[0]);
  };
  await press(button("Open"));
  const pickRule = async () => {
    await press(find<HTMLInputElement>("input"));
    await press(find('[role="option"]', saved.name));
  };
  return { posted, press, button, blank, choose, pickRule, find };
};

test.each([
  ["with form definitions", views],
  ["without any", []],
])("an existing rule opens and saves unchanged %s", async (_, dashboards) => {
  const ui = await open(stored, dashboards);
  await ui.pickRule();
  await ui.press(ui.button("Save rule"));
  expect(ui.posted).toEqual([{ id: "r1", version: "v1", preview: false, rule: stored }]);
  // Equal values would pass with a key added as undefined or a list reordered; the text wouldn't.
  expect(JSON.stringify(ui.posted[0]!.rule.targets)).toBe(JSON.stringify(stored.targets));
});

test.each([
  { lists: 1, expected: "1 active task matches now." },
  { lists: 499, expected: "1 or more active tasks match now." },
])(
  "the live rule count ignores $lists lists containing the trigger value",
  async ({ lists, expected }) => {
    const ui = await open(stored, views, 0, [
      { data: { state: "flying" } },
      ...Array.from({ length: lists }, () => ({ data: { state: ["flying", "reported"] } })),
    ]);
    await ui.pickRule();
    await expect.poll(() => document.body.textContent).toContain(expected);
  },
);

test("an unchanged enabled rule saves without a preview", async () => {
  const enabled = { ...stored, enabled: true };
  const ui = await open(enabled);
  await ui.pickRule();
  expect(document.body.textContent).toContain("2 active reservations held by 1 task.");
  await ui.press(ui.button("Save changes"));
  expect(ui.posted).toEqual([{ id: "r1", version: "v1", preview: false, rule: enabled }]);
});

test("a change to an enabled rule that affects tasks is previewed before it is saved", async () => {
  const ui = await open({ ...stored, enabled: true }, views, 2);
  await ui.pickRule();
  await ui.choose("Trigger value", "planned");
  await ui.press(ui.button("Save changes"));
  expect(ui.posted.map((p) => p.preview)).toEqual([true]);
  expect(document.body.textContent).toContain("2 active tasks are affected.");
  await ui.press(ui.button("Save changes"));
  expect(ui.posted.map((p) => p.preview)).toEqual([true, false]);
  expect(ui.posted[1]!.rule.active).toBe("planned");
});

test("enabling goes through a preview even when nothing matches", async () => {
  const ui = await open(stored);
  await ui.pickRule();
  await ui.press(ui.button("Preview"));
  expect(ui.posted[0]).toMatchObject({ preview: true, rule: { enabled: true } });
  await ui.press(ui.button("Enable rule"));
  expect(ui.posted[1]).toMatchObject({ preview: false, rule: { enabled: true } });
});

test("a new rule is filled left to right from the form definitions", async () => {
  const ui = await open(stored);
  expect(ui.button("Save rule")?.disabled).toBe(true);
  expect(ui.blank("Watched field")?.disabled).toBe(true);
  await ui.choose("Form", "Tasks");
  await ui.choose("Watched field", "State");
  await ui.choose("Trigger value", "flying");
  await ui.choose("Item 1", "Drone");
  await ui.choose("New value of Drone", "free");
  await ui.choose("Value on release", "free");
  const name = [...document.querySelectorAll("label")].find((l) => l.textContent === "Rule name")!;
  const input = document.getElementById(name.htmlFor) as HTMLInputElement;
  const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  flushSync(() => {
    valueDescriptor?.set?.call(input, "New");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await ui.press(ui.button("Save rule"));
  expect(ui.posted).toEqual([
    {
      preview: false,
      rule: {
        name: "New",
        sourceType: "form-task",
        field: "state",
        active: "flying",
        completed: "",
        enabled: false,
        targets: [target({ eligible: [], active: "free", completed: "" })],
      },
    },
  ]);
});

test("a narrow screen says where to edit, and the draft is there when it widens", async () => {
  let narrow = false;
  const listeners = new Set<(e: { matches: boolean }) => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    get matches() {
      return query === MOBILE_QUERY && narrow;
    },
    addEventListener: (_: string, f: (e: { matches: boolean }) => void) =>
      query === MOBILE_QUERY && listeners.add(f),
    removeEventListener: (_: string, f: (e: { matches: boolean }) => void) => listeners.delete(f),
  }));
  const resize = (next: boolean) => {
    narrow = next;
    flushSync(() => listeners.forEach((f) => f({ matches: next })));
  };
  const ui = await open(stored);
  await ui.choose("Form", "Tasks");
  resize(true);
  expect(document.body.textContent).toContain("Event rules are edited on a wider screen.");
  expect(ui.blank("Form")).toBeUndefined();
  expect(ui.button("Save rule")).toBeUndefined();
  resize(false);
  expect(ui.blank("Form")?.textContent).toBe("Tasks");
});
