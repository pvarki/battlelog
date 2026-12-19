import type { CotEvent, Position } from "../cot.ts";
import { bearing, distance } from "../geo.ts";
import type { Sender } from "../identity.ts";
import { SELF_TYPE } from "../position/self-sa.ts";
import { escapeXml } from "../protocol/cot-xml.ts";
import { formatBearingIn, formatRange, type Units } from "../units.ts";

/**
 * Raising and cancelling the user's own emergency, written as ATAK's
 * `EmergencyManager` writes them so ATAK users get their alert and its cancel.
 */

/**
 * The kinds ATAK's emergency tool offers a person to raise, by CoT type. `label` is ATAK's
 * name, sent on the wire; `title` and `hint` are what the buttons say. In contact comes
 * first: for troops in contact it is the one that matters most.
 */
export const EMERGENCY_KINDS = [
  { type: "b-a-o-opn", label: "In Contact", title: "In contact", hint: "Troops in contact" },
  { type: "b-a-o-tbl", label: "911 Alert", title: "911 alert", hint: "Need help now" },
  {
    type: "b-a-o-pan",
    label: "Ring The Bell",
    title: "Ring the bell",
    hint: "Attention, everyone look",
  },
] as const;

export type EmergencyKind = (typeof EMERGENCY_KINDS)[number];

/** The kind last raised, as ATAK remembers it; In contact until one is. */
export const kindOf = (type: string | undefined): EmergencyKind =>
  EMERGENCY_KINDS.find((k) => k.type === type) ?? EMERGENCY_KINDS[0];

/** How an alert's kind reads on screen: ATAK's names for its own, as sent for others. */
export const titleOf = (label: string): string =>
  EMERGENCY_KINDS.find((k) => k.label === label)?.title ?? label;

/** How far and which way an alert is from the user, e.g. "4.5 km · 142°T from you". */
export const awayFrom = (from: Position, to: Position, units: Units): string =>
  `${formatRange(distance(from, to), units.distance)} · ${formatBearingIn(bearing(from, to), units, from)} from you`;

/** How long the user's own alert has been up, as a clock: "0:42", "1:02:03". */
export const formatElapsed = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

/** Where the alert is: a device fix, or a point the user picked on the map. */
export type AlertPlace = { position: Position; hae?: number; accuracy?: number; picked?: boolean };

// ATAK sends each once with this stale; receivers keep the alert until it's cancelled.
const STALE_MS = 10_000;
const UNKNOWN = 9_999_999;

/** ATAK gives each person one emergency uid, so a cancel or a new kind replaces the alert. */
export const ownEmergencyUid = (sender: Sender) => `${sender.uid}-9-1-1`;

const envelope = (sender: Sender, place: AlertPlace, type: string, now: number) => {
  const [lon, lat] = place.position;
  return {
    uid: ownEmergencyUid(sender),
    type,
    how: place.picked ? "h-e" : "m-g",
    time: now,
    start: now,
    stale: now + STALE_MS,
    lat,
    lon,
    hae: place.hae ?? UNKNOWN,
    ce: place.accuracy ?? UNKNOWN,
    le: UNKNOWN,
  };
};

export const emergencyEvent = (
  kind: EmergencyKind,
  sender: Sender,
  place: AlertPlace,
  now = Date.now(),
): CotEvent => ({
  ...envelope(sender, place, kind.type, now),
  detail: [
    `<link uid="${escapeXml(sender.uid)}" type="${SELF_TYPE}" relation="p-p"/>`,
    `<contact callsign="${escapeXml(`${sender.callsign}-Alert`)}"/>`,
    `<emergency type="${kind.label}">${escapeXml(sender.callsign)}</emergency>`,
  ].join(""),
});

export const cancelEmergencyEvent = (
  sender: Sender,
  place: AlertPlace,
  now = Date.now(),
): CotEvent => ({
  ...envelope(sender, place, "b-a-o-can", now),
  detail: `<emergency cancel="true">${escapeXml(sender.callsign)}</emergency>`,
});
