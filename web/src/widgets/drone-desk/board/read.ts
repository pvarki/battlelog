import type { CotEvent, TakItem } from "../../../tak/cot.ts";
import { sha256Hex } from "../../../tak/inbox/fileshare.ts";
import { unitId } from "../wire/checks.ts";
import {
  type OdmainAnswer,
  type OdmainMark,
  type OdmainRequest,
  readOdmain,
} from "../wire/odmain.ts";
import {
  readUavops,
  type UavopsAssignment,
  type UavopsDecline,
  type UavopsMission,
  type UavopsQuota,
} from "../wire/uavops.ts";

/** A read item with the facts of its CoT event that the reader's type leaves out. */
export type Held<T> = {
  item: T;
  /** The event's CoT time, epoch milliseconds. */
  time: number;
  /** The event's CoT type. */
  type: string;
};

/** What the two feeds hold, sorted by what the readers made of it, in the feeds' order. */
export type Read = {
  requests: Held<OdmainRequest>[];
  answers: Held<OdmainAnswer>[];
  marks: Held<OdmainMark>[];
  missions: Held<UavopsMission>[];
  /**
   * The drone feed's items that BattleLog's own reader took for a corridor (`TakItem.corridor`), in the feed's order.
   * `corridorRows` of `tak/corridors/list.ts` lists them.
   */
  corridors: TakItem[];
  quotas: Held<UavopsQuota>[];
  assignments: Held<UavopsAssignment>[];
  /** The decline cards (`k="dec"`): a team's Decline of a request asked of its unit or assigned to it. */
  declines: Held<UavopsDecline>[];
  /** Unit id to its value in a request's pick (`u` and 10 hex of the SHA-256 of the id): see `pickValues`. */
  picks: ReadonlyMap<string, string>;
};

/** `CardMod.AHEAD_S`: a copy whose `mod` is further ahead of the clock than this, in seconds, is refused. */
export const AHEAD_S = 3600;

/**
 * The copies the phone would hold at `nowS`, epoch seconds: those whose `mod` is at most an hour ahead of its clock
 * (`UavopsDetail` refuses a mission, an assignment, a corridor and a quota that is further ahead). The wire readers
 * bound `mod` by the event's time, which has no clock to compare with.
 */
export const notAhead = <T extends { item: { modified: number } }>(
  list: readonly T[],
  nowS: number,
): T[] => list.filter(({ item }) => item.modified <= nowS + AHEAD_S);

/**
 * `Whos.valueOf` for each distinct unit id of `units`: `u` and the first 10 hex characters of the SHA-256 of the id's
 * UTF-8 bytes, the value a request's pick carries. The browser's hash is asynchronous and the board's model is not, so
 * the values are made here and the model only looks them up.
 */
export const pickValues = async (units: Iterable<string>): Promise<ReadonlyMap<string, string>> =>
  new Map(
    await Promise.all(
      [...new Set(units)].map(async (unit): Promise<[string, string]> => [
        unit,
        `u${(await sha256Hex(new TextEncoder().encode(unit))).slice(0, 10)}`,
      ]),
    ),
  );

const held = <T>(item: T, { time, type }: CotEvent): Held<T> => ({ item, time, type });

/**
 * The board's items out of the drone feed (`uav`) and the fires feed (`fires`). An item its reader does not take is
 * left out, and so is a drone marker. A corridor is no item of the desk's readers: the drone feed's items that carry
 * `TakItem.corridor` are kept as they are. `picks` holds the value of every unit a pick could name (`Whos.known`, before
 * any filter by age or `mod`): each quota's unit, each quota's holder that is a unit, each assignment's unit, and the
 * unit of each decline card, whose route reads its value (`Routing.routeUntaken`). The readers never throw and never
 * reject, and a hash that cannot be made leaves `picks` empty, so this never rejects.
 */
// ponytail: TAK's feed gives one stored copy per uid, the last one written. The phones keep the copy their own rules
// pick (greater `mod`, a team's final report over an observer's). A stale copy written last shows here until the
// history slice reads every stored copy.
export const readFeeds = async (
  uav: readonly TakItem[],
  fires: readonly TakItem[],
): Promise<Read> => {
  const read: Omit<Read, "picks"> = {
    requests: [],
    answers: [],
    marks: [],
    missions: [],
    corridors: uav.filter(({ corridor }) => corridor !== undefined),
    quotas: [],
    assignments: [],
    declines: [],
  };
  const drone = await Promise.all(
    uav.map(async ({ event }) => ({ event, item: await readUavops(event) })),
  );
  for (const { event, item } of drone) {
    if (item === null) continue;
    switch (item.k) {
      case "mis":
        read.missions.push(held(item, event));
        break;
      case "quo":
        read.quotas.push(held(item, event));
        break;
      case "asg":
        read.assignments.push(held(item, event));
        break;
      case "dec":
        read.declines.push(held(item, event));
        break;
      case "trk":
        break;
    }
  }
  for (const { event } of fires) {
    const item = readOdmain(event);
    if (item === null) continue;
    switch (item.k) {
      case "req":
        read.requests.push(held(item, event));
        break;
      case "ans":
        read.answers.push(held(item, event));
        break;
      case "obs":
        read.marks.push(held(item, event));
        break;
    }
  }
  const units = [
    ...read.quotas.flatMap(({ item }) => [
      item.on,
      ...(unitId(item.to) === undefined ? [] : [item.to]),
    ]),
    ...read.assignments.map(({ item }) => item.to),
    ...read.declines.map(({ item }) => item.on),
  ];
  let picks: ReadonlyMap<string, string> = new Map();
  try {
    picks = await pickValues(units);
  } catch {
    // No hash, no pick: a request that names a unit reads as asked of one not known.
  }
  return { ...read, picks };
};
