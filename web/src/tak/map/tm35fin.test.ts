import { describe, expect, it } from "vitest";
import type { Position } from "../cot.ts";
import { BUILTIN_SOURCES, projectionOf } from "./basemaps.ts";
import { overlayFits } from "./rasters.ts";
import {
  mmlTileUrl,
  tileProjection,
  TM35FIN,
  TM35FIN_TILES,
  tm35finConvergence,
  tm35finForward,
  tm35finInverse,
} from "./tm35fin.ts";

const TILE_PX = 512;

/** Where MapLibre puts a point at `zoom`, in world pixels: TM35FIN metres scaled from the grid's origin. */
const worldPixel = (lonLat: Position, zoom: number): [number, number] => {
  const [e, n] = tm35finForward(lonLat);
  const scale = (TILE_PX * 2 ** zoom) / TM35FIN_TILES.extentAtZoom0;
  return [(e - TM35FIN_TILES.origin[0]) * scale, (TM35FIN_TILES.origin[1] - n) * scale];
};

const source = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id);

describe("TM35FIN", () => {
  // MML's reference point in Helsinki, as the projection's reference page checks it.
  const reference: Position = [24.941752201, 60.170685222];

  it("puts MML's reference point at its TM35FIN coordinates", () => {
    const [e, n] = tm35finForward(reference);
    expect(e).toBeCloseTo(385_800, 0);
    expect(n).toBeCloseTo(6_672_200, 0);
  });

  it.each([6, 9, 12, 15])("draws 1 km east 1000·2^z/32768 px right, same row, at z%i", (zoom) => {
    const [e, n] = tm35finForward(reference);
    const east = tm35finInverse([e + 1000, n]);
    const [x0, y0] = worldPixel(reference, zoom);
    const [x1, y1] = worldPixel(east, zoom);
    expect(x1 - x0).toBeCloseTo((1000 * 2 ** zoom) / 32_768, 6);
    expect(y1 - y0).toBeCloseTo(0, 6);
  });

  it.each([
    [27, 65],
    [21, 60],
    [30.9, 62.67],
    [30.5, 69.8],
  ])("turns true north by the convergence at %f, %f", (lon, lat) => {
    const [e0, n0] = tm35finForward([lon, lat]);
    const [e1, n1] = tm35finForward([lon, lat + 0.001]);
    const gridAzimuthOfTrueNorth = Math.atan2(e1 - e0, n1 - n0) * (180 / Math.PI);
    expect(gridAzimuthOfTrueNorth).toBeCloseTo(-tm35finConvergence([lon, lat]), 2);
  });

  it("keeps the Mercator tile grid on the globe and separates Finnish tiles", () => {
    expect(tileProjection("globe")).toBe("mercator");
    expect(tileProjection(undefined)).toBe("mercator");
    expect(tileProjection(TM35FIN)).toBe(TM35FIN);
  });

  it("asks MML for JHS 180's own level", () => {
    expect(
      mmlTileUrl(
        "mml-tm35fin://host/wmts/maastokartta/default/ETRS-TM35FIN/11/40/50.png?api-key=k",
      ),
    ).toBe("https://host/wmts/maastokartta/default/ETRS-TM35FIN/8/40/50.png?api-key=k");
  });

  it("draws the keyless Finnish maps in TM35FIN and the rest in Web Mercator", () => {
    const topographic = source("topographic");
    const osm = source("osm");
    expect(topographic && projectionOf(topographic)).toBe(TM35FIN);
    for (const id of ["topographic", "background", "orthophoto"]) {
      const tile = source(id)?.spec.tiles?.[0];
      expect(tile).toContain("SRS=EPSG:3067&BBOX={bbox}&WIDTH=1024&HEIGHT=1024");
      expect(tile).toContain("FORMAT=image/png&TRANSPARENT=true");
    }
    expect(osm && projectionOf(osm)).toBe("mercator");
    expect(topographic && osm && overlayFits(topographic, osm)).toBe(false);
    expect(osm && overlayFits(osm, osm)).toBe(true);
  });
});
