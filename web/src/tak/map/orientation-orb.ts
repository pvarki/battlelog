import type { IControl, Map as MapLibreMap } from "maplibre-gl";

/** A release this close to north (degrees) lands exactly on it. */
export const SNAP_DEG = 6;
/** Pointer travel (px) below which a press is a tap: north up. */
const TAP_PX = 4;
/** One arrow-key press turns the map this far; with Shift, a quarter. */
const KEY_STEP_DEG = 15;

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

const NEEDLE =
  '<svg viewBox="0 0 40 40" aria-hidden="true">' +
  '<circle cx="20" cy="20" r="18.5" class="tak-orb-ring"/>' +
  '<path d="M20 5 L25 20 L15 20 Z" class="tak-orb-north"/>' +
  '<path d="M20 35 L25 20 L15 20 Z" class="tak-orb-south"/>' +
  '<text x="20" y="4.2" class="tak-orb-n">N</text>' +
  "</svg>";

/**
 * A compass ball in a corner of the map: drag it around to turn the map, tap
 * it for north up, or use the arrow keys on it. Right-drag and the small
 * compass button do the same, but are hard to find and to hit on a touch screen.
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
    this.dial.title = "Drag around to turn the map · tap for north up · arrow keys turn it";
    this.dial.innerHTML = NEEDLE;
    this.element.append(this.dial);
  }

  onAdd(map: MapLibreMap) {
    this.map = map;
    map.on("rotate", this.show);
    this.dial.addEventListener("pointerdown", this.press);
    this.dial.addEventListener("keydown", this.key);
    this.show();
    return this.element;
  }

  onRemove() {
    this.map?.off("rotate", this.show);
    this.dial.removeEventListener("pointerdown", this.press);
    this.dial.removeEventListener("keydown", this.key);
    this.element.remove();
    this.map = undefined;
  }

  /** Off while the map is locked (a passive widget): the dial only shows the bearing. */
  setEnabled(enabled: boolean) {
    this.dial.disabled = !enabled;
  }

  private readonly show = () => {
    const bearing = this.map?.getBearing() ?? 0;
    const svg = this.dial.firstElementChild as SVGElement | null;
    if (svg) svg.style.transform = `rotate(${-bearing}deg)`;
    const compass = Math.round((360 - bearing) % 360) % 360;
    this.dial.setAttribute("aria-valuenow", String(compass));
    this.dial.setAttribute("aria-valuetext", compass ? `North at ${compass}°` : "North up");
    this.dial.toggleAttribute("data-rotated", compass !== 0);
  };

  private readonly press = (down: PointerEvent) => {
    const map = this.map;
    if (!map || this.dial.disabled || down.button !== 0) return;
    down.preventDefault();
    this.dial.focus();
    this.dial.setPointerCapture(down.pointerId);
    const box = this.dial.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const startAngle = angleAround(centre, { x: down.clientX, y: down.clientY });
    const startBearing = map.getBearing();
    let dragged = false;
    let frame: number | undefined;
    let target = startBearing;

    const move = (e: PointerEvent) => {
      if (!dragged && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < TAP_PX)
        return;
      dragged = true;
      target = draggedBearing(
        startBearing,
        startAngle,
        angleAround(centre, { x: e.clientX, y: e.clientY }),
      );
      // Pointer events outpace the screen; turn the map once per frame.
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        map.setBearing(target);
      });
    };
    const release = () => {
      this.dial.removeEventListener("pointermove", move);
      this.dial.removeEventListener("pointerup", release);
      this.dial.removeEventListener("pointercancel", release);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (!dragged) map.resetNorth();
      else if (settledBearing(target) === 0) map.resetNorth({ duration: 150 });
      else map.setBearing(target);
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
      map.resetNorth();
      return;
    }
    const by = turn[e.key];
    if (by === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    map.rotateTo(normaliseBearing(map.getBearing() + by), { duration: 150 });
  };
}
