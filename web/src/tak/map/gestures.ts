import type { Map as MapLibreMap } from "maplibre-gl";

/** What a viewer may do to the map by hand. Code (following, selections) moves it either way. */
export type Gestures = {
  /** Drag it, turn it and tilt it. */
  move: boolean;
  /** Scroll, pinch and the +/- keys. */
  zoom: boolean;
};

const ZOOM_KEYS = new Set(["+", "=", "-", "_"]);
const MOVE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/** Whether MapLibre's keyboard handler, which does both, may have this key. */
export const keyAllowed = (key: string, { move, zoom }: Gestures) =>
  ZOOM_KEYS.has(key) ? zoom : MOVE_KEYS.has(key) ? move : true;

type Toggle = { enable(): void; disable(): void };
const toggle = (handler: Toggle, on: boolean) => (on ? handler.enable() : handler.disable());

/**
 * Turns MapLibre's own gestures on and off to match. Zooming without moving
 * keeps to the centre, as zooming at the pointer would slide the map off what
 * it was fixed on; the box and double-click zooms go to a place, so they need
 * both. Returns the undo for the key filter it puts in front of MapLibre's.
 */
export const applyGestures = (map: MapLibreMap, gestures: Gestures) => {
  const { move, zoom } = gestures;
  toggle(map.dragPan, move);
  toggle(map.dragRotate, move);
  toggle(map.touchPitch, move);
  if (zoom) {
    const around = move ? undefined : ({ around: "center" } as const);
    map.scrollZoom.enable(around);
    map.touchZoomRotate.enable(around);
    if (move) map.touchZoomRotate.enableRotation();
    else map.touchZoomRotate.disableRotation();
  } else {
    map.scrollZoom.disable();
    map.touchZoomRotate.disable();
  }
  toggle(map.doubleClickZoom, move && zoom);
  toggle(map.boxZoom, move && zoom);
  toggle(map.keyboard, move || zoom);

  // MapLibre listens on the canvas container; a capture listener there runs first.
  const filter = (e: KeyboardEvent) => {
    if (!keyAllowed(e.key, gestures)) e.stopImmediatePropagation();
  };
  const container = map.getCanvasContainer();
  container.addEventListener("keydown", filter, { capture: true });
  return () => container.removeEventListener("keydown", filter, { capture: true });
};
