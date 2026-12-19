import type { Feature, FeatureCollection } from "geojson";
import type { Position, TakItem } from "./cot.ts";
import { distance } from "./geo.ts";
import { hasPosition, teamColor } from "./items.ts";
import { arrowhead, labelImage } from "./map/symbols.ts";
import { groupOf, isHidden } from "./overlays.ts";
import type { CotEvent } from "./protocol/cot-event.ts";

/**
 * Where moving items have been, drawn like ATAK's breadcrumb trail: a line in
 * the item's team colour (or affiliation colour for units) with a dot per fix.
 */

export type TrackPoint = { position: Position; time: number };

export const TRACK_MAX_AGE_MS = 2 * 60 * 60 * 1000;
export const TRACK_MAX_POINTS = 500;
// ATAK's default bread_dist_threshold: closer fixes are GPS jitter, not movement.
const MIN_STEP_M = 2;

// ATAK's Marker.getAffiliationColor, used when an item has no team.
const AFFILIATION_COLOR: [prefix: string, color: string][] = [
  ["a-f-A-C", "#ffa1ff"],
  ["a-f-G-E-V-C", "#ffa1ff"],
  ["a-f", "#80e0ff"],
  ["a-h", "#ff8080"],
  ["a-n", "#aaffaa"],
  ["a-u", "#e1ff80"],
];

const isFix = ({ position: [lon, lat] }: TrackPoint) => lon !== 0 || lat !== 0;

/**
 * `track` with `added` merged in time order, trimmed to the last
 * `TRACK_MAX_AGE_MS` before `now` and at most `TRACK_MAX_POINTS` points.
 */
export const mergeTrack = (track: TrackPoint[], added: TrackPoint[], now: number): TrackPoint[] => {
  const since = now - TRACK_MAX_AGE_MS;
  const sorted = [...track, ...added]
    .filter((p) => p.time >= since && isFix(p))
    .sort((a, b) => a.time - b.time);
  const kept: TrackPoint[] = [];
  for (const point of sorted) {
    const last = kept.at(-1);
    if (!last || distance(last.position, point.position) >= MIN_STEP_M) kept.push(point);
  }
  return kept.slice(-TRACK_MAX_POINTS);
};

export const trackPointOf = (event: CotEvent): TrackPoint => ({
  position: [event.lon, event.lat],
  time: event.time,
});

export const trackColor = (item: TakItem): string =>
  item.team
    ? teamColor(item.team)
    : (AFFILIATION_COLOR.find(([prefix]) => item.type.startsWith(prefix))?.[1] ?? "#ffffff");

export type TrackLine = "solid" | "dashed" | "arrows";
/** How a track is drawn; the colour, when unset, is the item's own (`trackColor`). */
export type TrackStyle = { color?: string; line: TrackLine };
// ATAK's BreadcrumbReceiver: TRACK_COLORS, DEFAULT_LINE_STYLE and the self track's DEFAULT_LINE_COLOR.
export const TRACK_COLORS = [
  { color: "#ff0000", name: "Red" },
  { color: "#ff8000", name: "Orange" },
  { color: "#ffff00", name: "Yellow" },
  { color: "#00ff00", name: "Green" },
  { color: "#00ffff", name: "Cyan" },
  { color: "#0000ff", name: "Blue" },
  { color: "#8000ff", name: "Purple" },
  { color: "#ffffff", name: "White" },
];
export const DEFAULT_TRACK_STYLE: TrackStyle = { line: "arrows" };
export const SELF_TRACK_COLOR = "#0000ff";

/** How much of each trail the map shows: ATAK's crumb trail length, as presets. */
export type TrailSpan = "15m" | "1h" | "today" | "all";
export const TRAIL_SPANS: { value: TrailSpan; label: string }[] = [
  { value: "15m", label: "Last 15 min" },
  { value: "1h", label: "1 h" },
  { value: "today", label: "Today" },
  { value: "all", label: "All" },
];

/** The earliest moment `span` shows at `now`. */
export const trailSince = (span: TrailSpan, now: number): number => {
  if (span === "15m") return now - 15 * 60_000;
  if (span === "1h") return now - 60 * 60_000;
  if (span === "today") return new Date(now).setHours(0, 0, 0, 0);
  return Number.NEGATIVE_INFINITY;
};

export type TrackSummary = { start: number; end: number; metres: number; avgSpeed: number };

/** As ATAK's Track Details sums a track up: when, how far, and how fast on average (m/s). */
export const trackSummary = (points: TrackPoint[]): TrackSummary | undefined => {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last || points.length < 2) return undefined;
  let metres = 0;
  for (let i = 1; i < points.length; i++)
    metres += distance((points[i - 1] as TrackPoint).position, (points[i] as TrackPoint).position);
  const seconds = (last.time - first.time) / 1000;
  return {
    start: first.time,
    end: last.time,
    metres,
    avgSpeed: seconds > 0 ? metres / seconds : 0,
  };
};

const LABEL_STEPS_MIN = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

/**
 * The crumbs to put a time beside: the first at or after each round step
 * (1, 2, 5, 10… min), the step chosen so a track gets about `max` of them.
 */
