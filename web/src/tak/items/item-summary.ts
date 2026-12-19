import { formatAge } from "../../time.ts";
import type { Position, TakItem } from "../cot.ts";
import { bearing, distance, formatDistance } from "../geo.ts";
import { anchorOf, describeType, hasPosition } from "../items.ts";
import { formatDegrees, type NorthRef } from "../north.ts";

/** "TAK user · Cyan · Team Lead", or the type in words for anything else. */
export const typeLine = (item: TakItem) =>
  [describeType(item), item.team, item.role].filter(Boolean).join(" · ");

/** "20 min ago · 2.4 km · 328°M": how old, then how far and which way from me. */
export const headerFacts = (
  item: TakItem,
  now: number,
  from: Position | undefined,
  northRef: NorthRef,
) => {
  const age = `${formatAge(now - item.time)} ago`;
  if (!from || !hasPosition(item)) return age;
  const at = anchorOf(item);
  return `${age} · ${formatDistance(distance(from, at))} · ${formatDegrees(bearing(from, at), northRef, from)}`;
};

/** When the item goes stale, or how long it has been. */
export const staleText = (item: TakItem, now: number) =>
  item.stale >= now
    ? `stale in ${formatAge(item.stale - now)}`
    : `stale for ${formatAge(now - item.stale)}`;
