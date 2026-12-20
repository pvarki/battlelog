import { formatAge, formatClockHhmm, formatShortDateHhmm } from "../../../time.ts";
import type {
  DeclineReason,
  MissionKind,
  MissionResult,
  MissionState,
  Priority,
} from "../wire/uavops.ts";

/**
 * The words of the drone board, spelled as UAVOps spells them on a phone (`strings_pages.xml`, `strings_sortie.xml`,
 * `strings.xml`, `Words.kt`, `Clock.kt`). One map per word family, keyed by the reader types' values; the row phrases
 * are small functions of their values. Text from the wire never goes through here: it is passed on as it came.
 */

/** `kind_*`. A request's kind is one of these too. */
export const KIND_WORDS: Record<MissionKind, string> = {
  recon: "Recon",
  strike: "Strike",
  other: "Other",
};

/** `state_*`. Executing reads Flying on a screen; the wire never carries Draft. */
export const STATE_WORDS: Record<MissionState, string> = {
  plan: "Planned",
  acc: "Accepted",
  exe: "Flying",
  exp: "Expended",
  lnd: "Landed",
  lost: "Lost",
  done: "Done",
  abort: "Aborted",
  cancel: "Cancelled",
};

/** `result_*` and `tile_*`, as `Words.result` picks them. The UI says Partly done where the core says Partly. */
export const RESULT_WORDS: Record<MissionResult, string> = {
  ahit: "Assumed hit",
  amiss: "Assumed miss",
  dest: "Destroyed",
  dmg: "Damaged",
  hit: "Hit",
  miss: "Miss",
  unk: "No info",
  full: "Done as planned",
  part: "Partly done",
  nil: "Nothing seen",
};

/** `priority_*`. */
export const PRIORITY_WORDS: Record<Priority, string> = {
  high: "High",
  normal: "Normal",
  low: "Low",
};

/** `high_priority` and `low_priority`: a Normal request says nothing. */
export const PRIORITY_FLAG_WORDS: Record<Exclude<Priority, "normal">, string> = {
  high: "High priority",
  low: "Low priority",
};

/** `reason_*`. */
export const REASON_WORDS: Record<DeclineReason, string> = {
  wx: "Weather",
  range: "Range",
  eq: "Equipment",
  busy: "Busy",
  other: "Other",
};

/** `unit_not_known`: what a unit reads while the setup does not name it. */
export const UNIT_NOT_KNOWN = "Unit not known";

/** `requests`, `missions`, `corridors` and `quotas`: the pages' titles. */
export const PAGE_TITLES = {
  requests: "Requests",
  missions: "Missions",
  corridors: "Corridors",
  quotas: "Quotas",
} as const;

/** `filter_active` and `filter_finished`: the Missions page's two lists. */
export const LIST_LABELS = { active: "Active", finished: "Finished" } as const;

/** `missions_active` and `missions_finished`: the header over each list. */
export const LIST_TITLES = { active: "Active missions", finished: "Finished missions" } as const;

/** `with_a_team`: the heading over the requests that are with a team and have no plan yet. */
export const WITH_A_TEAM = "With a team";

/** `ended_heading`: the heading over a corridor list's or a quota list's ended cards. */
export const ENDED_HEADING = "Ended";

/**
 * What each list says when it has no row. The requests and corridors texts are the desk's own: the phone's name a
 * unit pick (`no_requests_for`) and a button (`no_corridors`: "New corridor draws one."). The others are `no_active`,
 * `none_finished` and `no_quotas`.
 */
export const EMPTY_TEXTS = {
  requests: "No requests now. A request shows here for two hours after it is asked.",
  activeMissions: "No active missions. A team's plan shows here.",
  finishedMissions: "Nothing finished yet.",
  corridors: "No corridors yet. The HQ draws one on a phone.",
  quotas: "No quotas yet. A quota needs a corridor on its team.",
} as const;

// Clock words. The desk reads the browser's local time, as a phone reads its own.

const sameDay = (a: number, b: number): boolean => {
  const x = new Date(a);
  const y = new Date(b);
  return (
    x.getFullYear() === y.getFullYear() &&
    x.getMonth() === y.getMonth() &&
    x.getDate() === y.getDate()
  );
};

/** `Clock.hhmm`: a time as four digits, `1405`. Epoch milliseconds. */
export const clock = (ms: number): string => formatClockHhmm(ms);

/** `Clock.on`: `1405` when `ms` falls on the local day of `now`, else with its day and month, `30.10. 1405`. */
export const clockOn = (ms: number, now: number): string =>
  sameDay(ms, now) ? formatClockHhmm(ms) : formatShortDateHhmm(ms);

