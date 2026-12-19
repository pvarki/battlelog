// @vitest-environment happy-dom
import type { Map as MapLibreMap } from "maplibre-gl";
import { expect, test } from "vitest";
import { bearingLabel, setTilted } from "./camera.ts";
import { followCameraGestures, wheelAction } from "./gestures.ts";
test("Firefox pixel scroll pans both axes, pinch zooms, Option orbits, wheel ticks zoom", () => {
  const event = { deltaMode: 0, deltaX: 0, deltaY: 12, ctrlKey: false, altKey: false };
  expect(wheelAction(event)).toBe("pan");
  expect(wheelAction({ ...event, deltaX: 7, deltaY: 0 })).toBe("pan");
  expect(wheelAction({ ...event, ctrlKey: true })).toBe("pinch");
  expect(wheelAction({ ...event, altKey: true })).toBe("orbit");
  expect(wheelAction({ ...event, deltaMode: 1 })).toBe("wheel");
  expect(wheelAction({ ...event, deltaY: -100 })).toBe("wheel");
});

test("Option orbits even on large pixel ticks and line wheels", () => {
  const event = { deltaMode: 0, deltaX: 0, deltaY: 100, ctrlKey: false, altKey: true };
  expect(wheelAction(event)).toBe("orbit");
  expect(wheelAction({ ...event, deltaMode: 1 })).toBe("orbit");
});

test("camera bearings wrap at north and each map keeps its own last pitch", () => {
  expect(bearingLabel(-1)).toBe("359°");
  expect(bearingLabel(-0.2)).toBe("000°");
  const camera = (initial: number) => {
    let pitch = initial;
    const container = document.createElement("div");
    return {
      getPitch: () => pitch,
      getContainer: () => container,
      stop: () => {},
      touchPitch: { enable: () => {}, disable: () => {} },
      setMaxPitch: (max: number) => {
        pitch = Math.min(pitch, max);
      },
      easeTo: (next: { pitch: number }) => {
        pitch = next.pitch;
      },
    } as unknown as MapLibreMap;
  };
  const first = camera(71),
    second = camera(0);
  setTilted(first, false);
  expect(first.getPitch()).toBe(0);
  setTilted(second, true);
  expect(second.getPitch()).toBe(45);
  setTilted(first, true);
  expect(first.getPitch()).toBe(60);
});

test("orbit waits for a drag, keeps the map centre and leaves the next click usable", () => {
  const canvas = document.createElement("div");
  const dragged = { current: false };
  const moves: unknown[] = [];
  const map = {
    getCanvasContainer: () => canvas,

    getBearing: () => 0,
    getPitch: () => 55,
    getMaxPitch: () => 60,
    jumpTo: (opts: unknown) => moves.push(opts),
  } as unknown as MapLibreMap;
  const stop = followCameraGestures(map, dragged);
  const press = () =>
    canvas.dispatchEvent(new MouseEvent("mousedown", { button: 2, clientX: 10, clientY: 100 }));
  const move = (x: number, y: number) =>
    window.dispatchEvent(new MouseEvent("mousemove", { buttons: 2, clientX: x, clientY: y }));
  press();
  move(12, 101);
  expect(moves).toHaveLength(0);
  move(30, 80);
  window.dispatchEvent(new MouseEvent("mouseup", { button: 2 }));
  expect(dragged.current).toBe(true);
  expect(moves).toEqual([{ bearing: 10, pitch: 60 }]);
  press();
  expect(dragged.current).toBe(false);
  stop();
  press();
  move(30, 80);
  expect(moves).toHaveLength(1);
});

test("2D allows bearing only and 3D tilt never uses the distant horizon as a pivot", () => {
  const canvas = document.createElement("div");
  const moves: unknown[] = [];
  let maxPitch = 0;
  const map = {
    getCanvasContainer: () => canvas,
    getMaxPitch: () => maxPitch,
    getPitch: () => 0,
    getBearing: () => 30,
    jumpTo: (opts: unknown) => moves.push(opts),
  } as unknown as MapLibreMap;
  const stop = followCameraGestures(map, { current: false });
  const tilt = (deltaX: number) =>
    canvas.dispatchEvent(
      // happy-dom's WheelEvent omits mouse modifiers.
      Object.assign(new WheelEvent("wheel", { deltaY: -300, deltaX }), {
        altKey: true,
        clientY: 1,
      }),
    );
  tilt(0);
  expect(moves).toHaveLength(0);
  tilt(10);
  maxPitch = 60;
  tilt(0);
  expect(moves).toEqual([
    { pitch: 0, bearing: 33 },
    { pitch: 60, bearing: 30 },
  ]);
  stop();
});
