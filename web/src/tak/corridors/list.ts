import { formatClockHhmm, formatDate, formatShortDateHhmm } from "../../time.ts";
import type { TakItem } from "../cot.ts";
import {
  type Corridor,
  type CorridorState,
  type CorridorType,
  nextChange,
  stateAt,
} from "../protocol/corridor-card.ts";
import { browserZone } from "./draft.ts";
import { newerCopy } from "./held.ts";

export type CorridorRow = { item: TakItem; corridor: Corridor; state: CorridorState; note: string };

export type CorridorFilter = { type?: CorridorType; unit?: string };

/** The drawer's groups, in the order it shows them. */
export const CORRIDOR_STATES: CorridorState[] = ["open", "closed", "upcoming", "ended"];

// As the plugin: an ended corridor stays listed this long after it ended.
const KEEP_ENDED_S = 7 * 86_400;

const sameDay = (aS: number, bS: number) => formatDate(aS * 1000) === formatDate(bS * 1000);

/** "1405" on today's date, "30.10. 1405" on any other, in this browser's zone: as the phones write a time. */
export const clockOrDate = (atS: number, nowS: number) =>
  sameDay(atS, nowS) ? formatClockHhmm(atS * 1000) : formatShortDateHhmm(atS * 1000);

/**
 * A validity window as the phones write it: "1400 to 1800" once it has begun today, with the date when it
 * begins on another day or has not begun, and with both dates when it ends on another day than it begins.
 */
const windowText = (c: Corridor, nowS: number) => {
  const [from, to] = [c.t0 * 1000, c.t1 * 1000];
  if (!sameDay(c.t0, c.t1)) return `${formatShortDateHhmm(from)} to ${formatShortDateHhmm(to)}`;
  if (c.t0 <= nowS && sameDay(c.t0, nowS))
    return `${formatClockHhmm(from)} to ${formatClockHhmm(to)}`;
  return `${formatShortDateHhmm(from)} to ${formatClockHhmm(to)}`;
};

/** The phone's state line for a corridor (UAVOps's Words.corridorState), in this browser's times. */
const noteOf = (c: Corridor, state: CorridorState, nowS: number, zone: string) => {
  // Times are this browser's; daily hours in another zone would read as if they were in it.
  const suffix = c.daily && c.daily.zone !== zone ? ` (${zone})` : "";
  switch (state) {
    case "ended":
      return `Ended ${clockOrDate(c.t1, nowS)}${suffix}`;
    case "closed": {
      const next = nextChange(c, nowS) ?? c.t1 + 1;
      // The next change of a closed corridor is its opening, or the end of it when no opening is left.
      return next > c.t1
        ? "Closed, does not open again"
        : `Closed, opens ${clockOrDate(next, nowS)}${suffix}`;
    }
    case "open": {
      if (!c.daily) return `${windowText(c, nowS)}${suffix}`;
      const until = Math.min(nextChange(c, nowS) ?? c.t1, c.t1);
      return `Open until ${clockOrDate(until, nowS)}${suffix}`;
    }
    case "upcoming":
      return `${windowText(c, nowS)}${suffix}`;
  }
};

/**
 * The corridors among `items` by their state now, each group the newest change first, as the phones list them.
 * A corridor held twice, live and in a feed, is listed once: the later change.
 */
export const corridorRows = (
  items: TakItem[],
  nowS: number,
  filter: CorridorFilter = {},
  zone = browserZone(),
): Record<CorridorState, CorridorRow[]> => {
  const latest = new Map<string, TakItem & { corridor: Corridor }>();
  for (const item of items) {
    if (!item.corridor) continue;
    // The copy phones keep, as the selected item is: on a tie the one listed first.
    const copy = newerCopy(latest.get(item.uid), item as TakItem & { corridor: Corridor });
    if (copy) latest.set(item.uid, copy);
  }
  const groups: Record<CorridorState, CorridorRow[]> = {
    open: [],
    closed: [],
    upcoming: [],
    ended: [],
  };
  for (const item of latest.values()) {
    const { corridor } = item;
    if (filter.type && corridor.type !== filter.type) continue;
    if (filter.unit && corridor.unit !== filter.unit) continue;
    if (nowS - corridor.t1 > KEEP_ENDED_S) continue;
    const state = stateAt(corridor, nowS);
    groups[state].push({ item, corridor, state, note: noteOf(corridor, state, nowS, zone) });
  }
  const name = (row: CorridorRow) => row.item.callsign ?? row.item.uid;
  const sorted = (rows: CorridorRow[]) =>
    rows.sort((a, b) => b.corridor.mod - a.corridor.mod || name(a).localeCompare(name(b)));
  return {
    open: sorted(groups.open),
    closed: sorted(groups.closed),
    upcoming: sorted(groups.upcoming),
    ended: sorted(groups.ended),
  };
};
