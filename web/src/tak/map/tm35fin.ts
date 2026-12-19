import {
  addProjection,
  addProtocol,
  importScriptInWorkers,
  type Map as MapLibreMap,
  type ProjectionSpecification,
  type TileMatrixSet,
} from "maplibre-gl";
import type { Position } from "../cot.ts";
import { gridConvergence } from "../north.ts";
import { utm } from "../utm.ts";
import workerScriptUrl from "./tm35fin-worker.ts?worker&url";

/**
 * ETRS-TM35FIN (EPSG:3067), the projection of MML's own maps: drawn in it,
 * they come out straight with grid north up, instead of warped into Web
 * Mercator with turned labels.
 */
export const TM35FIN = "EPSG:3067";
export const TM35FIN_DEFINITION = "+proj=utm +zone=35 +ellps=GRS80 +units=m +no_defs";

export type MapProjection = typeof TM35FIN | "mercator";

// Globe is a display projection over Web Mercator tiles.
export const tileProjection = (type: ProjectionSpecification["type"] | undefined): MapProjection =>
  type === TM35FIN ? TM35FIN : "mercator";

const JHS180_ORIGIN: [number, number] = [-548_576, 8_388_608];
const JHS180_EXTENT = 2_097_152;

/**
 * JHS 180's grid, numbered three levels finer than JHS 180 itself, so a zoom
 * shows Finland at about the scale the same zoom has in Web Mercator: label
 * zooms, links and saved views mean the same in both projections.
 */
export const JHS180_ZOOM_OFFSET = 3;

export const TM35FIN_TILES: TileMatrixSet = {
  origin: JHS180_ORIGIN,
  extentAtZoom0: JHS180_EXTENT * 2 ** JHS180_ZOOM_OFFSET,
};

/** Finland and a margin: MML's maps end here, and the projection drifts far outside zone 35. */
export const TM35FIN_BOUNDS: [[number, number], [number, number]] = [
  [14.3, 58.9],
  [34.7, 70.5],
];

const zone35 = utm(35, false);

export const tm35finForward = (lonLat: Position): Position => zone35.forward(lonLat);
export const tm35finInverse = (en: Position): Position => zone35.inverse(en);

/** The true bearing of TM35FIN's grid north at `at`: zone 35's, all over Finland. */
export const tm35finConvergence = (at: Position): number => gridConvergence(at, 35);

/** Whether `map` is drawn in TM35FIN, where directions are drawn from grid north. */
export const inTm35fin = (map: MapLibreMap): boolean => map.getProjection()?.type === TM35FIN;

/** MML's ETRS-TM35FIN WMTS, whose levels are JHS 180's own, shifted onto ours. */
const MML_PROTOCOL = "mml-tm35fin";

/** `mml-tm35fin://…/{z}/{y}/{x}.png?api-key=…` as the https URL MML serves it at. */
export const mmlTileUrl = (url: string): string => {
  const match = /^mml-tm35fin:\/\/(.*)\/(\d+)\/(\d+)\/(\d+)(\.\w+.*)$/.exec(url);
  if (!match) return url;
  const [, path, z, y, x, rest] = match;
  return `https://${path}/${Number(z) - JHS180_ZOOM_OFFSET}/${y}/${x}${rest}`;
};

export const mmlTm35finTemplate = (layer: string, format: string, apiKey: string) =>
  `${MML_PROTOCOL}://avoin-karttakuva.maanmittauslaitos.fi/avoin/wmts/1.0.0/${layer}/default/ETRS-TM35FIN/{z}/{y}/{x}.${format}?api-key=${apiKey}`;

let registered = false;
let ready: Promise<void> | undefined;

const registerProjection = () => {
  registered = true;
  addProjection({
    name: TM35FIN,
    projection: {
      forward: ([lon, lat]) => tm35finForward([lon as number, lat as number]),
      inverse: ([e, n]) => tm35finInverse([e as number, n as number]),
    },
    tileMatrixSet: TM35FIN_TILES,
    definition: TM35FIN_DEFINITION,
  });
  addProtocol(MML_PROTOCOL, async (params, abort) => {
    // The service worker caches map tiles by their image Accept header.
    const res = await fetch(mmlTileUrl(params.url), {
      signal: abort.signal,
      headers: { Accept: "image/*" },
    });
    if (!res.ok) throw new Error(`MML tile ${res.status}`);
    return { data: await res.arrayBuffer() };
  });
};

/** Makes TM35FIN available to maps, resolving once MapLibre's workers can place GeoJSON in it. */
export const registerTm35fin = (): Promise<void> => {
  if (ready) return ready;
  if (!registered) registerProjection();
  // MapLibre imports a worker script as a module only when its URL ends in .mjs.
  ready = importScriptInWorkers(`${new URL(workerScriptUrl, location.href)}#.mjs`).catch(
    (err: unknown) => {
      ready = undefined;
      throw err;
    },
  );
  return ready;
};
