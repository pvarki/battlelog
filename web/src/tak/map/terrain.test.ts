import { expect, test } from "vitest";
import { contours, heightAt, sampleLine, totals } from "./elevation.ts";
import { templateOf, tileUrl } from "./offline-area.ts";
import { demMap, readDem, terrainProblem } from "./terrain.ts";
import { TM35FIN } from "./tm35fin.ts";

const source = { title: "Elevation", url: "https://tiles.test/{$z}/{$x}/{$y}.png" };
test("unknown encoding cannot silently turn into elevations", () => {
  expect(readDem(source, "a").encoding).toBe("unknown");
  for (const bad of [
    { url: "file:///foo" },
    { url: "https://user@tiles.test/{z}/{x}/{y}" },
    { minZoom: 10, maxZoom: 8 },
    { encoding: "mesh" },
    { srid: 4326 },
  ]) {
    expect(() => readDem({ ...source, ...bad }, "a")).toThrow();
  }
});
test("terrain uses the same tile grid and TMS addressing online and offline", () => {
  const dem = readDem({ ...source, srid: 3067, scheme: "tms", encoding: "terrain-rgb" }, "a");
  expect(dem.encoding).toBe("mapbox");
  expect(dem.projection).toBe(TM35FIN);
  expect(terrainProblem(dem, "mercator", "https:")).toMatch(/matching/);
  expect(terrainProblem(dem, TM35FIN, "https:")).toBeUndefined();
  expect(tileUrl(templateOf(demMap(dem)), { z: 3, x: 1, y: 2 })).toBe(
    "https://tiles.test/3/1/5.png",
  );
});
test("decode both elevation formats and draw a contour only across a band change", () => {
  const pixels = {
    width: 3,
    height: 1,
    data: new Uint8ClampedArray([128, 9, 128, 255, 128, 10, 0, 255, 128, 13, 0, 255]),
  } as ImageData;
  expect(heightAt(pixels, 0, "terrarium")).toBe(9.5);
  expect([...contours(pixels, "terrarium", 10)].filter((_, i) => i % 4 === 3)).toEqual([0, 216, 0]);
  pixels.data.set([1, 134, 160, 255]);
  expect(heightAt(pixels, 0, "mapbox")).toBe(0);
  pixels.data[3] = 0;
  expect(heightAt(pixels, 0, "mapbox")).toBeUndefined();
});
test("profile samples by distance across legs and counts climbs separately", () => {
  const line = sampleLine(
    [
      [0, 0],
      [0, 0],
      [1, 0],
      [4, 0],
    ],
    4,
  );
  expect(line.map((p) => Math.round(p[0]))).toEqual([0, 1, 2, 3, 4]);
  expect(totals([1, 4, 0, -1, 8])).toEqual({ up: 12, down: 5 });
  expect(
    sampleLine([
      [1, 1],
      [1, 1],
    ]),
  ).toEqual([]);
});
