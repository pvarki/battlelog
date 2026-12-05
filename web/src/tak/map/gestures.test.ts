import type { Map as MapLibreMap } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { applyGestures, keyAllowed } from "./gestures.ts";

const handler = () => {
  const state = { on: true, options: undefined as unknown, rotation: true };
  return {
    state,
    enable: (options?: unknown) => Object.assign(state, { on: true, options }),
    disable: () => Object.assign(state, { on: false }),
    enableRotation: () => Object.assign(state, { rotation: true }),
    disableRotation: () => Object.assign(state, { rotation: false }),
  };
};

const fakeMap = () => {
  const handlers = {
    dragPan: handler(),
    dragRotate: handler(),
    touchPitch: handler(),
    scrollZoom: handler(),
    touchZoomRotate: handler(),
    doubleClickZoom: handler(),
    boxZoom: handler(),
    keyboard: handler(),
  };
  const container = new EventTarget();
  const map = { ...handlers, getCanvasContainer: () => container } as unknown as MapLibreMap;
  const on = () => Object.fromEntries(Object.entries(handlers).map(([k, h]) => [k, h.state.on]));
  return { map, handlers, container, on };
};

describe("map gestures", () => {
  it("lets the arrow keys move and +/- zoom, each only when allowed", () => {
    expect(keyAllowed("ArrowUp", { move: false, zoom: true })).toBe(false);
    expect(keyAllowed("+", { move: false, zoom: true })).toBe(true);
    expect(keyAllowed("-", { move: true, zoom: false })).toBe(false);
    expect(keyAllowed("ArrowLeft", { move: true, zoom: false })).toBe(true);
    expect(keyAllowed("Escape", { move: false, zoom: false })).toBe(true);
  });

  it("zooms without moving about the centre, without turning or going to a place", () => {
    const { map, handlers, on } = fakeMap();
    applyGestures(map, { move: false, zoom: true });
    expect(on()).toMatchObject({
      dragPan: false,
      dragRotate: false,
      touchPitch: false,
      scrollZoom: true,
      touchZoomRotate: true,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: true,
    });
    expect(handlers.scrollZoom.state.options).toEqual({ around: "center" });
    expect(handlers.touchZoomRotate.state.options).toEqual({ around: "center" });
    expect(handlers.touchZoomRotate.state.rotation).toBe(false);
  });

  it("moves without zooming", () => {
    const { map, on } = fakeMap();
    applyGestures(map, { move: true, zoom: false });
    expect(on()).toMatchObject({
      dragPan: true,
      dragRotate: true,
      touchPitch: true,
      scrollZoom: false,
      touchZoomRotate: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: true,
    });
  });

  it("with both, zooms at the pointer as usual; with neither, takes no keys", () => {
    const both = fakeMap();
    applyGestures(both.map, { move: true, zoom: true });
    expect(Object.values(both.on()).every(Boolean)).toBe(true);
    expect(both.handlers.scrollZoom.state.options).toBeUndefined();
    expect(both.handlers.touchZoomRotate.state.rotation).toBe(true);
    const neither = fakeMap();
    applyGestures(neither.map, { move: false, zoom: false });
    expect(Object.values(neither.on()).some(Boolean)).toBe(false);
  });

  it("stops a refused key before MapLibre sees it, until undone", () => {
    const { map, container } = fakeMap();
    const undo = applyGestures(map, { move: true, zoom: false });
    let seen = 0;
    container.addEventListener("keydown", () => seen++);
    container.dispatchEvent(Object.assign(new Event("keydown"), { key: "+" }));
    container.dispatchEvent(Object.assign(new Event("keydown"), { key: "ArrowUp" }));
    expect(seen).toBe(1);
    undo();
    container.dispatchEvent(Object.assign(new Event("keydown"), { key: "+" }));
    expect(seen).toBe(2);
  });
});
