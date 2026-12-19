import { type CotEvent, toChange } from "../../../tak/cot.ts";
import { parseCotXmlInSlices, takGetText } from "../../../tak/rest.ts";
import { reading } from "../wire/checks.ts";
import { readUavops, type UavopsMission, type UavopsQuota } from "../wire/uavops.ts";
import type { Kind, Opened } from "./facts.ts";
import { type Held, notAhead } from "./read.ts";
import { type DeskSetup, unitOf } from "./setup.ts";
import {
  cardLine,
  corridorWords,
  endedOn,
  historyLine,
  historyResultLine,
  quotaWords,
  RESULT_WORDS,
  STATE_WORDS,
  windowSpan,
} from "./words.ts";

/** One line of an item's history: its text and a key that is unique among the lines and stable for the same copies. */
export type HistoryLine = { key: string; text: string };

/**
 * A stored copy of a corridor, as the feed reads an item: its name (the `<contact callsign>`, a text the phones take),
 * the unit it is for, its hours and who drew it, in the names a quota's copy has.
 */
export type CorridorCard = {
  k: "cor";
  uid: string;
  name: string;
  /** `on`: ORBAT id of whom the corridor is for. */
  on: string;
  /** `t0`: start of the hours, epoch seconds. */
  start: number;
  /** `t1`: end of the hours, epoch seconds. */
  end: number;
  by: string;
  /** `mod`: last change, epoch seconds. */
  modified: number;
};

/** A stored copy of a mission, a corridor or a quota. */
export type Copy = Held<UavopsMission | CorridorCard | UavopsQuota>;

/** 38 days in seconds: the board keeps a mission 7 days after its window ends, and a window ends up to 30 days after its copy was written; one day is spare. */
export const LOOK_BACK_S = 38 * 86_400;

/** The most TAK's answer may hold: an item with more stored copies than fit in two megabytes shows no history. */
const MAX_BYTES = 2 * 1_048_576;

/** The most lines the history shows: the newest ones. */
const MAX_LINES = 50;

/** The `k` of each kind of item. */
const WIRE_KIND = {
  mission: "mis",
  corridor: "cor",
  quota: "quo",
} as const satisfies Record<Kind, Copy["item"]["k"]>;

/**
 * The corridor a stored copy carries, read as a feed item is read: the TAK client's own conversion of an event into an
 * item (`toChange`) gives the item's `corridor` and its name (the `callsign`). A copy that gives no corridor there is
 * left out: no closed shape of 3 to 200 corners, a name the phones refuse, an element `parseCorridor` refuses, a time
 * more than an hour ahead of the clock. `cardHistoryOf` leaves out a copy ahead of the desk's clock as well, as for a
 * quota. Undefined for a copy that is no corridor; never throws.
 */
export const corridorCardOf = (event: CotEvent): CorridorCard | undefined => {
  const change = reading(() => toChange(event));
  if (change?.kind !== "upsert") return undefined;
  const { uid, corridor, callsign } = change.item;
  if (corridor === undefined || callsign === undefined) return undefined;
  return {
    k: "cor",
    uid,
    name: callsign,
    on: corridor.unit,
    start: corridor.t0,
    end: corridor.t1,
    by: corridor.by,
    modified: corridor.mod,
  };
};

/**
 * Every copy TAK Server has stored of the `opened` item from the last 38 days. Any enrolled user can write a copy under
 * any uid, so each is read as the feed is read: what does not read as an item of the opened kind with the opened uid
 * is left out (a corridor by `corridorCardOf`, the others by the desk's readers). TAK answers 404 when it holds none,
 * which reads as no copies; any other failure, and an answer over the cap, rejects.
 */
export const readHistory = async (opened: Opened, signal?: AbortSignal): Promise<Copy[]> => {
  const { kind, uid } = opened;
  const xml = await takGetText(
    `/Marti/api/cot/xml/${encodeURIComponent(uid)}/all?secago=${LOOK_BACK_S}`,
    signal,
    MAX_BYTES,
  );
  const events = await parseCotXmlInSlices(xml);
  const read = await Promise.all(
    events.map(async (event) => ({
      event,
      item: kind === "corridor" ? corridorCardOf(event) : await readUavops(event),
    })),
  );
  return read.flatMap(({ event, item }) =>
    item !== undefined &&
    item !== null &&
    (item.k === "mis" || item.k === "cor" || item.k === "quo") &&
    item.k === WIRE_KIND[kind] &&
    item.uid === uid
      ? [{ item, time: event.time, type: event.type }]
      : [],
  );
};

