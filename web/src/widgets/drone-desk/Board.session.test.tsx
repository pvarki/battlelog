// @vitest-environment happy-dom
// The board with every hook real: what it asks for over the network, and that it opens no TAK session.
import { MantineProvider } from "@mantine/core";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { Board } from "./Board.tsx";

// What would open a session: the module that holds it, and the socket it opens.
const session = vi.hoisted(() => ({ connectLoaded: false, sockets: 0 }));
vi.mock("../../tak/connect.ts", () => {
  session.connectLoaded = true;
  return { useTakSession: () => {} };
});
vi.mock("../../tak/identity.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tak/identity.ts")>()),
  useCallsign: () => "Alpha 1",
}));

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

test("the board asks for the unit list with a plain request and opens no TAK session", async () => {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request) => {
      asked.push(typeof url === "string" ? url : url instanceof URL ? url.href : url.url);
      return new Response("", { status: 404 });
    }),
  );
  vi.stubGlobal(
    "WebSocket",
    class {
      constructor() {
        session.sockets++;
      }
    },
  );

  const container = document.createElement("div");
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(MantineProvider, null, createElement(Board)));
  });
  await vi.waitFor(() => {
    expect(asked.some((url) => url.includes("/odmain-setup?"))).toBe(true);
    expect(asked.some((url) => url.includes("/Marti/api/missions"))).toBe(true);
  });

  const setup = asked.find((url) => url.includes("/odmain-setup?")) ?? "";
  expect(new URL(setup).pathname).toBe("/Marti/api/device/profile/tool/odmain-setup");
  expect(new URL(setup).searchParams.get("clientUid")).toBe("BattleLog-Alpha 1");
  expect(session.connectLoaded).toBe(false);
  expect(session.sockets).toBe(0);
  expect(asked.some((url) => url.includes("takproto"))).toBe(false);
});
