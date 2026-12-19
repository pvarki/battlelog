import { formatAge } from "../time.ts";
import type { TakItem } from "./cot.ts";

const MINUTE = 60_000;

/**
 * While TAK is unreachable, points on the map carry their age in their name,
 * so a last known position reads as one. Ages count in whole minutes, as the
 * map redraws them once a minute.
 */
export const withAges = (items: TakItem[], now: number): TakItem[] =>
  items.map((item) =>
    item.callsign && item.geometry.type === "Point"
      ? { ...item, callsign: `${item.callsign} · ${formatAge(Math.max(MINUTE, now - item.time))}` }
      : item,
  );
