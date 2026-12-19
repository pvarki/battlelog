import type { CotEvent, Position, TakItem } from "../cot.ts";
import { bearing, distance } from "../geo.ts";
import { anchorOf, hasPosition, labelOf } from "../items.ts";
import { isPointItem } from "../items/item-actions.ts";
import type { NorthRef } from "../north.ts";
import { escapeXml } from "../protocol/cot-xml.ts";
import { newRangeBearingEvent } from "./new-items.ts";

/**
 * ATAK's R&B line: two ends, each a fixed point or an item it follows
 * (ATAK's dynamic R&B), with range, bearing and back bearing between them.
 */

/** A fixed point, or an item (or me) the end stays on as it moves. */
export type RabEnd = { at: Position } | { uid: string; name: string };
export type RabLine = { from: RabEnd; to: RabEnd };

/** Where an attached end is now; undefined once its item is gone or lost its fix. */
export type PositionOf = (uid: string) => Position | undefined;

export const positionOfEnd = (end: RabEnd, positionOf: PositionOf): Position | undefined =>
  "at" in end ? end.at : positionOf(end.uid);

export const uidOfEnd = (end: RabEnd): string | undefined => ("uid" in end ? end.uid : undefined);

/** Metres, and degrees true each way. */
export const readingOf = (from: Position, to: Position) => ({
  range: distance(from, to),
  bearing: bearing(from, to),
  back: bearing(to, from),
});

export const swapEnds = ({ from, to }: RabLine): RabLine => ({ from: to, to: from });

/** Only point items take an end, as in ATAK: a shape has no one point to follow. */
export const canAttachTo = (item: TakItem) =>
  isPointItem(item) && hasPosition(item) && !item.rangeBearing;

/** The live positions of `items` and of me, by uid. */
export const positionsOf =
  (items: TakItem[], self?: { uid: string; position: Position | undefined }): PositionOf =>
  (uid) => {
    if (uid === self?.uid) return self.position;
    const item = items.find((i) => i.uid === uid);
    return item && hasPosition(item) ? anchorOf(item) : undefined;
  };

/** The end a click makes: on an item it follows it, elsewhere it stays put. */
export const endAt = (at: Position, item: TakItem | undefined): RabEnd =>
  item && canAttachTo(item) ? { uid: item.uid, name: labelOf(item) } : { at };

/** The line kept as a TAK item: ATAK's u-rb-a, naming the items its ends follow. */
export const keptEvent = (
  line: RabLine,
  positionOf: PositionOf,
  name: string,
  northRef: NorthRef,
  now = Date.now(),
): CotEvent | undefined => {
  const from = positionOfEnd(line.from, positionOf);
  const to = positionOfEnd(line.to, positionOf);
  if (!from || !to) return undefined;
  return newRangeBearingEvent([from, to], name, northRef, now, undefined, {
    anchorUid: uidOfEnd(line.from),
    rangeUid: uidOfEnd(line.to),
  });
};

/** The event for `callsigns` only: TAK Server routes `<marti><dest>` to them instead of everyone. */
export const addressedTo = (event: CotEvent, callsigns: string[]): CotEvent => ({
  ...event,
  detail: `${event.detail}<marti>${callsigns.map((c) => `<dest callsign="${escapeXml(c)}"/>`).join("")}</marti>`,
});
