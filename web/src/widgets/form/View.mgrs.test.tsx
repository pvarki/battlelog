// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../api.ts";
import { answerPick } from "../../map-pick.ts";
import { mgrsAt, readMgrs } from "../../tak/mgrs.ts";
import FormView from "./View.tsx";
import type { FormConfig } from "./widget.ts";

vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({}), useNavigate: () => vi.fn() }),
}));
vi.mock("../../api.ts", () => ({ api: { events: { $post: vi.fn() } } }));
vi.mock("../../events/live-events.ts", () => ({ useLiveEvents: vi.fn() }));
vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));
vi.mock("../../tak/session.ts", () => ({ useTakItems: () => [] }));
// The pick modal's map; the test answers the pick itself.
vi.mock("../../tak/TakMapView.tsx", () => ({ TakMapView: () => null }));

const config: FormConfig = {
  reportType: "flight-task",
  fields: [
    { id: "h", kind: "event", field: "header" },
    { id: "k", kind: "event", field: "locationPoint", label: "Koordinaatit", format: "mgrs" },
  ],
};

let unmount: () => void = () => {};
afterEach(() => unmount());
beforeEach(() => {
  vi.mocked(api.events.$post).mockReset();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const render = async () => {
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  await act(async () =>
    root.render(
      <MantineProvider env="test">
        <FormView
          config={config}
          instanceId="w"
          editMode={false}
          updateConfig={() => {}}
          onConfigure={() => {}}
        />
      </MantineProvider>,
    ),
  );
  unmount = () => {
    act(() => root.unmount());
    node.remove();
  };
  const input = () => {
    const label = [...document.querySelectorAll("label")].find(
      (l) => l.textContent === "Koordinaatit",
    );
    return document.getElementById(label!.htmlFor) as HTMLInputElement;
  };
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.getAttribute("aria-label") === name || b.textContent === name,
    )!;
  return {
    input,
    button,
    click: (el: HTMLElement) => act(async () => el.click()),
    type: (value: string) =>
      act(async () => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setValue.call(input(), value);
        input().dispatchEvent(new Event("input", { bubbles: true }));
      }),
    text: () => document.body.textContent ?? "",
  };
};

test("a map pick fills the field with the point's MGRS", async () => {
  const view = await render();
  await view.click(view.button("Pick on map"));
  expect(view.button("Pick on map").getAttribute("aria-pressed")).toBe("true");
  // No map on screen: the pick opens one in a modal.
  expect(view.text()).toContain("Pick a location");
  await act(async () => answerPick([24.94, 60.17]));
  const expected = mgrsAt({ lat: 60.17, lng: 24.94 });
  expect(expected).toMatch(/^35VLG \d{5} \d{5}$/); // 1 m, as typed MGRS is normalised
  expect(view.input().value).toBe(expected);
  expect(view.button("Pick on map").getAttribute("aria-pressed")).toBe("false");
});

test("text that isn't MGRS is refused; a reference is sent as its point", async () => {
  vi.mocked(api.events.$post).mockResolvedValue({
    ok: true,
    status: 201,
    json: async () => ({ eventId: "e1", header: "flight-task" }),
  } as never);
  const view = await render();
  await view.type("sillan pohjoispää");
  await view.click(view.button("Submit"));
  expect(api.events.$post).not.toHaveBeenCalled();
  expect(view.text()).toContain("Invalid MGRS: Koordinaatit");
  expect(view.input().getAttribute("aria-invalid")).toBe("true");
  // Typing clears the mark.
  await view.type("35v lg 85432 72291");
  expect(view.input().getAttribute("aria-invalid")).not.toBe("true");
  await view.click(view.button("Submit"));
  expect(vi.mocked(api.events.$post).mock.calls[0]?.[0]).toMatchObject({
    json: { locationPoint: readMgrs("35VLG 85432 72291")!.point },
  });
});
