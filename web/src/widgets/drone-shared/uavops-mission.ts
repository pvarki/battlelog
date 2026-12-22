import { byOf } from "../../tak/corridor-stamp.ts";
import { dtg } from "../../tak/corridors/events.ts";
import type { Sender } from "../../tak/identity.ts";
import { isText } from "../../tak/protocol/corridor-text.ts";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { escapeXml } from "../../tak/protocol/cot-xml.ts";
import { formatClockHhmm } from "../../time.ts";
import type { LatLon } from "../drone-desk/wire/checks.ts";
import type { AnswerState } from "../drone-desk/wire/odmain.ts";
import {
  type DeclineReason,
  MISSION_STATES,
  type MissionKind,
  type MissionResult,
  type MissionState,
  type Priority,
  readUavops,
  type UavopsMission,
} from "../drone-desk/wire/uavops.ts";
import {
  answerEvent,
  answerUid,
  attributesXml,
  authorXml,
  lineOf,
  nextMod,
  type Write,
} from "./uavops-write.ts";

// A drone team's own writes of a UAVOps mission, as the team's phone makes them: a new mission from a request
// (`Planner.plan`, `MissionWriter.write`), each state the sortie moves through (`Sortie`, `Report`,
// `MissionWriter.update`) and what that tells the asker (`FiresStatus.mission`, `FiresReporter.mission`). The words on
// the route are the plugin's English wire words; the asker's line is a Finnish phone's (`values-fi`). Pure:
// `useUavopsWrite.ts` sends what these build.

const UNKNOWN = 9_999_999;
const DAY_MS = 86_400_000;
const MINUTE_S = 60;
/** `Planner.ROUND_S`: a planned window ends on a whole five minutes. */
const ROUND_S = 300;
/** `Mission.MAX_WINDOW_S`, `MAX_NUMBER` and `MAX_COMMENT`. */
export const MAX_WINDOW_S = 86_400;
export const MAX_NUMBER = 999;
export const MAX_COMMENT = 140;
/** `UavopsDetail.MAX_ATTRIBUTES`. */
const MAX_ATTRIBUTES = 28;
/** `Planner`: Start is drawn in the disc of 1000 m around the target, at least 300 m from it, in up to 60 tries. */
const START_DISC_M = 1000;
const TARGET_EXCLUSION_M = 300;
const START_TRIES = 60;
/** `Geo.EARTH_M`. */
const EARTH_M = 6_371_008.8;
/** `FiresReporter.GAP_MS`: between two answers to one request. */
export const FIRES_GAP_MS = 1500;
/** `KindColour`: a route's line by the mission's kind, as ARGB. */
const KIND_COLOUR: Record<MissionKind, number> = {
  recon: 0xff0a84ff | 0,
  strike: 0xffaf52de | 0,
  other: 0xffffffff | 0,
};

/** `Kind.word` and `State.word`: the English words the route's title and remarks carry to every phone. */
const KIND_WORD: Record<MissionKind, string> = { recon: "Recon", strike: "Strike", other: "Other" };
const STATE_WORD: Record<MissionState, string> = {
  plan: "Planned",
  acc: "Accepted",
  exe: "Executing",
  exp: "Expended",
  lnd: "Landed",
  lost: "Lost",
  done: "Done",
  abort: "Aborted",
  cancel: "Cancelled",
};
/** A Finnish phone's kind words (`kind_*`), for the asker's line. */
const KIND_FI: Record<MissionKind, string> = { recon: "Tiedustelu", strike: "Isku", other: "Muu" };
/** A Finnish phone's route point names (`route_start`, `route_target`). */
const START_NAME = "Lähtö";
const TARGET_NAME = "Maali";

/** `Mission.name`: "Strike 7". */
export const missionName = (kind: MissionKind, number: number): string =>
  `${KIND_WORD[kind]} ${number}`;

/** `Mission.title`: the name, then the state word once the mission is past Planned. */
export const missionTitle = (kind: MissionKind, number: number, state: MissionState): string =>
  state === "plan"
    ? missionName(kind, number)
    : `${missionName(kind, number)} ${STATE_WORD[state]}`;