/**
 * The lines of a mission's history, oldest first: the copies that are not ahead of the clock, by their last change and
 * then the event's time, with a copy left out when its state, result and `changedBy` are those of the copy kept before
 * it. A line says its state, except where the state is the one of the line before and the result is what changed: it
 * says the result then, and who wrote it as "reported by", not "by". The newest 50 lines at most. `now` is epoch milliseconds.
 */
export const historyOf = (copies: readonly Held<UavopsMission>[], now: number): HistoryLine[] => {
  const kept: Held<UavopsMission>[] = [];
  const sorted = notAhead(copies, Math.floor(now / 1000)).sort(
    (a, b) => a.item.modified - b.item.modified || a.time - b.time,
  );
  for (const copy of sorted) {
    const last = kept.at(-1)?.item;
    const { state, result, changedBy } = copy.item;
    if (
      last === undefined ||
      last.state !== state ||
      last.result !== result ||
      last.changedBy !== changedBy
    ) {
      kept.push(copy);
    }
  }
  return kept
    .map(({ item }, i) => {
      const before = kept[i - 1]?.item;
      const at = item.modified * 1000;
      return {
        key: `${i}-${item.modified}`,
        text:
          item.result !== undefined && before?.state === item.state && before.result !== item.result
            ? historyResultLine(at, now, RESULT_WORDS[item.result], item.changedBy)
            : historyLine(at, now, STATE_WORDS[item.state], item.changedBy),
      };
    })
    .slice(-MAX_LINES);
};

/**
 * A card's hours as its line says them: `Ended 0600` when the copy ended the card as it was written, else the hours, as
 * the mission panel's Window fact says them. Each end carries its date when it is not on the day of `now`, so hours
 * moved by whole days read differently.
 */
const spanOf = (
  { start, end, modified }: { start: number; end: number; modified: number },
  now: number,
): string =>
  end <= modified ? endedOn(end * 1000, now) : windowSpan(start * 1000, end * 1000, now);

/**
 * What a card's stored copy says after its time: `Lehto, 2R/1J, 0600 to 1800 by HQ-1` for a corridor, `3 a day, 0600 to
 * 1800 by HQ-1` for a quota.
 */
const wordsOf = (card: CorridorCard | UavopsQuota, setup: DeskSetup, now: number): string =>
  card.k === "quo"
    ? quotaWords(card.perDay, spanOf(card, now), card.by)
    : corridorWords(card.name, unitOf(setup, card.on), spanOf(card, now), card.by);

/**
 * The lines of a corridor's or a quota's history, oldest first, as `historyOf` orders them: the copies that are not
 * ahead of the clock, by their last change and then the event's time. A copy that says what the line kept before it
 * says is left out, so a copy that changed only the corridor's shape adds no line, and one that moved the hours by whole
 * days adds one, as the hours carry their date when it is not the day of `now`. The newest 50 lines at most. `setup`
 * names the units and `now` is epoch milliseconds.
 */
export const cardHistoryOf = (
  copies: readonly Held<CorridorCard | UavopsQuota>[],
  setup: DeskSetup,
  now: number,
): HistoryLine[] => {
  const kept: { modified: number; words: string }[] = [];
  const sorted = notAhead(copies, Math.floor(now / 1000)).sort(
    (a, b) => a.item.modified - b.item.modified || a.time - b.time,
  );
  for (const { item } of sorted) {
    const words = wordsOf(item, setup, now);
    if (words !== kept.at(-1)?.words) {
      kept.push({ modified: item.modified, words });
    }
  }
  return kept
    .map(({ modified, words }, i) => ({
      key: `${i}-${modified}`,
      text: cardLine(modified * 1000, now, words),
    }))
    .slice(-MAX_LINES);
};

const isMission = (copy: Copy): copy is Held<UavopsMission> => copy.item.k === "mis";
const isCorridor = (copy: Copy): copy is Held<CorridorCard> => copy.item.k === "cor";
const isQuota = (copy: Copy): copy is Held<UavopsQuota> => copy.item.k === "quo";

/**
 * The lines of the history of an item of this `kind`, as the item's own words say them: the one place that decides
 * how a line reads. A copy of another kind is left out. `setup` names the units and `now` is epoch milliseconds.
 */
export const linesOf = (
  kind: Kind,
  copies: readonly Copy[],
  setup: DeskSetup,
  now: number,
): HistoryLine[] => {
  switch (kind) {
    case "mission":
      return historyOf(copies.filter(isMission), now);
    case "corridor":
      return cardHistoryOf(copies.filter(isCorridor), setup, now);
    case "quota":
      return cardHistoryOf(copies.filter(isQuota), setup, now);
  }
};
