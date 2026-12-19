import { expect, test } from "vitest";
import type { Position } from "../cot.ts";
import {
  areaTiles,
  deepestWithin,
  dragCorner,
  estimatedBytes,
  formatBytes,
  formatCount,
  type ScreenPoint,
  tilesIn,
  tileUrl,
} from "./offline-area.ts";
import { TM35FIN, TM35FIN_TILES, tm35finForward } from "./tm35fin.ts";

const HELSINKI: Position[] = [
  [24.9, 60.19],
  [24.98, 60.19],
  [24.98, 60.15],
  [24.9, 60.15],
];
const OSM = { tiles: ["https://t/{z}/{x}/{y}.png"] };
const MML = { tiles: ["https://w?BBOX={bbox}"], projection: TM35FIN } as const;

test("the Web Mercator tiles covering a rectangle at a zoom", () => {
  // 24.9°E–24.98°E straddles the x = 582/583 tile edge at zoom 10.
  expect(tilesIn(HELSINKI, 10, OSM)).toEqual([
    { z: 10, x: 582, y: 296 },
    { z: 10, x: 583, y: 296 },
  ]);
  expect(tilesIn(HELSINKI, 14, OSM)).toHaveLength(4 * 5);
});

test("a lasso takes only the tiles it touches, not its whole bounding box", () => {
  const triangle: Position[] = [HELSINKI[0], HELSINKI[1], HELSINKI[3]] as Position[];
  const box = tilesIn(HELSINKI, 16, OSM).length;
  const lasso = tilesIn(triangle, 16, OSM).length;
  expect(lasso).toBeLessThan(box * 0.7);
  expect(lasso).toBeGreaterThan(box * 0.4);
});

test("TM35FIN tiles are counted on its own grid", () => {
  const tiles = tilesIn(HELSINKI, 15, MML);
  const size = TM35FIN_TILES.extentAtZoom0 / 2 ** 15;
  const [e, n] = tm35finForward([24.94, 60.17]);
  const x = Math.floor((e - TM35FIN_TILES.origin[0]) / size);
  const y = Math.floor((TM35FIN_TILES.origin[1] - n) / size);
  expect(tiles).toContainEqual({ z: 15, x, y });
  // ~4.4 × 4.4 km at 512 m tiles: about 9 × 9
  expect(tiles.length).toBeGreaterThan(64);
  expect(tiles.length).toBeLessThan(121);
});

test("an area's levels add up, and the deepest within a budget stops before it", () => {
  const counts = [12, 13, 14].map((z) => tilesIn(HELSINKI, z, OSM).length);
  expect(areaTiles(HELSINKI, 12, 14, OSM)).toHaveLength(counts.reduce((a, b) => a + b));
  const budget = (counts[0] ?? 0) + (counts[1] ?? 0);
  expect(deepestWithin(HELSINKI, 12, 19, OSM, budget)).toBe(13);
  expect(deepestWithin(HELSINKI, 12, 13, OSM, 1_000_000)).toBe(13);
});

test("tile URLs match MapLibre's: template pick, TMS, quadkey and both bboxes", () => {
  const tile = { z: 2, x: 1, y: 1 };
  expect(tileUrl(OSM, tile)).toBe("https://t/2/1/1.png");
  expect(tileUrl({ ...OSM, scheme: "tms" }, tile)).toBe("https://t/2/1/2.png");
  expect(tileUrl({ tiles: ["https://a/{quadkey}", "https://b/{quadkey}"] }, tile)).toBe(
    "https://a/03",
  );
  expect(tileUrl({ tiles: ["https://w?BBOX={bbox-epsg-3857}"] }, { z: 0, x: 0, y: 0 })).toBe(
    "https://w?BBOX=-20037508.342789244,-20037508.342789244,20037508.342789244,20037508.342789244",
  );
  expect(tileUrl(MML, { z: 3, x: 0, y: 0 })).toBe("https://w?BBOX=-548576,6291456,1548576,8388608");
});

test("MML's WMTS tiles are fetched at JHS 180's own level", () => {
  const template = {
    tiles: ["mml-tm35fin://host/wmts/{z}/{y}/{x}.png?api-key=k"],
    projection: TM35FIN,
  } as const;
  expect(tileUrl(template, { z: 11, x: 50, y: 40 })).toBe(
    "https://host/wmts/8/40/50.png?api-key=k",
  );
});

test("dragging a corner keeps the rectangle square to the screen", () => {
  const box: ScreenPoint[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  expect(dragCorner(box, 2, [20, 30])).toEqual([
    [0, 0],
    [20, 0],
    [20, 30],
    [0, 30],
  ]);
  expect(dragCorner(box, 1, [15, -5])).toEqual([
    [0, -5],
    [15, -5],
    [15, 10],
    [0, 10],
  ]);
});

test("counts and sizes read as the panel writes them", () => {
  expect(formatCount(12480)).toBe("12 480");
  expect(formatCount(999)).toBe("999");
  expect(formatBytes(310_000_000)).toBe("310 MB");
  expect(formatBytes(1_200_000_000)).toBe("1.2 GB");
  expect(formatBytes(400)).toBe("1 kB");
});

test("the size guess grows with the image a tile is fetched as", () => {
  expect(estimatedBytes(10, OSM)).toBe(250_000);
  expect(estimatedBytes(10, { tiles: ["https://w?WIDTH=1024&HEIGHT=1024"], tileSize: 512 })).toBe(
    4_000_000,
  );
  expect(estimatedBytes(10, { ...OSM, tileSize: 512 })).toBe(1_000_000);
});
