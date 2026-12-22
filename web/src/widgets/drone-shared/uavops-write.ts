import { byOf } from "../../tak/corridor-stamp.ts";
import { dtg } from "../../tak/corridors/events.ts";
import type { Sender } from "../../tak/identity.ts";
import { sha256Hex } from "../../tak/inbox/fileshare.ts";
import { isText } from "../../tak/protocol/corridor-text.ts";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { escapeXml } from "../../tak/protocol/cot-xml.ts";
import type { LatLon } from "../drone-desk/wire/checks.ts";
import type { AnswerState } from "../drone-desk/wire/odmain.ts";
import type { DeclineReason } from "../drone-desk/wire/uavops.ts";
import type { TakRequestFacts } from "./uavops.ts";

// HQ's actions on a UAVOps request, as the phones write them: the assignment UAVOps's `AssignmentWriter` puts on the
// drone feed (`Assignment.kt`, `UavopsDetail.encodeAssignment`), and the answer OpenDefence Main makes from UAVOps's
// FIRES_STATUS on the fires feed (ODMain `contract/README.md`, The answer; `FireAnswer.kt`, `api/Fires.kt`). The words
// are a Finnish phone's (`values-fi`). Pure: `useUavopsWrite.ts` sends what these build.

const UNKNOWN = 9_999_999;
const DAY_MS = 86_400_000;
/** ATAK's lifetime of a placed point, as BattleLog's own markers have it. */
const MARKER_LIFE_MS = 365 * DAY_MS;
const POINT = "b-m-p-s-m";

/** `AssignmentWriter.MAX_TITLE`: the mark's name in an assignment's words. */
const MAX_TITLE = 64;
/** `Fires.MAX_LINE` and ODMain's `Answer.MAX_LINE`. */
export const MAX_LINE = 48;
/** ODMain's `FireAnswer.MAX_TITLE`, and `Display.MAX_TITLE` and `MAX_TAKEN` for the mark's name in it. */
const MAX_ANSWER_TITLE = 32;
const MAX_NAME_SHOWN = 24;
const MAX_NAME_TAKEN = 64;
const NAMELESS = "◆";
const ELLIPSIS = "…";

/** The label UAVOps offers itself to ODMain under (`Fires.offer`): ODMain puts it in an answer's `by` and name. */
export const UAVOPS_LABEL = "Drones";

/**
 * The states BattleLog answers with: Received on an assignment (`FiresStatus.assigned`), Rejected on a Decline, and a
 * team's Accepted and Done as its mission goes (`FiresStatus.mission`).
 */
export type HqAnswer = AnswerState;
/** ODMain's `FireAnswer.word`: English whatever the phone's language. */
const STATE_WORD: Record<HqAnswer, string> = {
  rcv: "Received",
  acc: "Accepted",
  rej: "Rejected",
  don: "Done",
};

/** The reasons of the plugin's "Why decline?", in its order, in Finnish (`reason_*`). */
export const REASONS: readonly { value: DeclineReason; label: string }[] = [
  { value: "wx", label: "Sää" },
  { value: "range", label: "Kantama" },
  { value: "eq", label: "Kalusto" },
  { value: "busy", label: "Varattu" },
  { value: "other", label: "Muu" },
];

const hex = async (s: string): Promise<string> => sha256Hex(new TextEncoder().encode(s));

/** `Assignments.uidFor`: `uavops.asg.` and the first 32 hex of the SHA-256 of the request id. */
export const assignmentUid = async (requestId: string): Promise<string> =>
  `uavops.asg.${(await hex(requestId)).slice(0, 32)}`;

/** `FireAnswer.uid`: `odmain-ans-`, the request id, `-` and the first 8 hex of the SHA-256 of the answering device's uid. */
export const answerUid = async (requestId: string, deviceUid: string): Promise<string> =>
  `odmain-ans-${requestId}-${(await hex(deviceUid)).slice(0, 8)}`;

/** `Fires.status`: the line cut to 48 characters, or undefined when the cut is no text by the family's rule. */
export const lineOf = (line: string): string | undefined => {
  const cut = line.slice(0, MAX_LINE);
  return isText(cut, MAX_LINE) ? cut : undefined;
};

/** `Words.fires` ASSIGNED, `assigned_to`: "Osoitettu 2R/1J". */
export const assignedLine = (path: string): string | undefined => lineOf(`Osoitettu ${path}`);

/** `Words.fires` DECLINED, `fires_declined` with the reason in lower case: "Hylätty: varattu". */
export const declinedLine = (reason: DeclineReason): string | undefined =>
  lineOf(`Hylätty: ${(REASONS.find((r) => r.value === reason)?.label ?? "Muu").toLowerCase()}`);

/** ODMain's `Display.ellipsised`: cut to `max` with an ellipsis, never through a surrogate pair. */
const ellipsised = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 2);
  const end = code >= 0xd800 && code <= 0xdbff ? max - 2 : max - 1;
  return text.slice(0, end) + ELLIPSIS;
};

