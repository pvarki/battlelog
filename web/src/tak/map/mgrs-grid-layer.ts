import type { ExpressionSpecification, FilterSpecification, Map as MapLibreMap } from "maplibre-gl";
import { useEffect } from "react";
import type { Bounds } from "../geo.ts";
import { mgrsGrid } from "./mgrs-grid.ts";
import { EMPTY_COLLECTION, geoJsonSource } from "./sources.ts";
import { labelImage } from "./symbols.ts";

const SOURCE = "mgrs-grid";

export const addMgrsGridLayers = (map: MapLibreMap) => {
  map.addSource(SOURCE, { type: "geojson", data: EMPTY_COLLECTION });
  const lines = {
    type: "line" as const,
    source: SOURCE,
    filter: ["has", "level"] as FilterSpecification,
  };
  const width: ExpressionSpecification = ["match", ["get", "level"], "gzd", 2, "100km", 1.5, 1];
  map.addLayer({
    ...lines,
    id: "mgrs-grid-casings",
    paint: { "line-color": "#000000", "line-opacity": 0.5, "line-width": ["+", width, 1.5] },
  });
  map.addLayer({
    ...lines,
    id: "mgrs-grid-lines",
    paint: { "line-color": "#ffffff", "line-width": width },
  });
  map.addLayer({
    id: "mgrs-grid-labels",
    type: "symbol",
    source: SOURCE,
    filter: ["has", "text"],
    layout: { "icon-image": ["get", "icon"], "icon-anchor": ["get", "anchor"] },
  });
};

/**
 * The lon/lat box inside the screen's corners. Only in Web Mercator is the screen
 * itself one: in TM35FIN, or turned, the bounding box reaches past the screen.
 */
const onScreen = (map: MapLibreMap): Bounds | undefined => {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const corners = [
    map.unproject([0, 0]),
    map.unproject([w, 0]),
    map.unproject([w, h]),
    map.unproject([0, h]),
  ];
  const lngs = corners.map((c) => c.lng).sort((a, b) => a - b);
  const lats = corners.map((c) => c.lat).sort((a, b) => a - b);
  const box = {
    west: lngs[1] as number,
    east: lngs[2] as number,
    south: lats[1] as number,
    north: lats[2] as number,
  };
  // Turned near 45° the box shrinks to nothing; the labels then go on the bounding box, as before.
  const roomy =
    (box.east - box.west) * 4 > (lngs[3] as number) - (lngs[0] as number) &&
    (box.north - box.south) * 4 > (lats[3] as number) - (lats[0] as number);
  return roomy ? box : undefined;
};

/** Redraws the grid for the viewport after every move; returns how to stop. */
const followMgrsGrid = (map: MapLibreMap) => {
  const source = geoJsonSource(map, SOURCE);
  const draw = () => {
    const bounds = map.getBounds();
    const grid = mgrsGrid(
      {
        west: Math.max(bounds.getWest(), -180),
        south: bounds.getSouth(),
        east: Math.min(bounds.getEast(), 180),
        north: bounds.getNorth(),
      },
      map.getZoom(),
      onScreen(map),
    );
    for (const { properties } of grid.features) {
      if (properties?.text) properties.icon = labelImage(properties.text).id;
    }
    void source.setData(grid);
  };
  draw();
  map.on("moveend", draw);
  map.on("projectiontransition", draw);
  return () => {
    map.off("moveend", draw);
    map.off("projectiontransition", draw);
  };
};

export const useMgrsGrid = (map: MapLibreMap | undefined, shown: boolean) => {
  useEffect(() => {
    if (!map) return;
    if (shown) return followMgrsGrid(map);
    void geoJsonSource(map, SOURCE).setData(EMPTY_COLLECTION);
  }, [map, shown]);
};