/**
 * `Clock.ago`: `30 s ago`, `3 min ago`, `2 h ago`, `1 d ago`. The phone counts whole seconds, so the gap is floored to
 * them (`formatAge` rounds) and never negative. The phone's strings put a no-break space between the number and the
 * unit; this is `formatAge`'s plain space, as the board's own text is plain.
 */
export const ago = (then: number, now: number): string =>
  `${formatAge(Math.max(0, Math.floor((now - then) / 1000)) * 1000)} ago`;

// Counts.

/** `waiting_count`. */
export const waitingCount = (n: number): string => `${n} waiting`;

/** `live_count`. */
export const liveCount = (n: number): string => `${n} live`;

/** `numbers_line`, with its three parts as `numbers_launched`, `numbers_hit` and `numbers_lost`. */
export const numbersLine = (launched: number, hit: number, lost: number): string =>
  `This week: ${launched} launched, ${hit} hit, ${lost} lost`;

// Request rows.

/** `mission_name`: a mission's own name, `Strike 7`. */
export const missionName = (kind: MissionKind, number: number): string =>
  `${KIND_WORDS[kind]} ${number}`;

/** The title of a mission's panel: its own name and its target, `Recon 4 on Truck`; the name alone when `title` is it. */
export const missionTitle = (kind: MissionKind, number: number, title: string): string => {
  const name = missionName(kind, number);
  return title === name ? name : `${name} on ${title}`;
};

/** `mark_not_here` and `area_not_here`, said of the fires feed: the desk holds no mark of its own. */
export const markNotOnFeed = (area: boolean): string =>
  area ? "Area not on the feed" : "Mark not on the feed";

/** `assigned_not_planned`. */
export const withUnit = (unit: string): string => `With ${unit}, no plan yet`;

/** `declined_by`: `reason` is the reason's word in lower case, `Declined by 2R/1J: busy`. */
export const declinedBy = (unit: string, reason: string): string =>
  `Declined by ${unit}: ${reason}`;

/** `area`: the part of a request for a drawn area. */
export const AREA = "area";

/** `asked_by_at` and `asked_at`; the day shows when the request was not asked today. */
export const askedAt = (at: number, now: number, by?: string): string =>
  by ? `asked by ${by} at ${clockOn(at, now)}` : `asked at ${clockOn(at, now)}`;

/** `asked_for`. */
export const askedFor = (unit: string): string => `for ${unit}`;

/** `seen_ago`. */
export const seenAgo = (seen: number, now: number): string => `mark seen ${ago(seen, now)}`;

/** `lapses_in`. */
export const lapsesIn = (minutes: number): string => `lapses in ${minutes} min`;

/** `on_it`: `mission` is the other mission's own name. */
export const onIt = (mission: string): string => `${mission} already on this target`;

/** `observed_by`. */
export const observedBy = (callsign: string): string => `observed by ${callsign}`;

// Mission rows.

/** `executing_since`: the time is the stored copy's last change. */
export const flyingSince = (modified: number): string => `Flying since ${clock(modified)}`;

/** `row_not_reported`: `Landed, not reported`. */
export const notReported = (state: MissionState): string => `${STATE_WORDS[state]}, not reported`;

/** `outcome_with_result`: `Landed, hit`, the result in lower case as `MissionsPage.outcome` writes it. */
export const stateWithResult = (state: MissionState, result: MissionResult): string =>
  `${STATE_WORDS[state]}, ${RESULT_WORDS[result].toLowerCase()}`;

/** `window_ended`. */
export const windowEnded = (end: number): string => `window ended ${clock(end)}`;

/** `window_on` and `window_to`: `1955 to 2010`, `30.10. 1955 to 2010` when it starts on another day than `now`. */
export const windowOn = (start: number, end: number, now: number): string =>
  `${clockOn(start, now)} to ${clock(end)}`;

// Corridor and quota rows.

/** `window_to`: a card's hours, never with a date. */
export const hours = (start: number, end: number): string => `${clock(start)} to ${clock(end)}`;

/** `ended_at`. */
export const endedAt = (end: number): string => `Ended ${clock(end)}`;

/** `ended_at` for a history line: the end with its date when it is not on the day of `now`, `Ended 17.12. 2100`. */
export const endedOn = (end: number, now: number): string => `Ended ${clockOn(end, now)}`;

/** The first part of a quota row's `quota_row`. */
export const asks = (unit: string): string => `asks ${unit}`;

/** The second part of `quota_row`. */
export const perDay = (n: number): string => `${n} a day`;

