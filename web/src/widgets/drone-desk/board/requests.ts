import type { LatLon } from "../wire/checks.ts";
import { strictText, unitId } from "../wire/checks.ts";
import type { OdmainMark, OdmainRequest } from "../wire/odmain.ts";
import {
  type DeclineReason,
  MISSION_STATES,
  type MissionKind,
  PRIORITIES,
  type Priority,
  type UavopsAssignment,
  type UavopsDecline,
  type UavopsMission,
  type UavopsQuota,
} from "../wire/uavops.ts";
import { type Held, notAhead, type Read } from "./read.ts";
import type { DeskSetup } from "./setup.ts";
import { atOrUnder, quotasOn, unitOf } from "./setup.ts";
import { type Board, type Group, type Part, part, type Row } from "./types.ts";
import {
  AREA,
  askedAt,
  askedFor,
  declinedBy,
  EMPTY_TEXTS,
  KIND_WORDS,
  lapsesIn,
  markNotOnFeed,
  missionName,
  observedBy,
  onIt,
  PRIORITY_FLAG_WORDS,
  REASON_WORDS,
  RESULT_WORDS,
  seenAgo,
  STATE_WORDS,
  UNIT_NOT_KNOWN,
  WITH_A_TEAM,
  withUnit,
} from "./words.ts";

/**
 * The Requests page of UAVOps's HQ, as the desk says it: `Request.kt`, `Routing.kt`, `Inbox.kt`, `RequestLine.kt`,
 * `OnTarget.kt` and `RequestsPage.kt`, with what a phone holds and the desk lacks left out (spec Part 2). Times inside
 * are epoch seconds, as the wire and the Kotlin have them; `now` at the door is epoch milliseconds.
 */

/** The provider ODMain addresses UAVOps by: `Fires.kt` refuses any other. */
const PROVIDER = "fi.opendefence.atak.uavops";
/** `Requests.LAPSE_S`: an untaken request lapses two hours after it was asked. */
export const LAPSE_S = 120 * 60;
/** `RequestLine.LAPSE_WARN_S`: in the last 20 minutes before it, the row says so. */
const LAPSE_WARN_S = 20 * 60;
/** `Requests.OLD_MARK_S`: how much older than its request the mark may be before the row says when it was seen. */
const OLD_MARK_S = 120;
/** `DeclineCards.KEEP_AFTER_S`: a decline card is kept two days after its `mod`. */
export const DECLINE_KEEP_S = 2 * 86_400;
/** `OnTarget.SAME_PLACE_M`, `LAPSED_S` and `MAX`. */
const SAME_PLACE_M = 50;
const BUSY_GRACE_S = 900;
const ON_TARGET_MAX = 3;
/** ODMain's stand-in for a mark name it may not show. */
const NAMELESS = "◆";
/** `Geo.EARTH_M`. */
const EARTH_M = 6_371_008.8;

/** `Who`: the asker's pick of whom to ask, the third value of `x`. */
export type Who = { kind: "hq" } | { kind: "any" } | { kind: "unit"; value: string };

/** The Kotlin `Request`, built from the feeds (the source of each field is in the report). */
export type FireRequest = {
  id: string;
  target: string;
  priority: Priority;
  kind: Extract<MissionKind, "strike" | "recon">;
  /** When it was asked, epoch seconds. */
  ts: number;
  requester?: string;
  unit?: string;
  /** The mark's placing time, epoch seconds. */
  seen?: number;
  name?: string;
  area: boolean;
  who?: Who;
  /** The line of the latest answer that rejected it. */
  declined?: string;
};

/** `Route.Why`. */
export type Why = "picked" | "no-quota" | "used-up" | "outside-hours" | "no-mark";

/**
 * `Route`, rule 1 left out: where a request that no mission has taken goes. `declined` is `Route.Declined`, either
 * setting: the unit `on` declined it with a decline card, after it was asked of that unit (no `by`) or after the newest
 * assignment gave it to that unit (`by` the callsign that assigned it). With quotas and corridors on, it waits for the
 * HQ again; with them off the Decline told the asker too, so the request is `ended`.
 */
