import type { Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";

type Point = { x: number; y: number };

/** Where the ring's place `slot` of `count` sits from its centre, clockwise from the top. */
export const ringPlace = (slot: number, count: number, radius: number): Point => {
  const angle = (2 * Math.PI * slot) / count;
  return { x: Math.round(radius * Math.sin(angle)), y: -Math.round(radius * Math.cos(angle)) || 0 };
};

/** How far to pan the map so a ring of `reach` around `at` fits inside it; zero when it does. */
export const panToFit = (at: Point, size: { width: number; height: number }, reach: number) => {
  const shift = (v: number, max: number) =>
    max < 2 * reach ? 0 : v < reach ? v - reach : v > max - reach ? v - (max - reach) : 0;
  return { x: shift(at.x, size.width), y: shift(at.y, size.height) };
};

/** The next place in a ring that holds an action, stepping `by` (±1) and wrapping. */
export const nextFilled = (filled: readonly boolean[], from: number, by: 1 | -1) => {
  for (let i = 1; i <= filled.length; i++) {
    const at = (from + by * i + filled.length) % filled.length;
    if (filled[at]) return at;
  }
  return from;
};

const LONG_PRESS_MS = 500;
// A finger drifts while held; more than this and it's a pan.
const SLOP_PX = 10;

/**
 * Right-click, or holding a finger still on a touch screen, calls `onPress`
 * where it happened. The tap that ends a long press is eaten, so it doesn't
 * also select. Returns the teardown.
 */
export const followMenuPress = (
  map: MapLibreMap,
  onPress: (point: Point, lngLat: [number, number]) => void,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: Point | undefined;
  let pressed = false;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const press = (point: Point) => {
    const { lng, lat } = map.unproject([point.x, point.y]);
    onPress({ x: point.x, y: point.y }, [lng, lat]);
  };
  const onContextMenu = (e: MapMouseEvent) => {
    e.originalEvent.preventDefault();
    // A held finger fires this too on Android; the timer below already answered it.
    if (start) return;
    press(e.point);
  };
  const canvas = map.getCanvasContainer();
  const offset = (t: Touch): Point => {
    const box = canvas.getBoundingClientRect();
    return { x: t.clientX - box.left, y: t.clientY - box.top };
  };
  const onTouchStart = (e: TouchEvent) => {
    cancel();
    pressed = false;
    const touch = e.touches[0];
    if (!map.dragPan.isEnabled() || e.touches.length !== 1 || !touch) return (start = undefined);
    const at = offset(touch);
    start = at;
    timer = setTimeout(() => {
      pressed = true;
      press(at);
    }, LONG_PRESS_MS);
  };
  const onTouchMove = (e: TouchEvent) => {
    const touch = e.touches[0];
    if (!start || !touch) return cancel();
    const at = offset(touch);
    if (Math.hypot(at.x - start.x, at.y - start.y) > SLOP_PX) cancel();
  };
  const onTouchEnd = () => {
    cancel();
    // Cleared after the click the release makes, so that click can still see it.
    setTimeout(() => (start = undefined), 0);
  };
  const eatClick = (e: MouseEvent) => {
    if (!pressed) return;
    pressed = false;
    e.stopPropagation();
  };
  map.on("contextmenu", onContextMenu);
  canvas.addEventListener("touchstart", onTouchStart, { passive: true });
  canvas.addEventListener("touchmove", onTouchMove, { passive: true });
  canvas.addEventListener("touchend", onTouchEnd);
  canvas.addEventListener("touchcancel", onTouchEnd);
  canvas.addEventListener("click", eatClick, { capture: true });
  return () => {
    cancel();
    map.off("contextmenu", onContextMenu);
    canvas.removeEventListener("touchstart", onTouchStart);
    canvas.removeEventListener("touchmove", onTouchMove);
    canvas.removeEventListener("touchend", onTouchEnd);
    canvas.removeEventListener("touchcancel", onTouchEnd);
    canvas.removeEventListener("click", eatClick, { capture: true });
  };
};