/** `quota_used_today`. */
export const usedToday = (n: number): string => `${n} used today`;

// The mission panel: a mission's facts and its history from TAK.

/** The panel's fact labels. */
export const FACT_LABELS = {
  state: "State",
  team: "Team",
  window: "Window",
  height: "Height",
  corridor: "Corridor",
  askedBy: "Asked by",
  result: "Result",
  comment: "Comment",
} as const;

/** A window as a fact: the hours when both ends fall on the day of `now`, else each end with its date, joined by " to ". */
export const windowSpan = (start: number, end: number, now: number): string =>
  sameDay(start, now) && sameDay(end, now)
    ? hours(start, end)
    : `${clockOn(start, now)} to ${clockOn(end, now)}`;

/** A height as a fact: `120 m`. */
export const metres = (height: number): string => `${height} m`;

/** The requester as a fact, with the time the request was asked when the reading holds the request. */
export const askedByAt = (requester: string, at: number | undefined, now: number): string =>
  at === undefined ? requester : `${requester} at ${clockOn(at, now)}`;

/** The heading over the stored copies. */
export const HISTORY_HEADING = "History from TAK";

/** The count beside that heading: `1 version`, `4 versions`. */
export const versionCount = (n: number): string => `${n} ${n === 1 ? "version" : "versions"}`;

/** What stands in the place of the history lines while they are read, when TAK cannot be read and when TAK holds none. */
export const HISTORY_TEXTS = {
  reading: "Reading the history",
  failed: "TAK did not answer. The history is not shown.",
  empty: "TAK holds no earlier versions.",
} as const;

/**
 * One line of the history: the copy's last change, the word for what changed, and who changed it when the copy says so:
 * `0458 Accepted by CHARLIE-3`. `at` is epoch milliseconds.
 */
export const historyLine = (at: number, now: number, word: string, changedBy?: string): string =>
  `${clockOn(at, now)} ${word}${changedBy === undefined ? "" : ` by ${changedBy}`}`;

/**
 * One line of the history whose word is a result's: `0553 Destroyed, reported by DELTA-4`. The copy's writer reported
 * the result and did not bring it about, so the line does not say "by" them. `at` is epoch milliseconds.
 */
export const historyResultLine = (
  at: number,
  now: number,
  word: string,
  changedBy?: string,
): string =>
  `${clockOn(at, now)} ${word}${changedBy === undefined ? "" : `, reported by ${changedBy}`}`;

// The corridor and quota panels: what the phone's own page of the card says, and the lines of its history.

/**
 * `corridor_for`: the line under a running corridor's title. The times are epoch milliseconds, each written with its
 * date when it is not on the day of `now` (`For 2R/1J, 0600 to 17.12. 1800`), as the corridor's row writes its own.
 */
export const corridorFor = (unit: string, start: number, end: number, now: number): string =>
  `For ${unit}, ${clockOn(start, now)} to ${clockOn(end, now)}`;

/**
 * `corridor_ended_for`: the line under an ended corridor's title. `end` is epoch milliseconds, written with its date
 * when it is not on the day of `now`.
 */
export const corridorEndedFor = (unit: string, end: number, now: number): string =>
  `For ${unit}, ended ${clockOn(end, now)}`;

/** `quota_page_title`: `holder` is the quota row's title, `unit` the team's unit words. */
export const quotaPageTitle = (holder: string, unit: string): string =>
  `Quota ${holder} on ${unit}`;

/** The quota panel's fact labels, in the panel's order: `asker`, `team`, `requests_a_day`, `valid_from`, `valid_until`. */
export const QUOTA_FACT_LABELS = {
  asker: "Who may ask",
  team: "Team that flies",
  perDay: "Requests a day",
  validFrom: "Valid from",
  validUntil: "Valid until",
} as const;

/** What a corridor's stored copy says, after its time: `Lehto, 2R/1J, 0600 to 1800 by HQ-1`. `span` is its hours (`windowSpan`) or `Ended 0600` (`endedOn`). */
export const corridorWords = (name: string, unit: string, span: string, by: string): string =>
  `${name}, ${unit}, ${span} by ${by}`;

/** What a quota's stored copy says, after its time: `3 a day, 0600 to 1800 by HQ-1`. */
export const quotaWords = (n: number, span: string, by: string): string =>
  `${perDay(n)}, ${span} by ${by}`;

/** One line of a card's history: the copy's last change and what the copy says. `at` is epoch milliseconds. */
export const cardLine = (at: number, now: number, words: string): string =>
  `${clockOn(at, now)} ${words}`;
