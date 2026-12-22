import type { TakItem } from "../../tak/cot.ts";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { KEEP_S } from "../drone-desk/board/missions.ts";
import { notAhead, type Read } from "../drone-desk/board/read.ts";
import {
  fireRequest,
  LAPSE_S,
  type OpenRoute,
  requestNameOf,
  routeUntaken,
  takenBy,
} from "../drone-desk/board/requests.ts";
import { type DeskSetup, pathOf } from "../drone-desk/board/setup.ts";
import type { UavopsMission } from "../drone-desk/wire/uavops.ts";
import {
  marksOf,
  mgrsOf,
  sceneOf,
  TAK_KIND_WORDS,
  TAK_PRIORITY_WORDS,
  TAK_STATE_WORDS,
  UNFINISHED,
} from "./uavops.ts";
import type { Asker, Taking } from "./uavops-mission.ts";

// A drone team's UAVOps work, as the team's phone lists it (`Inboxes.of` for `Role.TEAM`, `Missions.list`
// MINE_ACTIVE): the open requests that route to the team's unit, to every team or to its unit as the asker's pick, and
// the unit's missions that are not over for good. Pure.

/** A request the team may take: what the row shows, and what taking it writes from. */
export type TeamRequest = {
  uid: string;
  title: string;
  kind: string;
  priority: string;
  urgent: boolean;
  target?: string;
  asker?: string;
  /** When it was asked, epoch milliseconds. */
  askedAt: number;
  /** What the mission is planned from; none while the target mark is not on the fires feed, or is no target. */
  taking?: Taking;
  answering: Asker;
};

/** One of the unit's missions: what the row shows, and the event TAK holds that its next state is written over. */
export type TeamMission = {
  uid: string;
  title: string;
  mission: UavopsMission;
  state: string;
  kind: string;
  target?: string;
  /** The window, epoch milliseconds. */
  start: number;
  end: number;
  /** The copy on the drone feed. */
  event?: CotEvent;
  /** The request it took, while the fires feed holds it. */
  answering?: Asker;
};

export type TeamWork = { requests: TeamRequest[]; missions: TeamMission[]; highest: number };

/** `Planner.targetFits` for a mark: a hostile or unknown CoT type. */
const fits = (type: string): boolean => type.startsWith("a-h-") || type.startsWith("a-u-");

/**
 * `Inboxes.here` for `Role.TEAM` whose My unit is `unit`: the newest assignment or a valid quota names the unit, the
 * request is asked of every team, or the asker picked the unit (`value`, its pick value).
 */
const forTeam = (route: OpenRoute, unit: string, value: string | undefined): boolean => {
  switch (route.kind) {
    case "assigned":
      return route.to === unit;
    case "quota":
      return route.on === unit;
    case "teams":
      return true;
    case "team":
      return value !== undefined && route.value === value;
    default:
      return false;
  }
};

const named = (name: string | undefined): string | undefined => (name?.trim() ? name : undefined);

/**
 * The work of the team whose unit is `unit` (and whose pick value is `value`) at `now`, epoch milliseconds, read from
 * the feeds: the open requests for it (not lapsed, not taken, not rejected), then its missions that are not Done,
 * Aborted or Cancelled and whose window ended at most a week ago, each in the feed's order. `uav` is the drone feed's
 * items, whose events a step is written over. `highest` is the highest mission number of the unit's on the feed.
 */
export const teamWork = (
  read: Read,
  uav: readonly TakItem[],
  setup: DeskSetup,
  unit: string,
  value: string | undefined,
  now: number,
): TeamWork => {
  const nowS = Math.floor(now / 1000);
  const marks = marksOf(read);
  const markTypes = new Map<string, string>();
  for (const { item, type } of read.marks)
    if (!markTypes.has(item.uid)) markTypes.set(item.uid, type);
  const { scene, addressed } = sceneOf(read, setup, now);

  const askerOf = (id: string): Asker | undefined => {
    const held = addressed.find(({ item }) => item.id === id);
    if (!held) return undefined;
    return {
      id,
      point: held.item.point,
      markName: marks.get(held.item.target)?.name,
      answers: read.answers
        .filter(({ item }) => item.id === id)
        .map(({ item }) => ({ uid: item.uid, state: item.state })),
    };
  };

  const requests = addressed.flatMap((held): TeamRequest[] => {
    const mark = marks.get(held.item.target);
    const r = fireRequest(held, mark, undefined, nowS);
    if (nowS - r.ts >= LAPSE_S || takenBy(scene, r.id) !== undefined) return [];
    const asker = askerOf(r.id);
    if (!asker || asker.answers.some((a) => a.state === "rej")) return [];
    if (!forTeam(routeUntaken(r, scene), unit, value)) return [];
    const type = markTypes.get(held.item.target);
    const taking =
      mark?.point !== undefined && !r.area && type !== undefined && fits(type)
        ? {
            id: r.id,
            kind: r.kind,
            priority: r.priority,
            requester: r.requester,
            target: r.target,
            markPoint: mark.point,
          }
        : undefined;
    return [
      {
        uid: held.item.uid,
        title: named(mark?.name) ?? r.name ?? TAK_KIND_WORDS[r.kind],
        kind: TAK_KIND_WORDS[r.kind],
        priority: TAK_PRIORITY_WORDS[r.priority],
        urgent: r.priority === "high",
        target: mgrsOf(mark?.point ?? held.item.point),
        asker: r.requester,
        askedAt: r.ts * 1000,
        taking,
        answering: asker,
      },
    ];
  });

  const events = new Map(uav.map(({ uid, event }) => [uid, event] as const));
  const own = notAhead(read.missions, nowS)
    .map(({ item }) => item)
    .filter((m) => m.team === unit);
  const missions = own
    .filter((m) => UNFINISHED.has(m.state) && nowS <= m.end + KEEP_S)
    .map((m): TeamMission => {
      const mark = m.target === undefined ? undefined : marks.get(m.target);
      const asker = m.requestId === undefined ? undefined : askerOf(m.requestId);
      const asked =
        m.requestId === undefined
          ? undefined
          : addressed.find(({ item }) => item.id === m.requestId)?.item;
      return {
        uid: m.uid,
        title:
          named(mark?.name) ??
          requestNameOf(asked?.name) ??
          `${TAK_KIND_WORDS[m.kind]} ${m.number}`,
        mission: m,
        state: TAK_STATE_WORDS[m.state],
        kind: `${TAK_KIND_WORDS[m.kind]} ${m.number}`,
        target: mgrsOf(mark?.point),
        start: m.start * 1000,
        end: m.end * 1000,
        event: events.get(m.uid),
        answering: asker,
      };
    });
  const highest = Math.max(0, ...own.map((m) => m.number));
  return { requests, missions, highest };
};

/** The unit's path as the remarks name it: the published ORBAT's, else the one the team record keeps. */
export const unitPath = (setup: DeskSetup, unit: { id: string; path: string }): string =>
  pathOf(setup, unit.id) ?? unit.path;