// The lifecycle.

const rank = (s: MissionState) => MISSION_STATES.indexOf(s);
/** `State.over`: the sortie is over, the report is open or the mission ended. */
export const isOver = (s: MissionState): boolean => rank(s) >= rank("exp");
/** `State.final`: nothing follows. */
export const isFinal = (s: MissionState): boolean =>
  s === "done" || s === "abort" || s === "cancel";

/** `Transitions.allowed` for `Actor.TEAM`. */
export const teamMay = (kind: MissionKind, from: MissionState, to: MissionState): boolean => {
  switch (from) {
    case "plan":
      return to === "acc" || to === "abort";
    case "acc":
      return to === "exe" || to === "abort";
    case "exe":
      return to === "lost" || to === "abort" || to === "lnd" || (kind === "strike" && to === "exp");
    case "exp":
    case "lnd":
    case "lost":
      return to === "done" || to === "exe";
    default:
      return false;
  }
};

/** `Transitions.next` for `Actor.TEAM`: the states the team may move to, in the lifecycle's order. */
export const teamNext = (kind: MissionKind, from: MissionState): MissionState[] =>
  MISSION_STATES.filter((to) => to !== from && teamMay(kind, from, to));

/** `Report.tiles`: Done as planned, Partly, Nothing seen for a recon; Destroyed, Hit, Miss, Nothing seen for the others. */
export const reportTiles = (kind: MissionKind): MissionResult[] =>
  kind === "recon" ? ["full", "part", "nil"] : ["dest", "hit", "miss", "nil"];

/** `Report.clean`: the comment trimmed, none when blank or not a text of at most 140 characters. */
export const cleanComment = (comment: string | undefined): string | undefined => {
  const trimmed = comment?.trim();
  return trimmed && isText(trimmed, MAX_COMMENT) ? trimmed : undefined;
};

// The asker's answers.

/** "1405": epoch seconds as the phone's clock says them, in this computer's zone. */
const hhmm = (s: number): string => formatClockHhmm(s * 1000);

/** `Words.fires` for a Done mission: the result's word (`FiresStatus.resultLine`), Valmis without one. */
const DONE_LINE: Record<MissionResult, string> = {
  dest: "Tuhottu",
  hit: "Osuma",
  ahit: "Osuma",
  dmg: "Osuma",
  miss: "Ohi",
  amiss: "Ohi",
  unk: "Ei havaittu",
  nil: "Ei havaittu",
  full: "Tehty kokonaan",
  part: "Osittain tehty",
};

/** What a mission tells the asker: the answer's state and its line, as a Finnish phone words it. */
export type FiresStep = { state: AnswerState; line: string };

type Told = Pick<UavopsMission, "kind" | "number" | "start" | "end" | "result"> & {
  state: MissionState;
};

/**
 * `FiresStatus.mission` and `Words.fires`: what the write of `after`, a mission that took a request, tells the asker
 * when it moved from `before`, the state held (undefined for a new mission). Undefined for the moves that tell nothing:
 * no change, Accepted after Planned, an abort of a mission not held.
 */
export const firesOf = (before: MissionState | undefined, after: Told): FiresStep | undefined => {
  if (before === after.state) return undefined;
  const fresh = before === undefined;
  const acc = (line: string): FiresStep => ({ state: "acc", line });
  switch (after.state) {
    case "plan":
    case "acc":
      return fresh
        ? acc(
            `Suunniteltu: ${KIND_FI[after.kind]} ${after.number}, ${hhmm(after.start)} ja ${hhmm(after.end)} välillä`,
          )
        : undefined;
    case "exe":
      return acc("Noussut");
    case "lnd":
      return acc("Laskeutunut");
    case "exp":
      return acc("Käytetty");
    case "lost":
      return acc("Menetetty");
    case "done":
      return { state: "don", line: after.result ? DONE_LINE[after.result] : "Valmis" };
    case "abort":
    case "cancel":
      return fresh ? undefined : acc("Keskeytetty, avoinna taas");
  }
};

