import type { MissionState, Priority, UavopsMission } from "../wire/uavops.ts";
import { notAhead, type Read } from "./read.ts";
import { requestNameOf } from "./requests.ts";
import { type DeskSetup, unitOf } from "./setup.ts";
import { type Board, type Part, part, type Row } from "./types.ts";
import {
  EMPTY_TEXTS,
  flyingSince,
  missionName,
  notReported,
  numbersLine,
  observedBy,
  RESULT_WORDS,
  STATE_WORDS,
  stateWithResult,
  windowEnded,
  windowOn,
} from "./words.ts";

// What the Missions page of UAVOps (`MissionsPage.kt`) says of a mission, as rows of words. The wire's times are epoch
// seconds and `now` is milliseconds: every rule below compares whole seconds, as the phone does, and the clock words
// take milliseconds.

const DAY_S = 86_400;

/** `Missions.KEEP_DAYS`: a mission stays on the board until its window ended more than this long ago. */
export const KEEP_S = 7 * DAY_S;

/** `MissionCard.WEEK_S`: the week the numbers line counts, by the window's start. */
const WEEK_S = 7 * DAY_S;

/**
 * `Missions.Filter.ACTIVE`: the states before Expended (the wire has no Draft). `MissionCard.OPEN_WINDOW` is the same
 * three. Every other state is in the Finished list (`over || final`).
 */
const ACTIVE: ReadonlySet<MissionState> = new Set(["plan", "acc", "exe"]);

/** `state.over && !state.final`: the sortie is over and its report is still open. */
const OVER_NOT_FINAL: ReadonlySet<MissionState> = new Set(["exp", "lnd", "lost"]);

/** `Follow.FLOWN`: the states a launched sortie is in. */
const FLOWN: ReadonlySet<MissionState> = new Set(["exe", "exp", "lnd", "lost", "done"]);

/** `Follow.HITS`. Done as planned is not a hit here, though the card colours it green. */
const HITS: ReadonlySet<string> = new Set(["dest", "dmg", "hit"]);

/** `Priority` in declaration order: the lists put high first. */
const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

/** `Missions.RANK`: priority, then the earlier window start. A stable sort keeps the feed's order for the rest. */
const byRank = (a: UavopsMission, b: UavopsMission): number =>
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.start - b.start;

/** `Missions.list(FINISHED)`: the newest change first. A stable sort keeps the feed's order between equal `mod`s. */
const byNewestChange = (a: UavopsMission, b: UavopsMission): number => b.modified - a.modified;

/** A name from the wire that says something: `markTitle` leaves out a blank one. */
const usable = (name: string | undefined): string | undefined => (name?.trim() ? name : undefined);

/** The first usable name for each key, in the feed's order. */
const namesBy = (entries: Iterable<readonly [string, string | undefined]>): Map<string, string> => {
  const names = new Map<string, string>();
  for (const [key, name] of entries) {
    const shown = usable(name);
    if (shown !== undefined && !names.has(key)) names.set(key, shown);
  }
  return names;
};

const lookup = (names: Map<string, string>, key: string | undefined): string | undefined =>
  key === undefined ? undefined : names.get(key);

/**
 * `Words.target`: the target mark's name when the mark is on the fires feed, else the name of the request the mission
 * was planned from (the mark's name in the request's callsign, as `requestNameOf` reads it), else the mission's own name (`Mission.name`, `Strike 7`: the kind word and the number).
 */
const titleOf = (
  m: UavopsMission,
  marks: Map<string, string>,
  requests: Map<string, string>,
): string =>
  lookup(marks, m.target) ?? lookup(requests, m.requestId) ?? missionName(m.kind, m.number);

/**
 * `MissionsPage.lead`: since when it flies (the copy's `mod`); the result of a report, or Done with none; for a sortie
 * that is over and not reported the outcome when a result is known, else `Landed, not reported` in warning (the phone's
 * amber); any other state's word. The phone draws the lead white or amber only, so no lead is `success`.
 */
