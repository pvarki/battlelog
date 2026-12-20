import type { Map as MapLibreMap } from "maplibre-gl";

export const DRAG_THRESHOLD = 5;

// WheelEvent has no device ID. Leave line/page wheels and common discrete pixel ticks to MapLibre.
export const wheelAction = (
  e: Pick<WheelEvent, "ctrlKey" | "deltaMode" | "deltaX" | "deltaY" | "altKey">,
) => {
  if (e.ctrlKey) return "pinch";
  if (e.altKey) return "orbit";
  const y = Math.abs(e.deltaY);
  if (
    e.deltaMode !== 0 ||
    (!e.deltaX && y > 0 && (y % 100 === 0 || y % 120 === 0 || y % 4.000244140625 === 0))
  )
    return "wheel";
  return "pan";
};

export const followCameraGestures = (map: MapLibreMap, dragged: { current: boolean }) => {
  const canvas = map.getCanvasContainer();
  const pivot = (e: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    const at = map.unproject([x, y]);
    // Above the horizon the pointer has no ground point.
    const screen = map.project(at);
    return Math.hypot(screen.x - x, screen.y - y) < 2 ? at : map.getCenter();
  };
  // Tilting around a point near the horizon can move the camera hundreds of kilometres.
  const orbit = (dx: number, dy: number, originalEvent: Event) => {
    const pitch = Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() + dy));
    if (!dx && pitch === map.getPitch()) return;
    map.jumpTo({ bearing: map.getBearing() + dx, pitch }, { originalEvent });
  };

  let drag: { x: number; y: number; button: number } | undefined;
  const reset = () => {
    dragged.current = false;
  };
  const down = (e: MouseEvent) => {
    reset();
    if (e.shiftKey && e.button === 0) return;
    if (e.button !== 1 && e.button !== 2 && !(e.button === 0 && e.ctrlKey)) return;
    if (e.button === 1) e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, button: e.button };
  };
  const move = (e: MouseEvent) => {
    if (!drag) return;
    const mask = drag.button === 1 ? 4 : drag.button === 2 ? 2 : 1;
    if (!(e.buttons & mask)) {
      drag = undefined;
      return;
    }
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!dragged.current && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    dragged.current = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    orbit(dx * 0.5, -dy * 0.4, e);
  };
  const end = () => {
    drag = undefined;
  };
  const wheel = (e: WheelEvent) => {
    const action = wheelAction(e);
    if (action === "wheel" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const event = { originalEvent: e };
    const factor = e.deltaMode === 1 ? 16 : 1;
    if (action === "pinch") {
      map.easeTo(
        { around: pivot(e), zoom: map.getZoom() - (e.deltaY * factor) / 100, duration: 0 },
        event,
      );
    } else if (action === "orbit") {
      orbit(e.deltaX * factor * 0.3, -e.deltaY * factor * 0.25, e);
    } else if (map.dragPan.isEnabled()) {
      map.panBy([e.deltaX, e.deltaY], { duration: 0 }, event);
    }
  };

  // WebKit exposes trackpad twist and pinch together. Touchscreens already use MapLibre.
  let twist:
    | { rotation: number; zoom: number; bearing: number; at: ReturnType<typeof pivot> }
    | undefined;
  const gesture = (event: Event) => {
    const e = event as MouseEvent & { rotation: number; scale: number };
    if (e.type === "gestureend") {
      twist = undefined;
      return;
    }
    if (e.type === "gesturestart") {
      if (navigator.maxTouchPoints > 0) return;
      twist = {
        rotation: e.rotation,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        at: pivot(e),
      };
    }
    if (!twist || !Number.isFinite(e.rotation) || !(e.scale > 0)) return;
    e.preventDefault();
    map.easeTo(
      {
        around: twist.at,
        bearing: twist.bearing - (e.rotation - twist.rotation),
        zoom: twist.zoom + Math.log2(e.scale),
        duration: 0,
      },
      { originalEvent: e },
    );
  };
  const listeners = new AbortController();
  const { signal } = listeners;
  canvas.addEventListener("wheel", wheel, { passive: false, capture: true, signal });
  canvas.addEventListener("mousedown", down, { signal, capture: true });
  canvas.addEventListener("touchstart", reset, { signal, passive: true });
  window.addEventListener("mousemove", move, { signal });
  window.addEventListener("mouseup", end, { signal });
  window.addEventListener("blur", end, { signal });
  for (const name of ["gesturestart", "gesturechange", "gestureend"])
    canvas.addEventListener(name, gesture, { passive: false, signal });
  return () => {
    listeners.abort();
    reset();
  };
};
