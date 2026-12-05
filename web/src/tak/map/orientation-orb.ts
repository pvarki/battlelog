import type { IControl, Map as MapLibreMap } from "maplibre-gl";
import { BALL, ballPaths } from "./orb-ball.ts";

/** A release this close to north (degrees) lands exactly on it. */
export const SNAP_DEG = 6;
/** Pointer travel (px) below which a press is a tap: north up. */
const TAP_PX = 4;
/** One arrow-key press turns the map this far; with Shift, a quarter. */
const KEY_STEP_DEG = 15;
/** One Page Up/Down press tilts the map this far. */
const KEY_TILT_DEG = 10;
/** Degrees of tilt per pixel of an up/down drag on the ball. */
const TILT_PER_PX = 1;
/** A release this close to level (degrees) lands exactly on it. */
export const SNAP_TILT_DEG = 6;

/** A bearing in MapLibre's range, (-180, 180]. */
export const normaliseBearing = (deg: number) => {
  const turned = (((deg % 360) + 360) % 360) as number;
  return turned > 180 ? turned - 360 : turned;
};

/** Screen angle (degrees clockwise from up) of `point` around `centre`. */
export const angleAround = (centre: { x: number; y: number }, point: { x: number; y: number }) =>
  (Math.atan2(point.x - centre.x, centre.y - point.y) * 180) / Math.PI;

/**
 * The bearing while the dial is dragged: the map turns with the finger, as a
 * dial would, so dragging clockwise turns north clockwise (bearing goes down).
 */
export const draggedBearing = (startBearing: number, startAngle: number, angle: number) =>
  normaliseBearing(startBearing - (angle - startAngle));

/** Where a released drag settles: north when it is nearly there. */
export const settledBearing = (bearing: number) =>
  Math.abs(normaliseBearing(bearing)) <= SNAP_DEG ? 0 : normaliseBearing(bearing);

/**
 * What a drag on the ball does, decided once it has moved past a tap: up or
 * down along the ball's middle (through its top, centre or bottom, where that
 * is not a turn around it) tilts the map, like rolling a ball away or back;
 * anything else turns it.
 */
export const dragKind = (
  centre: { x: number; y: number },
  radius: number,
  down: { x: number; y: number },
  now: { x: number; y: number },
): "tilt" | "turn" => {
  const dx = now.x - down.x;
  const dy = now.y - down.y;
  const alongMiddle = Math.abs(down.x - centre.x) <= radius * 0.4;
  return alongMiddle && Math.abs(dy) > 2 * Math.abs(dx) ? "tilt" : "turn";
};

/** The tilt while the ball is dragged: up tips the map further back, down levels it. */
export const draggedPitch = (startPitch: number, startY: number, y: number) =>
  Math.max(0, startPitch + (startY - y) * TILT_PER_PX);

/** Where a released tilt settles: level when it is nearly there. */
export const settledPitch = (pitch: number) => (pitch <= SNAP_TILT_DEG ? 0 : pitch);

/** What the ball says about the map, for assistive tech: where north is and any tilt. */
export const orientationText = (compass: number, tilt: number) =>
  (compass ? `North at ${compass}°` : "North up") + (tilt ? `, tilted ${tilt}°` : "");

let balls = 0;

/** The ball's SVG: the moving parts get their shapes in `show`. */
const ballSvg = () => {
  const id = `tak-orb-${++balls}`;
  const { cx, cy, r } = BALL;
  return (
    '<svg viewBox="0 0 40 40" aria-hidden="true">' +
    "<defs>" +
    `<clipPath id="${id}-clip"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>` +
    // Light from the top left, the rim falling off into shadow: a ball, not a disc.
    `<radialGradient id="${id}-shade" cx="0.38" cy="0.32" r="0.72">` +
    '<stop offset="0" class="tak-orb-light" stop-opacity="0.32"/>' +
    '<stop offset="0.45" class="tak-orb-light" stop-opacity="0"/>' +
    '<stop offset="0.85" class="tak-orb-shadow" stop-opacity="0.25"/>' +
    '<stop offset="1" class="tak-orb-shadow" stop-opacity="0.55"/>' +
    "</radialGradient>" +
    "</defs>" +
    `<g clip-path="url(#${id}-clip)">` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" class="tak-orb-face"/>` +
    '<path class="tak-orb-ground"/>' +
    '<path class="tak-orb-grid"/>' +
    '<path class="tak-orb-horizon"/>' +
    '<path class="tak-orb-tail"/>' +
    '<path class="tak-orb-needle"/>' +
    '<text class="tak-orb-n">N</text>' +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}-shade)"/>` +
    "</g>" +
    `<circle cx="${cx}" cy="${cy}" r="${r}" class="tak-orb-ring"/>` +
    "</svg>"
  );
};

/**
 * A compass ball in a corner of the map, the map's only compass (see
 * orb-ball.ts for how it is drawn). It shows both
 * the bearing and the tilt: right-drag or a two-finger drag can leave the map
 * turned and tilted, and nothing else on screen says so or puts it back. Drag
 * it around to turn the map, up or down through its middle to tilt it, tap it
 * (or Home) for north up and level; on the keyboard, the arrows turn and Page
 * Up/Down tilt.
 */
export class OrientationOrb implements IControl {
  private map: MapLibreMap | undefined;
  private readonly element = document.createElement("div");
  private readonly dial = document.createElement("button");

