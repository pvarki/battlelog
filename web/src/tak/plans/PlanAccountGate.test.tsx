// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { verifiedCallsign } from "../identity.ts";
import { PlanAccountGate } from "./PlanAccountGate.tsx";

vi.mock("../identity.ts", () => ({ verifiedCallsign: vi.fn() }));
vi.mock("@mantine/core", () => ({ Text: "span" }));

test("resume replaces the canvas after verification and retains its workspace", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  let allocations = 0;
  const Canvas = () => {
    const [instance] = useState(() => ++allocations);
    return <b>{instance}</b>;
  };
  const Workspace = ({ canvasKey }: { canvasKey: number }) => (
    <section>
      <Canvas key={canvasKey} />
    </section>
  );
  vi.mocked(verifiedCallsign).mockResolvedValue("Synthetic");
  try {
    await act(async () => {
      root.render(<PlanAccountGate>{(_, key) => <Workspace canvasKey={key} />}</PlanAccountGate>);
    });
    const workspace = host.querySelector("section");
    expect(host.querySelector("b")?.textContent).toBe("1");
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(host.querySelector("b")?.textContent).toBe("1");
    let resolveVerification!: (identity: string) => void;
    const verification = new Promise<string>((resolve) => {
      resolveVerification = resolve;
    });
    vi.mocked(verifiedCallsign).mockReturnValueOnce(verification);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(host.querySelector('[role="status"]')).toBeTruthy();
    await act(async () => {
      resolveVerification("Synthetic");
    });
    expect(host.querySelector("section")).toBe(workspace);
    expect(host.querySelector("b")?.textContent).toBe("2");
    vi.mocked(verifiedCallsign).mockResolvedValue(null);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(host.querySelector("section")).toBeNull();
  } finally {
    await act(async () => {
      root.unmount();
    });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
