import { formatCoord } from "../../tak/coords.ts";
import { displayMgrs } from "../../tak/mgrs.ts";
import { KEEP_S } from "../drone-desk/board/missions.ts";
import { notAhead, type Read } from "../drone-desk/board/read.ts";
import {
  addressedToUavops,
  dayStart,
  DECLINE_KEEP_S,
  fireRequest,
  LAPSE_S,
  type OpenRoute,
  requestNameOf,
  routeUntaken,
  type Scene,
  takenBy,
} from "../drone-desk/board/requests.ts";
import { atOrUnder, type DeskSetup, pathOf, quotasOn } from "../drone-desk/board/setup.ts";
import type { LatLon } from "../drone-desk/wire/checks.ts";
import type { AnswerState, OdmainMark, OdmainRequest } from "../drone-desk/wire/odmain.ts";
import type {
  MissionKind,
  MissionState,
  Priority,
  UavopsAssignment,
  UavopsMission,
} from "../drone-desk/wire/uavops.ts";

// What the drone views show of UAVOps (the OpenDefence ATAK plugin): the FOO requests addressed to it and the
// missions its teams fly, read from the TAK feeds by drone-desk's readers. HQ may assign or decline an open request
// (`uavops-write.ts`); missions stay read only.

/** A mission state as the drone views say it. */
export const TAK_STATE_WORDS: Record<MissionState, string> = {
  plan: "Suunniteltu",
  acc: "Hyväksytty",
  exe: "Lennossa",
  exp: "Käytetty",
  lnd: "Laskeutunut",
  lost: "Menetetty",
  done: "Valmis",
  abort: "Keskeytetty",
  cancel: "Peruttu",
};

/** What a request that no mission has taken yet is in. */
export const TAK_REQUEST_STATE = "Pyyntö";

/** What a request that an assignment gave to a unit is in, with the unit's path. */
export const assignedState = (path: string): string => `Kohdistettu: ${path}`;

export const TAK_KIND_WORDS: Record<MissionKind, string> = {
  recon: "Tiedustelu",
  strike: "Vaikuttaminen",
  other: "Muu",
};

export const TAK_PRIORITY_WORDS: Record<Priority, string> = {
  high: "Kiireellinen",
  normal: "Normaali",
  low: "Matala",
};

/** A unit the setup does not name. */
export const UNKNOWN_UNIT = "Tuntematon yksikkö";

/**
 * The states of a mission that is not over for TOC: before Done, Aborted and Cancelled. Expended, Landed and Lost
 * stay, as their report is still open (drone-desk's `OVER_NOT_FINAL`); Aborted is final there, and frees its request.
 */
export const UNFINISHED: ReadonlySet<MissionState> = new Set([
  "plan",
  "acc",
  "exe",
  "exp",
  "lnd",
  "lost",
]);

/** What HQ needs to act on an open request: the facts its assignment and its answers are built from. */
export type TakRequestFacts = {
  /** The request id. */
  id: string;
  /** The target mark's point and name, from the FIRES feed: an assignment goes there. None when the mark is not there. */
  markPoint?: LatLon;
  markName?: string;
  /** The request's own point: an answer goes there. */
  point?: LatLon;
  /** The asker's callsign. */
  requester?: string;
  /** The newest assignment of the request: the unit's ORBAT id and its `mod`, epoch seconds. */
  assigned?: { to: string; modified: number };
  /**
   * Whether HQ may decline it and the asker is told (`Declines.tells` for an HQ with no My unit): no mission names the
   * request in any state, and it is not asked of every team or of one unit (either may still take it).
   */
  declinable: boolean;
  /** Why HQ may not decline it, when it may not. */
  notDeclinable?: NotDeclinable;
  /** The answers on the FIRES feed to it, by uid: an answer of BattleLog's own is under its device's uid. */
  answers: { uid: string; state: AnswerState }[];
};