  constructor() {
    this.element.className = "maplibregl-ctrl tak-orb";
    this.dial.type = "button";
    this.dial.className = "tak-orb-dial";
    this.dial.setAttribute("role", "slider");
    this.dial.setAttribute("aria-label", "Map orientation");
    this.dial.setAttribute("aria-valuemin", "0");
    this.dial.setAttribute("aria-valuemax", "359");
    this.dial.title =
      "Drag around to turn the map · drag up or down through the middle to tilt it · tap for north up and level";
    this.dial.innerHTML = ballSvg();
    this.element.append(this.dial);
  }

  onAdd(map: MapLibreMap) {
    this.map = map;
    map.on("rotate", this.show);
    map.on("pitch", this.show);
    this.dial.addEventListener("pointerdown", this.press);
    this.dial.addEventListener("keydown", this.key);
    this.show();
    return this.element;
  }

  onRemove() {
    this.map?.off("rotate", this.show);
    this.map?.off("pitch", this.show);
    this.dial.removeEventListener("pointerdown", this.press);
    this.dial.removeEventListener("keydown", this.key);
    this.element.remove();
    this.map = undefined;
  }

  /** Off while the map is locked (a passive widget): the dial only shows the bearing and tilt. */
  setEnabled(enabled: boolean) {
    this.dial.disabled = !enabled;
  }

  private readonly show = () => {
    const bearing = this.map?.getBearing() ?? 0;
    const pitch = this.map?.getPitch() ?? 0;
    this.draw(bearing, pitch);
    const compass = Math.round((360 - bearing) % 360) % 360;
    const tilt = Math.round(pitch);
    this.dial.setAttribute("aria-valuenow", String(compass));
    this.dial.setAttribute("aria-valuetext", orientationText(compass, tilt));
    this.dial.toggleAttribute("data-askew", compass !== 0 || tilt !== 0);
  };

  private draw(bearing: number, pitch: number) {
    const paths = ballPaths(bearing, pitch);
    const part = (name: string) => this.dial.querySelector(`.tak-orb-${name}`);
    part("ground")?.setAttribute("d", paths.ground);
    part("grid")?.setAttribute("d", paths.grid);
    part("horizon")?.setAttribute("d", paths.horizon);
    part("needle")?.setAttribute("d", paths.north);
    part("tail")?.setAttribute("d", paths.tail);
    const n = part("n");
    n?.setAttribute("x", String(paths.label.x));
    n?.setAttribute("y", String(paths.label.y));
    n?.setAttribute("opacity", String(paths.label.opacity));
  }

  private readonly press = (down: PointerEvent) => {
    const map = this.map;
    if (!map || this.dial.disabled || down.button !== 0) return;
    down.preventDefault();
    this.dial.focus();
    this.dial.setPointerCapture(down.pointerId);
    const box = this.dial.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const start = { x: down.clientX, y: down.clientY };
    const startAngle = angleAround(centre, start);
    const startBearing = map.getBearing();
    const startPitch = map.getPitch();
    let kind: "tilt" | "turn" | undefined;
    let frame: number | undefined;
    let bearing = startBearing;
    let pitch = startPitch;

    const move = (e: PointerEvent) => {
      const at = { x: e.clientX, y: e.clientY };
      if (!kind && Math.hypot(at.x - start.x, at.y - start.y) < TAP_PX) return;
      kind ??= dragKind(centre, box.width / 2, start, at);
      if (kind === "tilt")
        pitch = Math.min(draggedPitch(startPitch, start.y, at.y), map.getMaxPitch());
      else bearing = draggedBearing(startBearing, startAngle, angleAround(centre, at));
      // Pointer events outpace the screen; move the map once per frame.
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        if (kind === "tilt") map.setPitch(pitch);
        else map.setBearing(bearing);
      });
    };
    const release = () => {
      this.dial.removeEventListener("pointermove", move);
      this.dial.removeEventListener("pointerup", release);
      this.dial.removeEventListener("pointercancel", release);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (!kind) map.resetNorthPitch();
      else if (kind === "tilt")
        map.easeTo({ pitch: settledPitch(pitch), duration: settledPitch(pitch) ? 0 : 150 });
      else if (settledBearing(bearing) === 0) map.resetNorth({ duration: 150 });
      else map.setBearing(bearing);
    };
    this.dial.addEventListener("pointermove", move);
    this.dial.addEventListener("pointerup", release);
    this.dial.addEventListener("pointercancel", release);
  };

  private readonly key = (e: KeyboardEvent) => {
    const map = this.map;
    if (!map || this.dial.disabled) return;
    const step = e.shiftKey ? 90 : KEY_STEP_DEG;
    const turn: Record<string, number> = {
      ArrowLeft: step,
      ArrowDown: step,
      ArrowRight: -step,
      ArrowUp: -step,
    };
    if (e.key === "Home" || e.key === "n" || e.key === "N") {
      e.preventDefault();
      map.resetNorthPitch();
      return;
    }
    const tilt: Record<string, number> = { PageUp: KEY_TILT_DEG, PageDown: -KEY_TILT_DEG };
    const tiltBy = tilt[e.key];
    if (tiltBy !== undefined) {
      e.preventDefault();
      e.stopPropagation();
      const to = Math.min(Math.max(0, map.getPitch() + tiltBy), map.getMaxPitch());
      map.easeTo({ pitch: to, duration: 150 });
      return;
    }
    const by = turn[e.key];
    if (by === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    map.rotateTo(normaliseBearing(map.getBearing() + by), { duration: 150 });
  };
}