const leadOf = (m: UavopsMission): Part => {
  const { state, result } = m;
  if (state === "exe") return part(flyingSince(m.modified * 1000), "plain");
  if (state === "done") {
    return part(result === undefined ? STATE_WORDS.done : RESULT_WORDS[result], "plain");
  }
  if (OVER_NOT_FINAL.has(state)) {
    return result === undefined
      ? part(notReported(state), "warning")
      : part(stateWithResult(state, result), "plain");
  }
  return part(STATE_WORDS[state], "plain");
};

/**
 * `MissionsPage.windowPart`: `window ended 1347` in warning for a mission still open past its end
 * (`MissionCard.windowEnded`: a window ends after its `t1`, never at it); nothing while it flies; else the hours, with
 * the date of the start when that is not today.
 */
const windowOf = (m: UavopsMission, nowS: number, now: number): Part | undefined => {
  if (ACTIVE.has(m.state) && m.end < nowS) return part(windowEnded(m.end * 1000), "warning");
  if (m.state === "exe") return undefined;
  return part(windowOn(m.start * 1000, m.end * 1000, now), "dimmed");
};

/**
 * `MissionsPage.stateLine`: the lead, the mission's name (left out when the title already is that), who observed the
 * result, the team and the window. The phone's distance line is left out: the desk has no position.
 */
const rowOf = (
  m: UavopsMission,
  title: string,
  setup: DeskSetup,
  nowS: number,
  now: number,
): Row => {
  const parts: Part[] = [leadOf(m)];
  const own = missionName(m.kind, m.number);
  if (title !== own) parts.push(part(own, "dimmed"));
  if (m.source === "obs" && m.observer !== undefined) {
    parts.push(part(observedBy(m.observer), "dimmed"));
  }
  if (m.team !== undefined) parts.push(part(unitOf(setup, m.team), "dimmed"));
  const window = windowOf(m, nowS, now);
  if (window !== undefined) parts.push(window);
  return { key: m.uid, title, parts };
};

/**
 * `MissionCard.weekNumbers` over every kept mission, as `Follow.numbers` counts them from the states the copies hold:
 * launched is a mission whose window started within the last 7 days and that is Flying, Expended, Landed, Lost or Done;
 * hit is one of those with the result Destroyed, Damaged or Hit; lost is one of those in the state Lost.
 */
const numbersOf = (missions: readonly UavopsMission[], nowS: number): string => {
  const launched = missions.filter((m) => m.start >= nowS - WEEK_S && FLOWN.has(m.state));
  const hit = launched.filter((m) => m.result !== undefined && HITS.has(m.result));
  const lost = launched.filter((m) => m.state === "lost");
  return numbersLine(launched.length, hit.length, lost.length);
};

/**
 * The Missions page's two lists and its numbers line, for the HQ that covers every unit. A mission is on the board
 * while `now <= t1 + 7 days` and its `mod` is at most an hour ahead of the clock. Active is Planned, Accepted and
 * Executing by rank; finished is every other state, the newest change first. `now` is epoch milliseconds.
 */
export const missionsOf = (read: Read, setup: DeskSetup, now: number): Board["missions"] => {
  const nowS = Math.floor(now / 1000);
  const kept = notAhead(read.missions, nowS)
    .map(({ item }) => item)
    .filter((m) => nowS <= m.end + KEEP_S);
  const marks = namesBy(read.marks.map(({ item }) => [item.uid, item.name] as const));
  const requests = namesBy(
    read.requests.map(({ item }) => [item.id, requestNameOf(item.name)] as const),
  );
  const row = (m: UavopsMission): Row => rowOf(m, titleOf(m, marks, requests), setup, nowS, now);
  return {
    numbers: numbersOf(kept, nowS),
    active: kept
      .filter((m) => ACTIVE.has(m.state))
      .sort(byRank)
      .map(row),
    finished: kept
      .filter((m) => !ACTIVE.has(m.state))
      .sort(byNewestChange)
      .map(row),
    emptyActive: EMPTY_TEXTS.activeMissions,
    emptyFinished: EMPTY_TEXTS.finishedMissions,
  };
};
