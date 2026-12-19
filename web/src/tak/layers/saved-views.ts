import type { Map as MapLibreMap } from "maplibre-gl";
import { z } from "zod";
import { type CoordFormat, formatCoord } from "../coords.ts";
import { type MapSource, projectionOf } from "../map/basemaps.ts";

/** ATAK's Favs: a place, zoom, bearing and tilt, and the map it was seen on. */
export type SavedView = {
  id: string;
  name: string;
  centre: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
  basemap: string;
};

const savedViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  centre: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  zoom: z.number(),
  bearing: z.number(),
  pitch: z.number(),
  basemap: z.string(),
});

/** Stored views may come from an imported settings file: one that's malformed is skipped. */
export const validViews = (list: readonly unknown[]): SavedView[] =>
  list.filter((v): v is SavedView => savedViewSchema.safeParse(v).success);

export const viewOf = (map: MapLibreMap, name: string, basemap: string): SavedView => ({
  id: crypto.randomUUID(),
  name,
  centre: map.getCenter().toArray(),
  zoom: map.getZoom(),
  bearing: map.getBearing(),
  pitch: map.getPitch(),
  basemap,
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
) => {
  const source = sources.find((s) => s.id === view.basemap);
  if (source) setBasemap(source.id);
  const fly = () =>
    map.flyTo({ center: view.centre, zoom: view.zoom, bearing: view.bearing, pitch: view.pitch });
  const projected = () =>
    !source || (map.getProjection()?.type ?? "mercator") === projectionOf(source);
  const flyWhenProjected = (frames: number) =>
    projected() || frames <= 0 ? fly() : requestAnimationFrame(() => flyWhenProjected(frames - 1));
  flyWhenProjected(PROJECTION_WAIT_FRAMES);
};