export type OpenRoute =
  | { kind: "assigned"; to: string; by: string }
  | { kind: "quota"; on: string; quota: UavopsQuota }
  | { kind: "hq"; why: Why }
  | { kind: "team"; value: string }
  | { kind: "declined"; on: string; reason: DeclineReason; by?: string; ended: boolean }
  | { kind: "teams" };
export type Route = OpenRoute | { kind: "taken"; mission: UavopsMission };

/** Everything the routing rule reads. */
export type Scene = {
  /** Quotas and corridors are on. */
  quotasOn: boolean;
  missions: readonly UavopsMission[];
  assignments: readonly UavopsAssignment[];
  /** The decline cards that hold: not ahead of the clock, and not past their keep time (`DeclineCards`). */
  declines: readonly UavopsDecline[];
  quotas: readonly UavopsQuota[];
  /** Every request held, lapsed ones too: they count toward a day's quota. */
  requests: readonly FireRequest[];
  /** Epoch seconds. */
  now: number;
  /** The epoch second of the local midnight of `now`. */
  todayStart: number;
  /** `isAtOrUnder`: ODMain's chain, as the setup has it. */
  isAtOrUnder: (unit: string, above: string) => boolean;
  /** `Read.picks`: a unit's value in a request's pick. A unit with no entry here cannot be picked. */
  values: ReadonlyMap<string, string>;
};

/** `Whos.of`: the pick a request's `x` names, undefined for none (`hq`, `any`, a unit's value; else no pick). */
export const whoOf = (wire: string | undefined): Who | undefined => {
  if (wire === "hq") return { kind: "hq" };
  if (wire === "any") return { kind: "any" };
  return wire !== undefined && /^u[0-9a-f]{10}$/.test(wire)
    ? { kind: "unit", value: wire }
    : undefined;
};

/** The units a pick can name, by value: the one unit whose value it is; none when no unit has it or several do. */
export type Picks = ReadonlyMap<string, string | undefined>;

/** The `Picks` of `known`: each distinct unit under its value in `values`; a unit with no value there is left out. */
export const pickIndex = (known: readonly string[], values: ReadonlyMap<string, string>): Picks => {
  const picks = new Map<string, string | undefined>();
  for (const unit of new Set(known)) {
    const value = values.get(unit);
    if (value !== undefined) picks.set(value, picks.has(value) ? undefined : unit);
  }
  return picks;
};

/** `Whos.resolve`: the one distinct unit among those `picks` indexes whose value is `value`; undefined for none or several. */
export const resolveUnit = (value: string, picks: Picks): string | undefined => picks.get(value);

/**
 * `Whos.known`: the units the cards name, the quotas' units and unit holders and the assignments' units. The desk
 * holds no team cards and no My unit.
 */
export const knownUnits = (s: Pick<Scene, "quotas" | "assignments">): string[] => [
  ...s.quotas.flatMap((q) => [q.on, ...(unitId(q.to) === undefined ? [] : [q.to])]),
  ...s.assignments.map((a) => a.to),
];

// The request.

/**
 * The request's name, as `Fires.request` reads `name`: the mark's, after the plugin's label and `: ` in the request's
 * callsign; none for ODMain's stand-in for a name it may not show, or a text the family refuses.
 */
export const requestNameOf = (callsign: string | undefined): string | undefined => {
  if (callsign === undefined) return undefined;
  const at = callsign.indexOf(": ");
  const name = at < 0 ? callsign : callsign.slice(at + 2);
  return name === NAMELESS ? undefined : strictText(64)(name);
};

/** The line of the latest answer that rejected request `id`: the answerer's own word, as it came. */
const declinedLine = (answers: Read["answers"], id: string): string | undefined => {
  let latest: Read["answers"][number] | undefined;
  for (const a of answers) {
    if (
      a.item.id === id &&
      a.item.state === "rej" &&
      (latest === undefined || a.time > latest.time)
    ) {
      latest = a;
    }
  }
  return latest?.item.line;
};

/** The requests addressed to UAVOps: ODMain hands it no other (`Fires.kt`). */
export const addressedToUavops = (requests: Read["requests"]): Read["requests"] =>
  requests.filter(({ item }) => item.provider === PROVIDER);

