import type { CotEvent } from "../../../tak/cot.ts";

/**
 * The checks UAVOps's and ODMain's readers share. Everything on the wire is a
 * sender's word: a value is checked by its length first and then by a pattern
 * with a bounded length, and anything that does not fit drops the whole item.
 * A reader runs under `reading`, so nothing it meets can throw out of it.
 */

const DAY_MS = 86_400_000;
const MONTH_MS = 30 * DAY_MS;

/** A position, degrees. */
export type LatLon = { lat: number; lon: number };

/** One named point of a route. */
export type RoutePoint = LatLon & {
  /** `callsign` of the `<link>`: "Start", "WP2", "Target", "Obs 1". */
  name: string;
};

/** What an item takes from the CoT event around its detail. */
export type Envelope = {
  /** CoT `uid`. */
  uid: string;
  /** `<contact callsign>`: the name as the sender wrote it. Show it as plain text. */
  name?: string;
};

/** Gives up on the item being read: it reads as `null`. */
export const drop = (): never => {
  throw new Error("dropped");
};

/** The result of `read`, or `null` when it dropped the item or met anything it did not expect. */
export const reading = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

/** A value read, or `undefined` when it is malformed. */
export type Parse<T> = (value: string) => T | undefined;

/** The value when it is at most `max` characters and fits `pattern`. */
export const matching =
  (pattern: RegExp, max: number): Parse<string> =>
  (value) =>
    value.length <= max && pattern.test(value) ? value : undefined;

/** One of the wire strings in `words`. */
export const oneOf =
  <const T extends readonly string[]>(words: T): Parse<T[number]> =>
  (value) =>
    words.find((word) => word === value);

/** An ORBAT id, also the grammar of a request id: `[A-Za-z0-9._-]{1,32}`. */
export const unitId = matching(/^[A-Za-z0-9._-]{1,32}$/, 32);

/** A CoT uid named by an attribute: `[A-Za-z0-9._:-]{1,64}`. */
export const cotUid = matching(/^[A-Za-z0-9._:-]{1,64}$/, 64);

/** A whole number from `min` to `max` as UAVOps checks it: `0|[1-9][0-9]{0,3}`, so no leading zero. */
export const whole =
  (min: number, max: number): Parse<number> =>
  (value) => {
    if (value.length > 4 || !/^(0|[1-9][0-9]{0,3})$/.test(value)) return undefined;
    const n = Number(value);
    return n >= min && n <= max ? n : undefined;
  };

/** A whole number from `min` to `max` as ODMain says it, "ASCII digits": a leading zero reads. */
export const digits =
  (min: number, max: number): Parse<number> =>
  (value) => {
    if (value.length > 64 || !/^[0-9]+$/.test(value)) return undefined;
    const n = Number(value);
    return n >= min && n <= max ? n : undefined;
  };

const epochWithin =
  (digitsPattern: RegExp, time: number, before: number, after: number): Parse<number> =>
  (value) => {
    if (value.length > 64 || !digitsPattern.test(value)) return undefined;
    const seconds = Number(value);
    const ms = seconds * 1000;
    return ms >= time - before && ms <= time + after ? seconds : undefined;
  };

/**
 * UAVOps epoch seconds: `[1-9][0-9]{0,15}`, from 30 days before the event's
 * `time` (epoch ms) to `after` ms past it, 30 days unless told otherwise.
 */
export const uavopsEpoch = (time: number, after = MONTH_MS): Parse<number> =>
  epochWithin(/^[1-9][0-9]{0,15}$/, time, MONTH_MS, after);

/**
 * ODMain epoch seconds: ASCII digits (a leading zero reads), from 30 days
 * before the event's `time` (epoch ms) to 60 s after it.
 */
export const odmainEpoch = (time: number): Parse<number> =>
  epochWithin(/^[0-9]{1,64}$/, time, MONTH_MS, 60_000);

const NOT_TEXT = /[|\p{Cc}\p{Cf}\p{Cs}]/u;
const ASTRAL = /[\u{10000}-\u{10FFFF}]/u;

const plain = (value: string, max: number): boolean =>
  value.length >= 1 && value.length <= max && !ASTRAL.test(value) && !NOT_TEXT.test(value);

/** UAVOps text: 1 to `max` Basic Multilingual Plane characters, no `|`, control or format character. */
export const text =
  (max: number): Parse<string> =>
  (value) =>
    plain(value, max) ? value : undefined;

// U+2800 BRAILLE PATTERN BLANK and U+FFFC OBJECT REPLACEMENT CHARACTER draw nothing, and Default_Ignorable_Code_Point leaves them out.
const NOT_STRICT_TEXT = /[\p{Zl}\p{Zp}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800\uFFFC]/u;
const MARK = /^\p{M}$/u;
const SPACE_OR_MARK = /^[\p{Z}\p{M}]$/u;

/**
 * ODMain text: as `text`, and no line or paragraph separator, private-use,
 * unassigned or noncharacter code point, no character that draws nothing (a
 * filler, a braille blank, an object replacement character), no more than 2
 * combining marks in a row, none first, and one character that is neither a
 * space nor a mark.
 */
export const strictText =
  (max: number): Parse<string> =>
  (value) => {
    if (!plain(value, max) || NOT_STRICT_TEXT.test(value)) return undefined;
    const chars = Array.from(value);
    let marks = 0;
    for (const char of chars) {
      marks = MARK.test(char) ? marks + 1 : 0;
      if (marks > 2) return undefined;
    }
    if (MARK.test(chars[0] ?? "")) return undefined;
    return chars.some((char) => !SPACE_OR_MARK.test(char)) ? value : undefined;
  };

