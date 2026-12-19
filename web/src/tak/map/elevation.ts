import type { Position } from "../cot.ts";
import { distance } from "../geo.ts";
import { gridOf, templateOf, type Tile, tileUrl } from "./offline-area.ts";
import { type Dem, demMap } from "./terrain.ts";

export const heightAt = (image: ImageData, i: number, encoding: Dem["encoding"]) => {
  const { data } = image;
  if (!data[i + 3] || encoding === "unknown") return undefined;
  const rgb = (data[i] as number) * 65536 + (data[i + 1] as number) * 256 + (data[i + 2] as number);
  return encoding === "mapbox" ? rgb / 10 - 10000 : rgb / 256 - 32768;
};

export const loadPixels = async (url: string, signal: AbortSignal) => {
  const response = await fetch(url, {
    headers: { Accept: "image/*" },
    credentials: "omit",
    signal,
  });
  if (!response.ok) throw new Error("Missing elevation tile");
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none" });
  try {
    const { width, height } = bitmap;
    if (width !== height || ![256, 512].includes(width))
      throw new Error("Invalid elevation tile size");
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
  }
};

export const contours = (image: ImageData, encoding: Dem["encoding"], interval: number) => {
  const { width, height } = image;
  const lines = new Uint8ClampedArray(width * height * 4);
  const band = (i: number) => {
    const h = heightAt(image, i, encoding);
    return h === undefined ? undefined : Math.floor(h / interval);
  };
  for (let i = 0; i < lines.length; i += 4) {
    const here = band(i);
    if (here === undefined) continue;
    const left = i % (width * 4) ? band(i - 4) : undefined;
    const above = i >= width * 4 ? band(i - width * 4) : undefined;
    if ((left !== undefined && left !== here) || (above !== undefined && above !== here))
      lines.set([21, 202, 234, 216], i);
  }
  return lines;
};

// Equal distances give the chart a linear horizontal scale even on unevenly spaced routes.
export const sampleLine = (points: Position[], steps = 128) => {
  const lengths = points.slice(1).map((p, i) => distance(points[i] as Position, p));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (!total) return [];
  let leg = 0,
    start = 0;
  return Array.from({ length: steps + 1 }, (_, i): Position => {
    const at = (total * i) / steps;
    while (leg < lengths.length - 1 && start + (lengths[leg] as number) <= at)
      start += lengths[leg++] as number;
    const a = points[leg] as Position,
      b = points[leg + 1] as Position;
    const f = (at - start) / (lengths[leg] || 1);
    const delta = ((b[0] - a[0] + 540) % 360) - 180;
    return [((a[0] + delta * f + 540) % 360) - 180, a[1] + (b[1] - a[1]) * f];
  });
};

export const totals = (heights: number[]) => {
  let up = 0,
    down = 0;
  heights.slice(1).forEach((h, i) => {
    const change = h - (heights[i] as number);
    if (change > 0) up += change;
    else down -= change;
  });
  return { up, down };
};

export const elevationGrid = (dem: Dem, zoom: number) => {
  const template = templateOf(demMap(dem));
  const { matrix, forward } = gridOf(template);
  const z = Math.max(dem.minzoom, Math.min(dem.maxzoom, Math.floor(zoom)));
  const size = matrix.extentAtZoom0 / 2 ** z;
  return (point: Position) => {
    const [east, north] = forward(point);
    const x = (east - matrix.origin[0]) / size,
      y = (matrix.origin[1] - north) / size;
    const tile: Tile = { x: Math.floor(x), y: Math.floor(y), z };
    const url = tileUrl(template, tile);
    return { url, x: x - tile.x, y: y - tile.y };
  };
};
export const pixelHeight = (image: ImageData, x: number, y: number, encoding: Dem["encoding"]) =>
  heightAt(
    image,
    4 * (Math.floor(y * image.height) * image.width + Math.floor(x * image.width)),
    encoding,
  );
export const profile = async (dem: Dem, points: Position[], zoom: number, signal: AbortSignal) => {
  const locate = elevationGrid(dem, zoom);
  const samples = sampleLine(points);
  const groups = new Map<string, { index: number; x: number; y: number }[]>();
  samples.forEach((point, index) => {
    const { url, x, y } = locate(point);
    const group = groups.get(url) ?? [];
    group.push({ index, x, y });
    groups.set(url, group);
  });
  const heights: number[] = [];
  const queue = groups.entries();
  const worker = async () => {
    for (const [url, group] of queue) {
      signal.throwIfAborted();
      const image = await loadPixels(url, signal);
      for (const { index, x, y } of group) {
        const h = pixelHeight(image, x, y, dem.encoding);
        if (h === undefined) throw new Error("Missing elevation");
        heights[index] = h;
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return heights;
};
