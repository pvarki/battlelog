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

const pad = (n: number) => String(n).padStart(2, "0");

/** "1800" today, "18.12. 0600" on any other day, in this browser's zone: the form's own way of writing times. */
const whenOf = (atS: number, nowS: number) => {
  const d = new Date(atS * 1000);
  const today = new Date(nowS * 1000).toDateString() === d.toDateString();
  const time = `${pad(d.getHours())}${pad(d.getMinutes())}`;
  return today ? time : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}. ${time}`;
};

/** When the row's state next changes, which is what it is sorted by. */
const sortKey = (c: Corridor, state: CorridorState, nowS: number) =>
  state === "ended" ? -c.t1 : (nextChange(c, nowS) ?? c.t1);

const noteOf = (c: Corridor, state: CorridorState, nowS: number, zone: string) => {
  // Times are this browser's; daily hours in another zone would read as if they were in it.
  const suffix = c.daily && c.daily.zone !== zone ? ` (${zone})` : "";
  const when = (atS: number) => `${whenOf(atS, nowS)}${suffix}`;
  const next = nextChange(c, nowS) ?? c.t1;
  switch (state) {
    case "open":
      return `until ${when(Math.min(next, c.t1))}`;
    case "closed":
      // No opening left before it ends.
      return next > c.t1 ? `ends ${when(c.t1)}` : `opens ${when(next)}`;
    case "upcoming":
      return `from ${when(c.t0)}`;
    case "ended":
      return `ended ${when(c.t1)}`;
  }
};

/**
 * The corridors among `items` by their state now, each group sorted by what happens next
 * (ended ones newest first). A corridor held twice, live and in a feed, is listed once: the later change.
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
  const groups: Record<CorridorState, { key: number; row: CorridorRow }[]> = {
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
    groups[state].push({
      key: sortKey(corridor, state, nowS),
      row: { item, corridor, state, note: noteOf(corridor, state, nowS, zone) },
    });
  }
  const name = (row: CorridorRow) => row.item.callsign ?? row.item.uid;
  const sorted = (rows: { key: number; row: CorridorRow }[]) =>
    rows
      .sort((a, b) => a.key - b.key || name(a.row).localeCompare(name(b.row)))
      .map(({ row }) => row);
  return {
    open: sorted(groups.open),
    closed: sorted(groups.closed),
    upcoming: sorted(groups.upcoming),
    ended: sorted(groups.ended),
  };
};
