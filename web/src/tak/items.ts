import { patientCount } from "./casevac.ts";
import { CASEVAC_TYPE, GEOFENCE_BREACH_TYPE, type Position, type TakItem } from "./cot.ts";
import { destination } from "./geo.ts";

export type ItemStatus = "online" | "stale" | "offline";

export const statusOf = (item: TakItem, now: number): ItemStatus => {
  if (item.offline) return "offline";
  return item.stale < now ? "stale" : "online";
};

export const STATUS_LABEL: Record<ItemStatus, string> = {
  online: "Current",
  stale: "Stale",
  offline: "Disconnected",
};

/** ATAK reports 0,0 when a device has no position fix (e.g. WinTAK without location). */
export const hasPosition = (item: TakItem): boolean =>
  item.geometry.type !== "Point" ||
  item.geometry.coordinates[0] !== 0 ||
  item.geometry.coordinates[1] !== 0;

/** A representative point: the item itself, or a shape's first vertex. */
export const anchorOf = (item: TakItem): Position => {
  const g = item.geometry;
  if (g.type === "Point") return g.coordinates;
  if (g.type === "LineString") return g.coordinates[0] ?? [0, 0];
  return g.coordinates[0]?.[0] ?? [0, 0];
};

/**
 * The south-west and north-east corners of everything the item draws: its
 * vertices, and for circles, range rings and bullseyes their outer radius.
 * Undefined for a plain marker, which has no extent to fit.
 */