const STAMPED = /^([0-9]{6}[A-Za-z]{3}[0-9]{2})([- ])(.+)$/s;

/** ODMain's `titleOf` and `Display.label`: the name after an upper-case `DDHHMMMONYY-` stamp, cut to 24; ◆ for none. */
const shownName = (name: string | undefined): string => {
  let rest = name ?? "";
  const m = STAMPED.exec(rest);
  if (m && m[2] === "-" && m[1] === m[1]?.toUpperCase()) rest = m[3] ?? "";
  if (!rest.trim() || !isText(rest, MAX_NAME_TAKEN)) return NAMELESS;
  const cut = ellipsised(rest, MAX_NAME_SHOWN);
  return isText(cut, MAX_NAME_SHOWN) ? cut : NAMELESS;
};

/** `FireAnswer.title`: "Drones: PANSSARI Received", the whole at most 32 characters, the state always last. */
export const answerTitle = (markName: string | undefined, state: HqAnswer): string => {
  const word = STATE_WORD[state];
  const prefix = `${UAVOPS_LABEL}: `;
  return `${prefix}${ellipsised(shownName(markName), MAX_ANSWER_TITLE - prefix.length - 1 - word.length)} ${word}`;
};

const iso = (ms: number) => new Date(ms).toISOString();

/** ATAK's author link, `ATAKUtilities.setAuthorInformation` and ODMain's `MarkerEngine.author`. */
export const authorXml = (sender: Sender, now: number) =>
  `<link uid="${escapeXml(sender.uid)}" relation="p-p" type="a-f-G-U-C" parent_callsign="${escapeXml(sender.callsign)}" production_time="${iso(now)}"/>`;

export const attributesXml = (attributes: [string, string][]) =>
  attributes.map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join("");

const pointEvent = (
  uid: string,
  at: LatLon,
  now: number,
  life: number,
  detail: string,
): CotEvent => ({
  uid,
  type: POINT,
  how: "h-e",
  time: now,
  start: now,
  stale: now + life,
  lat: at.lat,
  lon: at.lon,
  hae: UNKNOWN,
  ce: UNKNOWN,
  le: UNKNOWN,
  detail,
});

/**
 * The `mod` of an assignment written at `now` (epoch milliseconds): now, or one past the newest held copy of it, so
 * the newest write wins on every phone (`AssignmentWriter`: `max(now, held + 1)`).
 */
export const nextMod = (now: number, held: number | undefined): number =>
  Math.max(Math.floor(now / 1000), (held ?? 0) + 1);

export type Assignment = {
  request: Pick<TakRequestFacts, "id" | "markPoint" | "markName" | "requester">;
  /** The unit's ORBAT id. */
  to: string;
  /** The unit's path, as the words name it. */
  path: string;
  sender: Sender;
  /** Epoch milliseconds. */
  now: number;
  /** The `mod` of the newest copy of this assignment held, epoch seconds. */
  heldMod?: number;
};

const UNIT_ID = /^[A-Za-z0-9._-]{1,32}$/;
const REQUEST_ID = UNIT_ID;

/**
 * `AssignmentWriter.write`: a spot-map point at the target mark's point, named "Bunker osoitettu ryhmälle 2R/1J",
 * remarks the DTG and "Bunker, pyytäjä KILO-4, vastaanottaja 2R/1J", carrying `<__uavops v k lnk to by mod/>`.
 * Undefined, as the plugin writes nothing, without the mark's point or with a unit that is no ORBAT id.
 */
export const assignmentEvent = async (a: Assignment): Promise<CotEvent | undefined> => {
  const { request, to, path, sender, now } = a;
  const at = request.markPoint;
  if (at === undefined || !UNIT_ID.test(to) || !REQUEST_ID.test(request.id)) return undefined;
  const uid = await assignmentUid(request.id);
  const title = request.markName?.trim() ? request.markName.slice(0, MAX_TITLE) : request.id;
  const element = attributesXml([
    ["v", "1"],
    ["k", "asg"],
    ["lnk", request.id],
    ["to", to],
    ["by", byOf(sender)],
    ["mod", String(nextMod(now, a.heldMod))],
  ]);
  const detail = [
    `<contact callsign="${escapeXml(`${title} osoitettu ryhmälle ${path}`)}"/>`,
    `<remarks>${escapeXml(`${dtg(now)}\n${title}, pyytäjä ${request.requester ?? "?"}, vastaanottaja ${path}`)}</remarks>`,
    `<__uavops${element}/>`,
    authorXml(sender, now),
    "<archive/>",
  ].join("");
  return pointEvent(uid, at, now, MARKER_LIFE_MS, detail);
};

export type Answer = {
  request: Pick<TakRequestFacts, "id" | "point" | "markName">;
  state: HqAnswer;
  line: string;
  sender: Sender;
  /** Epoch milliseconds. */
  now: number;
};