/**
 * What a quota's count reads of a request: when it was asked (the asked time, else the copy's CoT time; never ahead of
 * `nowS`, as `Fires.request` files it), who asked (the author's callsign, a text of 1 to 24 characters) and from which
 * unit. Epoch seconds.
 */
export type Asked = Pick<FireRequest, "ts" | "requester" | "unit">;

/** The `Asked` facts of one request held on the fires feed. */
export const askedOf = ({ item, time }: Held<OdmainRequest>, nowS: number): Asked => ({
  ts: Math.min(item.askedAt ?? Math.floor(time / 1000), nowS),
  requester: strictText(24)(item.author?.callsign ?? ""),
  unit: item.unit,
});

/** `Fires.request` and `Request.withMark`: the request as UAVOps's phone holds it, from the feeds. `nowS` is epoch seconds. */
export const fireRequest = (
  held: Held<OdmainRequest>,
  mark: OdmainMark | undefined,
  declined: string | undefined,
  nowS: number,
): FireRequest => {
  const { item } = held;
  const [first, second, third] = item.choices ?? [];
  const kind = first === "strike" || first === "recon" ? first : item.area ? "recon" : "strike";
  return {
    id: item.id,
    target: item.target,
    area: item.area,
    kind,
    priority: PRIORITIES.find((p) => p === second) ?? "normal",
    ...askedOf(held, nowS),
    seen: mark?.placedAt,
    name: requestNameOf(item.name),
    who: whoOf(third),
    declined,
  };
};

/** `Request.lapsed`. */
const lapsed = (r: FireRequest, nowS: number): boolean => nowS - r.ts >= LAPSE_S;

/** `RequestLine.lapseMinutes`: whole minutes to the lapse, rounded up and at least 1, of `left` seconds. */
export const lapseMinutes = (left: number): number => Math.max(1, Math.ceil(left / 60));

/** The one of `list` with the newest `modified`; the first of equals, as `maxByOrNull` gives it. */
const newest = <T extends { modified: number }>(list: readonly T[]): T | undefined =>
  list.reduce<T | undefined>(
    (best, x) => (best === undefined || x.modified > best.modified ? x : best),
    undefined,
  );

// Routing.

/** `Routing.speaks`: whether a quota to `to` covers `r`: `to` is its requester's callsign, or its unit or a unit above it. */
const speaks = (
  r: Asked,
  to: string,
  isAtOrUnder: (unit: string, above: string) => boolean,
): boolean =>
  (r.requester !== undefined && r.requester === to) ||
  (r.unit !== undefined && isAtOrUnder(r.unit, to));

/**
 * `Routing.usedToday`: the requests of `requests` from `todayStart` on that a quota to `to` covers, by their requester's
 * callsign or by their unit being `to` or under it (`isAtOrUnder`).
 */
export const usedToday = (
  to: string,
  requests: readonly Asked[],
  todayStart: number,
  isAtOrUnder: (unit: string, above: string) => boolean,
): number => requests.filter((r) => r.ts >= todayStart && speaks(r, to, isAtOrUnder)).length;

/** The mission that took request `id`: planned from it, neither cancelled nor aborted; the newest change wins. */
export const takenBy = (s: Pick<Scene, "missions">, id: string): UavopsMission | undefined =>
  newest(
    s.missions.filter((m) => m.requestId === id && m.state !== "cancel" && m.state !== "abort"),
  );

/** The newest assignment of request `id`. */
const assignmentOf = (s: Scene, id: string): UavopsAssignment | undefined =>
  newest(s.assignments.filter((a) => a.requestId === id));