export const timeLabelPoints = (points: TrackPoint[], max = 6): TrackPoint[] => {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last) return [];
  const minutes = (last.time - first.time) / 60_000 / max;
  const step = (LABEL_STEPS_MIN.find((m) => m >= minutes) ?? 1440) * 60_000;
  const labelled: TrackPoint[] = [];
  let next = Math.ceil(first.time / step) * step;
  for (const point of points) {
    if (point.time < next) continue;
    labelled.push(point);
    next = (Math.floor(point.time / step) + 1) * step;
  }
  return labelled;
};

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (time: number) => {
  const d = new Date(time);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** One trail to draw: its crumbs, where it ends now (the item's position), and its look. */
export type Trail = {
  uid: string;
  points: TrackPoint[];
  end?: Position;
  color: string;
  line: TrackLine;
  timeLabels: boolean;
  /** Crumbs older than this aren't drawn; absent: as for every trail. */
  since?: number;
};

// Track arrays are replaced, never changed, when a point arrives: an unchanged trail keeps its
// features, so a thousand long trails aren't rebuilt (or compared point by point) per update.
const drawnTracks = new WeakMap<TrackPoint[], { key: string; features: Feature[] }>();

const trailDrawing = (trail: Trail, sinceAll: number): Feature[] => {
  const { uid, points, end, color, line: style, timeLabels } = trail;
  const since = trail.since ?? sinceAll;
  const key = JSON.stringify([end, color, style, timeLabels, since]);
  const drawn = drawnTracks.get(points);
  if (drawn?.key === key) return drawn.features;
  const shown = since > Number.NEGATIVE_INFINITY ? points.filter((p) => p.time >= since) : points;
  const crumbs = shown.map((p) => p.position);
  const line = end ? [...crumbs, end] : crumbs;
  const properties = {
    uid,
    color,
    line: style,
    ...(style === "arrows" && { icon: arrowhead(color).id }),
  };
  const features: Feature[] =
    line.length < 2
      ? []
      : [
          {
            type: "Feature",
            id: `${uid}:line`,
            geometry: { type: "LineString", coordinates: line },
            properties,
          },
          ...(style === "arrows"
            ? []
            : [
                {
                  type: "Feature" as const,
                  id: `${uid}:crumbs`,
                  geometry: { type: "MultiPoint" as const, coordinates: crumbs },
                  properties,
                },
              ]),
          ...(timeLabels
            ? timeLabelPoints(shown).map((p): Feature => ({
                type: "Feature",
                id: `${uid}:time:${p.time}`,
                geometry: { type: "Point", coordinates: p.position },
                properties: { uid, icon: labelImage(clock(p.time)).id },
              }))
            : []),
        ];
  drawnTracks.set(points, { key, features });
  return features;
};

export type TrackOptions = {
  /** The look of an item's trail; absent: its own colour, ATAK's arrows, no times. */
  lookOf?: (item: TakItem) => Pick<Trail, "color" | "line" | "timeLabels">;
  /** Crumbs older than this aren't drawn. */
  since?: number;
  /** Trails drawn as well, such as the user's own. */
  extra?: Trail[];
};

const defaultLook = (item: TakItem) => ({
  color: trackColor(item),
  line: DEFAULT_TRACK_STYLE.line,
  timeLabels: false,
});

/** The tracks of `items` that aren't hidden, each ending at the item's current position. */
export const trackFeatures = (
  items: TakItem[],
  tracks: ReadonlyMap<string, TrackPoint[]>,
  hidden: ReadonlySet<string>,
  { lookOf = defaultLook, since = Number.NEGATIVE_INFINITY, extra = [] }: TrackOptions = {},
): FeatureCollection => {
  const features: Feature[] = [];
  for (const item of items) {
    const points = tracks.get(item.uid);
    if (!points?.length || item.geometry.type !== "Point" || isHidden(groupOf(item), hidden))
      continue;
    const end = hasPosition(item) ? (item.geometry.coordinates as Position) : undefined;
    features.push(...trailDrawing({ uid: item.uid, points, end, ...lookOf(item) }, since));
  }
  for (const trail of extra) features.push(...trailDrawing(trail, since));
  return { type: "FeatureCollection", features };
};

/** The most points the user's own recorded track keeps; the oldest go first. */
export const OWN_TRACK_MAX_POINTS = 20_000;

/** `track` with a new fix of the user's own, unless it's GPS jitter beside the last one. */
export const recordFix = (track: TrackPoint[], point: TrackPoint): TrackPoint[] => {
  const last = track.at(-1);
  if (!isFix(point) || (last && distance(last.position, point.position) < MIN_STEP_M)) return track;
  return [...track, point].slice(-OWN_TRACK_MAX_POINTS);
};

/** Two lists of one item's points as one, in time order, each moment once. */
export const joinTracks = (a: TrackPoint[], b: TrackPoint[]): TrackPoint[] => {
  const sorted = [...a, ...b].sort((x, y) => x.time - y.time);
  return sorted.filter((p, i) => p.time !== sorted[i - 1]?.time);
};
