import type { Position } from "../cot.ts";
import { bearing } from "../geo.ts";
import { childNamed } from "../protocol/cot-event.ts";

/**
 * ATAK's tactical overlay on a rectangle (`<tog enabled>`): its first edge is
 * the front, the approach side. These pick which edge that is, turn the
 * rectangle, and switch the overlay.
 */

/** The corners listed from `front`, so that edge becomes the first one ATAK reads. */
export const withFront = <T>(corners: T[], front: number): T[] => {
  const k = ((front % corners.length) + corners.length) % corners.length;
  return [...corners.slice(k), ...corners.slice(0, k)];
};

const COMPASS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
];

const centreOf = (points: Position[]): Position => {
  const sum = points.reduce(([x, y], [lon, lat]) => [x + lon, y + lat], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
};

/** Which way the first edge faces, e.g. "south-east". */
export const frontFacing = (corners: Position[]): string => {
  const [a, b] = corners as [Position, Position];
  const middle: Position = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return COMPASS[Math.round(bearing(centreOf(corners), middle) / 45) % 8] as string;
};

/** The corners turned `degrees` clockwise about their centre, in their order. */
export const rotated = (corners: Position[], degrees: number): Position[] => {
  const [cLon, cLat] = centreOf(corners);
  const k = Math.cos((cLat * Math.PI) / 180);
  const t = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(t), Math.sin(t)];
  return corners.map(([lon, lat]) => {
    const [x, y] = [(lon - cLon) * k, lat - cLat];
    return [cLon + (x * cos + y * sin) / k, cLat - x * sin + y * cos];
  });
};

/** Whether the rectangle's edges run north–south and east–west, give or take half a degree. */
export const isNorthAligned = (corners: Position[]) =>
  corners.every((corner, i) => {
    const off = bearing(corner, corners[(i + 1) % corners.length] as Position) % 90;
    return off < 0.5 || off > 89.5;
  });

/** Switches the overlay in a rectangle's detail; ATAK writes `<tog>` either way once it is set. */
export const setTacticalOverlay = (detail: Element, on: boolean) => {
  const tog = childNamed(detail, "tog");
  if (!tog && !on) return;
  const el = tog ?? detail.appendChild(detail.ownerDocument.createElementNS(null, "tog"));
  el.setAttribute("enabled", on ? "1" : "0");
};

/** Lists the rectangle's corner links from `front`, the way `withFront` orders corners. */
export const setFront = (detail: Element, front: number) => {
  const links = Array.from(detail.children).filter(
    (el) => el.tagName === "link" && el.hasAttribute("point"),
  );
  if (links.length !== 4 || front % 4 === 0) return;
  const slot = detail.ownerDocument.createComment("");
  detail.insertBefore(slot, links[0] as Element);
  for (const link of withFront(links, front)) detail.insertBefore(link, slot);
  slot.remove();
};
