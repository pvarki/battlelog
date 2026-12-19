import { type CorridorRow, corridorRows } from "../../../tak/corridors/list.ts";
import { labelOf } from "../../../tak/items.ts";
import type { UavopsQuota } from "../wire/uavops.ts";
import { notAhead, type Read } from "./read.ts";
import { addressedToUavops, askedOf, dayStart, usedToday as usedBy } from "./requests.ts";
import { atOrUnder, type DeskSetup, pathOf, quotasOn, unitOf } from "./setup.ts";
import { type Board, type Part, part, type Row } from "./types.ts";
import { asks, EMPTY_TEXTS, endedAt, hours, perDay, usedToday } from "./words.ts";

/**
 * The Corridors and Quotas pages of an HQ (`CorridorsPage.kt`, `QuotasPage.kt`). A corridor is listed as BattleLog's
 * own corridor list lists it (`corridorRows`); a quota is a card of the drone feed that is running (the not yet
 * started ones too) or ended, newest change first. The wire keeps times in epoch seconds and `now` is epoch
 * milliseconds, so every rule below counts in whole seconds, as the phone does.
 */

/** `QuotaCard.KEEP_AFTER_S`: a card stays 7 days after its end. */
const KEEP_AFTER_S = 7 * 86_400;

const seconds = (ms: number): number => Math.floor(ms / 1000);

/** What a quota holds of a card: hours and the time of its last change, epoch seconds. */
type Card = { uid: string; modified: number; start: number; end: number };

/**
 * The newest copy of each uid, by `mod` (`CardStore.apply`): a later copy needs a greater `mod`, and on an equal one
 * the first stays (the phone breaks that tie by the card's detail text, which the desk does not keep). A replaced uid
 * moves to the end of the order, as in the store.
 */
const newest = <T extends { item: Card }>(entries: readonly T[]): T[] => {
  const byUid = new Map<string, T>();
  for (const entry of entries) {
    const before = byUid.get(entry.item.uid);
    if (before !== undefined && before.item.modified >= entry.item.modified) continue;
    byUid.delete(entry.item.uid);
    byUid.set(entry.item.uid, entry);
  }
  return [...byUid.values()];
};

/**
 * What a page lists at `now` (epoch seconds): the cards not refused for a `mod` more than an hour ahead
 * (`CardStore.apply`), the newest copy of each uid, the newest change first (a stable sort, so equal `mod` keeps the
 * feed's order as the store keeps its arrival order), and those that ended less than 7 days ago. A card has ended when its end is before `now`; one that has not started yet is
 * running. `live` counts those whose hours cover `now`, both edges included.
 */
const listed = <T extends { item: Card }>(entries: readonly T[], now: number) => {
  const rows = newest(notAhead(entries, now))
    .sort((a, b) => b.item.modified - a.item.modified)
    .filter(({ item }) => item.end + KEEP_AFTER_S >= now);
  return {
    live: rows.filter(({ item }) => item.start <= now && now <= item.end).length,
    running: rows.filter(({ item }) => item.end >= now),
    ended: rows.filter(({ item }) => item.end < now),
  };
};

/** A part of a card's line: the phone sets it in its muted caption colour. */
const dimmed = (text: string): Part => part(text, "dimmed");

/**
 * The corridors the board lists at `now` (epoch milliseconds), as BattleLog's corridor list groups them: the rows that
 * are open, then closed, then upcoming are the running ones, the rows that ended are the ended ones, and `live` counts
 * the open ones.
 */
export const shownCorridors = (
  read: Read,
  now: number,
): { live: number; running: CorridorRow[]; ended: CorridorRow[] } => {
  const rows = corridorRows(read.corridors, seconds(now));
  return {
    live: rows.open.length,
    running: [...rows.open, ...rows.closed, ...rows.upcoming],
    ended: rows.ended,
  };
};

/** The quotas the board lists at `now` (epoch milliseconds), the copy it chose of each uid, as `quotasOf` makes its rows from them. */
export const shownQuotas = (read: Read, now: number) => listed(read.quotas, seconds(now));

/**
 * The corridors page (`CorridorsPage.kt`): the corridor's name, then its unit's path and the corridor list's own note
 * (`until 1800`, `opens 0600`, `ended 1000`). Null while the setup turns quotas and corridors off.
 */
export const corridorsOf = (read: Read, setup: DeskSetup, now: number): Board["corridors"] => {
  if (!quotasOn(setup)) return null;
  const { live, running, ended } = shownCorridors(read, now);
  const row = ({ item, corridor, note }: CorridorRow): Row => ({
    key: item.uid,
    title: labelOf(item),
    parts: [dimmed(unitOf(setup, corridor.unit)), dimmed(note)],
  });
  return {
    live,
    running: running.map(row),
    ended: ended.map(row),
    empty: EMPTY_TEXTS.corridors,
  };
};

/**
 * The quotas page (`QuotasPage.kt`): the holder's path, else the holder as written, as the title. A running quota
 * reads `asks 1J/2`, `3 a day`, `1 used today` (warning when the holder has used more than the quota allows) and its
 * hours; an ended one the unit it was on and `Ended 1818`, with no count and no hours. Null while the setup turns
 * quotas and corridors off.
 */
export const quotasOf = (read: Read, setup: DeskSetup, now: number): Board["quotas"] => {
  if (!quotasOn(setup)) return null;
  const t = seconds(now);
  const { live, running, ended } = shownQuotas(read, now);
  // The requests made before now count against a quota; one filed at now or later does not (`QuotaLine.used`).
  const asked = addressedToUavops(read.requests)
    .map((held) => askedOf(held, t))
    .filter(({ ts }) => ts < t);
  const todayStart = dayStart(now);
  const title = (quota: UavopsQuota): string => pathOf(setup, quota.to) ?? quota.to;
  const runningRow = ({ item }: (typeof read.quotas)[number]): Row => {
    const used = usedBy(item.to, asked, todayStart, (unit, above) => atOrUnder(setup, unit, above));
    return {
      key: item.uid,
      title: title(item),
      parts: [
        dimmed(asks(unitOf(setup, item.on))),
        dimmed(perDay(item.perDay)),
        part(usedToday(used), used > item.perDay ? "warning" : "dimmed"),
        dimmed(hours(item.start * 1000, item.end * 1000)),
      ],
    };
  };
  const endedRow = ({ item }: (typeof read.quotas)[number]): Row => ({
    key: item.uid,
    title: title(item),
    parts: [dimmed(unitOf(setup, item.on)), dimmed(endedAt(item.end * 1000))],
  });
  return {
    live,
    running: running.map(runningRow),
    ended: ended.map(endedRow),
    empty: EMPTY_TEXTS.quotas,
  };
};
