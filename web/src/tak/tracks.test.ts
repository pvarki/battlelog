import { expect, test } from "vitest";
import type { Position, TakItem } from "./cot.ts";
import {
  joinTracks,
  mergeTrack,
  OWN_TRACK_MAX_POINTS,
  recordFix,
  timeLabelPoints,
  TRACK_MAX_AGE_MS,
  TRACK_MAX_POINTS,
  trackColor,
  trackFeatures,
  type TrackPoint,
  trackSummary,
  trailSince,
} from "./tracks.ts";

const at = (time: number, lon = 25 + time / 1000): TrackPoint => ({ position: [lon, 60], time });

const item = (uid: string, type: string, position: Position, team?: string): TakItem => ({
  uid,
  type,
  time: 0,
  stale: 0,
  team,
  geometry: { type: "Point", coordinates: position },
  event: {} as TakItem["event"],
});

test("points from the live stream and history merge in time order", () => {
  const track = mergeTrack([at(3000)], [at(1000), at(2000)], 3000);
  expect(track.map((p) => p.time)).toEqual([1000, 2000, 3000]);
});

test("GPS jitter and no-fix positions are not movement", () => {
  const jitter: TrackPoint = { position: [25.00001, 60], time: 2 };
  const noFix: TrackPoint = { position: [0, 0], time: 3 };
  expect(mergeTrack([], [at(1, 25), jitter, noFix], 3)).toEqual([at(1, 25)]);
});

test("tracks keep the last two hours and at most the point cap", () => {
  const now = TRACK_MAX_AGE_MS + 5000;
  expect(mergeTrack([at(4000), at(6000)], [], now).map((p) => p.time)).toEqual([6000]);
  const many = Array.from({ length: TRACK_MAX_POINTS + 10 }, (_, i) => at(i * 1000));
  const capped = mergeTrack([], many, many.length * 1000);
  expect(capped).toHaveLength(TRACK_MAX_POINTS);
  expect(capped.at(-1)?.time).toBe((many.length - 1) * 1000);
});

test("users are in their team colour, units in ATAK's affiliation colour", () => {
  expect(trackColor(item("u", "a-f-G-U-C", [25, 60], "Cyan"))).toBe("#00ffff");
  expect(trackColor(item("d", "a-f-A-M-F-Q", [25, 60]))).toBe("#80e0ff");
  expect(trackColor(item("h", "a-h-G", [25, 60]))).toBe("#ff8080");
});

test("a track runs to the item's current position, unless its group is hidden", () => {
  const drone = item("d", "a-f-A", [25.003, 60]);
  const tracks = new Map([["d", [at(1000), at(2000)]]]);
  const solid = () => ({ color: "#ff0000", line: "solid" as const, timeLabels: false });
  const [line, crumbs] = trackFeatures([drone], tracks, new Set(), { lookOf: solid }).features;
  expect(line?.geometry).toEqual({
    type: "LineString",
    coordinates: [
      [26, 60],
      [27, 60],
      [25.003, 60],
    ],
  });
  expect(crumbs?.geometry.type).toBe("MultiPoint");
  expect(trackFeatures([drone], tracks, new Set(["markers/friendly"])).features).toEqual([]);
});

test("an unchanged trail keeps its features; a moved item's is drawn again", () => {
  const drone = item("d", "a-f-A", [25.003, 60]);
  const tracks = new Map([["d", [at(1000), at(2000)]]]);
  const first = trackFeatures([drone], tracks, new Set()).features;
  expect(trackFeatures([drone], tracks, new Set()).features).toEqual(first);
  expect(trackFeatures([drone], tracks, new Set()).features[0]).toBe(first[0]);
  const moved = item("d", "a-f-A", [25.004, 60]);
  expect(trackFeatures([moved], tracks, new Set()).features[0]).not.toBe(first[0]);
});

test("ATAK draws tracks as arrows by default: no crumb dots, an arrow image on the line", () => {
  const drone = item("d", "a-f-A", [25.003, 60]);
  const features = trackFeatures(
    [drone],
    new Map([["d", [at(1000), at(2000)]]]),
    new Set(),
  ).features;
  expect(features).toHaveLength(1);
  expect(features[0]?.properties).toMatchObject({ line: "arrows", icon: expect.any(String) });
});

test("only crumbs since the span's start are drawn, and a trail's own start wins", () => {
  const drone = item("d", "a-f-A", [25.003, 60]);
  const tracks = new Map([["d", [at(1000), at(2000), at(3000)]]]);
  const [line] = trackFeatures([drone], tracks, new Set(), { since: 2000 }).features;
  expect(line?.geometry).toMatchObject({
    coordinates: [
      [27, 60],
      [28, 60],
      [25.003, 60],
    ],
  });
  const own = {
    uid: "self",
    points: [at(1000), at(2000), at(3000)],
    color: "#0000ff",
    line: "dashed" as const,
    timeLabels: false,
    since: 3000,
  };
  const drawn = trackFeatures([], new Map(), new Set(), { since: 0, extra: [own] }).features;
  expect(drawn).toEqual([]);
});

test("time labels sit on round steps, about six per track", () => {
  const minute = 60_000;
  const points = Array.from({ length: 61 }, (_, i) => at(i * minute));
  const times = timeLabelPoints(points).map((p) => p.time / minute);
  expect(times).toEqual([0, 10, 20, 30, 40, 50, 60]);
  const drone = item("d", "a-f-A", [25.003, 60]);
  const look = () => ({ color: "#fff", line: "solid" as const, timeLabels: true });
  const labels = trackFeatures([drone], new Map([["d", points]]), new Set(), {
    lookOf: look,
  }).features.filter((f) => f.geometry.type === "Point");
  expect(labels).toHaveLength(7);
});

test("a track's summary: span, distance and average speed", () => {
  const summary = trackSummary([
    { position: [25, 60], time: 0 },
    { position: [25, 60.01], time: 600_000 },
  ]);
  expect(summary?.metres).toBeCloseTo(1113, -1);
  expect(summary?.avgSpeed).toBeCloseTo(1113 / 600, 1);
  expect(trackSummary([at(1)])).toBeUndefined();
});

test("trail spans count back from now; today starts at local midnight", () => {
  const now = new Date(2026, 11, 19, 14, 30).getTime();
  expect(trailSince("15m", now)).toBe(now - 15 * 60_000);
  expect(trailSince("today", now)).toBe(new Date(2026, 11, 19).getTime());
  expect(trailSince("all", now)).toBe(Number.NEGATIVE_INFINITY);
});

test("own fixes are recorded unless jitter, keeping the newest up to the cap", () => {
  const track = recordFix([], at(1, 25));
  expect(recordFix(track, { position: [25.00001, 60], time: 2 })).toBe(track);
  expect(recordFix(track, at(3, 25.1))).toHaveLength(2);
  const full = Array.from({ length: OWN_TRACK_MAX_POINTS }, (_, i) => at(i, 25 + i / 1000));
  const next = recordFix(full, at(1e9, 50));
  expect(next).toHaveLength(OWN_TRACK_MAX_POINTS);
  expect(next.at(-1)?.time).toBe(1e9);
});

test("held points and TAK's history join in time order without repeats", () => {
  expect(joinTracks([at(3000), at(1000)], [at(2000), at(3000)]).map((p) => p.time)).toEqual([
    1000, 2000, 3000,
  ]);
});
