// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import type { TakConnection } from "./session.ts";
import { TakIndicator } from "./TakIndicator.tsx";

let status = { connection: "connecting" as TakConnection, everConnected: false };
vi.mock("./identity.ts", () => ({ useCallsign: () => "Test" }));
vi.mock("./session.ts", () => ({ useTakStatus: () => status }));
vi.mock("@mantine/notifications", () => ({ notifications: { show: vi.fn() } }));

test("only recovery from a previously live connection announces reconnection", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = async (connection: TakConnection, everConnected: boolean, label: string) => {
    status = { connection, everConnected };
    root.render(createElement(MantineProvider, { children: createElement(TakIndicator) }));
    await vi.waitFor(() =>
      expect(host.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe(
        "Test: " + label,
      ),
    );
  };
  try {
    await show("down", false, "TAK disconnected");
    await show("connecting", false, "TAK connecting");
    await show("live", true, "TAK live");
    expect(notifications.show).not.toHaveBeenCalled();
    await show("down", true, "TAK disconnected");
    await show("connecting", true, "TAK connecting");
    await show("live", true, "TAK live");
    await vi.waitFor(() => expect(notifications.show).toHaveBeenCalledOnce());
  } finally {
    root.unmount();
  }
});
