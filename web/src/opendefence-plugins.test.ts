// @vitest-environment happy-dom
import { notifications } from "@mantine/notifications";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CotEvent } from "./tak/protocol/cot-event.ts";

const mocks = vi.hoisted(() => ({ sendCot: vi.fn<(event: CotEvent) => boolean>(() => true) }));
vi.mock("./tak/session.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tak/session.ts")>()),
  sendCot: mocks.sendCot,
}));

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
  mocks.sendCot.mockClear();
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

test("the hook says nothing until the server has, and null when it can't be asked", async () => {
  const { useOpendefencePlugins } = await fresh();
  const seen: (boolean | null | undefined)[] = [];
  const Probe = () => {
    seen.push(useOpendefencePlugins());
    return null;
  };
  vi.stubGlobal("fetch", answer({}, 500));
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await act(async () => {});
  expect(seen[0]).toBeUndefined();
  expect(seen.at(-1)).toBeNull();
  expect(seen).not.toContain(false);
});

test("the hook gives the flag once the server has said", async () => {
  const { useOpendefencePlugins } = await fresh();
  let latest: boolean | null | undefined;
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
  let latest: boolean | null | undefined;
  const Probe = () => {
    latest = useOpendefencePlugins();
    return null;
  };
  vi.stubGlobal("fetch", answer({}, 500));
  root = createRoot(document.createElement("div"));
  await act(async () => root?.render(createElement(Probe)));
  await act(async () => {});
  expect(latest).toBeNull();
  vi.stubGlobal("fetch", answer({ callsign: null, opendefencePlugins: true }));
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await vi.waitFor(() => expect(latest).toBe(true));
});

test("a window that regains focus does not ask again once the server has said", async () => {
  const { useOpendefencePlugins } = await fresh();
  let latest: boolean | null | undefined;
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

// TAK is on another origin and a browser hides its Date header, so the server's time is /me's.
const meAt = (serverTime: number | undefined) =>
  vi.fn<(url: string) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify({ callsign: null, opendefencePlugins: true }), {
        headers: {
          "content-type": "application/json",
          ...(serverTime === undefined ? {} : { Date: new Date(serverTime).toUTCString() }),
        },
      }),
  );

/** What an area write came to, with /me answering as `me`: whether it reached the connection, and what it said. */
const areaWrite = async (me: ReturnType<typeof meAt>) => {
  const { loadOpendefencePlugins } = await fresh();
  vi.stubGlobal("fetch", me);
  await loadOpendefencePlugins();
  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
  const { publish } = await import("./tak/commands.ts");
  const shown = vi.spyOn(notifications, "show");
  const at = Date.now();
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const sent = publish({
    uid: `uavops.cor.${"0".repeat(32)}`,
    type: "u-d-f",
    how: "h-g-i-g-o",
    time: at,
    start: at,
    stale: at + 86_400_000,
    lat: 60.4,
    lon: 22.2,
    hae: 9999999,
    ce: 9999999,
    le: 9999999,
    detail: "",
  });
  await vi.advanceTimersByTimeAsync(5_000);
  await sent;
  vi.useRealTimers();
  const said = shown.mock.calls.map(([n]) => n.message);
  shown.mockRestore();
  return { sent: mocks.sendCot.mock.calls.length > 0, said };
};

test("an area write is refused when /me's Date header puts this computer 50 minutes off", async () => {
  expect(await areaWrite(meAt(Date.now() + 50 * 60_000))).toEqual({
    sent: false,
    said: [expect.stringMatching(/clock is 50 min behind BattleOps's server/)],
  });
  expect(await areaWrite(meAt(Date.now() - 50 * 60_000))).toEqual({
    sent: false,
    said: [expect.stringMatching(/clock is 50 min ahead of BattleOps's server/)],
  });
});

test("an area write is refused when /me gives no time", async () => {
  expect(await areaWrite(meAt(undefined))).toEqual({
    sent: false,
    said: [expect.stringMatching(/server hasn't given its time yet/)],
  });
});

test("an area write goes out when /me's time is within five minutes of this computer's", async () => {
  expect(await areaWrite(meAt(Date.now() + 4 * 60_000))).toEqual({ sent: true, said: [] });
});
