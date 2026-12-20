// @vitest-environment happy-dom
import type { Feature } from "geojson";
import type { Map as MapLibreMap } from "maplibre-gl";
import { expect, test, vi } from "vitest";
import { type CorridorFields, newCorridorEvent } from "../corridors/events.ts";
import { type Position, type TakItem, toChange } from "../cot.ts";
import { declination } from "../north.ts";
import { DEFAULT_UNITS } from "../units.ts";
import {
  createPictureDrawer,
  rangeBearingText,
  sensorCone,
  sourceDiff,
  toSources,
  withoutEndedCorridors,
} from "./layers.ts";
import { SOURCE_NAMES } from "./sources.ts";

test("a sensor cone is a closed wedge from the sensor, its edges fov apart around the azimuth", () => {
  const origin: [number, number] = [25, 60];
  const cone = sensorCone(origin, {
    azimuth: 90,
    fov: 60,
    range: 1000,
    fill: { color: "#ffffff", opacity: 0.3 },
    stroke: { color: "#cccccc", opacity: 1 },
  });
  expect(cone[0]).toEqual(origin);
  expect(cone.at(-1)).toEqual(origin);
  const [left, right] = [cone[1] as [number, number], cone.at(-2) as [number, number]];
  // Edges at 60° and 120°: both east of the sensor, near-mirrored across its latitude.
  expect(left[0]).toBeGreaterThan(25);
  expect(left[1] - 60).toBeGreaterThan(0);
  expect(left[1] - 60).toBeCloseTo(60 - right[1], 4);
});

import { tacticalOverlayColors } from "./layers.ts";

test("ATAK's tactical overlay: left/right as seen looking out of the front, so a south front has red east", () => {
  // Corners counter-clockwise from south-west: front = south wall.
  const square: [number, number][] = [
    [22.0, 60.0],
    [22.001, 60.0],
    [22.001, 60.0005],
    [22.0, 60.0005],
    [22.0, 60.0],
  ];
  // Walls: south (front), east, north (back), west.
  expect(tacticalOverlayColors(square)).toEqual(["#ffffff", "#ff0000", "#000000", "#00ff00"]);
  // Same building drawn clockwise from south-east; walls: south, west, north, east.
  const clockwise = [square[1], square[0], square[3], square[2], square[1]] as [number, number][];
  expect(tacticalOverlayColors(clockwise)).toEqual(["#ffffff", "#00ff00", "#000000", "#ff0000"]);
});

const dot = (n: number): Feature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [n, n] },
  properties: {},
});
const drawing = (points: Feature[]) => ({
  points,
  shapes: [],
  markerLabels: [],
  lineLabels: [],
  decorations: [],
  tactical: [],
});

test("a source diff sends only what changed: new and changed items, and ids an item lost", () => {
  const still = drawing([dot(1)]);
  const before = new Map([
    ["a", still],
    ["b", drawing([dot(2), dot(3)])],
    ["gone", drawing([dot(4)])],
  ]);
  const after = new Map([
    ["a", still],
    ["b", drawing([dot(5)])],
    ["new", drawing([dot(6)])],
  ]);
  const { add, remove } = sourceDiff(before, after, "points");
  expect(add.map((f) => f.id)).toEqual(["b\u00000", "new\u00000"]);
  expect(remove).toEqual(["b\u00001", "gone\u00000"]);
  expect(sourceDiff(after, after, "points")).toEqual({ add: [], remove: [] });
});

test("an R&B line's CoT bearing is true whatever northRef says, and reads in the viewer's north", () => {
  const item = toChange({
    uid: "rb",
    type: "u-rb-a",
    how: "h-e",
    time: Date.now(),
    start: Date.now(),
    stale: Date.now() + 60_000,
    lat: 60,
    lon: 25,
    hae: 0,
    ce: 0,
    le: 0,
    detail: '<range value="1200"/><bearing value="45"/><northRef value="1"/>',
  });
  if (item?.kind !== "upsert" || !item.item.rangeBearing) throw new Error("expected R&B");
  const from: Position = [25, 60];
  expect(rangeBearingText(item.item.rangeBearing, { ...DEFAULT_UNITS, northRef: "T" }, from)).toBe(
    "→ 45°T   1.20 km",
  );
  // ATAK's bearing is true whatever northRef says; it shows in the viewer's north.
  const magnetic = 45 - declination(from);
  expect(rangeBearingText(item.item.rangeBearing, DEFAULT_UNITS, from)).toBe(
    `→ ${Math.round(magnetic)}°M   1.20 km`,
  );
});