/**
 * ODMain's answer (`api/Fires.kt` `send`): a point of its own at the request's point, named "Drones: Bunker Received",
 * remarks the line, stale in 24 hours, carrying `<__odmain v="1" k="ans" id s l by/>`. Its uid names the answering
 * device, BattleLog's TAK client. Undefined without the request's point or with a line that is no text of 1 to 48.
 */
export const answerEvent = async (a: Answer): Promise<CotEvent | undefined> => {
  const { request, state, sender, now } = a;
  const line = lineOf(a.line);
  if (request.point === undefined || line !== a.line || !REQUEST_ID.test(request.id))
    return undefined;
  const element = attributesXml([
    ["v", "1"],
    ["k", "ans"],
    ["id", request.id],
    ["s", state],
    ["l", line],
    ["by", UAVOPS_LABEL],
  ]);
  const detail = [
    `<contact callsign="${escapeXml(answerTitle(request.markName, state))}"/>`,
    `<__odmain${element}/>`,
    "<archive/>",
    authorXml(sender, now),
    `<remarks>${escapeXml(line)}</remarks>`,
  ].join("");
  return pointEvent(await answerUid(request.id, sender.uid), request.point, now, DAY_MS, detail);
};

/**
 * The answer an assignment gives the asker, unless this device answered the request already: the plugin sends only a
 * legal next state (`FiresStatus.Sent.legal`), and Received follows nothing it sent. Undefined then.
 */
export const answerOnAssign = async (
  request: Pick<TakRequestFacts, "id" | "point" | "markName" | "answers">,
  path: string,
  sender: Sender,
  now: number,
): Promise<CotEvent | undefined> => {
  const own = await answerUid(request.id, sender.uid);
  if (request.answers.some((a) => a.uid === own)) return undefined;
  const line = assignedLine(path);
  return line === undefined ? undefined : answerEvent({ request, state: "rcv", line, sender, now });
};

/**
 * One item to write: the event, and the feed it goes into once TAK has it. `pauseMs`: how long to wait before it, as
 * the plugin waits between two answers to one request (ODMain takes at most one a second).
 */
export type Write = { event: CotEvent; feed: string; pauseMs?: number };

export type WriteIo = {
  /** Sends the event and resolves true once TAK has stored it. */
  publish: (event: CotEvent) => Promise<boolean>;
  /** Adds the uid to the feed's contents; rejects when TAK did not take it. */
  addItem: (feed: string, uid: string) => Promise<void>;
  /** Reads the feed's copy of the uid again, so the views show what TAK holds. */
  refresh: (feed: string, uid: string) => Promise<void>;
  /** Waits `ms` milliseconds; a timer when not given. */
  wait?: (ms: number) => Promise<void>;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Writes the items in order, each first to TAK and then into its feed, as the phones do through Data Sync. Stops at
 * the first that does not land; undefined when all did, else what went wrong.
 */
export const sendWrites = async (
  writes: readonly Write[],
  io: WriteIo,
): Promise<string | undefined> => {
  for (const { event, feed, pauseMs } of writes) {
    if (pauseMs) await (io.wait ?? sleep)(pauseMs);
    if (!(await io.publish(event).catch(() => false)))
      return "TAK ei vahvistanut kirjoitusta. Yritä uudelleen.";
    try {
      await io.addItem(feed, event.uid);
    } catch (err) {
      return `Syöte ${feed} ei ottanut kohdetta: ${err instanceof Error ? err.message : String(err)}`;
    }
    await io.refresh(feed, event.uid).catch(() => undefined);
  }
  return undefined;
};

/** The writes of assigning `request` to `unit`: the assignment on the drone feed, then the asker's Received on FIRES. */
export const assignWrites = async (
  request: TakRequestFacts,
  unit: { id: string; path: string },
  sender: Sender,
  feeds: { uav: string; fires: string },
  now: number,
): Promise<Write[] | string> => {
  const assignment = await assignmentEvent({
    request,
    to: unit.id,
    path: unit.path,
    sender,
    now,
    heldMod: request.assigned?.modified,
  });
  if (!assignment) return "Kohteen merkki ei ole FIRES-syötteessä: kohdistusta ei voi kirjoittaa.";
  const answer = await answerOnAssign(request, unit.path, sender, now);
  return [
    { event: assignment, feed: feeds.uav },
    ...(answer ? [{ event: answer, feed: feeds.fires }] : []),
  ];
};

/** The write of declining `request`: the asker's Rejected with the reason on FIRES. */
export const declineWrites = async (
  request: TakRequestFacts,
  reason: DeclineReason,
  sender: Sender,
  feeds: { fires: string },
  now: number,
): Promise<Write[] | string> => {
  const line = declinedLine(reason);
  const answer =
    line === undefined
      ? undefined
      : await answerEvent({ request, state: "rej", line, sender, now });
  if (!answer) return "Pyynnön sijainti puuttuu: hylkäystä ei voi kirjoittaa.";
  return [{ event: answer, feed: feeds.fires }];
};