/** `Routing.untaken`: where the request was before a mission took it, a decline card left out. */
const untaken = (r: FireRequest, s: Scene): OpenRoute => {
  const assignment = assignmentOf(s, r.id);
  if (assignment) return { kind: "assigned", to: assignment.to, by: assignment.by };
  const who = r.who;
  if (!s.quotasOn) {
    return who?.kind === "unit" ? { kind: "team", value: who.value } : { kind: "teams" };
  }
  if (who?.kind === "hq") return { kind: "hq", why: "picked" };
  if (who?.kind === "any") return { kind: "teams" };
  const asked = who?.kind === "unit" ? who : undefined;
  // A pick that no valid quota of the asker sends there goes straight to the unit; no pick goes to the HQ.
  const miss = (why: Why): OpenRoute =>
    asked ? { kind: "team", value: asked.value } : { kind: "hq", why };
  if (r.requester === undefined && r.unit === undefined) return miss("no-mark");
  // A pick of a unit counts only the quotas on that very unit.
  const ofHolder = s.quotas.filter(
    (q) => speaks(r, q.to, s.isAtOrUnder) && (!asked || s.values.get(q.on) === asked.value),
  );
  if (ofHolder.length === 0) return miss("no-quota");
  const inHours = ofHolder.filter((q) => q.start <= s.now && s.now <= q.end);
  if (inHours.length === 0) return miss("outside-hours");
  // A request counts the holder's requests made before it: the first of n a day is never the one that is over.
  const before = s.requests.filter((o) => o.ts < r.ts || (o.ts === r.ts && o.id < r.id));
  const q = newest(
    inHours.filter((c) => usedToday(c.to, before, s.todayStart, s.isAtOrUnder) < c.perDay),
  );
  return q ? { kind: "quota", on: q.on, quota: q } : miss("used-up");
};

/**
 * `Routing.routeUntaken`: where the request was before a mission took it. With either setting, the newest decline card
 * for it makes it `declined`: one from the unit asked, when no assignment names the request, or one from the unit the
 * newest assignment names, when the card's `mod` is greater than the assignment's. A card from a unit the request is no
 * longer assigned to, or one not newer than the assignment, is ignored. With quotas and corridors off the team's Decline
 * told the asker too, so the decline is `ended`.
 */
export const routeUntaken = (r: FireRequest, s: Scene): OpenRoute => {
  const route = untaken(r, s);
  const d = newest(s.declines.filter((c) => c.requestId === r.id));
  if (d === undefined) return route;
  const ended = !s.quotasOn;
  // The unit asked declined it: the HQ lists it.
  if (route.kind === "team" && s.values.get(d.on) === route.value) {
    return { kind: "declined", on: d.on, reason: d.reason, ended };
  }
  // The unit assigned declined it after the assignment: the HQ and the assigner list it.
  const assignment =
    route.kind === "assigned" && route.to === d.on ? assignmentOf(s, r.id) : undefined;
  if (assignment !== undefined && d.modified > assignment.modified) {
    return { kind: "declined", on: d.on, reason: d.reason, by: assignment.by, ended };
  }
  return route;
};

/** `Routing.route`: where `r` goes at `s.now`. */
export const routeOf = (r: FireRequest, s: Scene): Route => {
  const mission = takenBy(s, r.id);
  return mission ? { kind: "taken", mission } : routeUntaken(r, s);
};

// On the target.

/** `Geo.distance`: great-circle metres. Kept here: a widget may not import `tak/geo/`. */
const distanceM = (a: LatLon, b: LatLon): number => {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
};

/**
 * `OnTarget.of`: the missions whose `target` is `target`, or whose target point (`pointOf`) lies within 50 m of `at`;
 * the newest change first, at most 3.
 */
export const onTarget = (
  missions: readonly UavopsMission[],
  target: string,
  at: LatLon | undefined,
  pointOf: (target: string) => LatLon | undefined,
): UavopsMission[] =>
  missions
    .filter((m) => {
      if (m.target === target) return true;
      const there = m.target === undefined ? undefined : pointOf(m.target);
      return at !== undefined && there !== undefined && distanceM(there, at) <= SAME_PLACE_M;
    })
    .sort((a, b) => b.modified - a.modified)
    .slice(0, ON_TARGET_MAX);

const isOver = (m: UavopsMission): boolean =>
  MISSION_STATES.indexOf(m.state) >= MISSION_STATES.indexOf("exp");

/**
 * `OnTarget.busy`: the first of `list` whose sortie is not over and that is Executing, or Accepted with its window
 * not ended more than 15 minutes before `nowS`.
 */