const NOW = Date.parse("2026-12-17T12:07:00Z");
const nowS = NOW / 1000;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const corridorItem = (fields: Partial<CorridorFields> = {}) => {
  const change = toChange(
    newCorridorEvent(
      { name: "K1", type: "air", unit: "k", t0: nowS - 600, t1: nowS + 6000, ...fields },
      [
        [22, 60],
        [23, 60],
        [23, 61],
      ],
      { uid: "me", callsign: "me" },
      "1K",
      NOW,
    ),
  );
  if (change?.kind !== "upsert") throw new Error("expected upsert");
  return change.item;
};
const fakeMap = () => {
  const sources = new Map(
    SOURCE_NAMES.map((name) => [
      `tak-${name}`,
      { type: "geojson", setData: vi.fn(), updateData: vi.fn() },
    ]),
  );
  const map = { getSource: (id: string) => sources.get(id), getProjection: () => undefined };
  return { map: map as unknown as MapLibreMap, sources };
};
const outline = (sources: { shapes: { features: Feature[] } }) =>
  sources.shapes.features[0]?.properties as { strokeOpacity: number; fillOpacity: number };

test("an ended corridor is left off the map unless it is selected", () => {
  const ended = corridorItem({ t0: nowS - 9000, t1: nowS - 60 });
  const open = corridorItem();
  expect(withoutEndedCorridors([ended, open], NOW, [])).toEqual([open]);
  expect(withoutEndedCorridors([ended, open], NOW, [ended.uid])).toEqual([ended, open]);
  const items = [open];
  expect(withoutEndedCorridors(items, NOW, [])).toBe(items);
});

test("a corridor closed now or not yet started is drawn at 0.35 of its opacity", () => {
  const { map } = fakeMap();
  const open = outline(toSources(map, [corridorItem()], new Set(), NOW, 0, DEFAULT_UNITS));
  for (const faded of [
    corridorItem({ t0: nowS + 600 }),
    corridorItem({ daily: { periods: [[0, 1]], zone } }),
  ]) {
    const drawn = outline(toSources(map, [faded], new Set(), NOW, 0, DEFAULT_UNITS));
    expect(drawn.strokeOpacity).toBeCloseTo(open.strokeOpacity * 0.35);
    expect(drawn.fillOpacity).toBeCloseTo(open.fillOpacity * 0.35);
  }
  expect(open.fillOpacity).toBeGreaterThan(0);
});

test("a corridor is redrawn when only the time changed its state", () => {
  const { map, sources } = fakeMap();
  const draw = createPictureDrawer(map, "tak");
  const shapes = sources.get("tak-shapes");
  // The second draw is the first from the cache; from then on an unchanged item costs nothing.
  const settled = (item: TakItem) => {
    draw([item], new Set(), NOW, 0, DEFAULT_UNITS);
    draw([item], new Set(), NOW + 500, 0, DEFAULT_UNITS);
    shapes?.updateData.mockClear();
  };
  const open = corridorItem({ t1: nowS + 600 });
  settled(open);
  draw([open], new Set(), NOW + 1000, 0, DEFAULT_UNITS);
  expect(shapes?.updateData).not.toHaveBeenCalled();
  const startsSoon = corridorItem({ t0: nowS + 30 });
  settled(startsSoon);
  draw([startsSoon], new Set(), NOW + 60_000, 0, DEFAULT_UNITS);
  expect(shapes?.updateData).toHaveBeenCalledOnce();
});
