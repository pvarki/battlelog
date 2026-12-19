// @vitest-environment happy-dom
import type { Map as MapLibreMap } from "maplibre-gl";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { useOwnPosition } from "./useOwnPosition.ts";

vi.mock("../session.ts", () => ({}));
vi.mock("maplibre-gl", () => ({
  Marker: class {
    constructor(private options: { element: HTMLElement }) {}
    setLngLat() {
      return this;
    }
    setRotation() {
      return this;
    }
    addTo() {
      document.body.append(this.options.element);
      return this;
    }
    remove() {
      this.options.element.remove();
    }
  },
}));

test("a lost GPS fix stays visible locally until recovery or permission revocation", async () => {
  const watch = vi.fn<Geolocation["watchPosition"]>().mockReturnValue(1);
  vi.stubGlobal("navigator", { geolocation: { watchPosition: watch, clearWatch: vi.fn() } });
  const map = {} as MapLibreMap;
  let state: ReturnType<typeof useOwnPosition>;
  const Holder = () => {
    state = useOwnPosition(map, undefined, { watch: true });
    return null;
  };
  const root = createRoot(document.createElement("div"));
  const marker = () => document.querySelector<HTMLElement>(".tak-self-marker");
  try {
    root.render(createElement(Holder));
    await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
    const [success, fail] = watch.mock.calls[0]!;
    const gps = (longitude: number) =>
      success({
        coords: { longitude, latitude: 61, accuracy: 5 },
        timestamp: Date.now(),
      } as GeolocationPosition);
    const lose = (code: number) =>
      fail?.({ code, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    state!.placeManually([23, 61]);
    await vi.waitFor(() => expect(marker()?.title).toBe("Manual position"));
    state!.placeManually(undefined);
    gps(24);
    await vi.waitFor(() => expect(marker()?.title).toBe(""));
    lose(2);
    await vi.waitFor(() => expect(marker()?.title).toBe("Last known position"));
    expect(state!.fix).toBeUndefined();
    gps(25);
    await vi.waitFor(() => expect(marker()?.title).toBe(""));
    expect(state!.fix?.position).toEqual([25, 61]);
    lose(1);
    await vi.waitFor(() => expect(marker()).toBeNull());
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});