export const busyOn = (list: readonly UavopsMission[], nowS: number): UavopsMission | undefined =>
  list.find(
    (m) => !isOver(m) && (m.state === "exe" || (m.state === "acc" && m.end + BUSY_GRACE_S >= nowS)),
  );

// Rows.

/** The local midnight of `ms`, epoch seconds: the day a quota counts in. */
export const dayStart = (ms: number): number => {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  return Math.floor(day.getTime() / 1000);
};

type Look = {
  setup: DeskSetup;
  /** Epoch milliseconds, and seconds. */
  now: number;
  nowS: number;
  scene: Scene;
  marks: ReadonlyMap<string, OdmainMark>;
  /** The units the cards name, by pick value: built once for the whole board. */
  picks: Picks;
};

/** `RequestsPage.titleOf`: the mark's name, else the request's name, else the kind; a mark with no point is not here. */
const titleOf = (r: FireRequest, mark: OdmainMark | undefined): string => {
  if (mark?.point === undefined) return r.name ?? KIND_WORDS[r.kind];
  return mark.name?.trim() ? mark.name : (r.name ?? r.id);
};

/**
 * The unit a row of group 2 is with, none when the route names no unit the desk knows: the assignment's, the quota's, or
 * the unit the asker picked when the cards name it (`RequestLine.parts`: `assigned?.to ?: asked`). The quota's is the
 * desk's own addition: a phone's row of its own unit says nothing. A declined route is with none: its own part says
 * who declined it.
 */
const withWhom = (route: OpenRoute, asked: string | undefined, look: Look): string | undefined => {
  if (route.kind === "assigned") return unitOf(look.setup, route.to);
  if (route.kind === "quota") return unitOf(look.setup, route.on);
  return asked === undefined ? undefined : unitOf(look.setup, asked);
};

/**
 * `RequestLine.parts`, with `Inboxes.waiting` as the desk has it: nobody has the request yet, it is the HQ's or any
 * team's, or a team declined it and the HQ waits for it again.
 */
const openRow = (r: FireRequest, route: OpenRoute, look: Look): Row => {
  const mark = look.marks.get(r.target);
  const nameless = mark?.point === undefined && r.name === undefined;
  const left = LAPSE_S - (look.nowS - r.ts);
  const asked = route.kind === "team" ? resolveUnit(route.value, look.picks) : undefined;
  const askedUnknown = route.kind === "team" && asked === undefined;
  const withUnitName = withWhom(route, asked, look);
  const old = r.seen !== undefined && r.ts - r.seen > OLD_MARK_S ? r.seen : undefined;
  const busy = busyOn(
    onTarget(look.scene.missions, r.target, mark?.point, (id) => look.marks.get(id)?.point),
    look.nowS,
  );
  const parts: (Part | null)[] = [
    r.declined === undefined ? null : part(r.declined, "warning"),
    mark?.point === undefined && !nameless ? part(markNotOnFeed(r.area), "warning") : null,
    withUnitName === undefined ? null : part(withUnit(withUnitName), "plain"),
    route.kind === "declined"
      ? part(
          declinedBy(unitOf(look.setup, route.on), REASON_WORDS[route.reason].toLowerCase()),
          "warning",
        )
      : null,
    nameless ? null : part(KIND_WORDS[r.kind], "dimmed"),
    r.area ? part(AREA, "dimmed") : null,
    part(askedAt(r.ts * 1000, look.now, r.requester), "dimmed"),
    nameless ? part(markNotOnFeed(r.area), "warning") : null,
    askedUnknown ? part(askedFor(UNIT_NOT_KNOWN), "dimmed") : null,
    old === undefined ? null : part(seenAgo(old * 1000, look.now), "warning"),
    left <= LAPSE_WARN_S ? part(lapsesIn(lapseMinutes(left)), "warning") : null,
    busy ? part(onIt(missionName(busy.kind, busy.number)), "warning") : null,
  ];
  const flag =
    r.priority === "normal"
      ? undefined
      : part(PRIORITY_FLAG_WORDS[r.priority], r.priority === "high" ? "warning" : "dimmed");
  return { key: r.id, title: titleOf(r, mark), flag, parts: parts.filter((p) => p !== null) };
};

