// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const answer = (body: unknown, status = 200) =>
  vi.fn<(url: string) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );

// The flag is kept for the page, so each test loads the module afresh.
const fresh = async () => {
  vi.resetModules();
  return import("./opendefence-plugins.ts");
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test("the flag is what /me says", async () => {
  vi.stubGlobal("fetch", answer({ callsign: "A1", opendefencePlugins: false }));
  expect(await (await fresh()).loadOpendefencePlugins()).toBe(false);
  vi.stubGlobal("fetch", answer({ callsign: null, opendefencePlugins: true }));
  expect(await (await fresh()).loadOpendefencePlugins()).toBe(true);
});

test("the server is asked once per page", async () => {
  const fetchMock = answer({ callsign: null, opendefencePlugins: true });
  vi.stubGlobal("fetch", fetchMock);
  const { loadOpendefencePlugins } = await fresh();
  await Promise.all([loadOpendefencePlugins(), loadOpendefencePlugins()]);
  await loadOpendefencePlugins();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("a failed ask is made again by the next caller", async () => {
  const { loadOpendefencePlugins } = await fresh();
  vi.stubGlobal("fetch", answer({}, 500));
  await expect(loadOpendefencePlugins()).rejects.toThrow(/500/);
  vi.stubGlobal("fetch", answer({ callsign: null, opendefencePlugins: true }));
  expect(await loadOpendefencePlugins()).toBe(true);
});

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
});

test("the hook says nothing until the server has, and nothing when it can't", async () => {
  const { useOpendefencePlugins } = await fresh();
  const seen: (boolean | undefined)[] = [];
  const Probe = () => {
    seen.push(useOpendefencePlugins());
    return null;
  };
  vi.stubGlobal("fetch", answer({}, 500));
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await act(async () => {});
  expect(seen.every((on) => on === undefined)).toBe(true);
});

test("the hook gives the flag once the server has said", async () => {
  const { useOpendefencePlugins } = await fresh();
  let latest: boolean | undefined;
  const Probe = () => {
    latest = useOpendefencePlugins();
    return null;
  };
  vi.stubGlobal("fetch", answer({ callsign: null, opendefencePlugins: true }));
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await vi.waitFor(() => expect(latest).toBe(true));
});

test("after a failed ask the hook asks again when the window regains focus", async () => {
  const { useOpendefencePlugins } = await fresh();
  let latest: boolean | undefined;
  const Probe = () => {
    latest = useOpendefencePlugins();
    return null;
  };
  vi.stubGlobal("fetch", answer({}, 500));
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await act(async () => {});
  expect(latest).toBeUndefined();
  vi.stubGlobal("fetch", answer({ callsign: null, opendefencePlugins: true }));
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await vi.waitFor(() => expect(latest).toBe(true));
});

test("a window that regains focus does not ask again once the server has said", async () => {
  const { useOpendefencePlugins } = await fresh();
  let latest: boolean | undefined;
  const Probe = () => {
    latest = useOpendefencePlugins();
    return null;
  };
  const fetchMock = answer({ callsign: null, opendefencePlugins: false });
  vi.stubGlobal("fetch", fetchMock);
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await vi.waitFor(() => expect(latest).toBe(false));
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("a hook that has gone no longer listens for focus", async () => {
  const { useOpendefencePlugins } = await fresh();
  const Probe = () => {
    useOpendefencePlugins();
    return null;
  };
  vi.stubGlobal("fetch", answer({}, 500));
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await act(async () => {});
  await act(async () => root?.unmount());
  root = undefined;
  const again = answer({ callsign: null, opendefencePlugins: true });
  vi.stubGlobal("fetch", again);
  window.dispatchEvent(new Event("focus"));
  expect(again).not.toHaveBeenCalled();
});
