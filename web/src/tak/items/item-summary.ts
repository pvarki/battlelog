import { formatAge } from "../../time.ts";
import type { Position, TakItem } from "../cot.ts";
import { routeOf } from "../drawing/route.ts";
import { bearing, distance } from "../geo.ts";
import { anchorOf, describeType, hasPosition } from "../items.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";

/** "TAK user · Cyan · Team Lead", or the type in words for anything else. */
export const typeLine = (item: TakItem) => {
  const route = routeOf(item);
  // A corridor's height is BattleLog's own (`hgt`): phones don't show it.
  const height = item.corridor?.hgt === undefined ? undefined : `${item.corridor.hgt} m`;
  return [describeType(item), item.team, item.role, route?.method, route?.direction, height]
    .filter(Boolean)
    .join(" · ");
};

/** "20 min ago · 2.4 km · 328°M": how old, then how far and which way from me. */
export const headerFacts = (
  item: TakItem,
  now: number,
  from: Position | undefined,
  units: Units,
) => {
  const age = `${formatAge(now - item.time)} ago`;
  const route = routeOf(item);
  if (route) {
    const count = route.checkpoints.length;
    return `${age} · ${count} checkpoint${count === 1 ? "" : "s"} · ${formatRange(route.length, units.distance)}`;
  }
  if (!from || !hasPosition(item)) return age;
  const at = anchorOf(item);
  return `${age} · ${formatRange(distance(from, at), units.distance)} · ${formatBearingIn(bearing(from, at), units, from)}`;
};

/** When the item goes stale, or how long it has been. */
export const staleText = (item: TakItem, now: number) =>
  item.stale >= now
    ? `stale in ${formatAge(item.stale - now)}`
    : `stale for ${formatAge(now - item.stale)}`;
