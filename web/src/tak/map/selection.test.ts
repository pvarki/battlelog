// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import type { Position, TakItem } from "../cot.ts";
import { useItemHover } from "./selection.ts";

test("a stationary pointer loses the callsign when a contact withdraws its position", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const close = vi.fn();
  let hover!: ReturnType<typeof useItemHover>;
  const Picture = ({ at }: { at: Position }) => {
    hover = useItemHover([
      {
        uid: "alpha",
        type: "a-f-G-U-C",
        time: 1000,
        stale: 121000,
        geometry: { type: "Point", coordinates: at },
        event: {} as TakItem["event"],
      },
    ]);
    return null;
  };
  const report = (at: Position) => act(async () => root.render(createElement(Picture, { at })));
  try {
    await report([25, 61]);
    expect(hover("alpha", close)?.uid).toBe("alpha");
    await report([25, 61]);
    expect(close).not.toHaveBeenCalled();
    await report([0, 0]);
    expect(close).toHaveBeenCalledOnce();
    // The old icon may still be pickable while MapLibre redraws the layer.
    expect(hover("alpha", close)).toBeUndefined();
    await report([25, 62]);
    expect(hover("alpha", close)?.uid).toBe("alpha");
    // A manual fallback can replace GPS directly, without a no-fix report.
    await report([26, 62]);
    expect(close).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