/**
 * `FiresStatus.Sent.legal`: whether `to` may follow `from`, the last state this device answered (undefined for none):
 * from none anything but Done; from Received Accepted or Rejected; from Accepted Accepted or Done; nothing after
 * Rejected or Done.
 */
export const legalAfter = (from: AnswerState | undefined, to: AnswerState): boolean => {
  switch (from) {
    case undefined:
      return to !== "don";
    case "rcv":
      return to === "acc" || to === "rej";
    case "acc":
      return to === "acc" || to === "don";
    default:
      return false;
  }
};

/**
 * `FiresReporter.mission`: the answers the write of `after` sends, in order, given `sent`, the state of this device's
 * own answer to the request on the feed. Done after nothing this device sent first sends the Accepted step of the
 * state the mission left, as the phone does after a restart or from the team's other phone. Each is sent only as a
 * legal next state.
 */
export const firesSteps = (
  before: MissionState | undefined,
  after: Told,
  sent: AnswerState | undefined,
): FiresStep[] => {
  const status = firesOf(before, after);
  if (!status) return [];
  const steps: FiresStep[] = [];
  let last = sent;
  if (status.state === "don" && before !== undefined && sent === undefined) {
    const first = firesOf(undefined, { ...after, state: before });
    if (first?.state === "acc") {
      steps.push(first);
      last = "acc";
    }
  }
  if (legalAfter(last, status.state)) steps.push(status);
  return steps;
};

// Where the route begins.

/** `Geo.move`: the point `metres` from `from` on `bearing`, degrees true. */
const move = (from: LatLon, bearing: number, metres: number): LatLon => {
  const rad = Math.PI / 180;
  const d = metres / EARTH_M;
  const b = bearing * rad;
  const lat1 = from.lat * rad;
  const lon1 = from.lon * rad;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: lat2 / rad, lon: ((((lon2 / rad + 540) % 360) + 360) % 360) - 180 };
};

/** `Geo.distance`: great-circle metres. */
export const distanceM = (a: LatLon, b: LatLon): number => {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
};

/**
 * `Planner.freeStart` without a launch point, which stays on the team's phone and BattleLog does not have: the first of
 * up to 60 points drawn uniformly in area in the disc of 1000 m around the target (radius `1000 * sqrt(u)`, bearing
 * `360 * v`) that is at least 300 m from the target. Undefined when no draw is.
 */
export const startPoint = (target: LatLon, random: () => number): LatLon | undefined => {
  for (let i = 0; i < START_TRIES; i++) {
    const radius = START_DISC_M * Math.sqrt(random());
    const at = move(target, 360 * random(), radius);
    if (distanceM(at, target) >= TARGET_EXCLUSION_M) return at;
  }
  return undefined;
};

/** `Planner.plan`'s route: Start and Target, and for a recon back to Start. */
export const routeOf = (kind: MissionKind, start: LatLon, target: LatLon): LatLon[] =>
  kind === "recon" ? [start, target, start] : [start, target];

/** A planned window from `now` (epoch seconds), `minutes` long: from the whole minute, to a whole five minutes. */
export const windowOf = (now: number, minutes: number): { start: number; end: number } => {
  const start = Math.floor(now / MINUTE_S) * MINUTE_S;
  const end = Math.ceil((start + minutes * MINUTE_S) / ROUND_S) * ROUND_S;
  return { start, end: Math.min(end, start + MAX_WINDOW_S) };
};

/** `Missions.freshUid`: `uavops.` and the 32 lower-case hex of a random UUID. */
export const freshMissionUid = (uuid: string = crypto.randomUUID()): string =>
  `uavops.${uuid.replace(/-/g, "").toLowerCase()}`;

/** `Missions.nextNumber`: one more than the highest given, 1 to 999. */
export const nextNumber = (given: number): number => Math.min(Math.max(given + 1, 1), MAX_NUMBER);

/** `Hours.line`: "1400 to 1500", local time, in English, for the wire. */
const windowLine = (start: number, end: number): string => `${hhmm(start)} to ${hhmm(end)}`;

