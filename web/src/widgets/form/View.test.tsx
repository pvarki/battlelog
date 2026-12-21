// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { answerPick, registerPicker } from "../../map-pick.ts";
import FormView from "./View.tsx";
import type { FormConfig } from "./widget.ts";

const navigate = vi.fn();
let selected: string | undefined;
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({ event: selected }), useNavigate: () => navigate }),
}));
vi.mock("../../tak/connect.ts", () => ({ useTakSession: vi.fn() }));

const config: FormConfig = {
  reportType: "report",
  allowEdit: true,
  fields: [
    { id: "h", kind: "event", field: "header" },
    { id: "p", kind: "event", field: "locationPoint" },
    { id: "i", kind: "data", input: "images", label: "Photos", options: [] },
  ],
};
const original = { eventId: "a", id: "v1", type: "form-report", header: "Original" };
const saved = { ...original, id: "v2", header: "First" };

const open = async (event?: typeof original) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  navigate.mockClear();
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  const unregister = registerPicker();
  onTestFinished(() => {
    act(() => root.unmount());
    node.remove();
    unregister();
    vi.unstubAllGlobals();
  });
  const select = async (row?: typeof original) => {
    selected = row?.eventId;
    if (row) request.mockResolvedValueOnce(Response.json(row));
    await act(async () =>
      root.render(
        <MantineProvider env="test">
          <FormView
            config={config}
            instanceId="form"
            editMode={false}
            onConfigure={vi.fn()}
            updateConfig={vi.fn()}
          />
        </MantineProvider>,
      ),
    );
  };
  await select(event);
  const delay = () => {
    let resolve!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>((r) => (resolve = r)));
    return (body: unknown, status = 200) =>
      act(async () => resolve(Response.json(body, { status })));
  };
  const header = () => node.querySelector("input")!;
  const type = (text: string) =>
    act(() => {
      const input = header();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const click = (label: string) =>
    act(() =>
      [...node.querySelectorAll("button")]
        .find((b) => b.textContent === label || b.getAttribute("aria-label") === label)!
        .click(),
    );
  const body = () => JSON.parse(String(request.mock.lastCall?.[1]?.body));
  const upload = () => {
    const uploaded = delay();
    const picker = node.querySelector<HTMLInputElement>("input[type=file][multiple]")!;
    Object.defineProperty(picker, "files", { value: [new File(["photo"], "a.png")] });
    act(() => {
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(node.textContent).toContain("Uploading");
    return uploaded;
  };
  const leave = () => act(() => root.render(null));
  return { node, select, delay, header, type, click, body, request, upload, leave };
};

test.each(["POST", "PATCH"])("typing during a %s survives and can be submitted", async (method) => {
  const editing = method === "PATCH";
  const submit = editing ? "Save changes" : "Submit";
  const form = await open(editing ? original : undefined);
  const finish = form.delay();
  form.type("First");
  form.click(submit);
  expect(form.request.mock.lastCall?.[1]?.method).toBe(method);
  expect(form.body().header).toBe("First");
  form.type("Second");
  await finish(saved, editing ? 200 : 201);
  expect(form.header().value).toBe("Second");
  expect(form.node.textContent).toContain(editing ? "Newer edits" : "next report");
  expect(navigate).not.toHaveBeenCalled();

  const finishAgain = form.delay();
  form.click(submit);
  expect(form.request.mock.lastCall?.[1]?.method).toBe(method);
  expect(form.body().header).toBe("Second");
  if (editing) expect(form.body().baseId).toBe(saved.id);
  await finishAgain({ ...saved, id: "v3", header: "Second" }, editing ? 200 : 201);
  expect(form.header().value).toBe("");
  expect(navigate).toHaveBeenCalledTimes(editing ? 1 : 0);
});

test.each(["before", "after"])(
  "a map pick answered %s the save completes stays in the form",
  async (when) => {
    const form = await open(original);
    const finish = form.delay();
    form.click("Save changes");
    form.click("Pick on map");
    if (when === "before") act(() => answerPick([24, 60]));
    await finish({ ...original, id: "v2" });
    if (when === "after") act(() => answerPick([24, 60]));
    expect(form.node.querySelector<HTMLInputElement>('[aria-label="Latitude"]')?.value).toBe("60");
  },
);

const imageId = "12345678-1234-4123-a123-123456789abc";

test("an upload started during a save can finish on the same event", async () => {
  const form = await open(original);
  const finish = form.delay();
  form.type("First");
  form.click("Save changes");
  const uploaded = form.upload();
  await finish(saved);
  await uploaded({ imageId });
  const finishAgain = form.delay();
  form.click("Save changes");
  expect(form.body()).toMatchObject({ baseId: saved.id, data: { photos: [{ imageId }] } });
  expect(form.body()).not.toHaveProperty("header");
  await finishAgain(saved);
});

test("loading another event discards outstanding picks, uploads and save responses", async () => {
  const form = await open(original);
  const finish = form.delay();
  form.type("First");
  form.click("Save changes");
  form.click("Pick on map");
  const uploaded = form.upload();
  await form.select({ ...original, eventId: "b", header: "Other" });
  form.click("Load");
  await finish(saved);
  await uploaded({ imageId });
  act(() => answerPick([24, 60]));
  expect(form.header().value).toBe("Other");
  expect(form.node.querySelector("img")).toBeNull();
  expect(form.node.querySelector<HTMLInputElement>('[aria-label="Latitude"]')?.value).toBe("");
  expect(form.node.textContent).not.toContain("Saved");
  expect(navigate).not.toHaveBeenCalled();
});

test("saving the current edit leaves the next selection intact", async () => {
  const form = await open(original);
  form.type("First");
  const finish = form.delay();
  form.click("Save changes");
  await form.select({ ...original, eventId: "b", header: "Other" });
  expect(form.node.textContent).toContain("Load it?");
  await finish(saved);
  expect(form.header().value).toBe("Other");
  expect(navigate).not.toHaveBeenCalled();
});

test("a save from a closed mobile form cannot clear the new selection", async () => {
  const form = await open(original);
  form.type("First");
  const finish = form.delay();
  form.click("Save changes");
  form.leave();
  await form.select({ ...original, eventId: "b", header: "Other" });
  await finish(saved);
  expect(form.header().value).toBe("Other");
  expect(navigate).not.toHaveBeenCalled();
});

test("a conflict reload cannot erase input typed while waiting for the latest version", async () => {
  const form = await open(original);
  const finish = form.delay();
  form.click("Save changes");
  const reload = form.delay();
  await finish({ error: "Concurrent update" }, 409);
  expect(form.request.mock.lastCall?.[1]?.method).toBe("GET");
  form.type("Second");
  await reload(saved);
  expect(form.header().value).toBe("Second");
  expect(form.node.textContent).toContain("Someone else changed this event");
});
