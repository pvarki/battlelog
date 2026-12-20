import type { CotEvent } from "../../../tak/cot.ts";
import {
  cotUid,
  digits,
  drop,
  type Envelope,
  envelopeOf,
  type Fields,
  fieldsOf,
  isDtg,
  type LatLon,
  matching,
  noteFrom,
  odmainEpoch,
  oneOf,
  openEvent,
  ownElement,
  type Parse,
  pointOf,
  reading,
  remarkLines,
  strictText,
  text,
  unitId,
} from "./checks.ts";

/**
 * What ODMain puts on the FIRES feed, read off the CoT event: one
 * `<__odmain>` element (`formats.md` sections 11 to 14), checked as the phones
 * check it. Values stay as the wire has them: wire strings, epoch seconds,
 * counts.
 */

export const ANSWER_STATES = ["rcv", "acc", "rej", "don"] as const;
/** `rcv`: Received, `acc`: Accepted, `rej`: Rejected, `don`: Done. Never `snt`. */
export type AnswerState = (typeof ANSWER_STATES)[number];

export const MARK_ACTIVITIES = ["mov", "sta", "dig", "fir"] as const;
export type MarkActivity = (typeof MARK_ACTIVITIES)[number];

/** Who sent an item, from its author link `<link relation="p-p">`: the sender's word, never proof. */
export type Author = {
  /** `parent_callsign`. */
  callsign?: string;
  /** `uid`: the sender's device. */
  deviceUid?: string;
};

/** A fire request (`k="req"`): `b-m-p-s-m`, uid `odmain-req-<id>`. */
export type OdmainRequest = Envelope & {
  k: "req";
  /** The mark's point as the asker saw it, or the area's centre. */
  point?: LatLon;
  /** The asker, from the author link: the wire has no callsign attribute. */
  author?: Author;
  /** The remarks after a first line that is a DTG: the labels of the options chosen. */
  note?: string;
  /** `id`: the request id. */
  id: string;
  /** `r`: what is asked; `fires` is the one ODMain sends. */
  topic: string;
  /** `t`: uid of the mark or the drawn area. */
  target: string;
  /** `g`: `area` when `target` is a drawn area. */
  area: boolean;
  /** `to`: the plugin asked, such as `fi.opendefence.atak.uavops`. */
  provider: string;
  /** `x`: the 1 to 3 values chosen in that plugin's sheet; none when it showed none. */
  choices?: string[];
  /** `ts`: when it was asked, epoch seconds; none when absent, malformed or outside its window. */
  askedAt?: number;
  /** `u`: ORBAT id of the asker's My unit. */
  unit?: string;
};

/** A fire answer (`k="ans"`): `b-m-p-s-m`, uid `odmain-ans-<id>-<8 hex>`. */
export type OdmainAnswer = Envelope & {
  k: "ans";
  /** The request's point. */
  point?: LatLon;
  /** `id`: the request id. */
  id: string;
  /** `s`: the new state. */
  state: AnswerState;
  /** `l`: the answering plugin's line, in its phone's language. */
  line: string;
  /** `by`: the answering plugin's label, such as `Drones`; not a callsign. */
  label: string;
};

/** A target mark (`k="obs"`): the point or drawn item ODMain placed. */
export type OdmainMark = Envelope & {
  k: "obs";
  /** The mark's point. */
  point?: LatLon;
  /** Remarks after the placing DTG: the description. */
  note?: string;
  /** `n`: a count. */
  count?: number;
  /** `a`: the activity. */
  activity?: MarkActivity;
  /** `h`: heading of movement, degrees true. */
  heading?: number;
  /** `o`: callsign of who drew and keeps the mark; as `text` reads it, not as `strictText`. */
  owner?: string;
  /** `u`: ORBAT id of the unit. */
  unit?: string;
  /** `t`: when the mark was placed, epoch seconds; none when absent, malformed or outside its window. */
  placedAt?: number;
};

export type OdmainItem = OdmainRequest | OdmainAnswer | OdmainMark;

const SHEET_VALUE = matching(/^[a-z0-9-]{1,16}$/, 16);
const TOPIC = matching(/^[a-z][a-z0-9-]{0,15}$/, 16);
const HEX8 = /^[0-9a-f]{8}$/;

/** `x`: 1 to 3 comma separated values. */
const choices: Parse<string[]> = (value) => {
  const values = value.split(",");
  return values.length >= 1 &&
    values.length <= 3 &&
    values.every((v) => SHEET_VALUE(v) !== undefined)
    ? values
    : undefined;
};

