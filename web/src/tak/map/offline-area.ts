import type { TileMatrixSet } from "maplibre-gl";
import type { Position } from "../cot.ts";
import { type MapSource, projectionOf } from "./basemaps.ts";
import { mmlTileUrl, TM35FIN, TM35FIN_TILES, tm35finForward } from "./tm35fin.ts";

/**
 * Downloading a map area ahead of time (ATAK's Select Area → Download): every
 * tile of a rectangle or lasso for a range of zoom levels is fetched once and
 * kept in its own cache, which the service worker reads when the network and
 * its own tile cache come up empty.
 */

export type Tile = { z: number; x: number; y: number };

/** An outline on the ground, as lon/lat; it closes itself. */
export type AreaRing = Position[];

/** The source fields a download needs, kept with a saved area so its tiles can be found after the map is gone. */
export type TileTemplate = {
  tiles: readonly string[];
  scheme?: "xyz" | "tms";
  tileSize?: number;
  projection?: typeof TM35FIN;
};

/** One download stays a few minutes' job, not an afternoon's. */
export const MAX_AREA_TILES = 50_000;
/** Downloaded tiles' own cache, which the service worker (vite.config.ts) falls back to. */
export const openAreaCache = () => caches.open("offline-areas");
const PARALLEL = 6;
const HALF_WORLD_M = 20_037_508.342789244;
const MERCATOR_TILES: TileMatrixSet = {
  origin: [-HALF_WORLD_M, HALF_WORLD_M],
  extentAtZoom0: 2 * HALF_WORLD_M,
};
const EARTH_RADIUS_M = HALF_WORLD_M / Math.PI;
const MAX_MERCATOR_LAT = 85.0511;
// ponytail: one guess for every map (a 256 px topographic PNG); measure per map if "about" misleads.
const BYTES_PER_256PX_TILE = 25_000;

const mercatorForward = ([lon, lat]: Position): Position => {
  const rad = (Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat)) * Math.PI) / 180;
  return [
    (lon * Math.PI * EARTH_RADIUS_M) / 180,
    EARTH_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + rad / 2)),
  ];
};

/** The tile grid a map's tiles are cut on, and how lon/lat lands on it. */
export const gridOf = (template: TileTemplate) =>
  template.projection === TM35FIN
    ? { matrix: TM35FIN_TILES, forward: tm35finForward }
    : { matrix: MERCATOR_TILES, forward: mercatorForward };

const segmentsCross = (a: Position, b: Position, c: Position, d: Position) => {
  const side = (p: Position, q: Position, r: Position) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
};

const inside = ([x, y]: Position, ring: Position[]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as Position;
    const [xj, yj] = ring[j] as Position;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** Whether the square [minX, minY]–[maxX, maxY] and the polygon share any ground. */
const squareMeetsRing = (
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  ring: Position[],
) => {
  const corners: Position[] = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
  if (corners.some((c) => inside(c, ring))) return true;
  if (ring.some(([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY)) return true;
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length] as Position;
    return corners.some((c, k) => segmentsCross(a, b, c, corners[(k + 1) % 4] as Position));
  });
};

/** The tiles at zoom `z` that `area` touches, on the grid of `template`'s projection. */
export const tilesIn = (area: AreaRing, z: number, template: TileTemplate): Tile[] => {
  const { matrix, forward } = gridOf(template);
  const ring = area.map(forward);
  const size = matrix.extentAtZoom0 / 2 ** z;
  const [originX, originY] = matrix.origin;
  const last = 2 ** z - 1;
  const column = (x: number) => Math.max(0, Math.min(last, Math.floor((x - originX) / size)));
  const row = (y: number) => Math.max(0, Math.min(last, Math.floor((originY - y) / size)));
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  const tiles: Tile[] = [];
  for (let x = column(Math.min(...xs)); x <= column(Math.max(...xs)); x++) {
    for (let y = row(Math.max(...ys)); y <= row(Math.min(...ys)); y++) {
      const minX = originX + x * size;
      const maxY = originY - y * size;
      if (squareMeetsRing(minX, maxY - size, minX + size, maxY, ring)) tiles.push({ z, x, y });
      if (tiles.length > MAX_AREA_TILES) return tiles;
    }
  }
  return tiles;
};

/** Every tile of `area` from `fromZoom` to `toZoom`, stopping once past `MAX_AREA_TILES`. */
export const areaTiles = (
  area: AreaRing,
  fromZoom: number,
  toZoom: number,
  template: TileTemplate,
): Tile[] => {
  const tiles: Tile[] = [];
  for (let z = fromZoom; z <= toZoom && tiles.length <= MAX_AREA_TILES; z++)
    tiles.push(...tilesIn(area, z, template));
  return tiles;
};

/** The deepest level up to `maxZoom` whose download from `fromZoom` stays within `limit` tiles. */
export const deepestWithin = (
  area: AreaRing,
  fromZoom: number,
  maxZoom: number,
  template: TileTemplate,
  limit: number,
) => {
  let count = 0;
  for (let z = fromZoom; z <= maxZoom; z++) {
    count += tilesIn(area, z, template).length;
    if (count > limit) return Math.max(fromZoom, z - 1);
  }
  return maxZoom;
};

