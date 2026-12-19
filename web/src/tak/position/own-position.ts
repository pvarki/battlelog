import { formatAge } from "../../time.ts";
import type { Fix } from "./self-sa.ts";

/** The status chip's states: ATAK's red NO GPS is the one that asks for action. */
export type PositionSharing = "off" | "gps" | "manual" | "none" | "hidden";

export const positionSharing = ({
  sharing,
  hidden,
  gpsFix,
  fix,
}: {
  sharing: boolean;
  hidden: boolean;
  gpsFix: Fix | undefined;
  fix: Fix | undefined;
}): PositionSharing => {
  if (!sharing) return "off";
  if (hidden) return "hidden";
  if (gpsFix) return "gps";
  return fix ? "manual" : "none";
};

export type PositionSource = { kind: "gps" | "manual" | "none"; text: string };

/** Where the position comes from, in the card's words: "GPS · ±8 m · 5 s ago". */
export const positionSource = (
  gpsFix: Fix | undefined,
  manual: Fix | undefined,
  lastFixAt: number | undefined,
  now: number,
): PositionSource => {
  if (gpsFix) {
    const age = gpsFix.time === undefined ? "" : ` · ${formatAge(now - gpsFix.time)} ago`;
    return { kind: "gps", text: `GPS · ±${Math.round(gpsFix.accuracy)} m${age}` };
  }
  if (manual) {
    const age = manual.time === undefined ? "" : ` · set ${formatAge(now - manual.time)} ago`;
    return { kind: "manual", text: `Manual position${age}` };
  }
  const last = lastFixAt === undefined ? "" : ` · last fix ${formatAge(now - lastFixAt)} ago`;
  return { kind: "none", text: `NO GPS${last}` };
};

const dash = "–";

/** The card's four tiles, as ATAK's bottom bar reads them out. */
export const fixValues = (fix: Fix | undefined, heading: (course: number) => string) => ({
  elevation: fix?.hae === undefined ? dash : `${Math.round(fix.hae)} m`,
  heading: fix?.course === undefined ? dash : heading(fix.course),
  speed: fix?.speed === undefined ? dash : `${Math.round(fix.speed * 3.6)} km/h`,
  accuracy: !fix ? dash : fix.manual ? "Manual" : `±${Math.round(fix.accuracy)} m`,
});
