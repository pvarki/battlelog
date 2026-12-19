import { BULLSEYE_TYPE, type Position, RANGE_RINGS_TYPE, type TakItem } from "../cot.ts";
import type { NorthRef } from "../north.ts";
import type { NewBullseye, NewRangeRings, RingsAnchor } from "./new-items.ts";

export type RingsKind = "rings" | "bullseye";

/** What the range rings or bullseye card sets; the bullseye-only fields are ignored for rings. */
export type RingsLook = {
  name: string;
  /** #rrggbb */
  color: string;
  /** Rings; a bullseye's split its radius evenly, its edge being the last. */
  count: number;
  /** Metres from the centre to the first ring, and between rings. */
  spacing: number;
  /** The bullseye's radius in metres. */
  radius: number;
  mils: boolean;
  edgeToCenter: boolean;
  /** Each ring's radius written on it. */
  labelsOn: boolean;
  /** Centred on the item and moving with it, rather than left where it was. */
  follow: boolean;
};

export const MAX_RINGS = 20;

export const defaultRingsLook = (name: string, kind: RingsKind = "rings"): RingsLook => ({
  name,
  color: "#ffff00",
  count: kind === "rings" ? 3 : 2,
  spacing: 500,
  radius: 1000,
  mils: false,
  edgeToCenter: false,
  labelsOn: true,
  follow: true,
});

export const typeOfKind = (kind: RingsKind) =>
  kind === "rings" ? RANGE_RINGS_TYPE : BULLSEYE_TYPE;

/** The look `existing` rings or bullseye were drawn with, so the card opens on them. */
export const lookOf = (existing: TakItem): RingsLook => {
  const base = defaultRingsLook(existing.callsign ?? "", existing.bullseye ? "bullseye" : "rings");
  const color = existing.stroke?.color ?? base.color;
  const follow = !!existing.anchorUid;
  if (existing.bullseye) {
    const { radius, mils, edgeToCenter, rings } = existing.bullseye;
    return { ...base, color, follow, radius, mils, edgeToCenter, count: rings?.count ?? 0 };
  }
  const radii = existing.rangeRings ?? [];
  return {
    ...base,
    color,
    follow,
    count: radii.length || base.count,
    spacing: radii[0] ?? base.spacing,
    labelsOn: existing.labelsOn !== false,
  };
};

export const isValidLook = (kind: RingsKind, look: RingsLook) =>
  !!look.name.trim() &&
  (kind === "bullseye" ? look.radius > 0 && look.count >= 0 : look.spacing > 0 && look.count >= 1);

/** What the card's look writes: range rings, or a bullseye whose rings split its radius. */
export const ringsInput = (
  kind: RingsKind,
  look: RingsLook,
  centre: Position,
  northRef: NorthRef,
  anchor: RingsAnchor | undefined,
): ({ kind: "rings" } & NewRangeRings) | ({ kind: "bullseye" } & NewBullseye) => {
  const placed = {
    centre,
    name: look.name,
    color: look.color,
    remarks: "",
    anchor: look.follow ? anchor : undefined,
  };
  if (kind === "rings")
    return {
      kind,
      ...placed,
      spacing: look.spacing,
      count: look.count,
      labelsOn: look.labelsOn,
    };
  return {
    kind,
    ...placed,
    radius: look.radius,
    mils: look.mils,
    edgeToCenter: look.edgeToCenter,
    rings: look.count > 0 ? { spacing: look.radius / look.count, count: look.count } : undefined,
    northRef,
  };
};

const GAP = 24;
const MARGIN = 8;

/**
 * Where a card `size` goes beside the map point `at`, in the map's pixels: to
 * its right, else its left, kept inside the map.
 */
export const cardPlacement = (
  [x, y]: [number, number],
  [width, height]: [number, number],
  [mapWidth, mapHeight]: [number, number],
): { left: number; top: number } => {
  const right = x + GAP;
  const left = right + width + MARGIN <= mapWidth ? right : x - GAP - width;
  const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max - MARGIN));
  return {
    left: clamp(left, mapWidth - width),
    top: clamp(y - height / 2, mapHeight - height),
  };
};

/** A point that range rings or a bullseye can be put on: not rings or a bullseye itself. */
export const canHaveRings = (item: TakItem) =>
  item.geometry.type === "Point" && !item.ellipse && !item.rangeRings && !item.bullseye;
