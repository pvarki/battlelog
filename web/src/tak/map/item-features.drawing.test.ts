// What each kind of item draws, pinned: icons and labels are stubbed, the geometry and properties are real.
import { expect, test, vi } from "vitest";
import type { TakItem } from "../core/cot.ts";

vi.mock("./symbols.ts", async (original) => {
  const image = (id: string) => ({ id, offset: [0, 1], height: 10 });
  return {
    ...(await original<typeof import("./symbols.ts")>()),
    iconFor: (item: TakItem, stale: boolean) => image(`icon:${item.type}:${stale}`),
    referenceDot: (color: string) => image(`dot:${color}`),
    arrowhead: (color: string) => image(`arrow:${color}`),
    labelImage: (text: string, style = "marker") => image(`label:${style}:${text}`),
  };
});
vi.mock("./tactical.ts", async (original) => ({
  ...(await original<typeof import("./tactical.ts")>()),
  tacticalReady: (item: TakItem) => item.uid !== "pending",
  tacticalFeatures: (_map: unknown, item: TakItem) =>
    item.uid === "graphic" ? [{ type: "Feature", properties: { tactical: item.uid } }] : undefined,
}));
vi.mock("./iconsets.ts", () => ({ iconsetsVersion: () => 0 }));

const { toSources } = await import("./item-features.ts");

const NOW = 1_000_000;
const base = (uid: string, type: string, geometry: TakItem["geometry"]): TakItem => ({
  uid,
  type,
  time: NOW - 1000,
  stale: NOW + 60_000,
  geometry,
  callsign: uid,
  event: {} as TakItem["event"],
});
const sq: [number, number][] = [
  [22, 60],
  [22.01, 60],
  [22.01, 60.01],
  [22, 60.01],
  [22, 60],
];
const items: TakItem[] = [
  {
    ...base("marker", "a-h-G", { type: "Point", coordinates: [22, 60] }),
    footprint: sq.slice(0, 4),
    sensor: {
      azimuth: 45,
      fov: 30,
      range: 1000,
      fill: { color: "#f00", opacity: 0.2 },
      stroke: { color: "#0f0", opacity: 1 },
    },
  },
  { ...base("staleMarker", "a-f-G", { type: "Point", coordinates: [22.1, 60] }), stale: NOW - 1 },
  {
    ...base("spi", "b-m-p-s-p-i", { type: "Point", coordinates: [22.2, 60] }),
    sensorUid: "marker",
  },
  { ...base("hidden", "a-n-G", { type: "Point", coordinates: [22.3, 60] }), hideLabel: true },
  {
    ...base("rings", "u-r-b-c-c", { type: "Point", coordinates: [22, 60.2] }),
    rangeRings: [500, 1000],
  },
  {
    ...base("bullseye", "u-r-b-bullseye", { type: "Point", coordinates: [22, 60.3] }),
    bullseye: { radius: 2000, mils: false, northRef: "T", edgeToCenter: false },
  },
  {
    ...base("ellipse", "u-d-c-c", { type: "Point", coordinates: [22, 60.4] }),
    ellipse: { major: 300, minor: 200, angle: 30 },
    labelsOn: true,
  },
  {
    ...base("rect", "u-d-r", { type: "Polygon", coordinates: [sq] }),
    labelsOn: true,
    tacticalOverlay: true,
    draft: true,
  },
  {
    ...base("fence", "u-d-f", { type: "Polygon", coordinates: [sq] }),
    geofence: { trigger: "Entry", monitor: "TAKUsers", tracking: true } as TakItem["geofence"],
    fill: { color: "#00f", opacity: 0.3 },
  },
  {
    ...base("route", "b-m-r", {
      type: "LineString",
      coordinates: [
        [22, 60.5],
        [22.1, 60.5],
        [22.2, 60.6],
      ],
    }),
    labelsOn: true,
    waypoints: [{ name: "WP1", position: [22.1, 60.5] }],
  },
  {
    ...base("rb", "u-rb-a", {
      type: "LineString",
      coordinates: [
        [22, 60.7],
        [22.1, 60.7],
      ],
    }),
    rangeBearing: { range: 5000, bearing: 200, northRef: "M" },
  },
  {
    ...base("short", "u-d-f", { type: "LineString", coordinates: [[22, 60.8]] }),
  },
  { ...base("graphic", "u-d-f", { type: "LineString", coordinates: sq }) },
  { ...base("pending", "u-d-f", { type: "LineString", coordinates: sq }) },
];

test("every kind of item draws as it did", () => {
  const map = {} as Parameters<typeof toSources>[0];
  expect(JSON.stringify(toSources(map, items, new Set(), NOW, 15))).toMatchSnapshot();
});