/** `to`: a provider id, `[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}`, at most 48 characters. */
const provider: Parse<string> = (value) => {
  if (value.length > 48) return undefined;
  const [first, ...rest] = value.split(".");
  return first !== undefined &&
    /^[a-z][a-z0-9_]*$/.test(first) &&
    rest.length >= 2 &&
    rest.every((part) => /^[a-z0-9_]+$/.test(part))
    ? value
    : undefined;
};

const authorOf = (detail: Element): Author | undefined => {
  const link = Array.from(detail.children).find(
    (el) => el.tagName === "link" && el.getAttribute("relation") === "p-p",
  );
  const callsign = link?.getAttribute("parent_callsign") || undefined;
  const deviceUid = link?.getAttribute("uid") || undefined;
  return callsign || deviceUid ? { callsign, deviceUid } : undefined;
};

/** The remarks after a first line that is a DTG (whether a request has one is open), else all of them. */
const noteOf = (detail: Element): string | undefined => {
  const lines = remarkLines(detail);
  const [first] = lines;
  return noteFrom(lines, first !== undefined && isDtg(first) ? 1 : 0);
};

const request = (event: CotEvent, detail: Element, f: Fields, time: number): OdmainRequest => {
  if (event.type !== "b-m-p-s-m") drop();
  const id = f.req("id", unitId);
  // The uid is the request id behind a fixed prefix.
  if (event.uid !== `odmain-req-${id}`) drop();
  return {
    k: "req",
    ...envelopeOf(event, detail),
    point: pointOf(event),
    author: authorOf(detail),
    note: noteOf(detail),
    id,
    topic: f.req("r", TOPIC),
    target: f.req("t", cotUid),
    area: f.opt("g", oneOf(["area"])) === "area",
    provider: f.req("to", provider),
    choices: f.opt("x", choices),
    askedAt: f.soft("ts", odmainEpoch(time)),
    unit: f.opt("u", unitId),
  };
};

const answer = (event: CotEvent, detail: Element, f: Fields): OdmainAnswer => {
  if (event.type !== "b-m-p-s-m") drop();
  const id = f.req("id", unitId);
  // The uid is the request id and 8 hex of a hash of the answering device's uid. The device's uid
  // is the author link's, which Data Sync rewrites, so only the grammar is checked.
  const prefix = `odmain-ans-${id}-`;
  if (
    event.uid.length !== prefix.length + 8 ||
    !event.uid.startsWith(prefix) ||
    !HEX8.test(event.uid.slice(prefix.length))
  ) {
    drop();
  }
  return {
    k: "ans",
    ...envelopeOf(event, detail),
    point: pointOf(event),
    id,
    state: f.req("s", oneOf(ANSWER_STATES)),
    line: f.req("l", strictText(48)),
    label: f.req("by", strictText(24)),
  };
};

/** The CoT types a mark rides: a point mark by affiliation, a control point, a drawn area. */
const isMarkType = (type: string): boolean =>
  type.length <= 64 &&
  (/^a-[fhnu]-/.test(type) || ["b-m-p-s-m", "u-d-r", "u-d-c-c", "u-d-c-e", "u-d-f"].includes(type));

const mark = (event: CotEvent, detail: Element, f: Fields, time: number): OdmainMark => {
  // A mark's uid scheme is not stated: any uid of 1 to 64 characters is read.
  if (!isMarkType(event.type) || event.uid.length < 1 || event.uid.length > 64) drop();
  return {
    k: "obs",
    ...envelopeOf(event, detail),
    point: pointOf(event),
    note: noteOf(detail),
    count: f.opt("n", digits(1, 999)),
    activity: f.opt("a", oneOf(MARK_ACTIVITIES)),
    heading: f.opt("h", digits(0, 359)),
    owner: f.opt("o", text(24)),
    unit: f.opt("u", unitId),
    placedAt: f.soft("t", odmainEpoch(time)),
  };
};

/**
 * The ODMain item an event carries, or `null` when it carries none, or one
 * this reader does not take: a `v` it does not know, the wrong carrier, or an
 * element the phones would drop whole. It never throws.
 */
export const readOdmain = (event: CotEvent): OdmainItem | null =>
  reading(() => {
    const { time, detail } = openEvent(event);
    const f = fieldsOf(ownElement(detail, "__odmain"), { attributes: 16, value: 64 });
    f.req("v", oneOf(["1"]));
    switch (f.req("k", oneOf(["req", "ans", "obs"] as const))) {
      case "req":
        return request(event, detail, f, time);
      case "ans":
        return answer(event, detail, f);
      case "obs":
        return mark(event, detail, f, time);
    }
  });
