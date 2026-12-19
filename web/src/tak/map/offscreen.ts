import type { Position, TakItem } from "../cot.ts";
import { distance } from "../geo.ts";
import { activeEmergencies, anchorOf, hasPosition } from "../items.ts";

/** ATAK's `offscreen_indicator_dist_threshold` default: nothing farther from the map centre gets one. */
export const OFFSCREEN_RANGE_M = 10_000;

/**
 * Who gets an edge indicator, as ATAK picks them: my team's members and alerts
 * within reach of the map centre, and the Bloodhound target wherever it is.
 */
export const indicatorTargets = ({
  items,
  team,
  selfUid,
  houndUid,
  centre,
  now,
}: {
  items: TakItem[];
  team: string;
  selfUid: string;
  houndUid: string | undefined;
  centre: Position;
  now: number;
}): TakItem[] => {
  const alerts = new Set(activeEmergencies(items, now).map((i) => i.uid));
  return items.filter((i) => {
    if (!hasPosition(i) || i.uid === selfUid) return false;
    if (i.uid === houndUid) return true;
    const wanted = alerts.has(i.uid) || i.team === team;
    return wanted && distance(centre, anchorOf(i)) <= OFFSCREEN_RANGE_M;
  });
};

export type Inset = { top: number; right: number; bottom: number; left: number };

/**
 * Where on the edge of a `width`×`height` view, kept `inset` in from it, the
 * line from the view's centre to screen point `point` crosses; undefined while
 * the point is in view. `angle` is the way to it, degrees clockwise from up.
 */
export const edgePoint = (
  [px, py]: [number, number],
  width: number,
  height: number,
  inset: Inset,
): { x: number; y: number; angle: number } | undefined => {
  if (px >= 0 && px <= width && py >= 0 && py <= height) return undefined;
  const cx = width / 2;
  const cy = height / 2;
  const dx = px - cx;
  const dy = py - cy;
  const reachX = dx > 0 ? width - inset.right - cx : cx - inset.left;
  const reachY = dy > 0 ? height - inset.bottom - cy : cy - inset.top;
  const scale = Math.min(
    dx === 0 ? Infinity : reachX / Math.abs(dx),
    dy === 0 ? Infinity : reachY / Math.abs(dy),
  );
  const angle = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  return { x: cx + dx * scale, y: cy + dy * scale, angle };
};

/** Height of one indicator label, and the most a label's width is taken to be when spreading them. */
const ROW = 24;
const WIDE = 160;

/**
 * Moves labels that would cover one another toward the middle of the view,
 * one row at a time, so near-together targets stay readable.
 */
export const spread = <T extends { x: number; y: number }>(labels: T[], height: number): T[] => {
  const placed: T[] = [];
  for (const label of labels) {
    const down = label.y < height / 2 ? 1 : -1;
    let y = label.y;
    while (placed.some((p) => Math.abs(p.x - label.x) < WIDE && Math.abs(p.y - y) < ROW))
      y += down * ROW;
    placed.push({ ...label, y });
  }
  return placed;
};
