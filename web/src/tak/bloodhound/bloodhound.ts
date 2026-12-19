import { type Position, type TakItem, toChange } from "../cot.ts";
import { bearing, distance } from "../geo.ts";

export const NEEDS_POSITION =
  "Bloodhound needs your position: share it, use Locate me or set it on the map";

/** ATAK's defaults (`BloodHoundPreferences`): seconds of ETA where the line changes colour. */
export const OUTER_ETA_S = 180;
export const INNER_ETA_S = 60;
/** Within this ETA the line blinks the flash colour for one tick in `FLASH_EVERY`. */
export const FLASH_ETA_S = 360;
export const FLASH_TICK_MS = 300;
export const FLASH_EVERY = 9;

/** The line's colour; data on the map, so ATAK's own colours. */
export const LINE_COLORS = {
  outer: "#00ff00",
  middle: "#ffff00",
  inner: "#ff0000",
  flash: "#000000",
} as const;

/** Which of ATAK's three ETA bands; an unknown ETA counts as far away. */
export type EtaBand = "outer" | "middle" | "inner";

export const etaBand = (eta: number | undefined): EtaBand =>
  eta === undefined || eta > OUTER_ETA_S ? "outer" : eta > INNER_ETA_S ? "middle" : "inner";

export const lineColor = (eta: number | undefined, tick: number): string =>
  eta !== undefined && eta <= FLASH_ETA_S && tick % FLASH_EVERY === 0
    ? LINE_COLORS.flash
    : LINE_COLORS[etaBand(eta)];

export type Tracker = {
  position: Position;
  /** Metres per second and degrees true, when known. */
  speed?: number;
  course?: number;
};

export type Readout = {
  /** The tracker's position, which the bearing is from. */
  from: Position;
  /** Metres. */
  range: number;
  /** Degrees true from the tracker. */
  bearing: number;
  /** Degrees clockwise from the tracker's heading, in [0, 360); only when it has one. */
  relative?: number;
  /** Seconds at the tracker's speed, straight line; unknown while still. */
  eta?: number;
};

/** ATAK's `_updateLinkInfo`: range, bearing, bearing against heading and ETA to the target. */
export const readout = (tracker: Tracker, target: Position): Readout => {
  const range = distance(tracker.position, target);
  const toTarget = bearing(tracker.position, target);
  const { speed, course } = tracker;
  return {
    from: tracker.position,
    range,
    bearing: toTarget,
    relative: course === undefined ? undefined : (((toTarget - course) % 360) + 360) % 360,
    eta: speed && speed > 0 ? range / speed : undefined,
  };
};

const pad2 = (n: number) => String(n).padStart(2, "0");

/** `mm:ss`, or `hh:mm:ss` from an hour, as ATAK's HUD writes it; `---` when unknown. */
export const formatEta = (seconds: number | undefined): string => {
  if (seconds === undefined) return "---";
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const mmss = `${pad2(Math.floor((whole % 3600) / 60))}:${pad2(whole % 60)}`;
  return h > 0 ? `${pad2(h)}:${mmss}` : mmss;
};

/** "045°R", ATAK's bearing relative to the tracker's heading. */
export const formatRelative = (degrees: number): string =>
  `${String(Math.round(degrees) % 360).padStart(3, "0")}°R`;

/** The target name as ATAK's HUD fits it: 17 characters and an ellipsis past 20. */
export const fitName = (name: string): string =>
  name.length > 20 ? `${name.slice(0, 17)}...` : name;

const UNKNOWN = 9_999_999;
const DAY_MS = 86_400_000;
export const GOTO_UID = "bloodhound-goto";

/** The waypoint ATAK drops where the map is tapped for a target; kept in this browser, never sent. */
export const gotoWaypoint = ([lon, lat]: Position, now = Date.now()): TakItem | undefined => {
  const change = toChange({
    uid: GOTO_UID,
    type: "b-m-p-w-GOTO",
    how: "h-e",
    time: now,
    start: now,
    stale: now + DAY_MS,
    lat,
    lon,
    hae: UNKNOWN,
    ce: UNKNOWN,
    le: UNKNOWN,
    detail: '<contact callsign="GOTO"/>',
  });
  return change?.kind === "upsert" ? change.item : undefined;
};