/** One UAVOps item as a drone view lists it. Times are epoch milliseconds. */
export type TakTask = {
  /** The CoT uid: the dashboard's `?tak=` selection. */
  uid: string;
  source: "request" | "mission";
  title: string;
  kind: string;
  priority: string;
  urgent: boolean;
  state: string;
  /** The target's MGRS, when its point is known. */
  target?: string;
  /** The asker's callsign. */
  asker?: string;
  /** The asker's unit, as an ORBAT path. */
  askerUnit?: string;
  /** The mission's team, as an ORBAT path. */
  team?: string;
  start?: number;
  end?: number;
  /** When the request was asked. */
  askedAt?: number;
  /** What the lists sort by: when it was asked, or when the mission's window starts. */
  at: number;
  /** A request's facts for HQ's actions; none on a mission. */
  request?: TakRequestFacts;
};

export const mgrsOf = (point: LatLon | undefined): string | undefined =>
  point === undefined ? undefined : displayMgrs(formatCoord([point.lon, point.lat], "mgrs"));

const unitPath = (setup: DeskSetup, id: string | undefined): string | undefined =>
  id === undefined ? undefined : (pathOf(setup, id) ?? UNKNOWN_UNIT);

const named = (name: string | undefined): string | undefined => (name?.trim() ? name : undefined);

/**
 * Why HQ may not decline a request: a mission named it (`mission`, an `acc` went out), it is asked of every team
 * (`teams`) or of one unit (`unit`), either of which may still take it, or the unit asked declined it itself
 * (`unit-declined`).
 */
export type NotDeclinable = "mission" | "teams" | "unit" | "unit-declined";

/**
 * `Declines.tells` for HQ with no My unit: never for a request asked of every team or of one unit, either of which may
 * still take it; always otherwise. A team's decline card leaves the route it declined: by an assignment (`by`), or the
 * unit asked. Undefined when HQ tells the asker, else why not.
 */
const whyNotTold = (route: OpenRoute): NotDeclinable | undefined => {
  if (route.kind === "teams") return "teams";
  if (route.kind === "team") return "unit";
  if (route.kind === "declined" && route.by === undefined) return "unit-declined";
  return undefined;
};

/** The target marks on the fires feed by uid, the first copy of each. */
export const marksOf = (read: Read): Map<string, OdmainMark> => {
  const marks = new Map<string, OdmainMark>();
  for (const { item } of read.marks) if (!marks.has(item.uid)) marks.set(item.uid, item);
  return marks;
};

/** The requests addressed to UAVOps by id, the last copy of each: what a mission was planned from. */
export const requestsById = (read: Read): Map<string, OdmainRequest> =>
  new Map(addressedToUavops(read.requests).map(({ item }) => [item.id, item] as const));

/** A mission's name: its target mark's, else its request's, else its kind and number ("Tiedustelu 7"). */
export const missionTitle = (
  m: Pick<UavopsMission, "kind" | "number" | "requestId">,
  mark: Pick<OdmainMark, "name"> | undefined,
  requests: ReadonlyMap<string, Pick<OdmainRequest, "name">>,
): string => {
  const asked = m.requestId === undefined ? undefined : requests.get(m.requestId);
  return named(mark?.name) ?? requestNameOf(asked?.name) ?? `${TAK_KIND_WORDS[m.kind]} ${m.number}`;
};

/**
 * What the routing rule reads at `now` (epoch milliseconds), as the phones hold it: copies not ahead of the clock,
 * decline cards still kept, and the requests addressed to UAVOps.
 */
export const sceneOf = (
  read: Read,
  setup: DeskSetup,
  now: number,
): { scene: Scene; addressed: Read["requests"] } => {
  const nowS = Math.floor(now / 1000);
  const missions = notAhead(read.missions, nowS).map(({ item }) => item);
  const addressed = addressedToUavops(read.requests);
  const scene: Scene = {
    quotasOn: quotasOn(setup),
    missions,
    assignments: notAhead(read.assignments, nowS).map(({ item }) => item),
    declines: notAhead(read.declines, nowS)
      .map(({ item }) => item)
      .filter((d) => d.modified + DECLINE_KEEP_S >= nowS),
    quotas: notAhead(read.quotas, nowS).map(({ item }) => item),
    requests: addressed.map((held) => fireRequest(held, undefined, undefined, nowS)),
    now: nowS,
    todayStart: dayStart(now),
    isAtOrUnder: (unit, above) => atOrUnder(setup, unit, above),
    values: read.picks,
  };
  return { scene, addressed };
};

