import type { CotEvent } from "../../../tak/cot.ts";
import { sha256Hex } from "../../../tak/inbox/fileshare.ts";
import {
  cotUid,
  drop,
  type Envelope,
  envelopeOf,
  type Fields,
  fieldsOf,
  type LatLon,
  linkPoints,
  matching,
  noteFrom,
  oneOf,
  openEvent,
  ownElement,
  type Parse,
  pointOf,
  reading,
  remarkLines,
  type RoutePoint,
  text,
  uavopsEpoch,
  unitId,
  whole,
} from "./checks.ts";

/**
 * What UAVOps puts on the UAV feed, read off the CoT event: one `<__uavops>`
 * element (`formats.md` sections 3 to 10, and `uavops-dec-card.md` for a decline card), checked as the phones check it.
 * Values stay as the wire has them: wire strings, epoch seconds, counts.
 * A corridor (`k="cor"`) is not read here: BattleLog's own reader, `tak/protocol/corridor-card.ts`, reads it into
 * `TakItem.corridor`.
 */

export const MISSION_KINDS = ["recon", "strike", "other"] as const;
export type MissionKind = (typeof MISSION_KINDS)[number];

/** `plan`: Planned, `acc`: Accepted, `exe`: Executing, `exp`: Expended, `lnd`: Landed, `lost`: Lost, `done`: Done, `abort`: Aborted, `cancel`: Cancelled. */
export const MISSION_STATES = [
  "plan",
  "acc",
  "exe",
  "exp",
  "lnd",
  "lost",
  "done",
  "abort",
  "cancel",
] as const;
export type MissionState = (typeof MISSION_STATES)[number];

/** Strike results are `ahit` to `unk`, recon results `full`, `part`, `nil`. */
export const MISSION_RESULTS = [
  "ahit",
  "amiss",
  "dest",
  "dmg",
  "hit",
  "miss",
  "unk",
  "full",
  "part",
  "nil",
] as const;
export type MissionResult = (typeof MISSION_RESULTS)[number];

/** `asm`: assumed by the plugin, `rep`: reported by the team, `obs`: observed by recon eyes. */
export const RESULT_SOURCES = ["asm", "rep", "obs"] as const;
export type ResultSource = (typeof RESULT_SOURCES)[number];

