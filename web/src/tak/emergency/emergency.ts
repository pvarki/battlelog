import type { CotEvent, Position } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { SELF_TYPE } from "../position/self-sa.ts";
import { escapeXml } from "../protocol/cot-xml.ts";

/**
 * Raising and cancelling the user's own emergency, written as ATAK's
 * `EmergencyManager` writes them so ATAK users get their alert and its cancel.
 */

/** The kinds ATAK's emergency tool offers a person to raise, by CoT type, with ATAK's names. */
export const EMERGENCY_KINDS = [
  { type: "b-a-o-tbl", label: "911 Alert" },
  { type: "b-a-o-pan", label: "Ring The Bell" },
  { type: "b-a-o-opn", label: "In Contact" },
] as const;

export type EmergencyKind = (typeof EMERGENCY_KINDS)[number];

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