// The writes.

/** What a team takes a request by: its id, kind and priority, the asker, and the target mark's uid and point. */
export type Taking = {
  id: string;
  kind: MissionKind;
  priority: Priority;
  requester?: string;
  target: string;
  markPoint: LatLon;
};

export type NewMission = {
  request: Taking;
  /** The team's unit: its ORBAT id, and its path as the remarks name it. */
  unit: { id: string; path: string };
  uid: string;
  number: number;
  /** The window, epoch seconds. */
  start: number;
  end: number;
  /** Where the route begins. */
  from: LatLon;
  sender: Sender;
  /** Epoch milliseconds. */
  now: number;
};

/**
 * `MissionWriter.write` of `Planner.plan`'s mission: ATAK's flying route under `uavops.<32 hex>`, its first point the
 * plan's Start and its last the Target (or Start again for a recon), both named waypoints, titled "Strike 7", with the
 * remarks the DTG and "Accepted, 2R/1J, 1400 to 1500", carrying `<__uavops k="mis">` Accepted for the team's unit,
 * linked to the request. The drone type, its height and range are left out: BattleLog's stock is its own, and the
 * plugin reads none of them as required.
 */
export const newMissionEvent = (m: NewMission): CotEvent => {
  const { request, unit, uid, number, start, end, sender, now } = m;
  const nowS = Math.floor(now / 1000);
  const route = routeOf(request.kind, m.from, request.markPoint);
  const last = route.length - 1;
  const endName = request.kind === "recon" ? START_NAME : TARGET_NAME;
  const links = route.map(({ lat, lon }, i) => {
    const name = i === 0 ? START_NAME : i === last ? endName : "";
    const pointUid = name ? `${uid}.p${i}` : crypto.randomUUID();
    return `<link uid="${escapeXml(pointUid)}" callsign="${escapeXml(name)}" type="${name ? "b-m-p-w" : "b-m-p-c"}" point="${lat},${lon}" remarks="" relation="c"/>`;
  });
  const colour = KIND_COLOUR[request.kind];
  const element = attributesXml([
    ["v", "1"],
    ["k", "mis"],
    ["n", String(number)],
    ["kind", request.kind],
    ["st", "acc"],
    ["pri", request.priority],
    ["team", unit.id],
    ["t0", String(start)],
    ["t1", String(end)],
    ["tgt", request.target],
    ["lnk", request.id],
    ...(request.requester === undefined ? [] : [["req", request.requester] as [string, string]]),
    ["by", byOf(sender)],
    ["mod", String(nowS)],
  ]);
  const remarks = `${dtg(now)}\n${STATE_WORD.acc}, ${unit.path}, ${windowLine(start, end)}\n`;
  const detail = [
    ...links,
    `<link_attr planningmethod="Infil" color="${colour}" method="Flying" prefix="WP" type="Vehicle" stroke="3" direction="Infil" routetype="Primary" order="Ascending Check Points"/>`,
    `<strokeColor value="${colour}"/>`,
    `<strokeWeight value="3.0"/>`,
    "<__routeinfo><__navcues/></__routeinfo>",
    `<contact callsign="${escapeXml(missionName(request.kind, number))}"/>`,
    `<remarks>${escapeXml(remarks)}</remarks>`,
    `<__uavops${element}/>`,
    authorXml(sender, now),
    "<archive/>",
  ].join("");
  return {
    uid,
    type: "b-m-r",
    how: "h-e",
    time: now,
    start: now,
    stale: now + DAY_MS,
    lat: 0,
    lon: 0,
    hae: UNKNOWN,
    ce: UNKNOWN,
    le: UNKNOWN,
    detail,
  };
};

/** A team's change of a mission: the state it moves to, and the result, reason or comment that goes with it. */
export type Step = {
  to: MissionState;
  /** Done's tile. */
  result?: MissionResult;
  /** Abort's reason. */
  reason?: DeclineReason;
  /** Done's comment. */
  comment?: string;
};

const childOf = (parent: Element, name: string): Element | undefined =>
  Array.from(parent.children).find((el) => el.tagName === name);