export const extentOf = (item: TakItem): [Position, Position] | undefined => {
  const g = item.geometry;
  const radius = Math.max(
    item.ellipse?.major ?? 0,
    ...(item.rangeRings ?? []),
    item.bullseye?.radius ?? 0,
  );
  const vertices =
    g.type === "Point"
      ? [g.coordinates]
      : g.type === "LineString"
        ? g.coordinates
        : g.coordinates.flat();
  if (g.type === "Point" && radius <= 0) return undefined;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  // A loop, not Math.min(...): an imported route can have more vertices than a call takes arguments.
  for (const vertex of vertices) {
    const points =
      radius > 0
        ? [0, 90, 180, 270].map((bearing) => destination(vertex, radius, bearing))
        : [vertex];
    for (const [lon, lat] of points) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  return [
    [west, south],
    [east, north],
  ];
};

/**
 * Alerts still in force, newest first. ATAK sends an emergency once, stale in
 * seconds, and keeps it up until cancelled; a breach alert lasts until stale.
 */
const activeAlerts = (items: TakItem[], now: number): TakItem[] =>
  items
    .filter((i) => i.emergency && (i.stale > now || i.type !== GEOFENCE_BREACH_TYPE))
    .sort((a, b) => b.time - a.time);

export const activeEmergencies = (items: TakItem[], now: number): TakItem[] =>
  activeAlerts(items, now).filter((i) => i.type !== GEOFENCE_BREACH_TYPE);

/** Geofence breach alerts from other TAK clients: warnings, not emergencies. */
export const activeBreachAlerts = (items: TakItem[], now: number): TakItem[] =>
  activeAlerts(items, now).filter((i) => i.type === GEOFENCE_BREACH_TYPE);

export const isEmergency = (item: TakItem): boolean =>
  !!item.emergency && item.type !== GEOFENCE_BREACH_TYPE;

export const labelOf = (item: TakItem): string => {
  if (item.emergency && isEmergency(item)) return `${item.emergency.from} · ${item.emergency.kind}`;
  // ATAK names a CASEVAC by its title; the callsign is line 2, who to call.
  const name = item.medevac?.fields.title ?? item.callsign ?? item.uid;
  return `${name}${item.draft ? " (draft)" : ""}`;
};

/** ATAK's team colours, as its team markers are tinted. */
export const TEAM_COLOR: Record<string, string> = {
  White: "#ffffff",
  Yellow: "#ffff00",
  Orange: "#ff7700",
  Magenta: "#ff00ff",
  Red: "#ff0000",
  Maroon: "#7f0000",
  Purple: "#7f007f",
  "Dark Blue": "#00007f",
  Blue: "#0000ff",
  Cyan: "#00ffff",
  Teal: "#007f7f",
  Green: "#00ff00",
  "Dark Green": "#007f00",
  Brown: "#a0714f",
};

export const TEAMS = Object.keys(TEAM_COLOR);

export const teamColor = (team: string | undefined): string =>
  (team && TEAM_COLOR[team]) || "#00ffff";

const AFFILIATION_LETTER: Record<string, string> = {
  f: "F",
  a: "A",
  h: "H",
  s: "S",
  j: "J",
  k: "K",
  n: "N",
  u: "U",
  p: "P",
};

/**
 * The 2525 symbol to draw: the sender's own `__milsym` choice, else one
 * derived from the CoT atom type (`a-f-G-U-C-I` → `SFGPUCI--------`, friendly
 * ground infantry). Unknown function codes still get the right frame.
 */
export const sidcOf = (item: TakItem): string | undefined => {
  if (item.sidc) return item.sidc;
  if (!item.type.startsWith("a-")) return undefined;
  const [, affiliation = "u", dimension = "G", ...fn] = item.type.split("-");
  const letter = AFFILIATION_LETTER[affiliation] ?? "U";
  return `S${letter}${dimension}P${fn.join("").padEnd(6, "-").slice(0, 6)}-----`;
};

const AFFILIATION_NAME: Record<string, string> = {
  f: "Friendly",
  a: "Assumed friend",
  h: "Hostile",
  s: "Suspect",
  j: "Joker",
  k: "Faker",
  n: "Neutral",
  u: "Unknown",
  p: "Pending",
};

const DIMENSION_NAME: Record<string, string> = {
  G: "ground",
  A: "air",
  S: "sea",
  U: "subsurface",
  P: "space",
  F: "SOF",
};

// Most specific prefix first.
const OTHER_TYPE_NAME: [prefix: string, name: string][] = [
  [GEOFENCE_BREACH_TYPE, "Geofence breach"],
  ["b-a-", "Emergency"],
  ["b-m-p-s-p-i", "Sensor point of interest"],
  ["b-m-p-s-m", "Spot marker"],
  ["b-m-p-w", "Waypoint"],
  ["b-m-p-c", "Checkpoint"],
  ["b-m-r", "Route"],
  ["b-m-p", "Map point"],
  ["u-r-b-c-c", "Range rings"],
  ["u-r-b-bullseye", "Bullseye"],
  ["u-d-c-c", "Circle"],
  ["u-d-c-e", "Ellipse"],
  ["u-d-r", "Rectangle"],
  ["u-d-f", "Line"],
  ["u-d-p", "Point"],
  ["u-d-", "Drawing"],
];

/** Plain-language name for an item's type, e.g. `a-h-G` → "Hostile ground unit". */
export const describeType = (item: TakItem): string => {
  const t = item.type;
  if (item.team) return "TAK user";
  if (t.startsWith("a-")) {
    const [, affiliation = "", dimension = ""] = t.split("-");
    const where = DIMENSION_NAME[dimension];
    return `${AFFILIATION_NAME[affiliation] ?? "Unknown"} ${where ? `${where} ` : ""}unit`;
  }
  // ATAK draws lines and areas as the same type; a closed one is an area.
  if (t.startsWith("u-d-f") && item.geometry.type === "Polygon") return "Area";
  if (t.startsWith(CASEVAC_TYPE)) {
    const patients = item.medevac ? patientCount(item.medevac) : 0;
    return patients ? `CASEVAC · ${count(patients, "patient")}` : "CASEVAC";
  }
  return OTHER_TYPE_NAME.find(([prefix]) => t.startsWith(prefix))?.[1] ?? "Map item";
};

/** `ATAK-CIV 5.8.0.4 (174b425).1787255575-CIV` → `ATAK-CIV 5.8.0.4`. */
export const shortDevice = (device: string): string => device.replace(/\s*\(.*$/, "");

/** "12 s", "4 min", "3 h", "2 d" ago. */
/** "1 item", "2 items": for nouns that take an s. */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * ATAK's unit statuses, as it writes them into the 2525 code: the 4th
 * character of a 2525C code, the 7th digit of a 2525D one.
 */
export const UNIT_STATUSES = {
  present: { label: "Present", c: "P", d: "0" },
  anticipated: { label: "Anticipated / planned", c: "A", d: "1" },
  capable: { label: "Fully capable", c: "C", d: "2" },
  damaged: { label: "Damaged", c: "D", d: "3" },
  destroyed: { label: "Destroyed", c: "X", d: "4" },
  full: { label: "Full to capacity", c: "F", d: "5" },
} as const;

export type UnitStatus = keyof typeof UNIT_STATUSES;

export const isNumericSidc = (sidc: string) => /^\d{20,30}$/.test(sidc);

export const unitStatusOf = (sidc: string): UnitStatus => {
  const at = isNumericSidc(sidc) ? sidc[6] : sidc[3];
  const match = Object.entries(UNIT_STATUSES).find(
    ([, s]) => (isNumericSidc(sidc) ? s.d : s.c) === at,
  );
  return (match?.[0] as UnitStatus | undefined) ?? "present";
};

export const withUnitStatus = (sidc: string, status: UnitStatus): string => {
  const numeric = isNumericSidc(sidc);
  const at = numeric ? 6 : 3;
  const value = numeric ? UNIT_STATUSES[status].d : UNIT_STATUSES[status].c;
  return sidc.slice(0, at) + value + sidc.slice(at + 1);
};