/** `RequestsPage.takenRow`. */
const takenRow = (r: FireRequest, m: UavopsMission, look: Look): Row => {
  const mark = look.marks.get(r.target);
  const nameless = mark?.point === undefined && r.name === undefined;
  const parts: (Part | null)[] = [
    part(missionName(m.kind, m.number), "dimmed"),
    part(STATE_WORDS[m.state], "plain"),
    nameless ? part(markNotOnFeed(r.area), "warning") : null,
    m.result === undefined ? null : part(RESULT_WORDS[m.result], "dimmed"),
    m.source === "obs" && m.observer !== undefined ? part(observedBy(m.observer), "dimmed") : null,
    m.team === undefined ? null : part(unitOf(look.setup, m.team), "dimmed"),
  ];
  return { key: r.id, title: titleOf(r, mark), parts: parts.filter((p) => p !== null) };
};

/**
 * The requests page: the open requests that wait (a team's Decline waits for the HQ again), those already with a team
 * (and the requests a team's Decline ended), and the taken ones (`Inboxes.of` for an HQ that covers every unit). A
 * request leaves 120 minutes after it was asked, taken or not.
 */
export const requestsOf = (read: Read, setup: DeskSetup, now: number): Board["requests"] => {
  const nowS = Math.floor(now / 1000);
  const marks = new Map<string, OdmainMark>();
  for (const { item } of read.marks) if (!marks.has(item.uid)) marks.set(item.uid, item);
  const requests = addressedToUavops(read.requests).map((held) =>
    fireRequest(held, marks.get(held.item.target), declinedLine(read.answers, held.item.id), nowS),
  );
  const scene: Scene = {
    quotasOn: quotasOn(setup),
    missions: notAhead(read.missions, nowS).map(({ item }) => item),
    assignments: notAhead(read.assignments, nowS).map(({ item }) => item),
    declines: notAhead(read.declines, nowS)
      .map(({ item }) => item)
      .filter((d) => d.modified + DECLINE_KEEP_S >= nowS),
    quotas: notAhead(read.quotas, nowS).map(({ item }) => item),
    requests,
    now: nowS,
    todayStart: dayStart(now),
    isAtOrUnder: (unit, above) => atOrUnder(setup, unit, above),
    values: read.picks,
  };
  const picks = pickIndex(knownUnits(scene), read.picks);
  const look: Look = { setup, now, nowS, scene, marks, picks };

  // `Requests.ranked`: open, High first, then Normal, then Low, and within a priority the oldest first.
  const ranked = requests
    .filter((r) => !lapsed(r, nowS))
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.ts - b.ts);
  const waiting: Row[] = [];
  const withTeam: Row[] = [];
  const taken: { row: Row; modified: number }[] = [];
  for (const r of ranked) {
    const route = routeOf(r, scene);
    if (route.kind === "taken") {
      taken.push({ row: takenRow(r, route.mission, look), modified: route.mission.modified });
    } else {
      // A team's Decline waits for the HQ again, unless it ended the request (quotas and corridors off).
      const waits =
        route.kind === "hq" ||
        route.kind === "teams" ||
        (route.kind === "declined" && !route.ended);
      (waits ? waiting : withTeam).push(openRow(r, route, look));
    }
  }
  // The newest mission change first.
  const takenRows = taken.sort((a, b) => b.modified - a.modified).map(({ row }) => row);

  const groups: Group[] = [];
  if (waiting.length > 0) groups.push({ rows: waiting });
  if (withTeam.length > 0) groups.push({ heading: WITH_A_TEAM, rows: withTeam });
  // The phone's heading stands over the taken rows too, so a list with no row of group 2 gives it to them.
  if (takenRows.length > 0) {
    groups.push(
      withTeam.length > 0 ? { rows: takenRows } : { heading: WITH_A_TEAM, rows: takenRows },
    );
  }
  return { waiting: waiting.length, groups, empty: EMPTY_TEXTS.requests };
};
