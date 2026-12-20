import { GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { type Brightness, RASTER_PAINT } from "../display.ts";
import { type MapSource, projectionOf } from "./basemaps.ts";
import { registerTm35fin, tileProjection, TM35FIN, TM35FIN_BOUNDS } from "./tm35fin.ts";

const shownRasters = new WeakMap<MapLibreMap, Map<string, string>>();

/** Puts `source` on the raster layer `id` (or takes it off), right above the raster layer `above`. */
const showRaster = (
  map: MapLibreMap,
  id: string,
  source: MapSource | undefined,
  above: string | undefined,
) => {
  const shown = shownRasters.get(map) ?? new Map<string, string>();
  shownRasters.set(map, shown);
  const key = source ? JSON.stringify(source.spec) : "";
  if ((shown.get(id) ?? "") === key) return;
  if (key) shown.set(id, key);
  else shown.delete(id);
  if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(id)) map.removeSource(id);
  if (!source) return;
  map.addSource(id, source.spec);
  const layers = map.getStyle().layers.map((l) => l.id);
  const before = above === undefined ? layers[0] : layers[layers.indexOf(above) + 1];
  // A fade-in made panning and zooming feel slow on slow tile servers.
  map.addLayer({ id, type: "raster", source: id, paint: { "raster-fade-duration": 0 } }, before);
};

/** MapLibre's workers keep GeoJSON indexed in the projection it was sent in; sending it again re-indexes it. */
const reindexGeoJson = (map: MapLibreMap) => {
  for (const id of Object.keys(map.getStyle().sources)) {
    const source = map.getSource(id);
    // serialize() is synchronous: an update made right after the switch can't be overwritten.
    const data = source instanceof GeoJSONSource ? source.serialize().data : undefined;
    if (source instanceof GeoJSONSource && data) void source.setData(data);
  }
};

/** Tiles are drawn as cut, so the map takes the background map's projection. */
const followProjection = (map: MapLibreMap, basemap: MapSource) => {
  const wanted = projectionOf(basemap);
  if (tileProjection(map.getProjection()?.type) === wanted) return;
  map.setProjection({ type: wanted });
  map.setMaxBounds(wanted === TM35FIN ? TM35FIN_BOUNDS : null);
  reindexGeoJson(map);
};

const latest = new WeakMap<MapLibreMap, object>();

/** An overlay cut in another projection than the background would land in the wrong place. */
export const overlayFits = (basemap: MapSource, overlay: MapSource) =>
  projectionOf(basemap) === projectionOf(overlay);

/**
 * Shows the background map, and over it the overlays cut in the same projection, bottom first.
 * TM35FIN waits for MapLibre's workers to take it; of overlapping calls, the last wins.
 */
export const showRasters = async (
  map: MapLibreMap,
  basemap: MapSource,
  overlays: readonly { source: MapSource; opacity: number }[],
  brightness: Brightness,
) => {
  const call = {};
  latest.set(map, call);
  if (projectionOf(basemap) === TM35FIN) await registerTm35fin();
  if (latest.get(map) !== call || !map.style) return;
  const shownOverlays = overlays.filter((o) => overlayFits(basemap, o.source));
  followProjection(map, basemap);
  showRaster(map, "basemap", basemap, undefined);
  const ids = shownOverlays.map((_, i) => `overlay:${i}`);
  shownOverlays.forEach((o, i) =>
    showRaster(map, `overlay:${i}`, o.source, i ? `overlay:${i - 1}` : "basemap"),
  );
  for (const id of shownRasters.get(map)?.keys() ?? [])
    if (id !== "basemap" && !ids.includes(id)) showRaster(map, id, undefined, undefined);
  for (const id of ["basemap", ...ids]) {
    if (!map.getLayer(id)) continue;
    const paint = RASTER_PAINT[brightness];
    map.setPaintProperty(id, "raster-brightness-max", paint["raster-brightness-max"]);
    map.setPaintProperty(id, "raster-saturation", paint["raster-saturation"]);
  }
  shownOverlays.forEach((o, i) =>
    map.setPaintProperty(`overlay:${i}`, "raster-opacity", o.opacity),
  );
};