/** A WMS asks for its image size outright (Kapsi's are twice the tile's); otherwise the tile size. */
const imagePixels = (template: TileTemplate) =>
  Number(/[?&]WIDTH=(\d+)/i.exec(template.tiles[0] ?? "")?.[1]) || (template.tileSize ?? 256);

export const estimatedBytes = (tiles: number, template: TileTemplate) =>
  tiles * BYTES_PER_256PX_TILE * (imagePixels(template) / 256) ** 2;

/** Seconds to fetch `bytes` at `megabitsPerSecond`, the browser's guess at the link. */
export const downloadSeconds = (bytes: number, megabitsPerSecond: number) =>
  (bytes * 8) / (megabitsPerSecond * 1_000_000);

const quadkey = ({ z, x, y }: Tile) => {
  let key = "";
  for (let i = z; i > 0; i--) {
    const mask = 1 << (i - 1);
    key += String((x & mask ? 1 : 0) + (y & mask ? 2 : 0));
  }
  return key;
};

const bboxOf = ({ z, x, y }: Tile, matrix: TileMatrixSet) => {
  const size = matrix.extentAtZoom0 / 2 ** z;
  const minX = matrix.origin[0] + x * size;
  const maxY = matrix.origin[1] - y * size;
  return [minX, maxY - size, minX + size, maxY].join(",");
};

/**
 * The https URL of `tile` as MapLibre fetches it (`CanonicalTileID.url`): the
 * same template pick and tokens, so the service worker finds it under that key.
 */
export const tileUrl = (template: TileTemplate, tile: Tile, pixelRatio = 1) => {
  const urls = template.tiles;
  const y = template.scheme === "tms" ? 2 ** tile.z - 1 - tile.y : tile.y;
  const url = (urls[(tile.x + tile.y) % urls.length] as string)
    .replace(/{prefix}/g, (tile.x % 16).toString(16) + (tile.y % 16).toString(16))
    .replace(/{z}/g, String(tile.z))
    .replace(/{x}/g, String(tile.x))
    .replace(/{y}/g, String(y))
    .replace(/{ratio}/g, pixelRatio > 1 ? "@2x" : "")
    .replace(/{quadkey}/g, quadkey(tile))
    .replace(/{bbox-epsg-3857}/g, () => bboxOf(tile, MERCATOR_TILES))
    .replace(/{bbox}/g, () => bboxOf(tile, gridOf(template).matrix));
  return mmlTileUrl(url);
};

/** Only other sites' tiles: TAK's carry the user's credentials and are never cached (vite.config.ts). */
const isOtherSiteTile = (template: string) => {
  try {
    const url = new URL(mmlTileUrl(template.replace(/\{[^}]+\}/g, "0")), location.href);
    return url.origin !== location.origin && !url.pathname.startsWith("/Marti/");
  } catch {
    return false;
  }
};

export const templateOf = (source: MapSource): TileTemplate => ({
  tiles: source.spec.tiles ?? [],
  scheme: source.spec.scheme,
  tileSize: source.spec.tileSize,
  projection: projectionOf(source) === TM35FIN ? TM35FIN : undefined,
});

/** Online tile maps can be saved, in Web Mercator or TM35FIN. */
export const canSaveArea = (source: MapSource) =>
  !!source.spec.tiles?.length && source.spec.tiles.every(isOtherSiteTile);

/**
 * Fetches every tile once into the area cache; resolves with how many failed and
 * the bytes kept. Asks for any type, not `image/*`, so the service worker's own
 * tile route stays out of it and the tile isn't stored twice.
 */
export const saveTiles = async (
  urls: string[],
  onProgress: (done: number, bytes: number) => void,
  signal: AbortSignal,
): Promise<{ failed: number; bytes: number }> => {
  const cache = await openAreaCache();
  let next = 0;
  let done = 0;
  let failed = 0;
  let bytes = 0;
  const worker = async () => {
    while (next < urls.length && !signal.aborted) {
      const url = urls[next++] as string;
      try {
        const res = await fetch(url, { signal, headers: { accept: "*/*" } });
        if (!res.ok) throw new Error(String(res.status));
        const body = await res.blob();
        await cache.put(url, new Response(body, { headers: { "content-type": body.type } }));
        bytes += body.size;
      } catch {
        if (!signal.aborted) failed++;
      }
      onProgress(++done, bytes);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return { failed, bytes };
};

/** "12 480": digits in threes, as the rest of the map page writes numbers. */
export const formatCount = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, " ");

export const formatBytes = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} kB`
    : bytes < 1_000_000_000
      ? `${Math.round(bytes / 1_000_000)} MB`
      : `${(bytes / 1_000_000_000).toFixed(1)} GB`;

/** A screen point: map.project's x and y. */
export type ScreenPoint = [x: number, y: number];

/**
 * The rectangle with corner `i` dragged to `to`, squared to the screen: the
 * opposite corner stays, its neighbours take one coordinate from each.
 */
export const dragCorner = (corners: ScreenPoint[], i: number, to: ScreenPoint): ScreenPoint[] => {
  const [ox, oy] = corners[(i + 2) % 4] as ScreenPoint;
  const [px, py] = to;
  const next: ScreenPoint = i % 2 ? [px, oy] : [ox, py];
  const previous: ScreenPoint = i % 2 ? [ox, py] : [px, oy];
  const out = [...corners];
  out[i] = to;
  out[(i + 1) % 4] = next;
  out[(i + 3) % 4] = previous;
  return out;
};