/**
 * The UAVOps items TOC has open at `now` (epoch milliseconds): the requests addressed to UAVOps that have not lapsed,
 * that no mission (other than a cancelled or aborted one) has taken and that no answer rejected, and the missions not
 * Done, Aborted or Cancelled whose window ended at most a week ago. Copies whose `mod` is too far ahead of the clock
 * are left out, as the phones leave them out. A request an assignment gave to a unit says so. Requests first, then
 * missions, each in the feed's order.
 */
export const takTasks = (read: Read, setup: DeskSetup, now: number): TakTask[] => {
  const nowS = Math.floor(now / 1000);
  const marks = marksOf(read);
  const { scene, addressed } = sceneOf(read, setup, now);
  const { missions } = scene;

  const requests = addressed.flatMap((held): TakTask[] => {
    const mark = marks.get(held.item.target);
    const r = fireRequest(held, mark, undefined, nowS);
    if (nowS - r.ts >= LAPSE_S || takenBy({ missions }, r.id) !== undefined) return [];
    const answers = read.answers.filter(({ item }) => item.id === r.id);
    // A rejected request is over for its asker: ODMain takes no answer after `rej`.
    if (answers.some(({ item }) => item.state === "rej")) return [];
    let assigned: UavopsAssignment | undefined;
    for (const a of scene.assignments)
      if (a.requestId === r.id && (assigned === undefined || a.modified > assigned.modified))
        assigned = a;
    const assignedTo = assigned && (pathOf(setup, assigned.to) ?? UNKNOWN_UNIT);
    // A mission that names the request in any state has answered `acc`, after which no `rej` may come.
    const pastAcc = missions.some((m) => m.requestId === r.id);
    const notDeclinable = pastAcc ? "mission" : whyNotTold(routeUntaken(r, scene));
    return [
      {
        uid: held.item.uid,
        source: "request",
        title: named(mark?.name) ?? r.name ?? TAK_KIND_WORDS[r.kind],
        kind: TAK_KIND_WORDS[r.kind],
        priority: TAK_PRIORITY_WORDS[r.priority],
        urgent: r.priority === "high",
        state: assignedTo === undefined ? TAK_REQUEST_STATE : assignedState(assignedTo),
        target: mgrsOf(mark?.point ?? held.item.point),
        asker: r.requester,
        askerUnit: unitPath(setup, r.unit),
        team: assignedTo,
        askedAt: r.ts * 1000,
        end: (r.ts + LAPSE_S) * 1000,
        at: r.ts * 1000,
        request: {
          id: r.id,
          markPoint: mark?.point,
          markName: mark?.name,
          point: held.item.point,
          requester: r.requester,
          assigned: assigned && { to: assigned.to, modified: assigned.modified },
          declinable: notDeclinable === undefined,
          notDeclinable,
          answers: answers.map(({ item }) => ({ uid: item.uid, state: item.state })),
        },
      },
    ];
  });

  const requestNames = requestsById(read);
  const flying = missions
    .filter((m) => UNFINISHED.has(m.state) && nowS <= m.end + KEEP_S)
    .map((m): TakTask => {
      const mark = m.target === undefined ? undefined : marks.get(m.target);
      return {
        uid: m.uid,
        source: "mission",
        title: missionTitle(m, mark, requestNames),
        kind: TAK_KIND_WORDS[m.kind],
        priority: TAK_PRIORITY_WORDS[m.priority],
        urgent: m.priority === "high",
        state: TAK_STATE_WORDS[m.state],
        target: mgrsOf(mark?.point),
        asker: m.requester,
        team: unitPath(setup, m.team),
        start: m.start * 1000,
        end: m.end * 1000,
        at: m.start * 1000,
      };
    });
  return [...requests, ...flying];
};
