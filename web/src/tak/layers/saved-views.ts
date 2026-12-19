import type { Map as MapLibreMap } from "maplibre-gl";
import { z } from "zod";
import { type CoordFormat, formatCoord } from "../coords.ts";
import { type MapSource, projectionOf } from "../map/basemaps.ts";
import { MAX_TILT, setCameraMode } from "../map/camera.ts";
import { terrainSchema, type TerrainSettings } from "../map/terrain.ts";
import { tileProjection } from "../map/tm35fin.ts";

/** ATAK's Favs: a place, zoom, bearing and tilt, and the map it was seen on. */
export type SavedView = {
  id: string;
  name: string;
  centre: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
  threeD?: boolean;
  basemap: string;
  terrain?: TerrainSettings;
};

const savedViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  centre: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  zoom: z.number(),
  bearing: z.number(),
  pitch: z.number(),
  threeD: z.boolean().optional(),
  basemap: z.string(),
  terrain: terrainSchema.optional(),
});

/** Stored views may come from an imported settings file: one that's malformed is skipped. */
export const validViews = (list: readonly unknown[]): SavedView[] =>
  list.filter((v): v is SavedView => savedViewSchema.safeParse(v).success);

export const viewOf = (
  map: MapLibreMap,
  name: string,
  basemap: string,
  terrain: TerrainSettings,
): SavedView => ({
  id: crypto.randomUUID(),
  name,
  centre: map.getCenter().toArray(),
  zoom: map.getZoom(),
  bearing: map.getBearing(),
  pitch: map.getPitch(),
  threeD: map.getMaxPitch() > 0,
  basemap,
  terrain,
});

/** The row's second line, as ATAK's Favs list: map, zoom and the place in the viewer's format. */
export const describeView = (view: SavedView, sources: readonly MapSource[], format: CoordFormat) =>
  [
    sources.find((s) => s.id === view.basemap)?.label ?? "Map no longer here",
    `zoom ${Math.round(view.zoom)}`,
    formatCoord(view.centre, format),
  ].join(" · ");

/** The next free "View N", so saving twice in a row doesn't need typing. */
export const nextViewName = (views: readonly SavedView[]) => {
  const taken = new Set(views.map((v) => v.name));
  let n = views.length + 1;
  while (taken.has(`View ${n}`)) n++;
  return `View ${n}`;
};

const PROJECTION_WAIT_FRAMES = 120;

/**
 * Goes to a saved view; its map comes back too if this browser still has it.
 * A map in the other projection switches the map's projection (and TM35FIN's
 * bounds) only once it's drawn, so the flight waits for that.
 */
export const goToView = (
  map: MapLibreMap,
  view: SavedView,
  sources: readonly MapSource[],
  setBasemap: (id: string) => void,
  setTerrain: (value: TerrainSettings) => void,
) => {
  const source = sources.find((s) => s.id === view.basemap);
  if (source) setBasemap(source.id);
  if (view.terrain) setTerrain(view.terrain);
  const fly = () => {
    const threeD = view.threeD ?? view.pitch > 0;
    setCameraMode(map, threeD);
    map.flyTo({
      center: view.centre,
      zoom: view.zoom,
      bearing: view.bearing,
      pitch: threeD ? Math.min(view.pitch, MAX_TILT) : 0,
    });
  };
  const projected = () =>
    !source || tileProjection(map.getProjection()?.type) === projectionOf(source);
  const flyWhenProjected = (frames: number) =>
    projected() || frames <= 0 ? fly() : requestAnimationFrame(() => flyWhenProjected(frames - 1));
  flyWhenProjected(PROJECTION_WAIT_FRAMES);
};