export const DECLINE_REASONS = ["wx", "range", "eq", "busy", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/** `go`: Flyable, `caution`: Caution, `nogo`: No go, `none`: No forecast. */
export const WEATHER_VERDICTS = ["go", "caution", "nogo", "none"] as const;
export type WeatherVerdict = (typeof WEATHER_VERDICTS)[number];

export const PRIORITIES = ["high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** A mission route (`k="mis"`): `b-m-r`, uid `uavops.<32 hex>`. */
export type UavopsMission = Envelope & {
  k: "mis";
  /** The route's points in order, from `<link type="b-m-p-w" point>`; empty when none read. */
  points: RoutePoint[];
  /** Remarks line 3, the team's note; none without one. */
  note?: string;
  /** `n`: the creating device's number for the mission, as in "Strike 7". */
  number: number;
  /** `kind`. */
  kind: MissionKind;
  /** `st`. */
  state: MissionState;
  /** `t0`: start of the window, epoch seconds. */
  start: number;
  /** `t1`: end of the window, epoch seconds; at most a day after `start`. */
  end: number;
  /** `mod`: last change, epoch seconds. */
  modified: number;
  /** `pri`: the priority; `normal` when absent. */
  priority: Priority;
  /** `team`: ORBAT id of the team's unit. */
  team?: string;
  /** `alt`: height, metres above ground. */
  altitude?: number;
  /** `eq`: drone type id as the team card spells it. */
  drone?: string;
  /** `cor`: uid of the corridor card. */
  corridor?: string;
  /** `rng`: the drone type's range when sent, km. */
  range?: number;
  /** `loi`: loiter, minutes. */
  loiter?: number;
  /** `tgt`: uid of the target, an ODMain mark or a drawn area. */
  target?: string;
  /** `uas`: uid of the bound track, set at Executing. */
  track?: string;
  /** `wx`: weather verdict as of `mod`. */
  weather?: WeatherVerdict;
  /** `res`: the result. */
  result?: MissionResult;
  /** `src`: where the result comes from. */
  source?: ResultSource;
  /** `cby`: callsign of who observed the result with recon eyes. */
  observer?: string;
  /** `lnk`: id of the ODMain fire request the mission was planned from. */
  requestId?: string;
  /** `req`: callsign of the requester. */
  requester?: string;
  /** `finds`: marks placed during the sortie, a count. */
  finds?: number;
  /** `cmt`: the team's report comment; a bad one reads as none. */
  comment?: string;
  /** `reason`: why the mission was declined or aborted. */
  reason?: DeclineReason;
  /** `by`: callsign of the last state change. */
  changedBy?: string;
};

/** A quota card (`k="quo"`): `b-m-p-s-m`, uid `uavops.quo.` and 32 hex of the SHA-256 of `<to>|<on>`. Its point means nothing and is not read. */
export type UavopsQuota = Envelope & {
  k: "quo";
  /** `to`: the holder, a callsign or an ORBAT id. */
  to: string;
  /** `on`: ORBAT id of whom the holder may ask. */
  on: string;
  /** `n`: requests a day. */
  perDay: number;
  /** `t0`: start of the hours, epoch seconds. */
  start: number;
  /** `t1`: end of the hours, epoch seconds; at most 7 days after `start`. */
  end: number;
  /** `by`: callsign of who gave it. */
  by: string;
  /** `mod`: last change, epoch seconds. */
  modified: number;
};

/** An assignment (`k="asg"`): `b-m-p-s-m`, uid `uavops.asg.` and 32 hex of the SHA-256 of the request id. */
export type UavopsAssignment = Envelope & {
  k: "asg";
  /** The request mark's own position. */
  point?: LatLon;
  /** `lnk`: the request id. */
  requestId: string;
  /** `to`: ORBAT id of the unit assigned. */
  to: string;
  /** `by`: callsign of who assigned. */
  by: string;
  /** `mod`: last change, epoch seconds. */
  modified: number;
};

/**
 * A decline card (`k="dec"`): `b-m-p-s-m`, uid `uavops.dec.` and 32 hex of the SHA-256 of the request id. A team's
 * Decline of a request asked of its unit or assigned to it, sent back to the HQ.
 */
export type UavopsDecline = Envelope & {
  k: "dec";
  /** The request mark's own position, or an area's centre. */
  point?: LatLon;
  /** `lnk`: the request id. */
  requestId: string;
  /** `on`: ORBAT id of the unit that declined. */
  on: string;
  /** `reason`. */
  reason: DeclineReason;
  /** `by`: callsign of the declining phone. */
  by: string;
  /** `mod`: when the Decline was written, epoch seconds. */
  modified: number;
};

/** A drone marker (`k="trk"`): an air track, usually uid `<mission uid>.drone`. */
export type UavopsTrack = Envelope & {
  k: "trk";
  /** The drone's position. */
  point?: LatLon;
  /** Height above the WGS 84 ellipsoid, metres; none when the drone sent none. */
  hae?: number;
  /** `m`: uid of the mission the track belongs to. */
  mission: string;
  /** `stale`: epoch seconds, set while the marker has had no position; none when absent or malformed. */
  stale?: number;
};

export type UavopsItem =
  | UavopsMission
  | UavopsQuota
  | UavopsAssignment
  | UavopsDecline
  | UavopsTrack;

const HOUR_S = 3600;
const DAY_S = 24 * HOUR_S;
const WEEK_S = 7 * DAY_S;
const UNKNOWN_HAE = 9_999_999;

const HEX_UID = (prefix: string) => matching(new RegExp(`^uavops\\.${prefix}[0-9a-f]{32}$`), 43);
const MISSION_UID = HEX_UID("");
// The grammar of a quota's, an assignment's and a decline card's uid. `readUavops` also checks the hash after it.
const QUOTA_UID = HEX_UID("quo\\.");
const ASSIGNMENT_UID = HEX_UID("asg\\.");
const DECLINE_UID = HEX_UID("dec\\.");

const DRONE_TYPE = matching(/^[a-z0-9_]{1,16}$/, 16);
const callsign = text(24);

const rangeKm: Parse<number> = (value) => {
  if (value.length > 5 || !/^[0-9]{1,3}(\.[0-9])?$/.test(value)) return undefined;
  const km = Number(value);
  return km >= 0.1 ? km : undefined;
};

/** A quota's holder: a callsign (text with no comma or space) or an ORBAT id. */
const holder: Parse<string> = (value) =>
  callsign(value) !== undefined && !/[,\p{Z}]/u.test(value) ? value : unitId(value);

/** A window of `t0` and `t1` seconds, `t0` first and at most `longest` seconds long. */
const hoursOf = (f: Fields, time: number, longest: number): { start: number; end: number } => {
  const epoch = uavopsEpoch(time);
  const start = f.req("t0", epoch);
  const end = f.req("t1", epoch);
  return start < end && end <= start + longest ? { start, end } : drop();
};

const mission = (event: CotEvent, detail: Element, f: Fields, time: number): UavopsMission => {
  if (event.type !== "b-m-r" || !MISSION_UID(event.uid)) drop();
  const lines = remarkLines(detail);
  const { start, end } = hoursOf(f, time, DAY_S);
  return {
    k: "mis",
    ...envelopeOf(event, detail),
    points: linkPoints(detail, "b-m-p-w").flatMap(({ name, lat, lon }) =>
      name ? [{ name, lat, lon }] : [],
    ),
    note: noteFrom(lines, 2),
    number: f.req("n", whole(1, 999)),
    kind: f.req("kind", oneOf(MISSION_KINDS)),
    state: f.req("st", oneOf(MISSION_STATES)),
    start,
    end,
    modified: f.req("mod", uavopsEpoch(time)),
    priority: f.opt("pri", oneOf(PRIORITIES)) ?? "normal",
    team: f.opt("team", unitId),
    altitude: f.opt("alt", whole(0, 1000)),
    drone: f.opt("eq", DRONE_TYPE),
    corridor: f.opt("cor", cotUid),
    range: f.opt("rng", rangeKm),
    loiter: f.opt("loi", whole(0, 240)),
    target: f.opt("tgt", cotUid),
    track: f.opt("uas", cotUid),
    weather: f.opt("wx", oneOf(WEATHER_VERDICTS)),
    result: f.opt("res", oneOf(MISSION_RESULTS)),
    source: f.opt("src", oneOf(RESULT_SOURCES)),
    observer: f.opt("cby", callsign),
    requestId: f.opt("lnk", unitId),
    requester: f.opt("req", callsign),
    finds: f.opt("finds", whole(0, 99)),
    comment: f.soft("cmt", text(140)),
    reason: f.opt("reason", oneOf(DECLINE_REASONS)),
    changedBy: f.opt("by", callsign),
  };
};

const quota = (event: CotEvent, detail: Element, f: Fields, time: number): UavopsQuota => {
  if (event.type !== "b-m-p-s-m" || !QUOTA_UID(event.uid)) drop();
  const { start, end } = hoursOf(f, time, WEEK_S);
  return {
    k: "quo",
    ...envelopeOf(event, detail),
    to: f.req("to", holder),
    on: f.req("on", unitId),
    perDay: f.req("n", whole(1, 99)),
    start,
    end,
    by: f.req("by", callsign),
    modified: f.req("mod", uavopsEpoch(time)),
  };
};

const assignment = (
  event: CotEvent,
  detail: Element,
  f: Fields,
  time: number,
): UavopsAssignment => {
  if (event.type !== "b-m-p-s-m" || !ASSIGNMENT_UID(event.uid)) drop();
  return {
    k: "asg",
    ...envelopeOf(event, detail),
    point: pointOf(event),
    requestId: f.req("lnk", unitId),
    to: f.req("to", unitId),
    by: f.req("by", callsign),
    modified: f.req("mod", uavopsEpoch(time)),
  };
};

const decline = (event: CotEvent, detail: Element, f: Fields, time: number): UavopsDecline => {
  if (event.type !== "b-m-p-s-m" || !DECLINE_UID(event.uid)) drop();
  return {
    k: "dec",
    ...envelopeOf(event, detail),
    point: pointOf(event),
    requestId: f.req("lnk", unitId),
    on: f.req("on", unitId),
    reason: f.req("reason", oneOf(DECLINE_REASONS)),
    by: f.req("by", callsign),
    modified: f.req("mod", uavopsEpoch(time)),
  };
};

const DRONE_MARKER_UID = /^(uavops\.[0-9a-f]{32})\.drone$/;
/** `uavops.`, 32 hex and `.drone`. */
const DRONE_MARKER_UID_LENGTH = 45;

/** An air track: `a-[fhnu]-A`, or that and a further `-…`. */
const isAirTrack = (type: string): boolean => type.length <= 64 && /^a-[fhnu]-A(-|$)/.test(type);

const track = (event: CotEvent, detail: Element, f: Fields, time: number): UavopsTrack => {
  // Another publisher's air track may carry any uid, so only an empty one is refused.
  if (!isAirTrack(event.type) || event.uid.length < 1) drop();
  const missionUid = f.req("m", MISSION_UID);
  // A marker named `<mission uid>.drone` belongs to that mission and no other.
  const own =
    event.uid.length === DRONE_MARKER_UID_LENGTH
      ? DRONE_MARKER_UID.exec(event.uid)?.[1]
      : undefined;
  if (own !== undefined && own !== missionUid) drop();
  const { hae } = event;
  return {
    k: "trk",
    ...envelopeOf(event, detail),
    point: pointOf(event),
    hae: Number.isFinite(hae) && hae !== UNKNOWN_HAE ? hae : undefined,
    mission: missionUid,
    // The marker's `stale` lies within 30 days before the event's time and not after it.
    stale: f.soft("stale", uavopsEpoch(time, 0)),
  };
};

const parseUavops = (event: CotEvent): UavopsItem | null =>
  reading(() => {
    const { time, detail } = openEvent(event);
    const f = fieldsOf(ownElement(detail, "__uavops"), {
      attributes: 28,
      value: 64,
      unlimited: "cmt",
    });
    f.req("v", oneOf(["1"]));
    switch (f.req("k", oneOf(["mis", "quo", "asg", "dec", "trk"] as const))) {
      case "mis":
        return mission(event, detail, f, time);
      case "quo":
        return quota(event, detail, f, time);
      case "asg":
        return assignment(event, detail, f, time);
      case "dec":
        return decline(event, detail, f, time);
      case "trk":
        return track(event, detail, f, time);
    }
  });

/** The uid a card keyed by `key` must carry: `prefix` and the first 32 hex of the SHA-256 of the key's UTF-8 bytes. */
const keyedUid = async (prefix: string, key: string): Promise<string> =>
  `${prefix}${(await sha256Hex(new TextEncoder().encode(key))).slice(0, 32)}`;

/**
 * The UAVOps item an event carries, or `null` when it carries none, or one
 * this reader does not take: another kind, a `v` it does not know, the wrong
 * carrier, or an element the phones would drop whole. A quota, an assignment or a decline card is also null when
 * its uid is not the hash of its key, as on the phones. It never throws and never rejects.
 */
export const readUavops = async (event: CotEvent): Promise<UavopsItem | null> => {
  const item = parseUavops(event);
  if (item === null || (item.k !== "quo" && item.k !== "asg" && item.k !== "dec")) return item;
  try {
    const expected =
      item.k === "quo"
        ? await keyedUid("uavops.quo.", `${item.to}|${item.on}`)
        : await keyedUid(item.k === "asg" ? "uavops.asg." : "uavops.dec.", item.requestId);
    return item.uid === expected ? item : null;
  } catch {
    return null;
  }
};