/** The attribute reads of one element: what is required, optional, or only a hint. */
export type Fields = {
  /** Must be there and well formed, else the item is dropped. */
  req: <T>(name: string, parse: Parse<T>) => T;
  /** May be absent, but a malformed one drops the item. */
  opt: <T>(name: string, parse: Parse<T>) => T | undefined;
  /** An absent or malformed one reads as none: the item stays. */
  soft: <T>(name: string, parse: Parse<T>) => T | undefined;
};

export type Limits = {
  /** Most attributes the element may have. */
  attributes: number;
  /** Most characters in a value. */
  value: number;
  /** The one attribute that may be longer than `value`. */
  unlimited?: string;
};

/** The `name` element among the children of `detail`; there must be exactly one. */
export const ownElement = (detail: Element, name: string): Element => {
  const [only, ...more] = Array.from(detail.children).filter((el) => el.tagName === name);
  return !only || more.length > 0 ? drop() : only;
};

/** Reads the element's attributes under `limits`: too many, or a value too long, drops the item. */
export const fieldsOf = (element: Element, limits: Limits): Fields => {
  if (element.attributes.length > limits.attributes) drop();
  const values = new Map<string, string>();
  for (const { name, value } of Array.from(element.attributes)) {
    if (value.length > limits.value && name !== limits.unlimited) drop();
    values.set(name, value);
  }
  const read = <T>(name: string, parse: Parse<T>): { found: boolean; value?: T } => {
    const raw = values.get(name);
    return raw === undefined ? { found: false } : { found: true, value: parse(raw) };
  };
  return {
    req: (name, parse) => read(name, parse).value ?? drop(),
    opt: (name, parse) => {
      const { found, value } = read(name, parse);
      return found && value === undefined ? drop() : value;
    },
    soft: (name, parse) => read(name, parse).value,
  };
};

/** The event's `<detail>` as an element, or `undefined` when its XML does not parse. Same as `cot.ts`. */
const parseDetail = (xml: string): Element | undefined => {
  const doc = new DOMParser().parseFromString(`<detail>${xml}</detail>`, "application/xml");
  return doc.getElementsByTagName("parsererror").length > 0 ? undefined : doc.documentElement;
};

/** The event's `time` (epoch ms) and its parsed detail; a time that is no real time drops the item. */
export const openEvent = (event: CotEvent): { time: number; detail: Element } => {
  const { time } = event;
  if (!Number.isSafeInteger(time) || time <= 0) drop();
  return { time, detail: parseDetail(event.detail) ?? drop() };
};

const isOnEarth = (lat: number, lon: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/** The event's point, when it is on Earth. */
export const pointOf = ({ lat, lon }: CotEvent): LatLon | undefined =>
  isOnEarth(lat, lon) ? { lat, lon } : undefined;

/**
 * A number as ATAK writes a Java double (`Double.toString`): a minus, up to 10
 * integer digits, up to 17 fraction digits, and an exponent such as `E-4` for
 * a value under 0.001. No plus, no `NaN` or `Infinity`, nothing hexadecimal.
 */
const NUMBER = /^-?[0-9]{1,10}(\.[0-9]{1,17})?([Ee]-?[0-9]{1,3})?$/;
/** The longest `lat,lon,height` and its commas is 104 characters: 34 for each number. */
const LINK_POINT_MAX = 104;

/** The number `value` spells, when it fits `NUMBER` and is finite (`1e999` is not). */
const finiteNumber = (value: string): number | undefined => {
  if (!NUMBER.test(value)) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

/**
 * A `<link point>`, `lat,lon` or `lat,lon,height`, when it is a position on
 * Earth. The height is checked as a number and left out, as `cot.ts` leaves it out.
 */
const linkPoint = (value: string | null): LatLon | undefined => {
  if (value === null || value.length > LINK_POINT_MAX) return undefined;
  const [lat, lon, height, ...more] = value.split(",");
  if (lat === undefined || lon === undefined || more.length > 0) return undefined;
  const point = { lat: finiteNumber(lat), lon: finiteNumber(lon) };
  if (point.lat === undefined || point.lon === undefined) return undefined;
  if (height !== undefined && finiteNumber(height) === undefined) return undefined;
  return isOnEarth(point.lat, point.lon) ? { lat: point.lat, lon: point.lon } : undefined;
};

/** The `<link>` children of `detail` that carry a position, with their `callsign`. */
export const linkPoints = (detail: Element, type?: string): (LatLon & { name?: string })[] =>
  Array.from(detail.children).flatMap((el) => {
    if (el.tagName !== "link") return [];
    if (type !== undefined && !el.getAttribute("type")?.startsWith(type)) return [];
    const point = linkPoint(el.getAttribute("point"));
    return point ? [{ ...point, name: el.getAttribute("callsign") || undefined }] : [];
  });

/** `<contact callsign>`. */
export const nameOf = (detail: Element): string | undefined =>
  Array.from(detail.children)
    .find((el) => el.tagName === "contact")
    ?.getAttribute("callsign") || undefined;

export const envelopeOf = (event: CotEvent, detail: Element): Envelope => ({
  uid: event.uid,
  name: nameOf(detail),
});

/** The lines of `<remarks>`. */
export const remarkLines = (detail: Element): string[] => {
  const remarks = Array.from(detail.children).find((el) => el.tagName === "remarks");
  return remarks?.textContent ? remarks.textContent.split("\n") : [];
};

/** A date-time group, `DDHHMMMONYY`, as line 1 of remarks. */
export const isDtg = (line: string): boolean =>
  line.length === 11 && /^[0-9]{6}[A-Z]{3}[0-9]{2}$/.test(line);

/** The lines from `from` on as one text, or `undefined` when nothing but space is left. */
export const noteFrom = (lines: string[], from: number): string | undefined =>
  lines.slice(from).join("\n").trim() || undefined;
