import type { UavopsMission } from "../wire/uavops.ts";
import { shownCorridors, shownQuotas } from "./cards.ts";
import type { Read } from "./read.ts";
import { askedOf } from "./requests.ts";
import { type DeskSetup, unitOf } from "./setup.ts";
import type { Board, Row } from "./types.ts";
import {
  askedByAt,
  clockOn,
  corridorEndedFor,
  corridorFor,
  endedAt,
  FACT_LABELS,
  metres,
  missionTitle,
  QUOTA_FACT_LABELS,
  quotaPageTitle,
  RESULT_WORDS,
  STATE_WORDS,
  windowSpan,
} from "./words.ts";

/** One line of the panel's list: a label and the words that go with it. */
export type Fact = { label: string; text: string };

/** What a row of the board can open. */
export type Kind = "mission" | "corridor" | "quota";

/** The item the panel is open on: the kind of its row and the row's key. */
export type Opened = { kind: Kind; uid: string };

/**
 * What the panel opens on: the item's title, the time of the copy the board holds (epoch seconds), the dimmed line
 * under the title when the phone's page of the item has one, and the facts the item holds, in the panel's order.
 */
export type ItemFacts = {
  kind: Kind;
  uid: string;
  modified: number;
  title: string;
  lead?: string;
  facts: Fact[];
};

/** The title of the corridor `uid` on the board, running or ended: what the board refuses or hides has no name here. */
const corridorName = (board: Board, uid: string | undefined): string | undefined =>
  uid === undefined || board.corridors === null
    ? undefined
    : [...board.corridors.running, ...board.corridors.ended].find(({ key }) => key === uid)?.title;

/** The requester, with the time the request was asked when the reading holds the request the mission was planned from. */
const askedBy = (m: UavopsMission, read: Read, now: number): string | undefined => {
  if (m.requester === undefined) return undefined;
  const request =
    m.requestId === undefined
      ? undefined
      : read.requests.find(({ item }) => item.id === m.requestId);
  return askedByAt(
    m.requester,
    request === undefined ? undefined : askedOf(request, Math.floor(now / 1000)).ts * 1000,
    now,
  );
};

/**
 * What a mission row opens: its facts, left out where the mission holds no value. The row is the one on the board
 * under `uid` and the item is the one in the reading; with either missing there is nothing to open. `now` is epoch
 * milliseconds. The drone type and the weather verdict are not facts yet: the desk has no words for them.
 */
export const missionFacts = (
  board: Board,
  read: Read,
  setup: DeskSetup,
  uid: string,
  now: number,
): ItemFacts | undefined => {
  const row = [...board.missions.active, ...board.missions.finished].find(({ key }) => key === uid);
  const m = read.missions.find(({ item }) => item.uid === uid)?.item;
  if (row === undefined || m === undefined) return undefined;
  const all: [string, string | undefined][] = [
    [FACT_LABELS.state, STATE_WORDS[m.state]],
    [FACT_LABELS.team, m.team === undefined ? undefined : unitOf(setup, m.team)],
    [FACT_LABELS.window, windowSpan(m.start * 1000, m.end * 1000, now)],
    [FACT_LABELS.height, m.altitude === undefined ? undefined : metres(m.altitude)],
    [FACT_LABELS.corridor, corridorName(board, m.corridor)],
    [FACT_LABELS.askedBy, askedBy(m, read, now)],
    [FACT_LABELS.result, m.result === undefined ? undefined : RESULT_WORDS[m.result]],
    [FACT_LABELS.comment, m.comment],
  ];
  return {
    kind: "mission",
    uid,
    modified: m.modified,
    title: missionTitle(m.kind, m.number, row.title),
    facts: all.flatMap(([label, text]) => (text === undefined ? [] : [{ label, text }])),
  };
};

/** The row of `uid` in a corridor or quota list, and whether it stands under Ended; none for a list that is off or lacks it. */
const cardRow = (
  cards: Board["corridors"],
  uid: string,
): { row: Row; ended: boolean } | undefined => {
  const running = cards?.running.find(({ key }) => key === uid);
  if (running !== undefined) return { row: running, ended: false };
  const ended = cards?.ended.find(({ key }) => key === uid);
  return ended === undefined ? undefined : { row: ended, ended: true };
};

/** The copy of `uid` in what the board lists: the one its row was made from. */
const shownItem = <T extends { item: { uid: string } }>(
  shown: { running: T[]; ended: T[] },
  uid: string,
): T["item"] | undefined =>
  [...shown.running, ...shown.ended].find(({ item }) => item.uid === uid)?.item;

/**
 * What a corridor row opens, as the phone's page of the corridor says it: its name as the title and, under it, whom it
 * is for and its hours, or when it ended. The phone's page lists no facts. Ended is the state the corridor list gives
 * the row. Each time carries its date when it is not on the day of `now`.
 */
const corridorFacts = (
  board: Board,
  read: Read,
  setup: DeskSetup,
  uid: string,
  now: number,
): ItemFacts | undefined => {
  const found = cardRow(board.corridors, uid);
  const shown = shownCorridors(read, now);
  const listed = [...shown.running, ...shown.ended].find(({ item }) => item.uid === uid);
  if (found === undefined || listed === undefined) return undefined;
  const { corridor, state } = listed;
  const unit = unitOf(setup, corridor.unit);
  return {
    kind: "corridor",
    uid,
    modified: corridor.mod,
    title: found.row.title,
    lead:
      state === "ended"
        ? corridorEndedFor(unit, corridor.t1 * 1000, now)
        : corridorFor(unit, corridor.t0 * 1000, corridor.t1 * 1000, now),
    facts: [],
  };
};

/**
 * What a quota row opens, as the phone's page of the quota says it: the holder and the team as the title, under it when
 * the quota ended if it did, and its five facts. The holder is the row's title.
 */
const quotaFacts = (
  board: Board,
  read: Read,
  setup: DeskSetup,
  uid: string,
  now: number,
): ItemFacts | undefined => {
  const found = cardRow(board.quotas, uid);
  const item = shownItem(shownQuotas(read, now), uid);
  if (found === undefined || item === undefined) return undefined;
  const unit = unitOf(setup, item.on);
  return {
    kind: "quota",
    uid,
    modified: item.modified,
    title: quotaPageTitle(found.row.title, unit),
    ...(found.ended ? { lead: endedAt(item.end * 1000) } : {}),
    facts: [
      { label: QUOTA_FACT_LABELS.asker, text: found.row.title },
      { label: QUOTA_FACT_LABELS.team, text: unit },
      { label: QUOTA_FACT_LABELS.perDay, text: String(item.perDay) },
      { label: QUOTA_FACT_LABELS.validFrom, text: clockOn(item.start * 1000, now) },
      { label: QUOTA_FACT_LABELS.validUntil, text: clockOn(item.end * 1000, now) },
    ],
  };
};

/**
 * What a row of the board opens: the facts of its mission, corridor or quota. With no row on the board under the
 * item's uid, or no item in the reading, there is nothing to open. `now` is epoch milliseconds.
 */
export const itemFacts = (
  board: Board,
  read: Read,
  setup: DeskSetup,
  opened: Opened,
  now: number,
): ItemFacts | undefined => {
  switch (opened.kind) {
    case "mission":
      return missionFacts(board, read, setup, opened.uid, now);
    case "corridor":
      return corridorFacts(board, read, setup, opened.uid, now);
    case "quota":
      return quotaFacts(board, read, setup, opened.uid, now);
  }
};
