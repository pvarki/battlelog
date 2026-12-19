import {
  addProtocol,
  type Map as MapLibreMap,
  type RasterDEMSourceSpecification,
  removeProtocol,
} from "maplibre-gl";
import { useEffect, useEffectEvent } from "react";
import { use3D } from "./camera.ts";
import { contours, loadPixels } from "./elevation.ts";
import { templateOf, tileUrl } from "./offline-area.ts";
import { type Dem, demMap, type TerrainSettings } from "./terrain.ts";
import { tileProjection } from "./tm35fin.ts";

const ground = "tak-ground",
  relief = "tak-relief",
  lines = "tak-contours";
export const drawTerrain = (map: MapLibreMap, dem: Dem, settings: TerrainSettings) => {
  if (dem.encoding === "unknown") return;
  const source = demMap(dem);
  const { minzoom, maxzoom, tileSize } = source.spec;
  const protocol = "dem-" + crypto.randomUUID();
  const template = templateOf(source);
  const path = "/{z}/{x}/{y}";
  const tileFor = (url: string) => {
    const [, , , z, x, y] = url.split("/");
    return tileUrl(template, { z: Number(z), x: Number(x), y: Number(y) });
  };
  const spec: RasterDEMSourceSpecification = {
    type: "raster-dem",
    tiles: [protocol + "://height" + path],
    minzoom,
    maxzoom,
    tileSize,
    encoding: dem.encoding,
  };
  const before = map
    .getStyle()
    .layers.find((l) => l.id !== "basemap" && !l.id.startsWith("overlay:"))?.id;
  const { shade, slope, interval, exaggeration } = settings;

  const clear = () => {
    if (!map.style) return;
    if (map.getTerrain()?.source === ground) map.setTerrain(null);
    for (const id of [lines, relief, ground]) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
  };
  const cleanup = () => {
    removeProtocol(protocol);
    clear();
  };
  try {
    addProtocol(protocol, async ({ url }, abort) => {
      const address = tileFor(url);
      if (url.startsWith(protocol + "://height/")) {
        const res = await fetch(address, {
          headers: { Accept: "image/*" },
          credentials: "omit",
          signal: abort.signal,
        });
        if (!res.ok) throw new Error("Missing terrain tile");
        return { data: await res.arrayBuffer() };
      }
      const image = await loadPixels(address, abort.signal);
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.putImageData(
        new ImageData(contours(image, dem.encoding, interval), image.width, image.height),
        0,
        0,
      );
      return { data: await (await canvas.convertToBlob()).arrayBuffer() };
    });
    if (map.getMaxPitch() > 0) {
      map.addSource(ground, spec);
      map.setTerrain({ source: ground, exaggeration });
    }
    if (shade || slope) {
      map.addSource(relief, { ...spec });
      map.addLayer(
        {
          id: relief,
          type: "hillshade",
          source: relief,
          paint: slope
            ? {
                // Equal highlight and shadow make intensity depend on steepness alone.
                "hillshade-method": "igor",
                "hillshade-highlight-color": "#ff7626",
                "hillshade-shadow-color": "#ff7626",
                "hillshade-exaggeration": 1,
              }
            : { "hillshade-exaggeration": shade },
        },
        before,
      );
    }
    if (interval) {
      map.addSource(lines, {
        type: "raster",
        tiles: [protocol + "://lines" + path],
        tileSize,
        minzoom,
        maxzoom,
      });
      map.addLayer(
        { id: lines, type: "raster", source: lines, paint: { "raster-fade-duration": 0 } },
        before,
      );
    }
    return cleanup;
  } catch (error) {
    cleanup();
    throw error;
  }
};

export const useTerrain = (
  map: MapLibreMap | undefined,
  dem: Dem | undefined,
  settings: TerrainSettings,
  onUnavailable: () => void,
) => {
  const threeD = use3D(map);
  const unavailable = useEffectEvent(onUnavailable);
  useEffect(() => {
    if (!map || !dem) return;
    let dispose: (() => void) | undefined;
    const fail = () => {
      dispose?.();
      dispose = undefined;
      unavailable();
    };
    const check = () => {
      if (!threeD || !dispose || map.getZoom() < dem.minzoom) return;
      const sample = map.terrain?.getElevationAndDEMStateForLngLat(
        map.getCenter(),
        Math.floor(map.getZoom()),
      );
      if (sample?.demState === "none") fail();
    };
    const sync = () => {
      dispose?.();
      dispose = undefined;
      if (tileProjection(map.getProjection()?.type) === dem.projection)
        try {
          dispose = drawTerrain(map, dem, settings);
        } catch {
          fail();
        }
    };
    sync();
    map.on("projectiontransition", sync);
    map.on("idle", check);
    return () => {
      map.off("projectiontransition", sync);
      map.off("idle", check);
      dispose?.();
    };
  }, [map, dem, settings, threeD]);
};