/**
 * `MissionWriter.remarks`: the DTG of the change, then the line as it was with its first word, the state, replaced;
 * with no such line, the state and the team's path.
 */
const remarksAfter = (old: string | undefined, state: MissionState, mod: number, path?: string) => {
  const second = old?.split("\n")[1] ?? "";
  const at = second.indexOf(", ");
  const rest = at < 0 ? "" : second.slice(at + 2);
  const line = rest
    ? `${STATE_WORD[state]}, ${rest}`
    : [STATE_WORD[state], path].filter(Boolean).join(", ");
  return `${dtg(mod * 1000)}\n${line}\n`;
};

/**
 * `MissionWriter.update` of the team's step (`Sortie.step`, `back`, `abort`, `Report.done`) on `held`, the event TAK
 * holds for `mission`: the same event re-issued now, every element and attribute of it kept but these. `st`, `mod`
 * (now, or one past the held copy's) and `by` change; Done sets `res`, `src="rep"` and the cleaned comment, or drops
 * the comment; Back to flying drops `res`, `src` and `cby`; Abort sets `reason`. The title and the remarks' state word
 * follow, and a peer's `<__video>` goes (`Stamp.reuse`): BattleLog names no stream. Undefined when the plugin refuses
 * the step, or the held event has no `<__uavops>`.
 */
export const stepEvent = (
  held: CotEvent,
  mission: UavopsMission,
  step: Step,
  sender: Sender,
  now: number,
  path?: string,
): CotEvent | undefined => {
  if (!teamMay(mission.kind, mission.state, step.to)) return undefined;
  if (step.to === "done" && step.result === undefined) return undefined;
  if (step.to === "abort" && step.reason === undefined) return undefined;
  const doc = new DOMParser().parseFromString(`<detail>${held.detail}</detail>`, "application/xml");
  const detail = doc.documentElement;
  const element = childOf(detail, "__uavops");
  if (!element) return undefined;
  const mod = nextMod(now, mission.modified);
  element.setAttribute("st", step.to);
  element.setAttribute("mod", String(mod));
  element.setAttribute("by", byOf(sender));
  if (step.result !== undefined) element.setAttribute("res", step.result);
  if (step.to === "done") {
    element.setAttribute("src", "rep");
    const comment = cleanComment(step.comment);
    if (comment === undefined) element.removeAttribute("cmt");
    else element.setAttribute("cmt", comment);
  }
  if (step.to === "exe" && isOver(mission.state)) {
    for (const name of ["res", "src", "cby"]) element.removeAttribute(name);
  }
  if (step.to === "abort" && step.reason !== undefined) element.setAttribute("reason", step.reason);

  const contact =
    childOf(detail, "contact") ?? detail.appendChild(doc.createElementNS(null, "contact"));
  contact.setAttribute("callsign", missionTitle(mission.kind, mission.number, step.to));
  const remarks =
    childOf(detail, "remarks") ?? detail.appendChild(doc.createElementNS(null, "remarks"));
  remarks.textContent = remarksAfter(remarks.textContent ?? undefined, step.to, mod, path);
  for (const video of Array.from(detail.children).filter((el) => el.tagName === "__video"))
    detail.removeChild(video);

  const serializer = new XMLSerializer();
  return {
    ...held,
    time: now,
    start: now,
    stale: now + DAY_MS,
    detail: Array.from(detail.childNodes)
      .map((n) => serializer.serializeToString(n))
      .join(""),
  };
};

/** Whether the plugin's decoder takes the event as a mission: within its limits, and with at most 28 attributes. */
export const readsAsMission = async (event: CotEvent): Promise<UavopsMission | undefined> => {
  const item = await readUavops(event);
  if (item?.k !== "mis") return undefined;
  const doc = new DOMParser().parseFromString(
    `<detail>${event.detail}</detail>`,
    "application/xml",
  );
  const count = childOf(doc.documentElement, "__uavops")?.attributes.length ?? 0;
  return count <= MAX_ATTRIBUTES ? item : undefined;
};

