import { GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { type Brightness, RASTER_PAINT } from "../display.ts";
import { type MapSource, projectionOf } from "./basemaps.ts";
import { registerTm35fin, TM35FIN, TM35FIN_BOUNDS } from "./tm35fin.ts";

const shownRasters = new WeakMap<MapLibreMap, Map<string, string>>();

/** Puts `source` on the raster layer `id` (or takes it off), keeping basemap below overlay below the rest. */
const showRaster = (map: MapLibreMap, id: "basemap" | "overlay", source: MapSource | undefined) => {
  const shown = shownRasters.get(map) ?? new Map<string, string>();
  shownRasters.set(map, shown);
  const key = source ? JSON.stringify(source.spec) : "";
  if (shown.get(id) === key) return;
  shown.set(id, key);
  if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(id)) map.removeSource(id);
  if (!source) return;
  map.addSource(id, source.spec);
  const layers = map.getStyle().layers.map((l) => l.id);
  const below = id === "basemap" ? layers[0] : layers[layers.indexOf("basemap") + 1];
  // A fade-in made panning and zooming feel slow on slow tile servers.
  map.addLayer({ id, type: "raster", source: id, paint: { "raster-fade-duration": 0 } }, below);
};

/** MapLibre's workers keep GeoJSON indexed in the projection it was sent in; sending it again re-indexes it. */
const reindexGeoJson = (map: MapLibreMap) => {
  for (const id of Object.keys(map.getStyle().sources)) {
    const source = map.getSource(id);
    // serialize() is synchronous: an update made right after the switch can't be overwritten.
    const data = source instanceof GeoJSONSource ? source.serialize().data : undefined;
    if (source instanceof GeoJSONSource && data) source.setData(data);
  }
};

/** Tiles are drawn as cut, so the map takes the background map's projection. */
const followProjection = (map: MapLibreMap, basemap: MapSource) => {
  const wanted = projectionOf(basemap);
  if ((map.getProjection()?.type ?? "mercator") === wanted) return;
  map.setProjection({ type: wanted });
  map.setMaxBounds(wanted === TM35FIN ? TM35FIN_BOUNDS : null);
  reindexGeoJson(map);
};

const latest = new WeakMap<MapLibreMap, object>();

/** An overlay cut in another projection than the background would land in the wrong place. */
export const overlayFits = (basemap: MapSource, overlay: MapSource) =>
  projectionOf(basemap) === projectionOf(overlay);

/**
 * Shows the background map, and the overlay if it's cut in the same projection.
 * TM35FIN waits for MapLibre's workers to take it; of overlapping calls, the last wins.
 */
export const showRasters = async (
  map: MapLibreMap,
  basemap: MapSource,
  overlay: { source: MapSource; opacity: number } | undefined,
  brightness: Brightness,
) => {
  const call = {};
  latest.set(map, call);
  if (projectionOf(basemap) === TM35FIN) await registerTm35fin();
  if (latest.get(map) !== call || !map.style) return;
  const shownOverlay = overlay && overlayFits(basemap, overlay.source) ? overlay : undefined;
  followProjection(map, basemap);
  showRaster(map, "basemap", basemap);
  showRaster(map, "overlay", shownOverlay?.source);
  for (const id of ["basemap", "overlay"]) {
    if (!map.getLayer(id)) continue;
    const paint = RASTER_PAINT[brightness];
    map.setPaintProperty(id, "raster-brightness-max", paint["raster-brightness-max"]);
    map.setPaintProperty(id, "raster-saturation", paint["raster-saturation"]);
  }
  if (shownOverlay) map.setPaintProperty("overlay", "raster-opacity", shownOverlay.opacity);
};