/** The request a mission answers, as its answers need it: the id, its point and mark name, and the answers on the feed. */
export type Asker = {
  id: string;
  point?: LatLon;
  markName?: string;
  answers: { uid: string; state: AnswerState }[];
};

/** The answers of `steps` to `asker`, each an answer item of this device's on FIRES, the second after a pause. */
const answerWrites = async (
  asker: Asker | undefined,
  steps: FiresStep[],
  sender: Sender,
  fires: string,
  now: number,
): Promise<Write[]> => {
  if (!asker) return [];
  const writes: Write[] = [];
  for (const [i, step] of steps.entries()) {
    const line = lineOf(step.line);
    const event =
      line === undefined
        ? undefined
        : await answerEvent({
            request: asker,
            state: step.state,
            line,
            sender,
            now: now + (i === 0 ? 0 : FIRES_GAP_MS),
          });
    if (event) writes.push({ event, feed: fires, ...(i === 0 ? {} : { pauseMs: FIRES_GAP_MS }) });
  }
  return writes;
};

/** The state of this device's own answer to the request on the feed, if any. */
export const ownAnswer = async (asker: Asker, sender: Sender): Promise<AnswerState | undefined> => {
  const own = await answerUid(asker.id, sender.uid);
  return asker.answers.find((a) => a.uid === own)?.state;
};

/**
 * The writes of taking `request` for `unit`: the new mission on the drone feed, then the asker's Accepted ("Suunniteltu:
 * Isku 7, 1400 ja 1500 välillä") on FIRES when it is a legal next answer of this device. A text when it cannot be
 * written.
 */
export const takeWrites = async (
  plan: Omit<NewMission, "sender" | "now">,
  asker: Asker,
  sender: Sender,
  feeds: { uav: string; fires: string },
  now: number,
): Promise<Write[] | string> => {
  const event = newMissionEvent({ ...plan, sender, now });
  const mission = await readsAsMission(event);
  if (!mission) return "Tehtävää ei voi kirjoittaa UAVOpsin muodossa.";
  const steps = firesSteps(undefined, mission, await ownAnswer(asker, sender));
  return [
    { event, feed: feeds.uav },
    ...(await answerWrites(asker, steps, sender, feeds.fires, now)),
  ];
};

/**
 * The writes of the team's `step` on `mission`, whose event TAK holds as `held`: the mission re-issued on the drone
 * feed, then what it tells the asker of the request it took, if the feed holds that request. A text when the plugin
 * refuses the step.
 */
export const stepWrites = async (
  held: CotEvent,
  mission: UavopsMission,
  step: Step,
  asker: Asker | undefined,
  sender: Sender,
  feeds: { uav: string; fires: string },
  now: number,
  path?: string,
): Promise<Write[] | string> => {
  const event = stepEvent(held, mission, step, sender, now, path);
  const next = event && (await readsAsMission(event));
  if (!event || !next) return "UAVOps ei salli tätä vaihetta.";
  const sent = asker ? await ownAnswer(asker, sender) : undefined;
  const steps = mission.requestId ? firesSteps(mission.state, next, sent) : [];
  return [
    { event, feed: feeds.uav },
    ...(await answerWrites(asker, steps, sender, feeds.fires, now)),
  ];
};

/**
 * `Planner.plan` as BattleLog makes it for the team's `unit` at `now` (epoch milliseconds): a fresh uid, the number after
 * `highest`, the window `minutes` long from now, Start drawn with `random`. A text when no Start is clear of the target.
 */
export const planOf = (
  request: Taking,
  unit: { id: string; path: string },
  minutes: number,
  highest: number,
  now: number,
  random: () => number = Math.random,
  uuid?: string,
): Omit<NewMission, "sender" | "now"> | string => {
  const from = startPoint(request.markPoint, random);
  if (!from) return "Lähtöpistettä ei löytynyt.";
  return {
    request,
    unit,
    uid: freshMissionUid(uuid),
    number: nextNumber(highest),
    ...windowOf(Math.floor(now / 1000), minutes),
    from,
  };
};
